export interface FaceCorner {
  pos: [number, number, number];
  uv: [number, number];
}

export type FaceLabel = 'left' | 'right' | 'bottom' | 'top' | 'back' | 'front';

export interface FaceDefinition {
  label: FaceLabel;
  uvRow: number;
  dir: [number, number, number];
  corners: FaceCorner[];
}

export interface BlockPosition {
  x: number;
  y: number;
  z: number;
}

import type { ClusterLight, PackedBricks } from './render/brickmap/brickFormat';

export interface TerrainParams {
  scale: number;
  magnitude: number;
  offset: number;
  octaves: number;
  persistence: number;
}

export interface WorldParams {
  seed: number;
  /** ID of the WorldGenerator used to fill new chunks. */
  worldType: string;
  terrain: TerrainParams;
}

export interface ChunkJobData {
  chunkKey: string;
  size: number;
  height: number;
  startX: number;
  endX: number;
  startY: number;
  endY: number;
  startZ: number;
  endZ: number;
  worldParams: WorldParams;
  /** Voxels por bloco; repassado aos geradores via ChunkContext. Default 1. */
  voxelsPerBlock?: number;
  /** Border blocks from already-loaded neighbours, used for cross-chunk face culling. */
  neighbourBorderBlocks: ChunkBorders;
  /** If provided, skip terrain generation and use these blocks directly (async rebuild). */
  existingBlocks?: Int16Array;
  /** Scalar field water levels (0 to 255) */
  existingWaterLevels?: Uint8Array;
  /** Whether to construct and return 3D geometry. */
  buildMesh?: boolean;
  /**
   * So os voxels interessam (caminho de raymarch): o worker nao calcula nem transfere as
   * fatias de fronteira, que existem para o meshing esconder faces entre chunks, e devolve
   * vazios os arrays que a thread do mundo substitui por um compartilhado.
   */
  voxelsOnly?: boolean;
  /** Devolve as nascentes do chunk em `springs`, para o automato de fluidos. */
  findSprings?: boolean;
  /**
   * Se true (default), faz fusao de faces adjacentes coplanares na malha (Greedy Meshing).
   * Se false, emite quads individuais por face exposta (Naive Meshing).
   */
  greedyMeshing?: boolean;
  /**
   * Nivel de detalhe da malha: 1 = resolucao cheia, 2/4/8 = o chunk e reamostrado em
   * macro-celulas de `lodStep` voxels antes do meshing. Deve dividir `size`. Os dados de
   * voxel continuam em resolucao cheia; so a geometria perde detalhe.
   */
  lodStep?: number;
  /** Generation jobs: also compute the chunk's own light (see LightEngine.computeLocal). */
  computeLight?: boolean;
  /** With `computeLight`: light the top as open sky. */
  presumeSky?: boolean;
  /** Rebuild jobs: packed light (sky << 4 | block) per cell, for vertex lighting. */
  light?: Uint8Array;
  /** Border light slices of the neighbors, laid out like `neighbourBorderBlocks`. */
  neighbourBorderLight?: ChunkLightBorders;
  /** Rebuild jobs: border water-level slices of the neighbors, laid out like `neighbourBorderBlocks`. */
  neighbourBorderWaterLevels?: ChunkWaterBorders;
}

/** O que um chunk worker recebe: um pedido de chunk, um dado para os geradores, ou uma desistencia. */
export type ChunkWorkerRequest =
  | ChunkJobData
  | { type: 'generator-data'; name: string; data: unknown }
  | { type: 'cancel'; chunkKey: string };

/** O que ele devolve por pedido: o chunk, ou por que nao deu. */
export type ChunkWorkerReply = WorkerResponse | { chunkKey: string; error: string };

export interface ChunkLightBorders {
  negX?: Uint8Array;
  posX?: Uint8Array;
  negY?: Uint8Array;
  posY?: Uint8Array;
  negZ?: Uint8Array;
  posZ?: Uint8Array;
}

/** Water-level (0-255) border slices, laid out like `ChunkBorders`. */
export type ChunkWaterBorders = ChunkLightBorders;

/** A malha solta de `ChunkGeometry.getData()`, em coordenadas do mundo. */
export interface GeometryData {
  positions: Float32Array;
  normals:   Float32Array;
  uvs:       Float32Array;
  colors:    Float32Array;
  isWater:   Float32Array;
  creationTime: Float32Array;
  ao:        Float32Array;
  /** Per vertex: sky light, block light (0-1). */
  light:     Float32Array;
  vertices:  Uint32Array;
}

/**
 * A malha que o worker devolve, em 16 bytes por vertice. Os atributos sao lidos em
 * `terrainMaterials.ts`; mudar a ordem aqui pede mudar la.
 */
export interface PackedGeometry {
  /** x, y, z a partir do canto do chunk, em `1 / unit` de voxel, e uma sobra de alinhamento. */
  positions: Int16Array;
  /** Vermelho, verde, azul e AO. */
  tint: Uint8Array;
  /** Ceu, lampadas, brilho proprio, e a face (0-5) mais 6 vezes o tipo de superficie. */
  shade: Uint8Array;
  indices: Uint16Array | Uint32Array;
  unit: number;
  /** Caixa da malha, em voxels, a partir do canto do chunk. */
  min: number[];
  max: number[];
  /** Algum vertice ve o ceu. Sem isso o sol nao chega ali, e o chunk nao entra na sombra. */
  skyLit: boolean;
}

export interface ChunkDataResult {
  startX: number;
  endX: number;
  startY: number;
  endY: number;
  startZ: number;
  endZ: number;
  blocks: Int16Array;
  /** Scalar field water levels (0 = empty, 255 = 1.0 full block) */
  waterLevels: Uint8Array;
}

/** One-block-wide border slices cached per chunk to avoid O(n) iteration on every rebuild. */
export interface ChunkBorders {
  /** Blocks at x === startX (exposed toward the -X neighbour). */
  negX?: Int16Array;
  /** Blocks at x === endX - 1 (exposed toward the +X neighbour). */
  posX?: Int16Array;
  /** Blocks at y === startY (exposed toward the -Y neighbour). */
  negY?: Int16Array;
  /** Blocks at y === endY - 1 (exposed toward the +Y neighbour). */
  posY?: Int16Array;
  /** Blocks at z === startZ (exposed toward the -Z neighbour). */
  negZ?: Int16Array;
  /** Blocks at z === endZ - 1 (exposed toward the +Z neighbour). */
  posZ?: Int16Array;
}

export interface WorkerResponse {
  chunkKey: string;
  chunkData: ChunkDataResult;
  borders: ChunkBorders;
  opaque?: PackedGeometry;
  water?: PackedGeometry;
  /** Com `buildMesh`: por onde se enxerga atraves do chunk. Ver `sightThrough`. */
  sight?: Uint8Array;
  /** Chunk-local light, when the job asked for `computeLight`. */
  light?: Uint8Array;
  /**
   * Valor do bloco quando o chunk inteiro e um unico bloco, senao undefined.
   *
   * Num mundo de minivoxels a maioria esmagadora dos chunks e uniforme (ceu puro ou
   * subsolo puro): medido neste projeto, de 68% a 90% conforme a distancia de render
   * cresce. Informar isso deixa a main thread apontar para arrays compartilhados em vez
   * de guardar uma copia por chunk, o que e a diferenca entre 1.270 MB e ~210 MB para uma
   * visao de 32x16 blocos.
   */
  uniform?: number;
  /** Idem para a luz empacotada: valor unico quando toda a celula tem a mesma luz. */
  uniformLight?: number;
  /** So com `voxelsOnly`: nenhuma celula tem fluido, e `waterLevels` veio vazio. */
  dry?: boolean;
  /**
   * So com `voxelsOnly`: os ids em 8 bits, e `chunkData.blocks` vazio. Nao vem quando algum id
   * do chunk passa de 127. Com sinal, porque ar e -1 e continua sendo -1 para quem le.
   */
  compactBlocks?: Int8Array;
  /** So com `voxelsOnly`, e so em chunk nao uniforme: os bricks ja classificados. */
  bricks?: PackedBricks;
  /** Idem: as luzes do chunk, ja agrupadas por brick. */
  lights?: ClusterLight[];
  /** Com `findSprings`: indices locais das nascentes, se houver. */
  springs?: number[];
}

export interface WorldConfig {
  /**
   * Semente do terreno. Omitida, cada sessao sorteia a sua; fixa, o mundo sai identico em toda
   * execucao, que e o que um teste ou uma medicao precisa para comparar duas versoes.
   */
  seed?: number;
  /**
   * Quantos voxels cabem em um bloco (um metro). 1 e o voxel classico; 8 significa
   * minivoxels de 1/8 de bloco. Nao muda o grid: um voxel continua valendo uma unidade
   * da cena. O que muda e o tamanho do jogador, da fisica, do alcance e da nevoa,
   * todos escritos em blocos e convertidos por esse fator.
   */
  voxelsPerBlock?: number;
  renderDistance: number;
  /** Alcance vertical, em chunks. Vale para cima e, por padrao, tambem para baixo. */
  verticalRenderDistance: number;
  /**
   * Alcance vertical PARA BAIXO, em chunks. Omitido, usa `verticalRenderDistance`.
   *
   * Existe porque os dois lados nao valem o mesmo. Olhar para baixo de uma boca de caverna
   * quer profundidade; olhar para cima quase sempre so encontra ceu, que nao custa nada
   * desenhar mas custa carregar. Com um numero so, a unica forma de enxergar fundo era
   * carregar a mesma altura de ar la em cima.
   */
  verticalRenderDistanceDown?: number;
  chunkSize: number;
  chunkHeight: number;
}
