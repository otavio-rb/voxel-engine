import { AIR } from '../../blocks/BlockRegistry';
import type { ChunkContext, WorldGenerator } from '../WorldGenerator';

export type VoxelArray = Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array | Float32Array;

interface VolumeBox {
  /** Largura (x), altura (y) e profundidade (z), em voxels. */
  readonly size: readonly [number, number, number];
  /** Canto do volume no mundo. Default [0, 0, 0]. */
  readonly origin?: readonly [number, number, number];
  /** O valor que quer dizer "nada aqui". Default 0. */
  readonly empty?: number;
}

/** Todos os voxels numa lista so, na ordem y, z, x. */
export interface DenseVolume extends VolumeBox {
  readonly voxels: VoxelArray;
}

/** So os pedacos que tem algo: cubos de `side` voxels, na ordem y, z, x, com a chave de `pieceKey`. */
export interface SparseVolume extends VolumeBox {
  readonly side: number;
  readonly pieces: ReadonlyMap<string, VoxelArray>;
}

/** Voxels prontos, de um arquivo, de um exame ou de um calculo. Dados puros: cruzam `postMessage`. */
export type VoxelVolume = DenseVolume | SparseVolume;

/** A chave do pedaco com o voxel `(x, y, z)`, contado a partir do canto do volume. */
export const pieceKey = (side: number, x: number, y: number, z: number): string =>
  `${Math.floor(x / side)},${Math.floor(y / side)},${Math.floor(z / side)}`;

export interface VolumeGeneratorOptions {
  id: string;
  /** Lido a cada chunk. Sem volume, o chunk sai so com `outside`. */
  volume(): VoxelVolume | null | undefined;
  /** O bloco de cada valor, com a posicao no mundo. Default: o proprio valor. */
  block?(value: number, x: number, y: number, z: number): number;
  /** O bloco fora da caixa do volume. Default: ar. */
  outside?(x: number, y: number, z: number): number;
  prepare?: WorldGenerator['prepare'];
}

/** Um gerador que copia um volume para o mundo. */
export function volumeGenerator({ id, volume, block = (value) => value, outside, prepare }: VolumeGeneratorOptions): WorldGenerator {
  return {
    id,
    prepare,
    generate(ctx) {
      const source = volume();
      if (outside) fillOutside(ctx, source, outside);
      if (!source) return;

      const { size, origin: [ox, oy, oz] = [0, 0, 0], empty = 0 } = source;
      const x0 = Math.max(0, ctx.startX - ox), x1 = Math.min(size[0], ctx.endX - ox);
      const y0 = Math.max(0, ctx.startY - oy), y1 = Math.min(size[1], ctx.endY - oy);
      const z0 = Math.max(0, ctx.startZ - oz), z1 = Math.min(size[2], ctx.endZ - oz);

      const copy = (voxels: VoxelArray, px: number, py: number, pz: number, width: number, height: number, depth: number) => {
        for (let y = Math.max(y0, py); y < Math.min(y1, py + height); y++) {
          for (let z = Math.max(z0, pz); z < Math.min(z1, pz + depth); z++) {
            const row = ((y - py) * depth + (z - pz)) * width - px;
            for (let x = Math.max(x0, px); x < Math.min(x1, px + width); x++) {
              const value = voxels[row + x];
              if (value !== empty) ctx.setBlock(x + ox, y + oy, z + oz, block(value, x + ox, y + oy, z + oz));
            }
          }
        }
      };

      if ('voxels' in source) return copy(source.voxels, 0, 0, 0, ...size);
      const { side, pieces } = source;
      const first = (v: number) => Math.floor(v / side) * side;
      for (let y = first(y0); y < y1; y += side) {
        for (let z = first(z0); z < z1; z += side) {
          for (let x = first(x0); x < x1; x += side) {
            const piece = pieces.get(pieceKey(side, x, y, z));
            if (piece) copy(piece, x, y, z, side, side, side);
          }
        }
      }
    }
  };
}

function fillOutside(ctx: ChunkContext, box: VolumeBox | null | undefined, outside: (x: number, y: number, z: number) => number): void {
  const [ox, oy, oz] = box?.origin ?? [0, 0, 0], [sx, sy, sz] = box?.size ?? [0, 0, 0];
  for (let y = ctx.startY; y < ctx.endY; y++) {
    for (let z = ctx.startZ; z < ctx.endZ; z++) {
      const crosses = y >= oy && y < oy + sy && z >= oz && z < oz + sz;
      for (let x = ctx.startX; x < ctx.endX; x++) {
        if (crosses && x >= ox && x < ox + sx) continue;
        const id = outside(x, y, z);
        if (id !== AIR) ctx.setBlock(x, y, z, id);
      }
    }
  }
}
