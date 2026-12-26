import { dimensionRegistry, runEngineWorker } from '@voxel/engine/worker';
import ChunkWorker from './chunk.worker.ts?worker';
import { registerContent } from '../content';
import { lidarPlugin } from '../plugin';
import { CHUNK, WORLD_CHUNKS_Y } from '../settings';

/** Cada chunk worker guarda uma copia do volume: dois ja geram mais rapido do que a camera voa. */
const chunkWorkers: Worker[] = [];

function setup(): void {
  registerContent();
  dimensionRegistry.register({
    id: 'lidar',
    name: 'Levantamento',
    generatorId: 'lidar',
    physics: { gravity: 0.008 },
    // Luz fixa e neutra: a cor do voxel e o dado, e nao pode mudar com a hora do dia.
    atmosphere: {
      skyType: 'skybox',
      daySkyColor: 0x9fb8cc, nightSkyColor: 0x9fb8cc, horizonColor: 0xc9d6df,
      ambientDayColor: 0xffffff, ambientNightColor: 0xffffff, ambientIntensity: 0.9,
      fogNear: 300, fogFar: 420,
      hasDayNightCycle: false, hasClouds: false, hasSun: true, hasMoon: false,
      alwaysLit: true, minLight: 0.5
    }
  });
}

runEngineWorker({
  setup,
  createChunkWorker: () => {
    const worker = new ChunkWorker();
    chunkWorkers.push(worker);
    return worker;
  },
  plugins: [lidarPlugin(chunkWorkers)],
  world: {
    initialDimension: 'lidar',
    workerCount: 2,
    chunkSize: CHUNK,
    // Mini voxels: um raio por pixel sai mais barato do que malhar meio milhao deles.
    chunkRenderer: 'raymarch',
    renderDistance: 14,
    verticalRenderDistance: WORLD_CHUNKS_Y - 1,
    chunkYRange: [0, WORLD_CHUNKS_Y - 1],
    surfacePinRange: null,
    fluidSimulation: 'none',
    chunkRiseAnimation: false
  }
});
