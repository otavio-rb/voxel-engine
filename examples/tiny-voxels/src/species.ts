/** Passaros que cantam. O canto de cada um esta em `sounds.ts`; os workers so precisam do nome. */
export const SPECIES = ['thrush', 'warbler', 'chickadee', 'dove'] as const;
export type Species = typeof SPECIES[number];
/** Nome do canto de uma especie, para `ctx.sound.play`. */
export const songOf = (species: Species) => `bird:${species}`;
