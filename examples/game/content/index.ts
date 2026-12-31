import { registerEntities } from '../../shared/content/entities';
import { registerDimensions } from './dimensions';
import { registerTerrainContent } from './terrain';

export { registerTerrainContent };

/** Everything the engine worker needs, for a world of this seed. Each worker has its own registries. */
export function registerGameContent(seed: number): void {
  registerTerrainContent();
  registerDimensions(seed);
  registerEntities();
}
