import { Color } from 'three';

/** O que muda no ar por cima da atmosfera da dimensao: nuvens, luz, nevoa e agitacao da agua. */
export interface Environment {
  /** 0 e ceu limpo, 1 e encoberto. */
  cloudCover: number;
  /** Tinge as nuvens. `null` deixa a cor da dimensao, aqui e nas cores abaixo. */
  cloudColor: Color | null;
  skyColor: Color | null;
  /** Nevoa, em blocos. `null` deixa a da dimensao. */
  fogNear: number | null;
  fogFar: number | null;
  fogColor: Color | null;
  /** Multiplica a luz do sol e a ambiente. */
  daylight: number;
  /** Clarao no ceu inteiro, de 0 a 1. */
  flash: number;
  /** Agitacao da superficie da agua, de 0 a 1. */
  waterRoughness: number;
}

/** So a atmosfera da dimensao. */
export const clearEnvironment = (): Environment => ({
  cloudCover: 0, cloudColor: null, skyColor: null, fogNear: null, fogFar: null, fogColor: null,
  daylight: 1, flash: 0, waterRoughness: 0
});

/** Um ponto da passagem de `from` para `to`: 0 e o primeiro, 1 e o segundo. O que um lado deixa `null` nao mistura: vale o de `to`. */
export function blendEnvironment(from: Environment, to: Environment, t: number): Environment {
  const number = <T extends number | null>(a: T, b: T): T => (a === null || b === null ? b : a + (b - a) * t) as T;
  const color = (a: Color | null, b: Color | null) => (a && b ? a.clone().lerp(b, t) : b?.clone() ?? null);
  return {
    cloudCover: number(from.cloudCover, to.cloudCover),
    cloudColor: color(from.cloudColor, to.cloudColor),
    skyColor: color(from.skyColor, to.skyColor),
    fogNear: number(from.fogNear, to.fogNear),
    fogFar: number(from.fogFar, to.fogFar),
    fogColor: color(from.fogColor, to.fogColor),
    daylight: number(from.daylight, to.daylight),
    flash: number(from.flash, to.flash),
    waterRoughness: number(from.waterRoughness, to.waterRoughness)
  };
}
