import type { VoxelColliderWorld } from '../physics/AABBPhysics';

/** O mundo como um bicho o sente: o que segura, o que molha. */
export interface TerrainWorld extends VoxelColliderWorld {
  isBlockFluid(x: number, y: number, z: number): boolean;
}

/**
 * Topo do chao na coluna `(x, z)`, procurado de `y + up` ate `y - down`. `null` se nao ha chao nessa
 * faixa, ou se ela ja comeca dentro de um solido (parede).
 */
export function groundNear(world: VoxelColliderWorld, x: number, y: number, z: number, up: number, down: number): number | null {
  const bx = Math.floor(x), bz = Math.floor(z), top = Math.floor(y + up);
  if (world.isBlockSolid(bx, top, bz)) return null;
  for (let by = top - 1; by >= Math.floor(y - down); by--) if (world.isBlockSolid(bx, by, bz)) return by + 1;
  return null;
}

/** Superficie do fluido que contem `(x, y, z)`, ou `null` fora dele. */
export function fluidSurface(world: TerrainWorld, x: number, y: number, z: number, limit: number): number | null {
  const bx = Math.floor(x), bz = Math.floor(z);
  let by = Math.floor(y);
  if (!world.isBlockFluid(bx, by, bz)) return null;
  for (let i = 0; i < limit && world.isBlockFluid(bx, by + 1, bz); i++) by++;
  return by + 1;
}

/** Diferenca entre dois angulos, de -PI a PI. */
export function angleTo(from: number, to: number): number {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
}
