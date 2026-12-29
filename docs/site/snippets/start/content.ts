import { blockRegistry, createWorld, worldGeneratorRegistry } from '@voxel/engine/chunk-worker';

export function registerContent(): void {
  blockRegistry.register({ id: 1, name: 'stone', color: 0x8a8d93 });
  blockRegistry.register({ id: 2, name: 'grass', color: 0x6aa84f });
  blockRegistry.register({
    id: 3, name: 'water', color: 0x2f86d8,
    solid: false, opaque: false, transparent: true, fluid: true, flows: true, swimmable: true
  });

  worldGeneratorRegistry.register(createWorld({
    id: 'default',
    layers: { top: { blockId: 2, depth: 1 }, stoneBlockId: 1 },
    water: { blockId: 3, level: 40 },
    caves: true
  }));
}
