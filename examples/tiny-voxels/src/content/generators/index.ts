import { worldGeneratorRegistry } from '@voxel/engine/chunk-worker';
import { TinyWorldGenerator } from '../world/TinyWorldGenerator';

export function registerGenerators(): void {
  worldGeneratorRegistry.register(new TinyWorldGenerator());
}

export { TinyWorldGenerator };
