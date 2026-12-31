import type { Column } from './shape';
import { biomeOf, blend, BIOMES, type BiomeDef } from './biomes';
import { COATS, Plan } from './plan';
import { MOVES, TONE as T } from './palette';
import { Dice, hash2, value2 } from './noise';

/** Objetos medios: arbustos, pedras, troncos caidos e tocos. */
export const PROP_CELL = 2.3;
export const PROP_REACH = 2;

interface Prop { p: Plan; d: Dice; def: BiomeDef; x: number; y: number; z: number; groundAt: (x: number, z: number) => number }

const bush = ({ p, d, def, x, z, groundAt }: Prop) => {
  const leaf = d.pick(def.bushes ?? [COATS.green]), r = d.range(0.35, 0.75);
  for (let i = 0; i < 4; i++) {
    const w = r * d.range(0.55, 0.9), px = x + d.range(-0.6, 0.6) * r, pz = z + d.range(-0.6, 0.6) * r;
    p.tuft(px, groundAt(px, pz) + w * 0.5, pz, w, w * 0.8, w, leaf, 0.11);
  }
};

const stones = (scale: number, most: number) => ({ p, d, def, x, z, groundAt }: Prop) => {
  const r = d.range(0.2, 0.6) * scale * (def.rock ? 2.2 : 1), n = 1 + Math.floor(d.next() * most), [large, small] = def.rocks ?? [COATS.stone, COATS.boulder];
  for (let i = 0; i < n; i++) {
    const w = r * (i ? d.range(0.35, 0.6) : 1), px = x + (i ? d.range(-1.4, 1.4) * r : 0), pz = z + (i ? d.range(-1.4, 1.4) * r : 0);
    p.tuft(px, groundAt(px, pz) + w * 0.2, pz, w * d.range(0.9, 1.25), w * d.range(0.6, 0.9), w, i ? small : large, 0.18, 0.25);
  }
};

/** Os objetos medios. Qual nasce em cada bioma, e quanto, esta em `biomes.ts`. */
const PROPS = {
  bush,
  stone: stones(1, 3),
  log({ p, d, x, y, z, groundAt }: Prop) {
    if (d.chance(0.4)) {
      p.capsule(x, y - 0.3, z, x, y + d.range(0.25, 0.5), z, 0.26, 0.22, COATS.barkBrown);
      for (let i = 0; i < 4; i++) { const a = i * 1.6 + d.next(); p.capsule(x, y + 0.12, z, x + Math.cos(a) * 0.55, y - 0.15, z + Math.sin(a) * 0.55, 0.12, 0.06, COATS.barkBrown); }
      return;
    }
    const a = d.next() * 6.28, l = d.range(0.7, 1.2), r = d.range(0.14, 0.22), dx = Math.cos(a) * l, dz = Math.sin(a) * l;
    p.capsule(x - dx, groundAt(x - dx, z - dz) + r * 0.7, z - dz, x + dx, groundAt(x + dx, z + dz) + r * 0.7, z + dz, r, r * 0.8, COATS.barkBrown);
    p.tuft(x + dx * 0.3, groundAt(x, z) + r * 1.6, z + dz * 0.3, 0.3, 0.09, 0.22, { tones: [T.mossDeep, T.mossBright], core: T.mossDeep }, 0.08, 0.6);
  },
  /** Pedras grandes empilhadas, no meio da savana. */
  kopje({ p, d, x, y, z }: Prop) {
    for (let i = 0, up = 0; i < 4; i++) {
      const w = d.range(0.55, 0.95) * (1 - i * 0.12), h = w * d.range(0.6, 0.8), o = 0.75 - i * 0.2;
      p.tuft(x + d.range(-o, o), y + up + h * 0.4, z + d.range(-o, o), w, h, w * d.range(0.8, 1.1), COATS.sandstone, 0.2, 0.2);
      if (i) up += h * 0.75;
    }
  },
  termites({ p, d, x, y, z }: Prop) {
    const h = d.range(0.8, 1.7);
    p.capsule(x, y - 0.2, z, x + d.range(-0.1, 0.1), y + h, z + d.range(-0.1, 0.1), h * 0.25, 0.07, COATS.termites);
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + d.next(), l = h * d.range(0.35, 0.65); p.capsule(x + Math.cos(a) * h * 0.16, y - 0.2, z + Math.sin(a) * h * 0.16, x + Math.cos(a) * h * 0.2, y + l, z + Math.sin(a) * h * 0.2, h * 0.15, 0.05, COATS.termites); }
  },
  /** Cacto de bracos. */
  cactus({ p, d, x, y, z }: Prop) {
    const h = d.range(1.5, 3), r = d.range(0.14, 0.2), n = h < 1.8 ? 0 : 1 + Math.floor(d.next() * 3), turn = d.next() * 6.28;
    p.capsule(x, y - 0.4, z, x, y + h, z, r, r * 0.85, COATS.cactus);
    for (let i = 0; i < n; i++) {
      const a = turn + i * 2.3, at = y + h * d.range(0.35, 0.6), o = r + d.range(0.25, 0.42), k = r * 0.72, ex = x + Math.cos(a) * o, ez = z + Math.sin(a) * o;
      p.capsule(x, at, z, ex, at + 0.08, ez, k, k, COATS.cactus).capsule(ex, at + 0.08, ez, ex, at + d.range(0.5, 1.1), ez, k, k * 0.85, COATS.cactus);
    }
    if (d.chance(0.4)) p.tuft(x, y + h + r * 0.8, z, 0.09, 0.07, 0.09, { tones: [T.petalDeep, T.petalMid], core: T.petalMid }, 0.08, 0.2);
  },
  /** Cactos redondos, em grupo. */
  barrel({ p, d, x, z, groundAt }: Prop) {
    for (let i = 0; i < 3; i++) {
      const r = d.range(0.13, 0.27), px = x + (i ? d.range(-0.6, 0.6) : 0), pz = z + (i ? d.range(-0.6, 0.6) : 0), y = groundAt(px, pz);
      p.tuft(px, y + r * 0.75, pz, r, r, r, COATS.cactus, 0.08, 0.1);
      if (d.chance(0.5)) p.tuft(px, y + r * 1.75, pz, 0.08, 0.06, 0.08, { tones: [T.leafAmber, T.leafGold], core: T.leafGold }, 0.08, 0.2);
    }
  },
  /** Galho seco fincado no chao. */
  snag({ p, d, x, y, z }: Prop) {
    const h = d.range(0.7, 1.5), a = d.next() * 6.28, lx = Math.cos(a) * h * 0.3, lz = Math.sin(a) * h * 0.3;
    p.capsule(x, y - 0.3, z, x + lx, y + h, z + lz, 0.09, 0.04, COATS.barkDry);
    for (let i = 0; i < 4; i++) {
      const t = 0.35 + i * 0.16, b = a + 1.3 + i * 2.2, l = h * d.range(0.3, 0.5), bx = x + lx * t, by = y + h * t, bz = z + lz * t;
      p.capsule(bx, by, bz, bx + Math.cos(b) * l, by + l * d.range(0.3, 0.9), bz + Math.sin(b) * l, 0.05, 0.025, COATS.barkDry);
    }
  },
  /** Torre de pedra em faixas, com um chapeu mais largo. */
  hoodoo({ p, d, x, y, z }: Prop) {
    const n = 4 + Math.floor(d.next() * 4), r = d.range(0.3, 0.5), coats = [COATS.clay, COATS.clayPale, COATS.clayDark];
    let up = 0;
    for (let i = 0; i < n; i++) {
      const w = i === n - 1 ? r * 1.35 : r * d.range(0.7, 1), h = d.range(0.25, 0.42);
      p.tuft(x, y + up + h * 0.5, z, w, h, w * d.range(0.9, 1.1), coats[i % 3], 0.14, 0.15);
      up += h * 1.35;
    }
  },
  /** Cristais de gelo baixos. */
  ice({ p, d, x, z, groundAt }: Prop) {
    const n = 3 + Math.floor(d.next() * 4);
    for (let i = 0; i < n; i++) {
      const a = d.next() * 6.28, o = i ? d.range(0.2, 0.6) : 0, h = d.range(0.5, 1.7) * (i ? 0.6 : 1), px = x + Math.cos(a) * o, pz = z + Math.sin(a) * o, y = groundAt(px, pz);
      p.capsule(px, y - 0.2, pz, px + Math.cos(a) * h * 0.25, y + h, pz + Math.sin(a) * h * 0.25, 0.09 + h * 0.07, 0.03, COATS.ice);
    }
  },
  /** Monte de neve. */
  drift({ p, d, x, z, groundAt }: Prop) {
    const w = d.range(0.6, 1.3);
    p.tuft(x, groundAt(x, z), z, w, w * d.range(0.25, 0.4), w * d.range(0.6, 0.9), COATS.snow, 0.25, 0.15);
  }
} satisfies Record<string, (o: Prop) => void>;
export type PropKind = keyof typeof PROPS;
const PROP_KINDS = Object.keys(PROPS) as PropKind[];

export function growProp(s: number, d: Dice, c: Column, x: number, z: number, groundAt: (x: number, z: number) => number): Plan | null {
  let roll = d.next();
  for (const kind of PROP_KINDS) {
    if ((roll -= blend(c.biome, (b) => b.props[kind] ?? 0)) >= 0) continue;
    // Dos biomas que tem isto, o que mais pesa aqui da as cores.
    const def = BIOMES.reduce((a, b, i) => ((b.props[kind] ?? 0) * c.biome[i] > (a.props[kind] ?? 0) * c.biome[BIOMES.indexOf(a)] ? b : a));
    const p = new Plan(s);
    PROPS[kind]({ p, d, def, x, y: c.ground, z, groundAt });
    return p;
  }
  return null;
}

/** Um voxel solto de planta: deslocamento a partir do voxel de ar logo acima do chao. */
export type Speck = [dx: number, dy: number, dz: number, id: number];

export const SPROUT_CELL = 0.55;
/** Alcance de uma planta pequena, em voxels, para os lados. */
export const sproutReach = (s: number) => Math.ceil(0.42 * s) + 1;

interface Sprout { x: number; z: number; salt: number; out: Speck[]; d: Dice; s: number; hue: number; vox: (m: number) => number }

/** As plantas pequenas de terra firme. A quantidade de cada uma esta em `biomes.ts`. */
const SPROUTS = {
  flowers({ out, d, s, hue, vox }: Sprout) {
    // Cada canteiro tem a sua cor, com uma ou outra intrusa.
    const beds = [T.flowerRed, T.flowerBlue, T.flowerYellow, T.flowerWhite, T.flowerPink, T.flowerPurple, T.flowerRed];
    const color = d.chance(0.12) ? d.pick(beds) : beds[Math.floor(hue * beds.length) % beds.length];
    if (MOVES) {
      // Cada flor cabe num voxel, com petalas de 1 cm: um punhado delas onde antes cabia uma.
      for (let i = 0, n = 3 + Math.floor(d.next() * 5); i < n; i++) {
        const a = i * 2.4 + d.next(), r = 0.1 * Math.sqrt(i) * s, h = vox(d.range(0.08, 0.32)), dx = Math.round(Math.cos(a) * r), dz = Math.round(Math.sin(a) * r);
        for (let y = 0; y < h; y++) out.push([dx, y, dz, T.stem]);
        out.push([dx, h, dz, d.chance(0.1) ? d.pick(beds) : color]);
      }
      return;
    }
    const n = 1 + Math.floor(d.next() * 3);
    for (let i = 0; i < n; i++) {
      const dx = Math.round(d.range(-0.16, 0.16) * s), dz = Math.round(d.range(-0.16, 0.16) * s), h = vox(d.range(0.12, 0.36));
      for (let y = 0; y < h; y++) out.push([dx, y, dz, T.stem]);
      if (h > 4) out.push([dx + 1, h >> 1, dz, T.fernLight], [dx - 1, (h >> 1) - 1, dz, T.fernLight]);
      bloom(out, dx, h, dz, color, color === T.flowerYellow ? T.litterOrange : T.flowerYellow);
    }
  },
  ferns({ out, d, s }: Sprout) {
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
  },
  mushrooms({ out, d, s, vox }: Sprout) {
    const n = 1 + Math.floor(d.next() * 3), cap = d.pick([T.capRed, T.capBrown]);
    for (let i = 0; i < n; i++) {
      const dx = Math.round(d.range(-0.14, 0.14) * s), dz = Math.round(d.range(-0.14, 0.14) * s), h = vox(d.range(0.06, 0.16));
      for (let y = 0; y < h; y++) out.push([dx, y, dz, T.capStem]);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) out.push([dx + ox, h, dz + oz, ox && oz && cap === T.capRed ? T.capStem : cap]);
      out.push([dx, h + 1, dz, cap]);
    }
  },
  reeds({ out, d, vox }: Sprout) { reeds(out, d, vox, 4); },
  /** Um tufo largo de lavanda: as fileiras se fecham. */
  lavender({ out, d, s, vox }: Sprout) {
    for (let i = 0; i < 13; i++) {
      const a = i * 2.4, r = 0.075 * Math.sqrt(i) * s, dx = Math.round(Math.cos(a) * r), dz = Math.round(Math.sin(a) * r), h = vox(d.range(0.24, 0.42)), color = d.chance(0.65) ? T.flowerLavender : T.flowerViolet;
      for (let y = 0; y < h; y++) out.push([dx, y, dz, y < h * 0.5 ? T.stem : color]);
    }
  },
  tulips({ out, d, s, x, z, salt, vox }: Sprout) {
    const colors = [T.tulipRed, T.tulipYellow, T.tulipPink, T.tulipWhite], color = colors[Math.floor(hash2(rowOf(x, z, salt).strip, 1, salt + 951) * colors.length)];
    for (let i = 0; i < 8; i++) {
      const a = i * 2.4 + d.next(), r = 0.09 * Math.sqrt(i) * s, dx = Math.round(Math.cos(a) * r), dz = Math.round(Math.sin(a) * r), h = vox(d.range(0.2, 0.32));
      for (let y = 0; y < h; y++) out.push([dx, y, dz, T.stem]);
      out.push([dx, h, dz, color]);
      if (!MOVES) out.push([dx, h + 1, dz, color]);
    }
  },
  /** Moita seca: gravetos que abrem do mesmo pe. */
  brush({ out, d, s }: Sprout) {
    const n = 7 + Math.floor(d.next() * 5), l = d.range(0.2, 0.4) * s;
    for (let i = 0; i < n; i++) {
      const a = i * 2.4 + d.next(), up = d.range(0.5, 1.3), steps = Math.ceil(l * 1.3);
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        out.push([Math.round(Math.cos(a) * l * t), Math.round(l * up * t), Math.round(Math.sin(a) * l * t), t > 0.6 ? T.twigPale : T.twig]);
      }
    }
  }
} satisfies Record<string, (o: Sprout) => void>;
export type SproutKind = keyof typeof SPROUTS;
const SPROUT_KINDS = Object.keys(SPROUTS) as SproutKind[];

/** A fileira de plantio em que o ponto cai: talhoes de uns 9 m, cada um de uma planta, riscados de fileiras. */
function rowOf(x: number, z: number, salt: number): { strip: number; on: boolean } {
  const bend = value2(x / 24, z / 24, salt + 950) * 7, u = x * 0.42 + z * 0.91 + bend, strip = Math.floor(u / 9.2), row = u / 1.15;
  return { strip, on: row - Math.floor(row) < 0.56 && u / 9.2 - strip < 0.9 };
}

function inRow(kind: SproutKind, x: number, z: number, salt: number): number {
  const { strip, on } = rowOf(x, z, salt);
  return on && (hash2(strip, 0, salt + 952) < 0.6) === (kind === 'lavender') ? 1 : 0;
}

/** Flores e samambaias nascem em canteiros, cada uma no seu. */
const inPatch = (kind: SproutKind, patch: number) => kind === 'flowers' ? (patch > 0.52 ? 1 : 0.08) : kind === 'ferns' ? (patch < 0.45 ? 1 : 0.2) : 1;

/** Planta pequena da celula, ou `null`: flores, samambaias, cogumelos, moitas, junco e nenufares. */
export function growSprout(s: number, d: Dice, c: Column, x: number, z: number, salt: number, patch: number, hue: number): { specks: Speck[]; floats: boolean } | null {
  const out: Speck[] = [], vox = (m: number) => Math.max(1, Math.round(m * s)), { frozen } = biomeOf(c.biome, x, z, salt);
  if (c.flow > 0) return null;
  if (c.water > -Infinity) {
    if (frozen) return null;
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
  if (c.shore < 1.12 && !frozen && d.chance(0.35)) { reeds(out, d, vox, 4); return { specks: out, floats: false }; }

  let roll = d.next();
  for (const kind of SPROUT_KINDS) {
    if ((roll -= blend(c.biome, (b) => b.sprouts[kind] ?? 0) * (kind === 'lavender' || kind === 'tulips' ? inRow(kind, x, z, salt) : inPatch(kind, patch))) >= 0) continue;
    SPROUTS[kind]({ x, z, salt, out, d, s, hue, vox });
    return { specks: out, floats: false };
  }
  return null;
}

function bloom(out: Speck[], x: number, y: number, z: number, petal: number, heart: number): void {
  if (MOVES) { out.push([x, y, z, petal]); return; }
  out.push([x, y, z, heart], [x + 1, y, z, petal], [x - 1, y, z, petal], [x, y, z + 1, petal], [x, y, z - 1, petal], [x, y + 1, z, petal]);
}

function reeds(out: Speck[], d: Dice, vox: (m: number) => number, most: number): void {
  const n = 2 + Math.floor(d.next() * most), spread = vox(0.14);
  for (let i = 0; i < n; i++) {
    const dx = Math.round(d.range(-1, 1) * spread), dz = Math.round(d.range(-1, 1) * spread), h = vox(d.range(0.35, 0.8));
    for (let y = 0; y < h; y++) out.push([dx, y, dz, y > h - vox(0.1) && i % 2 ? T.reedTip : T.reed]);
  }
}
