import { blockRegistry, worldGeneratorRegistry, type ChunkContext } from '@voxel/engine/chunk-worker';

export function registerContent(): void {
  blockRegistry.register({ id: 1, name: 'stone', color: 0x8a8d93 });
  blockRegistry.register({ id: 2, name: 'grass', color: 0x6aa84f });
  blockRegistry.register({
    id: 3, name: 'water', color: 0x2f86d8,
    solid: false, opaque: false, transparent: true, fluid: true, flows: true, swimmable: true
  });

  worldGeneratorRegistry.register({
    id: 'default',
    generate(ctx: ChunkContext) {
      for (let x = ctx.startX; x < ctx.endX; x++) {
        for (let z = ctx.startZ; z < ctx.endZ; z++) {
          const height = Math.floor(24 + ctx.octaveBaseNoise(x, z, 1, 4) * 14);
          for (let y = ctx.startY; y < ctx.endY; y++) {
            if (y < height) ctx.setBlock(x, y, z, 1);
            else if (y === height) ctx.setBlock(x, y, z, 2);
            else if (y <= 20) ctx.setBlock(x, y, z, 3);
          }
        }
      }
    }
  });
}
