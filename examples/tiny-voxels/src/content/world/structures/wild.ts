import { TONE as T } from '../palette';
import { hash2, hash3 } from '../noise';
import { KEEP, fire, arch, beam, boards, drift, hang, ice, logs, marble, mossy, rep, rod, rubble, slates, snow, speck, spiral, stone, thatch, tiles, trait, turned, type StructureDef, type Voxel } from './kit';
import { cabinAt, crooked } from './temperate';

// ─── Serra de pedra ──────────────────────────────────────────────────────────

/** Observatorio: tambor de pedra, cupula de cobre fendida e a luneta apontada para fora. */
function observatoryAt(v: Voxel): number {
  const { x, z } = v, y = v.y - 0.8, d = Math.hypot(x, z), a = Math.atan2(z, x);
  if (y < 0) return d < 6.8 - Math.max(0, Math.floor(v.y / 0.27)) * 0.35 && v.y > -0.9 ? (y > -0.15 && d < 4.8 ? (Math.abs(d - 3) < 0.13 || rep(a, Math.PI / 4) * d < 0.14 ? T.clothGold : T.slateDark) : stone(v, a * 5)) : KEEP;
  if (y > 5) {
    const h = y - 5, R = Math.hypot(d, h);
    const slit = z > -0.6 && Math.abs(x) < 0.85 && h > 0.5;
    if (rod(v, 0, 6.3, -0.4, 0, 10.6, 4.6) < (R > 5 ? 0.42 : 0.55)) return rep(R, 1.4) < 0.25 ? T.clothGold : T.slateMid;
    if (R < 5.05 && R > 4.7) return slit ? KEEP : h < 0.3 || rep(a, Math.PI / 6) * d < 0.16 ? T.clothGold : speck(v) < 0.3 ? T.copperMid : T.copperLight;
    return KEEP;
  }
  if (d > 5.35) return KEEP;
  if (d > 4.6) {
    const rib = Math.abs(rep(a, Math.PI / 5) - Math.PI / 10) * d < 0.35;
    if (z > 0 && arch(x, y, 0.85, 1.8)) return KEEP;
    if (y > 4.55) return marble(v);
    if (rib) return marble(v);
    if (d > 5) return KEEP;
    return y > 1.4 && y < 3.6 && rep(a, Math.PI / 5) * d < 0.4 ? KEEP : stone(v, a * 5);
  }
  // Pedestal da luneta, estantes e um globo.
  if (d < 1.1 - y * 0.12 && y < 5) return y < 0.3 || d < 0.5 ? marble(v) : KEEP;
  if (d > 4.1 && z < 0 && y < 2.4) return rep(y, 0.6) < 0.13 ? T.plankDark : [T.clothRed, T.clothBlue, T.clothGold, T.plank][Math.floor(hash3(Math.floor(a * 30), Math.floor(y / 0.6), 0, v.salt) * 4)];
  const globe = Math.hypot(x - 2.6, y - 1.1, z - 1);
  if (globe < 0.5) return hash3(v.wx >> 1, v.wy >> 1, v.wz >> 1, v.salt) < 0.4 ? T.leafGreen : T.crystalBlue;
  if (Math.hypot(x - 2.6, z - 1) < 0.12 && y < 0.7) return T.clothGold;
  return Math.abs(d - 4.45) < 0.2 && rep(a, Math.PI / 2) * d < 0.4 && Math.abs(y - 4.3) < 0.2 ? T.lamp : KEEP;
}

function mineAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x);
  const lump = 0.3 * hash3(v.wx >> 2, v.wy >> 2, v.wz >> 2, v.salt), mound = Math.hypot(x / 4.4, y / 3.9, (z + 2) / 3.2) + lump * 0.5;
  // Boca escorada em madeira, trilhos e um vagonete.
  if (ax < 1.25 && y > -0.2 && y < 2.6 && z > -4 && z < 1.6) {
    const frame = rep(z + 0.1, 1.4) < 0.26;
    if (frame && (ax > 0.98 || y > 2.3)) return beam(v);
    if (ax < 1 && y > 0 && y < 2.3) {
      if (z < -3.6) return hash3(v.wx >> 1, v.wy >> 1, v.wz >> 1, v.salt) < 0.3 ? T.crystalGlow : T.stoneDark;
      if (rep(z, 2.8) < 0.25 && y > 2.05 && ax < 0.13) return T.lamp;
      if (y > 0.13) return cart(v);
    }
  }
  if (y > -0.15 && y < 0.13 && z > -3.6 && z < 5.2 && ax < 0.75) return Math.abs(ax - 0.45) < 0.08 && y > 0 ? T.slateDark : y < 0 && rep(z, 0.6) < 0.25 ? T.beamDark : cart(v);
  const wagon = cart(v);
  if (wagon !== KEEP) return wagon;
  if (mound < 1 && y > -0.8) { const vein = hash3(v.wx >> 1, v.wy >> 1, v.wz >> 1, v.salt + 9); return vein < 0.04 ? T.crystalBlue : vein < 0.09 ? T.clothGold : rubble(v); }
  // Entulho e a torre do guincho.
  if (Math.hypot(x - 3.6, y * 1.3, z - 2.6) < 1.1 + lump * 2 && y > -0.2) return speck(v) < 0.08 ? T.clothGold : rubble(v);
  const gx = Math.abs(x + 3.4), gz = Math.abs(z - 2.6), leg = 1.1 - y * 0.17;
  if (y > -0.5 && y < 5 && Math.abs(gx - leg) < 0.13 && Math.abs(gz - leg) < 0.13) return beam(v);
  if (y > 0 && y < 5 && Math.abs(Math.max(gx, gz) - leg) < 0.1 && rep(y, 1.6) < 0.16) return beam(v);
  if (gx < 0.13 && Math.abs(Math.hypot(y - 5.1, gz) - 0.6) < 0.12) return T.slateMid;
  return gx < 0.07 && gz < 0.07 && y > 0 && y < 5 ? T.thatchDark : KEEP;
}
function cart(v: Voxel): number {
  const ax = Math.abs(v.x), z = Math.abs(v.z - 3), y = v.y;
  if (ax > 0.65 || z > 0.85 || y < 0.1 || y > 1.35) return KEEP;
  if (y < 0.4) return Math.abs(ax - 0.45) < 0.1 && Math.abs(z - 0.5) < 0.2 ? T.stoneDark : KEEP;
  if (y < 1) return ax > 0.5 || z > 0.7 || y < 0.55 ? T.slateMid : speck(v) < 0.4 ? T.crystalBlue : T.crystalGlow;
  return ax < 0.45 && z < 0.6 && y < 1.3 - ax * 0.4 - z * 0.3 ? (speck(v) < 0.5 ? T.crystalBlue : T.clothGold) : KEEP;
}

function watchtowerAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az), u = ax > az ? z : x;
  if (y < 0) return ring < 2.4 && y > -0.8 ? stone(v, u) : KEEP;
  if (y < 6.6) {
    const w = 2.2 - y * 0.05 + (y < 0.6 ? 0.2 : 0);
    if (ring < w && ring > 1.5) return z > 0 && arch(x, y, 0.55, 1.6) && ax < 0.55 ? KEEP : Math.abs(u) < 0.13 && rep(y, 2.6) > 1.6 && y > 2 ? KEEP : stone(v, u);
    if (ring <= 1.5) return Math.hypot(x, z) < 0.25 ? stone(v, y) : spiral(x, z, y, 2.6) < 0.2 ? stone(v, u) : KEEP;
    // Maos-francesas do andar de madeira.
    return y > 5.4 && ring < 1.9 + (y - 5.4) && Math.abs(rep(u, 1.3) - 0.65) < 0.12 ? beam(v) : KEEP;
  }
  const h = y - 6.6;
  if (h < 0.2) return ring < 2.95 && !(Math.hypot(x, z) < 1.5 && x < 0.3) ? boards(v, x) : KEEP;
  if (h < 3 && Math.abs(ax - 2.75) < 0.17 && Math.abs(az - 2.75) < 0.17) return beam(v);
  if (h < 1.15 && ring > 2.65 && ring < 2.95) return logs(v);
  const roof = 2.6 + (3.4 - ring) * 0.75;
  if (ring < 3.4 && h > roof && h < roof + 0.36) return tiles(v, u);
  // Braseiro de sinal no meio.
  const d = Math.hypot(x - 1.7, z - 1.7);
  if (d < 0.5 && h < 1.7) return h < 0.8 ? (h > 0.6 && d < 0.36 ? T.ember : T.slateDark) : fire(v, d, h - 0.8, 0.4, 0.85);
  return Math.hypot(x, z) < 0.1 && h > 4.6 && h < 6.4 ? T.beamDark : z > -0.1 && z < 0.1 && x > 0 && x < 1.3 && h > 5.6 && h < 6.3 ? [T.clothRed, T.clothBlue, T.clothGold][Math.floor(trait(v, 4) * 3)] : KEEP;
}

// ─── Pantano ─────────────────────────────────────────────────────────────────

/** Vila de palafitas: passarelas em cruz sobre a agua, com uma casa em cada ponta. */
const DECK = 1.5;
function stiltsAt(v: Voxel): number {
  const { x, z } = v, y = v.y - DECK, ax = Math.abs(x), az = Math.abs(z);
  const walk = (ax < 0.85 && z < 8.6 && z > -8) || (az < 0.85 && ax < 8), plaza = Math.hypot(x, z) < 3;
  for (const [i, hx, hz, a] of [[0, 0, -7.8, 0], [1, -7.8, 0, Math.PI / 2], [2, 7.8, 0, -Math.PI / 2]]) {
    const q = turned(v, hx, hz, a), m = Math.max(Math.abs(q.x), Math.abs(q.z));
    if (m > 3) continue;
    const u = Math.abs(q.x) > Math.abs(q.z) ? q.z : q.x, roof = 2 + (3 - m) * 0.95;
    if (y > roof && y < roof + 0.45) return hash3(v.wx >> 1, v.wy >> 1, v.wz >> 1, v.salt) < 0.22 ? T.leafVine : thatch(v);
    if (y > roof) return KEEP;
    if (m > 2.4) { if (y < 0 || m > 2.75) continue; return KEEP; }
    if (y < 0 && y > -0.2) return boards(v, q.x);
    if (y < 0) { if (Math.abs(Math.abs(q.x) - 2) < 0.17 && Math.abs(Math.abs(q.z) - 2) < 0.17) return drift(v); continue; }
    if (m > 2.13) {
      if (q.z > 0 && Math.abs(q.x) < 0.6 && y < 2.05) return KEEP;
      if (Math.abs(q.x) > 2 && Math.abs(q.z) > 2) return beam(v);
      if (Math.abs(Math.abs(u) - 1.3) < 0.32 && y > 0.9 && y < 1.6) return KEEP;
      return rep(u, 0.4) < 0.13 ? T.beamDark : drift(v);
    }
    const lamp = hang(q.x, y - 2.1, q.z, 2.9);
    if (lamp !== KEEP) return lamp;
    if (q.z < -1.1 && y < 0.45) return y > 0.3 ? [T.clothRed, T.clothBlue, T.clothGold][i] : T.beamDark;
    return KEEP;
  }
  // Rampa ate o chao, na frente.
  if (ax < 0.85 && z > 8.5 && z < 11 && v.y > -0.3 && Math.abs(v.y - (DECK - (z - 8.5) * 0.62) + 0.1) < 0.14) return boards(v, z);
  if (walk || plaza) {
    if (y > -0.2 && y < 0) return boards(v, ax > az ? x : z);
    // Lampioes nas beiras.
    if (y > 0 && y < 1.9 && Math.abs(ax - 2) < 0.1 && Math.abs(az - 2) < 0.1) return y > 1.6 ? T.lamp : T.beamDark;
  }
  if (Math.abs(ax - 2) < 0.18 && Math.abs(az - 2) < 0.18 && y > 1.6 && y < 1.95) return T.lamp;
  if (y < -0.2) {
    if ((Math.abs(Math.abs(ax) - 0.7) < 0.14 && z > -8 && z < 8.6 && rep(z + 0.15, 2.2) < 0.3) || (Math.abs(az - 0.7) < 0.14 && ax < 8 && rep(ax + 0.15, 2.2) < 0.3)) return drift(v);
  }
  // Canoa amarrada.
  const cx = x - 3.6, cz = z - 4.4, hull = Math.hypot(cx / 0.55, cz / 1.9);
  if (hull < 1 && v.y > 0 && v.y < 0.5) return hull > 0.72 || v.y < 0.14 ? drift(v) : KEEP;
  return KEEP;
}

function swampWitchAt(v: Voxel): number {
  const up = 1.9, id = crooked(v, up), { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z);
  if (id !== KEEP) return id;
  if (y < up - 0.25) {
    // Pes de galinha: quatro estacas tortas que abrem embaixo.
    const o = 1.2 + (up - y) * 0.22 * (1 + 0.5 * Math.sin(y * 2));
    if (Math.hypot(ax - o, az - o) < 0.2) return beam(v);
    if (y > 0 && ax < 0.5 && z > 1.8 && z < 4.3 && Math.abs(y - (up - 0.1 - (z - 1.8) * 0.76)) < 0.13) return boards(v, z);
  }
  // Cordas com garrafas brilhando penduradas do telhado.
  for (const [lx, lz] of [[-2.3, 1.7], [2.3, 1.3], [2.1, -1.9]]) if (Math.abs(x - lx) < 0.1 && Math.abs(z - lz) < 0.1 && y > up + 0.9 && y < up + 2.2) return y < up + 1.2 ? T.mossGlow : T.thatchDark;
  return KEEP;
}

function idolAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az);
  // Degraus tomados de musgo e uma cabeca enorme de olhos acesos.
  if (y < 1.35) { const w = 5 - Math.max(0, Math.floor(y / 0.45) + 1) * 0.75; if (ring < w && y > -1.8) return mossy(v, ax > az ? z : x); }
  const hx = ax / 1.6, hz = (z + 0.3) / 1.4, wide = 1 + (y < 2.6 ? 0.12 : 0);
  if (y > 1.3 && y < 5.4 && hx < wide && Math.abs(hz) < wide) {
    if (hz > 0.7) {
      if (Math.abs(ax - 0.75) < 0.36 && Math.abs(y - 3.8) < 0.25) return hz > 0.9 ? KEEP : T.mossGlow;
      if (ax < 1 && Math.abs(y - 2.15) < 0.2) return hz > 0.85 ? (rep(x, 0.4) < 0.2 ? T.stonePale : KEEP) : T.stoneDark;
    }
    return mossy(v, ax > az ? z : x);
  }
  if (ax < 0.3 && z > 0.9 && z < 1.55 && y > 2.6 && y < 3.7) return T.stoneMid;
  if (y >= 5.4 && y < 6.2 && ax < 1.9 && Math.abs(z + 0.3) < 1.6 && (y < 5.8 || rep(x, 0.9) < 0.5)) return mossy(v, x);
  // Colunas quebradas nos cantos, com cipo.
  for (const cx of [-3.4, 3.4]) for (const cz of [-3.2, 3.2]) {
    const d = Math.hypot(x - cx, z - cz), high = 1.4 + 2.4 * hash2(cx * 5, cz * 5, v.salt);
    if (d < 0.42 && y > -1.8 && y < high) return mossy(v, x);
    if (d < 0.6 && y > 0 && y < high + 0.1 && hash2(v.wx, v.wz, v.salt) < 0.3 && y > high - 1.4) return T.leafVine;
  }
  return KEEP;
}

/** Barco adernado: `cold` o prende num bloco de gelo. */
function wreck(v: Voxel, cold: boolean): number {
  const roll = 0.24, cy = Math.cos(roll), sy = Math.sin(roll), x = v.x, y = (v.y + 0.15 - x * 0.07) * cy - v.z * sy, z = (v.y + 0.15) * sy + v.z * cy, az = Math.abs(z);
  const t = x / 4.6, beamAt = 1.55 * Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 2.6)), rail = 1.7 + 0.9 * t * t, keel = -0.5 + 0.9 * Math.abs(t) ** 3;
  const wide = beamAt * Math.sqrt(Math.max(0, Math.min(1, (y - keel) / 1.3)));
  const plank = () => (rep(y, 0.4) < 0.13 ? T.beamDark : cold && speck(v) < 0.18 ? T.snowMid : drift(v));
  if (Math.abs(t) < 1 && y > keel && y < rail) {
    // Rombo no casco, do lado que ficou para cima.
    const hole = z > 0 && Math.hypot(x - 1.4, (y - 0.7) * 1.3) < 0.85 && !cold;
    if (az < wide && az > wide - 0.24) return hole ? (rep(x, 0.7) < 0.2 ? T.beamDark : KEEP) : y > rail - 0.2 ? T.beamDark : plank();
    if (az < wide && y < keel + 0.25) return plank();
    if (az < wide && Math.abs(y - 1.05) < 0.1 && (x < -0.3 || x > 2.4)) return boards(v, z);
    if (az < wide && y < 0.6 && Math.hypot(x + 1.8, z) < 0.45) return speck(v) < 0.5 ? T.clothGold : T.plank;
  }
  if (rod({ ...v, x, y, z }, 0.3, 0, 0, 0.3, cold ? 5.6 : 3.8, 0) < 0.17) return beam(v);
  if (Math.abs(y - 3.4) < 0.11 && Math.abs(x - 0.3) < 0.11 && az < 1.7) return beam(v);
  // Trapos da vela.
  if (Math.abs(x - 0.42) < 0.09 && az < 1.5 && y < 3.4 && y > 1.9 + 1.1 * hash2(Math.floor(z / 0.3), 3, v.salt)) return cold ? (rep(z, 0.8) < 0.4 ? T.clothRed : T.clothWhite) : T.clothWhite;
  if (cold) {
    // Carranca de dragao e escudos na borda.
    if (rod({ ...v, x, y, z }, 4.2, 2, 0, 5, 3.6, 0) < 0.2 || rod({ ...v, x, y, z }, 5, 3.5, 0, 5.5, 3.3, 0) < 0.2) return T.beamMid;
    if (Math.abs(t) < 0.75 && Math.abs(az - beamAt - 0.05) < 0.12 && Math.hypot(rep(x, 0.9) - 0.45, y - rail + 0.25) < 0.35) return Math.floor(x / 0.9) % 2 ? T.clothRed : T.clothGold;
    if (v.y > -0.6 && v.y < 0.35 + 0.35 * hash3(v.wx >> 2, 0, v.wz >> 2, v.salt) && Math.hypot(v.x / 5.2, v.z / 3) < 1) return ice(v);
  } else if (Math.abs(t) < 0.8 && az > wide - 0.3 && az < wide + 0.12 && y > 0 && y < rail && hash3(v.wx >> 1, v.wy >> 2, v.wz >> 1, v.salt) < 0.1) return T.leafVine;
  return KEEP;
}

// ─── Neve ────────────────────────────────────────────────────────────────────

const iceBlocks = (v: Voxel, u: number) => (rep(v.y + 8, 0.7) < 0.12 || rep(u + (Math.floor((v.y + 8) / 0.7) & 1) * 0.6, 1.2) < 0.12 ? T.iceDeep : ice(v));
function spire(v: Voxel, d: number, r: number, wall: number, tip: number): boolean {
  return v.y < wall ? d < r : v.y < wall + 0.5 ? d < r + 0.35 : d < (r + 0.15) * (1 - (v.y - wall - 0.5) / tip) ** 1.25;
}
function icePalaceAt(v: Voxel): number {
  const { x, y, z } = v, d = Math.hypot(x, z), a = Math.atan2(z, x);
  if (d > 9.8 || y < -0.8) return KEEP;
  if (y < 0) return d < 9.2 ? (y > -0.2 ? (hash2(v.wx >> 3, v.wz >> 3, v.salt) < 0.5 ? T.iceLight : T.iceMid) : snow(v)) : KEEP;
  // Salao central com a agulha.
  if (d < 4.6 && y < 17) {
    if (y > 6) {
      if (!spire(v, d, 4.1, 6, 10)) return KEEP;
      const inner = 3.6 * (1 - (y - 6) / 4.4);
      return d < inner ? (d < 0.09 ? T.iceDeep : KEEP) : y > 14 ? T.crystalPale : rep(a + y * 0.18, Math.PI / 3) * d < 0.35 ? T.crystalBlue : ice(v);
    }
    if (d > 3.65 && d < 4.1) {
      if (z > 0 && arch(x, y, 0.95, 2)) return KEEP;
      if (y > 1.6 && arch((rep(a, Math.PI / 4) - Math.PI / 8) * d, y - 1.6, 0.4, 2)) return speck(v) < 0.5 ? T.crystalPale : T.crystalBlue;
      return iceBlocks(v, a * 4);
    }
    if (d < 3.65) {
      // Trono, tapete e lustre de cristal.
      if (z < -1.8 && Math.abs(x) < 1.6 && y < 0.35) return T.iceDeep;
      if (z < -2 && z > -2.9 && Math.abs(x) < 0.65) { if (y < 0.85 || (z < -2.6 && y < 2.6 - Math.abs(x))) return y > 0.75 && y < 0.85 ? T.clothBlue : ice(v); }
      if (Math.abs(x) < 0.55 && z > -1.8 && y < 0.07) return T.clothBlue;
      if (y > 4.2 && y < 6 && d < 0.75 - Math.abs(y - 4.8) * 0.9) return T.crystalGlow;
      return d < 0.09 && y > 5 ? T.iceDeep : KEEP;
    }
    return KEEP;
  }
  // Seis torres e a muralha entre elas, com o portao na frente.
  const k = Math.round((a - Math.PI / 6 - Math.PI / 2) / (Math.PI / 3)), mid = Math.PI / 2 + Math.PI / 6 + k * (Math.PI / 3), i = rep(k, 6);
  const td = Math.hypot(x - Math.cos(mid) * 8, z - Math.sin(mid) * 8), high = 4.6 + 2.6 * hash2(i, 8, v.salt);
  if (y < 14 && td < 1.7 && spire(v, td, 1.15, high, 4.5)) return td < 0.7 && y < high - 0.4 && y > 1 ? T.crystalGlow : y > high + 3 ? T.crystalPale : iceBlocks(v, a * 8);
  const off = Math.cos(a - mid - (a > mid ? 1 : -1) * Math.PI / 6) * d;
  if (Math.abs(off - 6.95) < 0.3 && y < 3 + (rep(a * 8, 0.8) < 0.4 ? 0.6 * hash2(Math.floor((a * 8) / 0.8), 9, v.salt) + 0.2 : 0)) return z > 0 && arch(x, y, 1.1, 1.6) ? KEEP : iceBlocks(v, a * 7);
  return KEEP;
}

function iglooAt(v: Voxel): number {
  const { x, y, z } = v, d = Math.hypot(x, z), R = Math.hypot(d, y), ax = Math.abs(x);
  if (y < 0) return d < 2.5 && y > -0.3 ? (d < 1.9 && y > -0.13 ? (speck(v) < 0.5 ? T.adobeDark : T.barkPale) : snow(v)) : KEEP;
  const wallTone = (u: number) => (rep(y, 0.5) < 0.1 || rep(u + (Math.floor(y / 0.5) & 1) * 0.4, 0.8) < 0.11 ? T.snowShade : speck(v) < 0.3 ? T.snowMid : T.snowLight);
  const tunnel = Math.hypot(x, Math.max(0, y - 1.2));
  if (z > 1.7 && z < 3.7 && tunnel < 1.02 && R > 2.1) return tunnel < 0.66 ? KEEP : wallTone(z);
  if (R > 2.55) {
    // Peixes secando num varal.
    if (Math.abs(x + 2.9) < 0.09 && Math.abs(Math.abs(z - 1.6) - 0.9) < 0.1 && y < 1.6) return beam(v);
    if (Math.abs(x + 2.9) < 0.09 && Math.abs(z - 1.6) < 1 && y > 1 && y < 1.6) return y > 1.47 ? T.beamDark : rep(z, 0.45) < 0.2 ? T.slateMid : KEEP;
    return KEEP;
  }
  if (R > 2.2) return z > 0 && ax < 0.62 && y < 1.85 ? KEEP : wallTone(Math.atan2(z, x) * 2.3);
  if (z < -0.7 && y < 0.35 && ax < 1.5) return y > 0.22 ? T.clothWhite : T.beamMid;
  const f = Math.hypot(x - 1, z - 0.4);
  return f < 0.35 && y < 0.17 ? (f < 0.22 ? T.ember : T.stoneDark) : fire(v, f, y - 0.17, 0.22, 0.45);
}

/** Salao comprido com o telhado ate quase o chao, coberto de neve. */
function longhouseAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z), roof = 4.8 * (1 - (ax / 3.7) ** 1.35);
  if (az < 6.6 && ax < 3.7 && y > roof && y < roof + 0.75 && y > 0.1) return y > roof + 0.4 ? (hash3(v.wx >> 2, v.wy >> 2, v.wz >> 2, v.salt) < 0.12 ? KEEP : snow(v)) : boards(v, z);
  // Oitoes cruzados com cabecas de dragao.
  if (az > 6.2 && az < 6.6 && y > roof && y < 6.4 && Math.abs(ax - (y - 4.6) * 0.75) < 0.17 && y > 4.4) return beam(v);
  if (az > 6.2 && az < 6.95 && Math.abs(ax - 1.35) < 0.2 && Math.abs(y - 6.35) < 0.2) return T.clothGold;
  if (az > 6.3 || ax > 3.6 || y > roof) return KEEP;
  if (y < 0) return y > -0.2 ? (ax < 0.8 && az < 3 ? rubble(v) : boards(v, x)) : y > -0.8 ? rubble(v) : KEEP;
  if (az > 6) {
    if (z > 0 && ax < 0.65 && y < 2.15) return KEEP;
    if (z > 0 && Math.abs(y - 2.9) < 0.45 && Math.hypot(ax - 0.9, y - 2.9) < 0.42) return Math.hypot(ax - 0.9, y - 2.9) < 0.15 ? T.clothGold : x > 0 ? T.clothRed : T.clothBlue;
    return logs(v);
  }
  if (Math.abs(ax - 1.75) < 0.15 && rep(z + 0.15, 2.4) < 0.3) return beam(v);
  // Fogo comprido no meio, bancos com peles dos lados.
  if (ax < 0.45 && az < 2.4 && y < 0.3) return ax > 0.3 || az > 2.25 ? rubble(v) : speck(v) < 0.6 ? T.ember : T.beamDark;
  if (ax < 0.45 && az < 2.4) { const id = fire(v, Math.hypot(ax, Math.max(0, az - 1.8)), y - 0.3, 0.34, 0.5 + 0.35 * hash2(Math.floor(z / 0.4), 9, v.salt)); if (id !== KEEP) return id; }
  if (ax > 2 && ax < 2.9 && az < 5.4 && y < 0.5) return y > 0.36 ? (rep(z, 1.8) < 0.9 ? T.barkPale : T.adobeDark) : T.plankDark;
  return hang(x, y - 3.2, rep(z, 4) - 2, 1.7);
}

export const observatory: StructureDef = { id: 'observatory', name: 'Observatório', aliases: ['observatorio'], r: 8.5, half: 7, low: -0.9, high: 12, foot: [[0, 0, 6.8]], door: [0, 6.8], base: (v) => stone(v, v.x + v.z), at: observatoryAt };
export const mine: StructureDef = { id: 'mine', name: 'Mina', aliases: ['mina'], r: 5.6, half: 5.3, low: -0.8, high: 5.9, sit: 0.12, foot: [[0, 0.7, 1.3, 4.7]], base: rubble, at: mineAt };
export const watchtower: StructureDef = { id: 'watchtower', name: 'Torre de vigia', aliases: ['vigia', 'torre de vigia'], r: 4.2, half: 3.5, low: -0.8, high: 13.1, foot: [[0, 0, 2.4, 2.4]], door: [0, 2.35], base: (v) => stone(v, v.x + v.z), at: watchtowerAt };
export const stilts: StructureDef = { id: 'stilts', name: 'Vila de palafitas', aliases: ['palafitas', 'palafita'], r: 11.5, half: 11, low: -2.6, high: 6.7, sit: 0.3, wades: true, at: stiltsAt };
export const swampWitch: StructureDef = { id: 'swampwitch', name: 'Casa da bruxa do pântano', aliases: ['bruxa do pantano'], r: 4.6, half: 4.4, low: -2.2, high: 9, wades: true, at: swampWitchAt };
export const idol: StructureDef = { id: 'idol', name: 'Ídolo de pedra', aliases: ['idolo', 'cabeca'], r: 5.2, half: 5.1, low: -1.8, high: 6.3, sit: 0.2, base: (v) => mossy(v, v.x + v.z), wades: true, at: idolAt };
export const shipwreck: StructureDef = { id: 'shipwreck', name: 'Barco naufragado', aliases: ['barco', 'naufragio'], r: 5, half: 5.4, low: -0.8, high: 4.3, sit: 0.2, wades: true, at: (v) => wreck(v, false) };
export const icePalace: StructureDef = { id: 'icepalace', name: 'Palácio de gelo', aliases: ['palacio', 'palacio de gelo'], r: 10.5, half: 9.9, low: -0.8, high: 16.8, foot: [[0, 0, 9.3]], door: [0, 9.2], base: ice, at: icePalaceAt };
export const igloo: StructureDef = { id: 'igloo', name: 'Iglu', aliases: ['iglu'], r: 4, half: 3.8, low: -0.3, high: 2.7, foot: [[0, 0, 2.5], [0, 2.9, 0.8, 0.9]], door: [0, 3.7], base: snow, at: iglooAt };
export const longhouse: StructureDef = { id: 'longhouse', name: 'Salão viking', aliases: ['viking', 'salao'], r: 7.4, half: 7, low: -0.8, high: 6.7, foot: [[0, 0, 3.6, 6.4]], door: [0, 6.3], base: rubble, at: longhouseAt };
export const longship: StructureDef = { id: 'longship', name: 'Navio preso no gelo', aliases: ['navio', 'drakkar'], r: 6, half: 5.7, low: -0.8, high: 6, sit: 0.3, at: (v) => wreck(v, true) };
export const snowCabin: StructureDef = { id: 'snowcabin', name: 'Cabana nevada', aliases: ['cabana nevada'], r: 5.2, half: 4.6, low: -0.8, high: 5.1, foot: [[0, 0, 3.4, 2.8]], door: [0, 2.75], base: rubble, at: (v) => cabinAt(v, snow) };
