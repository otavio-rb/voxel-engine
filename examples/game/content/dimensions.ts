import { registerDimensions as registerOtherDimensions } from '../../shared/content/dimensions';
import { findSpawn } from '../../shared/content/generators/overworldSearch';
import { surfaceOfSeed } from '../../shared/content/surface';
import { gameDimensions } from '../../shared/gameDimensions';

export function registerDimensions(seed: number): void {
  const spawn = findSpawn(surfaceOfSeed(seed));

  // ── Overworld (Standard surface dimension) ──────────────────────────
  gameDimensions.register({
    id: 'overworld',
    name: 'Overworld (Superfície)',
    description: 'Mundo primordial com 17 biomas, montanhas, vulcões, oceanos e ciclo dia/noite.',
    generatorId: 'standard',
    coordinateScale: 1.0,
    defaultSpawnY: 42,
    spawnPoint: { x: spawn.x, y: spawn.y + 3, z: spawn.z, yaw: spawn.yaw, pitch: 0 },
    accentColor: 0x4488ff,
    physics: {
      gravity: 0.008,
      friction: 0.9,
      jumpForce: 0.16
    },
    atmosphere: {
      skyType: 'skybox',
      daySkyColor: 0x87ceeb,
      nightSkyColor: 0x050510,
      horizonColor: 0xffa07a,
      ambientDayColor: 0x87ceeb,
      ambientNightColor: 0x0c0c20,
      fogNear: 128.0,
      fogFar: 256.0,
      hasDayNightCycle: true,
      hasClouds: true,
      cloudColor: 0xffffff,
      sunScale: 1.5,
      hasSun: true,
      hasMoon: true,
      starsVisible: 0.0,
      ambientIntensity: 0.7
    },
    celestial: {
      allowStars: true,
      allowPlanets: true,
      allowBlackHoles: true
    }
  });

  registerOtherDimensions();
}
