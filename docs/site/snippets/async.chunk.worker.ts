import { runChunkWorker, worldGeneratorRegistry } from '@voxel/engine/chunk-worker';
import type { ChunkJobData } from '@voxel/engine/worker';
import { registerBlocks } from './blocks';

const TILE = 256, HEIGHT = 128;
const tiles = new Map<string, Promise<Uint8Array | null>>();
const ready = new Map<string, Uint8Array | null>();

const keyOf = (x: number, z: number) => `${Math.floor(x / TILE)}_${Math.floor(z / TILE)}`;

function loadTile(key: string): Promise<Uint8Array | null> {
  let tile = tiles.get(key);
  if (!tile) {
    tile = fetch(`/tiles/${key}.bin`)
      .then(async (response) => response.ok ? new Uint8Array(await response.arrayBuffer()) : null)
      .catch(() => null)
      .then((data) => { ready.set(key, data); return data; });
    tiles.set(key, tile);
  }
  return tile;
}

runChunkWorker({
  setup() {
    registerBlocks();
    worldGeneratorRegistry.register({
      id: 'default',
      generate(ctx) {
        const tile = ready.get(keyOf(ctx.startX, ctx.startZ));
        if (!tile) return;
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

const handleJob = self.onmessage!;
self.onmessage = async (event: MessageEvent<ChunkJobData>) => {
  const { existingBlocks, startX, startZ } = event.data;
  if (!existingBlocks) await loadTile(keyOf(startX, startZ));
  handleJob.call(self, event);
};
