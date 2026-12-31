import { BIOMES, type BiomeDef } from './biomes';
import { bareVoxel, inside, plansNear } from './spawn';
import type { WorldShape } from './shape';
import { clearance, type Site } from './settle';

export interface Landing { x: number; y: number; z: number; yaw: number; pitch: number }

/** Ate onde se procura um bioma, em metros, e o passo da busca. */
const REACH = 4000, STEP = 24;

/** Pontos em volta de `(x, z)`, do mais perto ao mais longe. */
function* rings(x: number, z: number, step: number, reach: number): Generator<[number, number]> {
  yield [x, z];
  for (let r = step; r <= reach; r += step) {
    const n = Math.ceil((Math.PI * 2 * r) / step);
    for (let i = 0; i < n; i++) yield [x + Math.cos((i / n) * Math.PI * 2) * r, z + Math.sin((i / n) * Math.PI * 2) * r];
  }
}

/**
 * Lugares para chegar no bioma mais proximo desse tipo, em voxels. Com `atWater`, na margem de um lago
 * dele e de frente para a agua, como num oasis.
 */
export function nearestBiome(shape: WorldShape, def: BiomeDef, s: number, x: number, z: number, atWater = false): Landing[] {
  const k = BIOMES.indexOf(def), found: Landing[] = [];
  for (const [px, pz] of rings(x, z, STEP, REACH)) {
    if (shape.biome(px, pz)[k] < 0.88) continue;
    if (!atWater) for (const [qx, qz] of rings(px, pz, 3, 15)) land(shape, k, s, qx, qz, null, found);
    else for (const p of shape.pondsNear(px, pz, px, pz, STEP)) for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      land(shape, k, s, p.x + Math.cos(a) * p.r * 1.9, p.z + Math.sin(a) * p.r * 1.9, p, found);
    }
    if (found.length >= 4) break;
  }
  return found;
}

function land(shape: WorldShape, k: number, s: number, x: number, z: number, look: { x: number; z: number } | null, found: Landing[]): void {
  if (found.length >= 8) return;
  const c = shape.column(x, z);
  if (c.biome[k] < 0.85 || c.water > -Infinity || c.shore < 1.2 || c.site > 0 || c.rock > 0.5) return;
  // Longe da agua, para o deserto parecer deserto.
  if (!look && !BIOMES[k].pools && c.shore < 2.6) return;
  if (shape.mouthDistance(x, z, 6) < 5) return;
  const plans = plansNear(shape, s, x, z, 9);
  for (let h = 0.3; h < 13; h += 0.5) if (inside(plans, s, x, c.ground + h, z, 0.9)) return;
  // De frente para o lado mais aberto: o chao mais baixo e nada no caminho dos olhos.
  let yaw = 0, best = Infinity;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, dx = -Math.sin(a), dz = -Math.cos(a);
    let bad = look ? 6 * (1 - ((look.x - x) * dx + (look.z - z) * dz) / Math.hypot(look.x - x, look.z - z)) : 0;
    for (let d = 1; d <= 9; d += 1) {
      if (inside(plans, s, x + dx * d, c.ground + 1, z + dz * d, 0.2)) bad += 10 / d;
      if (d % 3 === 0) bad += Math.max(0, shape.ground(x + dx * d, z + dz * d) - c.ground - 0.3) * 2;
    }
    if (bad < best) { best = bad; yaw = a; }
  }
  const [vx, vz] = bareVoxel(shape, s, x, z);
  found.push({ x: vx, y: Math.floor(shape.ground((vx + 0.5) / s, (vz + 0.5) / s) * s), z: vz, yaw, pitch: -0.08 });
}

/** Lugares para ver uma construcao de frente, do melhor ao pior: perto da porta e sem arvore no caminho. */
export function viewsOf(shape: WorldShape, site: Site, s: number): Landing[] {
  const { def, x, z, r, turn, level } = site, away = Math.max(def.half * 1.42 + 2, def.half * 0.8 + def.high * 0.75);
  const plans = plansNear(shape, s, x, z, away + 4), front = (turn + 1) * (Math.PI / 2), others = shape.sitesNear(x, z, x, z, away + 4).filter((q) => q !== site);
  const found: (Landing & { bad: number })[] = [];
  for (const far of [away, away + 2, away + 4]) for (let i = 0; i < 16; i++) {
    const a = front + (i / 16) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a), px = x + dx * far, pz = z + dz * far, c = shape.column(px, pz);
    if (c.water > -Infinity || c.shore < 1.15 || others.some((q) => clearance(q, px, pz) < 0.8) || shape.mouthDistance(px, pz, 5) < 3) continue;
    if ([0.4, 1, 1.7, 2.3].some((h) => inside(plans, s, px, c.ground + h, pz, 0.8))) continue;
    let bad = Math.min(i, 16 - i) * 0.7 + Math.abs(c.ground - level) * 0.4;
    for (let d = far - 0.5; d > r * 0.7; d -= 0.7) for (const up of [1.6, 1.6 + (far - d) * 0.35]) {
      if (inside(plans, s, x + dx * d, c.ground + up, z + dz * d, 0.2)) bad += 0.8;
      if (up === 1.6 && shape.ground(x + dx * d, z + dz * d) > c.ground + 1.4) bad += 1;
    }
    const [vx, vz] = bareVoxel(shape, s, px, pz);
    found.push({
      bad, x: vx, z: vz, y: Math.floor(shape.ground((vx + 0.5) / s, (vz + 0.5) / s) * s),
      yaw: Math.atan2(dx, dz), pitch: Math.max(-0.1, Math.min(0.35, Math.atan((level + def.high * 0.4 - c.ground - 1.7) / far)))
    });
  }
  return found.sort((a, b) => a.bad - b.bad).slice(0, 8);
}
