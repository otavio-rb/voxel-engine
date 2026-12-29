export interface DimensionAtmosphere {
  daySkyColor: number;
  nightSkyColor: number;
  horizonColor: number;
  ambientDayColor: number;
  ambientNightColor: number;
  fogColor?: number;
  fogNear?: number;
  fogFar?: number;
  hasDayNightCycle: boolean;
  hasClouds: boolean;
  cloudColor?: number;
  sunScale?: number;
  hasSun: boolean;
  hasMoon: boolean;
  starsVisible?: number; // 0.0 to 1.0
  ambientIntensity?: number;
  /** Keeps terrain lighting on even when the player disables shaders (airless worlds). */
  alwaysLit?: boolean;
  /** Fog color used while the camera is submerged (defaults to deep blue). */
  underwaterFogColor?: number;
  /** Whether sunlight lights the terrain (false for enclosed worlds). Default true. */
  hasSkyLight?: boolean;
  /** Minimum terrain brightness (0-1) in total darkness. Default 0.03. */
  minLight?: number;
  /** Cor da luz direta do sol com ele a pino. Default `0xfff0cf` (branco quente). */
  sunColor?: number;
  /** Cor da luz direta com o sol no horizonte. Default `0xffa64a` (ambar). */
  sunHorizonColor?: number;
}

export interface DimensionPhysics {
  /** Base downward gravity acceleration per frame (standard overworld is 0.008) */
  gravity: number;
  /** Air/ground friction multiplier (standard is 0.9) */
  friction?: number;
  /** Jump impulse boost (e.g. 1.0 for normal, 1.4 for low gravity) */
  jumpForce?: number;
}

export interface DimensionDefinition {
  /** Unique identifier (lowercase) */
  readonly id: string;
  /** Human-readable display name */
  readonly name: string;
  /** ID of the registered WorldGenerator in WorldGeneratorRegistry */
  readonly generatorId: string;
  /** Explicit default spawn point and orientation for this dimension */
  readonly spawnPoint?: { x: number; y: number; z: number; yaw?: number; pitch?: number };
  /** Environmental physics. `ctx.switchDimension` applies the gravity; the rest is only stored. */
  readonly physics: DimensionPhysics;
  /** Atmospheric lighting, sky dome and fog */
  readonly atmosphere: DimensionAtmosphere;
}

/** Used when no dimension is registered: plain daylight surface world. */
export const DEFAULT_DIMENSION: DimensionDefinition = {
  id: 'default',
  name: 'Default',
  generatorId: 'default',
  physics: {
    gravity: 0.008,
    friction: 0.9,
    jumpForce: 0.16
  },
  atmosphere: {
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
  }
};
