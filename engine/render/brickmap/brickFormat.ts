import { Color } from 'three';
import { SWAY_LEAVES, blockRegistry } from '../../blocks/BlockRegistry';

/**
 * Formato dos bricks e as varreduras por voxel de um chunk, sem nada de GPU.
 *
 * Mora separado do `GlobalBrickMap` porque quem roda isto e o worker de chunk: classificar 64
 * bricks e procurar luzes le 32 mil voxels, e feito na chegada do chunk isso era um terco da
 * thread que desenha.
 */

/** Lado de um brick, em voxels. 8^3 = 512 voxels por brick. */
export const BRICK = 8;
export const BRICK_VOXELS = BRICK * BRICK * BRICK;

/** Como -1 (ar) aparece no atlas, que e de 8 bits sem sinal. */
export const AIR_TEXEL = 255;

/* Tags do texel de indirecao (32 bits). */
/** Brick 100% ar: o raio pula 8 voxels num passo e nunca toca o atlas. */
export const TAG_EMPTY = 0x00000000;
/** Brick 100% solido e de um unico bloco: colide na face de entrada, sem micro-DDA. */
export const TAG_UNIFORM = 0x80000000;
/** Brick misto: os bits baixos indexam o slot no atlas. */
export const TAG_MIXED = 0x40000000;
/** O brick tem fluido transparente. So estes o raio da camera percorre voxel a voxel. */
export const TAG_WET = 0x20000000;
/** Com `TAG_WET`: so ha agua e ar. Para sombra, AO e luz e um brick vazio. */
export const TAG_NO_SOLID = 0x10000000;
/**
 * O brick so tem folha (`sway: 'leaves'`), e o vento o desloca inteiro ao desenhar. Sozinha, sem
 * `TAG_MIXED` nem `TAG_UNIFORM`, marca o brick de ar vizinho de um desses: e para dentro dele que
 * a folha avanca.
 */
export const TAG_SWAY = 0x08000000;
/** Misto com planta que verga, haste fina, voxel com desenho proprio ou chama (`isLoose`): o raio da camera testa a caixa de cada voxel dela. */
export const TAG_LOOSE = 0x04000000;
/** Ha um `TAG_LOOSE` encostado num dos lados, e a planta dele pode avancar para dentro deste. */
export const TAG_LOOSE_EDGE = 0x02000000;
/** Bits baixos de um texel misto: 8 de x, 8 de y e 7 de z. */
export const SLOT_MASK = 0x007fffff;

/** Lado de uma regiao, em bricks: 4^3 bricks, 32 voxels de lado, um bit por brick. */
export const REGION = 4;
/** Palavras de 32 bits da mascara de ocupacao de um brick: um bit por voxel. */
export const MASK_WORDS = BRICK_VOXELS / 32;

/** Alcance maximo de uma luz, em blocos. Ver o construtor de `EmissiveLightField`. */
export const LIGHT_RADIUS_BLOCKS = 6;

/** Uma luz de aglomerado: os emissivos expostos de um brick, somados no centroide. */
export interface ClusterLight {
  x: number; y: number; z: number;
  /** Brick do chunk de onde ela veio, no indice local. */
  brick: number;
  r: number; g: number; b: number;
  /** Raio de alcance, em voxels. */
  radius: number;
  /** Brilho no centro. */
  power: number;
  /** Que parte dela vem de chama, de 0 a 1: e o quanto ela tremula. */
  flame?: number;
}

/** Chunk ja classificado, pronto para copiar para as texturas. */
export interface PackedBricks {
  /**
   * Um texel de indirecao por brick, x mais rapido, depois y, depois z. Nos mistos, os bits
   * baixos indexam o brick em `texels`; o slot do atlas so existe depois da alocacao.
   */
  tags: Uint32Array;
  /** Os ids dos bricks mistos, 512 por brick, na ordem [z][y][x] do atlas. */
  texels: Uint8Array;
  /** Ocupacao dos mesmos bricks, `MASK_WORDS` por brick. Ver `writeBrickMask`. */
  masks: Uint32Array;
}

/**
 * Mascara de ocupacao de um brick: um bit por voxel SOLIDO, em oito celulas de 4^3. Fluido
 * transparente fica de fora: sombra, AO e luz atravessam a agua sem saber dela.
 *
 * E o que o raio consulta. Uma celula sao 64 bits num fetch so, e quando ela e zero o raio pula
 * 4 voxels de uma vez; o material so e lido no voxel que ele de fato acerta. A ordem e a que o
 * shader espera: quatro texels RGBA32UI, `(cy, cz)` escolhe o texel e `cx` o par de canais.
 */
export function writeBrickMask(texels: Uint8Array, at: number, out: Uint32Array, o: number): void {
  const kinds = kindTable();
  out.fill(0, o, o + MASK_WORDS);
  let i = at;
  for (let z = 0; z < BRICK; z++) {
    for (let y = 0; y < BRICK; y++) {
      const cell = o + ((z >> 2) * 2 + (y >> 2)) * 4 + ((z & 3) >> 1);
      const row = ((z & 1) * 16) + (y & 3) * 4;
      for (let x = 0; x < BRICK; x++) {
        const id = texels[i++];
        if (kinds[id] >= KIND_LEAF) out[cell + (x >> 2) * 2] |= 1 << (row + (x & 3));
      }
    }
  }
}

/**
 * Copia o brick `(lbx, lby, lbz)` do chunk para `out` a partir de `at`, na ordem do atlas.
 * Devolve o texel dele: vazio, uniforme, ou `TAG_MIXED` sem slot; com `TAG_WET` se tiver agua,
 * `TAG_NO_SOLID` se nao houver nada que o raio acerte, `TAG_SWAY` se tudo que ha for folha, e
 * `TAG_LOOSE` se houver planta que verga.
 */
export function readBrick(
  blocks: ArrayLike<number>, size: number,
  lbx: number, lby: number, lbz: number,
  out: Uint8Array, at: number
): number {
  const base = (lby * BRICK * size + lbz * BRICK) * size + lbx * BRICK;
  const kinds = kindTable();
  const first = blocks[base];
  let mixed = false;
  let seen = 0;
  let loose = false;
  let w = at;
  for (let vz = 0; vz < BRICK; vz++) {
    for (let vy = 0; vy < BRICK; vy++) {
      // `blocks` e indexado [y][z][x]; o atlas e [z][y][x]. A conversao e aqui, uma vez por
      // voxel na carga, e nao no shader a cada passo do DDA.
      const row = base + (vy * size + vz) * size;
      for (let vx = 0; vx < BRICK; vx++) {
        const b = blocks[row + vx];
        if (b !== first) mixed = true;
        const id = b < 0 ? AIR_TEXEL : b > MAX_ATLAS_ID ? MAX_ATLAS_ID : b;
        const kind = kinds[id];
        seen |= 1 << (kind & 3);
        if (kind === KIND_LOOSE) loose = true;
        out[w++] = id;
      }
    }
  }
  if (mixed) {
    const leaf = (seen & (1 << KIND_LEAF)) !== 0, solid = (seen & (1 << KIND_SOLID)) !== 0;
    return TAG_MIXED | ((seen & (1 << KIND_WET)) !== 0 ? TAG_WET : 0) | (solid ? 0 : leaf ? TAG_SWAY : TAG_NO_SOLID) |
      (loose ? TAG_LOOSE : 0);
  }
  return first < 0 ? TAG_EMPTY : uniformTag(Math.min(first, MAX_ATLAS_ID));
}

/** Texel de um brick inteiro do mesmo bloco. */
export function uniformTag(id: number): number {
  const kind = kindTable()[id];
  return (TAG_UNIFORM | (kind === KIND_WET ? TAG_WET | TAG_NO_SOLID : kind === KIND_LEAF ? TAG_SWAY : 0) | id) >>> 0;
}

/* O que um id e para o raio. De KIND_LEAF em diante ele bate. */
const KIND_NONE = 0;
const KIND_WET = 1;
const KIND_LEAF = 2;
const KIND_SOLID = 3;
/** Solido, e com `bend` ou `stalk`. Os dois bits baixos sao os de KIND_SOLID. */
const KIND_LOOSE = 7;

let kindIds: Uint8Array | null = null;
/** Agua e o fluido que deixa a luz passar. Lava e fluido, mas opaca: continua solida ao raio. */
function kindTable(): Uint8Array {
  if (!kindIds) {
    kindIds = new Uint8Array(256);
    for (let id = 0; id <= MAX_ATLAS_ID; id++) {
      const sway = blockRegistry.getSway(id);
      kindIds[id] = sway === SWAY_LEAVES ? KIND_LEAF : blockRegistry.isLoose(id) ? KIND_LOOSE
        : blockRegistry.isFluid(id) && !blockRegistry.isOpaque(id) ? KIND_WET : KIND_SOLID;
    }
  }
  return kindIds;
}

const packScratch = new Map<number, Uint8Array>();

/** Classifica todos os bricks de um chunk. */
export function packBricks(blocks: ArrayLike<number>, size: number): PackedBricks {
  const cb = size / BRICK;
  const tags = new Uint32Array(cb ** 3);
  let scratch = packScratch.get(size);
  if (!scratch) {
    scratch = new Uint8Array(size ** 3);
    packScratch.set(size, scratch);
  }
  let mixed = 0;
  let local = 0;
  for (let lbz = 0; lbz < cb; lbz++) {
    for (let lby = 0; lby < cb; lby++) {
      for (let lbx = 0; lbx < cb; lbx++) {
        const tag = readBrick(blocks, size, lbx, lby, lbz, scratch, mixed * BRICK_VOXELS);
        tags[local++] = (tag & TAG_MIXED) !== 0 ? tag | mixed++ : tag;
      }
    }
  }
  const texels = scratch.slice(0, mixed * BRICK_VOXELS);
  const masks = new Uint32Array(mixed * MASK_WORDS);
  for (let i = 0; i < mixed; i++) writeBrickMask(texels, i * BRICK_VOXELS, masks, i * MASK_WORDS);
  return { tags, texels, masks };
}

/** Maior id que cabe num chunk de 8 bits com sinal. */
export const MAX_COMPACT_ID = 127;
/** Maior id que o atlas de 8 bits representa: 255 e o ar. */
export const MAX_ATLAS_ID = 254;

/** Os ids em 8 bits, ou `null` se algum nao couber. */
export function compactBlocks(blocks: Int16Array): Int8Array | null {
  const out = new Int8Array(blocks.length);
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i] > MAX_COMPACT_ID) return null;
    out[i] = blocks[i];
  }
  return out;
}

let emissionTable: Uint8Array | null = null;
/** Emissao por id. O registro nao muda depois do setup, e a consulta por voxel e a que pesa. */
function emissions(): Uint8Array {
  if (!emissionTable) {
    emissionTable = new Uint8Array(1024);
    for (let id = 0; id < emissionTable.length; id++) emissionTable[id] = blockRegistry.getLightEmission(id);
  }
  return emissionTable;
}

/** Quanto a luz sai da parede para o lado aberto, em voxels: no centro do veio ela nasceria tapada. */
const LIGHT_LIFT = 5;

/** Acumuladores por brick, 12 por brick: peso, centroide, cor ponderada, pico, lado aberto e o peso do que e chama. */
type LightSums = Map<number, Float64Array>;

/** Soma em `sums` os emissivos expostos da caixa `[x0, x1) x [y0, y1) x [z0, z1)` do chunk. */
function sumEmissive(
  blocks: ArrayLike<number>, size: number, sums: LightSums,
  x0: number, x1: number, y0: number, y1: number, z0: number, z1: number
): void {
  const emission = emissions();
  const area = size * size;
  const last = size - 1;
  const cb = size / BRICK;
  const color = new Color();

  for (let y = y0; y < y1; y++) {
    for (let z = z0; z < z1; z++) {
      const row = y * area + z * size;
      for (let x = x0; x < x1; x++) {
        const at = row + x;
        const id = blocks[at];
        if (id < 0 || emission[id] === 0) continue;

        // Cristal enterrado nao ilumina nada -- e nao pode custar nada.
        //
        // O gerador semeia veios de gema por dentro da rocha macica, e a esmagadora maioria
        // deles nunca encosta em ar nenhum. Registrados como luz, eram dezenas de milhares de
        // pontos disputando um orcamento de 48 para iluminar o interior de uma pedra. Medido
        // numa fatia de 19 chunks: 906 voxels emissivos, zero visiveis. O teste de exposicao e
        // o que torna a lista de luzes viavel.
        //
        // Vizinho fora do chunk conta como solido: perder a luz de um cristal que so aflora na
        // costura e barato, e o contrario (assumir ar) encheria a lista de luzes fantasmas em
        // toda face de chunk.
        const west = x > 0 && blocks[at - 1] < 0, east = x < last && blocks[at + 1] < 0;
        const north = z > 0 && blocks[at - size] < 0, south = z < last && blocks[at + size] < 0;
        const under = y > 0 && blocks[at - area] < 0, over = y < last && blocks[at + area] < 0;
        if (!(west || east || north || south || under || over)) continue;

        const brick = (((z / BRICK) | 0) * cb + ((y / BRICK) | 0)) * cb + ((x / BRICK) | 0);
        let acc = sums.get(brick);
        if (!acc) sums.set(brick, acc = new Float64Array(12));
        const w = emission[id] / 15;
        color.setHex(blockRegistry.getColor(id));
        acc[0] += w;
        acc[1] += x * w;
        acc[2] += y * w;
        acc[3] += z * w;
        acc[4] += color.r * w;
        acc[5] += color.g * w;
        acc[6] += color.b * w;
        if (w > acc[7]) acc[7] = w;
        acc[8] += (east ? 1 : 0) - (west ? 1 : 0);
        acc[9] += (over ? 1 : 0) - (under ? 1 : 0);
        acc[10] += (south ? 1 : 0) - (north ? 1 : 0);
        if (blockRegistry.isFlame(id)) acc[11] += w;
      }
    }
  }
}

/**
 * Agrupa por brick os voxels emissivos expostos do chunk. Ver `EmissiveLightField`.
 * `null` quando nao ha nenhum, que e o caso de quase todo chunk.
 *
 * `bricks` limita a varredura a esses bricks locais: e o que a edicao de um voxel precisa.
 */
export function clusterLights(
  blocks: ArrayLike<number>, size: number,
  startX: number, startY: number, startZ: number,
  maxRadius: number,
  bricks?: Iterable<number>
): ClusterLight[] | null {
  const sums: LightSums = new Map();
  if (bricks) {
    const cb = size / BRICK;
    for (const brick of bricks) {
      const x = (brick % cb) * BRICK;
      const y = (((brick / cb) | 0) % cb) * BRICK;
      const z = ((brick / (cb * cb)) | 0) * BRICK;
      sumEmissive(blocks, size, sums, x, x + BRICK, y, y + BRICK, z, z + BRICK);
    }
  } else {
    sumEmissive(blocks, size, sums, 0, size, 0, size, 0, size);
  }
  if (sums.size === 0) return null;

  const lights: ClusterLight[] = [];
  for (const [brick, acc] of sums) {
    const c = acc[0];
    // A potencia cresce com o aglomerado, mas em raiz: 400 voxels de cristal nao sao 400
    // vezes mais brilhantes que um, sao uma mancha de luz um pouco maior e mais forte.
    const bulk = Math.sqrt(c);
    const peak = acc[7];
    const open = LIGHT_LIFT / Math.max(1e-6, Math.hypot(acc[8], acc[9], acc[10]));
    const lift = Number.isFinite(open) && open <= LIGHT_LIFT ? open : 0;
    lights.push({
      brick,
      x: startX + acc[1] / c + 0.5 + acc[8] * lift,
      y: startY + acc[2] / c + 0.5 + acc[9] * lift,
      z: startZ + acc[3] / c + 0.5 + acc[10] * lift,
      r: acc[4] / c,
      g: acc[5] / c,
      b: acc[6] / c,
      radius: maxRadius * peak * Math.min(1.3, 0.5 + bulk * 0.04),
      power: peak * Math.min(1.3, 0.3 + bulk * 0.05),
      flame: acc[11] / c
    });
  }
  return lights;
}

let emitterIds: Uint8Array | null = null;
/** Indices locais das nascentes e das bordas que soltam agua no chunk, ou `null`. */
export function findSprings(blocks: ArrayLike<number>): number[] | null {
  let found: number[] | null = null;
  emitterIds ??= Uint8Array.from({ length: 1024 }, (_, id) => id > 0 && blockRegistry.isFluidEmitter(id) ? 1 : 0);
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i] > 0 && emitterIds[blocks[i]]) (found ??= []).push(i);
  }
  return found;
}
