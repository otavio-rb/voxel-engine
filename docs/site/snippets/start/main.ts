import { VoxelEngine, type EngineStats } from '@voxel/engine';

const canvas = document.querySelector('canvas')!;
const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
const engine = new VoxelEngine({ canvas, worker });

engine.on<EngineStats>('stats', ({ fps, loadedChunks }) => {
  document.title = `${Math.round(fps)} FPS, ${loadedChunks} chunks`;
});
canvas.addEventListener('click', () => engine.lockPointer());

engine.start({ flight: true });
