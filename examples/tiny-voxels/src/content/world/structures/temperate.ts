import { TinyBlockType } from '../../blocks';
import { TONE as T } from '../palette';
import { hash2, hash3 } from '../noise';
import { AIR, KEEP, arch, bark, beam, boards, box, campfire, hang, house, lantern, leafy, logs, marble, moved, paving, rep, rod, rubble, slates, speck, spiral, stone, thatch, tiles, trait, turned, type StructureDef, type Voxel } from './kit';

// ─── Jardim outonal ──────────────────────────────────────────────────────────

const lacquer = (v: Voxel) => (speck(v) < 0.25 ? T.tileDark : T.clothRed);
/** Telhado de quatro aguas com as pontas viradas para cima; `t` vai de 0 no centro a 1 na beirada. */
const curl = (ax: number, az: number, R: number, rise: number) => {
  const ring = Math.max(ax, az), t = ring / R;
  return rise * (1 - t) ** 1.5 + 0.55 * (Math.min(ax, az) / (ring + 0.01)) ** 4 * t ** 4;
};

const TIER = 3.4;
function pagodaAt(v: Voxel): number {
  const { x, z } = v, ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az), y = v.y - 0.75;
  if (v.y < 0) return ring < 6.7 && v.y > -0.8 ? stone(v, ax > az ? z : x) : z > 6.7 && z < 9 && ax < 1.1 && v.y > -0.2 ? paving(v) : KEEP;
  for (const lx of [-2.4, 2.4]) { const id = lantern(v, lx, 8.4); if (id !== KEEP) return id; }
  if (y < 0) return ring < 6.6 ? (y > -0.15 ? paving(v) : stone(v, ax > az ? z : x)) : z > 0 && ax < 1.5 && v.y < 0.75 * (1 - (z - 6.6) / 1.4) ? T.stoneGrey : KEEP;
  if (ring > 6.3 && ring < 6.55 && y < 0.95 && !(z > 0 && ax < 1.5)) return y > 0.75 || rep(ax > az ? z : x, 1.3) < 0.2 ? lacquer(v) : KEEP;
  for (let i = 0; i < 3; i++) {
    const w = 4.4 - i * 1.05, h = y - i * TIER, R = w + 1.6, next = i < 2 ? w - 1.05 : 0;
    const roof = 2.55 + curl(ax, az, R, i < 2 ? 1.5 : 2.2);
    if (ring < R && ring > next - 0.2 && h > roof && h < roof + 0.32) return ring > R - 0.22 ? T.clothGold : tiles(v, ax > az ? z : x);
    if (h < 0 || h > TIER || h > roof || ring > w) continue;
    const u = ax > az ? z : x;
    if (w - ring < 0.27) {
      if (rep(u + w, (w * 2 - 0.27) / 4) < 0.28 || h > 2.3) return lacquer(v);
      if (!i && z > 0 && ax < 0.85 && h < 2.2) return KEEP;
      if (h > 0.8 && h < 1.9) return rep(u, 0.5) < 0.13 || rep(h, 0.5) < 0.13 ? T.beamDark : T.clothWhite;
      return T.clothWhite;
    }
    // A rampa sobe encostada no fundo do andar de cima, um andar para cada lado.
    const inner = w - 1.35, back = z < -inner + 1.1 && z > -inner - 0.05, run = i % 2 ? inner - x : x + inner, up = (run * (TIER + 0.1)) / (inner * 2 - 0.5);
    if (i < 2 && back && ax < inner && h < up && h > up - 0.4) return boards(v, x);
    if (h > TIER - 0.17) return i < 2 && back && run > 0.8 ? KEEP : boards(v, x);
    if (!i && h < 0.15) return boards(v, x);
    const lamp = hang(x, h - 2.3, z, 2.6);
    if (lamp !== KEEP) return lamp;
    if (!i && ax < 0.7 && Math.abs(z + 0.6) < 0.35 && h < 0.75) return T.beamDark;
    if (!i && Math.hypot(x, z + 0.6) < 0.25 && h < 1.3) return T.clothGold;
    return KEEP;
  }
  const spire = y - TIER * 2 - 4.6;
  return ring < (rep(spire, 0.5) < 0.2 ? 0.3 : 0.13) && spire > 0 && spire < 2.2 ? T.clothGold : KEEP;
}

function toriiAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z);
  if (y < 0) return ax < 0.9 && az < 3.6 && y > -0.2 ? paving(v) : Math.hypot(ax - 1.9, z) < 0.5 && y > -0.8 ? T.stoneDark : KEEP;
  for (const lx of [-1.9, 1.9]) for (const lz of [-2.6, 2.6]) { const id = lantern(v, lx, lz); if (id !== KEEP) return id; }
  const lean = Math.hypot(ax - 1.95 + y * 0.05, z);
  if (y < 0.4 && lean < 0.38) return T.stoneDark;
  if (y < 4 && lean < 0.23) return lacquer(v);
  if (ax < 2.4 && az < 0.15 && y > 3 && y < 3.35) return lacquer(v);
  if (ax < 0.2 && az < 0.15 && y > 3.3 && y < 4) return T.clothGold;
  const top = 4 + 0.05 * ax * ax;
  if (ax < 3.1 && az < 0.3 && y > top && y < top + 0.55) return y > top + 0.3 ? T.slateDark : lacquer(v);
  // Corda grossa com pontas de papel.
  if (ax < 1.8 && az < 0.13) { const sag = 2.75 - 0.35 * (1 - (ax / 1.8) ** 2); if (Math.abs(y - sag) < 0.13) return T.thatchLight; if (y < sag && y > sag - 0.45 && rep(x + 0.1, 0.8) < 0.2) return T.clothWhite; }
  return KEEP;
}

function teaHouseAt(v: Voxel): number {
  const { x, z } = v, ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az), y = v.y - 0.5;
  if (y < 0) {
    if (ring < 3.4) return y > -0.2 ? boards(v, x) : v.y > -0.5 && rep(ax + 0.15, 1.55) < 0.3 && rep(az + 0.15, 1.55) < 0.3 ? T.stoneMid : KEEP;
    return v.y > -0.3 && z > 0 && ax < 0.8 && v.y < 0.5 - (z - 3.4) * 0.5 ? T.stoneGrey : KEEP;
  }
  const roof = 2.4 + curl(ax, az, 4.3, 1.9);
  if (ring < 4.3 && y > roof && y < roof + 0.35) return ring > 4.1 ? T.beamDark : slates(v, ax > az ? z : x);
  if (y > roof || ring > 3.2) return ring < 0.16 && y > roof && y < 5.1 ? T.clothGold : KEEP;
  if (Math.min(Math.abs(ax - 3), ax) < 0.15 && Math.abs(az - 3) < 0.15 || (Math.abs(ax - 3) < 0.15 && az < 0.15)) return beam(v);
  if (ring > 2.9 && !(z > 0 && ax < 1.4)) {
    if (y < 0.75) return y > 0.55 || rep(ax > az ? z : x, 0.5) < 0.13 ? beam(v) : KEEP;
    if (y > 2.1) return beam(v);
    // Biombo de papel no fundo.
    if (z < -2.9) return rep(x, 0.6) < 0.13 || rep(y, 0.7) < 0.13 ? T.beamDark : T.clothWhite;
  }
  if (ax < 0.85 && az < 0.55 && y < 0.45) return y > 0.3 ? T.beamDark : ax > 0.6 && az > 0.35 ? T.beamDark : KEEP;
  if (box(ax - 0.3, y - 0.5, z, 0.09)) return T.marbleLight;
  if (Math.abs(ax - 1.4) < 0.35 && az < 0.35 && y < 0.14) return T.clothRed;
  return hang(ax - 2.2, y - 1.95, az - 2.2, 1.2);
}

const ROOFS = [thatch, tiles, slates];
const cottage = (v: Voxel) => house(v, {
  hx: 3.4, hz: 2.6, wall: 2.5, rise: 2.4, chimney: true, roof: ROOFS[Math.floor(trait(v, 1) * 3)],
  // Enxaimel: madeira escura cruzando a parede clara.
  walls: (q, u) => (q.y < 0.45 ? rubble(q) : q.y > 2.3 || Math.abs(q.y - 0.9 - rep(u, 1.7)) < 0.1 || rep(u, 1.7) < 0.15 ? beam(q) : T.clothWhite)
});
function cottageAt(v: Voxel): number {
  const id = cottage(v), { x, y, z } = v, ax = Math.abs(x);
  if (id !== KEEP) return id;
  if (z > 2.6 && z < 5.2 && ax < 0.6 && y < 0 && y > -0.15) return paving(v);
  // Canteiros dos dois lados da porta.
  if (z > 2.6 && z < 3.3 && ax > 1 && ax < 3.2 && y > -0.2 && y < 0.6) return y < 0.2 ? (z > 3.15 || y > 0.1 ? T.plankDark : T.soilDark) : y < 0.3 + 0.2 * hash2(v.wx, v.wz, v.salt) ? T.leafGreen : speck(v) < 0.3 && y < 0.55 ? T.leafAmber : KEEP;
  return KEEP;
}

function wellAt(v: Voxel): number {
  const { x, y, z } = v, d = Math.hypot(x, z), ax = Math.abs(x);
  if (y < 0.8 && d < 1.15) return d > 0.8 || y < -1.4 ? (y > -1.8 ? rubble(v) : KEEP) : y < -0.3 ? TinyBlockType.ClearWater : AIR;
  if (y < 0) return d < 2.2 && y > -0.15 ? paving(v) : KEEP;
  if (Math.abs(ax - 1) < 0.13 && Math.abs(z) < 0.13 && y < 3) return beam(v);
  if (Math.abs(y - 1.9) < 0.12 && Math.abs(z) < 0.12 && ax < 1.4) return T.beamPale;
  if (Math.abs(x) < 0.07 && Math.abs(z) < 0.07 && y < 1.9 && y > 1.2) return T.thatchLight;
  if (d < 0.22 && y > 0.9 && y < 1.25) return T.plankDark;
  const roof = 3 - Math.abs(z) * 0.75;
  return ax < 1.4 && Math.abs(z) < 1.15 && y > roof && y < roof + 0.26 ? tiles(v, x) : KEEP;
}

// ─── Bosque ──────────────────────────────────────────────────────────────────

const LEAVES = [T.leafDark, T.leafGreen, T.leafGreen, T.leafLight, T.leafLime];
const CROWN = [[0, 16, 0, 5.4, 3], [4.6, 14.2, 2.2, 3.4, 2], [-4.4, 14.4, 2.8, 3.6, 2], [-2, 14, -4.8, 3.6, 2.1], [3.4, 14.6, -4, 3.4, 2]];
function treeHouseAt(v: Voxel): number {
  const { x, y, z } = v, d = Math.hypot(x, z), a = Math.atan2(z, x);
  const root = 1 + 0.35 * Math.cos(a * 5 + trait(v, 2) * 6), trunk = 1.5 - y * 0.03 + 1.7 * root * Math.exp(-(y + 0.8) / 1.1);
  if (d < trunk && y < 16) return bark(v);
  if (y < 0) return KEEP;
  if (y > 11.5) {
    let best: number = KEEP;
    for (const [cx, cy, cz, r, h] of CROWN) {
      const up = (y - cy) / h, id = leafy(v, Math.hypot((x - cx) / r, up, (z - cz) / r), up, LEAVES);
      if (id !== KEEP) best = id;
      if (rod(v, 0, 11, 0, cx, cy, cz) < 0.4) return bark(v);
    }
    return best;
  }
  // Escada em volta do tronco, e a casa redonda em cima do tablado.
  if (d < 3.1 && y < 8 && spiral(x, z, y, 4) < 0.22) return boards(v, a * 3);
  if (d > 2.85 && d < 3.1 && y < 8.9 && y > 0.2) { const up = spiral(x, z, y, 4); if (up < 1.1 && (up > 0.95 || rep(a, Math.PI / 8) < 0.06)) return beam(v); }
  if (y < 7.8) {
    const reach = 1.4 + (y - 5) * 1.25;
    return y > 5 && Math.abs(d - reach) < 0.25 && Math.abs(rep(a, Math.PI / 4) - Math.PI / 8) * d < 0.17 ? beam(v) : KEEP;
  }
  const well = d < 3.15 && (x > 0 ? z < 0.4 && z > -3 : false);
  if (y < 8) return d < 5.6 && !well ? boards(v, x) : KEEP;
  const h = y - 8;
  if (d > 5.35 && d < 5.6 && h < 1) return h > 0.8 || rep(a, Math.PI / 12) < 0.05 ? beam(v) : KEEP;
  const roof = 2.2 + (5.2 - d) * 0.42;
  if (d < 5.2 && h > roof && h < roof + 0.3) return thatch(v);
  if (h > roof) return KEEP;
  if (d > 4.1 && d < 4.4) {
    if (z > 0 && Math.abs(x) < 0.6 && h < 2.05) return KEEP;
    if (h > 0.9 && h < 1.7 && rep(a, Math.PI / 4) < 0.24) return KEEP;
    return logs(v);
  }
  return hang(Math.abs(x) - 2.6, h - 2, Math.abs(z) - 2.6, 1);
}

/** Casa torta de bruxa: `up` e a altura do piso, para ela tambem servir em cima de estacas. */
export function crooked(v: Voxel, up: number): number {
  const y = v.y - up, sway = 0.09 * Math.max(0, y) * (trait(v, 3) < 0.5 ? -1 : 1), x = v.x - sway * Math.max(0, y - 1.5) * 0.7, z = v.z;
  const ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az), corner = Math.max(ring, (ax + az) * 0.75);
  if (y > 2) {
    const h = y - 2, R = 2.9 * Math.max(0, 1 - h / 4.8) ** 1.35 + 0.1;
    if (h < 4.9 && corner < R && corner > R - 0.55 - h * 0.05) return h < 0.3 ? T.slateDark : slates(v, ax > az ? z : x);
  }
  if (corner > 2.1 || y > 3.2) return KEEP;
  if (y < 0) return y > -0.3 ? boards(v, x) : KEEP;
  if (corner > 1.84) {
    if (z > 0 && ax < 0.55 && y < 2) return KEEP;
    if (Math.hypot(ax > az ? z : x, y - 1.35) < 0.45) return rep(y, 0.5) < 0.13 ? T.beamDark : T.lamp;
    return rep((ax > az ? z : x) + y * 0.2, 0.45) < 0.13 ? T.beamDark : beam(v);
  }
  if (y > 2) return KEEP;
  // Caldeirao borbulhando e prateleira de pocoes.
  const c = Math.hypot(x + 0.7, z + 0.6);
  if (y < 0.8 && c < 0.5) return y < 0.15 ? T.ember : c > 0.36 || y < 0.3 ? T.stoneDark : y < 0.65 ? T.mossGlow : KEEP;
  if (x > 1.5 && Math.abs(y - 1) < 0.1) return T.plank;
  return x > 1.55 && y > 1 && y < 1.3 && rep(z, 0.5) < 0.2 ? [T.crystalGlow, T.mossGlow, T.clothRed][Math.floor(rep(z, 1.5) * 2)] : KEEP;
}
function witchAt(v: Voxel): number {
  const id = crooked(v, 0.3);
  if (id !== KEEP) return id;
  const { x, y, z } = v;
  if (y < 0.3 && y > -0.4 && Math.max(Math.abs(x), Math.abs(z)) < 1.9) return rubble(v);
  if (Math.abs(x) < 0.6 && z > 1.8 && z < 2.6 && y > -0.3 && y < 0.18) return T.stoneMid;
  // Cerca torta com aboboras.
  const d = Math.hypot(x, z), a = Math.atan2(z, x);
  if (d > 3.9 && d < 4.1 && !(z > 0 && Math.abs(x) < 0.9) && y > -0.3) {
    const k = Math.floor(a / 0.16);
    return rep(a, 0.16) * d < 0.2 && y < 0.6 + 0.6 * hash2(k, 7, v.salt) ? beam(v) : Math.abs(y - 0.45) < 0.08 ? T.beamDark : KEEP;
  }
  for (let i = 0; i < 3; i++) { const p = Math.hypot(x - 1.4 - i * 0.6, y - 0.22, z - 2.9 + i * 0.45); if (p < 0.3) return p > 0.15 && speck(v) < 0.3 ? T.leafRed : T.leafOrange; }
  return KEEP;
}

function stoneCircleAt(v: Voxel): number {
  const { x, y, z } = v, d = Math.hypot(x, z), a = Math.atan2(z, x), n = 9, k = Math.round((a / 6.2832) * n), mid = (k / n) * 6.2832;
  if (y > -0.6 && d < 1.1 && y < 0.75) return d < 0.45 && y > 0.6 ? T.crystalGlow : y < 0 ? KEEP : y > 0.5 ? rubble(v) : d < 0.7 ? rubble(v) : KEEP;
  const u = Math.sin(a - mid) * d, w = Math.cos(a - mid) * d - 4.6, i = rep(k, n);
  const high = 1.9 + 1.3 * hash2(i, 1, v.salt), wide = 0.48 + 0.2 * hash2(i, 2, v.salt) - 0.05 * y, lean = (hash2(i, 3, v.salt) - 0.5) * 0.3 * y;
  // Vergas ligando alguns pares.
  const next = rep(Math.floor((a / 6.2832) * n), n);
  if (next % 3 === 0 && y > 3.05 && y < 3.55 && Math.abs(d - 4.6) < 0.36) return rubble(v);
  const paired = i % 3 === 0 || i % 3 === 1;
  if (y < -0.8 || y > (paired ? 3.1 : high) || Math.abs(u - (paired ? 0 : lean)) > wide || Math.abs(w) > 0.33) return KEEP;
  if (w < -0.2 && y > 0.7 && y < 2 && Math.abs(u) < 0.26 && hash3(Math.floor(u / 0.13), Math.floor(y / 0.13), i, v.salt) < 0.35) return T.mossGlow;
  return rubble(v);
}

const cabin = (v: Voxel, roof: (v: Voxel) => number) => house(v, { hx: 3.3, hz: 2.7, wall: 2.3, rise: 1.9, eave: 0.65, chimney: true, roof, walls: logs });
export function cabinAt(v: Voxel, roof: (v: Voxel) => number): number {
  const id = cabin(v, roof), { x, y, z } = v;
  if (id !== KEEP) return id;
  // Pilha de lenha e o cepo com o machado.
  if (x > 3.35 && x < 4.3 && Math.abs(z) < 1.4 && y > -0.1 && y < 1.1 - Math.abs(z) * 0.3) return Math.hypot(rep(z, 0.3) - 0.15, rep(y, 0.3) - 0.15) < 0.13 ? T.barkLight : T.beamDark;
  if (Math.hypot(x + 2.4, z - 4) < 0.35 && y > -0.2 && y < 0.5) return y > 0.38 ? T.beamPale : T.beamMid;
  return rod(v, -2.4, 0.45, 4, -1.9, 1.1, 4) < 0.08 ? T.plank : KEEP;
}

// ─── Campina ─────────────────────────────────────────────────────────────────

const redBoards = (v: Voxel, u: number) => (rep(u, 0.5) < 0.12 ? T.tileDark : T.clothRed);
function farmAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az);
  if (ring > 12.6 || y < -0.8) return KEEP;
  if (ring > 12.3) {
    if (z > 0 && ax < 1.4) return KEEP;
    const u = ax > az ? z : x;
    return y < 1.2 && y > -0.4 && (rep(u, 2) < 0.25 || Math.abs(y - 0.5) < 0.1 || Math.abs(y - 0.95) < 0.1) ? T.beamPale : KEEP;
  }
  // Celeiro.
  if (x < 1 && z < -1) {
    const b = moved(v, -5.4, 0, -6.4), bx = Math.abs(b.x), id = house(b, {
      hx: 5.2, hz: 4, wall: 3.4, rise: 2.9, roof: slates, floor: (q) => (speck(q) < 0.4 ? T.thatchMid : T.soilMid),
      walls: (q, u) => (rep(u + 0.1, 2.6) < 0.2 || (q.z > 3.7 && bx < 1.8 && (Math.abs(bx - q.y * 0.6) < 0.12 || bx > 1.6) && q.y < 2.8) ? T.clothWhite : redBoards(q, u))
    });
    if (id !== KEEP) return id;
  }
  // Silo.
  const sd = Math.hypot(x - 3.2, z + 8.6);
  if (sd < 1.8 && y < 8) return y < 6.3 ? (sd > 1.55 ? (rep(y, 1.2) < 0.15 ? T.slateDark : T.marbleShade) : y < 4 ? T.thatchLight : KEEP) : Math.hypot(sd, y - 6.3) < 1.8 ? T.slateMid : KEEP;
  // Rolos de feno.
  for (const [hx, hz] of [[7, -9], [8.8, -7], [9.4, -9.6]]) if (Math.abs(x - hx) < 0.7 && Math.hypot(z - hz, y - 0.65) < 0.7) return thatch(v);
  // Lavoura: fileiras de trigo, repolho e abobora, com um espantalho.
  if (ax < 11.2 && z > 1.4 && z < 11 && !(ax < 1)) {
    if (y < 0) return y > -0.3 ? (speck(v) < 0.5 ? T.soilDark : T.soilMid) : KEEP;
    if (Math.hypot(ax - 6, z - 6.2) < 0.9 && x > 0) {
      const sx = x - 6, sz = z - 6.2;
      if (Math.abs(sx) < 0.09 && Math.abs(sz) < 0.09 && y < 1.6) return T.beamMid;
      if (Math.hypot(sx, y - 1.75, sz) < 0.27) return T.leafOrange;
      if (Math.abs(sz) < 0.14 && (Math.abs(sx) < 0.25 ? y > 0.8 && y < 1.5 : Math.abs(sx) < 0.85 && Math.abs(y - 1.35) < 0.11)) return T.clothBlue;
      if (y > 1.95 && y < 2.4 && Math.hypot(sx, sz) < (y < 2.08 ? 0.45 : 0.22)) return T.thatchDark;
      return KEEP;
    }
    const row = rep(z, 0.9), crop = Math.floor((x + 11.2) / 3.75);
    if (row > 0.4) return y < 0.05 ? T.soilDark : KEEP;
    if (crop % 3 === 0) return y < 0.5 + 0.5 * hash2(v.wx, v.wz, v.salt) ? (y < 0.35 ? T.bladeDryLow : y < 0.6 ? T.bladeDryMid : T.bladeDryTip) : KEEP;
    const p = Math.hypot(rep(x, 0.9) - 0.4, y - 0.18, row - 0.2);
    return p < 0.27 ? (crop % 3 === 1 ? (p > 0.2 ? T.leafLime : T.leafLight) : speck(v) < 0.25 ? T.leafRed : T.leafOrange) : KEEP;
  }
  return y < 0 && y > -0.15 && ax < 1 && z > -2 ? (speck(v) < 0.5 ? T.pathLight : T.pathDark) : KEEP;
}

function windmillAt(v: Voxel): number {
  const { x, y, z } = v, d = Math.hypot(x, z), a = Math.atan2(z, x), r = 2.5 - y * 0.1;
  // As pas, na frente do chapeu.
  if (z > 2.05 && z < 2.35) {
    const px = x, py = y - 7.3, t = trait(v, 5) * 1.57, c = Math.cos(t), s = Math.sin(t), p = px * c + py * s, q = -px * s + py * c;
    for (const [l, w] of [[p, q], [q, -p], [-p, -q], [-q, p]]) if (l > 0 && l < 4.8) {
      if (Math.abs(w) < 0.12) return T.beamDark;
      if (l > 0.9 && w > 0 && w < 1.05) return w > 0.92 || rep(l, 0.8) < 0.14 ? beam(v) : T.clothWhite;
    }
  }
  if (Math.hypot(x, y - 7.3) < 0.22 && z > 0 && z < 2.6) return T.beamDark;
  if (y > 6.6) { const h = y - 6.6, R = 2.15 * Math.sqrt(Math.max(0, 1 - (h / 2.2) ** 1.6)); return h < 2.2 && d < R && (d > R - 0.45 || h < 0.2) ? thatch(v) : KEEP; }
  if (d > r) return y < 0.13 && y > -0.15 && Math.abs(x) < 0.6 && z > 0 && z < 4.5 ? paving(v) : KEEP;
  if (y < 0) return y > -0.7 ? (y > -0.2 ? boards(v, x) : rubble(v)) : KEEP;
  if (d > r - 0.35) {
    if (z > 0 && arch(x, y, 0.55, 1.6)) return KEEP;
    if (Math.abs(rep(y, 2.2) - 1.5) < 0.35 && rep(a, Math.PI / 2) * d < 0.6 && y > 2.2) return T.beamDark;
    return y < 1 ? rubble(v) : speck(v) < 0.15 ? T.marbleShade : T.clothWhite;
  }
  if (d < 0.17) return beam(v);
  if (y < 4.6 && d < 1.7 && spiral(x, z, y, 2.5) < 0.2) return boards(v, a);
  // Mos do moinho.
  if (y > 5 && y < 5.2) return boards(v, x);
  if (y > 5.2 && y < 5.6 && d < 0.8) return rubble(v);
  return hang(x - 1.1, y - 2.4, z, 2.7);
}

function marketAt(v: Voxel): number {
  const { x, y, z } = v;
  if (y < 0) return Math.hypot(x, z) < 4.6 && y > -0.15 ? paving(v) : KEEP;
  // Tres barracas em volta da fogueira, cada uma de uma cor.
  for (const [i, sx, sz] of [[0, -3, -1.6], [1, 0, -3.2], [2, 3, -1.6]]) {
    const u = x - sx, w = z - sz, au = Math.abs(u);
    if (au > 1.4 || w < -1.1 || w > 1.3) continue;
    const roof = 2.5 - (w + 1) * 0.25;
    if (y > roof && y < roof + 0.2) return Math.floor(u + 5) % 2 ? T.clothWhite : [T.clothRed, T.clothBlue, T.clothGold][i];
    if (y > roof) return KEEP;
    if (au > 1.15 && au < 1.3 && (Math.abs(w - 0.95) < 0.12 || Math.abs(w + 0.85) < 0.12)) return beam(v);
    if (w > 0.1 && w < 0.95 && au < 1.15) return y < 0.85 ? (y > 0.7 ? T.plank : redBoards(v, u)) : y < 1.05 && rep(u, 0.6) > 0.13 && rep(w, 0.42) > 0.13 ? [[T.leafOrange, T.leafRed, T.leafLime], [T.thatchLight, T.clothWhite, T.barkLight], [T.clothGold, T.crystalBlue, T.petalDeep]][i][Math.floor(rep(u, 1.8) / 0.6)] : KEEP;
  }
  // Carroca.
  const cx = x + 1, cz = z - 2.6;
  if (Math.abs(cx) < 1.3 && Math.abs(cz) < 0.6 && y > 0.6 && y < 1.15) return y < 0.75 || Math.abs(cx) > 1.15 || Math.abs(cz) > 0.46 ? beam(v) : speck(v) < 0.4 ? T.leafRed : T.leafScarlet;
  if (Math.abs(Math.abs(cz) - 0.7) < 0.09 && Math.abs(cx) < 0.6) { const w = Math.hypot(cx, y - 0.5); return w < 0.55 && (w > 0.4 || w < 0.13 || Math.abs(cx) < 0.07 || Math.abs(y - 0.5) < 0.07) ? T.beamDark : KEEP; }
  return campfire(v, 2.2, 2.2);
}

export const pagoda: StructureDef = { id: 'pagoda', name: 'Pagode', aliases: ['pagode', 'templo oriental'], r: 10, half: 9.1, low: -0.9, high: 15.5, at: pagodaAt };
export const torii: StructureDef = { id: 'torii', name: 'Portal vermelho', aliases: ['torii', 'portal vermelho'], r: 4, half: 3.8, low: -0.9, high: 5.3, at: toriiAt };
export const teaHouse: StructureDef = { id: 'teahouse', name: 'Casa de chá', aliases: ['cha', 'casa de cha'], r: 5.5, half: 4.6, low: -0.5, high: 5.7, at: teaHouseAt };
export const cottageDef: StructureDef = { id: 'cottage', name: 'Chalé', aliases: ['chale', 'casa'], r: 5.5, half: 5.3, low: -0.8, high: 6, at: cottageAt };
export const well: StructureDef = { id: 'well', name: 'Poço', aliases: ['poco'], r: 2.6, half: 2.3, low: -1.8, high: 3.4, at: wellAt };
export const treeHouse: StructureDef = { id: 'treehouse', name: 'Casa na árvore gigante', aliases: ['casa na arvore', 'arvore gigante'], r: 9, half: 8.6, low: -0.8, high: 19.4, at: treeHouseAt };
export const witch: StructureDef = { id: 'witch', name: 'Casa da bruxa', aliases: ['bruxa'], r: 4.6, half: 4.2, low: -0.5, high: 7.4, at: witchAt };
export const stoneCircle: StructureDef = { id: 'stonecircle', name: 'Círculo de pedras', aliases: ['circulo', 'circulo de pedras'], r: 5.6, half: 5.3, low: -0.8, high: 3.7, at: stoneCircleAt };
export const cabinDef: StructureDef = { id: 'cabin', name: 'Cabana de toras', aliases: ['cabana', 'toras'], r: 5.2, half: 4.6, low: -0.8, high: 5.1, at: (v) => cabinAt(v, (q) => (hash3(q.wx >> 1, q.wy, q.wz >> 1, q.salt) < 0.25 ? T.stoneMoss : slates(q, q.x))) };
export const farm: StructureDef = { id: 'farm', name: 'Fazenda', aliases: ['fazenda', 'celeiro'], r: 14, half: 12.8, low: -0.8, high: 8.4, at: farmAt };
export const windmill: StructureDef = { id: 'windmill', name: 'Moinho de vento', aliases: ['moinho'], r: 5, half: 5, low: -0.7, high: 12.3, at: windmillAt };
export const market: StructureDef = { id: 'market', name: 'Feira', aliases: ['feira', 'mercado'], r: 5, half: 4.7, low: -0.2, high: 2.9, at: marketAt };

// ─── Vila e abadia ───────────────────────────────────────────────────────────

const HOMES = [[-7.6, -6.6, 0.5], [7.4, -7, -0.45], [-8, 5.4, 1.75], [8, 5.2, -1.7]];
function villageAt(v: Voxel): number {
  const { x, y, z } = v, d = Math.hypot(x, z);
  if (d < 2.3) { const id = wellAt(v); if (id !== KEEP) return id; }
  for (const [i, [hx, hz, a]] of HOMES.entries()) {
    if (Math.hypot(x - hx, z - hz) > 5.6) continue;
    // Cada casa sorteia o proprio telhado.
    const id = cottage({ ...turned(v, hx, hz, a), salt: v.salt + i * 7 + 1 });
    if (id !== KEEP) return id;
  }
  for (const [lx, lz] of [[-3.4, -3.4], [3.4, -3.4], [-3.4, 3.4], [3.4, 3.4]]) { const id = lantern(v, lx, lz); if (id !== KEEP) return id; }
  if (y < 0 && y > -0.15) {
    if (d < 4.4) return paving(v);
    for (const [hx, hz] of HOMES) if (rod(v, 0, 0, 0, hx * 0.8, 0, hz * 0.8) < 0.7) return speck(v) < 0.5 ? T.pathLight : T.pathDark;
    if (Math.abs(x) < 0.8 && z > 0 && z < 12.5) return speck(v) < 0.5 ? T.pathLight : T.pathDark;
  }
  return KEEP;
}

/** Abadia de pedra: nave comprida, torre do sino e canteiros de lavanda na frente. */
function abbeyAt(v: Voxel): number {
  const { x, y, z } = v, ax = Math.abs(x);
  // Torre do sino, no canto da fachada.
  const tx = x + 4.9, tz = z - 3.6, tr = Math.max(Math.abs(tx), Math.abs(tz)), tu = Math.abs(tx) > Math.abs(tz) ? tz : tx;
  if (tr < 2.1 && y > 9.3 && y < 13.4) { const roof = (2.1 - tr) * 1.6 + 9.4; if (y < roof + 0.4 && y > roof) return slates(v, tu); }
  if (tr < 1.7) {
    if (y < 0) return y > -0.8 ? stone(v, tu) : KEEP;
    if (y > 10) return KEEP;
    if (tr > 1.35) return y > 7.4 && y < 9.6 && arch(tu, y - 7.4, 0.65, 1.3) ? KEEP : x > -3.5 && z < 3.6 && Math.abs(tz + 0.5) < 0.5 && y < 2.1 ? KEEP : stone(v, tu);
    if (Math.abs(y - 9.5) < 0.12 && Math.abs(tz) < 0.12) return T.beamDark;
    const bell = Math.hypot(tx, tz);
    if (y > 8.2 && y < 9.4 && bell < 0.3 + 0.3 * Math.max(0, 1 - (y - 8.2) / 0.5)) return T.clothGold;
    return y < 7.2 && bell < 1.35 && spiral(tx, tz, y, 2.6) < 0.2 ? stone(v, tu) : KEEP;
  }
  // Nave ao longo de z, com um rosacea na fachada e contrafortes.
  const nz = z + 1.6, az = Math.abs(nz), roof = 5 + (3.4 - ax) * 1.05;
  if (ax < 3.85 && az < 7.2 && y > roof && y < roof + 0.45) return slates(v, z);
  if (ax < 3.4 && az < 6.9 && y < roof) {
    if (y < 0) return y > -0.2 ? paving(v) : y > -0.8 ? stone(v, x) : KEEP;
    const front = 6.9 - az < 0.45;
    if (front || 3.4 - ax < 0.45) {
      if (front && nz > 0 && arch(x, y, 0.85, 1.8)) return KEEP;
      if (front && nz > 0) { const o = Math.hypot(x, y - 5); if (o < 1.1) return o > 0.95 || o < 0.2 || rep(Math.atan2(y - 5, x), Math.PI / 4) * o < 0.14 ? T.wallDark : [T.crystalBlue, T.clothRed, T.clothGold][Math.floor(rep(Math.atan2(y - 5, x), Math.PI * 0.75) / (Math.PI / 4))]; }
      const w = rep(nz, 2.4) - 1.2;
      if (!front && y > 1.4 && arch(w, y - 1.4, 0.4, 1.7)) return Math.abs(w) < 0.07 ? T.wallDark : [T.crystalBlue, T.clothRed, T.clothGold, T.crystalPale][Math.floor(hash3(v.wx >> 1, v.wy >> 1, v.wz >> 1, v.salt) * 4)];
      return stone(v, front ? x : z);
    }
    if (ax < 0.5 && nz > -4.5 && y < 0.07) return T.clothRed;
    if (nz < -5 && nz > -5.8 && ax < 1.1 && y < 1) return y > 0.85 ? T.clothWhite : T.wallLight;
    if (nz > -3.5 && nz < 4.5 && ax > 1 && ax < 2.6 && rep(nz, 1.3) < 0.45) return y < 0.45 || (y < 0.9 && rep(nz, 1.3) < 0.14) ? T.plankDark : KEEP;
    return hang(x, y - 4.2, rep(nz, 4) - 2, 4.4);
  }
  if (ax > 3.3 && ax < 4.3 && az < 6.9 && rep(nz + 0.2, 2.4) < 0.42 && y > -0.8 && y < 3.4 - (ax - 3.4) * 1.6) return stone(v, x);
  // Os canteiros.
  if (z > 6.4 && z < 11 && ax > 1 && ax < 7 && y > -0.2) {
    const row = rep(ax, 1);
    if (y < 0) return speck(v) < 0.5 ? T.soilWarm : T.soilMid;
    const bush = 0.55 * Math.sqrt(Math.max(0, 1 - ((row - 0.5) / 0.36) ** 2)) + 0.15 * hash2(v.wx, v.wz, v.salt);
    return Math.abs(row - 0.5) < 0.36 && y < bush ? (y < 0.2 ? T.stem : speck(v) < 0.5 ? T.flowerLavender : T.flowerViolet) : KEEP;
  }
  return ax < 0.8 && z > 5 && z < 11 && y < 0 && y > -0.15 ? paving(v) : KEEP;
}

/** Coreto branco com trepadeira. */
function gazeboAt(v: Voxel): number {
  const { x, z } = v, y = v.y - 0.4, d = Math.hypot(x, z), a = Math.atan2(z, x), post = Math.abs(rep(a, Math.PI / 4) - Math.PI / 8) * d;
  if (y < 0) return d < 3 ? (v.y > -0.5 ? (y > -0.15 ? paving(v) : marble(v)) : KEEP) : z > 0 && Math.abs(x) < 0.9 && v.y > -0.3 && v.y < 0.4 - (z - 2.9) * 0.4 ? marble(v) : KEEP;
  if (y > 2.6) {
    const h = y - 2.6, shell = Math.hypot(d / 3.1, h / 2);
    if (h < 0.3 && d < 3.15 && d > 2.6) return marble(v);
    if (h < 2.1 && Math.abs(shell - 0.97) < 0.06) return post < 0.14 || rep(h, 0.65) < 0.14 ? T.marbleLight : hash3(v.wx >> 1, v.wy >> 1, v.wz >> 1, v.salt) < 0.78 ? (speck(v) < 0.45 ? T.petalMid : T.leafGreen) : KEEP;
    return d < 0.15 && h > 1.6 && h < 2.7 ? T.clothGold : KEEP;
  }
  if (Math.abs(d - 2.75) < 0.17 && post < 0.17) return marble(v);
  if (Math.abs(d - 2.75) < 0.12 && y < 0.8 && !(z > 0 && Math.abs(x) < 0.9)) return y > 0.65 || rep(a, Math.PI / 24) < 0.05 ? T.marbleLight : KEEP;
  if (d < 0.9 && y < 0.7) return y > 0.55 || d < 0.17 ? T.marbleMid : KEEP;
  return box(x, y - 0.85, z, 0.17) ? T.lamp : KEEP;
}

export const village: StructureDef = { id: 'village', name: 'Vila', aliases: ['vila', 'aldeia'], r: 13.5, half: 13, low: -1.8, high: 6, at: villageAt };
export const abbey: StructureDef = { id: 'abbey', name: 'Abadia', aliases: ['abadia', 'igreja'], r: 11.5, half: 11, low: -0.8, high: 14, at: abbeyAt };
export const gazebo: StructureDef = { id: 'gazebo', name: 'Coreto florido', aliases: ['coreto'], r: 4.5, half: 4.2, low: -0.5, high: 5.8, at: gazeboAt };
