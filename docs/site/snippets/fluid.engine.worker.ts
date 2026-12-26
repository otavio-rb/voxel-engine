import { runEngineWorker } from '@voxel/engine/worker';
import { registerFluids } from './fluid.blocks';

runEngineWorker({
  setup: registerFluids,
  createChunkWorker: () => new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module' }),
  createFluidWorker: () => new Worker(new URL('./fluid.worker.ts', import.meta.url), { type: 'module' }),
  world: { chunkRenderer: 'raymarch', fluidSimulation: 'volume' }
});
