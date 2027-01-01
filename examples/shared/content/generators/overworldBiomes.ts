/**
 * Os biomas da superficie: quais sao, onde ficam no clima, que relevo tem e que tempo faz neles.
 *
 * E a unica classificacao. Terreno, arvores, clima do jogo e o comando `/bioma` leem daqui.
 */

export type OverworldBiome =
  | 'plains' | 'flower_fields' | 'forest' | 'birch' | 'autumn' | 'cherry' | 'taiga'
  | 'snow_tundra' | 'glacier' | 'desert' | 'oasis' | 'canyon' | 'savanna' | 'jungle' | 'swamp'
  | 'mountains' | 'volcanic';

/** O que cai do ceu: `none` e o ar seco, onde nao chove. */
export type Precipitation = 'rain' | 'snow' | 'none';

export interface BiomeInfo {
  id: OverworldBiome;
  name: string;
  /** Outros nomes aceitos no chat, sem acento. */
  aliases: string[];
  precipitation: Precipitation;
  /** Se o vento levanta tempestade de areia. */
  sandstorm?: boolean;
  /** Chance de o tempo virar chuva (ou neve, ou areia) a cada mudanca natural. */
  wetness: number;
}

const info = (
  id: OverworldBiome, name: string, aliases: string[], precipitation: Precipitation, wetness: number, sandstorm = false
): BiomeInfo => ({ id, name, aliases, precipitation, wetness, sandstorm });

export const BIOMES: Record<OverworldBiome, BiomeInfo> = {
  plains: info('plains', 'Planície', ['planicie', 'campo', 'campina'], 'rain', 0.35),
  flower_fields: info('flower_fields', 'Campos de flores', ['flores', 'lavanda', 'campos_de_flores', 'flowers'], 'rain', 0.25),
  forest: info('forest', 'Floresta de carvalhos', ['floresta', 'carvalho', 'bosque'], 'rain', 0.4),
  birch: info('birch', 'Bosque de bétulas', ['betula', 'betulas'], 'rain', 0.4),
  autumn: info('autumn', 'Floresta outonal', ['outono', 'outonal', 'floresta_outonal'], 'rain', 0.45),
  cherry: info('cherry', 'Bosque de cerejeiras', ['cerejeira', 'cerejeiras', 'sakura'], 'rain', 0.35),
  taiga: info('taiga', 'Taiga', ['pinheiros', 'pinheiro'], 'rain', 0.45),
  snow_tundra: info('snow_tundra', 'Tundra nevada', ['tundra', 'neve'], 'snow', 0.45),
  glacier: info('glacier', 'Geleira', ['geleira', 'gelo'], 'snow', 0.55),
  desert: info('desert', 'Deserto', ['deserto', 'dunas'], 'none', 0.3, true),
  oasis: info('oasis', 'Oásis', ['oasis'], 'none', 0.1, true),
  canyon: info('canyon', 'Cânion de terracota', ['canion', 'terracota', 'mesa', 'badlands'], 'none', 0.2, true),
  savanna: info('savanna', 'Savana', ['savana', 'acacia', 'acacias'], 'rain', 0.15),
  jungle: info('jungle', 'Selva', ['selva'], 'rain', 0.6),
  swamp: info('swamp', 'Pântano', ['pantano', 'mangue', 'manguezal'], 'rain', 0.6),
  mountains: info('mountains', 'Montanhas', ['montanha', 'montanhas', 'serra'], 'rain', 0.4),
  volcanic: info('volcanic', 'Vulcão', ['vulcao', 'volcano'], 'rain', 0.2)
};

/** O bioma por nome, id ou apelido, com ou sem acento. */
export function findBiome(text: string): BiomeInfo | undefined {
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s-]+/g, '_');
  const wanted = plain(text.trim());
  if (!wanted) return undefined;
  return Object.values(BIOMES).find((b) => b.id === wanted || plain(b.name) === wanted || b.aliases.includes(wanted));
}

// ── Onde cada um fica ────────────────────────────────────────────────────────

/** Os que o clima escolhe. Montanha vem da altura; vulcao e oasis, de lugares marcados. */
export const CLIMATE_BIOMES = [
  'plains', 'flower_fields', 'forest', 'birch', 'autumn', 'cherry', 'taiga', 'snow_tundra',
  'glacier', 'desert', 'canyon', 'savanna', 'jungle', 'swamp'
] as const satisfies readonly OverworldBiome[];

export type ClimateBiome = typeof CLIMATE_BIOMES[number];
const at = Object.fromEntries(CLIMATE_BIOMES.map((id, i) => [id, i])) as Record<ClimateBiome, number>;

const TEMP = 0, MOISTURE = 1, VARIANT = 2;

/** Um corte do clima. Uma folha e o indice do bioma. */
interface Split { axis: number; at: number; soft: number; low: Split | number; high: Split | number }

const temp = (t: number, low: Split | number, high: Split | number): Split => ({ axis: TEMP, at: t, soft: 0.085, low, high });
const moist = (m: number, low: Split | number, high: Split | number): Split => ({ axis: MOISTURE, at: m, soft: 0.085, low, high });
const either = (low: Split | number, high: Split | number, v = 0): Split => ({ axis: VARIANT, at: v, soft: 0.14, low, high });

/**
 * Do frio ao quente, e em cada faixa do seco ao umido. Vizinhos no clima sao vizinhos no mapa: a
 * geleira encosta em tundra e taiga, a savana fica entre o deserto e a mata, o canion sai do deserto.
 */
const CLIMATE: Split =
  temp(-0.45,
    moist(0.10, at.snow_tundra, at.glacier),
    temp(-0.20,
      moist(-0.20, at.plains, at.taiga),
      temp(0.31,
        moist(-0.12,
          either(at.plains, at.flower_fields, 0.05),
          either(
            temp(0.14, at.autumn, at.forest),
            moist(0.36,
              either(at.forest, at.birch, 0.24),
              temp(0.10, at.cherry, at.swamp)),
            -0.12)),
        moist(-0.34,
          either(at.desert, at.canyon),
          moist(-0.12,
            at.desert,
            moist(0.20,
              at.savanna,
              either(at.jungle, at.swamp, 0.35)))))));

export const smooth = (a: number, b: number, v: number): number => {
  const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a);
  return t * t * (3 - 2 * t);
};

/**
 * Quanto cada bioma vale num clima, somando 1. Varia sem salto, e o relevo de uma coluna e a mistura
 * dos relevos com esses pesos: por isso a divisa entre dois biomas nao vira degrau.
 */
export function biomeWeights(climate: ArrayLike<number>, out: Float64Array): void {
  out.fill(0);
  spread(CLIMATE, climate, 1, out);
}

function spread(node: Split | number, climate: ArrayLike<number>, weight: number, out: Float64Array): void {
  while (typeof node !== 'number') {
    const high = smooth(node.at - node.soft, node.at + node.soft, climate[node.axis]);
    if (high <= 0) node = node.low;
    else if (high >= 1) node = node.high;
    else {
      spread(node.low, climate, weight * (1 - high), out);
      weight *= high;
      node = node.high;
    }
  }
  out[node] += weight;
}

/** O bioma de um clima, sem mistura: o que decide solo e plantas. */
export function biomeAtClimate(t: number, m: number, v: number): ClimateBiome {
  let node: Split | number = CLIMATE;
  while (typeof node !== 'number') {
    const value: number = node.axis === TEMP ? t : node.axis === MOISTURE ? m : v;
    node = value < node.at ? node.low : node.high;
  }
  return CLIMATE_BIOMES[node];
}

// ── Relevo ───────────────────────────────────────────────────────────────────

export interface Simplex {
  noise(x: number, y: number): number;
  noise3d(x: number, y: number, z: number): number;
}

/**
 * Altura do bioma numa coluna, em blocos e com fracao. `base` e o relevo do continente, e `lift` o
 * que as cordilheiras somam a ele. O mar fica em 32.
 */
type Relief = (n: Simplex, x: number, z: number, base: number, lift: number) => number;

const RELIEF: Record<ClimateBiome, Relief> = {
  // Ondulacao larga e baixa.
  plains: (n, x, z, base, lift) => 37 + (base - 37) * 0.55 + lift * 0.9 + n.noise(x / 74, z / 74) * 2.2,

  // Colinas suaves e compridas, sem o detalhe miudo.
  flower_fields: (n, x, z, base, lift) => 40 + (base - 40) * 0.3 + lift * 0.75 + n.noise(x / 105 + 40, z / 78) * 5.5,

  forest: (n, x, z, base, lift) => base + lift + n.noise(x / 47 + 9, z / 47) * 2.6,

  birch: (n, x, z, base, lift) => 38 + (base - 38) * 0.75 + lift + n.noise(x / 62, z / 62 + 21) * 3.8,

  // Morros arredondados, proximos uns dos outros.
  autumn: (n, x, z, base, lift) =>
    37 + (base - 37) * 0.65 + lift + (0.5 + 0.5 * n.noise(x / 68 + 70, z / 68)) * 9 + n.noise(x / 27, z / 27 + 5) * 1.3,

  // Colinas em patamares, como jardins.
  cherry: (n, x, z, base, lift) => {
    const hill = (0.5 + 0.5 * n.noise(x / 58, z / 58 + 90)) * 4;
    const step = Math.floor(hill);
    return 39 + (base - 39) * 0.55 + lift + (step + smooth(0.45, 1, hill - step)) * 3.2;
  },

  // Costelas de rocha baixas entre vales.
  taiga: (n, x, z, base, lift) => {
    const rib = 1 - Math.abs(n.noise(x / 88 + 33, z / 56));
    return 36 + (base - 36) * 0.8 + lift + rib * rib * 8;
  },

  // Quase plana, com os montes baixos que o gelo do solo levanta.
  snow_tundra: (n, x, z, base, lift) => {
    const mound = n.noise(x / 23, z / 23 + 60);
    return 37 + (base - 37) * 0.45 + lift * 0.9 + n.noise(x / 90, z / 90) * 1.6 + smooth(0.35, 0.9, mound) * 3.4;
  },

  // Um lencol de gelo alto, cortado por fendas fundas.
  glacier: (n, x, z, base, lift) => {
    const sheet = 47 + (base - 41) * 0.4 + lift + n.noise(x / 66, z / 66 + 14) * 3;
    const crack = Math.abs(n.noise(x / 74 + 5, z / 46) + n.noise(x / 21, z / 21) * 0.16);
    const depth = (1 - smooth(0.02, 0.075, crack)) * smooth(-0.3, 0.1, n.noise(x / 130, z / 130 + 3)) * 13;
    return Math.max(sheet - depth, 35);
  },

  desert: (n, x, z, base, lift) => 40 + (base - 40) * 0.16 + lift * 0.5 + dune(n, x, z),

  canyon: (n, x, z, base, lift) => {
    let m = 0.5 + n.noise(x / 175 + 11, z / 175) * 0.42 + n.noise(x / 62, z / 62 + 44) * 0.16;
    m = Math.min(1, Math.max(0, (m - 0.18) / 0.62));
    // O leito seco: um corte comprido que desce pelas mesmas faixas.
    m *= smooth(0.02, 0.2, Math.abs(n.noise(x / 240 + 77, z / 240)));
    const f = m * 4, level = Math.min(3, Math.floor(f));
    return 37 + (level + smooth(0.84, 0.97, f - level)) * 8 + n.noise(x / 26, z / 26) * 0.6 + lift * 0.35;
  },

  // Dois niveis de planalto ligados por uma rampa.
  savanna: (n, x, z, base, lift) =>
    39 + (base - 39) * 0.25 + lift * 0.6 + smooth(0.02, 0.26, n.noise(x / 150 + 19, z / 150)) * 7 + n.noise(x / 44, z / 44) * 1.1,

  jungle: (n, x, z, base, lift) =>
    base + lift + n.noise(x / 82 + 50, z / 82) * 4.5 + n.noise(x / 31, z / 31 + 8) * 3,

  // No nivel da agua: metade das colunas vira poca.
  swamp: (n, x, z, base, lift) =>
    32.75 + n.noise(x / 27 + 3, z / 27) * 1.5 + n.noise(x / 10, z / 10 + 30) * 0.8 + (base - 32) * 0.03 + lift * 0.12
};

/** Dunas compridas, de costas mansas e frente ingreme, mais altas em uns lugares que em outros. */
function dune(n: Simplex, x: number, z: number): number {
  const u = (x * 0.83 + z * 0.56) / 44 + n.noise(x / 110, z / 110) * 0.8;
  const t = u - Math.floor(u);
  const shape = t < 0.7 ? smooth(0, 0.7, t) : 1 - smooth(0.7, 1, t);
  return shape * (5.4 + n.noise(x / 125 + 60, z / 125) * 4.6);
}

/** A mistura dos relevos de todos os biomas que tem peso na coluna. */
export function blendedRelief(n: Simplex, x: number, z: number, base: number, lift: number, weights: Float64Array): number {
  let height = 0;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] > 0) height += weights[i] * RELIEF[CLIMATE_BIOMES[i]](n, x, z, base, lift);
  }
  return height;
}
