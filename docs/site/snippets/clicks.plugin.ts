import { VoxelTool, type EnginePlugin } from '@voxel/engine/worker';

export const buildPlugin: EnginePlugin = {
  name: 'build',
  setup(ctx) {
    const tool = new VoxelTool(ctx, {
      material: 1,
      before: (edit) => {
        if (edit.center.y < 4) return false; // o piso do mundo nao se edita
        if (edit.action === 'remove') edit.radius = 3;
      }
    });
    tool.listen(ctx);
  }
};
