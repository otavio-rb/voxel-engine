import type { ModulePage } from '../types';
import { blockRegistry } from './block-registry';
import { caveCarver } from './cave-carver';
import { proceduralWorld } from './procedural-world';

export const PAGES: ModulePage[] = [blockRegistry, caveCarver, proceduralWorld];
