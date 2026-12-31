import type { ChunkContext } from '@voxel/engine/chunk-worker';
import { FALL_REACH, FLOW_RUN, FLOW_SOURCE, inFall, shapeFall, traceOutlet, type Fall } from './falls';
import { BIOMES, BIOME_COUNT, blend, weigh, type BiomeDef, type Weights } from './biomes';
import { architectureOf, type StructureDef } from './structures';
import { footDistance } from './structures/kit';
import { roadAt, settleHeart, settleLone, settlePlace, toLocal, type Land, type Road, type Settled, type Site } from './settle';
import { CellCache, Dice, clamp, eachCell, hash2, lerp, smoothstep, value2 } from './noise';

type Simplex = ChunkContext['simplex'];

/** Um lago. `level` e a altura da agua, em metros. */
export interface Pond { x: number; z: number; r: number; level: number; salt: number }

/** Degrau redondo do terreno. */
interface Pad { x: number; z: number; r: number; top: number; salt: number }

export type { Site } from './settle';

export interface CavePoint { x: number; y: number; z: number; r: number }
export interface CaveSystem {
  chamber: CavePoint;
  /** Caminhos por pontos: o piso fica em `y`. */
  paths: CavePoint[][];
  entrance: { x: number; z: number; hill: { x: number; z: number; r: number } } | null;
}

/** Um trecho reto de riacho, com agua nivelada. Os degraus ficam entre um trecho e outro. */
export interface Reach {
  ax: number; az: number; bx: number; bz: number;
  half: number;
  level: number;
  /** Nivel do trecho de cima, se a agua cai no comeco deste. */
  from: number;
  /** Este trecho acaba num degrau. */
  drops: boolean;
}

export interface Column {
  /** Altura do chao, em metros. */
  ground: number;
  /** Altura da agua, ou -Infinity. */
  water: number;
  /** Numa queda, o nivel em que ela bate: a agua acima dele esta caindo. Senao, -Infinity. */
  drop: number;
  /** Para onde a agua corre; 0 e parada. Ver `FLOW_RUN` em falls.ts. */
  flow: number;
  /** Pedra molhada pela cachoeira, de 0 a 1. */
  wet: number;
  /** Distancia normalizada ao lago mais proximo: menor que 1 e dentro. */
  shore: number;
  /** 0 a 1. */
  path: number;
  rock: number;
  /** 1 dentro da area de uma construcao. */
  site: number;
  biome: Weights;
}

export const SEA = 64;

const PAD_CELL = 2.5;
const POND_CELL = 34;
/** Pocas do pantano: menores que um lago, e uma perto da outra. */
const POOL_CELL = 10;
/** De um bioma ao seguinte ha uns 200 m. */
const CLIMATE_SCALE = 430, STRETCH = 1.3;
/** Em volta da origem e sempre jardim: e la que se nasce. */
const HOME = BIOMES.findIndex((b) => b.id === 'garden'), HOME_NEAR = 45, HOME_FAR = 170;
const LARGE_CELL = 130, SMALL_CELL = 46;
const EMPTY: Settled = { sites: [], roads: [] };
/** Ate onde um caminho sai da celula da coisa isolada que ele serve. */
const LONE_REACH = 12;
/** Uma cachoeira por celula, no maximo: quatro celulas de lago de lado. */
const FALL_PONDS = 4;
export const FALL_SEAL = 2.6;
export const CAVE_CELL = 38;

/** Rocha que fica fechada embaixo de cada coisa, em metros, para a agua e os alicerces nao furarem. */
export const POND_SEAL = 2.4, STREAM_SEAL = 1.6, SITE_SEAL = 4.5;
/** Altura que um tunel precisa livre acima do piso. */
const TUNNEL_CLEAR = 2.9;

/** O que pode alterar o chao numa area; juntado uma vez por chunk em vez de por coluna. */
export interface Nearby { ponds: Pond[]; streams: Reach[]; pads: Pad[]; sites: Site[]; roads: Road[]; falls: Fall[]; hills: { x: number; z: number; r: number }[] }

/**
 * A forma do mundo, em METROS: altura do chao, lagos, trilhas, degraus e onde fica cada coisa
 * grande. Tudo e funcao pura da semente e da posicao, entao chunks diferentes, em workers
 * diferentes, concordam sem trocar nada.
 */
export class WorldShape {
  /** Lagos antes de as cachoeiras tomarem o lugar de alguns. */
  private readonly rawPonds = new CellCache<Pond | null>((cx, cz) => this.makePond(cx, cz));
  private readonly ponds = new CellCache<Pond | null>((cx, cz) => this.keepPond(cx, cz));
  private readonly rawFalls = new CellCache<Fall | null>((cx, cz) => this.makeFall(cx, cz));
  private readonly falls = new CellCache<Fall | null>((cx, cz) => this.keepFall(cx, cz));
  private readonly pools = new CellCache<Pond | null>((cx, cz) => this.makePool(cx, cz));
  private readonly mix: Weights = new Float32Array(BIOME_COUNT);
  private home: Fall | null | undefined;
  private readonly pads = new CellCache<Pad | null>((cx, cz) => this.makePad(cx, cz), 16384);
  private readonly larges = new CellCache<Site | null>((cx, cz) => settleHeart(this.land, cx, cz, LARGE_CELL));
  private readonly places = new CellCache<Settled>((cx, cz) => { const heart = this.larges.get(cx, cz); return heart ? settlePlace(this.land, heart) : EMPTY; });
  private readonly lones = new CellCache<Settled>((cx, cz) => settleLone(this.land, cx, cz, SMALL_CELL, (def, x, z) => this.nearPlace(x, z, def.r + 9) || this.repeated(def, x, z)));
  private readonly streamsEast = new CellCache<Reach[]>((cx, cz) => this.makeStream(cx, cz, 1, 0));
  private readonly streamsSouth = new CellCache<Reach[]>((cx, cz) => this.makeStream(cx, cz, 0, 1));
  private readonly caves = new CellCache<CaveSystem>((cx, cz) => this.makeCave(cx, cz));

  constructor(private readonly simplex: Simplex, public readonly seed: number) {}

  // ─── Campos continuos ──────────────────────────────────────────────────────

  /** Temperatura e umidade decidem o bioma, entao os vizinhos combinam: a neve nunca encosta no deserto. */
  public biome(x: number, z: number, out: Weights = new Float32Array(BIOME_COUNT)): Weights {
    const n = this.simplex, k = smoothstep(HOME_NEAR, HOME_FAR, Math.hypot(x, z)), [heat, wet, variant = 0] = BIOMES[HOME].climate;
    if (k === 0) return weigh(heat, wet, variant, out);
    // O ruido passa quase todo o tempo perto de zero: esticado, os extremos ganham area tambem.
    const a = n.noise(x / CLIMATE_SCALE + 31, z / CLIMATE_SCALE - 12) * STRETCH, b = n.noise(x / CLIMATE_SCALE - 57, z / CLIMATE_SCALE + 44) * STRETCH;
    // Este satura: quase todo lugar e de um lado ou do outro, e a troca entre os dois ainda e aos poucos.
    const c = clamp(n.noise(x / 390 + 12, z / 390 + 71) * 2.2, -0.5, 0.5);
    return weigh(lerp(heat, a, k), lerp(wet, b, k), lerp(variant, c, k), out);
  }

  /** Colinas, sem nada em cima. */
  private hills(x: number, z: number, w: Weights = this.biome(x, z, this.mix)): number {
    const n = this.simplex;
    let base = 0, broad = 0, roll = 0, ridge = 0, dunes = 0, mesas = 0;
    for (let i = 0; i < BIOME_COUNT; i++) {
      if (w[i] === 0) continue;
      const r = BIOMES[i].relief;
      base += w[i] * (r.base ?? 0); broad += w[i] * r.broad; roll += w[i] * r.roll; ridge += w[i] * (r.ridge ?? 0); dunes += w[i] * (r.dunes ?? 0); mesas += w[i] * (r.mesas ?? 0);
    }
    let h = SEA + base + n.noise(x / 105, z / 105) * broad + n.noise(x / 40 + 7, z / 40) * roll + n.noise(x / 15, z / 15 + 3) * 0.35;
    if (ridge > 0.35) {
      const crest = 1 - Math.abs(n.noise(x / 26 + 9, z / 26));
      h += crest * crest * 4.5 * smoothstep(0.35, 0.85, ridge);
    }
    if (dunes > 0) h += dunes * this.dune(x, z);
    if (mesas > 0) h += mesas * this.mesa(x, z);
    return h;
  }

  /** Mesas de 0 a 1 em quatro patamares de parede quase reta, com um leito seco serpenteando entre elas. */
  private mesa(x: number, z: number): number {
    const n = this.simplex, m = n.noise(x / 74 - 33, z / 74 + 21) + n.noise(x / 17, z / 17 - 60) * 0.12;
    const q = 4 * smoothstep(-0.35, 0.6, m), k = Math.floor(q);
    const bed = 1 - smoothstep(0.04, 0.17, Math.abs(n.noise(x / 85 + 140, z / 85 - 9)));
    return ((k + smoothstep(0.72, 1, q - k)) / 4) * (1 - bed) - 0.12 * bed;
  }

  /** Dunas de 0 a 1: sobem devagar contra o vento e caem ingremes do outro lado, com a crista sinuosa. */
  private dune(x: number, z: number): number {
    const n = this.simplex, u = (x * 0.86 + z * 0.51) / 17 + n.noise(x / 34 + 70, z / 34) * 0.75, t = u - Math.floor(u);
    const slope = t < 0.72 ? smoothstep(0, 0.72, t) : 1 - smoothstep(0.72, 1, t);
    return slope * (0.45 + 0.55 * smoothstep(-0.6, 0.5, n.noise(x / 48 - 15, z / 48 + 90)));
  }

  private share(x: number, z: number, of: (def: BiomeDef) => number): number { return blend(this.biome(x, z, this.mix), of); }

  /** Quanto a coluna e trilha: a linha de zero de um ruido lento serpenteia sem nunca acabar. */
  private pathAt(x: number, z: number): number {
    const bend = (value2(x / 4, z / 4, this.seed + 5) - 0.5) * 0.02;
    return 1 - smoothstep(0.016, 0.036, Math.abs(this.simplex.noise(x / 64 - 20, z / 64 + 80) + bend));
  }

  // ─── Construcoes ───────────────────────────────────────────────────────────

  /** O terreno como quem escolhe um lugar o ve: ver `settle.ts`. */
  private readonly land: Land = {
    sow: (salt) => this.seed + salt,
    natural: (x, z) => this.hills(x, z),
    trail: (x, z) => this.pathAt(x, z) * this.share(x, z, (b) => b.trail ?? 1),
    // O ruido cresce uns 4 centesimos por metro perto da linha de zero.
    trailDistance: (x, z) => (this.share(x, z, (b) => b.trail ?? 1) < 0.3 ? 20 : Math.abs(this.simplex.noise(x / 64 - 20, z / 64 + 80)) * 26),
    ponds: (x, z, reach) => this.pondsNear(x, z, x, z, reach),
    blocked: (x, z, margin) => this.inFall(x, z, margin),
    dominant: (x, z) => {
      const w = this.biome(x, z, this.mix);
      let index = 0;
      for (let i = 1; i < BIOME_COUNT; i++) if (w[i] > w[index]) index = i;
      return { index, weight: w[index] };
    }
  };

  /** `dry`: so os marcos de que a agua desvia, e nao os que ficam de pe nela. */
  private nearLarge(x: number, z: number, margin: number, dry = false): boolean {
    let near = false;
    eachCell(x, z, x, z, LARGE_CELL, 40, (cx, cz) => {
      const c = this.larges.get(cx, cz);
      if (c && !(dry && c.def.wades) && Math.hypot(c.x - x, c.z - z) < c.r + margin + 3) near = true;
    });
    return near;
  }

  /** Se ja ha uma dessas num lugar por perto: uma coisa isolada nao o repete. */
  private repeated(def: StructureDef, x: number, z: number): boolean {
    let found = false;
    eachCell(x, z, x, z, LARGE_CELL, 65, (cx, cz) => {
      if (!found) found = this.places.get(cx, cz).sites.some((s) => s.def === def && Math.hypot(s.x - x, s.z - z) < 65);
    });
    return found;
  }

  private nearPlace(x: number, z: number, margin: number): boolean {
    let near = false;
    eachCell(x, z, x, z, LARGE_CELL, 20, (cx, cz) => {
      if (!near) near = this.places.get(cx, cz).sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + margin);
    });
    return near;
  }

  /** O coracao do lugar com historia mais perto do ponto, se ha um na celula. */
  public heartNear(x: number, z: number): Site | null { return this.larges.get(Math.floor(x / LARGE_CELL), Math.floor(z / LARGE_CELL)); }

  /** Se um lago passa por baixo de uma construcao: a ponte dele nao cabe. */
  public builtOver(p: Pond): boolean {
    return this.sitesNear(p.x, p.z, p.x, p.z, p.r * 1.5).some(q => Math.hypot(q.x - p.x, q.z - p.z) < q.r + p.r * 1.45);
  }

  public sitesNear(x0: number, z0: number, x1: number, z1: number, reach: number): Site[] {
    const found: Site[] = [];
    this.settled(x0, z0, x1, z1, reach, ({ sites }) => {
      for (const s of sites) if (s.x > x0 - reach - s.r && s.x < x1 + reach + s.r && s.z > z0 - reach - s.r && s.z < z1 + reach + s.r) found.push(s);
    });
    return found;
  }

  private roadsNear(x0: number, z0: number, x1: number, z1: number, reach: number): Road[] {
    const found: Road[] = [];
    this.settled(x0, z0, x1, z1, reach, ({ roads }) => {
      for (const g of roads) if (Math.max(g.ax, g.bx) > x0 - reach && Math.min(g.ax, g.bx) < x1 + reach && Math.max(g.az, g.bz) > z0 - reach && Math.min(g.az, g.bz) < z1 + reach) found.push(g);
    });
    return found;
  }

  private settled(x0: number, z0: number, x1: number, z1: number, reach: number, visit: (s: Settled) => void): void {
    eachCell(x0, z0, x1, z1, LARGE_CELL, reach + 20, (cx, cz) => visit(this.places.get(cx, cz)));
    eachCell(x0, z0, x1, z1, SMALL_CELL, reach + LONE_REACH, (cx, cz) => visit(this.lones.get(cx, cz)));
  }

  /** A construcao desse tipo mais proxima do ponto, a ate `reach` metros. */
  public nearestSite(def: StructureDef, x: number, z: number, reach: number): Site | null {
    const homes = BIOMES.map((b) => { const a = architectureOf(b.id); return a.large.includes(def) || a.small.includes(def); });
    let best: Site | null = null, least = reach;
    for (const [size, cells] of [[LARGE_CELL, this.places], [SMALL_CELL, this.lones]] as const) {
      const cx = Math.floor(x / size), cz = Math.floor(z / size);
      // Em aneis de celulas, ate nenhuma mais longe poder ganhar.
      for (let r = 0; (r - 1) * size < least; r++) for (let i = -r; i <= r; i++) for (let k = -r; k <= r; k += Math.abs(i) === r ? 1 : Math.max(1, r * 2)) {
        const w = this.biome((cx + i + 0.5) * size, (cz + k + 0.5) * size, this.mix);
        if (!homes.some((has, b) => has && w[b] > 0)) continue;
        for (const s of cells.get(cx + i, cz + k).sites) {
          const d = s.def === def ? Math.hypot(s.x - x, s.z - z) : Infinity;
          if (d < least) { least = d; best = s; }
        }
      }
    }
    return best;
  }

  // ─── Lagos ─────────────────────────────────────────────────────────────────

  private makePond(cx: number, cz: number): Pond | null {
    const d = new Dice(cx, cz, this.seed + 303);
    const x = (cx + d.range(0.36, 0.64)) * POND_CELL, z = (cz + d.range(0.36, 0.64)) * POND_CELL;
    if (!d.chance(this.share(x, z, (b) => b.ponds))) return null;
    const r = d.range(3.8, 7.2);
    // Lagos mandam nas construcoes pequenas (que desviam deles), os marcos mandam nos lagos.
    if (this.nearLarge(x, z, r * 2, true)) return null;
    // A agua fica logo abaixo do ponto mais baixo da margem: o lago nunca precisa de represa.
    let level = Infinity;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      level = Math.min(level, this.hills(x + Math.cos(a) * r * 1.2, z + Math.sin(a) * r * 1.2));
    }
    return { x, z, r, level: level - 0.12, salt: this.seed + cx * 7 + cz * 11 };
  }

  /** Uma poca rasa: so onde ha chao para ela entre os lagos, que mandam nela. */
  private makePool(cx: number, cz: number): Pond | null {
    const d = new Dice(cx, cz, this.seed + 313);
    const x = (cx + d.range(0.4, 0.6)) * POOL_CELL, z = (cz + d.range(0.4, 0.6)) * POOL_CELL;
    const share = this.share(x, z, (b) => b.pools ?? 0);
    if (share < 0.3 || !d.chance(share)) return null;
    const r = d.range(1.7, 2.5);
    if (this.nearLarge(x, z, r * 2, true) || this.inFall(x, z, r * 2)) return null;
    let clear = true;
    eachCell(x, z, x, z, POND_CELL, 18, (px, pz) => {
      const p = this.ponds.get(px, pz);
      if (p && Math.hypot(p.x - x, p.z - z) < p.r * 1.95 + r * 1.5) clear = false;
    });
    if (!clear) return null;
    let level = Infinity;
    for (let i = 0; i < 8; i++) level = Math.min(level, this.hills(x + Math.cos(i * 0.785) * r * 1.2, z + Math.sin(i * 0.785) * r * 1.2));
    return { x, z, r, level: level - 0.1, salt: this.seed + cx * 19 + cz * 23 };
  }

  public pondsNear(x0: number, z0: number, x1: number, z1: number, reach: number): Pond[] {
    const found: Pond[] = [];
    const add = (p: Pond | null) => { if (p && p.x > x0 - reach && p.x < x1 + reach && p.z > z0 - reach && p.z < z1 + reach) found.push(p); };
    eachCell(x0, z0, x1, z1, POND_CELL, reach, (cx, cz) => add(this.ponds.get(cx, cz)));
    // O alcance dos lagos e folgado demais para uma poca.
    eachCell(x0, z0, x1, z1, POOL_CELL, Math.min(reach, 7), (cx, cz) => add(this.pools.get(cx, cz)));
    return found;
  }

  // ─── Cachoeiras ────────────────────────────────────────────────────────────

  private keepPond(cx: number, cz: number): Pond | null {
    const p = this.rawPonds.get(cx, cz);
    if (!p) return null;
    return this.fallsNear(p.x, p.z, p.x, p.z).some(f => f.pond !== p && inFall(f, p.x, p.z, p.r * 1.75)) ? null : p;
  }

  /** Quanto um lago serve para a primeira vista do mundo. */
  public pondAppeal(p: Pond): number {
    return this.biome(p.x, p.z, this.mix)[HOME] + p.r / 25 - Math.hypot(p.x, p.z) / 400;
  }

  /** A cachoeira do lago onde se nasce: existe sempre que algum lago de perto tenha encosta para ela. */
  public homeFall(): Fall | null {
    if (this.home !== undefined) return this.home;
    const ponds: Pond[] = [];
    eachCell(-90, -90, 90, 90, POND_CELL, 0, (cx, cz) => {
      const p = this.rawPonds.get(cx, cz);
      if (p && Math.abs(p.x) < 90 && Math.abs(p.z) < 90) ponds.push(p);
    });
    ponds.sort((a, b) => this.pondAppeal(b) - this.pondAppeal(a));
    this.home = null;
    for (const p of ponds) if ((this.home = this.fallInto(p))) break;
    return this.home;
  }

  private makeFall(cx: number, cz: number): Fall | null {
    const d = new Dice(cx, cz, this.seed + 1212);
    if (!d.chance(0.6)) return null;
    // Um lago do meio da celula: duas cachoeiras vizinhas nunca encostam.
    const p = this.rawPonds.get(cx * FALL_PONDS + 1 + Math.floor(d.next() * 2), cz * FALL_PONDS + 1 + Math.floor(d.next() * 2));
    return p && this.fallInto(p);
  }

  private keepFall(cx: number, cz: number): Fall | null {
    const f = this.rawFalls.get(cx, cz), home = this.homeFall();
    if (!f || (home && Math.hypot(home.pond.x - f.pond.x, home.pond.z - f.pond.z) < 80)) return null;
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      if (!ox && !oz) continue;
      const o = this.rawFalls.get(cx + ox, cz + oz);
      // Perto demais uma da outra: fica a de sorteio maior, e as duas concordam sobre qual e.
      if (o && Math.hypot(o.pond.x - f.pond.x, o.pond.z - f.pond.z) < 80 && hash2(cx + ox, cz + oz, this.seed + 1213) > hash2(cx, cz, this.seed + 1213)) return null;
    }
    return f;
  }

  /** Encaixa uma cachoeira que desagua no lago, do lado em que o terreno mais sobe. */
  private fallInto(p: Pond): Fall | null {
    const d = new Dice(Math.round(p.x * 11), Math.round(p.z * 11), this.seed + 1214);
    const far = p.r * 1.3 + 3.4 + d.range(5, 6.5);
    let best: { x: number; z: number; fx: number; fz: number; rise: number } | null = null;
    for (const [fx, fz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const x = p.x - fx * far, z = p.z - fz * far;
      if (this.nearLarge(x - fx * 8, z - fz * 8, 22)) continue;
      const rise = this.hills(x - fx * 7, z - fz * 7) - p.level, foot = this.hills(x + fx, z + fz) - p.level;
      // Um pe de serra alto demais viraria um canion ate o lago.
      if (foot > 3.2 || foot < -0.6) continue;
      if (!best || rise > best.rise) best = { x, z, fx, fz, rise };
    }
    if (!best) return null;
    const low = p.level + clamp(this.hills(best.x + best.fx, best.z + best.fz) - 0.3 - p.level, 0.36, 0.75);
    const f = {
      x: best.x, z: best.z, fx: best.fx, fz: best.fz, low, end: p.level, high: low + d.range(5.4, 7.6),
      half: d.range(0.85, 1.2), pond: p, salt: p.salt + 77
    };
    return { ...f, ...traceOutlet(f, d) };
  }

  public fallsNear(x0: number, z0: number, x1: number, z1: number, reach = 0): Fall[] {
    const found: Fall[] = [], size = FALL_PONDS * POND_CELL, r = FALL_REACH + reach + 4;
    const add = (f: Fall | null) => { if (f && f.x > x0 - r && f.x < x1 + r && f.z > z0 - r && f.z < z1 + r) found.push(f); };
    add(this.homeFall());
    eachCell(x0, z0, x1, z1, size, r, (cx, cz) => add(this.falls.get(cx, cz)));
    return found;
  }

  private inFall(x: number, z: number, margin: number): boolean {
    return this.fallsNear(x, z, x, z, margin).some(f => inFall(f, x, z, margin));
  }

  private shoreOf(p: Pond, x: number, z: number): number {
    const d = Math.hypot(x - p.x, z - p.z) / p.r;
    return d + (value2(x / 2.6, z / 2.6, p.salt) - 0.5) * 0.55 * Math.min(1, d * 2);
  }

  // ─── Riachos ───────────────────────────────────────────────────────────────

  /**
   * Liga dois lagos vizinhos, do mais alto ao mais baixo, em degraus: agua parada em cada trecho
   * e uma queda de poucos centimetros entre eles. Assim o riacho nasce em repouso, sem acordar o
   * simulador de fluidos.
   */
  private makeStream(cx: number, cz: number, ox: number, oz: number): Reach[] {
    let a = this.ponds.get(cx, cz), b = this.ponds.get(cx + ox, cz + oz);
    const d = new Dice(cx * 2 + ox, cz * 2 + oz, this.seed + 1111);
    if (!a || !b || !d.chance(0.8)) return [];
    if (a.level < b.level) [a, b] = [b, a];
    const length = Math.hypot(b.x - a.x, b.z - a.z), n = Math.round(length / 0.8), px = -(b.z - a.z) / length, pz = (b.x - a.x) / length;
    const phase = d.next() * 6.28, bend = d.range(1.6, 3), waves = d.range(1.2, 2.2);
    const pts = Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n, off = Math.sin(t * Math.PI) * bend * Math.sin(t * Math.PI * 2 * waves + phase);
      return { x: lerp(a!.x, b!.x, t) + px * off, z: lerp(a!.z, b!.z, t) + pz * off };
    });
    for (let i = 0; i <= n; i += 2) {
      const { x, z } = pts[i];
      if (this.inFall(x, z, 2.5)) return [];
      // A agua do riacho e a de uma poca tem alturas diferentes: onde se cruzassem, uma vazaria na outra.
      if (this.pondsNear(x, z, x, z, 6).some(p => p !== a && p !== b && this.shoreOf(p, x, z) < 2)) return [];
      if (this.sitesNear(x, z, x, z, 4).some(s => Math.hypot(s.x - x, s.z - z) < s.r + 4)) return [];
      for (const c of this.cavesNear(x, z, x, z)) {
        if (!c.entrance) continue;
        if (Math.hypot(c.entrance.hill.x - x, c.entrance.hill.z - z) < c.entrance.hill.r + 2.5) return [];
        if (c.paths[0].some(p => Math.hypot(p.x - x, p.z - z) < 4 && p.y + TUNNEL_CLEAR > this.basin(x, z) - 2 - STREAM_SEAL)) return [];
      }
    }
    // Desce com o terreno e nunca sobe.
    const levels: number[] = [];
    let run = a.level;
    for (const { x, z } of pts) {
      const h = Math.min(this.basin(x, z), this.basin(x + px * 1.1, z + pz * 1.1), this.basin(x - px * 1.1, z - pz * 1.1));
      run = Math.max(b.level, Math.min(run, h - 0.2));
      if (this.basin(x, z) - run > 1.9) return [];
      levels.push(run);
    }
    const out: Reach[] = [], STEP = 4;
    let above = a.level;
    for (let i = 0; i < n; i++) {
      const group = Math.floor(i / STEP) * STEP, level = levels[Math.min(n, group + STEP)];
      const next = levels[Math.min(n, group + STEP * 2)];
      const first = i === group && above - level > 0.03;
      out.push({
        ax: pts[i].x, az: pts[i].z, bx: pts[i + 1].x, bz: pts[i + 1].z,
        half: 0.42 + 0.35 * value2(i / 3, phase, this.seed + 12), level, from: first ? above : level, drops: (i + 1) % STEP === 0 && level - next > 0.03
      });
      if (i === group + STEP - 1) above = level;
    }
    return out;
  }

  /** O morro ja rebaixado em volta dos lagos: e por ele que o riacho desce. */
  private basin(x: number, z: number): number {
    let h = this.hills(x, z);
    for (const p of this.pondsNear(x, z, x, z, 17)) {
      const e = this.shoreOf(p, x, z);
      if (e < 2) h = Math.min(h, p.level + 0.2 + Math.max(0, e - 1) * p.r * 0.75);
    }
    return h;
  }

  private streamsNear(x0: number, z0: number, x1: number, z1: number, reach: number): Reach[] {
    const found: Reach[] = [];
    const add = (g: Reach) => {
      if (Math.max(g.ax, g.bx) > x0 - reach && Math.min(g.ax, g.bx) < x1 + reach && Math.max(g.az, g.bz) > z0 - reach && Math.min(g.az, g.bz) < z1 + reach) found.push(g);
    };
    eachCell(x0, z0, x1, z1, POND_CELL, POND_CELL + 4, (cx, cz) => {
      this.streamsEast.get(cx, cz).forEach(add);
      this.streamsSouth.get(cx, cz).forEach(add);
    });
    return found;
  }

  // ─── Cavernas ──────────────────────────────────────────────────────────────

  private chamberOf(cx: number, cz: number): CavePoint {
    const d = new Dice(cx, cz, this.seed + 404);
    const x = (cx + d.range(0.3, 0.7)) * CAVE_CELL, z = (cz + d.range(0.3, 0.7)) * CAVE_CELL;
    return { x, y: this.hills(x, z) - d.range(8.5, 11), z, r: d.range(2.8, 4.2) };
  }

  private makeCave(cx: number, cz: number): CaveSystem {
    const d = new Dice(cx, cz, this.seed + 505);
    const chamber = this.chamberOf(cx, cz);
    const paths: CavePoint[][] = [];

    let entrance: CaveSystem['entrance'] = null;
    for (let i = 0; i < 8 && !entrance; i++) {
      const a = d.next() * Math.PI * 2, length = d.range(17, 21);
      const x = chamber.x + Math.cos(a) * length, z = chamber.z + Math.sin(a) * length;
      const hill = { x: chamber.x + Math.cos(a) * (length - 5), z: chamber.z + Math.sin(a) * (length - 5), r: d.range(4, 5) };
      const clear = this.pondsNear(x, z, x, z, 18).every(p =>
        this.shoreOf(p, x, z) > 1.9 && this.shoreOf(p, hill.x, hill.z) > 2.1);
      if (!clear || this.inFall(x, z, 3) || this.inFall(hill.x, hill.z, 6)) continue;
      if (this.sitesNear(x, z, x, z, 9).length > 0) continue;
      const path = this.tunnel({ x, y: this.hills(x, z), z, r: 1.15 }, chamber, 1.4, d);
      if (path.some(q => this.inFall(q.x, q.z, 1.5))) continue;
      // Debaixo de lago e de construcao a rocha fica fechada (ver `sealOf`): o tunel nao pode passar ali raso.
      const blocked = path.some(q =>
        this.pondsNear(q.x, q.z, q.x, q.z, 17).some(p => Math.hypot(p.x - q.x, p.z - q.z) < p.r * 2 + 0.8 && q.y + TUNNEL_CLEAR > p.level - POND_SEAL) ||
        this.sitesNear(q.x, q.z, q.x, q.z, 2).some(p => Math.hypot(p.x - q.x, p.z - q.z) < p.r + 2 && q.y + TUNNEL_CLEAR > Math.min(p.level, p.low) - SITE_SEAL));
      if (blocked) continue;
      entrance = { x, z, hill };
      paths.push(path);
    }
    for (const [ox, oz] of [[1, 0], [0, 1]]) {
      if (d.chance(0.8)) paths.push(this.tunnel(chamber, this.chamberOf(cx + ox, cz + oz), 3.2, d));
    }
    return { chamber, paths, entrance };
  }

  /** Tunel que serpenteia entre dois pontos, com largura de gente. */
  private tunnel(a: CavePoint, b: CavePoint, sway: number, d: Dice): CavePoint[] {
    const length = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(4, Math.round(length / 1.1));
    const px = -(b.z - a.z) / length, pz = (b.x - a.x) / length;
    const w1 = d.range(1, 2), w2 = d.range(2.2, 3.6), phase = d.next() * 6.28;
    const out: CavePoint[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, hold = Math.sin(t * Math.PI);
      const off = hold * sway * (Math.sin(t * Math.PI * 2 * w1 + phase) * 0.7 + Math.sin(t * Math.PI * 2 * w2) * 0.4);
      out.push({
        x: lerp(a.x, b.x, t) + px * off, z: lerp(a.z, b.z, t) + pz * off,
        y: lerp(a.y, b.y, t), r: 0.95 + 0.4 * hash2(i, Math.round(phase * 1000), this.seed + 6)
      });
    }
    return out;
  }

  public cavesNear(x0: number, z0: number, x1: number, z1: number): CaveSystem[] {
    const found: CaveSystem[] = [];
    // Um tunel vai ate a camara da celula seguinte e ainda balanca para os lados.
    eachCell(x0, z0, x1, z1, CAVE_CELL, CAVE_CELL + 4, (cx, cz) => found.push(this.caves.get(cx, cz)));
    return found;
  }

  // ─── Degraus ───────────────────────────────────────────────────────────────

  private makePad(cx: number, cz: number): Pad | null {
    const d = new Dice(cx, cz, this.seed + 606);
    const x = (cx + d.next()) * PAD_CELL, z = (cz + d.next()) * PAD_CELL;
    if (!d.chance(this.share(x, z, (b) => b.pads))) return null;
    const lift = d.range(0, 0.5), r = d.range(0.9, 2.1), salt = Math.floor(d.next() * 1e6);
    let top = this.hills(x, z) + lift;
    for (const p of this.pondsNear(x, z, x, z, 17)) {
      const e = this.shoreOf(p, x, z);
      if (e < 0.55 || (e < 0.85 && d.chance(0.7))) return null;
      if (e < 2) top = Math.min(top, p.level + 0.16 + lift * 0.5 + Math.max(0, e - 1) * p.r * 0.7);
      if (e < 1.25) top = Math.max(top, p.level + 0.12);
    }
    return { x, z, r, top: Math.round(top / 0.12) * 0.12, salt };
  }

  // ─── Coluna ────────────────────────────────────────────────────────────────

  /** Junta o que mexe no chao de uma area. Dar uma area maior nao muda o resultado. */
  public nearby(x0: number, z0: number, x1: number, z1: number): Nearby {
    const pads: Pad[] = [];
    eachCell(x0, z0, x1, z1, PAD_CELL, 2.4, (cx, cz) => {
      const p = this.pads.get(cx, cz);
      if (p) pads.push(p);
    });
    const hills = this.cavesNear(x0, z0, x1, z1).flatMap(c => c.entrance ? [c.entrance.hill] : [])
      .filter(h => h.x > x0 - 6 && h.x < x1 + 6 && h.z > z0 - 6 && h.z < z1 + 6);
    return { ponds: this.pondsNear(x0, z0, x1, z1, 17), streams: this.streamsNear(x0, z0, x1, z1, 3), pads, sites: this.sitesNear(x0, z0, x1, z1, 9), roads: this.roadsNear(x0, z0, x1, z1, 2), falls: this.fallsNear(x0, z0, x1, z1), hills };
  }

  public column(x: number, z: number, near: Nearby = this.nearby(x, z, x, z)): Column {
    const biome = this.biome(x, z);
    const smooth = this.hills(x, z, biome);
    let ground = smooth + (value2(x / 0.55, z / 0.55, this.seed + 1) - 0.5) * 0.09;
    let site = 0;
    // O terreno passa por baixo e em volta de uma construcao como sempre foi: so o piso dela e cortado, com um
    // barranco curto do lado de cima. Do lado de baixo, quem desce ate o chao e o alicerce (`buildings.ts`).
    for (const s of near.sites) {
      const far = Math.hypot(x - s.x, z - s.z);
      if (far > s.r + 6) continue;
      const { def } = s;
      if (def.bare && far < def.bare * 1.5) { const [lx, lz] = toLocal(s, x, z); if (Math.max(Math.abs(lx), Math.abs(lz)) < def.bare) site = Math.max(site, 0.99); }
      if (!def.foot) { if (def.half > 1) site = Math.max(site, 0.7 * (1 - smoothstep(s.r * 0.8, s.r, far))); continue; }
      const [lx, lz] = toLocal(s, x, z), e = footDistance(def, lx, lz), floor = s.level - 0.06;
      if (e <= 0) { ground = Math.min(ground, floor); site = 1; continue; }
      let bank = Math.max(0, e - 0.15) * 1.5;
      site = Math.max(site, 0.7 * (1 - smoothstep(0.7, 1.5, e)));
      if (def.door && lz > def.door[1] - 0.3 && Math.abs(lx - def.door[0]) < 1.6) {
        // Diante da porta o corte abre em rampa, para se poder entrar.
        const out = Math.max(0, lz - def.door[1]);
        bank = Math.min(bank, out * 0.32 + Math.max(0, Math.abs(lx - def.door[0]) - 0.9) * 1.6);
        if (out < 3) site = Math.max(site, 0.7);
      }
      ground = Math.min(ground, floor + bank);
      if (def.yard) site = Math.max(site, 0.7 * (1 - smoothstep(s.r * 0.8, s.r, far)));
    }

    let rock = smoothstep(0.55, 0.8, blend(biome, (b) => b.rock ?? 0) + (value2(x / 1.7, z / 1.7, this.seed + 2) - 0.5) * 0.5);
    for (const h of near.hills) {
      const d = Math.hypot(x - h.x, z - h.z) / h.r + (value2(x / 1.1, z / 1.1, this.seed + 3) - 0.5) * 0.4;
      if (d >= 1.1) continue;
      ground += 3.6 * (1 - smoothstep(0.45, 1, d)) + 0.5 * (value2(x / 0.7, z / 0.7, this.seed + 4) - 0.5) * (1 - smoothstep(0.7, 1.1, d));
      rock = Math.max(rock, 1 - smoothstep(0.8, 1.08, d));
    }

    const road = near.roads.length ? roadAt(near.roads, x, z, this.seed) * (site === 1 ? 0 : 1) : 0;
    rock *= 1 - road;
    const path = Math.max(road, this.pathAt(x, z) * (1 - rock) * blend(biome, (b) => b.trail ?? 1) * (site === 1 ? 0 : 1));
    let shore = 9, pond: Pond | null = null;
    for (const p of near.ponds) {
      const e = this.shoreOf(p, x, z);
      if (e < shore) { shore = e; pond = p; }
      if (e >= 1 && e < 2) ground = Math.min(ground, p.level + 0.2 + (e - 1) * p.r * 0.75);
    }
    const inside = pond !== null && shore < 1;
    if (inside) ground = pond!.level - 0.14 - 1.05 * smoothstep(1, 0.5, shore) - 0.12 * value2(x / 0.8, z / 0.8, this.seed + 8);

    // Degraus: a uniao de discos planos da as bordas lobadas, uma por cima da outra.
    const keep = Math.max(path * (inside ? 0 : 1), site);
    if (keep < 0.6) {
      let best = -Infinity;
      for (const p of near.pads) {
        const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
        if (d > p.r * 1.2 || p.top <= best) continue;
        const r = p.r * (0.86 + 0.28 * value2(x / 0.5, z / 0.5, p.salt));
        if (d >= r) continue;
        // Os ultimos centimetros caem em curva: borda de grama, nao quina de caixa.
        const lip = Math.max(0, 1 - (r - d) / 0.14);
        best = Math.max(best, p.top - 0.11 * lip * lip);
      }
      if (best > ground) ground = best;
    }
    ground -= 0.07 * path;

    // Por ultimo, a margem: em volta da agua o chao fica sempre acima dela, senao o lago vaza.
    for (const p of near.ponds) {
      const e = this.shoreOf(p, x, z);
      if (e >= 1 && e < 1.9) ground = Math.max(ground, p.level + 0.1 - Math.max(0, e - 1.3) * p.r * 0.5);
    }
    let drop = -Infinity, flow = 0;
    let water = inside && ground < pond!.level ? pond!.level : -Infinity;

    if (!inside && near.streams.length > 0) {
      let best: Reach | null = null, bestE = Infinity, along = 0, bestBehind = false;
      const wobble = (value2(x / 0.6, z / 0.6, this.seed + 13) - 0.5) * 0.3;
      for (const g of near.streams) {
        const dx = g.bx - g.ax, dz = g.bz - g.az, raw = ((x - g.ax) * dx + (z - g.az) * dz) / (dx * dx + dz * dz), t = Math.max(0, Math.min(1, raw));
        const d = Math.hypot(x - g.ax - dx * t, z - g.az - dz * t) + wobble, e = d < g.half ? d / g.half : 1 + (d - g.half) / 0.9;
        // Onde dois riachos se tocam vale o mais baixo, senao um derrama no outro.
        // Antes do comeco de um trecho que nasce de um degrau a agua ainda e a do trecho de cima: sem isso
        // a ponta redonda dele viraria meio disco macico de agua caindo.
        const behind = raw < 0 && g.from > g.level;
        const wins = best && e < 1 && bestE < 1
          ? (behind !== bestBehind ? bestBehind : e < bestE - 1e-9 || g.level < best.level)
          : e < bestE - 1e-9;
        if (wins) { best = g; bestE = e; along = t; bestBehind = behind; }
      }
      if (best && bestE < 1) {
        const length = Math.hypot(best.bx - best.ax, best.bz - best.az);
        const fall = best.from > best.level && along * length < 0.09, lip = best.drops && (1 - along) * length < 0.3;
        water = fall ? best.from : best.level;
        drop = fall ? best.level : -Infinity;
        // Quem alimenta o riacho e o lago de cima; encostado num lago, a agua dele basta.
        flow = shore < 1.14 ? FLOW_SOURCE : FLOW_RUN + (((Math.round(Math.atan2(best.bz - best.az, best.bx - best.ax) / (Math.PI / 4)) % 8) + 8) % 8);
        // A soleira leva ao menos um voxel de agua ate a borda, no maior tamanho de voxel tambem.
        ground = lip ? best.level - 0.1 : best.level - 0.12 - 0.26 * (1 - bestE * bestE);
        shore = 0.62 + 0.38 * bestE;
        rock = 0;
      } else if (best && bestE < 3 && shore > 1.2) {
        ground = Math.min(ground, best.level + 0.14 + (bestE - 1) * 0.95);
        if (bestE < 1.7) ground = Math.max(ground, Math.max(best.level, best.from) + 0.09);
        shore = Math.min(shore, bestE);
      }
    }
    const c: Column = { ground, water, drop, flow, wet: 0, shore, path, rock, site, biome };
    for (const f of near.falls) shapeFall(f, x, z, c);
    return c;
  }

  public ground(x: number, z: number): number { return this.column(x, z).ground; }

  /** Distancia a boca de caverna mais proxima, em metros, ate `reach`. */
  public mouthDistance(x: number, z: number, reach: number): number {
    let best = reach;
    for (const c of this.cavesNear(x, z, x, z)) {
      if (!c.entrance) continue;
      const path = c.paths[0];
      for (let i = 0; i < 7 && i < path.length; i++) best = Math.min(best, Math.hypot(path[i].x - x, path[i].z - z));
    }
    return best;
  }
}

