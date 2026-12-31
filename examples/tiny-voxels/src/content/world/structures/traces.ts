import { TONE as T } from '../palette';
import { hash2, hash3 } from '../noise';
import { AIR, KEEP, beam, boards, bone, box, drift, hut, ice, painted, rep, rod, rubble, sandstone, shade, speck, stone, thatch, trait, type StructureDef, type Voxel } from './kit';

// O que sobra de quem vive num lugar: lavouras, covas, tocos, escavacoes e os marcos na beira dos caminhos.
// Quase tudo aqui e `yard`: acompanha o chao, em vez de pedir um chao plano.

const nothing = () => KEEP;

function fieldAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az);
  if (ring > 5.9 || y < -0.35) return KEEP;
  if (ring > 5.65) {
    if (z > 0 && ax < 0.9) return KEEP;
    const u = ax > az ? z : x;
    // Uma ou outra tabua ja caiu.
    const gone = hash2(Math.floor((u + 40) / 1.6), ax > az ? 1 : 2, v.salt) < 0.14;
    return y < 1.1 && (rep(u, 1.6) < 0.2 || (!gone && (Math.abs(y - 0.45) < 0.09 || Math.abs(y - 0.88) < 0.09))) ? T.beamPale : KEEP;
  }
  if (ring > 5) return KEEP;
  if (Math.hypot(x - 1, z) < 0.8 && y > 0) {
    const sx = x - 1;
    if (Math.abs(sx) < 0.09 && Math.abs(z) < 0.09 && y < 1.6) return T.beamMid;
    if (Math.hypot(sx, y - 1.75, z) < 0.27) return T.leafOrange;
    if (Math.abs(z) < 0.14 && (Math.abs(sx) < 0.25 ? y > 0.8 && y < 1.5 : Math.abs(sx) < 0.8 && Math.abs(y - 1.35) < 0.11)) return T.clothBlue;
    return y > 1.95 && y < 2.4 && Math.hypot(sx, z) < (y < 2.08 ? 0.45 : 0.22) ? T.thatchDark : KEEP;
  }
  const row = rep(z, 0.9), crop = Math.floor(trait(v, 7) * 3) + (x < -0.6 ? 1 : 0);
  if (y < 0) return speck(v) < 0.5 ? T.soilDark : T.soilMid;
  if (row > 0.4) return KEEP;
  if (crop % 3 === 0) return y < 0.5 + 0.5 * hash2(v.wx, v.wz, v.salt) ? (y < 0.35 ? T.bladeDryLow : y < 0.6 ? T.bladeDryMid : T.bladeDryTip) : KEEP;
  const p = Math.hypot(rep(x, 0.9) - 0.4, y - 0.18, row - 0.2);
  return p < 0.27 ? (crop % 3 === 1 ? (p > 0.2 ? T.leafLime : T.leafLight) : speck(v) < 0.25 ? T.leafRed : T.leafOrange) : KEEP;
}

function gravesAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az);
  if (ring > 4.5 || y < -0.5) return KEEP;
  if (ring > 4.15) return z > 0 && ax < 0.8 ? KEEP : y < 0.45 + 0.3 * hash2(Math.floor((ax > az ? z : x) / 0.5), 3, v.salt) ? rubble(v) : KEEP;
  if (ring > 3.8) return KEEP;
  const i = Math.floor((x + 3.8) / 1.9), k = Math.floor((z + 3.8) / 2.5), dx = rep(x + 3.8, 1.9) - 0.95, dz = rep(z + 3.8, 2.5) - 0.5, h = hash2(i, k, v.salt);
  if (h < 0.2 || (Math.abs(i - 1.5) < 1 && k === 2)) return KEEP;
  const high = 0.7 + h * 0.6;
  if (Math.abs(dz) < 0.13 && y > -0.4) {
    if (h > 0.7) return Math.abs(dx) < 0.11 && y < high + 0.2 ? T.stonePale : Math.abs(dx) < 0.4 && Math.abs(y - high * 0.72) < 0.1 ? T.stonePale : KEEP;
    return Math.abs(dx) < 0.38 && y < high - dx * dx * 1.6 ? (speck(v) < 0.25 ? T.stoneMoss : T.stoneGrey) : KEEP;
  }
  // Terra revolvida, com flores em algumas.
  if (dz > 0.13 && dz < 1.6 && Math.abs(dx) < 0.45) return y < 0.12 ? (speck(v) < 0.5 ? T.soilMid : T.soilWarm) : h > 0.5 && y < 0.35 && Math.abs(dz - 0.45) < 0.2 && speck(v) < 0.4 ? T.flowerLavender : KEEP;
  return KEEP;
}

function stumpsAt(v: Voxel): number {
  const { x, y, z } = v, d = Math.hypot(x, z);
  if (d > 5.2 || y < -0.4) return KEEP;
  // Uma tora no chao, com o corte claro na ponta, e a pilha pronta para carregar.
  const log = rod(v, -3.2, 0.28, 1.4, 1.2, 0.28, 2.6);
  if (log < 0.33) return x > 1.05 || x < -3.1 ? T.beamPale : beam(v);
  if (x > 1.6 && x < 4 && z > -1.6 && z < 0.2 && y < 1.2 - Math.abs(z + 0.7) * 1.1) return Math.hypot(rep(z, 0.42) - 0.21, rep(y, 0.42) - 0.21) < 0.2 ? (x < 1.72 || x > 3.88 ? T.beamPale : beam(v)) : KEEP;
  const cx = Math.floor(x / 2.1), cz = Math.floor(z / 2.1), h = hash2(cx, cz, v.salt);
  if (h < 0.35 || Math.hypot((cx + 0.5) * 2.1, (cz + 0.5) * 2.1) > 4) return y < 0.1 && y > 0 && speck(v) < 0.04 ? T.beamPale : KEEP;
  const r = Math.hypot(x - (cx + 0.5) * 2.1, z - (cz + 0.5) * 2.1), size = 0.26 + 0.18 * h + 0.18 * Math.exp(-Math.max(0, y) * 5);
  return r < size && y < 0.3 + h * 0.3 ? (y > 0.2 + h * 0.3 ? (rep(r, 0.17) < 0.06 ? T.beamMid : T.beamPale) : beam(v)) : KEEP;
}

/** Escavacao: um buraco escorado, com uma cabeca de pedra saindo da areia. */
function digAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az);
  if (ring > 4.6) return KEEP;
  const face = Math.hypot(x / 1.1, (y + 0.75) / 1.3, (z + 0.4) / 1.1);
  if (face < 1 && y > -1) return z > 0.35 && Math.abs(ax - 0.38) < 0.15 && Math.abs(y + 0.35) < 0.1 ? T.beamDark : T.rockTan;
  if (face < 1.3 && z < 0 && ax > 0.55 && y > -1 && y < 0.35) return rep(y, 0.36) < 0.17 ? T.clothBlue : T.clothGold;
  if (ring < 2.6 && y < 0) return ring > 2.45 ? (rep(ax > az ? z : x, 1.2) < 0.2 || y > -0.2 ? drift(v) : AIR) : y < -0.88 ? T.sandDeep : AIR;
  if (Math.abs(ax - 3) < 0.09 && Math.abs(az - 3) < 0.09 && y > -0.3 && y < 0.9) return beam(v);
  if (y > 0.62 && y < 0.76 && Math.abs(ring - 3) < 0.07) return T.thatchLight;
  // Entulho de um lado, caixas do outro.
  const pile = 1 - Math.hypot(x + 3.7, z + 1) * 0.9;
  if (y > -0.2 && y < pile) return shade(v, T.sandDeep, T.sandMid, T.rockTan);
  return box(x - 3.8, y - 0.3, z - 0.8, 0.32) || box(x - 3.75, y - 0.3, z + 0.1, 0.32) ? boards(v, y) : KEEP;
}

function lavenderAt(v: Voxel): number {
  const { x, y, z } = v, row = rep(x, 1.1), d = Math.max(Math.abs(x), Math.abs(z) * 0.85);
  if (d > 5.3 + 0.4 * hash2(Math.floor(x / 1.1), 1, v.salt) || y < -0.2) return KEEP;
  if (y < 0) return speck(v) < 0.5 ? T.soilWarm : T.soilMid;
  const bush = 0.6 * Math.sqrt(Math.max(0, 1 - ((row - 0.55) / 0.4) ** 2)) + 0.15 * hash2(v.wx, v.wz, v.salt);
  return Math.abs(row - 0.55) < 0.4 && y < bush ? (y < 0.2 ? T.stem : speck(v) < 0.5 ? T.flowerLavender : T.flowerViolet) : KEEP;
}

const yardOnly = { low: -1, high: 0.2, at: nothing };
export const field: StructureDef = { id: 'field', name: 'Lavoura', aliases: ['lavoura', 'plantacao'], bare: 5.6, r: 6.8, half: 6, ...yardOnly, yard: fieldAt };
export const graves: StructureDef = { id: 'graves', name: 'Cemitério', aliases: ['cemiterio', 'tumulos'], r: 4.6, half: 4.6, ...yardOnly, yard: gravesAt };
export const stumps: StructureDef = { id: 'stumps', name: 'Clareira do lenhador', aliases: ['clareira', 'tocos'], r: 5, half: 5.3, ...yardOnly, yard: stumpsAt };
export const dig: StructureDef = { id: 'dig', name: 'Escavação', aliases: ['escavacao'], bare: 3, r: 4.7, half: 4.7, ...yardOnly, yard: digAt };
export const lavenderRows: StructureDef = { id: 'lavenderrows', name: 'Canteiros de lavanda', aliases: ['canteiros'], bare: 5.2, r: 6.2, half: 6.9, ...yardOnly, yard: lavenderAt };
export const mudHut: StructureDef = { id: 'mudhut', name: 'Cabana de barro', aliases: ['cabana de barro'], r: 2.9, half: 2.9, low: -0.7, high: 4.6, foot: [[0, 0, 2.05]], door: [0, 2], round: true, base: () => T.adobeDark, at: (v) => hut(v, 2, 2.15, 2.1, painted) };

// ─── Marcos de beira de caminho ──────────────────────────────────────────────

const mark = (id: string, yard: (v: Voxel) => number, half = 0.7): StructureDef => ({ id, name: id, aliases: [], r: half, half, ...yardOnly, yard });
const post = (v: Voxel, h: number) => Math.abs(v.x) < 0.09 && Math.abs(v.z) < 0.09 && v.y > -0.4 && v.y < h;

/** Placa na entrada do caminho. */
export const sign = mark('sign', (v) => {
  if (post(v, 1.75)) return beam(v);
  const arrow = v.y > 1.32 ? 1 : -1, h = Math.abs(v.y - (arrow > 0 ? 1.5 : 1.12));
  return h < 0.15 && Math.abs(v.z - 0.12) < 0.07 && v.x * arrow > -0.35 && v.x * arrow < 0.62 - h ? T.plank : KEEP;
});
export const lampPost = mark('lamp', (v) => (post(v, 2) ? T.beamDark : box(v.x, v.y - 2.12, v.z, 0.15) ? T.lamp : Math.max(Math.abs(v.x), Math.abs(v.z)) < 0.24 && v.y > 2.24 && v.y < 2.36 ? T.slateDark : KEEP));
export const cairn = mark('cairn', (v) => {
  const k = Math.floor(v.y / 0.28), r = 0.5 - k * 0.1;
  return v.y > -0.2 && v.y < 1.1 && Math.hypot(v.x + 0.06 * Math.sin(k * 5), v.z) < r ? rubble(v) : KEEP;
});
export const skullPole = mark('skull', (v) => {
  if (post(v, 1.4)) return T.beamDark;
  const d = Math.hypot(v.x, v.y - 1.6, v.z);
  return d < 0.27 ? (v.z > 0.12 && Math.abs(Math.abs(v.x) - 0.12) < 0.06 && v.y > 1.55 ? T.mossGlow : bone(v)) : KEEP;
});
export const brokenColumn = mark('column', (v) => {
  const d = Math.hypot(v.x, v.z), h = 0.7 + 1.9 * trait(v, 11) + 0.25 * hash2(v.wx >> 1, v.wz >> 1, v.salt);
  return v.y < 0.25 ? (v.y > -0.6 && d < 0.6 ? sandstone(v, v.x) : KEEP) : v.y < h && d < 0.4 ? (rep(v.y, 0.8) < 0.1 ? T.rockRust : T.sandDeep) : KEEP;
});
export const torch = mark('torch', (v) => (post(v, 1.5) ? beam(v) : v.y > 1.45 && v.y < 1.95 && Math.hypot(v.x, v.z) < 0.24 - Math.abs(v.y - 1.6) * 0.45 ? T.ember : KEEP));
export const runeStone = mark('rune', (v) => {
  const w = 0.42 - v.y * 0.08, ax = Math.abs(v.x);
  if (v.y < -0.4 || v.y > 1.7 - ax * 0.6 || ax > w || Math.abs(v.z) > 0.2) return v.y > -0.1 && v.y < 0.2 && Math.hypot(v.x, v.z) < 0.6 ? ice(v) : KEEP;
  return v.z > 0.08 && ax < 0.24 && v.y > 0.4 && v.y < 1.3 && hash3(Math.floor(v.x / 0.12), Math.floor(v.y / 0.12), 1, v.salt) < 0.38 ? T.crystalBlue : rubble(v);
});
export const stoneLamp = mark('stonelamp', (v) => {
  const m = Math.max(Math.abs(v.x), Math.abs(v.z)), y = v.y;
  if (y < 0.2) return y > -0.4 && m < 0.3 ? T.stoneMid : KEEP;
  if (y < 0.8) return m < 0.13 ? T.stoneGrey : KEEP;
  if (y < 1.2) return m < 0.14 ? T.lamp : m < 0.26 && (y < 0.92 || (Math.abs(v.x) > 0.13 && Math.abs(v.z) > 0.13)) ? T.stoneGrey : KEEP;
  return m < 0.4 - (y - 1.2) ? T.stoneMid : KEEP;
});
export const fallenStones = mark('fallen', (v) => {
  const d = Math.hypot(v.x / 0.8, (v.y - 0.1) / 0.45, v.z / 0.55);
  return d < 0.85 + 0.2 * hash3(v.wx >> 2, v.wy >> 2, v.wz >> 2, v.salt) && v.y > -0.3 ? stone(v, v.x) : KEEP;
}, 0.9);
export const paintedPole = mark('pole', (v) => (Math.abs(v.x) < 0.14 && Math.abs(v.z) < 0.14 && v.y > -0.4 && v.y < 1.7 ? (rep(v.y, 0.6) < 0.2 ? T.clothRed : rep(v.y, 0.6) < 0.4 ? T.clothWhite : T.beamDark) : v.y > 1.65 && v.y < 1.95 && Math.abs(v.z) < 0.1 && Math.abs(v.x) < 0.45 - (1.95 - v.y) ? thatch(v) : KEEP));

export const MARKS: readonly StructureDef[] = [sign, lampPost, cairn, skullPole, brokenColumn, torch, runeStone, stoneLamp, fallenStones, paintedPole];
