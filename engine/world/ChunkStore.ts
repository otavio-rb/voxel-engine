import type { Mesh } from 'three';
import { AIR } from '../blocks/BlockRegistry';
import type { ChunkBorders, ChunkDataResult, WorkerResponse } from '../types';
import { MAX_COMPACT_ID, type ClusterLight, type PackedBricks } from '../render/brickmap/brickFormat';
import type { LightChunk, VoxelArray } from './LightEngine';

/** `ChunkDataResult` como o mundo o guarda: no raymarch os ids ficam em 8 bits. */
export type StoredChunkData = Omit<ChunkDataResult, 'blocks'> & { blocks: VoxelArray };

export interface LoadedChunk extends LightChunk {
  key: string;
  /** Block data kept in memory so destroyed blocks can be applied and the mesh rebuilt. */
  data: StoredChunkData;
  /** Pre-computed border slices for O(1) neighbour-border lookup. */
  borders: ChunkBorders;
  /** Individual Three.js meshes for this chunk. */
  opaqueMesh: Mesh | null;
  waterMesh: Mesh | null;
  hasAnimated?: boolean;
  animationStartTime?: number;
  /** Malha: por onde se enxerga atraves do chunk (`sightThrough`); vem junto com a malha. */
  sight?: Uint8Array;
  /** Malha: a camera nao tem como enxergar este chunk. */
  hidden?: boolean;
  readyNotified?: boolean;
  /** `data.blocks`/`borders` sao compartilhados; escrever exige materializar. */
  sharedBlocks?: boolean;
  /** `data.waterLevels` e o vetor de zeros comum; `writeWaterLevel` da a copia privada. */
  sharedWater?: boolean;
  /** `light` e compartilhado; idem. */
  sharedLight?: boolean;
  /** Saiu do alcance e espera em `unloadQueue`. */
  unloadQueued?: boolean;
  /** Raymarch: bricks editados que as texturas ainda nao viram. Ver `markEdited`. */
  editedBricks?: Set<number>;
  /** Dos `editedBricks`, os em que mudou mais que fluido: precisam da mascara e das luzes de novo. */
  editedSolids?: Set<number>;
  /** Raymarch: esta em `publishQueue`. */
  publishQueued?: boolean;
  /** Raymarch: classificacao vinda do worker. Some ao publicar, e na primeira escrita. */
  bricks?: PackedBricks;
  clusterLights?: ClusterLight[];
  /** Raymarch: o chunk ja foi publicado no brickmap global (e precisa ser retirado no unload). */
  inBrickMap?: boolean;
  /** Passo de LOD da malha atual (1 = resolucao cheia); undefined enquanto nao houver malha. */
  lod?: number;
}

/** Luz de todo chunk do raymarch, que nao usa o `LightEngine`: ver `RaymarchChunks`. */
const NO_LIGHT = new Uint8Array(0);

/**
 * Os chunks carregados: onde ficam, como sao lidos e o unico jeito de escrever neles.
 *
 * Quem desenha (`MeshChunks` ou `RaymarchChunks`) e quem edita (`WorldEditor`) trabalham sobre
 * este mesmo conjunto; a escrita passa por `write`, que cuida da copia privada.
 */
export class ChunkStore {
  public readonly loaded = new Map<string, LoadedChunk>();

  // ─── Chunks uniformes ─────────────────────────────────────────────────────
  // Um chunk de ar puro ou de solido puro nao precisa da sua propria copia de 32 KB: todos
  // apontam para o mesmo array por valor, e quem escreve materializa uma copia privada
  // primeiro (copy-on-write). Medido neste projeto, 68% a 90% dos chunks carregados sao
  // uniformes, e e isso que torna possivel carregar longe nos tres eixos.
  private readonly sharedBlocksByValue = new Map<number, VoxelArray>();
  private readonly sharedSliceByValue  = new Map<number, Int16Array>();
  private readonly sharedWaterZero: Uint8Array;
  private readonly sharedLightByValue  = new Map<number, Uint8Array>();

  // Fisica e mira perguntam pelo mesmo chunk centenas de vezes por quadro.
  private lastChunk: LoadedChunk | null = null;

  constructor(
    public readonly chunkSize: number,
    /** Raymarch: ids em 8 bits, sem array de luz nem copia das fatias de borda. */
    private readonly raymarch: boolean,
    private readonly shareUniform: boolean
  ) {
    this.sharedWaterZero = new Uint8Array(chunkSize ** 3);
  }

  /** Transforma o resultado do worker num chunk carregado. */
  public adopt(response: WorkerResponse): LoadedChunk {
    const chunk: LoadedChunk = {
        key: response.chunkKey,
        data: response.chunkData,
        borders: response.borders,
        opaqueMesh: null,
        waterMesh: null,
        // No raymarch a luz e do shader: nenhum array de luz por chunk, so um vazio comum.
        light: this.raymarch
          ? NO_LIGHT
          : response.light ?? new Uint8Array(this.chunkSize ** 3),
        neighbors: [null, null, null, null, null, null]
    };

    chunk.bricks = response.bricks;
    chunk.clusterLights = response.lights;
    if (response.compactBlocks) chunk.data.blocks = response.compactBlocks;
    if (response.dry) {
      chunk.data.waterLevels = this.sharedWaterZero;
      chunk.sharedWater = true;
    }
    if (response.uniform !== undefined && !this.shareUniform && chunk.data.blocks.length === 0) {
      chunk.data.blocks = this.sharedBlocksFor(response.uniform).slice();
    }

    if (this.shareUniform && response.uniform !== undefined) {
      const v = response.uniform;
      chunk.data.blocks = this.sharedBlocksFor(v);
      chunk.data.waterLevels = this.sharedWaterZero;
      chunk.sharedWater = true;
      if (!this.raymarch) chunk.borders = {
        negX: this.sharedSliceFor(v), posX: this.sharedSliceFor(v),
        negY: this.sharedSliceFor(v), posY: this.sharedSliceFor(v),
        negZ: this.sharedSliceFor(v), posZ: this.sharedSliceFor(v)
      };
      chunk.sharedBlocks = true;

      if (response.uniformLight !== undefined) {
        chunk.light = this.sharedLightFor(response.uniformLight);
        chunk.sharedLight = true;
      }
    }
    chunk.beforeLightWrite = () => this.materializeLight(chunk);

    this.loaded.set(response.chunkKey, chunk);
    return chunk;
  }

  public remove(chunk: LoadedChunk): void {
    this.loaded.delete(chunk.key);
    if (this.lastChunk === chunk) this.lastChunk = null;
  }

  public clear(): void {
    this.loaded.clear();
    this.lastChunk = null;
  }

  /**
   * Grava um voxel, o nivel de agua dele e as fatias de borda em que ele aparece. Devolve o
   * indice no chunk. Avisar quem desenha e com quem chama.
   */
  public write(chunk: LoadedChunk, lx: number, ly: number, lz: number, id: number, waterLevel: number): number {
    this.materializeBlocks(chunk, id);
    const s = this.chunkSize;
    const idx = (ly * s + lz) * s + lx;
    chunk.data.blocks[idx] = id;
    this.writeWaterLevel(chunk, idx, waterLevel);

    const borders = chunk.borders;
    if (lx === 0     && borders.negX) borders.negX[ly * s + lz] = id;
    if (lx === s - 1 && borders.posX) borders.posX[ly * s + lz] = id;
    if (ly === 0     && borders.negY) borders.negY[lz * s + lx] = id;
    if (ly === s - 1 && borders.posY) borders.posY[lz * s + lx] = id;
    if (lz === 0     && borders.negZ) borders.negZ[ly * s + lx] = id;
    if (lz === s - 1 && borders.posZ) borders.posZ[ly * s + lx] = id;
    return idx;
  }

  public getBlock(bx: number, by: number, bz: number): number {
    // Fisica e mira leem centenas de voxels vizinhos por quadro, quase todos no mesmo chunk:
    // comparar coordenada evita montar a chave (uma string) em cada leitura.
    const s = this.chunkSize;
    let chunk = this.lastChunk;
    if (!chunk || !(
      bx >= chunk.data.startX && bx < chunk.data.startX + s &&
      by >= chunk.data.startY && by < chunk.data.startY + s &&
      bz >= chunk.data.startZ && bz < chunk.data.startZ + s
    )) {
      const key = this.keyForBlock(bx, by, bz);
      const found = this.loaded.get(key);
      if (!found) return AIR;
      this.lastChunk = chunk = found;
    }
    const idx = ((by - chunk.data.startY) * s + (bz - chunk.data.startZ)) * s + (bx - chunk.data.startX);
    return chunk.data.blocks[idx];
  }

  public getWaterLevel(bx: number, by: number, bz: number): number {
    const key = this.keyForBlock(bx, by, bz);
    const chunk = this.loaded.get(key);
    if (!chunk || !chunk.data.waterLevels) return 0;
    const lx = bx - chunk.data.startX;
    const ly = by - chunk.data.startY;
    const lz = bz - chunk.data.startZ;
    const s = this.chunkSize;
    if (lx < 0 || lx >= s || ly < 0 || ly >= s || lz < 0 || lz >= s) return 0;
    return chunk.data.waterLevels[ly * s * s + lz * s + lx];
  }

  /** Loaded neighbors in LightEngine order: -X, +X, -Y, +Y, -Z, +Z. */
  public neighborChunks(sx: number, sy: number, sz: number): Array<LoadedChunk | null> {
    const s = this.chunkSize;
    return [
      [sx - s, sy, sz], [sx + s, sy, sz],
      [sx, sy - s, sz], [sx, sy + s, sz],
      [sx, sy, sz - s], [sx, sy, sz + s]
    ].map(([x, y, z]) => this.loaded.get(this.chunkKey(x, y, z)) ?? null);
  }

  public chunkKey(startX: number, startY: number, startZ: number): string {
    return `${startX}_${startY}_${startZ}`;
  }

  public decodeKey(key: string): [number, number, number] {
    const parts = key.split('_');
    return [parseInt(parts[0], 10), parseInt(parts[1], 10), parseInt(parts[2], 10)];
  }

  public keyForBlock(bx: number, by: number, bz: number): string {
    return this.chunkKey(
      Math.floor(bx / this.chunkSize) * this.chunkSize, 
      Math.floor(by / this.chunkSize) * this.chunkSize, 
      Math.floor(bz / this.chunkSize) * this.chunkSize
    );
  }

  /**
   * Da ao chunk copias privadas de blocks e das seis fatias de fronteira. Os niveis de agua
   * tem o proprio gancho (`materializeWater`), porque muito chunk editado nunca ve fluido.
   *
   * Precisa ser chamado antes de QUALQUER escrita nesses arrays: enquanto `sharedBlocks`
   * esta marcado, eles sao os arrays compartilhados por valor, e escrever neles apareceria
   * em todo chunk uniforme do mesmo valor no mundo.
   *
   * `id` e o bloco que vai ser escrito: um chunk em 8 bits passa para 16 se ele nao couber.
   */
  public materializeBlocks(chunk: LoadedChunk, id: number = AIR): void {
    // Quem chama vai escrever: a classificacao que o worker mandou deixa de valer.
    chunk.bricks = undefined;
    chunk.clusterLights = undefined;
    if (id > MAX_COMPACT_ID && chunk.data.blocks instanceof Int8Array) {
      chunk.data.blocks = new Int16Array(chunk.data.blocks);
    }
    if (!chunk.sharedBlocks) return;
    chunk.sharedBlocks = false;
    chunk.data.blocks = chunk.data.blocks.slice();
    for (const key of ['negX', 'posX', 'negY', 'posY', 'negZ', 'posZ'] as const) {
      const slice = chunk.borders[key];
      if (slice) chunk.borders[key] = new Int16Array(slice);
    }
  }

  /** Copia privada dos niveis de agua; o mesmo contrato de `materializeBlocks`. */
  public materializeWater(chunk: LoadedChunk): void {
    if (!chunk.sharedWater) return;
    chunk.sharedWater = false;
    chunk.data.waterLevels = new Uint8Array(chunk.data.waterLevels);
  }

  /** Grava o nivel de agua de uma celula. Zero num chunk sem fluido ja e o que esta la. */
  private writeWaterLevel(chunk: LoadedChunk, idx: number, level: number): void {
    if (chunk.sharedWater && level === 0) return;
    this.materializeWater(chunk);
    chunk.data.waterLevels[idx] = level;
  }

  /** Copia privada do array de luz. Chamado pelo gancho `beforeLightWrite`. */
  private materializeLight(chunk: LoadedChunk): void {
    if (!chunk.sharedLight) return;
    chunk.sharedLight = false;
    chunk.light = new Uint8Array(chunk.light);
  }

  private sharedBlocksFor(value: number): VoxelArray {
    let arr = this.sharedBlocksByValue.get(value);
    if (!arr) {
      const compact = this.raymarch && value <= MAX_COMPACT_ID;
      arr = new (compact ? Int8Array : Int16Array)(this.chunkSize ** 3).fill(value);
      this.sharedBlocksByValue.set(value, arr);
    }
    return arr;
  }

  private sharedSliceFor(value: number): Int16Array {
    let arr = this.sharedSliceByValue.get(value);
    if (!arr) {
      arr = new Int16Array(this.chunkSize ** 2).fill(value);
      this.sharedSliceByValue.set(value, arr);
    }
    return arr;
  }

  private sharedLightFor(value: number): Uint8Array {
    let arr = this.sharedLightByValue.get(value);
    if (!arr) {
      arr = new Uint8Array(this.chunkSize ** 3).fill(value);
      this.sharedLightByValue.set(value, arr);
    }
    return arr;
  }
}
