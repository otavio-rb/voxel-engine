## The threads

| Thread | Entry point | Responsibility |
| --- | --- | --- |
| Main | `@voxel/engine` | Canvas, keyboard, mouse and the page interface |
| Engine worker | `@voxel/engine/worker` | World, player, physics, plugins and drawing |
| Chunk workers | `@voxel/engine/chunk-worker` | Chunk generation, initial light and meshes |
| Fluid worker, optional | `@voxel/engine/chunk-worker` | Volume fluid |

The page hands the canvas to the engine worker as an `OffscreenCanvas`. From then on, a busy page does not freeze the world, and generating the world does not freeze the page.

## The path of a chunk

1. The engine worker sees the camera approach an empty region and requests a chunk.
2. A free chunk worker calls your generator, which fills in the voxels.
3. In mesh mode, the worker also computes light and geometry. In raymarch mode, it classifies the voxels into 8³ bricks.
4. The result comes back by memory transfer, with no copy.
5. The engine worker publishes it within a per-frame budget and emits `chunk:ready`.

When the camera moves away, the chunk is unloaded. It is generated again if the camera comes back.

## Rules that follow

- **One registry per thread.** Blocks, generators and dimensions must be registered in every worker that uses them.
- **The generator is a pure function.** Chunks are created in any order, in different workers. The same place must always give the same result, and a chunk cannot depend on another one having been generated.
- **Large objects cross chunks.** A tree cannot be written only in the chunk where it starts. Each chunk asks what touches it and draws its own part.
- **The page has no access to the world.** It talks to plugins through [messages](core#messages).
- **Edits are not saved.** See [Reading and editing](editing#edits-and-unloading).

## Coordinates

One scene unit is **one voxel**. The Y axis points up. A voxel at the integer position `(x, y, z)` fills the cube between it and `(x + 1, y + 1, z + 1)`.

The `voxelsPerBlock` option says how many voxels make up one block. It keeps gravity, speed, reach and player height the same size as voxels get smaller. With `voxelsPerBlock: 25`, a 1 m block has 25 voxels of 4 cm.

## Repository layout

| Folder | Contents |
| --- | --- |
| `engine/` | The engine. It never imports anything from `examples/`, and `npm run check:boundary` enforces that |
| `examples/` | The applications, which use the engine through its three public entry points |
| `docs/` | This manual and the API reference |
| `tests/` | Tests, run with `npm test` |
