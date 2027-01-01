import type { LoadedChunk } from './ChunkStore';

/**
 * Quem poe os chunks na tela: `MeshChunks`, uma malha por chunk, ou `RaymarchChunks`, um brickmap
 * para o mundo inteiro. Quem carrega e quem edita chunks nao sabe qual dos dois esta ligado.
 */
export interface ChunkRenderer {
  /** Um chunk acabou de sair do worker. `presumedSky`: a luz dele supos ceu aberto acima. */
  chunkArrived(chunk: LoadedChunk, presumedSky: boolean): void;
  /** Um voxel foi gravado, e os dados do chunk ja estao atualizados. */
  voxelChanged(chunk: LoadedChunk, index: number, lx: number, ly: number, lz: number): void;
  /**
   * No brick deste voxel so mudou fluido transparente e sem luz: nem sombra nem luz mudam com ele.
   * Uma chamada por brick basta. Quem nao tem atalho para isso recebe `voxelChanged` por voxel.
   */
  fluidChanged?(chunk: LoadedChunk, lx: number, ly: number, lz: number): void;
  /** O chunk foi reescrito por dentro, e nao se sabe onde. */
  chunkRewritten(chunk: LoadedChunk): void;
  /** Fim de um lote de `voxelChanged` que precisa aparecer junto. */
  editsDone(): void;
  /** Refaz o desenho do chunk, ou de um vizinho cuja borda mudou. */
  rebuild(chunk: LoadedChunk): void;
  remove(chunk: LoadedChunk): void;
  clear(): void;
}
