import {
  baseTerrain, createWorld, customGenerator, flatTerrain, hills, mountains, region,
  worldGeneratorRegistry
} from '@voxel/engine/chunk-worker';

const STONE = 1, GRASS = 2, DIRT = 3, SAND = 4, IRON = 5;

export function registerGenerators(): void {
  worldGeneratorRegistry.register(createWorld({
    id: 'default',
    terrain: [baseTerrain({ height: 128 }), mountains({ height: 40 }), hills({ height: 6 })],
    overrides: [region({ from: [-20, 0, -20], to: [20, 0, 20], terrain: flatTerrain({ height: 48 }) })],
    biomes: { rules: [
      { id: 'desert', test: (climate) => climate.temp > 0.3 },
      { id: 'plains', test: () => true }
    ] },
    layers: {
      desert: { top: { blockId: SAND, depth: 3 }, stoneBlockId: STONE },
      plains: { top: { blockId: GRASS, depth: 1 }, fill: { blockId: DIRT, depth: 3 }, stoneBlockId: STONE }
    }
  }));

  worldGeneratorRegistry.register(customGenerator({
    id: 'sphere',
    sample: ({ x, y, z }) => ({ density: 30 - Math.hypot(x, y - 40, z), material: IRON })
  }));
}

