import { runFluidWorker } from '@voxel/engine/chunk-worker';
import { registerFluids } from './fluid.blocks';

runFluidWorker({ setup: registerFluids, stepsPerSecond: 25 });
