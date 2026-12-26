import { AIR, type EnginePlugin } from '@voxel/engine/worker';

export const surveyPlugin: EnginePlugin = {
  name: 'survey',
  setup(ctx) {
    ctx.onMessage<{ x: number; z: number; radius: number }>('survey:count', ({ x, z, radius }) => {
      let total = 0;
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          for (let y = 0; y < 64; y++) if (ctx.world.getBlock(x + dx, y, z + dz) !== AIR) total++;
        }
      }
      ctx.emitToMain('survey:counted', { total });
    });
  }
};
