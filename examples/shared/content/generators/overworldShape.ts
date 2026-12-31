import {
  BIOMES, CLIMATE_BIOMES, biomeAtClimate, biomeWeights, blendedRelief, smooth,
  type OverworldBiome, type Simplex
} from './overworldBiomes';

/** Altura total do mundo de superfície (o topo útil do terreno). */
export const GLOBAL_HEIGHT = 128;

/** Nível do mar derivado da altura global. */
export const SEA_LEVEL = Math.floor(GLOBAL_HEIGHT * 0.25);

/** Daqui para cima, o terreno e montanha. */
const MOUNTAIN_Y = 72;

/** Inteiro bem misturado de uma coluna, no intervalo [0, 1). O mesmo em qualquer chunk. */
export function columnHash(seed: number, x: number, z: number, salt: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ Math.imul(seed + salt * 7919, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface VolcanoInfo {
  x: number;
  z: number;
  radius: number;
  height: number;
  craterR: number;
  craterDepth: number;
  exists: boolean;
}

export const VOLCANO_CELL = 640;

/**
 * Large-scale cell grid for volcanoes (640x640 blocks).
 * Volcanoes are rare, epic geological landmarks rather than cluttering every turn.
 */
export function getVolcanoInCell(cellX: number, cellZ: number): VolcanoInfo {
  // Epic volcano landmark at cell (1, 1) around (720, 720)
  if (cellX === 1 && cellZ === 1) {
    return {
      x: cellX * VOLCANO_CELL + 120,
      z: cellZ * VOLCANO_CELL + 120,
      radius: 68,
      height: 66,
      craterR: 14,
      craterDepth: 18,
      exists: true,
    };
  }

  const h1 = Math.sin(cellX * 127.1 + cellZ * 311.7) * 43758.5453123;
  const r1 = h1 - Math.floor(h1);
  const h2 = Math.sin((cellX + 43.1) * 269.5 + (cellZ + 17.3) * 183.3) * 43758.5453123;
  const r2 = h2 - Math.floor(h2);
  const h3 = Math.sin((cellX + 91.7) * 419.2 + (cellZ + 53.9) * 371.1) * 43758.5453123;
  const r3 = h3 - Math.floor(h3);

  // ~25% of 640x640 cells contain a volcano
  const exists = r3 > 0.75;
  const x = cellX * VOLCANO_CELL + 80 + Math.floor(r1 * (VOLCANO_CELL - 160));
  const z = cellZ * VOLCANO_CELL + 80 + Math.floor(r2 * (VOLCANO_CELL - 160));
  const radius = 54 + Math.floor(r1 * 18);
  const height = 54 + Math.floor(r2 * 22);
  const craterR = 12 + Math.floor(r3 * 4);
  const craterDepth = 16;

  return { x, z, radius, height, craterR, craterDepth, exists };
}

/** Uma lagoa entre as dunas. */
export interface Oasis { x: number; z: number; radius: number; water: number }

export const OASIS_CELL = 240;

/** Tudo que a superficie sabe de uma coluna. */
export interface Column {
  /** O ultimo bloco solido do terreno, com vulcao. */
  height: number;
  /** O mesmo sem o cone do vulcao: e por onde as cavernas medem a profundidade. */
  ground: number;
  /** Ate onde vai a agua, se passar de `height`. */
  water: number;
  biome: OverworldBiome;
  temp: number;
  moisture: number;
  /** Quanto o bioma domina a mistura do relevo, de 0 a 1: cai perto da divisa. */
  strength: number;
  /** No cone do vulcao, e nao so na cinza em volta. */
  onCone: boolean;
  lava: 'none' | 'flow' | 'caldera';
}

const TILE = 16;
const MAX_TILES = 96;

/**
 * A superficie do mundo padrao: altura, agua e bioma de qualquer coluna, a partir so da semente e da
 * posicao.
 *
 * E a unica fonte dessas respostas. Terreno, arvores, cavernas, clima, nascimento e comandos leem
 * daqui, entao concordam entre si inclusive em colunas fora do chunk que esta sendo gerado.
 */
export class OverworldShape {
  /** Colunas prontas, em ladrilhos alinhados ao mundo: os chunks de uma pilha e os vizinhos dividem. */
  private readonly tiles = new Map<string, Array<Column | undefined>>();
  private lastTile: Array<Column | undefined> = [];
  private lastTx = NaN;
  private lastTz = NaN;
  private readonly volcanoes = new Map<string, VolcanoInfo>();
  private readonly oases = new Map<string, Oasis | null>();

  private readonly climate = new Float64Array(3);
  private readonly weights = new Float64Array(CLIMATE_BIOMES.length);

  constructor(public readonly seed: number, public readonly noise: Simplex) {}

  public at(x: number, z: number): Column {
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE);
    if (tx !== this.lastTx || tz !== this.lastTz) {
      const key = `${tx},${tz}`;
      let tile = this.tiles.get(key);
      if (tile) this.tiles.delete(key);
      else {
        tile = new Array(TILE * TILE);
        if (this.tiles.size >= MAX_TILES) this.tiles.delete(this.tiles.keys().next().value!);
      }
      this.tiles.set(key, tile); // no fim da fila: o mais antigo sai primeiro
      this.lastTile = tile;
      this.lastTx = tx;
      this.lastTz = tz;
    }
    const i = (z - tz * TILE) * TILE + x - tx * TILE;
    return this.lastTile[i] ??= this.compute(x, z);
  }

  /** So o bioma do clima, sem relevo, vulcao nem oasis: barato, para procurar longe. */
  public climateBiomeAt(x: number, z: number): OverworldBiome {
    this.sampleClimate(x, z);
    return biomeAtClimate(this.climate[0], this.climate[1], this.climate[2]);
  }

  /** Os pesos da mistura numa coluna, na ordem de `CLIMATE_BIOMES`. */
  public weightsAt(x: number, z: number): Float64Array {
    this.sampleClimate(x, z);
    biomeWeights(this.climate, this.weights);
    return this.weights;
  }

  public volcanoNear(x: number, z: number, margin: number): VolcanoInfo | null {
    const cx = Math.floor(x / VOLCANO_CELL), cz = Math.floor(z / VOLCANO_CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const v = this.volcano(cx + dx, cz + dz);
        if (!v.exists) continue;
        const ox = x - v.x, oz = z - v.z, reach = v.radius + margin;
        if (ox * ox + oz * oz < reach * reach) return v;
      }
    }
    return null;
  }

  /** O vulcao da celula em que a coluna esta, se houver. */
  public volcanoIn(x: number, z: number): VolcanoInfo | null {
    const v = this.volcano(Math.floor(x / VOLCANO_CELL), Math.floor(z / VOLCANO_CELL));
    return v.exists ? v : null;
  }

  /** O oasis da celula em que a coluna esta, se houver. */
  public oasisIn(x: number, z: number): Oasis | null {
    const cx = Math.floor(x / OASIS_CELL), cz = Math.floor(z / OASIS_CELL);
    const key = `${cx},${cz}`;
    let oasis = this.oases.get(key);
    if (oasis === undefined) {
      oasis = this.placeOasis(cx, cz);
      this.oases.set(key, oasis);
    }
    return oasis;
  }

  // ── Por dentro ─────────────────────────────────────────────────────────────

  private volcano(cx: number, cz: number): VolcanoInfo {
    const key = `${cx},${cz}`;
    let v = this.volcanoes.get(key);
    if (!v) this.volcanoes.set(key, v = getVolcanoInCell(cx, cz));
    return v;
  }

  private sampleClimate(x: number, z: number): void {
    const n = this.noise, c = this.climate;
    c[0] = n.noise((x + 15000) / 950, (z + 15000) / 950) + n.noise((x + 15000) / 460, (z + 15000) / 460) * 0.2;
    c[1] = n.noise((x - 25000) / 1050, (z + 35000) / 1050) + n.noise((x - 25000) / 520, (z + 35000) / 520) * 0.2;
    c[2] = n.noise((x + 3333) / 480, (z + 7777) / 480);
  }

  private octaves(x: number, z: number, scale: number, count: number): number {
    let value = 0, amplitude = 1, frequency = 1, total = 0;
    for (let i = 0; i < count; i++) {
      value += this.noise.noise(x * frequency / scale, z * frequency / scale) * amplitude;
      total += amplitude;
      amplitude *= 0.5;
      frequency *= 2;
    }
    return value / total;
  }

  /** Relevo com os biomas ja misturados, sem oasis nem vulcao. Deixa o clima da coluna em `climate`. */
  private relief(x: number, z: number): { height: number; lift: number } {
    const n = this.noise;
    const raw = this.octaves(x, z, 320, 4) * 0.8 + this.octaves(x + 500, z + 500, 38.4, 3) * 0.2;
    const base = GLOBAL_HEIGHT * (0.32 + 0.48 * raw);

    // So os morros ja altos sobem mais, e viram cordilheira.
    let lift = 0;
    if (raw > 0.18) {
      const r1 = 1 - Math.abs(n.noise((x + 12000) / 240, (z + 12000) / 240));
      const r2 = 1 - Math.abs(n.noise((x + 12000) / 110, (z + 12000) / 110));
      const ridge = Math.pow(r1 * 0.7 + r2 * 0.3, 1.8);
      lift = Math.pow(Math.min((raw - 0.18) / 0.5, 1.5), 1.3) * (18 + ridge * 38);
    }

    this.sampleClimate(x, z);
    // O fundo do mar e a praia sao os mesmos em todo bioma.
    const land = smooth(SEA_LEVEL - 2, SEA_LEVEL + 5, base);
    if (land === 0) return { height: base, lift };
    biomeWeights(this.climate, this.weights);
    const own = blendedRelief(n, x, z, base, lift, this.weights);
    return { height: (base + lift) * (1 - land) + own * land, lift };
  }

  private placeOasis(cx: number, cz: number): Oasis | null {
    if (columnHash(this.seed, cx, cz, 71) > 0.85) return null;
    const radius = 13 + Math.floor(columnHash(this.seed, cx, cz, 72) * 7);
    const x = cx * OASIS_CELL + 48 + Math.floor(columnHash(this.seed, cx, cz, 73) * (OASIS_CELL - 96));
    const z = cz * OASIS_CELL + 48 + Math.floor(columnHash(this.seed, cx, cz, 74) * (OASIS_CELL - 96));

    const { height, lift } = this.relief(x, z);
    if (lift > 3 || height < SEA_LEVEL + 4) return null;
    if (this.weightsAt(x, z)[CLIMATE_BIOMES.indexOf('desert')] < 0.8) return null;
    if (this.volcanoNear(x, z, 80)) return null;
    return { x, z, radius, water: Math.floor(height) - 2 };
  }

  private compute(x: number, z: number): Column {
    const n = this.noise;
    let { height } = this.relief(x, z);
    const [temp, moisture, variant] = this.climate;

    // A borda do solo e irregular: o clima treme um pouco na hora de escolher o bioma.
    const wobble = n.noise(x / 17 + 200, z / 17) * 0.022 + n.noise(x / 5, z / 5 + 200) * 0.012;
    let biome: OverworldBiome = biomeAtClimate(temp + wobble, moisture - wobble, variant + wobble * 2.5);
    // `relief` nao calcula os pesos no mar aberto.
    biomeWeights(this.climate, this.weights);
    const strength = this.weights[CLIMATE_BIOMES.indexOf(biome as typeof CLIMATE_BIOMES[number])];
    let water = SEA_LEVEL;

    // Em qualquer bioma: o centro e no deserto, mas a margem pode passar da divisa, e parar nela faria um degrau.
    const oasis = this.oasisIn(x, z);
    if (oasis) {
      const d = Math.hypot(x - oasis.x, z - oasis.z) / oasis.radius + n.noise(x / 13, z / 13 + 77) * 0.16;
      if (d < 2.1) {
        // Agua no meio, uma volta plana de capim, e as dunas de novo.
        const bowl = oasis.water + 1.6 - (1 - smooth(0.15, 0.72, d)) * 4.4;
        height = bowl + (height - bowl) * smooth(1.05, 2.1, d);
        if (d < 1.25) biome = 'oasis';
        if (d < 1) water = oasis.water;
      }
    }

    let sy = Math.max(0, Math.min(Math.floor(height), GLOBAL_HEIGHT - 4));
    const ground = sy;
    // O canion continua listrado por mais alto que va.
    if (biome !== 'canyon' && sy >= MOUNTAIN_Y + Math.round(wobble * 60)) biome = 'mountains';

    let onCone = false;
    let lava: Column['lava'] = 'none';
    const v = this.volcanoNear(x, z, 30);
    if (v) {
      const d = Math.hypot(x - v.x, z - v.z);
      if (d < v.radius + 18 + wobble * 330) biome = 'volcanic';
      if (d < v.radius) {
        let cone: number;
        if (d >= v.craterR) {
          cone = v.height * Math.pow(1 - (d - v.craterR) / (v.radius - v.craterR), 1.4);
          const flow = Math.sin(Math.atan2(z - v.z, x - v.x) * 3 + 1.2);
          if (flow > 0.88 && d > v.craterR + 2 && d < v.radius - 3) {
            lava = 'flow';
            cone -= 1;
          }
        } else {
          const ratio = d / v.craterR;
          const lake = v.height - v.craterDepth + 4;
          cone = v.height - v.craterDepth * (1 - ratio * ratio);
          if (cone <= lake) {
            cone = lake;
            lava = 'caldera';
          }
        }
        if (cone > 0) {
          biome = 'volcanic';
          onCone = true;
          // O pe do cone sai do terreno, sem degrau, mesmo quando nasce no mar.
          const foot = smooth(0, 9, cone);
          const base = ground + (Math.max(ground, SEA_LEVEL + 4) - ground) * foot;
          sy = Math.min(Math.max(ground, Math.floor(base + cone + n.noise3d(x / 14, 0, z / 14) * 2.5 * foot)), GLOBAL_HEIGHT - 2);
        }
      }
    }

    return { height: sy, ground, water, biome, temp, moisture, strength, onCone, lava };
  }
}

let current: OverworldShape | null = null;

/** A superficie de uma semente. Guarda a ultima: cada worker so gera um mundo por vez. */
export function overworldShape(seed: number, noise: Simplex): OverworldShape {
  if (current?.seed !== seed) current = new OverworldShape(seed, noise);
  return current;
}

/** Se neva nesta coluna em vez de chover. */
export function isFreezing({ biome, temp, height }: Column): boolean {
  if (BIOMES[biome].precipitation === 'snow') return true;
  if (biome === 'mountains') return height >= snowLine(temp) - 6;
  return biome === 'taiga' && temp < -0.3;
}

/** Altura em que a neve das montanhas comeca: mais baixa no frio, e quase nenhuma no calor. */
export function snowLine(temp: number): number {
  return 87 + temp * 17;
}
