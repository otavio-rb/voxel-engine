## What a chunk is

The world is divided into cubes `chunkSize` voxels wide. The chunk is the unit of generation, loading and memory. The loaded region is a cylinder around the camera.

## The worker

@code start/chunk.worker.ts | chunk.worker.ts

`runChunkWorker` only accepts `setup`. Generators and blocks are registered inside it.

## World options

All of them go in the `world` field of `runEngineWorker`.

### Size and range

| Option | Default | Description |
| --- | --- | --- |
| `seed` | random on each load | Noise seed |
| `chunkSize` | 16 | Chunk width, in voxels. A multiple of 8 in raymarch mode |
| `voxelsPerBlock` | 1 | Voxels per block |
| `renderDistance` | 8 | Horizontal radius, in chunks |
| `verticalRenderDistance` | 6 | Vertical range, in chunks |
| `verticalRenderDistanceDown` | same as upwards | Range downwards |
| `chunkYRange` | `[-32, 8]` | Vertical extent of the world, in chunks |
| `surfacePinRange` | `[0, 7]` | Layer that is always loaded. Use `null` in worlds with small voxels |
| `initialDimension` | the first registered | Initial dimension |
| `workerCount` | cores minus 1 | Number of chunk workers, at least 2 |

### Image

| Option | Default | Description |
| --- | --- | --- |
| `chunkRenderer` | `'mesh'` | `'mesh'` or `'raymarch'`. See [Rendering](rendering) |
| `greedyMeshing` | `true` | Merges equal neighbouring faces |
| `lodRings` | none | Simpler meshes in the distance |
| `voxelGrain`, `voxelEdge` | 0.06 and 0 | Tone variation and outline of each voxel |
| `chunkRiseAnimation` | `true` | New chunks rise from the ground |
| `brickAtlasSlots` | 98,304 | Raymarch: room for 8³ bricks on the GPU, 512 bytes each |
| `lightShadowBudget` | 3 | Raymarch: nearby light shadows per pixel |
| `raymarchLook` | see the reference | Raymarch: range of shadow, sky and water |

### Simulation and memory

| Option | Default | Description |
| --- | --- | --- |
| `fluidSimulation` | depends on the scale | See [Fluids](fluids) |
| `fluidTickIntervalMs` | 40 | Interval of the cellular automaton |
| `fluidMaxUpdatesPerTick` | 3000 | Cells processed per automaton step |
| `shareUniformChunks` | `true` | Single-material chunks share memory |
| `openSkyMinY` | 0 | Height from which a missing chunk above counts as open sky |

> [!aviso] In raymarch mode, `verticalRenderDistance` cannot exceed the difference between the two values of `chunkYRange`. With `[0, 5]`, the maximum is 5. Above that, the engine does not start and shows a `GlobalBrickMap` error in the console.

## How to size a world

The number of chunks grows with the square of the horizontal radius, and the number of voxels with the cube of the resolution. Decide in this order:

1. **Voxel size**, from the detail you need.
2. **Range in metres**, converted to chunks. With a 4 cm voxel and a chunk of 32, one chunk spans 1.28 m, and 30 m take 23 chunks.
3. **Vertical extent**, the smallest that contains your data. Chunks outside `chunkYRange` are never requested.

The tiny-voxels example measured, with 4 cm voxels and raymarch:

| Range | Chunks | World video memory |
| --- | --- | --- |
| 20 m | 18,000 | 173 MB |
| 30 m | 38,000 | 402 MB |
| 40 m | 69,000 | 687 MB |

Each chunk worker has its own memory. If the generator holds a large data set, reduce `workerCount`.
