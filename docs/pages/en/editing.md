All voxel reads and writes happen in the engine worker, through `ctx.world`.

@code editing.ts

## Reading

| Method | Result |
| --- | --- |
| `getBlock(x, y, z)` | Block id. `AIR` if it is empty **or** if the chunk is not loaded |
| `isColumnLoaded(x, y, z)` | Whether the chunk at that position is loaded |
| `isBlockSolid(x, y, z)` | Whether there is collision there |
| `getWaterLevel(x, y, z)` | Fluid level, from 0 to 255 |
| `drySurfaceAt(x, z, top, bottom)` | Height of the first dry ground, or `null` |

`raycastVoxel` follows a ray and returns the voxel hit, the face, the exact point and the distance. It walks the grid and does not depend on a mesh.

## Writing

| Method | When to use |
| --- | --- |
| `setBlockAt(x, y, z, id)` | One voxel. Updates the image and wakes the fluids |
| `editSphere(center, radius, mode, id)` | Dig with `destroy`, fill with `fill` or change material with `paint` |
| `setBlockFast` and `flushDirtyChunks` | Many voxels at once |
| `destroyBlock`, `addBlock` | From a point and a face, as in a click |

`editSphere` returns what changed, with the previous block. That is what you need to undo, to count volume or to send to another user.

> [!dica] Never call `setBlockAt` in a large loop, because each call rebuilds the chunk. Use `setBlockFast`, which only takes note, and one `flushDirtyChunks` at the end.

`setBlockFast` does not wake the fluids around it. If the batch opens a path for water, call `ctx.world.fluidCA.wakeRadius(x, y, z, radius)`, or use `editSphere`.

## Edits and unloading

Edits live in the chunk's memory. **When it is unloaded, they are lost**, and the generator recreates the original on return. The engine has no save system. To keep edits:

1. Store each change in a map per chunk. `block:break`, `block:place` and the return value of `editSphere` give you what you need.
2. On the `chunk:ready` event, apply that chunk's changes again with `setBlockFast`.
3. Save the map to IndexedDB or to a server.

The [live data](async-loading#live-data) code already does the first two steps.

## World events

`ctx.world.events` emits `chunk:ready` once per chunk load, with `key`, `data` and `chunkSize`.
