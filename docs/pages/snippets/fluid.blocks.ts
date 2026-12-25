import { blockRegistry } from '@voxel/engine/chunk-worker';

const WATER = 5, LAVA = 7, BASALT = 8, SPRING = 9;

export function registerFluids(): void {
  blockRegistry.register({
    id: WATER, name: 'water', color: 0x2f86d8,
    solid: false, opaque: false, transparent: true, fluid: true, flows: true, swimmable: true,
    fluidConfig: { viscosity: 1, reactions: { [LAVA]: { selfBecomes: -1, neighborBecomes: BASALT } } }
  });
  blockRegistry.register({
    id: LAVA, name: 'lava', color: 0xff6a2a,
    solid: false, opaque: false, fluid: true, flows: true, luminance: 12,
    fluidConfig: { viscosity: 3, reactions: { [WATER]: { selfBecomes: BASALT, neighborBecomes: -1 } } }
  });
  blockRegistry.register({ id: BASALT, name: 'basalt', color: 0x3b3b44 });
  blockRegistry.register({
    id: SPRING, name: 'spring', color: 0x9fd8ff, fluidConfig: { isSpring: true, emitsFluidId: WATER }
  });
}
