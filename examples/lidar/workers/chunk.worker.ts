import { runChunkWorker } from '@voxel/engine/chunk-worker';
import { registerContent, setVolume } from '../content';

runChunkWorker({ setup: registerContent });

// O volume chega por mensagem, e nao por um job de chunk: intercepta antes da engine.
const handleJob = self.onmessage!;
self.onmessage = (e: MessageEvent) => {
  if (e.data?.type === 'lidar:volume') setVolume(e.data);
  else handleJob.call(self, e);
};
