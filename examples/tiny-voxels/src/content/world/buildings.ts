import type { Canvas } from './plan';
import type { Pond, Site } from './shape';
import { TONE as T } from './palette';
import { hash2, hash3 } from './noise';
import { AIR, KEEP, masonry, type Voxel } from './structures/kit';

/** Uma construcao no lugar dela, em metros: `y` e o piso. O que ela e esta em `structures/`. */
export interface Building {
  x: number; y: number; z: number;
  half: number; low: number; high: number;
  turn: number; salt: number;
  at(v: Voxel): number;
}

export function buildingAt({ def, x, z, level: y, turn, salt }: Site): Building {
  return { x, y, z, half: def.half, low: def.low, high: def.high, turn, salt, at: def.at };
}

/** Ponte de pedra em arco sobre um lago, ou `null` se este lago nao tem uma. */
export function bridgeOver(p: Pond): Building | null {
  if (hash2(p.salt, 1, 77) > 0.4 || p.r < 4.4) return null;
  const l = p.r * 1.42, rise = 0.95;
  return {
    x: p.x, y: p.level, z: p.z, half: l + 0.2, low: -1.8, high: 2.6, turn: hash2(p.salt, 2, 77) < 0.5 ? 0 : 1, salt: p.salt,
    at({ x, y, z, wx, wy, wz, salt }) {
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
  const v: Voxel = { x: 0, y: 0, z: 0, wx: 0, wy: 0, wz: 0, salt: b.salt };
  const base = Math.round(b.y * s), ox = Math.round(b.x * s), oz = Math.round(b.z * s);
  const ay = Math.max(0, base + Math.floor(b.low * s) - c.y0), by = Math.min(size - 1, base + Math.ceil(b.high * s) - c.y0);
  for (let y = ay; y <= by; y++) for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) {
    const wx = x + c.x0, wy = y + c.y0, wz = z + c.z0;
    const px = (wx - ox + 0.5) / s, pz = (wz - oz + 0.5) / s;
    v.x = b.turn === 0 ? px : b.turn === 1 ? pz : b.turn === 2 ? -px : -pz;
    v.y = (wy - base + 0.5) / s;
    v.z = b.turn === 0 ? pz : b.turn === 1 ? -px : b.turn === 2 ? -pz : px;
    v.wx = wx; v.wy = wy; v.wz = wz;
    const id = b.at(v);
    if (id !== KEEP) c.blocks[(y * size + z) * size + x] = id;
  }
}
