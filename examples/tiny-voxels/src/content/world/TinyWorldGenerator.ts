import type { ChunkContext, WorldGenerator } from '@voxel/engine/chunk-worker';
import { TinyBlockType } from '../blocks';
import { SETTINGS } from '../../settings';
import { TONE as T } from './palette';
import { BIOME_COUNT, MOSS, SHORE_BED, SOIL, STONE, biomeOf, bladesOf, blend, groundOf, lushOf, toneAt, type BiomeDef, type Blades, type Ground } from './biomes';
import { CellCache, Dice, eachCell, hash2, hash3, smoothstep, value2 } from './noise';
import { WorldShape, type Column, type Pond } from './shape';
import { Plan, type Canvas } from './plan';
import { TREE_CELL, TREE_REACH, growTree, treeChance } from './trees';
import { PROP_CELL, PROP_REACH, SPROUT_CELL, growProp, growSprout, sproutReach, type Speck } from './props';
import { APRON, bridgeOver, buildingAt, raise, type Building } from './buildings';
import { YARD_HIGH } from './structures/kit';
import { clearance } from './settle';
import { FLOW_CHURN, FLOW_RUN, FLOW_SOURCE, dressFall, inFallView, wetTone, type Fall } from './falls';
import { CHURN, FALL, LIP, RUN, SOURCE, isWater } from '../currents';
import { carveCaves, gatherCaves, sealOf, type CaveArea } from './caves';

const WATER = TinyBlockType.ClearWater;
const NONE = -1e9;
const TUFTS = SETTINGS.grass === 'voxels';

interface Sprout { x: number; y: number; z: number; specks: Speck[] }

/** Tudo o que uma coluna de chunks precisa saber, sem depender da altura do chunk. */
interface Tile {
  /** Ultimo voxel de chao, por coluna, com uma coluna de margem de cada lado. */
  top: Int32Array;
  /** Ultimo voxel de agua, ou `NONE`. */
  water: Int32Array;
  /** As colunas em numeros corridos, `FIELDS` por coluna: ver `readColumn`. */
  columns: Float64Array;
  /** O peso de cada bioma, `BIOME_COUNT` por coluna. */
  biomes: Float32Array;
  seal: Float32Array;
  plans: Plan[];
  sprouts: Sprout[];
  buildings: Building[];
  caves: CaveArea;
  low: number;
  high: number;
  /** Hastes que atravessam o chao do chunk que comeca nesta altura: ver `stubsAt`. */
  stubs: Map<number, Uint8Array>;
}

const FIELDS = 9;
const shared: Column = { ground: 0, water: 0, drop: 0, flow: 0, wet: 0, shore: 0, path: 0, rock: 0, site: 0, biome: new Float32Array(BIOME_COUNT) };

/**
 * Uma coluna guardada. Devolve sempre o MESMO objeto: vale ate a proxima leitura.
 *
 * Mil objetos por azulejo, 48 azulejos em 11 workers, passavam de 100 MB so de cabecalhos.
 */
function readColumn(tile: Tile, i: number): Column {
  const v = tile.columns, k = i * FIELDS, w = i * BIOME_COUNT;
  shared.ground = v[k]; shared.water = v[k + 1]; shared.shore = v[k + 2]; shared.path = v[k + 3]; shared.rock = v[k + 4]; shared.site = v[k + 5];
  shared.drop = v[k + 6]; shared.flow = v[k + 7]; shared.wet = v[k + 8];
  for (let j = 0; j < BIOME_COUNT; j++) shared.biome[j] = tile.biomes[w + j];
  return shared;
}

/**
 * O mundo do tiny-voxels, em escala de gente.
 *
 * Medidas em metros, detalhe em voxels. O gerador anterior era o de um mundo de blocos de 1 m com
 * as distancias multiplicadas: morros de centenas de metros vistos por uma janela de 30, e um
 * objeto por bloco. Aqui o que muda a paisagem muda em poucos metros, porque e o que se enxerga.
 *
 * Nada e escrito "no chunk onde nasce". Cada chunk pergunta o que o TOCA (arvores, pedras, tuneis,
 * muros) e desenha a sua fatia, entao o resultado nao depende da ordem de carga.
 */
export class TinyWorldGenerator implements WorldGenerator {
  public readonly id = 'micro_terrain';

  private shape: WorldShape | null = null;
  private simplex: ChunkContext['simplex'] | null = null;
  private s = 0;
  private readonly near = new Float32Array(BIOME_COUNT);
  private trees!: CellCache<Plan | null>;
  private props!: CellCache<Plan | null>;
  private readonly dressings = new Map<Fall, Plan[]>();
  private readonly tiles = new Map<string, Tile>();

  public generate(ctx: ChunkContext): void {
    if (this.simplex !== ctx.simplex || this.s !== ctx.voxelsPerBlock) this.reset(ctx);
    const { size, startX, startY, startZ } = ctx, s = this.s;
    const tile = this.tileAt(startX, startZ, size);
    if (startY > tile.high) return;

    const canvas: Canvas = { blocks: ctx.blocks, size, x0: startX, y0: startY, z0: startZ, salt: ctx.worldParams.seed };
    this.draw(canvas, tile);
    this.plant(canvas, tile, this.stubsAt(canvas, tile));
    for (const p of tile.sprouts) for (const [dx, dy, dz, id] of p.specks) {
      const x = p.x + dx - startX, y = p.y + dy - startY, z = p.z + dz - startZ;
      if (x >= 0 && y >= 0 && z >= 0 && x < size && y < size && z < size) put(canvas.blocks, (y * size + z) * size + x, id);
    }

    const { blocks, waterLevels } = ctx;
    for (let i = 0; i < blocks.length; i++) if (isWater(blocks[i])) waterLevels[i] = 255;
  }

  /** O chunk sem o capim e as flores. */
  private draw(canvas: Canvas, tile: Tile): void {
    const s = this.s;
    this.fillGround(canvas, tile);
    carveCaves(canvas, s, tile.caves, tile.seal);
    for (const p of tile.caves.plans) if (p.touches(canvas)) p.draw(canvas);
    for (const b of tile.buildings) raise(canvas, s, b, tile);
    for (const p of tile.plans) if (p.touches(canvas)) p.draw(canvas);
  }

  /**
   * As hastes que atravessam o chao deste chunk, vindas do de baixo (`TRUNK` e `TIP` por coluna).
   * So o de baixo sabe se o pe tinha terra e se nada barrou a haste. Se ele ainda nao foi gerado
   * aqui, e desenhado num rascunho: sem isso sobrariam pontas soltas no ar.
   */
  private stubsAt(c: Canvas, tile: Tile): Uint8Array | null {
    if (!TUFTS) return null;
    const known = tile.stubs.get(c.y0);
    if (known) return known;
    if (!this.crosses(c, tile)) return null;
    const below: Canvas = { ...c, y0: c.y0 - c.size, blocks: new Int16Array(c.size ** 3).fill(-1) };
    this.draw(below, tile);
    this.plant(below, tile, this.stubsAt(below, tile));
    return tile.stubs.get(c.y0)!;
  }

  private crosses(c: Canvas, tile: Tile): boolean {
    const { size, x0, y0, z0, salt } = c, n = size + 2;
    for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
      const base = tile.top[(z + 1) * n + x + 1] + 1 - y0;
      if (base <= 0 && base > -this.s && base + bladeAt(x + x0, z + z0, this.s, readColumn(tile, z * size + x), salt) > 0) return true;
    }
    return false;
  }

  private reset(ctx: ChunkContext): void {
    this.simplex = ctx.simplex;
    const s = this.s = ctx.voxelsPerBlock, seed = ctx.worldParams.seed;
    const shape = this.shape = new WorldShape(ctx.simplex, seed);
    this.tiles.clear();
    this.dressings.clear();
    this.trees = new CellCache((cx, cz) => treeIn(shape, s, cx, cz), 256);
    this.props = new CellCache((cx, cz) => propIn(shape, s, cx, cz), 1024);
  }

  private tileAt(x0: number, z0: number, size: number): Tile {
    const key = `${x0},${z0}`;
    let tile = this.tiles.get(key);
    if (!tile) {
      tile = this.makeTile(x0, z0, size);
      // Os chunks chegam por distancia: a mesma coluna volta varias vezes em pouco tempo.
      if (this.tiles.size >= 48) this.tiles.delete(this.tiles.keys().next().value!);
      this.tiles.set(key, tile);
    }
    return tile;
  }

  private makeTile(x0: number, z0: number, size: number): Tile {
    const shape = this.shape!, s = this.s, n = size + 2;
    const mx0 = x0 / s, mz0 = z0 / s, mx1 = (x0 + size) / s, mz1 = (z0 + size) / s;
    const near = shape.nearby(mx0 - 0.1, mz0 - 0.1, mx1 + 0.1, mz1 + 0.1);
    const top = new Int32Array(n * n), water = new Int32Array(n * n), seal = new Float32Array(size * size), columns = new Float64Array(size * size * FIELDS), biomes = new Float32Array(size * size * BIOME_COUNT);
    let low = Infinity, high = -Infinity;
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
      const px = (x0 + x - 0.5) / s, pz = (z0 + z - 0.5) / s, c = shape.column(px, pz, near);
      top[z * n + x] = Math.floor(c.ground * s);
      water[z * n + x] = c.water > -Infinity ? Math.floor(c.water * s) : NONE;
      low = Math.min(low, top[z * n + x]);
      high = Math.max(high, top[z * n + x], water[z * n + x]);
      if (x > 0 && z > 0 && x <= size && z <= size) {
        const i = (z - 1) * size + x - 1;
        columns.set([c.ground, c.water, c.shore, c.path, c.rock, c.site, c.drop, c.flow, c.wet], i * FIELDS);
        biomes.set(c.biome, i * BIOME_COUNT);
        seal[i] = sealOf(near, c.shore, px, pz);
      }
    }
    // Capim e plantas pequenas.
    high += Math.ceil(1.1 * s);

    const plans: Plan[] = [];
    const add = (p: Plan | null) => {
      if (!p || p.maxX < x0 || p.minX >= x0 + size || p.maxZ < z0 || p.minZ >= z0 + size) return;
      plans.push(p);
      high = Math.max(high, Math.ceil(p.maxY));
    };
    eachCell(mx0, mz0, mx1, mz1, TREE_CELL, TREE_REACH, (cx, cz) => add(this.trees.get(cx, cz)));
    eachCell(mx0, mz0, mx1, mz1, PROP_CELL, PROP_REACH, (cx, cz) => add(this.props.get(cx, cz)));

    for (const f of near.falls) {
      let plans = this.dressings.get(f);
      if (!plans) this.dressings.set(f, plans = dressFall(f, s, (x, z) => shape.column(x, z)));
      plans.forEach(add);
    }

    const buildings = [...near.sites.map(buildingAt), ...near.ponds.map(p => shape.builtOver(p) ? null : bridgeOver(p)).filter((b): b is Building => b !== null)]
      .filter(b => b.x + b.half + APRON > mx0 && b.x - b.half - APRON < mx1 && b.z + b.half + APRON > mz0 && b.z - b.half - APRON < mz1);
    const peak = high;
    for (const b of buildings) high = Math.max(high, Math.ceil((b.y + b.high) * s), b.def?.yard ? peak + Math.ceil(YARD_HIGH * s) : 0);

    const sprouts: Sprout[] = [], reach = sproutReach(s) / s;
    eachCell(mx0, mz0, mx1, mz1, SPROUT_CELL, reach, (cx, cz) => {
      const sprout = this.sproutIn(cx, cz);
      if (sprout) sprouts.push(sprout);
    });
    return { top, water, columns, biomes, seal, plans, sprouts, buildings, caves: gatherCaves(shape, s, mx0, mz0, mx1, mz1), low, high, stubs: new Map() };
  }

  private sproutIn(cx: number, cz: number): Sprout | null {
    const shape = this.shape!, s = this.s, d = new Dice(cx, cz, shape.seed + 909);
    const bare = d.chance(0.45);
    const x = Math.floor((cx + d.next()) * SPROUT_CELL * s), z = Math.floor((cz + d.next()) * SPROUT_CELL * s);
    const px = (x + 0.5) / s, pz = (z + 0.5) / s;
    if (bare && !biomeOf(shape.biome(px, pz, this.near), px, pz, shape.seed).planted) return null;
    const c = shape.column(px, pz);
    if (shape.mouthDistance(px, pz, 3) < 2) return null;
    const grown = growSprout(s, d, c, px, pz, shape.seed, value2(px / 2.8, pz / 2.8, shape.seed + 910), value2(px / 6, pz / 6, shape.seed + 911));
    return grown && { x, z, y: Math.floor((grown.floats ? c.water : c.ground) * s) + 1, specks: grown.specks };
  }

  private fillGround(c: Canvas, tile: Tile): void {
    const { size, x0, y0, z0, blocks, salt } = c, n = size + 2, s = this.s, { top, water } = tile;
    const soilDepth = Math.round(0.6 * s);
    if (y0 + size <= tile.low - soilDepth - 8 && ((y0 + size - 1) >> 3) < ((tile.low - soilDepth) >> 3) - 4) { blocks.fill(T.stoneMid); return; }
    for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
      const k = (z + 1) * n + x + 1, h = top[k], w = water[k], col = readColumn(tile, z * size + x);
      // Quanto da lateral desta coluna aparece: so ela merece varios tons. Ver `Coat.core`.
      const seen = h - Math.min(top[k - 1], top[k + 1], top[k - n], top[k + n]) + 2;
      const from = Math.min(size - 1, Math.max(h, w) - y0);
      if (from < 0) continue;
      const def = biomeOf(col.biome, (x + x0 + 0.5) / s, (z + z0 + 0.5) / s, salt), ground = groundOf(def, col), core = ground.core ?? T.soilMid;
      // Gelo so em agua parada: a que corre continua correndo por baixo dele.
      const lid = def.frozen && !col.flow ? w - Math.max(1, Math.round(0.14 * s)) : w;
      for (let y = from; y >= 0; y--) {
        const wy = y + y0, i = (y * size + z) * size + x;
        if (wy > h) { blocks[i] = col.flow ? current(col, s, wy, w) : wy > lid ? iceTone(x + x0, wy, z + z0, salt) : WATER; continue; }
        const d = h - wy;
        blocks[i] = d <= seen ? surface(x + x0, wy, z + z0, d, s, col, def, ground, seen > 3, salt)
          : (wy >> 3) >= ((h - soilDepth) >> 3) && col.rock < 0.5 ? core : T.stoneMid;
      }
    }
  }

  /** Capim, folhas caidas e plantas pequenas: sempre por ultimo, e so no ar. */
  private plant(c: Canvas, tile: Tile, from: Uint8Array | null): void {
    const { size, x0, y0, z0, blocks, salt } = c, n = size + 2, s = this.s, stubs = new Uint8Array(size * size);
    for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
      const k = (z + 1) * n + x + 1, h = tile.top[k] + 1;
      if (h > y0 + size || h + s < y0 || tile.water[k] >= h) continue;
      const wx = x + x0, wz = z + z0, col = readColumn(tile, z * size + x);
      if (col.site > 0.985 || col.rock > 0.5) continue;
      const blade = (TUFTS ? bladeAt : cubeGrassAt)(wx, wz, s, col, salt);
      if (blade === 0) continue;
      const base = h - y0;
      // So brota de chao de terra: nem sobre pedra, nem na boca de uma caverna.
      if (base > 0 && !isGround(blocks[((base - 1) * size + z) * size + x])) continue;
      if (blade < 0) { if (base >= 0 && base < size) put(blocks, (base * size + z) * size + x, -blade); continue; }
      const def = biomeOf(col.biome, (wx + 0.5) / s, (wz + 0.5) / s, salt), tones = bladesOf(def);
      const gold = hash2(wx >> 4, wz >> 4, salt + 21) < blend(col.biome, (b) => b.grass.gold ?? 0) * (TUFTS ? 1 : 2.8);
      if (!TUFTS) {
        for (let y = Math.max(0, base); y < Math.min(size, base + blade); y++) {
          const t = (y - base) / blade;
          put(blocks, (y * size + z) * size + x, t < 0.35 ? tones[0] : t < 0.75 ? tones[2] : gold ? T.bladeGold : tones[3]);
        }
        continue;
      }
      // A ponta das hastes altas cai um degrau para um lado. O voxel do joelho se repete nas duas colunas: assim
      // elas se tocam pela face. So dentro do chunk, que nao ve a coluna do vizinho.
      const side = Math.floor(hash2(wx, wz, salt + 31) * 6), tx = x + (side === 0 ? 1 : side === 1 ? -1 : 0), tz = z + (side === 2 ? 1 : side === 3 ? -1 : 0);
      const leans = blade >= 5 && side < 4 && s >= 20 && tx >= 0 && tz >= 0 && tx < size && tz < size, knee = leans ? Math.ceil(blade * 0.7) : blade;
      // A haste acaba no primeiro voxel ocupado: ela nao atravessa um arbusto.
      let alive = base > 0 ? TRUNK : from ? from[z * size + x] : 0;
      for (let y = Math.max(0, base); y < Math.min(size, base + blade) && alive; y++) {
        const up = y - base, id = bladeTone(up, blade, gold, tones), i = (y * size + z) * size + x, j = (y * size + tz) * size + tx;
        if (up <= knee) {
          if (blocks[i] !== -1) { alive = 0; break; }
          blocks[i] = id;
        }
        if (up < knee) continue;
        if (blocks[j] !== -1) { alive = 0; break; }
        blocks[j] = id;
        alive = TIP;
      }
      if (alive && base + blade > size) stubs[z * size + x] = alive;
    }
    tile.stubs.set(y0 + size, stubs);
  }
}

/** Id da agua corrente numa coluna: caindo, acima do nivel em que bate; senao, para onde corre. */
function current(c: Column, s: number, wy: number, surface: number): number {
  if (c.drop > -Infinity && wy > Math.floor(c.drop * s)) {
    // A fileira de cima da lamina e de onde a agua se solta. Os degraus dos riachos sao baixos demais para isso.
    return wy < surface || c.water - c.drop < 2 ? FALL : LIP;
  }
  return c.flow === FLOW_SOURCE ? SOURCE : c.flow >= FLOW_CHURN ? CHURN + c.flow - FLOW_CHURN : RUN + c.flow - FLOW_RUN;
}

/** Que parte de uma haste segue para o chunk de cima. */
const TRUNK = 1, TIP = 2;

function put(blocks: Int16Array, i: number, id: number): void {
  if (blocks[i] === -1) blocks[i] = id;
}

const GROUND = new Set([T.grassLight, T.grassMid, T.grassDeep, T.grassForest, T.grassOlive, T.soilDark, T.soilMid, T.soilWarm, T.soilLight, T.sand,
  T.leafRed, T.leafOrange, T.leafAmber, T.grassStraw, T.grassDry, T.grassDust, T.grassBog, T.grassMurk, T.soilMud, T.soilPeat, T.soilSilt, T.sandLight, T.sandMid, T.sandDeep, T.clayRed, T.clayOrange, T.clayYellow, T.petalMid, T.petalLight]);
const isGround = (id: number) => GROUND.has(id);

/** Altura do capim na coluna, em voxels; negativo e uma folha caida (o id trocado de sinal). */
export function bladeAt(wx: number, wz: number, s: number, c: Column, salt: number): number {
  if (c.path > 0.35 || c.water > -Infinity) return 0;
  const b = c.biome, v = hash2(wx, wz, salt + 20), fallen = litterAt(wx, wz, v, s, c, 1, salt);
  if (fallen) return -fallen;
  const x = (wx + 0.5) / s, z = (wz + 0.5) / s;
  // Manchas de alguns metros, com clareiras entre elas; a borda do caminho rareia sozinha.
  const field = value2(x / 3.4, z / 3.4, salt + 23) * 0.7 + value2(x / 1.1, z / 1.1, salt + 26) * 0.3;
  const lush = blend(b, (def) => lushOf(def, c)) * smoothstep(0.12, 0.5, field) * (1 - c.path / 0.35);
  if (lush < 0.03) return 0;
  const tall = tuftAt(x, z, lush, salt);
  // Por metro quadrado, nao por voxel: com voxel de 8 cm ha um quarto das colunas.
  const thin = (s / 25) ** 2;
  // Em alguns lugares o capim passa do joelho.
  const high = 1 + 0.9 * smoothstep(0.62, 0.8, value2(x / 5.5, z / 5.5, salt + 32));
  if (tall > 0) return v < Math.min(0.8, 0.42 / Math.sqrt(thin)) ? Math.max(1, Math.min(s, Math.round(tall * high * blend(b, (def) => def.grass.tall ?? 1) * (0.5 + 0.9 * hash2(wx, wz, salt + 25)) * s))) : 0;
  return v < Math.min(0.3, (0.06 * lush) / thin) ? Math.max(1, Math.round(0.05 * (0.5 + hash2(wx, wz, salt + 25) * 1.6) * s)) : 0;
}

/** Tom do voxel a `up` do pe de uma haste de `h`: escuro embaixo, claro na ponta. E o tom que diz quanto ele verga. */
function bladeTone(up: number, h: number, gold: boolean, [foot, low, mid, light, tip]: Blades): number {
  if (up === 0) return h === 1 ? low : foot;
  const t = up / (h - 1);
  if (h >= 4 && up === h - 1) return gold ? T.bladeStraw : tip;
  return t < 0.4 ? low : t < 0.75 ? mid : gold ? T.bladeGold : light;
}

/** A folha caida na coluna, ou 0. `v` e o sorteio dela. */
function litterAt(wx: number, wz: number, v: number, s: number, c: Column, more: number, salt: number): number {
  const chance = blend(c.biome, (b) => b.litter?.chance ?? 0) * more;
  if (v <= 1 - chance) return 0;
  const tones = biomeOf(c.biome, (wx + 0.5) / s, (wz + 0.5) / s, salt).litter?.tones;
  return tones ? tones[Math.floor(hash2(wx, wz, salt + 22) * tones.length)] : 0;
}

/** O mesmo para a grama simples, em que cada coluna de voxels e uma haste. */
function cubeGrassAt(wx: number, wz: number, s: number, c: Column, salt: number): number {
  if (c.path > 0.35 || c.water > -Infinity) return 0;
  const x = wx / s, z = wz / s, v = hash2(wx, wz, salt + 20), fallen = litterAt(wx, wz, v, s, c, 2.5, salt);
  if (fallen) return -fallen;
  const field = value2(x / 3.2, z / 3.2, salt + 23), tuft = value2(x / 0.2, z / 0.2, salt + 24);
  const lush = blend(c.biome, (def) => lushOf(def, c)) * (0.25 + 1.2 * field) * (1 - c.path);
  if (v > 0.42 * lush * (tuft > 0.45 ? 1 : 0.12)) return 0;
  const tall = 0.05 + 0.75 * Math.max(0, field - 0.2) * tuft * (0.15 + hash2(wx, wz, salt + 25) ** 2);
  return Math.max(1, Math.round(tall * s * 1.25));
}

const TUFT_CELL = 0.24;

/** Altura, em metros, do tufo que cobre o ponto, ou 0. Um tufo e alto no meio e abre nas bordas. */
function tuftAt(x: number, z: number, lush: number, salt: number): number {
  const cx = Math.floor(x / TUFT_CELL), cz = Math.floor(z / TUFT_CELL);
  let best = 0;
  for (let i = cx - 1; i <= cx + 1; i++) for (let k = cz - 1; k <= cz + 1; k++) {
    const roll = hash2(i, k, salt + 27);
    if (roll > lush * 0.68) continue;
    const size = hash2(i, k, salt + 28), r = 0.05 + 0.08 * size;
    const d = Math.hypot((i + hash2(i, k, salt + 29)) * TUFT_CELL - x, (k + hash2(k, i, salt + 29)) * TUFT_CELL - z) / r;
    if (d < 1) best = Math.max(best, (0.1 + 0.24 * size * (0.35 + 0.65 * lush)) * (1 - 0.45 * d * d));
  }
  return best;
}

const iceTone = (wx: number, wy: number, wz: number, salt: number) => {
  const v = hash3(wx >> 2, wy, wz >> 2, salt) * 0.7 + hash3(wx, wy, wz, salt) * 0.3;
  return v < 0.3 ? T.iceMid : v < 0.8 ? T.iceLight : T.snowMid;
};

/** Tom do chao a `d` voxels do topo da coluna. */
function surface(wx: number, wy: number, wz: number, d: number, s: number, c: Column, def: BiomeDef, ground: Ground, steep: boolean, salt: number): number {
  const speck = hash3(wx, wy, wz, salt), depth = d / s, x = wx / s, z = wz / s;
  const chunk = hash3(Math.floor(wx / 4), Math.floor(wy / 3), Math.floor(wz / 4), salt), mix = chunk * 0.6 + speck * 0.4;
  const { strata } = ground;
  const layer = () => {
    const h = (wy / s + (value2(x / 5, z / 5, salt + 38) - 0.5) * 0.5) / 0.32, k = Math.floor(h);
    return speck < 0.06 ? T.clayBrown : strata![((k % strata!.length) + strata!.length) % strata!.length];
  };
  const stone = () => strata ? layer() : toneAt(ground.stone ?? STONE, mix);

  if (c.rock > 0.5) {
    if (c.wet > 0.05) {
      const tone = wetTone(x, wy / s, z, mix, c.wet, salt);
      if (tone !== null) return tone;
    }
    if (depth < 0.1 && value2(x / 1.1, z / 1.1, salt + 30) > 0.52) return toneAt(ground.crust ?? MOSS, speck);
    return stone();
  }
  if (c.shore < 1.03) {
    const bed = value2(x / 0.7, z / 0.7, salt + 31);
    if (ground.bed) return bed > 0.8 ? stone() : toneAt(ground.bed, c.shore < 0.8 ? mix * 0.7 : mix);
    return bed > 0.62 ? stone() : c.shore < 0.8 ? (mix < 0.5 ? T.soilDark : mix < 0.8 ? T.stoneMoss : T.soilMid) : toneAt(SHORE_BED, mix);
  }
  if (c.path > 0.45 + (speck - 0.5) * 0.5 && depth < 0.12) {
    return chunk > 0.86 ? T.stoneGrey : mix < 0.35 ? T.pathDark : mix < 0.8 ? T.pathLight : T.soilLight;
  }
  // A grama escorre pela borda do degrau em fiapos de comprimento diferente.
  const turf = (0.09 + 0.17 * hash2(wx, wz, salt + 32) * value2(x / 0.25, z / 0.25, salt + 33) * 2) * (ground.depth ?? 1);
  // Na parede a camada de rocha aparece ate a borda de cada degrau, e as faixas se leem de longe.
  if (depth < turf && !(strata && steep)) {
    const tone = value2(x / 1.4, z / 1.4, salt + 34) * 0.55 + speck * 0.45;
    if (d === 0 && def.fallen && hash2(wx, wz, salt + 35) < 0.05) return def.fallen[Math.floor(speck * def.fallen.length)];
    return toneAt(ground.top, tone);
  }
  if (strata) return layer();
  // Barranco: camadas de terra e, embaixo, pedra clara.
  const wave = value2(x / 1.8, z / 1.8, salt + 36) * 0.25;
  if (depth > 0.46 + wave) return stone();
  const band = hash2(Math.floor((wy / s + wave * 0.4) / 0.11), 0, salt + 37) * 0.6 + chunk * 0.25 + speck * 0.15;
  return toneAt(ground.under ?? SOIL, band);
}

export function treeIn(shape: WorldShape, s: number, cx: number, cz: number): Plan | null {
  const d = new Dice(cx, cz, shape.seed + 707);
  const x = (cx + d.range(0.2, 0.8)) * TREE_CELL, z = (cz + d.range(0.2, 0.8)) * TREE_CELL, roll = d.next();
  const c = shape.column(x, z);
  if (roll > treeChance(c) || c.path > 0.08 || c.rock > 0.6 || c.flow > 0) return null;
  if (c.shore < (biomeOf(c.biome, x, z, shape.seed).trees.shore ?? 1.12)) return null;
  if (shape.sitesNear(x, z, x, z, 3).some(q => clearance(q, x, z) < (q.def.half <= 1 ? 0.6 : q.def.foot && !q.def.yard ? 3.2 : 1.5))) return null;
  if (shape.mouthDistance(x, z, 5) < 3.5 || underBridge(shape.pondsNear(x, z, x, z, 13), x, z, 2)) return null;
  if (shape.fallsNear(x, z, x, z).some(f => inFallView(f, x, z))) return null;
  return growTree(s, d, c, x, c.ground, z);
}

export function propIn(shape: WorldShape, s: number, cx: number, cz: number): Plan | null {
  const d = new Dice(cx, cz, shape.seed + 808);
  const x = (cx + d.range(0.15, 0.85)) * PROP_CELL, z = (cz + d.range(0.15, 0.85)) * PROP_CELL, c = shape.column(x, z);
  if (c.path > 0.1 || c.shore < 1.02 || c.site > 0.4) return null;
  if (shape.mouthDistance(x, z, 4) < 2.6 || underBridge(shape.pondsNear(x, z, x, z, 13), x, z, 1.2)) return null;
  if (c.shore < 1.6 && shape.fallsNear(x, z, x, z).some(f => inFallView(f, x, z))) return null;
  return growProp(s, d, c, x, z, (a, b) => shape.ground(a, b));
}

/** O caminho da ponte, com a chegada dos dois lados, fica livre. */
function underBridge(ponds: Pond[], x: number, z: number, margin: number): boolean {
  return ponds.some(p => {
    const b = bridgeOver(p);
    if (!b) return false;
    const u = b.turn ? z - b.z : x - b.x, v = b.turn ? x - b.x : z - b.z;
    return Math.abs(v) < 1 + margin && Math.abs(u) < b.half + margin;
  });
}
