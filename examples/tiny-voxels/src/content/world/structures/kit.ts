import { SETTINGS } from '../../../settings';
import { TONE as T } from '../palette';
import { hash2, hash3, value3 } from '../noise';

/** Resposta de uma planta: deixa como esta, vira ar, ou um bloco. */
export const KEEP = -2, AIR = -1;

/** Um voxel visto de dentro da construcao: `x y z` em metros, com o piso em `y` zero, e `wx wy wz` no mundo. */
export interface Voxel { x: number; y: number; z: number; wx: number; wy: number; wz: number; salt: number }

/**
 * Um tipo de construcao. A frente, com a porta, fica do lado +z; quem gira e o terreno.
 *
 * `at` responde voxel por voxel, entao a construcao sai inteira mesmo cortada por dezenas de chunks.
 */
export interface StructureDef {
  id: string;
  name: string;
  /** Como o jogador pode chama-la em `/estrutura`; o primeiro aparece na lista. */
  aliases: readonly string[];
  /** Raio do lugar que ocupa e, em volta do centro, meia largura, fundo e altura do que e desenhado. */
  r: number; half: number; low: number; high: number;
  /** Quanto o piso fica acima do morro. */
  lift?: number;
  /** Fica de pe na agua: nao desvia de lagos nem de pocas. */
  wades?: boolean;
  /** Onde o chao e cortado para dar lugar ao piso, como retangulos ou circulos. O resto do terreno nao muda. */
  foot?: readonly Foot[];
  /** Meio da soleira. Se o chao fica mais baixo, uma escada desce dela. */
  door?: readonly [x: number, z: number];
  /** Em que altura do terreno embaixo dela o piso fica: 0 no ponto mais baixo, 1 no mais alto. */
  sit?: number;
  /** De que e feito o alicerce que aparece quando o terreno cai. */
  base?(v: Voxel): number;
  /** Pode ficar virada para qualquer angulo, e nao so para os quatro lados. */
  round?: boolean;
  /** Meia largura do terreiro em que nada brota sozinho: lavoura, praca, chao batido. */
  bare?: number;
  at(v: Voxel): number;
  /** O que acompanha o relevo: aqui `y` zero e o chao de cada coluna, de `YARD_LOW` a `YARD_HIGH`. */
  yard?(v: Voxel): number;
}

/** Retangulo (centro e meias larguras) ou circulo (centro e raio). */
export type Foot = readonly [x: number, z: number, hx: number, hz: number] | readonly [x: number, z: number, r: number];
export const YARD_LOW = -1, YARD_HIGH = 3.9;

/** Distancia de um ponto ao piso da construcao; negativa dentro dele. */
export function footDistance(def: StructureDef, x: number, z: number): number {
  let best = Infinity;
  for (const f of def.foot ?? []) {
    let d: number;
    if (f.length === 3) d = Math.hypot(x - f[0], z - f[1]) - f[2];
    else { const dx = Math.abs(x - f[0]) - f[2], dz = Math.abs(z - f[1]) - f[3]; d = dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz); }
    if (d < best) best = d;
  }
  return best;
}

/** O mesmo voxel visto de outra origem. */
export const moved = (v: Voxel, dx: number, dy: number, dz: number): Voxel => ({ ...v, x: v.x - dx, y: v.y - dy, z: v.z - dz });
/** Idem, com a frente virada para o angulo `a` (zero e +z). */
export function turned(v: Voxel, dx: number, dz: number, a: number): Voxel {
  const x = v.x - dx, z = v.z - dz, c = Math.cos(a), s = Math.sin(a);
  return { ...v, x: x * c - z * s, z: x * s + z * c };
}

/** Um numero de 0 a 1 que e o mesmo na construcao inteira: o que faz duas iguais sairem diferentes. */
export const trait = (v: Voxel, k: number) => hash2(v.salt, k, 991);
export const rep = (u: number, p: number) => ((u % p) + p) % p;
export const box = (dx: number, dy: number, dz: number, h: number) => Math.abs(dx) < h && Math.abs(dy) < h && Math.abs(dz) < h;
/** Uma luz pendurada por uma corda de `up` metros, ou nada. */
export const hang = (dx: number, dy: number, dz: number, up: number) =>
  box(dx, dy, dz, 0.16) ? T.lamp : Math.abs(dx) < 0.09 && Math.abs(dz) < 0.09 && dy > 0 && dy < up ? T.beamDark : KEEP;
export const arch = (u: number, y: number, half: number, spring: number) =>
  Math.abs(u) < half && (y < spring || u * u + (y - spring) ** 2 < half * half);
/** Rampa em espiral em volta do eixo, com um giro a cada `pitch` metros. */
export const spiral = (x: number, z: number, y: number, pitch: number) => rep(y / pitch - Math.atan2(z, x) / (Math.PI * 2) - 0.5, 1) * pitch;
/** Distancia do voxel a um segmento. */
export function rod(v: Voxel, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const dx = bx - ax, dy = by - ay, dz = bz - az, qx = v.x - ax, qy = v.y - ay, qz = v.z - az;
  const t = Math.max(0, Math.min(1, (qx * dx + qy * dy + qz * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(qx - dx * t, qy - dy * t, qz - dz * t);
}

// ─── Materiais ───────────────────────────────────────────────────────────────

export const speck = (v: Voxel, k = 0) => hash3(v.wx, v.wy, v.wz, v.salt + k);
/** Tres tons em manchas pequenas. */
export function shade(v: Voxel, dark: number, mid: number, light: number): number {
  const t = hash3(v.wx >> 2, v.wy >> 2, v.wz >> 2, v.salt) * 0.45 + speck(v) * 0.55;
  return t < 0.3 ? dark : t < 0.7 ? mid : light;
}

const COURSE = 0.3;
/** Pedra aparelhada: fiadas com junta, e um tom por pedra. */
export function masonry(u: number, y: number, wx: number, wy: number, wz: number, salt: number): number {
  const row = Math.floor(y / COURSE), along = u / 0.62 + (row & 1) * 0.5, col = Math.floor(along);
  const tone = hash3(col, row, 0, salt), speck = hash3(wx, wy, wz, salt);
  if (y / COURSE - row < 0.13 || along - col < 0.065) return speck < 0.7 ? T.mortar : T.wallDark;
  if (y < 1.4 && value3(wx / 14, wy / 14, wz / 14, salt) > 0.68 && speck > 0.35) return T.stoneMoss;
  return tone + (speck - 0.5) * 0.5 < 0.3 ? T.wallDark : tone + (speck - 0.5) * 0.5 < 0.72 ? T.wallMid : T.wallLight;
}
export const stone = (v: Voxel, u: number) => masonry(u, v.y + 8, v.wx, v.wy, v.wz, v.salt);

/** Blocos grandes, cada um de um tom, com junta escura. */
export function blocks(v: Voxel, u: number, w: number, h: number, joint: number, dark: number, mid: number, light: number): number {
  const y = v.y + 20, row = Math.floor(y / h), along = u / w + (row & 1) * 0.5, col = Math.floor(along);
  if (y - row * h < 0.1 || (along - col) * w < 0.1) return joint;
  const t = hash3(col, row, 3, v.salt) * 0.7 + speck(v) * 0.3;
  return t < 0.32 ? dark : t < 0.68 ? mid : light;
}
export const rubble = (v: Voxel) => { const t = hash3(v.wx >> 1, v.wy >> 1, v.wz >> 1, v.salt); return t < 0.2 ? T.stoneMoss : t < 0.5 ? T.stoneMid : t < 0.8 ? T.stoneGrey : T.stonePale; };
export const mossy = (v: Voxel, u: number) => value3(v.wx / 9, v.wy / 9, v.wz / 9, v.salt) > 0.55 ? shade(v, T.mossDeep, T.stoneMoss, T.leafVine) : blocks(v, u, 0.8, 0.45, T.stoneDark, T.stoneMid, T.stoneMid, T.stoneGrey);
export const sandstone = (v: Voxel, u: number) => blocks(v, u, 1.1, 0.55, T.rockRust, T.sandDeep, T.rockTan, T.sandMid);
export const adobe = (v: Voxel) => shade(v, T.adobeDark, T.adobeMid, T.adobeLight);
export const marble = (v: Voxel) => shade(v, T.marbleShade, T.marbleMid, T.marbleLight);
export const snow = (v: Voxel) => shade(v, T.snowShade, T.snowMid, T.snowLight);
export const ice = (v: Voxel) => shade(v, T.iceDeep, T.iceMid, T.iceLight);
export const bone = (v: Voxel) => shade(v, T.boneShade, T.boneLight, T.boneLight);
export const beam = (v: Voxel) => (speck(v) < 0.4 ? T.beamDark : T.beamMid);
export const drift = (v: Voxel) => (hash3(v.wx >> 1, v.wy, v.wz >> 1, v.salt) < 0.4 ? T.beamMid : T.beamPale);
export const boards = (v: Voxel, u: number) => (rep(u, 0.36) < 0.1 || speck(v) < 0.2 ? T.plankDark : T.plank);
/** Toras deitadas. */
export const logs = (v: Voxel) => (rep(v.y, 0.38) < 0.12 ? T.beamDark : speck(v) < 0.3 ? T.beamMid : T.plank);
export const thatch = (v: Voxel) => { const t = hash3(v.wx, v.wy >> 2, v.wz, v.salt); return t < 0.3 ? T.thatchDark : t < 0.7 ? T.thatchMid : T.thatchLight; };
export const tiles = (v: Voxel, u: number) => (rep(u, 0.5) < 0.125 ? T.tileDark : shade(v, T.tileDark, T.tileMid, T.tileLight));
export const slates = (v: Voxel, u: number) => (rep(u + (Math.floor(v.y / 0.3) & 1) * 0.25, 0.5) < 0.125 ? T.slateDark : shade(v, T.slateDark, T.slateMid, T.slateMid));
export const bark = (v: Voxel) => { const t = hash3(v.wx >> 1, v.wy >> 3, v.wz >> 1, v.salt) * 0.7 + speck(v) * 0.3; return t < 0.35 ? T.beamDark : t < 0.75 ? T.beamMid : T.barkLight; };
export const paving = (v: Voxel) => { const k = hash2(v.wx >> 2, v.wz >> 2, v.salt); return k < 0.35 ? T.stoneGrey : k < 0.65 ? T.pathLight : k < 0.85 ? T.stoneMid : T.pathDark; };
/** Barro pintado com faixas em ziguezague. */
export const painted = (v: Voxel, u: number) => {
  const zig = Math.abs(rep(u, 0.9) - 0.45);
  if (v.y > 0.85 && v.y < 1.5 && Math.abs(v.y - 1 - zig * 0.7) < 0.12) return T.clothWhite;
  return v.y < 0.4 ? T.tileMid : Math.abs(v.y - 1.7) < 0.09 ? T.beamDark : adobe(v);
};
const DYES = [T.clothRed, T.clothBlue, T.clothGold];
/** Pano listrado; cada construcao tem a sua cor. */
export const cloth = (v: Voxel, u: number, k = 0) => (rep(u, 1) < 0.5 ? DYES[Math.floor(trait(v, 40 + k) * 3)] : T.clothWhite);

/** Massa de folhas em torroes; `d` e a distancia ao centro, em raios. */
export function leafy(v: Voxel, d: number, light: number, tones: readonly number[]): number {
  if (d > 1.05) return KEEP;
  const lump = hash3(v.wx >> 1, v.wy >> 1, v.wz >> 1, v.salt);
  if (d > 1.05 - 0.3 * lump) return KEEP;
  const t = 0.45 + light * 0.3 + (lump - 0.5) * 0.5 + (speck(v) - 0.5) * 0.3;
  return tones[Math.max(0, Math.min(tones.length - 1, Math.floor(t * tones.length)))];
}

// ─── Pecas ───────────────────────────────────────────────────────────────────

export interface House {
  hx: number; hz: number;
  /** Altura das paredes, e quanto a cumeeira passa dela. */
  wall: number; rise: number;
  eave?: number;
  walls(v: Voxel, u: number): number;
  roof(v: Voxel, u: number): number;
  floor?(v: Voxel): number;
  chimney?: boolean;
  /** Cores das flores nas janelas; sem elas, nao ha floreira. */
  flowers?: readonly number[];
}

/** Casa de duas aguas, com a porta em +z, janelas, moveis e luz. */
export function house(v: Voxel, o: House): number {
  const { x, y, z } = v, ax = Math.abs(x), az = Math.abs(z), eave = o.eave ?? 0.45, slope = o.rise / o.hz;
  const roof = o.wall + o.rise - az * slope;
  if (o.chimney) {
    const cx = Math.abs(x - o.hx + 0.9), cz = Math.abs(z + o.hz - 0.35);
    if (cx < 0.45 && cz < 0.4 && y > -0.5 && y < o.wall + o.rise + 0.7) {
      if (y > o.wall + o.rise + 0.3 && cx < 0.2 && cz < 0.2) return KEEP;
      if (z > -o.hz + 0.35 && cx < 0.28 && y > 0.15 && y < 0.9) return y < 0.3 ? (speck(v) < 0.6 ? T.ember : T.beamDark) : fire(v, cx, y - 0.3, 0.3, 0.6);
      return rubble(v);
    }
  }
  if (o.flowers && y > 0.66 && y < 1.25) {
    const front = az > o.hz, out = front ? az - o.hz : ax - o.hx, side = front ? Math.abs(ax - o.hx * 0.6) : Math.abs(az - (o.hz > 3.5 ? o.hz * 0.45 : 0));
    if (out > 0 && out < 0.26 && (front ? ax < o.hx : az < o.hz) && side < 0.52) return y < 0.91 ? (out < 0.17 && y > 0.82 ? T.soilDark : T.plankDark) : out < 0.17 ? posy(v, y - 0.91, 2, o.flowers) : KEEP;
  }
  if (ax < o.hx + eave && az < o.hz + eave && y > roof && y < roof + 0.26 + slope * 0.13) return o.roof(v, x);
  if (ax > o.hx || az > o.hz || y > roof) return KEEP;
  if (y < 0) return y > -0.2 ? (o.floor ?? ((q) => boards(q, q.x)))(v) : y > -0.8 ? rubble(v) : KEEP;
  if (o.hx - ax < 0.28 || o.hz - az < 0.28) {
    const front = o.hz - az < 0.28, u = front ? x : z;
    if (o.hx - ax < 0.28 && front) return beam(v);
    if (front && z > 0 && ax < 0.6 && y < 2.15) return KEEP;
    const w = front ? ax - o.hx * 0.6 : az - (o.hz > 3.5 ? o.hz * 0.45 : 0);
    if (Math.abs(w) < 0.42 && y > 0.95 && y < 1.85) return Math.abs(w) < 0.07 || Math.abs(y - 1.4) < 0.07 ? beam(v) : KEEP;
    return o.walls(v, u);
  }
  // Cama num canto, mesa no outro e uma luz pendurada na cumeeira.
  if (x < -o.hx + 1.25 && z < -o.hz + 2.3) return y < 0.35 ? beam(v) : y < 0.55 ? (z < -o.hz + 0.8 ? T.clothWhite : T.clothRed) : KEEP;
  const mx = Math.abs(x - o.hx + 1.1), mz = Math.abs(z - 0.4);
  if (mx < 0.5 && mz < 0.6 && y < 0.8) return y > 0.66 || (mx > 0.35 && mz > 0.45) ? T.plank : KEEP;
  if (ax < 0.1 && az < 0.1 && y > o.wall && y < roof) return T.beamDark;
  return box(x, y - o.wall + 0.1, z, 0.16) ? T.lamp : KEEP;
}

/** Cabana redonda com teto de palha em cone. */
export function hut(v: Voxel, r: number, wall: number, rise: number, walls: (v: Voxel, u: number) => number, roof: (v: Voxel, u: number) => number = thatch): number {
  const { x, y, z } = v, d = Math.hypot(x, z), R = r + 0.6;
  if (d > R) return KEEP;
  const top = wall - 0.35 + rise * (1 - d / R), a = Math.atan2(z, x);
  if (y > top) return y < top + 0.4 ? roof(v, a * d) : d < 0.13 && y < top + 0.9 ? T.beamDark : KEEP;
  if (d > r) return KEEP;
  if (y < 0) return y > -0.7 ? T.adobeDark : KEEP;
  if (d > r - 0.27) return z > 0 && Math.abs(x) < 0.55 && y < 2 ? KEEP : walls(v, a * r);
  return hang(x, y - wall, z, rise);
}

/** Lanterna de pedra. */
export function lantern(v: Voxel, x: number, z: number): number {
  const m = Math.max(Math.abs(v.x - x), Math.abs(v.z - z)), y = v.y;
  if (m > 0.4 || y > 1.5) return KEEP;
  if (y < 0.2) return y > -0.4 && m < 0.3 ? T.stoneMid : KEEP;
  if (y < 0.8) return m < 0.13 ? T.stoneGrey : KEEP;
  if (y < 1.2) return m < 0.14 ? T.lamp : m < 0.26 && (y < 0.92 || (Math.abs(v.x - x) > 0.13 && Math.abs(v.z - z) > 0.13)) ? T.stoneGrey : KEEP;
  return m < 0.4 - (y - 1.2) ? T.stoneMid : KEEP;
}

/** Quantos voxels cabem numa altura: para o que se monta voxel a voxel, como o pe, a haste e a flor. */
export const steps = (m: number) => Math.floor(m * SETTINGS.voxels + 0.01);

/** Flores num canteiro, a `up` metros da terra: cada coluna com a sua altura, ate `tall` voxels de haste. */
export function posy(v: Voxel, up: number, tall: number, colors: readonly number[]): number {
  const k = steps(up), h = hash2(v.wx, v.wz, v.salt + 70), high = Math.floor(h * 97) % (tall + 1);
  if (k < 0 || k > high) return KEEP;
  if (h > 0.72) return k ? KEEP : T.fernLight;
  return k < high ? T.stem : colors[Math.floor(h * 41) % colors.length];
}

/** Chama de `h` metros sobre um braseiro de raio `r`, a `d` metros do eixo dele e `up` acima da brasa. */
export function fire(v: Voxel, d: number, up: number, r: number, h: number): number {
  // Cada par de colunas tem a sua altura: o fogo termina em linguas, e nao num cone.
  const t = up / (h * (0.6 + 0.4 * hash2(v.wx >> 1, v.wz >> 1, v.salt + 71))), w = r * (1 - 0.55 * t);
  if (t < 0 || t > 1 || d > w) return KEEP;
  const heat = 1 - t * 0.85 - (d / w) ** 2 * 0.25;
  return heat > 0.6 ? T.flameCore : heat > 0.32 ? T.flameMid : T.flameTip;
}

/** Fogueira num anel de pedras. */
export function campfire(v: Voxel, x: number, z: number): number {
  const dx = v.x - x, dz = v.z - z, d = Math.hypot(dx, dz), y = v.y;
  if (d > 0.85 || y > 1.2 || y < -0.3) return KEEP;
  if (d > 0.55) return y < 0.12 + 0.14 * hash2(Math.floor(Math.atan2(dz, dx) * 2), 0, v.salt) ? rubble(v) : KEEP;
  if (y < 0.08) return speck(v) < 0.5 ? T.ember : T.stoneDark;
  // Lenha cruzada, apoiada em pe; a chama sai de entre ela.
  if (y < 0.5 - d * 0.7 && (Math.abs(dx - dz) < 0.1 || Math.abs(dx + dz) < 0.1)) return speck(v) < 0.25 ? T.ember : T.beamDark;
  return fire(v, d, y - 0.08, 0.46, 1.05);
}
