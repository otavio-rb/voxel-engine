import { runChunkWorker } from '@voxel/engine/chunk-worker';
import { registerContent } from '../content';

runChunkWorker({ setup: registerContent });
