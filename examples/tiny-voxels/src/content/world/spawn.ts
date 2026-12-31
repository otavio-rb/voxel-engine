import { RNG } from '@voxel/engine/worker';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { WorldShape } from './shape';
import { bladeAt, propIn, treeIn } from './TinyWorldGenerator';
import { PROP_CELL, PROP_REACH } from './props';
import { TREE_CELL, TREE_REACH } from './trees';
import { bridgeOver } from './buildings';
import { eachCell } from './noise';
import type { Plan } from './plan';
import { PLAYER_BODY } from '../../config';

export interface Spawn { x: number; y: number; z: number; yaw: number; pitch: number }

/**
 * O primeiro lugar que se ve, em voxels: a margem de um lago, com a vista da agua livre e arvores
 * do outro lado. Sai da propria forma do mundo, sem esperar chunk nenhum.
 */
export function findSpawn(seed: number, s: number): Spawn {
  const shape = new WorldShape(new SimplexNoise(new RNG(seed)), seed);
  // O lago da cachoeira vem primeiro, e nele a margem de onde ela aparece do outro lado.
  const fall = shape.homeFall();
  const ponds = shape.pondsNear(-90, -90, 90, 90, 0)
    .map(p => ({ p, score: shape.pondAppeal(p) + (p === fall?.pond ? 3 : 0) }))
    .sort((a, b) => b.score - a.score).slice(0, 5);

  let best: (Spawn & { score: number }) | null = null;
  for (const { p, score } of ponds) {
    const plans = plansNear(shape, s, p.x, p.z, 14, p.r * 2);
    const look = p === fall?.pond ? fall : p;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, r = p.r * 1.45, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      const c = shape.column(x, z);
      if (c.water > -Infinity || c.rock > 0.5 || c.ground > p.level + 1.8) continue;
      const eye = c.ground + PLAYER_BODY.eyes;
      // Do olho ate o meio do lago, e um passo para tras: nada na frente do rosto.
      let clear = !inside(plans, s, x + Math.cos(a) * 0.8, eye, z + Math.sin(a) * 0.8);
      // Ceu aberto em cima: a engine procura o chao de cima para baixo, e pararia numa copa.
      for (let h = 0; h < 13 && clear; h += 0.4) clear = !inside(plans, s, x, eye + h, z, 0.8);
      for (let k = 0; k <= 10 && clear; k++) {
        const t = k / 10, px = x + (p.x - x) * t, pz = z + (p.z - z) * t, py = eye + (p.level + 0.8 - eye) * t;
        clear = !inside(plans, s, px, py, pz) && (k > 3 || !inside(plans, s, px, c.ground + 0.8, pz)) && shape.ground(px, pz) < c.ground + 0.2;
      }
      if (!clear) continue;
      const far = plans.filter(q => (q.maxY - q.minY) / s > 4 && ((q.minX + q.maxX) / 2 / s - p.x) * Math.cos(a) + ((q.minZ + q.maxZ) / 2 / s - p.z) * Math.sin(a) < -p.r * 0.4).length;
      // Sol de leste para oeste: de lado e onde a luz desenha o volume das copas.
      const total = score + Math.min(6, far) * 0.12 + Math.abs(Math.sin(a)) * 0.35 - (bridgeOver(p) ? 0 : 0.1) +
        (p === fall?.pond ? (Math.cos(a) * fall.fx + Math.sin(a) * fall.fz) * 1.2 : 0);
      if (best && best.score >= total) continue;
      const [vx, vz] = bareVoxel(shape, s, x, z);
      best = { score: total, x: vx, y: Math.round((c.ground + 3) * s), z: vz, yaw: Math.atan2(x - look.x, z - look.z), pitch: -0.1 };
    }
  }
  return best ?? { x: 0, y: Math.round((shape.ground(0, 0) + 3) * s), z: 0, yaw: 0, pitch: 0 };
}

/** Coluna sem capim perto do ponto: a busca de chao seco da engine recusa topo que nao colide. */
export function bareVoxel(shape: WorldShape, s: number, x: number, z: number): [number, number] {
  const cx = Math.round(x * s), cz = Math.round(z * s);
  for (let r = 0; r < 12; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
    const wx = cx + dx, wz = cz + dz;
    if (bladeAt(wx, wz, s, shape.column((wx + 0.5) / s, (wz + 0.5) / s), shape.seed) === 0) return [wx, wz];
  }
  return [cx, cz];
}

/** As arvores e os objetos a ate `reach` metros do ponto. */
export function plansNear(shape: WorldShape, s: number, x: number, z: number, reach: number, props = reach): Plan[] {
  const plans: Plan[] = [], add = (q: Plan | null) => { if (q) plans.push(q); };
  eachCell(x - reach, z - reach, x + reach, z + reach, TREE_CELL, TREE_REACH, (cx, cz) => add(treeIn(shape, s, cx, cz)));
  eachCell(x - props, z - props, x + props, z + props, PROP_CELL, PROP_REACH, (cx, cz) => add(propIn(shape, s, cx, cz)));
  return plans;
}

export const inside = (plans: Plan[], s: number, x: number, y: number, z: number, margin = 0.35) => plans.some(p => p.covers(x * s, y * s, z * s, margin * s));
