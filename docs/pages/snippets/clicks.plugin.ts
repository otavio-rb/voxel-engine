import { raycastVoxel, type EnginePlugin } from '@voxel/engine/worker';
import { Vector3 } from 'three';

export const buildPlugin: EnginePlugin = {
  name: 'build',
  setup(ctx) {
    const direction = new Vector3();
    ctx.on<number>('mousedown', (button) => {
      const hit = raycastVoxel(ctx.world, ctx.camera.position, ctx.camera.getWorldDirection(direction), 8);
      if (!hit) return;
      if (button === 0) ctx.world.destroyBlock(hit.point, hit.faceNormal);
      if (button === 2) ctx.world.addBlock(hit.point, hit.faceNormal, 1);
    });
  }
};
