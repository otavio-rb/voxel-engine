The engine has three simulators. This chapter explains how to turn each on in a world. To use water as a simulation, outside a world, see [Fluid simulation](fluid-simulation).

## Choosing

| Mode | `fluidSimulation` | How it works | Use when |
| --- | --- | --- | --- |
| Scalar | `'scalar'` | A level that falls with distance from the source | Large blocks, classic look |
| Cellular automaton | `'cellular_automata'` | Each voxel is full or empty, and moves | Small voxels, moderate volumes |
| Volume | `'volume'` | Each voxel holds 0 to 255 and the total is conserved | Volume matters, or there is a lot of water |
| None | `'none'` | Still water | The world needs no moving water |

The default is the automaton when `voxelsPerBlock` is above 1, and scalar otherwise.

## Registering fluids

@code fluid.blocks.ts

| `fluidConfig` field | Description |
| --- | --- |
| `viscosity` | Steps between two moves. 1 for water, 3 for lava |
| `reactions` | What happens on contact with another fluid. The key is the other id |
| `isSpring`, `emitsFluidId` | The block is a spring and releases that fluid continuously |

## Cellular automaton

At each step, a water cell tries, in this order: to fall, to go down diagonally and to move sideways. It only moves sideways if there is a ledge nearby or water on top.

Cells with nowhere to go fall asleep and stop costing anything. A still lake takes no processing. Disturbing it wakes the region.

It runs in the engine worker, with up to 3000 cells per step. `ctx.world.fluidCA` gives access to it: `wakeRadius`, `addSpring`, `activeCount`, `springCount` and `enabled`.

> [!nota] The automaton moves whole voxels. A water voxel does not split, so a large surface can settle with a one-voxel step in it.

## Volume

This mode runs in its own worker and exists only with raymarch:

@code fluid.worker.ts

@code fluid.engine.worker.ts | engine.worker.ts

Without `createFluidWorker` or without raymarch, the engine warns in the console and uses the automaton.

The world still owns the voxels. The worker receives only the regions where water is moving, and a user's edit outranks the simulation. The edge of a chunk that is not loaded acts as a wall.

`ctx.world.volumeFluids.stats` shows the active bricks and the time of the last step.

## Springs and falls

A spring is an ordinary block with `isSpring`. Put it at the top of a slope and the water runs down until it finds a place to stop. Two rules avoid surprises:

- **Give the water a way out.** Without one, the pool grows forever, and the cost grows with it.
- **Expect unloading.** Water created by a spring is lost when the chunk leaves memory.

A spring releases up to 64 units per step in volume mode, a quarter of a voxel, and one cell every 4 steps in the automaton.

> [!nota] A waterfall for tiny-voxels, built on the volume fluid, is in development and is not part of the engine yet. This manual describes only what is already in it.

## Controlling at run time

The `/fluid` command switches modes and shows the state: `off`, `on`, `ca`, `scalar`, `volume`, `clear` and `wake [radius]`.
