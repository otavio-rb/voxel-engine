import { runEngineWorker } from '@voxel/engine/worker';
import { registerContent } from './content';

runEngineWorker({
  setup: registerContent,
  createChunkWorker: () => new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module' }),
  hotbar: [1, 2, 3],
  spawnPoint: { x: 0, y: 60, z: 0 }
});
