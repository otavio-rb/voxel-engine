import { TONE as T } from '../palette';
import { hash2, hash3 } from '../noise';
import { KEEP, adobe, arch, beam, boards, bone, box, campfire, cloth, drift, hang, hut, rep, rod, rubble, sandstone, shade, speck, spiral, thatch, trait, turned, type StructureDef, type Voxel } from './kit';

// ─── Savana ──────────────────────────────────────────────────────────────────

/** Barro pintado com faixas em ziguezague. */
const painted = (v: Voxel, u: number) => {
  const zig = Math.abs(rep(u, 0.9) - 0.45);
  if (v.y > 0.85 && v.y < 1.5 && Math.abs(v.y - 1 - zig * 0.7) < 0.12) return T.clothWhite;
  return v.y < 0.4 ? T.tileMid : Math.abs(v.y - 1.7) < 0.09 ? T.beamDark : adobe(v);
};
function bomaAt(v: Voxel): number {
  const { x, y, z } = v, d = Math.hypot(x, z), a = Math.atan2(z, x);
  if (d > 11.7) return KEEP;
  if (d > 11.2) {
    if (z > 0 && Math.abs(x) < 1.5) return KEEP;
    const k = Math.floor(a / 0.045);
    return y > -0.4 && y < 1.1 + 0.9 * hash2(k, 5, v.salt) ? drift(v) : KEEP;
  }
  // Cinco cabanas viradas para a fogueira, com a entrada livre.
  const k = Math.round((a - Math.PI / 2) / (Math.PI / 3)), mid = Math.PI / 2 + k * (Math.PI / 3);
  if (k !== 0) {
    const cx = Math.cos(mid) * 7.6, cz = Math.sin(mid) * 7.6, big = 1.75 + 0.45 * hash2(rep(k, 6), 6, v.salt);
    if (Math.hypot(x - cx, z - cz) < big + 0.7) {
      const id = hut(turned(v, cx, cz, Math.atan2(-cx, -cz)), big, 2.15, 2.1, painted);
      if (id !== KEEP) return id;
    }
  }
  const fire = campfire(v, 0, 0);
  if (fire !== KEEP) return fire;
  for (let i = 0; i < 4; i++) { const b = i * 1.57 + 0.78, c = Math.cos(b), s = Math.sin(b); if (rod(v, c * 2 - s * 0.7, 0.2, s * 2 + c * 0.7, c * 2 + s * 0.7, 0.2, s * 2 - c * 0.7) < 0.22) return beam(v); }
  // Potes.
  for (let i = 0; i < 4; i++) { const p = Math.hypot(x - 3.6 - i * 0.55, (y - 0.3) * 0.85, z - 1.2 + (i % 2) * 0.5); if (p < 0.27) return i % 2 ? T.tileMid : T.adobeDark; }
  return y < 0 && y > -0.13 && d < 4.8 - hash2(v.wx >> 2, v.wz >> 2, v.salt) ? (speck(v) < 0.5 ? T.adobeDark : T.pathDark) : KEEP;
}

function granaryAt(v: Voxel): number {
  const { x, y, z } = v;
  // Dois celeiros sobre estacas, longe dos bichos.
  for (const [cx, cz, r] of [[-1.3, -0.5, 1.15], [1.5, 0.5, 0.95]]) {
    const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
    if (d > r + 0.6) continue;
    if (y < 1.3) { if (Math.abs(Math.abs(dx) - r * 0.62) < 0.13 && Math.abs(Math.abs(dz) - r * 0.62) < 0.13 && y > -0.5) return beam(v); continue; }
    if (y < 1.5) return d < r + 0.15 ? beam(v) : KEEP;
    const belly = r * (0.85 + 0.15 * Math.sin((y - 1.5) * 1.7)), top = 3.3 + (r + 0.6 - d) * 1.15;
    if (y > top) return y < top + 0.35 ? thatch(v) : KEEP;
    if (d < belly && y < top) return dz > 0 && box(dx, y - 2.5, dz - belly, 0.3) ? T.beamDark : rep(y, 0.45) < 0.13 ? T.thatchDark : adobe(v);
  }
  const ladder = Math.abs(z - 1.9 + y * 0.25);
  if (y > -0.2 && y < 2.4 && ladder < 0.09 && x > -1.7 && x < -0.9) return x < -1.57 || x > -1.03 || rep(y, 0.4) < 0.13 ? beam(v) : KEEP;
  return KEEP;
}

function lookoutAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az), d = Math.hypot(x, z);
  if (y < -0.5 || ring > 2.9) return KEEP;
  if (y < 6) {
    const leg = 2.3 - y * 0.08;
    if (Math.abs(ax - leg) < 0.15 && Math.abs(az - leg) < 0.15) return beam(v);
    if (Math.abs(ring - leg) < 0.1 && y > 0.4) { const u = ax > az ? z : x, t = rep(y, 2.8) / 2.8; if (Math.abs(Math.abs(u) - t * leg) < 0.1) return drift(v); }
    if (d < 0.16) return beam(v);
    if (d < 1.55 && y >= 0 && y < 5.95 && spiral(x, z, y, 3) < 0.2) return boards(v, Math.atan2(z, x));
  }
  if (y > 5.8 && y < 6) return ring < 2.3 && !(d < 1.6 && x < 0.2) ? boards(v, x) : KEEP;
  if (y > 6 && y < 8.6 && Math.abs(ax - 2.1) < 0.14 && Math.abs(az - 2.1) < 0.14) return beam(v);
  if (y > 6 && y < 7 && ring > 2.05 && ring < 2.3) return y > 6.85 || Math.abs(y - 6.45) < 0.07 ? drift(v) : KEEP;
  const roof = 8 + (2.9 - ring) * 0.6;
  return y > roof && y < roof + 0.4 ? thatch(v) : hang(x, y - 8.4, z, 1.4);
}

const PAINT = [T.clothRed, T.clothGold, T.clothBlue, T.clothWhite, T.tileMid];
function totemsAt(v: Voxel): number {
  const { x, y, z } = v;
  for (const [i, px, pz, h] of [[0, 0, -0.6, 5.2], [1, -1.8, 0.4, 3.9], [2, 1.8, 0.4, 3.4]]) {
    const dx = x - px, dz = z - pz, m = Math.max(Math.abs(dx), Math.abs(dz)), face = Math.floor(y / 1.3), f = rep(y, 1.3), tone = PAINT[Math.floor(hash2(face, i, v.salt) * 5)];
    if (y > h || y < -0.6) continue;
    // Asas no rosto de cima.
    if (y > h - 1 && y < h - 0.25 && Math.abs(dz) < 0.13 && Math.abs(dx) < 1.35 - (h - 0.25 - y) * 0.9) return Math.abs(dx) > 0.5 ? (rep(dx, 0.4) < 0.2 ? tone : T.clothWhite) : beam(v);
    if (dz > 0.3 && dz < 0.65 && Math.abs(dx) < 0.13 && f > 0.5 && f < 0.75) return T.clothGold;
    if (m > 0.42) continue;
    if (dz > 0.26 && Math.abs(Math.abs(dx) - 0.22) < 0.11 && f > 0.78 && f < 1.02) return T.clothWhite;
    if (dz > 0.26 && f > 0.15 && f < 0.35 && Math.abs(dx) < 0.3) return T.beamDark;
    return f < 0.13 ? T.beamDark : f > 1.1 ? tone : m > 0.3 || f < 0.4 ? beam(v) : tone;
  }
  const d = Math.hypot(x, z);
  return d < 2.9 && d > 2.5 && y > -0.2 && y < 0.25 && rep(Math.atan2(z, x), 0.35) < 0.2 ? rubble(v) : KEEP;
}

function skeletonAt(v: Voxel): number {
  const { x, y, z } = v, az = Math.abs(z);
  // Espinha curvada, costelas que afinam para a cauda e a cabeca caida na areia.
  const back = 2.3 - 0.075 * (x - 1) ** 2;
  if (x > -5.2 && x < 3.3 && Math.hypot(y - back, z) < (rep(x, 0.45) < 0.25 ? 0.24 : 0.15)) return bone(v);
  if (x > -3.2 && x < 2.9 && rep(x + 0.1, 0.85) < 0.2 && y > -0.4 && y < back + 0.1) {
    const w = 1.75 - 0.1 * (x - 1) ** 2, t = (y + 0.3) / (back + 0.3);
    if (hash2(Math.floor((x + 0.1) / 0.85), z > 0 ? 1 : 0, v.salt) > 0.14 && Math.abs(az - w * Math.sqrt(Math.max(0, 1 - t ** 3)) * (0.75 + 0.25 * t)) < 0.13) return bone(v);
  }
  const hx = x - 4.2, hy = y - 0.75, skull = Math.hypot(hx / 1.05, hy / 0.7, z / 0.72);
  if (rod(v, 3, back - 0.3, 0, 3.7, 1.1, 0) < 0.2) return bone(v);
  if (Math.hypot(hx - 0.3, hy - 0.15, az - 0.6) < 0.27) return KEEP;
  if (skull < 1 && hx > -0.75) return hx > 0.45 && hy < -0.15 && hy > -0.35 ? KEEP : skull > 0.68 || rep(z, 0.3) < 0.13 ? bone(v) : KEEP;
  if (rod(v, 3.9, 1.3, Math.sign(z) * 0.45, 3.4, 2.3, Math.sign(z) * 1.25) < 0.14) return bone(v);
  return KEEP;
}

// ─── Deserto ─────────────────────────────────────────────────────────────────

const obelisk = (v: Voxel, x: number, z: number, h: number): number => {
  const m = Math.max(Math.abs(v.x - x), Math.abs(v.z - z)), y = v.y;
  if (y < 0.4) return m < 0.75 && y > -0.6 ? sandstone(v, v.x + v.z) : KEEP;
  if (y > h) return m < (h + 0.65 - y) * 0.6 ? T.clothGold : KEEP;
  if (m > 0.5 - y * 0.025) return KEEP;
  return m > 0.24 && y < h - 0.6 && rep(y, 0.5) > 0.13 && hash3(v.wx, v.wy >> 1, v.wz, v.salt) < 0.22 ? T.rockRust : T.sandDeep;
};
const STEP = 0.75;
function pyramidAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az), u = ax > az ? z : x;
  for (const ox of [-3, 3]) { const id = obelisk(v, ox, 12.6, 4.4); if (id !== KEEP) return id; }
  const side = 11.6 - Math.floor(y / STEP) * STEP * 1.02;
  // Entrada saliente, corredor e a camara do tesouro.
  const hall = ax < 0.85 && z > 3 && y > 0 && y < 2.3;
  if (hall) return z < 11 && z > 3.7 && ax < 0.85 && rep(z, 3) < 0.2 && Math.abs(y - 1.75) < 0.12 && ax > 0.7 ? T.lamp : KEEP;
  if (y >= 0 && ax < 1.9 && z > 9 && z < 12.2 && y < 3.4) return y > 2.75 ? (y < 3.05 ? T.clothBlue : T.clothGold) : sandstone(v, ax > 1.6 ? z : x);
  if (y < 0) return ring < 11.6 && y > -0.8 ? (ring < 3.6 && y > -0.2 ? T.sandDeep : sandstone(v, u)) : ax < 1.4 && z > 0 && z < 13.4 && y > -0.2 ? T.rockTan : KEEP;
  if (ax < 3.6 && az < 3.6 && y < 4.2 - Math.max(0, ring - 2.6)) {
    if (Math.abs(ax - 2.4) < 0.33 && Math.abs(az - 2.4) < 0.33) return rep(y, 1) < 0.25 ? T.clothGold : rep(y, 1) < 0.5 ? T.clothBlue : T.sandDeep;
    if (ax < 0.65 && Math.abs(z + 0.6) < 1.15 && y < 1) return y > 0.75 ? (rep(z, 0.5) < 0.25 ? T.clothBlue : T.clothGold) : y < 0.2 || ax > 0.5 ? T.clothGold : T.rockRust;
    // Montes de ouro e joias nos cantos do fundo.
    const pile = 1.1 - Math.hypot(ax - 3.1, z + 3) * 0.8 + 0.15 * hash2(v.wx, v.wz, v.salt);
    if (y < pile) return speck(v) < 0.08 ? T.crystalGlow : speck(v) < 0.14 ? T.clothRed : T.clothGold;
    return Math.abs(ax - 2.4) < 0.17 && Math.abs(az - 1.9) < 0.17 && Math.abs(y - 2.2) < 0.17 ? T.lamp : KEEP;
  }
  if (ring > side || y > 11.4) return KEEP;
  return y > 9.7 ? (speck(v) < 0.2 ? T.thatchLight : T.clothGold) : sandstone(v, u);
}

function campAt(v: Voxel): number {
  const { x, y, z } = v;
  // Tenda grande de quatro aguas e duas de duas aguas, em volta do fogo.
  const bx = x + 0.4, bz = z + 2.6, ring = Math.max(Math.abs(bx), Math.abs(bz)), u = Math.abs(bx) > Math.abs(bz) ? bz : bx;
  if (ring < 2.5 && y < 4.4 && y > -0.3) {
    const roof = 1.9 + 1.9 * (1 - ring / 2.45) ** 1.5;
    if (y < 0) return y > -0.13 ? (rep(bx + bz, 1) < 0.2 ? T.clothGold : T.clothRed) : KEEP;
    if (y > roof) return y < roof + 0.24 ? cloth(v, u) : ring < 0.12 ? T.beamDark : KEEP;
    if (ring > 2.12 && ring < 2.35) return bz > 0 && Math.abs(bx) < 0.75 ? KEEP : y > 1.65 ? T.clothGold : cloth(v, u);
    if (ring < 0.12) return T.beamDark;
    if (Math.abs(bx) > 1.1 && bz < -0.9 && y < 0.3) return Math.abs(bx) > 1.6 ? T.clothBlue : T.clothGold;
    if (box(bx - 0.5, y - 0.2, bz + 1, 0.2)) return T.lamp;
  }
  for (const [i, cx, cz, a] of [[1, -3.6, 1.6, 1.2], [2, 3.4, 0.8, -1.1]]) {
    const q = turned(v, cx, cz, a), roof = 1.9 - Math.abs(q.x) * 1.35;
    if (Math.abs(q.z) < 1.25 && Math.abs(q.x) < 1.5 && y > -0.1 && y > roof && y < roof + 0.33) return cloth(v, q.z, i);
    if (Math.abs(q.z + 1.15) < 0.1 && y > 0 && y < roof) return cloth(v, 0, i);
    if (Math.abs(q.x) < 0.5 && Math.abs(q.z) < 0.95 && y > 0 && y < 0.15) return T.clothRed;
  }
  for (let i = 0; i < 3; i++) if (box(x - 3.4 - (i % 2) * 0.55, y - 0.25 - (i === 2 ? 0.5 : 0), z + 2.4 - (i % 2) * 0.3, 0.25)) return boards(v, y);
  return campfire(v, 0.2, 2.2);
}

function sunkenRuinsAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x);
  const top = obelisk(v, 0, -3, 5.6);
  if (top !== KEEP) return top;
  // Alameda de colunas quebradas, com uma caida.
  for (const cz of [-1.4, 1.2, 3.8]) for (const cx of [-2.6, 2.6]) {
    const d = Math.hypot(x - cx, z - cz), h = hash2(cx * 10, cz * 10, v.salt), high = h < 0.35 ? 0.9 + h * 2 : 3.6;
    if (d > 0.75 || y < -0.6) continue;
    if (y < 0.25) return d < 0.65 ? sandstone(v, x) : KEEP;
    if (y < high) return d < (rep(Math.atan2(z - cz, x - cx), Math.PI / 5) < 0.16 ? 0.36 : 0.45) ? T.sandDeep : KEEP;
    if (h >= 0.35 && y < high + 0.45) return Math.max(Math.abs(x - cx), Math.abs(z - cz)) < 0.45 + (y - high) * 0.6 ? (y > high + 0.25 ? T.clothBlue : T.rockTan) : KEEP;
  }
  if (rod(v, -1.6, 0.3, 3, 1.5, 0.25, 4.4) < 0.42) return rep(x, 1.1) < 0.13 ? T.rockRust : T.sandDeep;
  // Cabeca de estatua meio enterrada.
  const hx = x - 3.9, hz = z + 2.6, head = Math.hypot(hx / 0.95, (y - 0.5) / 1.3, hz / 0.95);
  if (head < 1.35 && hz < 0.3 && Math.abs(hx) < 1.25 && y < 1.7 && y > -0.4 && Math.abs(hx) > 0.6) return rep(y, 0.4) < 0.2 ? T.clothBlue : T.clothGold;
  if (head < 1) return hz > 0.55 && Math.abs(Math.abs(hx) - 0.35) < 0.14 && Math.abs(y - 0.85) < 0.1 ? T.beamDark : T.rockTan;
  return y < 0 && y > -0.13 && ax < 2 && z > -2.4 && z < 5 && hash2(v.wx >> 3, v.wz >> 3, v.salt) < 0.6 ? T.rockTan : KEEP;
}

function kasbahAt(v: Voxel): number {
  const { x, y, z } = v;
  // Uma casa baixa com terraco e uma torre de cupula; a escada de fora sobe ate o terraco.
  const lx = x - 0.9, lz = z, low = Math.max(Math.abs(lx) - 3.1, Math.abs(lz) - 2.5);
  const tx = x + 3, tz = z + 0.8, tower = Math.max(Math.abs(tx), Math.abs(tz));
  if (tower < 1.75 && y > -0.7) {
    if (y < 5.4) {
      if (y < 0) return adobe(v);
      if (tower > 1.45) {
        if (z > 0 && Math.abs(tx) < 0.5 && tz > 0 && y < 2) return KEEP;
        if (tx > 1.4 && Math.abs(tz - 0.4) < 0.5 && y > 3.2 && y < 5.2) return KEEP;
        return y > 3.4 && y < 4.5 && arch(tz > 1.4 || tz < -1.4 ? tx : tz, y - 3.4, 0.35, 0.6) ? KEEP : rep(y, 1.8) < 0.13 && y > 1 ? T.clothBlue : adobe(v);
      }
      return Math.abs(y - 3.1) < 0.12 ? boards(v, x) : hang(tx, y - 2.5, tz, 0.6);
    }
    const dome = Math.hypot(tx, (y - 5.4) * 0.85, tz);
    return y < 5.7 && tower > 1.4 ? T.adobeLight : dome < 1.5 ? (dome > 1.2 ? T.clothBlue : KEEP) : Math.hypot(tx, tz) < 0.1 && y < 7.9 ? T.clothGold : KEEP;
  }
  if (low < 0 && y > -0.7 && y < 3.9) {
    if (y < 0) return y > -0.2 ? T.tileMid : adobe(v);
    if (y > 3) return y < 3.25 ? adobe(v) : low > -0.3 && !(x > 3.3 && z < -1.5) && y < 3.65 + (rep(lx + lz, 1) < 0.5 ? 0.25 : 0) ? T.adobeLight : KEEP;
    if (low > -0.35) {
      if (z > 0 && arch(x - 1.6, y, 0.6, 1.5)) return KEEP;
      return y > 1.1 && y < 1.8 && Math.abs(rep(lz + lx, 2.2) - 1.1) < 0.25 ? (rep(y, 0.3) < 0.13 ? T.beamDark : KEEP) : adobe(v);
    }
    if (y < 0.1 && Math.abs(lx) < 1.6 && Math.abs(lz) < 1) return rep(lx, 0.6) < 0.2 ? T.clothGold : T.clothRed;
    if (z < -1.3 && y < 0.5) return y < 0.3 ? T.adobeDark : T.clothBlue;
    return hang(lx, y - 2.5, lz, 0.6);
  }
  // Pontas das vigas.
  if (low > 0 && low < 0.4 && Math.abs(y - 2.75) < 0.11 && rep(Math.abs(lz) > 2.5 ? lx : lz, 0.9) < 0.2) return beam(v);
  // A escada encosta na parede de leste.
  return x > 4 && x < 5 && z > -2.5 && z < 2.7 && y > -0.4 && y < Math.min(3.25, (2.7 - z) * 0.7) ? adobe(v) : KEEP;
}

// ─── Canion ──────────────────────────────────────────────────────────────────

const clay = (v: Voxel) => shade(v, T.clayBrown, T.clayRed, T.clayOrange);
/** Povoado de barro em degraus, com escadas de mao entre os terracos. */
const ROOMS = [[0, -2.5, 8.6, 4.6, 0, 3], [0.6, -3.6, 6.2, 3.4, 3, 2.8], [-1.6, -4.4, 3.4, 2.4, 5.8, 2.7], [-6.6, 3.6, 2.4, 2.1, 0, 2.9], [6.8, 3.8, 2.1, 2, 0, 2.9]];
function puebloAt(v: Voxel): number {
  const { x, y, z } = v;
  // Escadas de mao encostadas em cada degrau.
  for (const [lx, lz, base] of [[3.4, 2.7, 0], [-3.2, 0.4, 3], [0.4, -1.4, 5.8]]) {
    const h = y - base;
    if (base < 5 && h > -0.1 && h < 3.7 && Math.abs(z - lz + h * 0.14) < 0.09 && Math.abs(x - lx) < 0.45) return Math.abs(x - lx) > 0.3 || rep(h, 0.4) < 0.13 ? T.beamPale : KEEP;
  }
  for (const [i, [cx, cz, hx, hz, base, high]] of ROOMS.entries()) {
    const dx = x - cx, dz = z - cz, h = y - base, edge = Math.max(Math.abs(dx) - hx, Math.abs(dz) - hz), front = hz - Math.abs(dz) < 0.35, u = front ? dx : dz;
    if (h > high - 0.6 && h < high - 0.38 && edge > 0 && edge < 0.45 && rep(Math.abs(dz) > hz ? dx : dz, 1) < 0.2) return beam(v);
    if (edge > 0 || h < (base ? 0 : -0.8) || h > high + 0.4) continue;
    const plaster = i % 2 ? T.clayYellow : T.clayOrange;
    if (h > high) return edge > -0.3 ? (speck(v) < 0.3 ? T.clayYellow : T.clayCream) : KEEP;
    if (h > high - 0.25 || h < 0) return h < 0 ? clay(v) : plaster;
    if (edge > -0.35) {
      if (front && dz > 0 && Math.abs(rep(dx + 0.01, hx > 4 ? 4 : 9) - (hx > 4 ? 2 : 0)) < 0.5 && h < 2.05) return KEEP;
      if (front && dz > 0 && hx < 4 && Math.abs(dx) < 0.5 && h < 2.05) return KEEP;
      if (h > 1.2 && h < 1.75 && Math.abs(rep(u, 2) - 1) < 0.24 && !(front && dz > 0 && hx <= 4)) return KEEP;
      return h < 0.45 ? T.clayBrown : speck(v) < 0.2 ? T.clayRed : plaster;
    }
    // Paredes entre os quartos do terreo, e uma luz em cada um.
    if (hx > 8 && Math.abs(rep(dx, 4) - 0.01) < 0.2 && !(dz > 0.5 && dz < 1.7 && h < 2)) return plaster;
    const lamp = hang(rep(dx, 4) - (hx > 4 ? 2.4 : 0), h - 2.1, dz, 0.8);
    if (lamp !== KEEP) return lamp;
    if (h < 0.45 && dz < -hz + 1 && rep(dx, 2) < 1) return cloth(v, dx, i);
    if (edge < -0.35) return KEEP;
  }
  // Kiva redonda no patio, fornos e potes.
  const k = Math.hypot(x, z - 6.2);
  if (k < 2.3 && y > -0.8 && y < 0.7) return k > 1.95 ? clay(v) : y < -0.1 ? T.clayBrown : campfire(v, 0, 6.2);
  for (const ox of [-3, 3.2]) { const o = Math.hypot(x - ox, y, z - 5); if (o < 0.8 && y > -0.2) return o > 0.55 ? (z > 5.4 && Math.abs(x - ox) < 0.28 && y < 0.45 ? KEEP : clay(v)) : y < 0.15 ? T.ember : KEEP; }
  return KEEP;
}

/** Arco de pedra em camadas com um altar embaixo. */
function stoneArchAt(v: Voxel): number {
  const { x, y, z } = v, w = 1 + 0.35 * hash2(Math.floor(y / 0.5), 1, v.salt), out = Math.hypot(x / 4.6, y / 5.4), hole = Math.hypot((x - 0.4) / 2.7, y / 3.7);
  if (y > -0.8 && Math.abs(z) < w && out < 1 + 0.05 * hash3(v.wx >> 2, v.wy >> 2, v.wz >> 2, v.salt) && hole > 1) {
    const band = rep(y + 0.2 * hash2(v.wx >> 4, v.wz >> 4, v.salt), 1.8);
    return band < 0.3 ? T.clayCream : band < 0.7 ? T.clayYellow : band < 1.3 ? T.clayOrange : clay(v);
  }
  // Pinturas antigas e um cairn no meio da passagem.
  const c = Math.hypot(x - 0.3, z);
  return y > -0.2 && y < 1.5 && c < 0.55 - Math.floor(y / 0.35) * 0.1 ? rubble(v) : KEEP;
}

export const boma: StructureDef = { id: 'boma', name: 'Aldeia de palha', aliases: ['aldeia de palha', 'boma', 'cabanas'], r: 12, half: 11.8, low: -0.8, high: 5, at: bomaAt };
export const granary: StructureDef = { id: 'granary', name: 'Celeiros sobre estacas', aliases: ['celeiros', 'palafita seca'], r: 3.6, half: 3.2, low: -0.5, high: 6, at: granaryAt };
export const lookout: StructureDef = { id: 'lookout', name: 'Mirante de madeira', aliases: ['mirante'], r: 3.8, half: 3, low: -0.5, high: 10.2, at: lookoutAt };
export const totems: StructureDef = { id: 'totems', name: 'Totens', aliases: ['totens', 'totem'], r: 3.4, half: 3.3, low: -0.6, high: 5.3, at: totemsAt };
export const skeleton: StructureDef = { id: 'skeleton', name: 'Esqueleto gigante', aliases: ['esqueleto', 'ossos'], r: 5.5, half: 5.4, low: -0.5, high: 2.9, at: skeletonAt };
export const pyramid: StructureDef = { id: 'pyramid', name: 'Pirâmide', aliases: ['piramide'], r: 14, half: 13.5, low: -0.8, high: 11.6, at: pyramidAt };
export const camp: StructureDef = { id: 'camp', name: 'Acampamento de tendas', aliases: ['tendas', 'acampamento'], r: 5.6, half: 5.3, low: -0.3, high: 4.4, at: campAt };
export const sunkenRuins: StructureDef = { id: 'sunkenruins', name: 'Ruínas do deserto', aliases: ['colunas', 'obelisco'], r: 5.6, half: 5.3, low: -0.8, high: 6.3, at: sunkenRuinsAt };
export const kasbah: StructureDef = { id: 'kasbah', name: 'Casa de barro', aliases: ['casa de barro', 'kasbah'], r: 5.6, half: 5.2, low: -0.7, high: 8, at: kasbahAt };
export const pueblo: StructureDef = { id: 'pueblo', name: 'Povoado de barro', aliases: ['povoado', 'pueblo'], r: 10.5, half: 9.6, low: -0.8, high: 9, at: puebloAt };
export const stoneArch: StructureDef = { id: 'arch', name: 'Arco de terracota', aliases: ['arco'], r: 5.2, half: 5, low: -0.8, high: 5.8, at: stoneArchAt };
