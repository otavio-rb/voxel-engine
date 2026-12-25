The engine's water does not depend on a game, a player or a loaded world. This chapter uses the simulator alone, in its own scene, with measurements.

## The lab

The `examples/fluid-lab` example simulates a dam break in a 256 × 192 m valley, with 2 m cells. With the development server running, it is at `/examples/fluid-lab/`. Its interface is in Portuguese.

- **Romper** (break) opens a gap in the dam.
- **Cheia** (flood) turns on a line of springs upstream.
- The colour of the water shows its depth.
- The panel shows flooded area, greatest depth, volume in the valley, what came in, what went out and the balance difference.

The difference must be zero: all the water that came in is either in the valley or has left through the outlet. A test in the repository enforces this.

## The model

`FluidVolume` is a cellular automaton in three dimensions. Each cell holds 0 to 255, and moving water means taking it from one cell and putting it in another. Nothing is created or lost.

At each step, for each cell with water:

1. **Fall.** Water drops up to 4 cells, or tops up the one right below.
2. **Levelling.** Between neighbours with water, half the difference moves across.
3. **Spreading.** On flat ground, a cell only splits with more than 160 units. Without this limit, a bucket would become an endless film.
4. **Edge.** If the neighbour is a ledge, all the water goes there.

Cells live in 8³ bricks. A brick that goes 12 steps without changing falls asleep, and still water stops costing anything.

## Using the simulator

@code fluid.volume.ts

> [!nota] `FluidVolume` is not exported by the package yet. Inside the repository, import it by file path, as above.

| Method | Use |
| --- | --- |
| `load(bx, by, bz, ids, levels, wake)` | Supplies an 8³ brick. The order is `(y * 8 + z) * 8 + x` |
| `edit(x, y, z, id, level)` | Changes a cell and wakes the region |
| `step()` | Advances one step |
| `levelAt`, `idAt` | Reads a cell. `levelAt` returns -1 if the brick does not exist |
| `takeChanges()` | The bricks that changed since the last call, or `null` |
| `takeRequests()` | Bricks the water reached and that are missing |
| `takeReactions()` | Reactions between fluids, for effects |
| `volume`, `emitted`, `consumed` | Accounting, in units of 1/255 of a cell |
| `activeCount`, `brickCount` | Awake bricks and bricks in memory |

A missing brick counts as a wall. This lets you build any container and load the domain gradually: answer `takeRequests` with `load`.

## From units to measurements

- **Volume.** `volume / 255` times the volume of a cell. With 2 m cells, a full cell holds 8 m³.
- **Depth.** Add up the levels in the column, divide by 255 and multiply by the cell height.
- **Flooded area.** Count the columns with water and multiply by the cell area.
- **Outflow.** Empty the cells at the edge with `edit`. What leaves adds up in `consumed`.

## Setting up your case

1. Choose the cell and the domain. Doubling the resolution multiplies the cells by eight.
2. Convert the terrain into solid blocks, for example from an [elevation grid](practical#real-terrain-and-water).
3. Add the water: full cells for a reservoir, springs for a river.
4. Define the outlet.
5. Run the steps and record the measurements. Stop when `activeCount` reaches zero.

In a large domain, run `step` in a worker. The lab runs on the page, with a limit of 8 ms per frame.

## What this model does not compute

- **Real time.** A step does not correspond to a physical time. The water front advances by diffusion and slows down on flat ground, more than a real wave would.
- **Inertia.** Water does not gain speed, make waves or bounce back.
- **Pressure.** It does not rise on the other side of a U-shaped tube.
- **Bed friction and turbulence.**

> [!aviso] Use it to visualise, teach, compare terrain shapes and estimate where water collects. Do not use it for risk maps, dam design or evacuation plans. Validated hydraulic models such as HEC-RAS exist for that.

## In an engine world

For the same water inside a world, with chunks and a player, turn on `fluidSimulation: 'volume'`. The [Fluids](fluids#volume) chapter shows how, and compares it with the whole-cell automaton.
