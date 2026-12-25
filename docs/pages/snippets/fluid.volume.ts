import { AIR, blockRegistry } from '../../../engine/blocks/BlockRegistry';
import { FLUID_BRICK, FLUID_CELLS, FluidVolume, FULL } from '../../../engine/physics/FluidVolume';

const WALL = 1, WATER = 2;
blockRegistry.register({ id: WALL, name: 'wall', color: 0x888888 });
blockRegistry.register({ id: WATER, name: 'water', color: 0x2f86d8, solid: false, opaque: false, fluid: true, flows: true });

const ids = new Int16Array(FLUID_CELLS).fill(AIR);
const levels = new Uint8Array(FLUID_CELLS);
for (let z = 0; z < FLUID_BRICK; z++) for (let x = 0; x < FLUID_BRICK; x++) ids[z * FLUID_BRICK + x] = WALL;

const fluid = new FluidVolume();
fluid.load(0, 0, 0, ids, levels);
fluid.edit(4, 7, 4, WATER, FULL);

for (let step = 0; step < 40; step++) {
  fluid.step();
  fluid.takeRequests();
}

const cellVolume = 0.1 ** 3;
export const litres = (fluid.volume / FULL) * cellVolume * 1000;
export const balance = fluid.emitted - fluid.consumed - fluid.volume;
