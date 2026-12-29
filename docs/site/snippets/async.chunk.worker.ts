import { runChunkWorker, worldGeneratorRegistry } from '@voxel/engine/chunk-worker';
import { registerBlocks } from './blocks';

const TILE = 256, HEIGHT = 128;
const tiles = new Map<string, Uint8Array>();

const keyOf = (x: number, z: number) => `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`;

runChunkWorker({
  setup() {
    registerBlocks();
    worldGeneratorRegistry.register({
      id: 'default',

      async prepare({ startX, startZ }, signal) {
        const key = keyOf(startX, startZ);
        if (tiles.has(key)) return;
        const response = await fetch(`/tiles/${key}.bin`, { signal });
        if (!response.ok) throw new Error(`/tiles/${key}.bin: ${response.status}`);
        tiles.set(key, new Uint8Array(await response.arrayBuffer()));
      },

      generate(ctx) {
        const tile = tiles.get(keyOf(ctx.startX, ctx.startZ))!;
        for (let y = Math.max(0, ctx.startY); y < Math.min(HEIGHT, ctx.endY); y++) {
          for (let z = ctx.startZ; z < ctx.endZ; z++) {
            for (let x = ctx.startX; x < ctx.endX; x++) {
              const id = tile[(y * TILE + (z & (TILE - 1))) * TILE + (x & (TILE - 1))];
              if (id > 0) ctx.setBlock(x, y, z, id);
            }
          }
        }
      }
    });
  }
});
