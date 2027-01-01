import { registerEntities } from '../../shared/content/entities';
import { registerDimensions } from './dimensions';
import { registerTerrainContent } from './terrain';

export { registerTerrainContent };

/** Everything the engine worker needs. Each worker has its own registries. */
export function registerGameContent(): void {
  registerTerrainContent();
  registerDimensions();
  registerEntities();
}
