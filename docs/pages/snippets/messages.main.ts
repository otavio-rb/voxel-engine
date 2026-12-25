import type { VoxelEngine } from '@voxel/engine';

export function bindSurvey(engine: VoxelEngine): void {
  engine.on<{ total: number }>('survey:counted', ({ total }) => console.log(total));
  engine.send('survey:count', { x: 0, z: 0, radius: 16 });
}
