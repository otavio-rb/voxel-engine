import type { PointCloud } from './pointCloud';
import { CHUNK } from './settings';

/** Lado de cada bloco do volume. O mesmo do chunk, para gerar um chunk ser ler um bloco so. */
const SIDE = CHUNK;

/** Onde o volume esta no mundo real. E o que permite voltar de um voxel para a coordenada medida. */
export interface GeoReference {
  /** Canto do volume, em metros, no sistema do arquivo. */
  readonly east: number;
  readonly north: number;
  readonly altitude: number;
  /** Lado do voxel, em metros. */
  readonly cell: number;
  /** Tamanho do volume, em voxels: largura (x), altura (y) e profundidade (z). */
  readonly size: readonly [number, number, number];
}

/** Volume esparso: so existem os blocos com algum ponto. Passa por `postMessage` como esta. */
export interface VoxelVolume {
  readonly geo: GeoReference;
  /** Por bloco, a classe de cada voxel mais 1, na ordem y, z, x; zero = nenhum ponto caiu ali. */
  readonly blocks: Map<string, Uint8Array>;
}

export interface VoxelizeStats {
  readonly points: number;
  readonly voxels: number;
  /** Pontos acima da altura maxima do mundo, que ficaram de fora. */
  readonly dropped: number;
}

/**
 * Agrupa os pontos em voxels de `cell` metros. Quando varios pontos caem no mesmo voxel, vale a
 * classe da maioria (votacao de Boyer-Moore: um candidato e um saldo por voxel, sem histograma).
 *
 * O arquivo usa Z para cima e a engine usa Y para cima, com Z crescendo para o sul:
 * leste -> x, altitude -> y, norte -> -z.
 */
export function voxelize(cloud: PointCloud, cell: number, maxHeight = Infinity): { volume: VoxelVolume; stats: VoxelizeStats } {
  if (cloud.count === 0) throw new Error('Nenhum ponto encontrado no arquivo.');
  if (!(cell > 0)) throw new Error('O tamanho do voxel precisa ser maior que zero.');

  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const { positions, classes } = cloud;
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    if (positions[i] < min[axis]) min[axis] = positions[i];
    if (positions[i] > max[axis]) max[axis] = positions[i];
  }
  // A folga evita que o arredondamento jogue um ponto da borda no voxel anterior.
  const at = (i: number, axis: number) => Math.floor((positions[i * 3 + axis] - min[axis]) / cell + 1e-6);
  const span = (axis: number) => Math.floor((max[axis] - min[axis]) / cell + 1e-6) + 1;
  const size: [number, number, number] = [span(0), Math.min(span(2), maxHeight), span(1)];

  const blocks = new Map<string, Uint8Array>();
  const balances = new Map<string, Uint16Array>();
  let voxels = 0, dropped = 0;
  for (let i = 0; i < cloud.count; i++) {
    const x = at(i, 0), z = size[2] - 1 - at(i, 1), y = at(i, 2);
    if (y >= size[1]) { dropped++; continue; }

    const key = blockKey(x, y, z);
    let block = blocks.get(key), balance = balances.get(key);
    if (!block || !balance) {
      blocks.set(key, block = new Uint8Array(SIDE ** 3));
      balances.set(key, balance = new Uint16Array(SIDE ** 3));
    }
    const slot = cellIndex(x, y, z), kind = Math.min(classes[i], 254) + 1;
    if (block[slot] === 0) voxels++;
    if (balance[slot] === 0) { block[slot] = kind; balance[slot] = 1; }
    else if (block[slot] === kind) balance[slot] = Math.min(65535, balance[slot] + 1);
    else balance[slot]--;
  }

  const geo = { east: min[0], north: min[1], altitude: min[2], cell, size };
  return { volume: { geo, blocks }, stats: { points: cloud.count, voxels, dropped } };
}

/** Classe do voxel, ou -1 se nenhum ponto caiu nele. */
export function classAt(volume: VoxelVolume, x: number, y: number, z: number): number {
  const block = volume.blocks.get(blockKey(x, y, z));
  return block ? block[cellIndex(x, y, z)] - 1 : -1;
}

/** Centro do voxel no sistema de coordenadas do arquivo. */
export function toWorld(geo: GeoReference, x: number, y: number, z: number): { east: number; north: number; altitude: number } {
  return {
    east: geo.east + (x + 0.5) * geo.cell,
    north: geo.north + (geo.size[2] - 1 - z + 0.5) * geo.cell,
    altitude: geo.altitude + (y + 0.5) * geo.cell
  };
}

/** Chave do bloco que contem o voxel. */
export const blockKey = (x: number, y: number, z: number) => `${Math.floor(x / SIDE)},${Math.floor(y / SIDE)},${Math.floor(z / SIDE)}`;
const cellIndex = (x: number, y: number, z: number) => ((y & (SIDE - 1)) * SIDE + (z & (SIDE - 1))) * SIDE + (x & (SIDE - 1));
