import type { ChunkContext, WorldGenerator } from '@voxel/engine/chunk-worker';

export interface ElevationGrid {
  width: number;
  depth: number;
  metres: Float32Array;
  seaLevel: number;
}

export const elevationGenerator = (grid: ElevationGrid): WorldGenerator => ({
  id: 'elevation',
  generate(ctx: ChunkContext) {
    for (let z = Math.max(0, ctx.startZ); z < Math.min(grid.depth, ctx.endZ); z++) {
      for (let x = Math.max(0, ctx.startX); x < Math.min(grid.width, ctx.endX); x++) {
        const top = Math.floor(grid.metres[z * grid.width + x]);
        for (let y = ctx.startY; y < ctx.endY; y++) {
          if (y <= top) ctx.setBlock(x, y, z, 1);
          else if (y <= grid.seaLevel) ctx.setBlock(x, y, z, 5);
        }
      }
    }
  }
});
