import type { VoxelEngine } from '@voxel/engine';
import type { DenseVolume } from '@voxel/engine/chunk-worker';

export function showVolume(engine: VoxelEngine, voxels: Uint8Array, size: DenseVolume['size']): void {
  engine.setGeneratorData<DenseVolume>('scan', { size, voxels });
  engine.regenerateWorld('scan');
}
