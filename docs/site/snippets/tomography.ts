import { AIR, generatorData, volumeGenerator, type DenseVolume } from '@voxel/engine/chunk-worker';

const SOFT = 1, BONE = 2;

export const scanGenerator = volumeGenerator({
  id: 'scan',
  volume: () => generatorData<DenseVolume>('scan'),
  block: (value) => value < -200 ? AIR : value > 300 ? BONE : SOFT
});
