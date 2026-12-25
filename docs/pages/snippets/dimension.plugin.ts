import { dimensionRegistry, type EnginePlugin } from '@voxel/engine/worker';
import { Vector3 } from 'three';

export const travelPlugin: EnginePlugin = {
  name: 'travel',
  setup(ctx) {
    ctx.commands.register('/moon', () => {
      const moon = dimensionRegistry.get('moon');
      if (!moon) return;
      ctx.world.switchDimension(moon, new Vector3(0, 60, 0));
      ctx.player?.setGravity(moon.physics.gravity);
      ctx.teleportToSpawn();
    });
  }
};
