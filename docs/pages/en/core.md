## Create and start

`VoxelEngine` is the only class the page needs. It takes the canvas and the engine worker:

@code start/main.ts | main.ts

`start` accepts three options:

| Option | Effect |
| --- | --- |
| `worldType` | Id of a generator or dimension to load instead of the initial one |
| `flight` | `true` starts flying, `false` starts walking with collision |
| `shaders` | `true` or `false` for the image effects |

`destroy` removes the listeners and ends the worker. A canvas can only be handed over once, so create a new element before creating another engine.

## Messages

`send` carries data from the page to the plugins, and `on` receives what they emit.

@code messages.main.ts | On the page

@code messages.plugin.ts | In the engine worker

Data is copied on the way. Large files, such as an `ArrayBuffer`, can be sent too, at the cost of the copy.

## Events

| Event | Payload | When |
| --- | --- | --- |
| `stats` | `EngineStats` | On every drawn frame, after the start |
| `lock_change` | `isLocked`, `wasLocked` | The pointer was locked or released |
| `block:break` | `position`, `normal`, `blockType` | The player broke a block |
| `block:place` | `position`, `normal`, `blockType` | The player placed a block |
| `selection_change` | `type`, `slot` | The selected block changed |
| `chat:message` | `text` | A command replied |
| `keydown` | key | A key was pressed on the page |

Any name emitted by a plugin with `ctx.emitToMain` arrives the same way.

`stats` carries position, heading, `fps`, `frameTimeMs`, `renderTimeMs`, `worstFrameMs`, `triangles`, `loadedChunks`, memory and worker state. Since it arrives every frame, throttle your interface updates.

> [!aviso] A fatal error in the engine worker shows up in the console but raises no event. To handle it on the page, listen for `message` on the `Worker` itself and look for the `fatal_error` type.

## Input

| Method | Use |
| --- | --- |
| `lockPointer()`, `unlockPointer()`, `isLockedPointer()` | Lock and release the pointer |
| `setInputBlocked(true)` | Ignore keyboard and mouse while a menu is open |
| `sendKeyDown(key)`, `sendKeyUp(key)` | Simulate keys, for example with on-screen buttons |
| `sendMouseMove`, `sendMouseDown`, `sendMouseUp` | Simulate the mouse |
| `setMobileMode(true)` | Skip pointer lock on touch screens |

## Controlling the world

| Method | Use |
| --- | --- |
| `sendCommand('/time', ['noon'])` | Run a [command](commands) |
| `teleport(x, y, z)` | Move the player |
| `setFlightMode(true)` | Switch between flying and walking |
| `toggleShaders(true)` | Turn the effects on and off |
| `regenerateWorld('moon')` | Switch worlds |
| `setHotbar([1, 2])`, `selectBlock(1)`, `selectSlot(0)` | Block bar |

## Orbit camera

`createOrbitCameraRig` sets up a camera that circles a target. It runs on the page and suits your own Three.js scenes, without the engine worker. The [fluid lab](fluid-simulation) uses this arrangement.
