import type { StructureDef } from './kit';
import { castle, ruinedTower, ruinedWall } from './castle';
import { abbey, cabinDef, cottageDef, farm, gazebo, market, pagoda, stoneCircle, teaHouse, torii, treeHouse, village, well, windmill, witch } from './temperate';
import { boma, camp, granary, kasbah, lookout, pueblo, pyramid, skeleton, stoneArch, sunkenRuins, totems } from './dry';
import { icePalace, idol, igloo, longhouse, longship, mine, observatory, shipwreck, snowCabin, stilts, swampWitch, watchtower } from './wild';

export type { StructureDef } from './kit';

/** O que se constroi num bioma: `large` sao os marcos, um a cada 130 m; `small`, um a cada 46 m. */
export interface Architecture { large: readonly StructureDef[]; small: readonly StructureDef[] }

/** Para um bioma sem construcoes proprias. */
const COMMON: Architecture = { large: [village, farm], small: [cottageDef, ruinedTower, well, windmill, ruinedWall] };

/** As construcoes de cada bioma, pelo `id` dele. Vizinhas de grade nunca repetem: ver `WorldShape.choose`. */
const BY_BIOME: Record<string, Architecture> = {
  garden: { large: [village], small: [cottageDef, well, market, ruinedTower, gazebo] },
  forest: { large: [treeHouse], small: [witch, stoneCircle, cabinDef, ruinedWall] },
  meadow: { large: [farm], small: [windmill, cottageDef, market, well] },
  rocky: { large: [observatory, castle], small: [mine, watchtower, ruinedTower, stoneCircle] },
  savanna: { large: [boma], small: [granary, lookout, totems, skeleton] },
  desert: { large: [pyramid], small: [camp, kasbah, sunkenRuins, skeleton] },
  swamp: { large: [stilts], small: [swampWitch, idol, shipwreck] },
  snow: { large: [icePalace], small: [igloo, longhouse, longship, snowCabin] },
  canyon: { large: [pueblo], small: [stoneArch, mine, totems, kasbah] },
  lavender: { large: [abbey], small: [windmill, gazebo, cottageDef, well] },
  blossom: { large: [pagoda], small: [torii, teaHouse, gazebo] }
};

export const architectureOf = (biome: string): Architecture => BY_BIOME[biome] ?? COMMON;

export const STRUCTURES: readonly StructureDef[] = [...new Set([COMMON, ...Object.values(BY_BIOME)].flatMap((a) => [...a.large, ...a.small]))];

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function findStructure(text: string): StructureDef | null {
  const wanted = plain(text);
  return wanted ? STRUCTURES.find((d) => d.id === wanted || plain(d.name) === wanted || d.aliases.includes(wanted)) ?? null : null;
}
