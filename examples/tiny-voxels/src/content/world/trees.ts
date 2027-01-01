import type { Column } from './shape';
import { BIOMES, BIOME_COUNT, treesOf } from './biomes';
import { COATS, Plan, type Coat } from './plan';
import { Dice, lerp } from './noise';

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
const conifer = (leaf: Coat): Grow => (p, d, x, y, z, scale) => {
  const h = d.range(7, 9.5) * scale, r = 0.24 * scale;
  p.capsule(x, y - 0.5, z, x, y + h * 0.95, z, r, 0.05, COATS.barkBrown);
  roots(p, d, x, y, z, r, COATS.barkBrown);
  const tiers = Math.round(h * 1.15), wide = h * d.range(0.21, 0.26);
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1), reach = wide * (1 - t) ** 0.85 + 0.18, by = y + h * (0.2 + 0.78 * t);
    const n = Math.max(3, Math.round(reach * 3.6)), turn = d.next() * TAU;
    for (let k = 0; k < n; k++) {
      const a = turn + (k / n) * TAU, l = reach * d.range(0.5, 0.72), w = Math.max(0.24, reach * 0.42);
      p.tuft(x + Math.cos(a) * l, by - l * 0.3, z + Math.sin(a) * l, w, Math.max(0.2, w * 0.5), w, leaf, 0.11);
    }
  }
  p.tuft(x, y + h, z, 0.22, 0.55, 0.22, leaf, 0.1);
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

/** Acacia: poucos galhos que abrem em V e copas finas, todas quase na mesma altura. `n` galhos. */
const acacia = (branches: number, wide: number): Grow => (p, d, x, y, z, scale) => {
  const h = d.range(3.6, 5) * scale, r = 0.17 * scale + 0.03, turn = d.next() * TAU;
  const at = trunk(p, d, x, y, z, h * 0.55, r, d.range(0.05, 0.22), COATS.barkWarm), [fx, fy, fz, fr] = at(1);
  roots(p, d, x, y, z, r * 0.8, COATS.barkWarm);
  for (let i = 0; i < branches; i++) {
    const a = turn + (i / branches) * TAU + d.range(-0.35, 0.35), out = branches === 1 ? 0.2 : scale * d.range(1.2, 1.9) * wide, top = y + h * d.range(0.9, 1.06);
    const mx = fx + Math.cos(a) * out * 0.55, my = lerp(fy, top, 0.5), mz = fz + Math.sin(a) * out * 0.55, ex = fx + Math.cos(a) * out, ez = fz + Math.sin(a) * out;
    p.capsule(fx, fy, fz, mx, my, mz, fr * 0.95, fr * 0.7, COATS.barkWarm).capsule(mx, my, mz, ex, top, ez, fr * 0.7, fr * 0.35, COATS.barkWarm);
    const w = scale * d.range(1.35, 1.9) * wide;
    p.tuft(ex, top + 0.16 * scale, ez, w, 0.34 * scale, w, COATS.acacia, 0.13);
    // Um andar menor, um pouco acima.
    if (d.chance(0.6)) p.tuft(ex + d.range(-0.4, 0.4) * w, top + 0.5 * scale, ez + d.range(-0.4, 0.4) * w, w * 0.6, 0.24 * scale, w * 0.6, COATS.acacia, 0.13);
    for (let k = 0; k < 3; k++) {
      const b = a + (k - 1) * 1.1, l = w * 0.6;
      p.capsule(mx, my, mz, ex + Math.cos(b) * l, top + 0.1 * scale, ez + Math.sin(b) * l, fr * 0.4, fr * 0.2, COATS.barkWarm);
    }
  }
};

/** Arvore seca: so galhos. */
const deadwood: Grow = (p, d, x, y, z, scale) => {
  const h = d.range(2.4, 4) * scale, at = trunk(p, d, x, y, z, h, 0.16 * scale + 0.03, d.range(0.05, 0.25), COATS.barkDry);
  for (let i = 0; i < 6; i++) {
    const [bx, by, bz, br] = at(0.4 + i * 0.1), a = i * GOLDEN + d.next(), l = scale * d.range(0.6, 1.3), up = l * d.range(0.4, 0.9);
    const mx = bx + Math.cos(a) * l * 0.6, my = by + up * 0.4, mz = bz + Math.sin(a) * l * 0.6;
    p.capsule(bx, by, bz, mx, my, mz, br * 0.6, br * 0.4, COATS.barkDry).capsule(mx, my, mz, bx + Math.cos(a + 0.4) * l, by + up, bz + Math.sin(a + 0.4) * l, br * 0.4, 0.03, COATS.barkDry);
  }
};

/** Palmeira: tronco curvo com aneis e folhas que saem do topo, sobem e pendem. */
const palm: Grow = (p, d, x, y, z, scale) => {
  const h = d.range(4.2, 6.6) * scale, r = 0.13 * scale + 0.03, at = trunk(p, d, x, y, z, h, r, d.range(0.08, 0.3), COATS.barkPalm), [tx, ty, tz] = at(1);
  p.tuft(x, y + 0.05, z, r * 2.1, r * 1.6, r * 2.1, COATS.barkPalm, 0.1, 0.3);
  const n = 9 + Math.floor(d.next() * 3), turn = d.next() * TAU;
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU + d.range(-0.15, 0.15), l = scale * d.range(1.9, 2.5), lift = (i % 2 ? 0.85 : 0.35) * scale, cx = Math.cos(a), cz = Math.sin(a);
    let px = tx, py = ty, pz = tz;
    for (let k = 1; k <= 7; k++) {
      const t = k / 7, qx = tx + cx * l * t, qy = ty + lift * Math.sin(t * 2.1) - 1.5 * scale * t * t * t, qz = tz + cz * l * t, w = scale * 0.46 * Math.sin(Math.PI * Math.min(0.95, t * 0.8 + 0.15));
      p.capsule(px, py, pz, qx, qy, qz, 0.05, 0.035, COATS.palm);
      // Os foliolos: abrem para os lados e caem um pouco.
      for (const side of [-1, 1]) p.capsule(qx, qy, qz, qx - cz * side * w + cx * 0.14, qy - w * 0.4, qz + cx * side * w + cz * 0.14, 0.06, 0.04, COATS.palm);
      px = qx; py = qy; pz = qz;
    }
  }
  p.tuft(tx, ty + 0.05, tz, 0.24 * scale, 0.22 * scale, 0.24 * scale, COATS.palm, 0.08);
  for (let i = 0; i < 4; i++) { const a = turn + i * 1.6; p.tuft(tx + Math.cos(a) * 0.2, ty - 0.16, tz + Math.sin(a) * 0.2, 0.11, 0.12, 0.11, COATS.barkBrown, 0.1, 0.1); }
};

/** Mangue: o tronco comeca no ar, em cima de raizes em arco, e da copa pendem cipos. */
const mangrove: Grow = (p, d, x, y, z, scale) => {
  const stand = d.range(0.9, 1.5) * scale, h = d.range(3, 4.4) * scale, r = 0.16 * scale + 0.04, turn = d.next() * TAU, foot = y + stand, bark = COATS.barkSwamp;
  const n = 6 + Math.floor(d.next() * 4);
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU + d.range(-0.25, 0.25), out = d.range(0.8, 1.6) * scale, cx = Math.cos(a), cz = Math.sin(a), k = r * d.range(0.34, 0.5);
    p.capsule(x, foot + d.range(0, 0.35) * scale, z, x + cx * out * 0.55, foot - stand * 0.18, z + cz * out * 0.55, k * 1.4, k, bark)
      .capsule(x + cx * out * 0.55, foot - stand * 0.18, z + cz * out * 0.55, x + cx * out * 0.92, y + stand * 0.3, z + cz * out * 0.92, k, k * 0.85, bark)
      .capsule(x + cx * out * 0.92, y + stand * 0.3, z + cz * out * 0.92, x + cx * out, y - 0.9, z + cz * out, k * 0.85, k * 0.6, bark);
  }
  const at = trunk(p, d, x, foot + 0.4, z, h, r, d.range(0.05, 0.2), bark), crown: [number, number, number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const t = 0.5 + i * 0.1, [bx, by, bz, br] = at(t), a = turn + i * GOLDEN, l = scale * d.range(1.2, 2), ex = bx + Math.cos(a) * l, ey = by + l * 0.42, ez = bz + Math.sin(a) * l, w = scale * d.range(0.9, 1.3);
    p.capsule(bx, by, bz, ex, ey, ez, br * 0.6, br * 0.25, bark).tuft(ex, ey + 0.15, ez, w, w * 0.55, w, COATS.mangrove);
    crown.push([ex, ey, ez, w]);
  }
  const [tx, ty, tz] = at(1), w = 1.25 * scale;
  p.tuft(tx, ty + 0.35, tz, w, w * 0.55, w, COATS.mangrove);
  crown.push([tx, ty + 0.3, tz, w]);
  for (const [cx, cy, cz, cw] of crown) for (let k = 0; k < 3; k++) {
    const a = d.next() * TAU, off = cw * d.range(0.35, 0.8), l = d.range(0.7, 2) * scale, vx = cx + Math.cos(a) * off, vz = cz + Math.sin(a) * off;
    p.capsule(vx, cy, vz, vx + d.range(-0.1, 0.1), Math.max(y + 0.5, cy - l), vz + d.range(-0.1, 0.1), 0.05, 0.03, COATS.vine);
  }
};

/** Cerejeira chorona: a copa comum, com ramos de flor que descem ate perto do chao. */
const weeping: Grow = (p, d, x, y, z, scale) => {
  const h = d.range(3.2, 4.4) * scale, r = 0.13 + h * 0.05, at = trunk(p, d, x, y, z, h, r, d.range(0.05, 0.2), COATS.barkGrey), turn = d.next() * TAU;
  roots(p, d, x, y, z, r, COATS.barkGrey);
  const [tx, ty, tz] = at(1), w = 1.3 * scale;
  p.tuft(tx, ty + 0.4 * scale, tz, w, w * 0.6, w, COATS.petal);
  for (let i = 0; i < 9; i++) {
    const [bx, by, bz, br] = at(0.6 + 0.045 * i), a = turn + i * GOLDEN, l = scale * d.range(1.4, 2.4), ex = bx + Math.cos(a) * l, ey = by + l * 0.4, ez = bz + Math.sin(a) * l, q = scale * d.range(0.55, 0.8);
    p.capsule(bx, by, bz, ex, ey, ez, br * 0.5, br * 0.2, COATS.barkGrey).tuft(ex, ey, ez, q, q * 0.65, q, COATS.petal);
    for (let k = 0; k < 4; k++) {
      const b = a + (k - 1.5) * 0.7, o = q * d.range(0.5, 0.9), sx = ex + Math.cos(b) * o, sz = ez + Math.sin(b) * o, down = Math.max(y + d.range(0.5, 1.3), ey - scale * d.range(1.2, 2.6));
      p.capsule(sx, ey, sz, sx + Math.cos(b) * 0.2, down, sz + Math.sin(b) * 0.2, 0.09 * scale, 0.04, COATS.petal);
    }
  }
};

/** Cipreste: uma coluna fina de folha fechada. */
const cypress: Grow = (p, d, x, y, z, scale) => {
  const h = d.range(5, 8) * scale, w = d.range(0.55, 0.75) * scale;
  p.capsule(x, y - 0.4, z, x, y + h * 0.9, z, 0.14 * scale, 0.05, COATS.barkBrown);
  for (let i = 0; i < 9; i++) {
    const t = i / 8, q = w * Math.sin(Math.PI * (0.2 + 0.74 * t)) + 0.1;
    p.tuft(x + d.range(-0.06, 0.06), y + h * (0.12 + 0.85 * t), z + d.range(-0.06, 0.06), q, h * 0.09, q, COATS.cypress, 0.12, 0.6);
  }
};

/** Agulhas de gelo: uma alta no meio e as outras inclinadas para fora. */
const spire: Grow = (p, d, x, y, z, scale) => {
  const n = 5 + Math.floor(d.next() * 4), turn = d.next() * TAU, h = d.range(3.2, 6) * scale;
  p.capsule(x, y - 0.6, z, x + d.range(-0.3, 0.3), y + h, z + d.range(-0.3, 0.3), 0.5 * scale, 0.05, COATS.ice);
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU, o = d.range(0.45, 1) * scale, l = h * d.range(0.25, 0.65), lean = l * d.range(0.12, 0.35);
    p.capsule(x + Math.cos(a) * o, y - 0.5, z + Math.sin(a) * o, x + Math.cos(a) * (o + lean), y + l, z + Math.sin(a) * (o + lean), 0.3 * scale, 0.04, COATS.ice);
  }
  p.tuft(x, y + 0.05, z, 1.3 * scale, 0.35 * scale, 1.3 * scale, COATS.snow, 0.2, 0.3);
};

export const SPECIES = {
  maple: broad(COATS.maple, COATS.barkBrown), orange: broad(COATS.orange, COATS.barkWarm, 0.8),
  oak: broad(COATS.green, COATS.barkBrown), linden: broad(COATS.lime, COATS.barkWarm, 0.66, 1.2),
  cherry: broad(COATS.petal, COATS.barkGrey, 0.7), slate, pine: conifer(COATS.pine), birch,
  golden: broad(COATS.gold, COATS.barkBirch, 0.85, 1.25), weeping, cypress,
  acacia: acacia(3, 1), umbrella: acacia(1, 1.5), deadwood, palm, mangrove, snowPine: conifer(COATS.snowPine), spire
};
export type Species = keyof typeof SPECIES;

export const TREE_CELL = 4.6;
/** Ate onde uma copa vai a partir do pe, em metros. */
export const TREE_REACH = 6;

export function treeChance(c: Column): number {
  let sum = 0;
  for (let i = 0; i < BIOME_COUNT; i++) if (c.biome[i] > 0) sum += c.biome[i] * treesOf(BIOMES[i], c);
  return sum;
}

/** Monta a arvore plantada em `(x, y, z)`, em metros. */
export function growTree(s: number, d: Dice, c: Column, x: number, y: number, z: number): Plan {
  const names = Object.keys(SPECIES) as Species[];
  // Um bioma sem arvores neste ponto, como o deserto longe da agua, nao empresta as dele aos vizinhos.
  // A potencia segura cada especie no lado dela da divisa.
  const share = BIOMES.map((b, i) => (treesOf(b, c) > 0 ? c.biome[i] ** 2.5 : 0));
  const weight = (n: Species) => share.reduce((sum, w, i) => sum + (w && w * (BIOMES[i].trees.mix[n] ?? 0)), 0);
  let roll = d.next() * names.reduce((sum, n) => sum + weight(n), 0);
  let name = names[0];
  for (const n of names) { const w = weight(n); if (w === 0) continue; name = n; roll -= w; if (roll <= 0) break; }
  const plan = new Plan(s);
  // Uma em cada cinco e muda: mistura de idades, como em mata de verdade.
  SPECIES[name](plan, d, x, y, z, d.chance(0.2) ? d.range(0.5, 0.7) : d.range(0.85, 1.25));
  return plan;
}
