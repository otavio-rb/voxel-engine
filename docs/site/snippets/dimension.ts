import { dimensionRegistry } from '@voxel/engine/worker';

export function registerDimensions(): void {
  dimensionRegistry.register({
    id: 'moon',
    name: 'Moon',
    generatorId: 'craters',
    spawnPoint: { x: 0, y: 60, z: 0, yaw: 0, pitch: -0.3 },
    physics: { gravity: 0.0013, jumpForce: 0.16 },
    atmosphere: {
      skyType: 'space',
      daySkyColor: 0x05060a, nightSkyColor: 0x05060a, horizonColor: 0x0b0d14,
      ambientDayColor: 0xffffff, ambientNightColor: 0x404a60,
      hasDayNightCycle: true, hasClouds: false, hasSun: true, hasMoon: false,
      starsVisible: 1, alwaysLit: true
    }
  });
}
