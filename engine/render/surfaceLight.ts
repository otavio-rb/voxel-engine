import type { IUniform } from 'three';
import { SKY_DOME_RADIUS, SKY_GRADIENT_GLSL } from '../world/Sky';

/**
 * Os uniforms de luz, nevoa e agua do mundo, por referencia: quem os usa acompanha a hora do dia, o
 * clima e a dimensao sem copiar nada. Vem de `ProceduralWorld.surfaceUniforms`.
 */
export type SurfaceUniforms = Record<
  'uSunDirection' | 'uSunColor' | 'uAmbientColor' | 'uDaylight' | 'uMinLight' |
  'uFogNear' | 'uFogFar' | 'uFogToSky' | 'uSkyColor' | 'uSkyDay' | 'uSkyNight' | 'uSkyHorizon' | 'uSkySunHeight' |
  'uWaterDensity' | 'uWaterTint', IUniform>;

/**
 * A mesma conta de luz e de nevoa do terreno em raymarch, para um objeto de malha pousado nele nao
 * parecer recortado de outro jogo. O que o terreno traca por pixel (sol, ceu) aqui vem sondado.
 */
export const SURFACE_LIGHT_GLSL = /* glsl */ `
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform vec3 uAmbientColor;
  uniform float uDaylight;
  uniform float uMinLight;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uFogToSky;
  uniform vec3 uSkyColor;
  uniform vec3 uSkyDay;
  uniform vec3 uSkyNight;
  uniform vec3 uSkyHorizon;
  uniform float uSkySunHeight;
  uniform float uWaterDensity;
  uniform vec3 uWaterTint;

  ${SKY_GRADIENT_GLSL}

  /** 'probe': sol e ceu que chegam ao ponto, de 0 a 1. */
  vec3 surfaceLight(vec3 n, vec2 probe, vec3 glow) {
    vec3 light = uSunColor * max(dot(n, uSunDirection), 0.0) * probe.x;
    light += uAmbientColor * mix(0.05, 1.1, probe.y) * (0.72 + 0.28 * n.y) + uSunColor * 0.16 * probe.y;
    return max(light * uDaylight + glow, vec3(uMinLight));
  }

  /** A agua entre o olho e um ponto abaixo da superficie 'waterY'. */
  vec3 surfaceWater(vec3 color, vec3 at, float waterY, float sky) {
    if (at.y >= waterY || cameraPosition.y <= waterY) return color;
    vec3 ray = at - cameraPosition;
    float depth = length(ray) * (at.y - waterY) / min(ray.y, -1e-4);
    vec3 body = uWaterTint * (uAmbientColor * 0.9 + uSunColor * 0.35) * sky * uDaylight;
    vec3 clear = exp(-(1.2 - uWaterTint) * uWaterDensity * depth);
    float facing = clamp(-normalize(ray).y, 0.0, 1.0);
    return mix(mix(body, color, clear), uSkyColor * uDaylight, 0.06 + 0.7 * pow(1.0 - facing, 4.0));
  }

  float surfaceFog(vec3 at) {
    return smoothstep(uFogNear, uFogFar, distance(at, cameraPosition));
  }

  vec3 surfaceSky(vec3 at) {
    if (uFogToSky < 0.5) return uSkyColor;
    vec3 rd = normalize(at - cameraPosition);
    return skyGradient(normalize(cameraPosition + rd * ${SKY_DOME_RADIUS.toFixed(1)}), uSkyDay, uSkyNight, uSkyHorizon, uSkySunHeight);
  }
`;
