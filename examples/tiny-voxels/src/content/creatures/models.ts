import { VoxelModel, VoxelSculpt, type VoxelClip } from '@voxel/engine/worker';

const TAU = Math.PI * 2;
const sculpt = () => new VoxelSculpt();
const swing = (phase: number, offset = 0) => Math.sin((phase + offset) * TAU);
/** 0 fora de `[a, b]`, sobe e desce suave dentro. */
const bump = (phase: number, a: number, b: number) => phase <= a || phase >= b ? 0 : Math.sin(((phase - a) / (b - a)) * Math.PI);

const INK = 0x17130f;

export interface Plumage { body: number; belly: number; wing: number; tip: number; beak: number; head?: number; tail?: number }

/** Passaro de 2 cm por voxel. `tail` alonga a cauda, em voxels. */
export function bird(id: string, c: Plumage, { voxelSize = 0.02, tail = 5 } = {}): VoxelModel {
  const body = sculpt().ellipsoid(0, 4.6, 0, 2.5, 2.4, 4.1, c.body)
    .paint((_x, y, z) => (y <= 3 || (z >= 3 && y <= 4) ? c.belly : undefined));
  const head = sculpt().ellipsoid(0, 7.4, 4, 2.2, 2.2, 2.2, c.head ?? c.body)
    .set(-2, 7, 5, INK).set(2, 7, 5, INK)
    .box(0, 6, 6, 0, 7, 6, c.beak).set(0, 6, 7, c.beak);
  const rump = sculpt();
  for (let i = 0; i < tail; i++) rump.box(-1, 5, -4 - i, 1, 5, -4 - i, i >= tail - 2 ? c.tip : c.tail ?? c.wing);
  const inner = sculpt().box(2, 5, -2, 5, 5, 2, c.wing).box(2, 5, 2, 5, 5, 2, c.body);
  const outer = sculpt().box(6, 5, -2, 7, 5, 2, c.wing).box(8, 5, -2, 8, 5, 1, c.wing).box(9, 5, -2, 9, 5, 0, c.tip).box(6, 5, -3, 8, 5, -3, c.tip);
  const legs = sculpt().box(-1, 0, 0, -1, 2, 0, 0xa8753a).box(1, 0, 0, 1, 2, 0, 0xa8753a).set(-1, 0, 1, 0xa8753a).set(1, 0, 1, 0xa8753a);

  type Pose = Parameters<VoxelClip['pose']>[1];
  const wings = (p: Pose, up: number, bend: number) =>
    p.rotate('wingL', 0, 0, up).rotate('wingR', 0, 0, -up).rotate('tipL', 0, 0, bend).rotate('tipR', 0, 0, -bend);
  /** Asa fechada: chapada contra o corpo, apontando para tras. */
  const folded = (p: Pose) => p.rotate('wingL', 1.5, 1.52).rotate('wingR', 1.5, -1.52).move('wingL', 0.3, -1.1, 1.5).move('wingR', -0.3, -1.1, 1.5);

  return new VoxelModel({
    id, voxelSize,
    parts: {
      body: { voxels: body, pivot: [0, 4, 0] },
      head: { voxels: head, pivot: [0, 6, 3], parent: 'body' },
      tail: { voxels: rump, pivot: [0, 5.5, -3.5], parent: 'body' },
      wingL: { voxels: inner, pivot: [2, 5.5, 0], parent: 'body' },
      tipL: { voxels: outer, pivot: [5.5, 5.5, 0], parent: 'wingL' },
      wingR: { voxels: inner.mirrored(), pivot: [-2, 5.5, 0], parent: 'body' },
      tipR: { voxels: outer.mirrored(), pivot: [-5.5, 5.5, 0], parent: 'wingR' },
      legs: { voxels: legs, pivot: [0, 3, 0], parent: 'body' }
    },
    clips: {
      fly: { seconds: 0.3, pose: (t, p) => { wings(p, swing(t) * 0.95 + 0.15, swing(t, -0.18) * 0.6); p.move('body', 0, -swing(t) * 0.5).rotate('legs', 1.5); } },
      glide: { seconds: 2, pose: (t, p) => { wings(p, 0.14 + swing(t) * 0.05, -0.12); p.rotate('legs', 1.5).rotate('tail', 0, 0, swing(t) * 0.12); } },
      perch: { seconds: 3.2, pose: (t, p) => {
        // Passaro olha aos trancos, nao girando devagar.
        folded(p).rotate('head', 0, [0, 0.7, 0.7, -0.5, -0.9, 0][Math.floor(t * 6)]).rotate('tail', -0.25 * bump(t, 0.6, 0.7)).rotate('body', -0.15);
      } },
      peck: { seconds: 1.6, pose: (t, p) => {
        const dip = Math.max(bump(t, 0.1, 0.3), bump(t, 0.32, 0.5));
        folded(p).rotate('body', dip * 0.75).rotate('head', dip * 0.6).rotate('legs', -dip * 0.75);
      } }
    }
  });
}

export function butterfly(id: string, wing: number, edge: number): VoxelModel {
  const half = sculpt();
  for (const [z, reach] of [[3, 4], [2, 5], [1, 5], [0, 4], [-1, 3], [-2, 4], [-3, 3]]) {
    for (let x = 1; x <= reach; x++) half.set(x, 2, z, x === reach || z === 3 || z === -3 ? edge : wing);
  }
  half.set(3, 2, 1, 0xfff3d0);
  return new VoxelModel({
    id, voxelSize: 0.014,
    parts: {
      body: { voxels: sculpt().box(0, 2, -3, 0, 2, 2, INK).set(0, 3, 3, INK).set(-1, 4, 4, INK).set(1, 4, 4, INK), pivot: [0, 2, 0] },
      wingL: { voxels: half, pivot: [0.5, 2.5, 0], parent: 'body' },
      wingR: { voxels: half.mirrored(), pivot: [-0.5, 2.5, 0], parent: 'body' }
    },
    clips: {
      fly: { seconds: 0.2, pose: (t, p) => { const a = 0.35 + swing(t) * 0.9; p.rotate('wingL', 0, 0, a).rotate('wingR', 0, 0, -a).move('body', 0, -swing(t) * 0.8); } },
      perch: { seconds: 2.4, pose: (t, p) => { const a = 1.25 - 0.55 * (0.5 + 0.5 * swing(t)); p.rotate('wingL', 0, 0, a).rotate('wingR', 0, 0, -a); } }
    }
  });
}

export function rabbit(id: string, fur: number, belly: number): VoxelModel {
  const inner = 0xe2a9a0;
  const body = sculpt().ellipsoid(0, 4.2, -1, 2.9, 3.1, 4.6, fur).paint((_x, y) => (y <= 1 ? belly : undefined));
  const head = sculpt().ellipsoid(0, 7.2, 4, 2.3, 2.3, 2.6, fur)
    .set(-2, 7, 5, INK).set(2, 7, 5, INK).set(0, 6, 7, inner).box(-1, 5, 6, 1, 5, 6, belly);
  const ear = sculpt().box(1, 9, 3, 2, 13, 3, fur).box(1, 10, 4, 1, 12, 4, inner);
  return new VoxelModel({
    id, voxelSize: 0.022,
    parts: {
      body: { voxels: body, pivot: [0, 3, -2] },
      tail: { voxels: sculpt().ellipsoid(0, 4.5, -6, 1.2, 1.2, 1.2, 0xf6f1e7), pivot: [0, 4, -5], parent: 'body' },
      head: { voxels: head, pivot: [0, 6, 3], parent: 'body' },
      earL: { voxels: ear, pivot: [1, 9, 3], parent: 'head' },
      earR: { voxels: ear.mirrored(), pivot: [-1, 9, 3], parent: 'head' },
      hind: { voxels: sculpt().box(-3, 0, -4, -2, 2, -1, fur).box(2, 0, -4, 3, 2, -1, fur).box(-3, 0, 0, -2, 0, 0, belly).box(2, 0, 0, 3, 0, 0, belly), pivot: [0, 2.5, -3] },
      fore: { voxels: sculpt().box(-1, 0, 2, -1, 2, 2, fur).box(1, 0, 2, 1, 2, 2, fur), pivot: [0, 2.5, 2] }
    },
    clips: {
      idle: { seconds: 4, pose: (t, p) => { p.rotate('earL', 0.25 * bump(t, 0.5, 0.58), 0, -0.1).rotate('earR', 0.3 * bump(t, 0.2, 0.28), 0, 0.1).rotate('head', 0, 0.45 * bump(t, 0.55, 0.95)).move('head', 0, 0.12 * swing(t * 9 % 1)); } },
      /** Em pe, de orelha armada. */
      alert: { seconds: 3, pose: (t, p) => { p.rotate('body', -0.75).rotate('head', 0.7, 0.5 * swing(t)).move('body', 0, 1.2).move('fore', 0, 5, -1.5).rotate('fore', -0.6); } },
      graze: { seconds: 1.4, pose: (t, p) => { p.rotate('head', 0.75 + 0.1 * swing(t)).move('head', 0, -2.4, 0.4).rotate('earL', -0.5).rotate('earR', -0.5); } },
      hop: { seconds: 0.55, pose: (t, p) => {
        const air = bump(t, 0.2, 0.85), push = bump(t, 0.1, 0.5), land = bump(t, 0.55, 1);
        for (const part of ['body', 'hind', 'fore'] as const) p.move(part, 0, air * 3.6);
        p.rotate('body', -0.35 * push + 0.3 * land).rotate('hind', 1.1 * push - 0.5 * land).rotate('fore', -0.9 * push + 0.4 * land)
          .rotate('earL', -0.7 * air).rotate('earR', -0.7 * air);
      } }
    }
  });
}
/** O coelho so avanca com as patas no ar. A media no ciclo e 1. */
export const hopGait = (phase: number) => (phase > 0.2 && phase < 0.85 ? 1 / 0.65 : 0);

export interface QuadrupedLook {
  coat: number; belly: number; leg: number; ears: number; muzzle: number;
  voxelSize: number;
  /** Medidas em voxels. */
  legs: number; girth: number; length: number; neck: number;
  tail: 'short' | 'brush'; tailTip: number;
  antlers?: number; spots?: number;
}

/** Cervo, raposa e parentes: o mesmo esqueleto de quatro pernas com medidas diferentes. */
export function quadruped(id: string, q: QuadrupedLook): VoxelModel {
  const L = q.legs, g = q.girth, half = q.length / 2, back = Math.round(L + g * 2 - 1), chest = Math.round(half * 0.72), side = Math.max(1, Math.round(g * 0.62));
  const body = sculpt().ellipsoid(0, L + g - 0.4, 0, g, g, half + 0.6, q.coat).ellipsoid(0, L + g, chest * 0.8, g, g * 1.05, half * 0.4, q.coat)
    .paint((x, y, z) => y <= L && Math.abs(x) < g * 0.6 ? q.belly : q.spots !== undefined && y >= back - 3 && Math.abs(x) >= 1 && (z * 5 + y * 3 + x * 7) % 11 === 0 ? q.spots : undefined);

  const hy = Math.round(L + g + q.neck), hz = chest + Math.round(q.neck * 0.55) + 1;
  const neck = sculpt();
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    neck.ellipsoid(0, L + g + q.neck * t, chest + (hz - chest) * t, g * (0.72 - 0.2 * t), g * 0.6, g * (0.72 - 0.15 * t), q.coat);
  }
  neck.paint((x, y, z) => (Math.abs(x) <= 1 && z > chest + (y - L - g) * 0.55 + g * 0.35 ? q.belly : undefined));
  const r = Math.max(1.6, g * 0.55);
  const head = sculpt().ellipsoid(0, hy + 0.6, hz + 0.5, r, r, r + 0.8, q.coat)
    .box(-1, hy - 1, hz + 2, 1, hy, hz + 4, q.muzzle).set(0, hy, hz + 5, INK).set(0, hy - 1, hz + 4, q.belly);
  const eye = Math.floor(r);
  head.set(-eye, hy + 1, hz + 1, INK).set(eye, hy + 1, hz + 1, INK);
  const antlers = q.antlers;
  if (antlers !== undefined) for (const s of [-1, 1]) {
    const top = hy + 2;
    for (let i = 0; i < 7; i++) head.set(s * (1 + Math.round(i * 0.55)), top + i, hz - 1 - Math.round(i * 0.35), antlers);
    head.box(s * 3, top + 3, hz - 1, s * 3, top + 4, hz + 1, antlers).set(s * 3, top + 5, hz + 1, antlers).box(s * 5, top + 5, hz - 3, s * 5, top + 7, hz - 3, antlers);
  }
  const ear = q.antlers !== undefined || q.neck > 4
    ? sculpt().box(2, hy + 2, hz - 1, 4, hy + 2, hz - 1, q.ears).box(2, hy + 3, hz - 1, 3, hy + 3, hz - 1, q.ears)
    : sculpt().box(1, hy + 2, hz, 2, hy + 3, hz, q.ears).set(2, hy + 4, hz, INK);

  const tail = sculpt(), tz = -Math.round(half);
  if (q.tail === 'short') tail.box(-1, back - 2, tz - 1, 1, back - 1, tz - 1, q.coat).box(-1, back - 4, tz - 1, 1, back - 3, tz - 1, q.tailTip);
  else for (let i = 0; i < 9; i++) tail.ellipsoid(0, back - 1.5 - i * 0.25, tz - i, 0.8 + 1.4 * Math.sin(((i + 1) / 10) * Math.PI), 0.8 + 1.4 * Math.sin(((i + 1) / 10) * Math.PI), 1, i >= 6 ? q.tailTip : q.coat);

  const legAt = (x: number, z: number) => {
    const thick = q.voxelSize * g > 0.1 ? 1 : 0, w = x > 0 ? [x, x + thick] : [x - thick, x];
    const v = sculpt().box(w[0], 0, z, w[1], L + 1, z + thick, q.leg).box(w[0], 0, z, w[1], 0, z + thick, INK);
    return { voxels: v.box(w[0], Math.round(L * 0.6), z, w[1], L + 1, z + 1, q.coat), pivot: [x, L + 0.5, z + 0.5] as const };
  };
  const fz = chest - 1, bz = -chest;

  type Pose = Parameters<VoxelClip['pose']>[1];
  const step = (p: Pose, t: number, amount: number, offsets: readonly number[]) =>
    ['legFL', 'legFR', 'legBL', 'legBR'].forEach((leg, i) => p.rotate(leg, swing(t, offsets[i]) * amount).move(leg, 0, Math.max(0, swing(t, offsets[i] + 0.25)) * amount * 1.4));

  return new VoxelModel({
    id, voxelSize: q.voxelSize,
    parts: {
      body: { voxels: body, pivot: [0, L + g, 0] },
      tail: { voxels: tail, pivot: [0, back - 1, tz], parent: 'body' },
      neck: { voxels: neck, pivot: [0, L + g, chest - 1], parent: 'body' },
      head: { voxels: head, pivot: [0, hy, hz - 0.5], parent: 'neck' },
      earL: { voxels: ear, pivot: [1.5, hy + 2, hz - 1], parent: 'head' },
      earR: { voxels: ear.mirrored(), pivot: [-1.5, hy + 2, hz - 1], parent: 'head' },
      legFL: legAt(side, fz), legFR: legAt(-side, fz), legBL: legAt(side, bz), legBR: legAt(-side, bz)
    },
    clips: {
      idle: { seconds: 5, pose: (t, p) => {
        p.rotate('neck', 0.04 * swing(t)).rotate('head', 0, 0.6 * bump(t, 0.1, 0.45) - 0.6 * bump(t, 0.55, 0.9))
          .rotate('earL', 0, 0, 0.5 * bump(t, 0.3, 0.36)).rotate('earR', 0, 0, -0.5 * bump(t, 0.7, 0.76)).rotate('tail', 0, 0.4 * swing(t * 6 % 1) * bump(t, 0.6, 0.8));
      } },
      graze: { seconds: 3, pose: (t, p) => {
        // Abaixa ate o focinho chegar na grama, seja qual for o tamanho do pescoco.
        p.rotate('neck', 1.75 + 0.05 * swing(t * 3 % 1)).rotate('head', -0.55 + 0.08 * swing(t * 6 % 1)).rotate('body', 0.06).rotate('tail', 0, 0.35 * swing(t * 4 % 1) * bump(t, 0.2, 0.7));
      } },
      walk: { seconds: 1, pose: (t, p) => {
        step(p, t, 0.42, [0, 0.5, 0.75, 0.25]);
        p.move('body', 0, 0.25 * swing(t * 2 % 1)).rotate('neck', 0.07 * swing(t * 2 % 1)).rotate('tail', 0, 0.15 * swing(t));
      } },
      run: { seconds: 0.42, pose: (t, p) => {
        step(p, t, 0.95, [0, 0.1, 0.5, 0.6]);
        p.move('body', 0, 1.2 * swing(t, 0.1)).rotate('body', 0.12 * swing(t)).rotate('neck', 0.3 - 0.1 * swing(t)).rotate('head', -0.25).rotate('tail', -0.5);
      } }
    }
  });
}

export function duck(id: string, { head, body, chest, wing }: { head: number; body: number; chest: number; wing: number }): VoxelModel {
  const hull = sculpt().ellipsoid(0, 3, -1, 3.2, 2.8, 5.6, body).paint((_x, y, z) => (z >= 2 && y >= 1 ? chest : undefined))
    .box(-1, 4, -7, 1, 4, -6, 0xf1ece0).set(0, 5, -7, INK);
  const side = sculpt().box(3, 3, -4, 3, 4, 1, wing).box(3, 4, -5, 3, 4, -5, wing).box(3, 3, -3, 3, 3, -2, 0x3f66c4);
  return new VoxelModel({
    id, voxelSize: 0.024,
    parts: {
      body: { voxels: hull, pivot: [0, 1, 0] },
      wingL: { voxels: side, pivot: [3, 4, 1], parent: 'body' },
      wingR: { voxels: side.mirrored(), pivot: [-3, 4, 1], parent: 'body' },
      head: { voxels: sculpt().box(-1, 5, 3, 1, 7, 4, head).box(-1, 6, 3, 1, 6, 4, 0xf4f0e6).ellipsoid(0, 9.2, 4, 2, 2, 2.2, head)
        .set(-2, 9, 5, INK).set(2, 9, 5, INK).box(-1, 8, 6, 1, 8, 8, 0xe9a92f), pivot: [0, 5.5, 3], parent: 'body' }
    },
    clips: {
      swim: { seconds: 1.6, pose: (t, p) => { p.rotate('head', 0.08 * swing(t)).move('head', 0, 0, 0.35 * swing(t)).rotate('body', 0, 0, 0.05 * swing(t)); } },
      idle: { seconds: 5, pose: (t, p) => {
        const dip = bump(t, 0.1, 0.4);
        p.rotate('head', 1.3 * dip, 0.9 * bump(t, 0.5, 0.8)).rotate('body', 0.25 * dip);
        const flap = bump(t, 0.85, 0.98) * Math.abs(swing(t * 20 % 1));
        p.rotate('wingL', 0, 0, flap).rotate('wingR', 0, 0, -flap);
      } }
    }
  });
}

export function fish(id: string, scale: number, patch: number): VoxelModel {
  const front = sculpt().ellipsoid(0, 2.5, 2, 1.6, 2.4, 3.6, scale).paint((x, y, z) => ((z * 3 + y * 5 + x) % 7 < 2 ? patch : undefined))
    .set(-1, 3, 4, INK).set(1, 3, 4, INK).box(0, 5, 0, 0, 5, 2, patch);
  return new VoxelModel({
    id, voxelSize: 0.022,
    parts: {
      body: { voxels: front, pivot: [0, 2.5, 3] },
      rear: { voxels: sculpt().box(0, 1, -3, 0, 3, -1, scale).box(-1, 2, -2, 1, 2, -1, scale), pivot: [0, 2.5, -1], parent: 'body' },
      tail: { voxels: sculpt().box(0, 1, -5, 0, 3, -4, patch).box(0, 0, -6, 0, 4, -6, patch), pivot: [0, 2.5, -3.5], parent: 'rear' }
    },
    clips: { swim: { seconds: 0.7, pose: (t, p) => { p.rotate('body', 0, 0.14 * swing(t)).rotate('rear', 0, 0.35 * swing(t, -0.2)).rotate('tail', 0, 0.55 * swing(t, -0.4)); } } }
  });
}
