import { dimensionRegistry } from '@voxel/engine/worker';

export function registerDimensions(): void {
  dimensionRegistry.register({
    id: 'micro_world',
    name: 'Micro Voxel World',
    generatorId: 'micro_terrain',
    physics: {
      gravity: 0.008,
      friction: 0.9,
      jumpForce: 0.16
    },
    atmosphere: {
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
