import { runEngineWorker, voxelPhysics } from '@voxel/engine/worker';
import { gameModesPlugin } from '../../shared/gameModes';
import { HotbarPlugin } from '../../shared/hotbar';
import { registerGameContent } from '../content';
import { BlockType } from '../../shared/content/blocks';
import { gamePlugins } from '../plugins';
import ChunkWorker from './chunk.worker.ts?worker';

// Sorteada aqui, e nao na engine: o ponto de nascer depende dela.
const seed = Math.floor(Math.random() * 100_000);

runEngineWorker({
  setup: () => registerGameContent(seed),
  createChunkWorker: () => new ChunkWorker(),
  plugins: [
    new HotbarPlugin([
      BlockType.Grass, BlockType.Stone, BlockType.Moss, BlockType.Wood, BlockType.Leaves,
      BlockType.VictoriaRegia, BlockType.SporeBlossom, BlockType.CaveFlower, BlockType.BigDripleaf
    ]),
    gameModesPlugin,
    ...gamePlugins
  ],
  // Forca bastante para mover madeira e nao mover pedra.
  physics: voxelPhysics({ gravity: 14, pushForce: 12_000 }),
  world: { seed, initialDimension: 'overworld' },
  spawnPoint: { x: 0, y: 40, z: 0 }
});
