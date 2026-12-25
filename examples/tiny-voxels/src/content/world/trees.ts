import type { Biome } from './shape';
import { COATS, Plan, type Coat } from './plan';
import { Dice } from './noise';

type Grow = (p: Plan, d: Dice, x: number, y: number, z: number, scale: number) => void;

const TAU = Math.PI * 2;
/** Angulo de ouro: espalha galhos em volta do tronco sem que dois saiam juntos. */
const GOLDEN = 2.399963;

/** Raizes que saem do tronco e mergulham na terra. */
function roots(p: Plan, d: Dice, x: number, y: number, z: number, r: number, bark: Coat): void {
  const n = 4 + Math.floor(d.next() * 3), turn = d.next() * TAU;
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU + d.range(-0.3, 0.3), reach = r * d.range(2.4, 4);
    const kx = x + Math.cos(a) * reach * 0.5, kz = z + Math.sin(a) * reach * 0.5;
    p.capsule(x, y + r * 1.7, z, kx, y + r * 0.45, kz, r * 0.62, r * 0.42, bark);
    p.capsule(kx, y + r * 0.45, kz, x + Math.cos(a) * reach, y - 0.25, z + Math.sin(a) * reach, r * 0.42, r * 0.2, bark);
  }
}

/** Tronco torto que afina; devolve o ponto e o raio em cada fracao da altura. */
function trunk(p: Plan, d: Dice, x: number, y: number, z: number, h: number, r: number, lean: number, bark: Coat) {
  const n = 5, a = d.next() * TAU, pts: [number, number, number, number][] = [[x, y - 0.5, z, r * 1.25]];
  for (let i = 1; i <= n; i++) {
    const t = i / n, off = lean * h * t * t;
    pts.push([x + Math.cos(a) * off + d.range(-0.1, 0.1) * r * 3, y + h * t, z + Math.sin(a) * off + d.range(-0.1, 0.1) * r * 3, r * (1 - 0.62 * t)]);
  }
  for (let i = 0; i < n; i++) {
    const [ax, ay, az, ar] = pts[i], [bx, by, bz, br] = pts[i + 1];
    p.capsule(ax, ay, az, bx, by, bz, ar, br, bark);
  }
  return (t: number): [number, number, number, number] => {
    const f = Math.min(n - 1e-6, 1 + t * (n - 1)), i = Math.floor(f), k = f - i, a_ = pts[i], b_ = pts[i + 1];
    return [a_[0] + (b_[0] - a_[0]) * k, a_[1] + (b_[1] - a_[1]) * k, a_[2] + (b_[2] - a_[2]) * k, a_[3] + (b_[3] - a_[3]) * k];
  };
}

/** Copa larga: galhos que abrem, cada um com a sua nuvem de folhas. */
function broad(leaf: Coat, bark: Coat, flat = 0.72, tall = 1): Grow {
  return (p, d, x, y, z, scale) => {
    const h = d.range(3, 4.6) * scale * tall, r = 0.13 + h * 0.055;
    const at = trunk(p, d, x, y, z, h, r, d.range(0, 0.16), bark);
    roots(p, d, x, y, z, r, bark);
    const n = 6 + Math.floor(d.next() * 3), turn = d.next() * TAU;
    for (let i = 0; i < n; i++) {
      const t = 0.45 + 0.5 * (i / (n - 1)), [bx, by, bz, br] = at(t), a = turn + i * GOLDEN;
      const len = scale * d.range(1.5, 2.3) * (1.15 - 0.45 * t), rise = len * d.range(0.35, 0.8);
      const ex = bx + Math.cos(a) * len, ey = by + rise, ez = bz + Math.sin(a) * len;
      const mx = bx + Math.cos(a) * len * 0.5, my = by + rise * 0.3, mz = bz + Math.sin(a) * len * 0.5;
      p.capsule(bx, by, bz, mx, my, mz, br * 0.62, br * 0.45, bark).capsule(mx, my, mz, ex, ey, ez, br * 0.45, br * 0.22, bark);
      const q = scale * d.range(0.85, 1.2);
      p.tuft(ex, ey + 0.25, ez, q, q * flat, q, leaf);
      for (let k = 0; k < 2; k++) {
        const b = a + (k ? 1 : -1) * d.range(0.6, 1.1), l = scale * d.range(0.7, 1.05), w = q * d.range(0.6, 0.85);
        const sx = mx + Math.cos(b) * l, sy = my + l * d.range(0.4, 0.9), sz = mz + Math.sin(b) * l;
        p.capsule(mx, my, mz, sx, sy, sz, br * 0.3, br * 0.14, bark);
        p.tuft(sx, sy + 0.15, sz, w, w * flat, w, leaf);
      }
    }
    const [tx, ty, tz] = at(1);
    for (let k = 0; k < 3; k++) {
      const w = scale * d.range(0.9, 1.25);
      p.tuft(tx + d.range(-0.7, 0.7) * scale, ty + d.range(0.6, 1.2) * scale, tz + d.range(-0.7, 0.7) * scale, w, w * flat, w, leaf);
    }
  };
}

/** Tronco claro repartido e copa em bandejas. */
const slate: Grow = (p, d, x, y, z, scale) => {
  const n = 2 + Math.floor(d.next() * 2), turn = d.next() * TAU;
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU, h = scale * d.range(5, 7), r = 0.2 * scale;
    const ex = x + Math.cos(a) * h * 0.24, ez = z + Math.sin(a) * h * 0.24, kx = x + Math.cos(a) * h * 0.12, kz = z + Math.sin(a) * h * 0.12;
    p.capsule(x, y - 0.4, z, kx, y + h * 0.35, kz, r * 1.3, r * 0.85, COATS.barkGrey).capsule(kx, y + h * 0.35, kz, ex, y + h, ez, r * 0.85, r * 0.4, COATS.barkGrey);
    for (let k = 0; k < 6; k++) {
      const b = turn + k * GOLDEN + i, l = scale * d.range(0.9, 1.9), by = y + h * d.range(0.62, 0.95), w = scale * d.range(0.9, 1.35);
      const sx = ex + Math.cos(b) * l, sz = ez + Math.sin(b) * l;
      p.capsule(ex, by - 0.4 * scale, ez, sx, by + 0.2, sz, r * 0.4, r * 0.18, COATS.barkGrey);
      p.tuft(sx, by + 0.35, sz, w, w * 0.45, w, COATS.slate);
    }
    p.tuft(ex, y + h + 0.3, ez, scale * 1.3, scale * 0.65, scale * 1.3, COATS.slate);
  }
  roots(p, d, x, y, z, 0.24 * scale, COATS.barkGrey);
};

/** Pinheiro: saias de galhos caidos, cada vez menores. */
const pine: Grow = (p, d, x, y, z, scale) => {
  const h = d.range(7, 9.5) * scale, r = 0.24 * scale;
  p.capsule(x, y - 0.5, z, x, y + h * 0.95, z, r, 0.05, COATS.barkBrown);
  roots(p, d, x, y, z, r, COATS.barkBrown);
  const tiers = Math.round(h * 1.15), wide = h * d.range(0.21, 0.26);
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), reach = wide * (1 - t) ** 0.85 + 0.18, by = y + h * (0.2 + 0.78 * t);
    const n = Math.max(3, Math.round(reach * 3.6)), turn = d.next() * TAU;
    for (let k = 0; k < n; k++) {
      const a = turn + (k / n) * TAU, l = reach * d.range(0.5, 0.72), w = Math.max(0.24, reach * 0.42);
      p.tuft(x + Math.cos(a) * l, by - l * 0.3, z + Math.sin(a) * l, w, Math.max(0.2, w * 0.5), w, COATS.pine, 0.11);
    }
  }
  p.tuft(x, y + h, z, 0.22, 0.55, 0.22, COATS.pine, 0.1);
};

/** Betula: fina, clara, com tufos pequenos ao longo do tronco. */
const birch: Grow = (p, d, x, y, z, scale) => {
  const h = d.range(5.5, 8) * scale, r = 0.13 * scale;
  const at = trunk(p, d, x, y, z, h, r, d.range(0, 0.08), COATS.barkBirch);
  const n = 14;
  for (let i = 0; i < n; i++) {
    const t = 0.35 + 0.65 * (i / (n - 1)), [bx, by, bz] = at(t), a = i * GOLDEN;
    const l = scale * d.range(0.5, 1.1) * (1.35 - t), w = scale * d.range(0.5, 0.8) * (1.4 - 0.6 * t);
    p.capsule(bx, by, bz, bx + Math.cos(a) * l, by + l * 0.6, bz + Math.sin(a) * l, 0.05, 0.03, COATS.barkBirch);
    p.tuft(bx + Math.cos(a) * l, by + l * 0.7, bz + Math.sin(a) * l, w, w * 0.8, w, COATS.gold, 0.12);
  }
};

const SPECIES = {
  maple: broad(COATS.maple, COATS.barkBrown), orange: broad(COATS.orange, COATS.barkWarm, 0.8),
  oak: broad(COATS.green, COATS.barkBrown), linden: broad(COATS.lime, COATS.barkWarm, 0.66, 1.2),
  cherry: broad(COATS.petal, COATS.barkGrey, 0.7), slate, pine, birch
};

/** Em cada ambiente, o peso de cada especie. */
const MIX: Record<keyof Biome, Partial<Record<keyof typeof SPECIES, number>>> = {
  garden: { maple: 3, orange: 3, oak: 2.2, linden: 1.4, slate: 1.6, birch: 0.8, cherry: 0.5 },
  forest: { oak: 4, linden: 2, pine: 3, birch: 0.7, maple: 0.3 },
  meadow: { oak: 3, linden: 2, birch: 1.2, cherry: 0.6 },
  rocky: { pine: 4, slate: 1.5, birch: 0.8 }
};

export const TREE_CELL = 4.6;
/** Ate onde uma copa vai a partir do pe, em metros. */
export const TREE_REACH = 6;

export function treeChance(b: Biome): number {
  return b.garden * 0.5 + b.forest * 0.72 + b.meadow * 0.16 + b.rocky * 0.3;
}

/** Monta a arvore plantada em `(x, y, z)`, em metros. */
export function growTree(s: number, d: Dice, b: Biome, x: number, y: number, z: number): Plan {
  const names = Object.keys(SPECIES) as (keyof typeof SPECIES)[];
  const weight = (n: keyof typeof SPECIES) =>
    b.garden * (MIX.garden[n] ?? 0) + b.forest * (MIX.forest[n] ?? 0) + b.meadow * (MIX.meadow[n] ?? 0) + b.rocky * (MIX.rocky[n] ?? 0);
  let roll = d.next() * names.reduce((sum, n) => sum + weight(n), 0);
  let name = names[0];
  for (const n of names) { name = n; roll -= weight(n); if (roll <= 0) break; }
  const plan = new Plan(s);
  // Uma em cada cinco e muda: mistura de idades, como em mata de verdade.
  SPECIES[name](plan, d, x, y, z, d.chance(0.2) ? d.range(0.5, 0.7) : d.range(0.85, 1.25));
  return plan;
}
