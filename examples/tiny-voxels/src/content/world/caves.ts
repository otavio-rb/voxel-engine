import type { CavePoint, CaveSystem, Nearby, WorldShape } from './shape';
import type { Canvas } from './plan';
import { inFall } from './falls';
import { FALL_SEAL, POND_SEAL, SITE_SEAL, STREAM_SEAL } from './shape';
import { COATS, Plan } from './plan';
import { TONE as T } from './palette';
import { Dice, hash3, value3 } from './noise';

/** Altura livre de um tunel, em metros. */
const HEADROOM = 2.75;
/** Casca de rocha em volta do vazio que recebe tons de caverna, em metros. */
const SKIN = 0.14;

interface Segment { a: CavePoint; b: CavePoint; blue: number }

/** Tudo de caverna que pode tocar uma coluna de chunks. */
export interface CaveArea {
  segments: Segment[];
  chambers: CavePoint[];
  plans: Plan[];
  minY: number;
  maxY: number;
}

export function gatherCaves(shape: WorldShape, s: number, x0: number, z0: number, x1: number, z1: number): CaveArea {
  const area: CaveArea = { segments: [], chambers: [], plans: [], minY: Infinity, maxY: -Infinity };
  const near = (p: CavePoint, r: number) => p.x > x0 - r && p.x < x1 + r && p.z > z0 - r && p.z < z1 + r;
  for (const cave of shape.cavesNear(x0, z0, x1, z1)) {
    for (const path of cave.paths) {
      const n = path.length - 1;
      for (let i = 0; i < n; i++) {
        if (!near(path[i], 3.6) && !near(path[i + 1], 3.6)) continue;
        // O azul cresce ao chegar numa camara: visto do tunel, o fundo brilha.
        const last = Math.min(path === cave.paths[0] && cave.entrance ? 99 : i, n - i);
        area.segments.push({ a: path[i], b: path[i + 1], blue: Math.max(0, 1 - last / 4) });
        area.minY = Math.min(area.minY, path[i].y, path[i + 1].y);
        area.maxY = Math.max(area.maxY, path[i].y, path[i + 1].y);
      }
    }
    area.plans.push(...hang(cave, s, shape.seed));
    if (near(cave.chamber, 7)) {
      area.chambers.push(cave.chamber);
      area.minY = Math.min(area.minY, cave.chamber.y);
      area.maxY = Math.max(area.maxY, cave.chamber.y + cave.chamber.r);
      area.plans.push(...decorate(cave, s, shape.seed));
    }
  }
  area.minY -= 1.2;
  area.maxY += HEADROOM + 1;
  return area;
}

const decorations = new WeakMap<CaveSystem, Plan[]>();
const lamps = new WeakMap<CaveSystem, Plan[]>();

/** Lampioes na parede e almofadas de musgo aceso, alternados ao longo dos tuneis. */
function hang(cave: CaveSystem, s: number, seed: number): Plan[] {
  let plans = lamps.get(cave);
  if (plans) return plans;
  plans = [];
  for (const path of cave.paths) {
    const d = new Dice(Math.round(path[1].x * 9), Math.round(path[1].z * 9), seed + 808);
    for (let i = 3, k = 0; i < path.length - 2; i += 2, k++) {
      // So em tunel: dentro de uma camara a parede esta longe e a peca flutuaria.
      const end = path[path.length - 1], away = (q: CavePoint, r: number) => Math.hypot(path[i].x - q.x, path[i].z - q.z) > r;
      if (!away(cave.chamber, cave.chamber.r + 0.4) || !away(end, end.r + 0.4)) continue;
      const a = path[i], b = path[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, side = d.chance(0.5) ? 1 : -1;
      const nx = -(b.z - a.z) / l * side, nz = (b.x - a.x) / l * side, p = new Plan(s);
      if (k % 2 === 0) {
        // Braco de madeira saindo da parede, com a caixa de luz na ponta.
        const y = a.y + 2, r = a.r * 0.52;
        p.capsule(a.x + nx * (a.r + 0.5), y, a.z + nz * (a.r + 0.5), a.x + nx * r, y, a.z + nz * r, 0.04, 0.04, COATS.barkBrown);
        p.tuft(a.x + nx * r, y - 0.16, a.z + nz * r, 0.1, 0.12, 0.1, COATS.lamp, 0.04, 0);
      } else {
        for (let k = 0; k < 4; k++) {
          const w = d.range(0.12, 0.26), up = d.range(1.3, 2.3), out = a.r * (0.86 - 0.3 * (up - 1.3));
          p.tuft(a.x + nx * out + d.range(-0.5, 0.5) * (b.x - a.x), a.y + up, a.z + nz * out + d.range(-0.5, 0.5) * (b.z - a.z), w, w * 0.7, w, COATS.glowMoss, 0.07, 0.6);
        }
      }
      plans.push(p);
    }
  }
  lamps.set(cave, plans);
  return plans;
}

/** Cristais e estalactites da camara. */
function decorate(cave: CaveSystem, s: number, seed: number): Plan[] {
  let plans = decorations.get(cave);
  if (plans) return plans;
  plans = [];
  const { x, y, z, r } = cave.chamber, d = new Dice(Math.round(x * 7), Math.round(z * 7), seed + 707);
  // Nada nasce no caminho de quem entra ou sai.
  const walked = (px: number, pz: number) => cave.paths.some(path => path.some(q => Math.hypot(q.x - px, q.z - pz) < 1.7));
  for (let i = 0; i < 7; i++) {
    const p = new Plan(s), a = i * 0.9 + d.next() * 0.6, q = r * d.range(0.72, 0.95), bx = x + Math.cos(a) * q, bz = z + Math.sin(a) * q;
    if (walked(bx, bz)) continue;
    for (let k = 0; k < 5; k++) {
      const h = d.range(0.35, 1.25), lean = d.range(-0.35, 0.35), side = d.range(-0.35, 0.35), ox = d.range(-0.3, 0.3), oz = d.range(-0.3, 0.3);
      p.capsule(bx + ox, y - 0.2, bz + oz, bx + ox + lean * h, y + h, bz + oz + side * h, d.range(0.09, 0.17), 0.03, COATS.crystal);
    }
    plans.push(p);
  }
  for (let i = 0; i < 14; i++) {
    const p = new Plan(s), a = d.next() * 6.28, q = r * Math.sqrt(d.next()) * 0.85, bx = x + Math.cos(a) * q, bz = z + Math.sin(a) * q, w = d.range(0.06, 0.15);
    if (walked(bx, bz)) continue;
    if (i % 4 === 0) p.capsule(bx, y - 0.2, bz, bx, y + d.range(0.3, 0.8), bz, w * 1.2, 0.03, COATS.drip);
    else p.capsule(bx, y + r * 1.25, bz, bx, y + r * 1.25 - r * d.range(0.4, 0.75), bz, w * 1.6, 0.03, COATS.drip);
    plans.push(p);
  }
  decorations.set(cave, plans);
  return plans;
}

/** Escava as cavernas do chunk e veste as paredes. `seal` diz ate que altura a coluna pode ser furada. */
export function carveCaves(c: Canvas, s: number, area: CaveArea, seal: Float32Array): void {
  const { size, x0, y0, z0, blocks, salt } = c;
  if (y0 / s > area.maxY || (y0 + size) / s < area.minY || (area.segments.length === 0 && area.chambers.length === 0)) return;
  const B = 8, half = B / 2 / s;
  for (let by = 0; by < size; by += B) for (let bz = 0; bz < size; bz += B) for (let bx = 0; bx < size; bx += B) {
    const mx = (x0 + bx) / s + half, my = (y0 + by) / s + half, mz = (z0 + bz) / s + half, reach = half * 1.75 + 0.55;
    const segments = area.segments.filter(g => tunnel(g, mx, my, mz) < reach);
    const chambers = area.chambers.filter(q => room(q, mx, my, mz) < reach);
    if (segments.length === 0 && chambers.length === 0) continue;

    for (let y = by; y < by + B; y++) for (let z = bz; z < bz + B; z++) for (let x = bx; x < bx + B; x++) {
      const i = (y * size + z) * size + x;
      const wx = x0 + x, wy = y0 + y, wz = z0 + z, px = (wx + 0.5) / s, py = (wy + 0.5) / s, pz = (wz + 0.5) / s;
      if (py > seal[z * size + x]) continue;
      let open = Infinity, floor = -Infinity, blue = 0, level = -Infinity;
      for (const g of segments) {
        const d = tunnel(g, px, py, pz);
        if (d < open) { open = d; floor = tunnelFloor; blue = g.blue; }
      }
      for (const q of chambers) {
        const d = room(q, px, py, pz);
        if (d < open) { open = d; floor = q.y; }
        if (d < 0.6) {
          blue = 1;
          // Poca no meio da camara: um rebaixo com agua dentro, mais baixa que o piso em volta.
          const e = Math.hypot(px - q.x, pz - q.z) + (value3(px * 1.2, 0, pz * 1.2, salt) - 0.5) * 0.7;
          if (e < q.r * 0.36) { floor = q.y - 0.32; level = q.y - 0.12; }
        }
      }
      if (open > 0.6) continue;
      // Parede irregular em duas escalas: bojos de meio metro e torroes de tres voxels.
      const lump = hash3(Math.floor(wx / 3), Math.floor(wy / 3), Math.floor(wz / 3), salt);
      const rough = open + (value3(px / 0.55, py / 0.55, pz / 0.55, salt) - 0.5) * 0.5 + (lump - 0.5) * 0.1;
      const above = py - floor - (value3(px * 2, 0, pz * 2, salt + 1) - 0.5) * 0.08;
      if (rough < 0 && above > 0) { blocks[i] = -1; continue; }
      if (rough < 0 && level > -Infinity && above > -0.02) continue;
      const depth = Math.max(rough, above <= 0 && open < 0.25 ? -above : 0);
      if (depth > SKIN || blocks[i] < 0) continue;
      blocks[i] = wall(wx, wy, wz, px, py, pz, py - floor, blue, lump, salt);
    }
    fillPools(c, s, chambers, bx, by, bz, B);
  }
}

/** A agua entra depois, so onde o vazio ja esta aberto. */
function fillPools(c: Canvas, s: number, chambers: CavePoint[], bx: number, by: number, bz: number, B: number): void {
  for (const q of chambers) {
    if ((c.y0 + by) / s > q.y || (c.y0 + by + B) / s < q.y - 0.5) continue;
    for (let y = by; y < by + B; y++) {
      if ((c.y0 + y + 1) / s > q.y - 0.12) continue;
      for (let z = bz; z < bz + B; z++) for (let x = bx; x < bx + B; x++) {
        const i = (y * c.size + z) * c.size + x;
        if (c.blocks[i] === -1 && Math.hypot((c.x0 + x) / s - q.x, (c.z0 + z) / s - q.z) < q.r * 0.6) c.blocks[i] = 30;
      }
    }
  }
}

let tunnelFloor = 0;
/** Distancia (negativa dentro) ao tunel, em metros; deixa o piso em `tunnelFloor`. */
function tunnel({ a, b }: Segment, x: number, y: number, z: number): number {
  const dx = b.x - a.x, dz = b.z - a.z, inv = 1 / (dx * dx + dz * dz + 1e-6);
  let t = ((x - a.x) * dx + (z - a.z) * dz) * inv;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const r = a.r + (b.r - a.r) * t, floor = a.y + (b.y - a.y) * t;
  tunnelFloor = floor;
  const ex = x - a.x - dx * t, ez = z - a.z - dz * t, ey = (y - floor - HEADROOM * 0.45) * (r / (HEADROOM * 0.55));
  return Math.sqrt(ex * ex + ey * ey + ez * ez) - r;
}

function room(q: CavePoint, x: number, y: number, z: number): number {
  const ey = (y - q.y - q.r * 0.25) * 1.05;
  return Math.sqrt((x - q.x) ** 2 + ey * ey + (z - q.z) ** 2) - q.r;
}

function wall(wx: number, wy: number, wz: number, x: number, y: number, z: number, height: number, blue: number, lump: number, salt: number): number {
  const speck = hash3(wx, wy, wz, salt), mix = lump * 0.55 + speck * 0.45;

  // Cristal em manchas, que tomam a parede perto da camara.
  if (blue > 0) {
    const vein = value3(x / 0.8, y / 0.8, z / 0.8, salt + 2);
    const seam = Math.abs(vein - 0.55);
    if (seam < 0.17 * blue + (lump - 0.5) * 0.06) return mix > 0.93 ? T.crystalPale : mix > 0.8 ? T.crystalGlow : mix > 0.42 ? T.crystalBlue : T.crystalDeep;
  }
  const moss = value3(x / 1.3, y / 1.3, z / 1.3, salt + 4);
  if (height > 1.5 ? moss > 0.36 : moss > 0.68 && height > 0.1) {
    if (moss > 0.74 && height > 1.3 && speck > 0.93) return T.mossGlow;
    if (mix > 0.3) return mix > 0.55 ? T.mossBright : T.mossDeep;
  }
  return mix < 0.24 ? T.caveDark : mix < 0.52 ? T.caveMid : mix < 0.78 ? T.caveWarm : T.caveTan;
}

/** Ate onde cada coluna pode ser furada: nada por baixo de lago nem de construcao. */
export function sealOf(near: Nearby, shore: number, x: number, z: number): number {
  let seal = Infinity;
  if (shore < 1.6) for (const p of near.ponds) if (Math.hypot(p.x - x, p.z - z) < p.r * 2) seal = Math.min(seal, p.level - POND_SEAL);
  for (const g of near.streams) if (Math.hypot(g.ax - x, g.az - z) < 2.6) seal = Math.min(seal, g.level - STREAM_SEAL);
  for (const f of near.falls) if (inFall(f, x, z, 1)) seal = Math.min(seal, f.end - FALL_SEAL);
  for (const s of near.sites) if (Math.hypot(s.x - x, s.z - z) < s.r + 1) seal = Math.min(seal, Math.min(s.level, s.low) - SITE_SEAL);
  return seal;
}
