import type { Column } from './shape';
import { COATS, Plan } from './plan';
import { TONE as T } from './palette';
import { Dice } from './noise';

/** Objetos medios: arbustos, pedras, troncos caidos e tocos. */
export const PROP_CELL = 2.3;
export const PROP_REACH = 2;

export function growProp(s: number, d: Dice, c: Column, x: number, z: number, groundAt: (x: number, z: number) => number): Plan | null {
  const b = c.biome, y = c.ground, p = new Plan(s);
  const bush = b.garden * 0.3 + b.forest * 0.26 + b.meadow * 0.2, stone = 0.05 + b.rocky * 0.5 + b.garden * 0.06, log = b.forest * 0.07 + b.garden * 0.03;
  let roll = d.next();
  if ((roll -= bush) < 0) {
    const leaf = d.next() < b.garden * 0.45 ? d.pick([COATS.orange, COATS.maple, COATS.gold]) : d.pick([COATS.green, COATS.lime, COATS.green, COATS.pine]);
    const r = d.range(0.35, 0.75);
    for (let i = 0; i < 4; i++) {
      const w = r * d.range(0.55, 0.9), px = x + d.range(-0.6, 0.6) * r, pz = z + d.range(-0.6, 0.6) * r;
      p.tuft(px, groundAt(px, pz) + w * 0.5, pz, w, w * 0.8, w, leaf, 0.11);
    }
    return p;
  }
  if ((roll -= stone) < 0) {
    const r = d.range(0.2, 0.6) * (1 + b.rocky * 1.2), n = 1 + Math.floor(d.next() * 3);
    for (let i = 0; i < n; i++) {
      const w = r * (i ? d.range(0.35, 0.6) : 1), px = x + (i ? d.range(-1.4, 1.4) * r : 0), pz = z + (i ? d.range(-1.4, 1.4) * r : 0);
      p.tuft(px, groundAt(px, pz) + w * 0.2, pz, w * d.range(0.9, 1.25), w * d.range(0.6, 0.9), w, i ? COATS.boulder : COATS.stone, 0.18, 0.25);
    }
    return p;
  }
  if ((roll -= log) < 0) {
    if (d.chance(0.4)) {
      p.capsule(x, y - 0.3, z, x, y + d.range(0.25, 0.5), z, 0.26, 0.22, COATS.barkBrown);
      for (let i = 0; i < 4; i++) { const a = i * 1.6 + d.next(); p.capsule(x, y + 0.12, z, x + Math.cos(a) * 0.55, y - 0.15, z + Math.sin(a) * 0.55, 0.12, 0.06, COATS.barkBrown); }
    } else {
      const a = d.next() * 6.28, l = d.range(0.7, 1.2), r = d.range(0.14, 0.22), dx = Math.cos(a) * l, dz = Math.sin(a) * l;
      p.capsule(x - dx, groundAt(x - dx, z - dz) + r * 0.7, z - dz, x + dx, groundAt(x + dx, z + dz) + r * 0.7, z + dz, r, r * 0.8, COATS.barkBrown);
      p.tuft(x + dx * 0.3, groundAt(x, z) + r * 1.6, z + dz * 0.3, 0.3, 0.09, 0.22, { tones: [T.mossDeep, T.mossBright], core: T.mossDeep }, 0.08, 0.6);
    }
    return p;
  }
  return null;
}

/** Um voxel solto de planta: deslocamento a partir do voxel de ar logo acima do chao. */
export type Speck = [dx: number, dy: number, dz: number, id: number];

export const SPROUT_CELL = 0.55;
/** Alcance de uma planta pequena, em voxels, para os lados. */
export const sproutReach = (s: number) => Math.ceil(0.42 * s) + 1;

/** Planta pequena da celula, ou `null`: flores, samambaias, cogumelos, junco e nenufares. */
export function growSprout(s: number, d: Dice, c: Column, patch: number, hue: number): { specks: Speck[]; floats: boolean } | null {
  const b = c.biome, out: Speck[] = [], vox = (m: number) => Math.max(1, Math.round(m * s));
  if (c.flow > 0) return null;
  if (c.water > -Infinity) {
    if (c.shore > 0.93) {
      if (!d.chance(0.6)) return null;
      reeds(out, d, vox, 5);
      return { specks: out, floats: false };
    }
    if (c.shore < 0.45 || patch < 0.45 || !d.chance(0.55)) return null;
    const r = d.range(0.11, 0.24) * s, gap = d.next() * 6.28, id = d.chance(0.6) ? T.lilyDark : T.lilyLight, n = Math.ceil(r);
    for (let dx = -n; dx <= n; dx++) for (let dz = -n; dz <= n; dz++) {
      if (dx * dx + dz * dz > r * r) continue;
      const turn = Math.abs(((Math.atan2(dz, dx) - gap + 9.42) % 6.28) - 3.14);
      if (turn < 0.3) continue;
      out.push([dx, 0, dz, dx * dx + dz * dz > (r - 1) ** 2 ? T.lilyLight : id]);
    }
    if (d.chance(0.3)) bloom(out, 0, 1, 0, d.pick([T.flowerPink, T.flowerWhite]), T.flowerYellow);
    return { specks: out, floats: true };
  }
  if (c.path > 0.25 || c.rock > 0.6 || c.site > 0.97) return null;
  if (c.shore < 1.12 && d.chance(0.35)) { reeds(out, d, vox, 4); return { specks: out, floats: false }; }

  const flowers = (b.meadow * 0.75 + b.garden * 0.5 + b.forest * 0.12) * (patch > 0.52 ? 1 : 0.08);
  const ferns = (b.forest * 0.4 + b.garden * 0.22) * (patch < 0.45 ? 1 : 0.2);
  let roll = d.next();
  if ((roll -= flowers) < 0) {
    // Cada canteiro tem a sua cor, com uma ou outra intrusa.
    const beds = [T.flowerRed, T.flowerBlue, T.flowerYellow, T.flowerWhite, T.flowerPink, T.flowerPurple, T.flowerRed];
    const color = d.chance(0.12) ? d.pick(beds) : beds[Math.floor(hue * beds.length) % beds.length];
    const n = 1 + Math.floor(d.next() * 3);
    for (let i = 0; i < n; i++) {
      const dx = Math.round(d.range(-0.16, 0.16) * s), dz = Math.round(d.range(-0.16, 0.16) * s), h = vox(d.range(0.12, 0.36));
      for (let y = 0; y < h; y++) out.push([dx, y, dz, T.stem]);
      if (h > 4) out.push([dx + 1, h >> 1, dz, T.fernLight], [dx - 1, (h >> 1) - 1, dz, T.fernLight]);
      bloom(out, dx, h, dz, color, color === T.flowerYellow ? T.litterOrange : T.flowerYellow);
    }
    return { specks: out, floats: false };
  }
  if ((roll -= ferns) < 0) {
    const n = 6 + Math.floor(d.next() * 3), turn = d.next() * 6.28, l = d.range(0.2, 0.38) * s;
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * 6.28, steps = Math.ceil(l);
      for (let k = 0; k <= steps; k++) {
        const t = k / steps, x = Math.round(Math.cos(a) * l * t), z = Math.round(Math.sin(a) * l * t), y = Math.round(l * 1.5 * t * (1 - 0.62 * t));
        const id = t > 0.55 ? T.fernLight : T.fernDark;
        out.push([x, y, z, id]);
        if (k % 2 && t > 0.2 && t < 0.9) {
          const px = Math.round(-Math.sin(a)), pz = Math.round(Math.cos(a));
          out.push([x + px, y, z + pz, id], [x - px, y, z - pz, id]);
        }
      }
    }
    return { specks: out, floats: false };
  }
  if ((roll -= b.forest * 0.03 + b.garden * 0.015) < 0) {
    const n = 1 + Math.floor(d.next() * 3), cap = d.pick([T.capRed, T.capBrown]);
    for (let i = 0; i < n; i++) {
      const dx = Math.round(d.range(-0.14, 0.14) * s), dz = Math.round(d.range(-0.14, 0.14) * s), h = vox(d.range(0.06, 0.16));
      for (let y = 0; y < h; y++) out.push([dx, y, dz, T.capStem]);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) out.push([dx + ox, h, dz + oz, ox && oz && cap === T.capRed ? T.capStem : cap]);
      out.push([dx, h + 1, dz, cap]);
    }
    return { specks: out, floats: false };
  }
  return null;
}

function bloom(out: Speck[], x: number, y: number, z: number, petal: number, heart: number): void {
  out.push([x, y, z, heart], [x + 1, y, z, petal], [x - 1, y, z, petal], [x, y, z + 1, petal], [x, y, z - 1, petal], [x, y + 1, z, petal]);
}

function reeds(out: Speck[], d: Dice, vox: (m: number) => number, most: number): void {
  const n = 2 + Math.floor(d.next() * most), spread = vox(0.14);
  for (let i = 0; i < n; i++) {
    const dx = Math.round(d.range(-1, 1) * spread), dz = Math.round(d.range(-1, 1) * spread), h = vox(d.range(0.35, 0.8));
    for (let y = 0; y < h; y++) out.push([dx, y, dz, y > h - vox(0.1) && i % 2 ? T.reedTip : T.reed]);
  }
}
