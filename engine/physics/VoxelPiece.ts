import { Quaternion, Vector3 } from 'three';
import { AIR, blockRegistry } from '../blocks/BlockRegistry';

/** Um pedaco solto de voxels: ids numa caixa, com ar (-1) onde nao ha nada. */
export interface VoxelPiece {
  readonly size: readonly [x: number, y: number, z: number];
  /** `(y * sz + z) * sx + x`. */
  readonly ids: Int16Array;
  /** Quantos voxels nao sao ar. */
  readonly count: number;
}

/** Massa em kg; distancias em voxels. */
export interface MassProperties {
  mass: number;
  /** Centro de massa, a partir do canto da peca. */
  center: Vector3;
  /** Momentos principais de inercia, em kg * voxel^2, e os eixos deles. */
  inertia: Vector3;
  axes: Quaternion;
}

/** Trabalho grande cortado em pedacos: quem chama decide quando continuar depois de cada `yield`. */
export type Sliced<T> = Generator<void, T, void>;

/** Roda um trabalho cortado ate o fim, de uma vez. */
export function finish<T>(work: Sliced<T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** Um bloco macico de um material so. */
export function solidPiece(id: number, sx: number, sy = sx, sz = sx): VoxelPiece {
  return { size: [sx, sy, sz], ids: new Int16Array(sx * sy * sz).fill(id), count: sx * sy * sz };
}

/** Monta a peca de uma lista `x, y, z` de voxels do mundo. `origin` e o canto dela no mundo. */
export function* gatherPiece(cells: ArrayLike<number>, idAt: (x: number, y: number, z: number) => number): Sliced<{ piece: VoxelPiece; origin: Vector3 }> {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < cells.length; i++) {
    const axis = i % 3;
    if (cells[i] < min[axis]) min[axis] = cells[i];
    if (cells[i] > max[axis]) max[axis] = cells[i];
  }
  const size: [number, number, number] = [max[0] - min[0] + 1, max[1] - min[1] + 1, max[2] - min[2] + 1];
  const ids = new Int16Array(size[0] * size[1] * size[2]).fill(AIR);
  let count = 0;
  yield;
  for (let i = 0; i < cells.length; i += 3) {
    const at = ((cells[i + 1] - min[1]) * size[2] + cells[i + 2] - min[2]) * size[0] + cells[i] - min[0];
    if (ids[at] === AIR) count++;
    ids[at] = idAt(cells[i], cells[i + 1], cells[i + 2]);
    if (i % 12288 === 12285) yield;
  }
  return { piece: { size, ids, count }, origin: new Vector3(...min) };
}

/** Massa, centro e inercia somados voxel a voxel, com a `density` de cada bloco. */
export function massOf(piece: VoxelPiece, voxelsPerBlock: number): MassProperties {
  const [sx, sy, sz] = piece.size, volume = 1 / voxelsPerBlock ** 3;
  let mass = 0, x1 = 0, y1 = 0, z1 = 0, xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
  for (let y = 0, i = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++, i++) {
    const id = piece.ids[i];
    if (id === AIR) continue;
    const m = blockRegistry.getDensity(id) * volume, px = x + 0.5, py = y + 0.5, pz = z + 0.5;
    mass += m;
    x1 += m * px; y1 += m * py; z1 += m * pz;
    xx += m * px * px; yy += m * py * py; zz += m * pz * pz;
    xy += m * px * py; xz += m * px * pz; yz += m * py * pz;
  }
  const center = new Vector3(x1, y1, z1).divideScalar(mass), { x, y, z } = center;
  // Segundos momentos em volta do centro, mais o de cada cubo em volta do proprio meio (m / 12 por eixo).
  const cxx = xx - mass * x * x + mass / 12, cyy = yy - mass * y * y + mass / 12, czz = zz - mass * z * z + mass / 12;
  const { values, axes } = diagonalize([
    cyy + czz, -(xy - mass * x * y), -(xz - mass * x * z),
    cxx + czz, -(yz - mass * y * z),
    cxx + cyy
  ]);
  return { mass, center, inertia: values, axes };
}

/** Jacobi numa matriz simetrica `[xx, xy, xz, yy, yz, zz]`. */
function diagonalize([xx, xy, xz, yy, yz, zz]: number[]): { values: Vector3; axes: Quaternion } {
  const a = [[xx, xy, xz], [xy, yy, yz], [xz, yz, zz]], axes = new Quaternion(), turn = new Quaternion();
  const unit = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
  const scale = Math.max(xx, yy, zz);
  for (let sweep = 0; sweep < 24; sweep++) {
    const [p, q] = ([[0, 1], [0, 2], [1, 2]] as const).reduce((best, at) => Math.abs(a[at[0]][at[1]]) > Math.abs(a[best[0]][best[1]]) ? at : best);
    if (Math.abs(a[p][q]) <= 1e-9 * scale) break;
    const angle = 0.5 * Math.atan2(2 * a[p][q], a[p][p] - a[q][q]), c = Math.cos(angle), s = Math.sin(angle);
    const g = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    g[p][p] = g[q][q] = c; g[p][q] = -s; g[q][p] = s;
    const mul = (l: number[][], r: number[][]) => l.map((row) => [0, 1, 2].map((j) => row[0] * r[0][j] + row[1] * r[1][j] + row[2] * r[2][j]));
    const t = mul(mul([0, 1, 2].map((i) => g.map((row) => row[i])), a), g);
    for (let i = 0; i < 3; i++) a[i] = t[i];
    // Girar p para q e girar em volta do terceiro eixo; no plano XZ o sentido se inverte.
    const third = 3 - p - q;
    axes.multiply(turn.setFromAxisAngle(unit[third], third === 1 ? -angle : angle));
  }
  return { values: new Vector3(a[0][0], a[1][1], a[2][2]), axes: axes.normalize() };
}

/**
 * Cobre a peca com no maximo `limit` caixas `x, y, z, largura, altura, fundo`.
 *
 * Uma copa de minivoxels daria milhares: ela e refeita em cubos de 2, 4, 8... voxels, cheios quando ao
 * menos metade do que ha neles e solido, ate caber. O erro fica em meio cubo.
 */
export function* coverWithBoxes(piece: VoxelPiece, limit: number): Sliced<number[]> {
  const [sx, sy, sz] = piece.size;
  for (let f = 1; f < Math.max(sx, sy, sz); f *= 2) {
    const nx = Math.ceil(sx / f), ny = Math.ceil(sy / f), nz = Math.ceil(sz / f);
    const fill = new Uint32Array(nx * ny * nz);
    for (let y = 0, i = 0; y < sy; y++) {
      for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++, i++) {
        if (piece.ids[i] !== AIR) fill[((Math.floor(y / f)) * nz + Math.floor(z / f)) * nx + Math.floor(x / f)]++;
      }
      if (y % 16 === 15) yield;
    }
    const full = new Uint8Array(fill.length);
    let any = false;
    for (let y = 0, i = 0; y < ny; y++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++, i++) {
      const room = (Math.min(sx, (x + 1) * f) - x * f) * (Math.min(sy, (y + 1) * f) - y * f) * (Math.min(sz, (z + 1) * f) - z * f);
      if (fill[i] * 2 >= room) { full[i] = 1; any = true; }
    }
    yield;
    const boxes = any ? mergeCells(full, nx, ny, nz, limit) : null;
    if (!boxes) continue;
    for (let i = 0; i < boxes.length; i += 6) {
      const size = [sx, sy, sz];
      for (let a = 0; a < 3; a++) {
        const from = boxes[i + a] * f, to = Math.min(size[a], (boxes[i + a] + boxes[i + 3 + a]) * f);
        boxes[i + a] = from;
        boxes[i + 3 + a] = to - from;
      }
    }
    return boxes;
  }
  return [0, 0, 0, sx, sy, sz];
}

/** Junta celulas cheias em caixas; `null` se passar de `limit`. Gasta `full`. */
function mergeCells(full: Uint8Array, nx: number, ny: number, nz: number, limit: number): number[] | null {
  const out: number[] = [];
  const free = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) if (!full[(y * nz + z) * nx + x]) return false;
    return true;
  };
  for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    if (!full[(y * nz + z) * nx + x]) continue;
    if (out.length >= limit * 6) return null;
    let w = 1, h = 1, d = 1;
    while (x + w < nx && free(x + w, y, z, x + w + 1, y + 1, z + 1)) w++;
    while (z + d < nz && free(x, y, z + d, x + w, y + 1, z + d + 1)) d++;
    while (y + h < ny && free(x, y + h, z, x + w, y + h + 1, z + d)) h++;
    for (let j = y; j < y + h; j++) for (let k = z; k < z + d; k++) full.fill(0, (j * nz + k) * nx + x, (j * nz + k) * nx + x + w);
    out.push(x, y, z, w, h, d);
  }
  return out;
}
