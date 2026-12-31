import { RNG, type ProceduralWorld } from '@voxel/engine/worker';
import { SimplexNoise } from 'three/examples/jsm/Addons.js';
import { overworldShape, type OverworldShape } from './generators/overworldShape';

/** A superficie de uma semente, igual a que os chunk workers geram. */
export function surfaceOfSeed(seed: number): OverworldShape {
  return known?.seed === seed ? known : known = overworldShape(seed, new SimplexNoise(new RNG(seed)));
}

let known: OverworldShape | null = null;

/** A superficie do mundo em jogo, ou `null` se ele nao e o padrao. */
export function surfaceOf(world: ProceduralWorld): OverworldShape | null {
  return world.params.worldType === 'standard' ? surfaceOfSeed(world.params.seed) : null;
}
