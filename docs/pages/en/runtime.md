## runEngineWorker

@code start/engine.worker.ts | engine.worker.ts

| Option | Default | Description |
| --- | --- | --- |
| `createChunkWorker` | required | Creates a chunk worker |
| `createFluidWorker` | none | Creates the worker for the [volume fluid](fluids#volume) |
| `setup` | none | Runs before the world exists. Register blocks, dimensions and entities here |
| `plugins` | none | List of plugins |
| `world` | see [world options](chunk-worker) | Scale, range, generator and renderer |
| `spawnPoint` | `0, 40, 0` | Where the player appears. The engine looks for the nearest dry ground |
| `hotbar` | none | Blocks on keys 1 to 9 |
| `targetTps` | 60 | Fixed simulation steps per second |
| `maxFps` | no limit | Maximum frames per second: the screen refresh divided by an integer that keeps it under the limit. Changes in game through `ctx.maxFps` |
| `initialPlayerMode` | `'debug'` | `'debug'` flies without collision and `'normal'` walks |
| `player` | default player | Dimensions and speeds. `false` creates a world with no player |
| `playerScale` | 1 | Player size relative to normal |
| `dynamicResolution` | off | Lowers the internal resolution when the GPU runs over time |

## Plugins

A plugin is an object with a name and a `setup` function, called once, after the world and the player exist. This is where your application logic goes.

@code plugin.ts | A command that shows the simulated time

The context it receives gives access to everything:

| Field | What it is |
| --- | --- |
| `ctx.world` | The world: [reading and editing](editing), dimension, time of day |
| `ctx.scene`, `ctx.camera`, `ctx.renderer` | The Three.js objects. Add your own meshes to the scene |
| `ctx.player` | The player, or `null` |
| `ctx.interaction` | Targeting and blocks, or `null` |
| `ctx.commands` | [Command](commands) registry |
| `ctx.particles` | Voxel particles, with collision |
| `ctx.shaders`, `ctx.postProcessor` | [Image effects](rendering) |
| `ctx.voxelsPerBlock` | World scale |

The methods `teleportToSpawn`, `executeCommand`, `setShadersEnabled` and `setShaderQuality` complete the context.

## Context events

| Event | Payload | Use |
| --- | --- | --- |
| `start` | none | The simulation started |
| `fixedUpdate` | `deltaMs`, `dtScale` | Logic and physics, in fixed steps |
| `render` | `alpha`, `frameDeltaMs` | Animation, once per frame |
| `predraw`, `postdraw` | none | Right before and right after drawing |
| `shaders`, `shaders:quality` | state | The effects changed |
| `keydown`, `keyup` | key | Keyboard |
| `block:break`, `block:place` | `position`, `normal`, `blockType` | The player edited the world |

Camera changes made in `predraw` must be undone in `postdraw`.

## Fixed step

The simulation advances in steps of constant size, separate from the frame rate. If a frame takes too long, the engine runs at most two steps and drops the backlog. The world slows down for a moment instead of falling further and further behind.

To animate in `render` something that moves in `fixedUpdate`, interpolate with `alpha`.

## Intercepting clicks

`ctx.interaction.clickHandler` receives the button before the engine does. Return `true` to say the click was handled, and no block is broken or placed. The [lidar](practical#drone-lidar) example uses this to measure distances.
