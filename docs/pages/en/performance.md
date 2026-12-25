## Measure first

The `stats` event carries what you need:

| Field | What it tells you |
| --- | --- |
| `fps`, `worstFrameMs` | Average and worst frame. Stutters show up in the second |
| `renderTimeMs` | Time the engine worker takes to prepare the drawing |
| `workers.queued` | Chunks in the queue. Always high means a slow generator |
| `loadedChunks`, `voxelRamMB`, `gpuMemoryMB` | Size of the world in memory |
| `calls`, `triangles` | Mesh weight |

`FrameProfiler`, exported by `@voxel/engine/worker`, measures sections of your own code by phase.

## Finding the bottleneck

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| Improves when the window shrinks | Pixels | `/shaders medium`, or `dynamicResolution` |
| Stutters while moving | Arriving chunks | Lower `renderDistance`, or speed up the generator |
| World takes long to appear | Generator or network | More `workerCount`, less work per voxel |
| High memory | Range or resolution | Shorter range, tighter vertical extent |
| Drops when water moves | Too many active cells | Give the water a way out, or use volume mode |

## What weighs most

1. **Voxel size.** Half the width is eight times more voxels in the same space.
2. **Horizontal range.** Twice the radius is four times more chunks.
3. **The generator.** It runs for every voxel of every chunk. Compute per column what does not depend on height, and leave early when the chunk is empty.
4. **Scattered writes.** Batch them with `setBlockFast`. See [Reading and editing](editing#writing).

Uniform material is cheap. A chunk full of air or rock shares memory with others like it, and in raymarch mode takes no brick slots.

## Reference numbers

Measured with tiny-voxels, at 1920 × 1080, in headless Chrome, with a Radeon RX 9060 XT. The value is the time that 95% of frames stay under:

| Scene | Frame time |
| --- | --- |
| 4 cm voxel, standing still | 7.2 ms |
| 8 cm voxel, standing still | 6.5 ms |
| 4 cm voxel, walking | 8.3 ms |
| 4 cm voxel, with a lot of moving water | 11.1 ms |

Those tests still had isolated frames of up to 61 ms. Measure on your own hardware and with your own data.

## Repository checks

- `npm run check` verifies types, the boundary between engine and examples and writes to shared memory.
- `npm test` runs the tests.
- `npm run build` creates the production version, with the manual and the examples.
