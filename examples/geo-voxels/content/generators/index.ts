import { AIR, volumeGenerator, worldGeneratorRegistry, type VoxelVolume } from '@voxel/engine/chunk-worker';
import { registerGenerators as registerSharedGenerators } from '../../../shared/content/generators';
import { rgbToGeoBlockId } from '../blocks';
import { GEO_GRID_HALF_XZ, GEO_GRID_SIZE_XZ, GEO_GRID_SIZE_Y, SURFACE_VOXEL_Y, google3DTilesVoxelizer } from './Google3DTilesVoxelizer';

const GROUND = rgbToGeoBlockId(58, 60, 64);
const ASPHALT = rgbToGeoBlockId(45, 45, 48);

/** Um lugar real: o chunk espera o volume dele, e em volta segue um chao liso. */
function placeGenerator(id: string) {
  let volume: VoxelVolume | undefined;
  return volumeGenerator({
    id,
    volume: () => volume,
    outside: (_x, y) => y < 0 || y > SURFACE_VOXEL_Y ? AIR : y === SURFACE_VOXEL_Y ? ASPHALT : GROUND,
    async prepare() {
      volume ??= {
        size: [GEO_GRID_SIZE_XZ, GEO_GRID_SIZE_Y, GEO_GRID_SIZE_XZ],
        origin: [-GEO_GRID_HALF_XZ, 0, -GEO_GRID_HALF_XZ],
        empty: AIR,
        voxels: await google3DTilesVoxelizer.ensurePresetLoaded(id)
      };
    }
  });
}

export function registerGenerators(): void {
  // Google Photorealistic 3D Tiles
  for (const preset of ['paulista_masp', 'trianon', 'cristo', 'congresso']) {
    worldGeneratorRegistry.register(placeGenerator(preset));
  }
  registerSharedGenerators();
}
