import type { Environment } from '@voxel/engine/worker';
import { Color, Vector2 } from 'three';

export type WeatherType = 'clear' | 'rain' | 'storm' | 'tornado' | 'sandstorm';

export interface WeatherPreset {
  type: WeatherType;
  name: string;
  label: string;
  environment: Environment;
  /** Wind strength (blocks per second) */
  windSpeed: number;
  /** Direction vector of the wind (normalized 2D xz) */
  windDir: Vector2;
  /** Rain droplet emission rate (0 to 1) */
  rainIntensity: number;
  /** Sandstorm particle rate (0 to 1) */
  sandIntensity: number;
  /** Average seconds between natural lightning strikes (0 = none) */
  lightningInterval: number;
}

export const WEATHER_PRESETS: Record<WeatherType, WeatherPreset> = {
  clear: {
    type: 'clear',
    name: 'clear',
    label: 'Céu Limpo',
    environment: {
      cloudCover: 0.0,
      cloudColor: new Color(0xffffff),
      skyColor: new Color(0x87ceeb),
      fogNear: 128,
      fogFar: 256,
      fogColor: new Color(0x87ceeb),
      daylight: 1.0,
      flash: 0,
      waterRoughness: 0.0
    },
    windSpeed: 2.0,
    windDir: new Vector2(1, 0.2).normalize(),
    rainIntensity: 0.0,
    sandIntensity: 0.0,
    lightningInterval: 0,
  },
  rain: {
    type: 'rain',
    name: 'rain',
    label: 'Chuva',
    environment: {
      cloudCover: 0.75,
      cloudColor: new Color(0x7c8594),
      skyColor: new Color(0x62738a),
      fogNear: 45,
      fogFar: 140,
      fogColor: new Color(0x6e7b8c),
      daylight: 0.65,
      flash: 0,
      waterRoughness: 0.25
    },
    windSpeed: 8.0,
    windDir: new Vector2(0.8, 0.6).normalize(),
    rainIntensity: 0.75,
    sandIntensity: 0.0,
    lightningInterval: 35,
  },
  storm: {
    type: 'storm',
    name: 'storm',
    label: 'Tempestade de Raios',
    environment: {
      cloudCover: 0.98,
      cloudColor: new Color(0x222630),
      skyColor: new Color(0x2a313d),
      fogNear: 25,
      fogFar: 90,
      fogColor: new Color(0x28303d),
      daylight: 0.22,
      flash: 0,
      waterRoughness: 0.9
    },
    windSpeed: 18.0,
    windDir: new Vector2(0.7, 0.7).normalize(),
    rainIntensity: 1.0,
    sandIntensity: 0.0,
    lightningInterval: 6,
  },
  tornado: {
    type: 'tornado',
    name: 'tornado',
    label: 'Tempestade com Tornado',
    environment: {
      cloudCover: 1.0,
      cloudColor: new Color(0x181a20),
      skyColor: new Color(0x20242c),
      fogNear: 18,
      fogFar: 75,
      fogColor: new Color(0x1f242d),
      daylight: 0.16,
      flash: 0,
      waterRoughness: 1.0
    },
    windSpeed: 32.0,
    windDir: new Vector2(0.9, 0.4).normalize(),
    rainIntensity: 0.85,
    sandIntensity: 0.0,
    lightningInterval: 4,
  },
  sandstorm: {
    type: 'sandstorm',
    name: 'sandstorm',
    label: 'Tempestade de Areia',
    environment: {
      cloudCover: 0.05,
      cloudColor: new Color(0xd9b37c),
      skyColor: new Color(0xc89855),
      fogNear: 12,
      fogFar: 48,
      fogColor: new Color(0xb58242),
      daylight: 0.42,
      flash: 0,
      waterRoughness: 0.65
    },
    windSpeed: 28.0,
    windDir: new Vector2(-0.9, 0.4).normalize(),
    rainIntensity: 0.0,
    sandIntensity: 1.0,
    lightningInterval: 0,
  }
};
