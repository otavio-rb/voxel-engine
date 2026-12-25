import type { ChunkReadyEvent, EnginePlugin } from '@voxel/engine/worker';

type Voxel = [x: number, y: number, z: number, id: number];
const BUDGET_MS = 2;

export const liveVoxels: EnginePlugin = {
  name: 'live-voxels',
  setup(ctx) {
    const known = new Map<string, Voxel[]>();
    const queue: Voxel[] = [];
    const size = ctx.world.chunkSize;
    const keyOf = ([x, y, z]: Voxel) => [x, y, z].map((v) => Math.floor(v / size)).join(',');

    ctx.onMessage<Voxel[]>('live:voxels', (voxels) => {
      for (const voxel of voxels) {
        const key = keyOf(voxel);
        known.set(key, [...(known.get(key) ?? []), voxel]);
        queue.push(voxel);
      }
    });

    ctx.world.events.on<ChunkReadyEvent>('chunk:ready', ({ data }) => {
      const key = keyOf([data.startX, data.startY, data.startZ, 0]);
      for (const voxel of known.get(key) ?? []) queue.push(voxel);
    });

    ctx.on('fixedUpdate', () => {
      const started = performance.now();
      const dirty = new Set<string>(), borders = new Set<string>();
      while (queue.length > 0 && performance.now() - started < BUDGET_MS) {
        const [x, y, z, id] = queue.pop()!;
        ctx.world.setBlockFast(x, y, z, id, dirty, borders);
      }
      if (dirty.size > 0) ctx.world.flushDirtyChunks(dirty, borders);
    });
  }
};
