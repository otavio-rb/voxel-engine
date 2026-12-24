import { Color } from 'three';
import { blockRegistry } from '../../blocks/BlockRegistry';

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
/** Bits baixos de um texel misto. */
export const SLOT_MASK = 0x3fffffff;

/** Lado de uma regiao, em bricks: 4^3 bricks, 32 voxels de lado, um bit por brick. */
export const REGION = 4;
/** Palavras de 32 bits da mascara de ocupacao de um brick: um bit por voxel. */
export const MASK_WORDS = BRICK_VOXELS / 32;

/** Alcance maximo de uma luz, em blocos. Ver o construtor de `EmissiveLightField`. */
export const LIGHT_RADIUS_BLOCKS = 4;

/** Uma luz de aglomerado: os emissivos expostos de um brick, somados no centroide. */
export interface ClusterLight {
  x: number; y: number; z: number;
  r: number; g: number; b: number;
  /** Raio de alcance, em voxels. */
  radius: number;
  /** Brilho no centro. */
  power: number;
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
 * Mascara de ocupacao de um brick: um bit por voxel, em oito celulas de 4^3.
 *
 * E o que o raio consulta. Uma celula sao 64 bits num fetch so, e quando ela e zero o raio pula
 * 4 voxels de uma vez; o material so e lido no voxel que ele de fato acerta. A ordem e a que o
 * shader espera: quatro texels RGBA32UI, `(cy, cz)` escolhe o texel e `cx` o par de canais.
 */
export function writeBrickMask(texels: Uint8Array, at: number, out: Uint32Array, o: number): void {
  out.fill(0, o, o + MASK_WORDS);
  let i = at;
  for (let z = 0; z < BRICK; z++) {
    for (let y = 0; y < BRICK; y++) {
      const cell = o + ((z >> 2) * 2 + (y >> 2)) * 4 + ((z & 3) >> 1);
      const row = ((z & 1) * 16) + (y & 3) * 4;
      for (let x = 0; x < BRICK; x++) {
        if (texels[i++] !== AIR_TEXEL) out[cell + (x >> 2) * 2] |= 1 << (row + (x & 3));
      }
    }
  }
}

/**
 * Copia o brick `(lbx, lby, lbz)` do chunk para `out` a partir de `at`, na ordem do atlas.
 * Devolve o texel dele: vazio, uniforme, ou `TAG_MIXED` sem slot.
 */
export function readBrick(
  blocks: ArrayLike<number>, size: number,
  lbx: number, lby: number, lbz: number,
  out: Uint8Array, at: number
): number {
  const base = (lby * BRICK * size + lbz * BRICK) * size + lbx * BRICK;
  const first = blocks[base];
  let mixed = false;
  let w = at;
  for (let vz = 0; vz < BRICK; vz++) {
    for (let vy = 0; vy < BRICK; vy++) {
      // `blocks` e indexado [y][z][x]; o atlas e [z][y][x]. A conversao e aqui, uma vez por
      // voxel na carga, e nao no shader a cada passo do DDA.
      const row = base + (vy * size + vz) * size;
      for (let vx = 0; vx < BRICK; vx++) {
        const b = blocks[row + vx];
        if (b !== first) mixed = true;
        out[w++] = b < 0 ? AIR_TEXEL : b > MAX_ATLAS_ID ? MAX_ATLAS_ID : b;
      }
    }
  }
  if (mixed) return TAG_MIXED;
  return first < 0 ? TAG_EMPTY : (TAG_UNIFORM | Math.min(first, MAX_ATLAS_ID)) >>> 0;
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
        tags[local++] = tag === TAG_MIXED ? TAG_MIXED | mixed++ : tag;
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

/**
 * Agrupa por brick os voxels emissivos expostos do chunk. Ver `EmissiveLightField`.
 * `null` quando nao ha nenhum, que e o caso de quase todo chunk.
 */
export function clusterLights(
  blocks: ArrayLike<number>, size: number,
  startX: number, startY: number, startZ: number,
  maxRadius: number
): ClusterLight[] | null {
  const emission = emissions();
  const area = size * size;
  const last = size - 1;
  const cb = size / BRICK;
  // Acumuladores por brick, 8 por brick: peso, centroide, cor ponderada e pico. So nascem
  // quando aparece o primeiro emissivo exposto.
  let acc: Float64Array | null = null;
  const color = new Color();

  for (let at = 0; at < blocks.length; at++) {
    const id = blocks[at];
    if (id < 0 || emission[id] === 0) continue;
    const y = (at / area) | 0;
    const z = ((at - y * area) / size) | 0;
    const x = at - y * area - z * size;

    // Cristal enterrado nao ilumina nada -- e nao pode custar nada.
    //
    // O gerador semeia veios de gema por dentro da rocha macica, e a esmagadora maioria deles
    // nunca encosta em ar nenhum. Registrados como luz, eram dezenas de milhares de pontos
    // disputando um orcamento de 48 para iluminar o interior de uma pedra. Medido numa fatia
    // de 19 chunks: 906 voxels emissivos, zero visiveis. O teste de exposicao e o que torna a
    // lista de luzes viavel.
    //
    // Vizinho fora do chunk conta como solido: perder a luz de um cristal que so aflora na
    // costura e barato, e o contrario (assumir ar) encheria a lista de luzes fantasmas em
    // toda face de chunk.
    const exposed =
      (x > 0    && blocks[at - 1] < 0) ||
      (x < last && blocks[at + 1] < 0) ||
      (z > 0    && blocks[at - size] < 0) ||
      (z < last && blocks[at + size] < 0) ||
      (y > 0    && blocks[at - area] < 0) ||
      (y < last && blocks[at + area] < 0);
    if (!exposed) continue;

    if (!acc) acc = new Float64Array(cb ** 3 * 8);
    const o = ((((z / BRICK) | 0) * cb + ((y / BRICK) | 0)) * cb + ((x / BRICK) | 0)) * 8;
    const w = emission[id] / 15;
    color.setHex(blockRegistry.getColor(id));
    acc[o] += w;
    acc[o + 1] += x * w;
    acc[o + 2] += y * w;
    acc[o + 3] += z * w;
    acc[o + 4] += color.r * w;
    acc[o + 5] += color.g * w;
    acc[o + 6] += color.b * w;
    if (w > acc[o + 7]) acc[o + 7] = w;
  }
  if (!acc) return null;

  const lights: ClusterLight[] = [];
  for (let o = 0; o < acc.length; o += 8) {
    const c = acc[o];
    if (c === 0) continue;
    // A potencia cresce com o aglomerado, mas em raiz: 400 voxels de cristal nao sao 400
    // vezes mais brilhantes que um, sao uma mancha de luz um pouco maior e mais forte.
    const bulk = Math.sqrt(c);
    const peak = acc[o + 7];
    lights.push({
      x: startX + acc[o + 1] / c,
      y: startY + acc[o + 2] / c,
      z: startZ + acc[o + 3] / c,
      r: acc[o + 4] / c,
      g: acc[o + 5] / c,
      b: acc[o + 6] / c,
      radius: maxRadius * peak * Math.min(1.3, 0.5 + bulk * 0.04),
      power: peak * Math.min(1.3, 0.3 + bulk * 0.05)
    });
  }
  return lights;
}

/** Indices locais das nascentes do chunk, ou `null`. */
export function findSprings(blocks: ArrayLike<number>): number[] | null {
  let found: number[] | null = null;
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i] > 0 && blockRegistry.isSpring(blocks[i])) (found ??= []).push(i);
  }
  return found;
}
