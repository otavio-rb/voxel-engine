There are three ways to generate a world, from the most ready-made to the most flexible. All three produce a `WorldGenerator`, registered in the chunk worker.

## Layered terrain and density

@code world.ts

### createWorld

Combines terrain, biomes, soil layers, ores and caves:

- `terrain` applies the layers in order. Start with `baseTerrain` and add `mountains`, `hills` or a layer of your own.
- `overrides` replaces the terrain inside a rectangle, for example to leave a flat building site.
- `biomes.rules` is tested in order, with temperature and moisture. The first match wins, so end with one that always accepts.
- `layers` says, per biome, what sits on the surface and below it.
- `ores` and `caves` are optional.

### customGenerator

Takes a function called for every voxel. Where `density` is above zero, there is material. It suits shapes a height map cannot describe: spheres, islands, tunnels, measured volumes.

## WorldGenerator directly

This is the fastest way, because you control the loop. [Getting started](getting-started) shows a complete generator. The context offers:

| Field | Use |
| --- | --- |
| `startX`, `endX`, and those for Y and Z | Chunk bounds. The end is not included |
| `setBlock(x, y, z, id)` | Writes a voxel. Outside the chunk, it is ignored |
| `getBlock`, `clearBlock` | Reads and clears inside the chunk |
| `octaveBaseNoise(x, z, scale, octaves)` | Layered noise, between -1 and 1 |
| `simplex` | 2D and 3D noise, already seeded |
| `worldParams` | World seed and type |
| `voxelsPerBlock` | Multiply every measure written in blocks by it |

The parts of `createWorld` are exported too: `sampleHeight`, `classifyBiome`, `applySurfaceLayers`, `scatterOres` and `CaveCarver`. Use them in a generator of your own.

## Rules for a correct generator

- Do not use `Math.random`. Use the noise, or `cellHash2` and `cellHash3`, which depend only on the position.
- An object larger than a chunk must be drawn by every chunk it touches.
- Loop only over the overlap between the chunk and what there is to write. Most chunks are air.
- In raymarch mode, avoid picking the material voxel by voxel inside solid rock. Each 8³ brick with more than one material takes video memory.
- Water placed during generation should start at rest, below the shoreline. That way it does not wake the simulation on load.
