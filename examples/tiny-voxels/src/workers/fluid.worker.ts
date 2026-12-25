import { runFluidWorker } from '@voxel/engine/chunk-worker';
import { registerTerrainContent } from '../content/terrain';

runFluidWorker({ setup: registerTerrainContent });
