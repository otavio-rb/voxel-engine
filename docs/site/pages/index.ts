import type { ModulePage } from '../types';
import { START } from './start';
import { PAGE } from './page';
import { ENGINE } from './engine';
import { BLOCK_PAGES } from './blocks';
import { GENERATION } from './generation';
import { WORLD } from './world';
import { PHYSICS } from './physics';
import { FLUIDS } from './fluids';
import { RENDERING } from './rendering';
import { PERFORMANCE } from './performance';
import { APPLICATIONS } from './applications';
import { blockRegistry } from './block-registry';
import { caveCarver } from './cave-carver';
import { proceduralWorld } from './procedural-world';

export const PAGES: ModulePage[] = [...START, ...PAGE, ...ENGINE, blockRegistry, ...BLOCK_PAGES, ...GENERATION, caveCarver, proceduralWorld, ...WORLD, ...PHYSICS, ...FLUIDS, ...RENDERING, ...PERFORMANCE, ...APPLICATIONS];
