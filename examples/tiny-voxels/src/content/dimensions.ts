import { dimensionRegistry } from '@voxel/engine/worker';
import { SURFACE_BLOCK_Y, VOXELS_PER_BLOCK } from '../config';

export function registerDimensions(): void {
  dimensionRegistry.register({
    id: 'micro_world',
    name: 'Micro Voxel World',
    description: 'Mundo procedural em alta resolução com micro-detalhes, terraços geológicos e vegetação densa.',
    generatorId: 'micro_terrain',
    coordinateScale: 1.0,
    defaultSpawnY: (SURFACE_BLOCK_Y + 6) * VOXELS_PER_BLOCK,
    accentColor: 0x00f0ff,
    physics: {
      gravity: 0.008,
      friction: 0.9,
      jumpForce: 0.16
    },
    atmosphere: {
      skyType: 'skybox',
      daySkyColor: 0x86c5ff,
      nightSkyColor: 0x0a0c16,
      horizonColor: 0xe0e8f5,
      ambientDayColor: 0xb4d6ff,
      ambientNightColor: 0x14182b,
      // No raymarch a engine fecha a nevoa antes da borda carregada, qualquer que seja a
      // faixa pedida aqui (ver ProceduralWorld.raymarchReach).
      hasDayNightCycle: true,
      hasClouds: true,
      cloudColor: 0xffffff,
      sunScale: 1.2,
      hasSun: true,
      hasMoon: true,
      starsVisible: 0,
      ambientIntensity: 0.95,
      minLight: 0.04,
      sunColor: 0xffe6b8,
      sunHorizonColor: 0xffa64a
    }
  });
}
