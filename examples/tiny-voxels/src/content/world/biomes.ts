import type { Column } from './shape';
import type { Species } from './trees';
import type { PropKind, SproutKind } from './props';
import { COATS, type Coat } from './plan';
import { TONE as T } from './palette';
import { smoothstep, value2 } from './noise';

/** Tons por faixa: `[ate que valor, tom]`, em ordem, com o ultimo valendo para o resto. */
export type Ramp = ReadonlyArray<readonly [limit: number, tone: number]>;

/** Do que o chao e feito, de cima para baixo. */
export interface Ground {
  top: Ramp;
  /** Quanto mais grossa que a grama e a camada de cima. */
  depth?: number;
  /** As faixas do barranco, entre a camada de cima e a pedra. */
  under?: Ramp;
  stone?: Ramp;
  /** Camadas de rocha, de baixo para cima, repetidas: tomam o lugar do barranco e da pedra. */
  strata?: readonly number[];
  /** O que se junta em cima da pedra nua; musgo se nao disser. */
  crust?: Ramp;
  /** O fundo raso e a margem da agua. */
  bed?: Ramp;
  /** O miolo que ninguem ve: um tom so, para o brick nao ocupar o atlas. */
  core?: number;
}

/** As cores de uma haste de capim, do pe a ponta. */
export type Blades = readonly [foot: number, low: number, mid: number, light: number, tip: number];

export interface BiomeDef {
  id: string;
  name: string;
  /** Como o jogador pode chama-lo em `/bioma`; o primeiro aparece na lista. */
  aliases: readonly string[];
  /**
   * Onde ele fica no clima: temperatura e umidade, de -1 a 1. Vizinhos aqui sao vizinhos no mundo.
   * Dois biomas do mesmo clima dividem a area por `variant`, -0.5 ou 0.5, em vez de se espremerem.
   */
  climate: readonly [heat: number, wet: number, variant?: number];
  /** O relevo, em metros. `broad` sao os morros largos e `roll` as ondulacoes. */
  relief: { base?: number; broad: number; roll: number; ridge?: number; dunes?: number; /** Altura das mesas em patamares, com um leito seco entre elas. */ mesas?: number };
  /** Chance de cada degrau redondo do terreno. */
  pads: number;
  /** Chance de haver lago numa celula de lago, e poca numa celula de poca. */
  ponds: number;
  pools?: number;
  /** A agua parada tem uma tampa de gelo. */
  frozen?: boolean;
  /** Quanto a pedra nua aflora. */
  rock?: number;
  /** Quanto das trilhas passa por ele; 1 se nao disser. */
  trail?: number;
  ground: Ground | ((c: Column) => Ground);
  /** Quanto capim, quao alto em relacao ao comum, e a chance de uma mancha dourada. */
  grass: { lush: number | ((c: Column) => number); tall?: number; blades?: Blades; gold?: number };
  /** Folhas soltas no chao: chance por voxel e tons. */
  litter?: { chance: number; tones: readonly number[] };
  /** Folhas coladas no chao, no lugar da grama. */
  fallen?: readonly number[];
  trees: { chance: number | ((c: Column) => number); mix: Partial<Record<Species, number>>; /** Quao dentro da agua ainda nasce arvore. */ shore?: number };
  props: Partial<Record<PropKind, number>>;
  bushes?: readonly Coat[];
  rocks?: readonly [large: Coat, small: Coat];
  sprouts: Partial<Record<SproutKind, number>>;
  /** Plantado: nenhuma celula de planta pequena fica vazia por sorteio. */
  planted?: boolean;
}

const at = (ramp: Ramp, v: number): number => {
  for (const [limit, tone] of ramp) if (v < limit) return tone;
  return ramp[ramp.length - 1][1];
};
export { at as toneAt };

// ─── Chaos ───────────────────────────────────────────────────────────────────

export const STONE: Ramp = [[0.2, T.stoneDark], [0.45, T.stoneMid], [0.72, T.stoneGrey], [1, T.stonePale]];
export const SOIL: Ramp = [[0.24, T.soilDark], [0.48, T.soilMid], [0.72, T.soilWarm], [1, T.soilLight]];
export const SHORE_BED: Ramp = [[0.35, T.soilLight], [1, T.sand]];
export const MOSS: Ramp = [[0.5, T.stoneMoss], [1, T.grassDeep]];
const DESERT_STONE: Ramp = [[0.3, T.rockRust], [0.65, T.rockTan], [1, T.sandDeep]];

const GRASS: Ground = { top: [[0.25, T.grassDeep], [0.58, T.grassMid], [0.92, T.grassLight], [1, T.grassOlive]] };
const WOODS: Ground = { top: [[0.35, T.grassForest], [0.68, T.grassDeep], [0.9, T.grassMid], [1, T.grassOlive]] };
const STRAW: Ground = { top: [[0.22, T.grassDust], [0.55, T.grassDry], [0.9, T.grassStraw], [1, T.grassOlive]], stone: DESERT_STONE, crust: [[0.5, T.grassDust], [1, T.grassDry]] };
const SAND: Ground = {
  top: [[0.24, T.sandDeep], [0.62, T.sandMid], [1, T.sandLight]], depth: 2,
  under: [[0.4, T.sandDeep], [0.8, T.sandMid], [1, T.rockTan]], stone: DESERT_STONE, crust: [[0.5, T.sandDeep], [1, T.sandMid]], bed: [[0.4, T.sandDeep], [1, T.sandMid]], core: T.sandMid
};
const OASIS: Ground = { ...SAND, top: GRASS.top, depth: 1 };
const BOG: Ground = {
  top: [[0.36, T.soilMud], [0.66, T.grassBog], [0.93, T.grassMurk], [1, T.grassOlive]],
  under: [[0.4, T.soilPeat], [0.8, T.soilMud], [1, T.soilDark]], bed: [[0.45, T.soilPeat], [0.85, T.soilMud], [1, T.soilSilt]], core: T.soilMud
};
const SNOW: Ground = {
  top: [[0.24, T.snowShade], [0.6, T.snowMid], [1, T.snowLight]], depth: 2.2,
  under: [[0.35, T.snowShade], [0.7, T.iceMid], [1, T.iceLight]], crust: [[0.4, T.snowMid], [1, T.snowLight]], bed: [[0.5, T.snowShade], [1, T.stoneGrey]]
};

const CLAY: Ground = {
  top: [[0.3, T.clayRed], [0.8, T.clayOrange], [1, T.clayYellow]], depth: 0.7,
  strata: [T.clayRed, T.clayOrange, T.clayOrange, T.clayCream, T.clayPlum, T.clayRed, T.clayYellow, T.clayBrown, T.clayOrange, T.clayRed, T.clayCream, T.clayOrange],
  crust: [[0.5, T.clayOrange], [1, T.clayYellow]], bed: [[0.5, T.clayOrange], [1, T.sandDeep]], core: T.clayOrange
};

const GREEN_BLADES: Blades = [T.bladeDark, T.bladeLow, T.bladeMid, T.bladeLight, T.bladeTip];
const DRY_BLADES: Blades = [T.bladeDryDark, T.bladeDryLow, T.bladeDryMid, T.bladeDryLight, T.bladeDryTip];
const BOG_BLADES: Blades = [T.bladeDark, T.bladeDark, T.bladeLow, T.bladeMid, T.reed];
const AUTUMN_LITTER = [T.litterRed, T.litterOrange, T.litterGold];
const GREENS = [COATS.green, COATS.lime, COATS.green, COATS.pine];
const REDS = [COATS.orange, COATS.maple, COATS.gold];
const TAN_ROCKS = [COATS.sandstone, COATS.sandstone] as const;

/** Quanto do verde de um oasis chega a coluna: a margem de um lago do deserto. */
const oasis = (c: Column) => 1 - smoothstep(1.7, 2.3, c.shore);

/**
 * Os biomas do mundo. Tudo o que muda de um para outro esta aqui: para criar mais um, basta mais um
 * item. O relevo, as chances e as quantidades se misturam pelos pesos (`WorldShape.biome`); o que nao
 * se mistura, como o tom do chao, e sorteado em manchas perto da divisa (`biomeOf`).
 */
export const BIOMES: readonly BiomeDef[] = [
  {
    id: 'garden', name: 'Jardim outonal', aliases: ['jardim', 'outono'], climate: [0, 0.05, 0.5],
    relief: { broad: 5.5, roll: 2.1 }, pads: 0.95, ponds: 0.95,
    ground: GRASS, grass: { lush: 0.85, gold: 0.16 }, litter: { chance: 0.018, tones: AUTUMN_LITTER }, fallen: [T.leafRed, T.leafOrange, T.leafAmber],
    trees: { chance: 0.5, mix: { maple: 3, orange: 3, oak: 2.2, linden: 1.4, slate: 1.6, golden: 1.8, birch: 0.8, cherry: 0.5 } },
    props: { bush: 0.3, stone: 0.11, log: 0.03 }, bushes: [...REDS, ...GREENS],
    sprouts: { flowers: 0.5, ferns: 0.22, mushrooms: 0.015 }
  },
  {
    id: 'forest', name: 'Bosque', aliases: ['bosque', 'floresta'], climate: [-0.12, 0.66],
    relief: { broad: 5.5, roll: 2.1 }, pads: 0.5, ponds: 0.95,
    ground: WOODS, grass: { lush: 0.7 }, litter: { chance: 0.008, tones: AUTUMN_LITTER },
    trees: { chance: 0.72, mix: { oak: 4, linden: 2, pine: 3, birch: 0.7, maple: 0.3 } },
    props: { bush: 0.26, stone: 0.05, log: 0.07 }, bushes: GREENS,
    sprouts: { flowers: 0.12, ferns: 0.4, mushrooms: 0.03 }
  },
  {
    id: 'meadow', name: 'Campina', aliases: ['campina', 'campo'], climate: [0, -0.52, 0.5],
    relief: { broad: 5.5, roll: 2.1 }, pads: 0.12, ponds: 0.65,
    ground: GRASS, grass: { lush: 1 },
    trees: { chance: 0.16, mix: { oak: 3, linden: 2, birch: 1.2, cherry: 0.6 } },
    props: { bush: 0.2, stone: 0.05 }, bushes: GREENS,
    sprouts: { flowers: 0.75 }
  },
  {
    id: 'rocky', name: 'Serra de pedra', aliases: ['serra', 'pedras'], climate: [-0.55, -0.6],
    relief: { broad: 5.5, roll: 2.1, ridge: 1 }, pads: 0.55, ponds: 0.25, rock: 1,
    ground: GRASS, grass: { lush: 0.35 },
    trees: { chance: 0.3, mix: { pine: 4, slate: 1.5, birch: 0.8 } },
    props: { stone: 0.55 }, sprouts: {}
  },
  {
    id: 'savanna', name: 'Savana', aliases: ['savana'], climate: [0.62, -0.06],
    relief: { base: 0.6, broad: 2.4, roll: 0.9 }, pads: 0.05, ponds: 0.3,
    ground: STRAW, grass: { lush: 0.62, tall: 0.75, blades: DRY_BLADES },
    trees: { chance: 0.17, mix: { acacia: 5, umbrella: 2, deadwood: 0.6 } },
    props: { bush: 0.07, stone: 0.045, kopje: 0.035, termites: 0.03, log: 0.01 }, bushes: [COATS.acacia, COATS.dryBush], rocks: TAN_ROCKS,
    sprouts: { flowers: 0.03, brush: 0.05 }
  },
  {
    id: 'desert', name: 'Deserto com oásis', aliases: ['deserto', 'oasis'], climate: [0.86, -0.55],
    relief: { base: 0.4, broad: 3, roll: 0.5, dunes: 2.6 }, pads: 0, ponds: 0.8, trail: 0,
    ground: (c) => (oasis(c) > 0.5 ? OASIS : SAND), grass: { lush: (c) => oasis(c) * 0.9 },
    trees: { chance: (c) => oasis(c) * 0.85, mix: { palm: 1 } },
    props: { cactus: 0.075, barrel: 0.04, stone: 0.03, snag: 0.03 }, rocks: TAN_ROCKS,
    sprouts: { brush: 0.05 }
  },
  {
    id: 'swamp', name: 'Pântano', aliases: ['pantano', 'mangue'], climate: [0.58, 0.62],
    relief: { base: -1.6, broad: 1.3, roll: 0.5 }, pads: 0.12, ponds: 0.95, pools: 0.95, trail: 0.4,
    ground: BOG, grass: { lush: 0.42, tall: 1.2, blades: BOG_BLADES },
    trees: { chance: 0.5, mix: { mangrove: 5, deadwood: 0.7 }, shore: 0.5 },
    props: { bush: 0.12, stone: 0.02, log: 0.07, snag: 0.03 }, bushes: [COATS.mangrove, COATS.green],
    sprouts: { ferns: 0.3, mushrooms: 0.05, reeds: 0.08 }
  },
  {
    id: 'snow', name: 'Neve e geleira', aliases: ['neve', 'geleira', 'gelo'], climate: [-0.72, 0.1],
    relief: { base: 1, broad: 6, roll: 2.4 }, pads: 0.25, ponds: 0.8, frozen: true,
    ground: SNOW, grass: { lush: 0 },
    trees: { chance: 0.32, mix: { snowPine: 5, spire: 1.3, deadwood: 0.25 } },
    props: { ice: 0.09, stone: 0.05, drift: 0.12, snag: 0.012 }, rocks: [COATS.snowRock, COATS.snowRock],
    sprouts: { brush: 0.02 }
  },
  {
    id: 'canyon', name: 'Cânion de terracota', aliases: ['canion', 'terracota'], climate: [0.5, -0.9],
    relief: { base: -1, broad: 2, roll: 0.8, mesas: 10 }, pads: 0, ponds: 0.2, trail: 0.5,
    ground: CLAY, grass: { lush: 0.05, blades: DRY_BLADES },
    trees: { chance: 0.07, mix: { deadwood: 1 } },
    props: { hoodoo: 0.035, stone: 0.07, cactus: 0.03, snag: 0.025 }, rocks: [COATS.clay, COATS.clayPale],
    sprouts: { brush: 0.07 }
  },
  {
    id: 'lavender', name: 'Campos de lavanda e tulipas', aliases: ['lavanda', 'tulipas', 'flores'], climate: [0.08, -0.48, -0.5],
    relief: { broad: 3.8, roll: 1.7 }, pads: 0, ponds: 0.4,
    ground: GRASS, grass: { lush: 0.3, tall: 0.6 },
    trees: { chance: 0.07, mix: { cypress: 4, oak: 1, linden: 1 } },
    props: { bush: 0.015, stone: 0.02 }, bushes: GREENS,
    sprouts: { lavender: 1, tulips: 1 }, planted: true
  },
  {
    id: 'blossom', name: 'Bosque de cerejeiras', aliases: ['cerejeiras', 'cerejeira', 'sakura'], climate: [0.06, 0.1, -0.5],
    relief: { broad: 5, roll: 2 }, pads: 0.75, ponds: 0.95,
    ground: GRASS, grass: { lush: 0.55 }, litter: { chance: 0.13, tones: [T.litterPetal, T.litterPetal, T.litterBlush] }, fallen: [T.petalMid, T.petalLight],
    trees: { chance: 0.6, mix: { cherry: 5, weeping: 2.5, birch: 0.4 } },
    props: { bush: 0.12, stone: 0.09, log: 0.015 }, bushes: [COATS.petal, COATS.green, COATS.lime],
    sprouts: { flowers: 0.35, ferns: 0.15 }
  }
];

export const BIOME_COUNT = BIOMES.length;

/** Peso de cada bioma numa coluna, na ordem de `BIOMES`. Somam 1 e mudam devagar: nao ha linha de fronteira. */
export type Weights = Float32Array;

/** Quanto mais alto, mais estreita a faixa em que dois biomas se misturam. */
const EDGE = 11;

export function weigh(heat: number, wet: number, variant: number, out: Weights): Weights {
  let nearest = Infinity;
  for (let i = 0; i < BIOME_COUNT; i++) {
    const [h, w, v] = BIOMES[i].climate, d = (heat - h) ** 2 + (wet - w) ** 2 + (v === undefined ? 0 : (variant - v) ** 2);
    out[i] = d;
    if (d < nearest) nearest = d;
  }
  let sum = 0;
  for (let i = 0; i < BIOME_COUNT; i++) {
    const far = (out[i] - nearest) * EDGE;
    // Chega a zero de verdade, para um bioma distante nao pesar em conta nenhuma.
    sum += out[i] = far > 5 ? 0 : Math.exp(-far) - 0.0067379;
  }
  for (let i = 0; i < BIOME_COUNT; i++) out[i] /= sum;
  return out;
}

/** A media de uma medida pelos pesos. */
export function blend(w: Weights, of: (def: BiomeDef) => number): number {
  let sum = 0;
  for (let i = 0; i < BIOME_COUNT; i++) if (w[i] > 0) sum += w[i] * of(BIOMES[i]);
  return sum;
}

/** O bioma que manda no ponto, em metros: na divisa, um ou outro, em manchas. */
export function biomeOf(w: Weights, x: number, z: number, salt: number): BiomeDef {
  let best = 0, score = -1;
  for (let i = 0; i < BIOME_COUNT; i++) if (w[i] > score) { score = w[i]; best = i; }
  if (score > 0.8) return BIOMES[best];
  score = -1;
  for (let i = 0; i < BIOME_COUNT; i++) {
    if (w[i] < 0.05) continue;
    const s = w[i] + (value2(x / 1.3, z / 1.3, salt + 600 + i) - 0.5) * 0.5 + (value2(x / 0.25, z / 0.25, salt + 620 + i) - 0.5) * 0.2;
    if (s > score) { score = s; best = i; }
  }
  return BIOMES[best];
}

export const groundOf = (def: BiomeDef, c: Column): Ground => (typeof def.ground === 'function' ? def.ground(c) : def.ground);
export const bladesOf = (def: BiomeDef): Blades => def.grass.blades ?? GREEN_BLADES;
export const lushOf = (def: BiomeDef, c: Column): number => (typeof def.grass.lush === 'function' ? def.grass.lush(c) : def.grass.lush);
export const treesOf = (def: BiomeDef, c: Column): number => (typeof def.trees.chance === 'function' ? def.trees.chance(c) : def.trees.chance);

const plain = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function findBiome(text: string): BiomeDef | null {
  const wanted = plain(text);
  return wanted ? BIOMES.find((b) => b.id === wanted || plain(b.name) === wanted || b.aliases.includes(wanted)) ?? null : null;
}
