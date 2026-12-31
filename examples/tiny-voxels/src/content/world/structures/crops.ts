import { SETTINGS } from '../../../settings';
import { TONE as T } from '../palette';
import { hash2 } from '../noise';
import { KEEP, type Voxel } from './kit';

/** Metros em voxels inteiros. As fileiras seguem a grade do mundo, e nao a da construcao: pe, folha e flor encaixam nela. */
const vox = (m: number) => Math.max(1, Math.round(m * SETTINGS.voxels));
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Os pes de uma cultura em fileiras: a quantos voxels este esta do pe mais perto, e o sorteio desse pe. */
function plantOf(v: Voxel, row: number, gap: number): { dx: number; dz: number; roll: number } {
  const p = vox(row), q = vox(gap), dx = mod(v.wx, p) - (p >> 1), dz = mod(v.wz, q) - (q >> 1);
  return { dx, dz, roll: hash2(v.wx - dx, v.wz - dz, v.salt + 80) };
}

/** A folha a `dx`, `dz` voxels do pe, com `long` voxels de cada lado: sobe ate a metade e cai na ponta. */
function leaf(dx: number, dz: number, alongX: boolean, long: 1 | 2): number {
  const d = alongX ? dx : dz, far = Math.abs(d);
  if ((alongX ? dz : dx) || !far || far > long) return KEEP;
  const up = d > 0 === (far === 1);
  return alongX ? (up ? T.cropLeafUpX : T.cropLeafDownX) : up ? T.cropLeafUpZ : T.cropLeafDownZ;
}

/** Uma cultura: o que ha na coluna de `v`, a `k` voxels do chao. */
export type Crop = (v: Voxel, k: number) => number;

const wheat: Crop = (v, k) => {
  const h = hash2(v.wx, v.wz, v.salt), high = vox(0.52) + Math.floor(h * vox(0.17));
  if (h < 0.1 || k > high) return KEEP;
  return k === high ? T.cropWheatEar : k === high - 1 ? T.cropWheatHigh : k ? T.cropWheatStalk : T.cropWheatFoot;
};

const corn: Crop = (v, k) => {
  const { dx, dz, roll } = plantOf(v, 0.5, 0.34), high = vox(1.25) + Math.floor(roll * vox(0.3));
  if (roll < 0.06 || k > high) return KEEP;
  if (!dx && !dz) return k === high ? T.cropTassel : k === Math.round(high * 0.55) || (roll > 0.6 && k === Math.round(high * 0.42)) ? T.cropCob : k ? T.cropStalk : T.cropFoot;
  // As folhas saem aos pares, um par para cada lado.
  const pair = k + Math.floor(roll * 4);
  return k < 1 || k > high - 1 || pair % 2 ? KEEP : leaf(dx, dz, pair % 4 > 0, k > high - 3 ? 1 : 2);
};

const sunflowers: Crop = (v, k) => {
  const { dx, dz, roll } = plantOf(v, 0.67, 0.42), high = vox(0.95) + Math.floor(roll * vox(0.4));
  if (roll < 0.05 || k > high + 1) return KEEP;
  // A flor tem dois voxels de lado, na frente do pe, e todas olham para o nascente.
  if (dx === 1 && (dz === 0 || dz === -1) && k >= high) return k === high ? (dz ? T.cropSunA : T.cropSunB) : dz ? T.cropSunC : T.cropSunD;
  if (!dx && !dz) return k > high ? KEEP : k ? T.cropStalk : T.cropFoot;
  return k < 1 || k > high - 2 || (k + Math.floor(roll * 6)) % 2 ? KEEP : leaf(dx, dz, (k >> 1) % 2 > 0, 1);
};

/** Horta: cada fileira de uma coisa. */
const garden: Crop = (v, k) => {
  const p = vox(0.75), row = Math.floor(v.wz / p), dz = mod(v.wz, p) - (p >> 1), kind = Math.floor(hash2(row, 4, v.salt) * 4);
  if (kind === 0) {
    // Aboboras deitadas entre as ramas.
    const q = vox(1), cx = Math.floor(v.wx / q), dx = mod(v.wx, q) - (q >> 1), r = SETTINGS.voxels * 0.17, roll = hash2(cx, row, v.salt + 81);
    const d = Math.hypot(dx, (k + 0.5 - r * 0.8) * 1.2, dz);
    if (roll < 0.75 && d < r) return Math.cos(Math.atan2(dz, dx) * 6) > 0.75 ? T.clayOrange : T.leafOrange;
    if (roll < 0.75 && !dx && !dz && k < r * 1.8 + 1) return T.stem;
    return k === 0 && Math.abs(dz) <= vox(0.25) && hash2(v.wx, v.wz, v.salt + 82) < 0.7 ? T.cropVine : KEEP;
  }
  if (kind === 1) return k === 0 && Math.abs(dz) <= 1 && mod(v.wx, 2) === mod(dz, 2) ? T.cropLettuce : KEEP;
  if (kind === 2) return k === 0 && Math.abs(dz) <= 1 && hash2(v.wx, v.wz, v.salt + 83) < 0.8 ? T.cropGreens : KEEP;
  return dz === 0 && mod(v.wx, vox(0.25)) < 2 && k < vox(0.5 + 0.2 * hash2(Math.floor(v.wx / vox(0.25)), row, v.salt)) ? T.cropTomato : KEEP;
};

export const CROPS: readonly Crop[] = [wheat, corn, garden, sunflowers];
