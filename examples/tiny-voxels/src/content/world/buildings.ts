import type { Canvas } from './plan';
import type { Pond } from './shape';
import type { Site } from './settle';
import { TONE as T } from './palette';
import { hash2, hash3 } from './noise';
import { AIR, KEEP, YARD_HIGH, YARD_LOW, footDistance, masonry, paving, rubble, type StructureDef, type Voxel } from './structures/kit';

/** Uma construcao no lugar dela, em metros: `y` e o piso. O que ela e esta em `structures/`. */
export interface Building {
  x: number; y: number; z: number;
  half: number; low: number; high: number;
  turn: number; salt: number;
  at(v: Voxel): number;
  /** Se ela se assenta no terreno: alicerce, escada na porta e terreiro. */
  def?: StructureDef;
}

export function buildingAt({ def, x, z, level: y, turn, salt }: Site): Building {
  return { x, y, z, half: def.half, low: def.low, high: def.high, turn, salt, at: def.at, def };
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

/** O chao de cada coluna do chunk, em voxels do mundo, com uma coluna de margem de cada lado. */
export interface Terrain { top: Int32Array; water: Int32Array }

/** Ate onde a escada da porta desce, em metros, e a sua inclinacao. */
export const APRON = 4.5, TREAD = 0.3, RISE = 0.17;

export function raise(c: Canvas, s: number, b: Building, land: Terrain): void {
  const { size } = c, { def } = b, half = b.half + (def?.door ? APRON : 0);
  const lo = (center: number, at: number) => Math.max(0, Math.floor((center - half) * s) - at);
  const hi = (center: number, at: number) => Math.min(size - 1, Math.ceil((center + half) * s) - at);
  const ax = lo(b.x, c.x0), bx = hi(b.x, c.x0), az = lo(b.z, c.z0), bz = hi(b.z, c.z0);
  if (ax > bx || az > bz) return;
  const v: Voxel = { x: 0, y: 0, z: 0, wx: 0, wy: 0, wz: 0, salt: b.salt };
  const base = Math.round(b.y * s), ox = Math.round(b.x * s), oz = Math.round(b.z * s), a = b.turn * (Math.PI / 2), cos = Math.round(Math.cos(a) * 1e9) / 1e9, sin = Math.round(Math.sin(a) * 1e9) / 1e9;
  const low = base + Math.floor(b.low * s), ay = Math.max(0, low - c.y0), by = Math.min(size - 1, base + Math.ceil(b.high * s) - c.y0);
  for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) {
    const wx = x + c.x0, wz = z + c.z0, px = (wx - ox + 0.5) / s, pz = (wz - oz + 0.5) / s, column = z * size + x;
    v.x = px * cos + pz * sin; v.z = pz * cos - px * sin; v.wx = wx; v.wz = wz;
    const near = Math.abs(v.x) < b.half + 0.1 && Math.abs(v.z) < b.half + 0.1;
    if (def) {
      const k = (z + 1) * (size + 2) + x + 1, top = land.top[k], foot = def.foot ? footDistance(def, v.x, v.z) : 1;
      if (near && def.yard && foot > 0 && land.water[k] <= top) {
        const from = Math.max(0, top + 1 + Math.floor(YARD_LOW * s) - c.y0), to = Math.min(size - 1, top + 1 + Math.ceil(YARD_HIGH * s) - c.y0);
        for (let y = from; y <= to; y++) {
          v.wy = y + c.y0; v.y = (v.wy - top - 1 + 0.5) / s;
          const id = def.yard(v);
          if (id !== KEEP) c.blocks[y * size * size + column] = id;
        }
      }
      if (top < base - 1 && top + 1 < c.y0 + size && base > c.y0) underpin(c, s, b, def, v, foot, near, top, base, low, column);
    }
    if (near) for (let y = ay; y <= by; y++) {
      v.wy = y + c.y0; v.y = (v.wy - base + 0.5) / s;
      const id = b.at(v);
      if (id !== KEEP) c.blocks[y * size * size + column] = id;
    }
  }
}

/** Onde o chao fica abaixo do piso: o alicerce ate ele, os pes que se esticam, ou a escada da porta. */
function underpin(c: Canvas, s: number, b: Building, def: StructureDef, v: Voxel, foot: number, near: boolean, top: number, base: number, low: number, column: number): void {
  const { size } = c, from = Math.max(0, top + 1 - c.y0), to = Math.min(size - 1, base - 1 - c.y0);
  if (foot > 0) {
    let leg = false;
    if (near) for (const y of [0.5 / s, -0.5 / s]) {
      v.y = y; v.wy = base + (y > 0 ? 0 : -1);
      const id = b.at(v);
      if (id >= 0) leg = true;
    }
    if (!leg) {
      if (!def.door) return;
      const out = v.z - def.door[1];
      if (Math.abs(v.x - def.door[0]) > 0.8 || out < -0.3 || out > APRON) return;
      const tread = base - Math.max(1, Math.round((Math.floor(Math.max(0, out) / TREAD) + 1) * RISE * s));
      for (let y = from; y <= Math.min(to, tread - c.y0); y++) {
        v.wy = y + c.y0; v.y = (v.wy - base + 0.5) / s;
        c.blocks[y * size * size + column] = v.wy >= tread - 1 ? paving(v) : (def.base ?? rubble)(v);
      }
      return;
    }
  }
  for (let y = from; y <= to; y++) {
    v.wy = y + c.y0; v.y = (v.wy - base + 0.5) / s;
    if (v.wy >= low && near && b.at(v) !== KEEP) continue;
    let id: number = KEEP;
    if (def.base) id = def.base(v);
    else if (foot > 0) for (const at of [0.5 / s, -0.5 / s]) { v.y = at; if ((id = b.at(v)) >= 0) break; }
    c.blocks[y * size * size + column] = id >= 0 ? id : rubble(v);
  }
}
