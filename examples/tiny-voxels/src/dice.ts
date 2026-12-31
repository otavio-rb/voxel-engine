import { synth } from '@voxel/engine';

export type Random = () => number;
/** Aleatorio que se repete: o mesmo som em toda visita. */
export const dice = (seed: number): Random => {
  const values = synth.noise(4096, seed);
  let i = 0;
  return () => values[i++ % values.length] * 0.5 + 0.5;
};
export const between = (r: Random, a: number, b: number) => a + (b - a) * r();
