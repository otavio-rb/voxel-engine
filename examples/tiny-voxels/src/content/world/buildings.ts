import type { Canvas } from './plan';
import type { Pond, Site } from './shape';
import { TONE as T } from './palette';
import { hash2, hash3, value2, value3 } from './noise';

/** Resposta de uma planta: deixa como esta, vira ar, ou um bloco. */
const KEEP = -2;
const AIR = -1;

/** Uma construcao em coordenadas proprias, em metros: `y` zero e o piso. */
export interface Building {
  x: number; y: number; z: number;
  half: number; low: number; high: number;
  turn: number; salt: number;
  at(x: number, y: number, z: number, wx: number, wy: number, wz: number, salt: number): number;
}

const COURSE = 0.3;

/** Pedra aparelhada: fiadas com junta, e um tom por pedra. */
function masonry(u: number, y: number, wx: number, wy: number, wz: number, salt: number): number {
  const row = Math.floor(y / COURSE), along = u / 0.62 + (row & 1) * 0.5, col = Math.floor(along);
  const tone = hash3(col, row, 0, salt), speck = hash3(wx, wy, wz, salt);
  if (y / COURSE - row < 0.13 || along - col < 0.065) return speck < 0.7 ? T.mortar : T.wallDark;
  if (y < 1.4 && value3(wx / 14, wy / 14, wz / 14, salt) > 0.68 && speck > 0.35) return T.stoneMoss;
  return tone + (speck - 0.5) * 0.5 < 0.3 ? T.wallDark : tone + (speck - 0.5) * 0.5 < 0.72 ? T.wallMid : T.wallLight;
}

const crenel = (u: number) => ((u % 1.3) + 1.3) % 1.3 < 0.75;
const arch = (u: number, y: number, half: number, spring: number) =>
  Math.abs(u) < half && (y < spring || u * u + (y - spring) ** 2 < half * half);
const planks = (u: number, wx: number, wy: number, wz: number, salt: number) =>
  (((u % 0.24) + 0.24) % 0.24 < 0.04 || hash3(wx, wy, wz, salt) < 0.22 ? T.plankDark : T.plank);
/** Rampa em espiral em volta do eixo, com um giro a cada `pitch` metros. */
const spiral = (x: number, z: number, y: number, pitch: number) => {
  const a = Math.atan2(z, x) / (Math.PI * 2) + 0.5, f = (((y / pitch - a) % 1) + 1) % 1;
  return f * pitch;
};

const WALL = 11.2, TOWER = 10.8;

function castle(x: number, y: number, z: number, wx: number, wy: number, wz: number, salt: number): number {
  const ax = Math.abs(x), az = Math.abs(z), ring = Math.max(ax, az);
  const stone = (u: number) => masonry(u, y + 8, wx, wy, wz, salt);
  const lamp = (u: number, v: number, h: number) => Math.abs(u) < 0.09 && Math.abs(v) < 0.09 && Math.abs(y - h) < 0.12;

  // Torres de canto, ocas, com escada em espiral ate o topo.
  const tx = ax - TOWER, tz = az - TOWER, tr = Math.hypot(tx, tz);
  if (tr < 2.85) {
    if (y < 0) return tr < 2.6 ? stone(Math.atan2(tz, tx) * 2.6) : KEEP;
    const u = Math.atan2(tz, tx) * 2.6, r = y > 8.2 && y < 9.9 ? 2.8 : 2.5;
    if (tr > r) return KEEP;
    if (tr > 1.85) {
      if (y > 9.9) return KEEP;
      if (y > 9) return tr > r - 0.4 && crenel(u) ? stone(u) : AIR;
      // Portas: para o patio no chao, e para os dois adarves.
      if (tx < 0 && tz < 0 && arch(tx - tz, y, 0.55, 1.6)) return AIR;
      if (tx < 0 && Math.abs(tz) < 0.5 && y > 4.2 && y < 6.3) return AIR;
      if (tz < 0 && Math.abs(tx) < 0.5 && y > 4.2 && y < 6.3) return AIR;
      if (tx > 0 && tz > 0 && Math.abs(tx - tz) < 0.18 && ((y > 2 && y < 3) || (y > 6 && y < 7.1))) return AIR;
      return stone(u);
    }
    if (tr < 0.3 && y < 9) return stone(u);
    if (y < 8.8 && spiral(tx, tz, y, 2.8) < 0.2) return stone(u);
    if (tr > 1.6 && tx > 0 && Math.abs(tz) < 0.1 && (Math.abs(y - 2.2) < 0.1 || Math.abs(y - 7) < 0.1)) return T.lamp;
    return y < 11 ? AIR : KEEP;
  }

  // Portao: um bloco saliente na frente, com o tunel em arco.
  if (ax < 2.7 && z > 8.9 && z < 12.1) {
    if (y < 0) return y > -0.2 ? T.pathDark : stone(x);
    if (arch(x, y, 1.35, 2.2)) return AIR;
    if (y < 6.2) return lamp(ax - 1.75, z - 12.1, 2.4) ? T.lamp : stone(ax > 2.4 ? z : x);
    if (y < 7) return (ax > 2.3 || z > 11.7 || z < 9.3) && (y < 6.6 || crenel(x + z)) ? stone(x + z) : AIR;
    return KEEP;
  }

  // Muralha com adarve.
  if (ring > 9.7 && ring < WALL + 0.35) {
    const u = ax > az ? z : x;
    if (y < 0) return stone(u);
    if (ring > WALL) return KEEP;
    if (y < 4.2) {
      if (ring > 10.4 && Math.abs((((u % 3) + 3) % 3) - 1.5) < 0.1 && y > 1.7 && y < 2.8) return AIR;
      return stone(u);
    }
    if (ring > WALL - 0.42 && y < 5.7) return y < 5.1 || crenel(u) ? stone(u) : AIR;
    return y < 7 ? AIR : KEEP;
  }
  if (ring >= WALL) return KEEP;

  // Torre de menagem no fundo do patio.
  const kx = ax, kz = Math.abs(z + 4.4);
  if (kx < 5.2 && kz < 3.7) {
    if (y < 0) return y > -0.2 ? planks(x, wx, wy, wz, salt) : stone(x);
    const side = 5.2 - kx < 3.7 - kz, u = side ? z : x, inner = Math.min(5.2 - kx, 3.7 - kz);
    if (inner < 0.7) {
      if (y > 10) return KEEP;
      if (y > 9) return inner < 0.4 && (y < 9.35 || crenel(u)) ? stone(u) : AIR;
      if (z > -4 && !side && arch(x, y, 0.85, 1.75)) return AIR;
      const w = (((u + 1.1) % 2.2) + 2.2) % 2.2 - 1.1;
      if (ax > 1.4 || side || y > 3) {
        if (y > 1.1 && y < 3 && arch(w, y - 1.1, 0.34, 1)) return AIR;
        if (y > 5.1 && y < 7.4 && arch(w, y - 5.1, 0.38, 1.4)) return AIR;
      }
      return stone(u);
    }
    // Escadas encostadas no fundo: a primeira para um lado, a segunda de volta.
    const back = z < -6.4, up1 = (x + 4) * 0.62, up2 = 4 + (3.6 - x) * 0.7;
    if (back && y < 4 && x > -4 && x < 2.45 && y < up1 && y > up1 - 0.35) return planks(x, wx, wy, wz, salt);
    if (back && y >= 4 && y < 8.5 && x < 3.6 && x > -2.9 && y < up2 && y > up2 - 0.35) return planks(x, wx, wy, wz, salt);
    if (y > 3.8 && y < 4) return back && x > -2.6 && x < 2.4 ? AIR : planks(x, wx, wy, wz, salt);
    if (y > 8.3 && y < 8.5) return back && x < 0.4 && x > -2.9 ? AIR : planks(x, wx, wy, wz, salt);
    if (Math.abs(ax - 4.4) < 0.1 && inner < 0.86 && (Math.abs(y - 2.3) < 0.12 || Math.abs(y - 6.4) < 0.12)) return T.lamp;
    if (Math.abs(ax - 2.2) < 0.14 && Math.abs(z + 4) < 0.14 && y < 8.3) return T.barkMid;
    return y < 12 ? AIR : KEEP;
  }

  // Patio: calcamento irregular, com grama vencendo nos cantos.
  if (y < 0) {
    if (y < -0.3) return y > -1.2 ? T.soilMid : KEEP;
    if (value2(wx / 45, wz / 45, salt) > 0.62) return y > -0.12 ? (hash2(wx, wz, salt) < 0.5 ? T.grassMid : T.grassLight) : T.soilMid;
    const k = hash2(Math.floor(wx / 7), Math.floor(wz / 7), salt);
    return k < 0.3 ? T.stoneMid : k < 0.6 ? T.pathLight : k < 0.85 ? T.pathDark : T.stoneGrey;
  }
  return y < 9 ? AIR : KEEP;
}

/** Torre desabada: o alto some seguindo um ruido, e o entulho fica no chao. */
function ruinedTower(x: number, y: number, z: number, wx: number, wy: number, wz: number, salt: number): number {
  const r = Math.hypot(x, z), a = Math.atan2(z, x), u = a * 2.4;
  if (r > 2.7) return KEEP;
  if (y < 0) return r < 2.55 ? masonry(u, y + 8, wx, wy, wz, salt) : KEEP;
  const top = 2.4 + 4.6 * value2(Math.cos(a) * 1.1 + 9, Math.sin(a) * 1.1 + 9, salt) + 0.5 * value2(u * 2.5, 3, salt);
  if (r > 2.4 || r < 1.75) {
    if (r < 1.75 && y < top - 1 && y < 5 && r > 0.35 && spiral(x, z, y, 2.8) < 0.2) return masonry(u, y + 8, wx, wy, wz, salt);
    return r < 1.75 && y < 0.35 * value2(wx / 9, wz / 9, salt + 1) ? T.stoneMid : r < 2.4 ? AIR : KEEP;
  }
  if (y > top) return KEEP;
  if (arch(z, y, 0.6, 1.5) && x > 0) return AIR;
  if (Math.abs(((a * 1.5) % 1.57)) < 0.12 && y > 2.6 && y < 3.7) return AIR;
  return masonry(u, y + 8, wx, wy, wz, salt);
}

/** Muro em L com um arco de pe. */
function ruinedWall(x: number, y: number, z: number, wx: number, wy: number, wz: number, salt: number): number {
  const first = Math.abs(z) < 0.35 && Math.abs(x) < 5.5, second = Math.abs(x + 5.2) < 0.35 && z > -0.35 && z < 4.6;
  if (!first && !second) return KEEP;
  const u = first ? x : z + 3;
  if (y < 0) return masonry(u, y + 8, wx, wy, wz, salt);
  const near = Math.max(0, 1 - Math.abs(first ? x - 1 : 9) / 2);
  const top = Math.max(0.5 + 2.4 * value2(u * 0.7, 1, salt) + 0.4 * value2(u * 3, 2, salt), near > 0 ? 3.3 : 0);
  if (y > top || (first && arch(x - 1, y, 0.95, 1.6))) return KEEP;
  return masonry(u, y + 8, wx, wy, wz, salt);
}

export function buildingAt(site: Site): Building {
  const { x, z, level: y, turn, salt } = site;
  if (site.kind === 'castle') return { x, y, z, half: 13.8, low: -4, high: 12, turn, salt, at: castle };
  if (site.kind === 'tower') return { x, y, z, half: 2.8, low: -2.5, high: 8, turn, salt, at: ruinedTower };
  return { x, y, z, half: 5.8, low: -2, high: 4, turn, salt, at: ruinedWall };
}

/** Ponte de pedra em arco sobre um lago, ou `null` se este lago nao tem uma. */
export function bridgeOver(p: Pond): Building | null {
  if (hash2(p.salt, 1, 77) > 0.4 || p.r < 4.4) return null;
  const l = p.r * 1.42, rise = 0.95;
  return {
    x: p.x, y: p.level, z: p.z, half: l + 0.2, low: -1.8, high: 2.6, turn: hash2(p.salt, 2, 77) < 0.5 ? 0 : 1, salt: p.salt,
    at(x, y, z, wx, wy, wz, salt) {
      const v = Math.abs(z), t = x / l;
      if (v > 0.95 || Math.abs(t) > 1) return KEEP;
      const deck = 0.25 + rise * (1 - t * t), side = v > 0.72;
      if (y > deck + (side ? (Math.abs((((x % 1.4) + 1.4) % 1.4) - 0.7) < 0.12 ? 0.72 : 0.5) : 0)) return y < deck + 2.2 ? AIR : KEEP;
      const span = x / (l * 0.72), under = Math.abs(span) < 1 ? -0.5 + (deck - 0.32 + 0.5) * Math.sqrt(1 - span * span) : -9;
      if (y < under) return KEEP;
      return side || y < deck - 0.12 ? masonry(x, y + 8, wx, wy, wz, salt) : hash3(wx >> 2, 0, wz >> 2, salt) < 0.5 ? T.pathLight : T.stoneGrey;
    }
  };
}

export function raise(c: Canvas, s: number, b: Building): void {
  const { size } = c;
  const lo = (center: number, at: number) => Math.max(0, Math.floor((center - b.half) * s) - at);
  const hi = (center: number, at: number) => Math.min(size - 1, Math.ceil((center + b.half) * s) - at);
  const ax = lo(b.x, c.x0), bx = hi(b.x, c.x0), az = lo(b.z, c.z0), bz = hi(b.z, c.z0);
  const base = Math.round(b.y * s), ox = Math.round(b.x * s), oz = Math.round(b.z * s);
  const ay = Math.max(0, base + Math.floor(b.low * s) - c.y0), by = Math.min(size - 1, base + Math.ceil(b.high * s) - c.y0);
  for (let y = ay; y <= by; y++) for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) {
    const wx = x + c.x0, wy = y + c.y0, wz = z + c.z0;
    const px = (wx - ox + 0.5) / s, pz = (wz - oz + 0.5) / s;
    const lx = b.turn === 0 ? px : b.turn === 1 ? pz : b.turn === 2 ? -px : -pz;
    const lz = b.turn === 0 ? pz : b.turn === 1 ? -px : b.turn === 2 ? -pz : px;
    const id = b.at(lx, (wy - base + 0.5) / s, lz, wx, wy, wz, b.salt);
    if (id !== KEEP) c.blocks[(y * size + z) * size + x] = id;
  }
}
