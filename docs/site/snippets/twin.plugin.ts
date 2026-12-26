import type { EnginePlugin } from '@voxel/engine/worker';

interface Reading { room: string; celsius: number }
type Box = [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number];

const ROOMS: Record<string, Box> = { office: [0, 1, 0, 8, 1, 6], lab: [9, 1, 0, 16, 1, 6] };
const FIRST_COLOR = 20, STEPS = 8;

export const twinPlugin: EnginePlugin = {
  name: 'twin',
  setup(ctx) {
    ctx.onMessage<Reading>('sensor', ({ room, celsius }) => {
      const box = ROOMS[room];
      if (!box) return;
      const step = Math.min(STEPS - 1, Math.max(0, Math.floor((celsius - 16) / 2)));
      const dirty = new Set<string>(), borders = new Set<string>();
      for (let x = box[0]; x <= box[3]; x++) for (let y = box[1]; y <= box[4]; y++) for (let z = box[2]; z <= box[5]; z++) {
        ctx.world.setBlockFast(x, y, z, FIRST_COLOR + step, dirty, borders);
      }
      ctx.world.flushDirtyChunks(dirty, borders);
    });
  }
};
