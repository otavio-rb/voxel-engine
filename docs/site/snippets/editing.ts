import { AIR, raycastVoxel, type EngineContext } from '@voxel/engine/worker';
import { Vector3 } from 'three';

export function editExamples(ctx: EngineContext): void {
  const { world, camera } = ctx;

  world.setBlockAt(10, 40, 10, 1);
  world.setBlockAt(10, 41, 10, AIR);

  const removed = world.editSphere({ x: 0, y: 30, z: 0 }, 6, 'destroy');
  world.editSphere({ x: 0, y: 30, z: 0 }, 8, 'paint', 2);
  ctx.emitToMain('dug', { voxels: removed.length });

  const dirty = new Set<string>(), borders = new Set<string>();
  for (let x = 0; x < 64; x++) for (let z = 0; z < 64; z++) world.setBlockFast(x, 50, z, 1, dirty, borders);
  world.flushDirtyChunks(dirty, borders);

  const hit = raycastVoxel(world, camera.position, camera.getWorldDirection(new Vector3()), 200);
  if (hit) ctx.emitToMain('picked', { x: hit.blockPos.x, y: hit.blockPos.y, z: hit.blockPos.z, id: hit.blockType });
}
