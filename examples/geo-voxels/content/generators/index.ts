import { worldGeneratorRegistry } from '@voxel/engine/chunk-worker';
import { registerGenerators as registerSharedGenerators } from '../../../shared/content/generators';
import { GeoWorldGenerator } from './GeoWorldGenerator';

export function registerGenerators(): void {
  // Google Photorealistic 3D Tiles
  for (const preset of ['paulista_masp', 'trianon', 'cristo', 'congresso']) {
    worldGeneratorRegistry.register(new GeoWorldGenerator(preset));
  }
  registerSharedGenerators();
}
