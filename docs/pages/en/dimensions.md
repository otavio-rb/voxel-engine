A dimension bundles a generator, physics and an atmosphere. An application can have several and switch between them.

@code dimension.ts

Register dimensions in the engine worker. The `generatorId` field points to a generator registered in the chunk worker. With no dimension at all, the engine uses one called `default`, with a daytime sky and the `default` generator.

## Physics

`gravity` is the acceleration per step, and 0.008 equals normal gravity. `ctx.switchDimension` applies it to the player; `friction` and `jumpForce` are stored for your application to read.

## Atmosphere

| Field | Description |
| --- | --- |
| `daySkyColor`, `nightSkyColor`, `horizonColor` | Sky colours |
| `ambientDayColor`, `ambientNightColor`, `ambientIntensity` | Ambient light |
| `sunColor`, `sunHorizonColor`, `sunScale` | Overhead sun, horizon sun and size |
| `fogNear`, `fogFar`, `fogColor` | Fog. Close it before the edge of the loaded region |
| `hasDayNightCycle`, `hasClouds`, `hasSun`, `hasMoon`, `starsVisible` | What appears in the sky |
| `hasSkyLight` | `false` for an enclosed world |
| `minLight` | Minimum brightness in total darkness |
| `alwaysLit` | Keeps the lighting even without effects |

To display data, use a neutral atmosphere: no day cycle, with `alwaysLit` and white light. The colour of a voxel should not change with the hour.

## Changes in the air

`ctx.world.setEnvironment` changes clouds, light, fog and water agitation on top of the dimension's atmosphere. `blendEnvironment` computes a point of the transition between two states:

@code environment.plugin.ts

| Field | Description |
| --- | --- |
| `cloudCover`, `cloudColor`, `skyColor` | Clouds, from 0 to 1, and the colours that tint the sky |
| `fogNear`, `fogFar`, `fogColor` | Fog, in blocks |
| `daylight` | Multiplies sunlight and ambient light |
| `flash` | Flash across the whole sky, from 0 to 1 |
| `waterRoughness` | Agitation of the water surface, from 0 to 1 |

A `null` field keeps the dimension's value. `setEnvironment(null)` undoes everything.

## Switching

- On load, `world.initialDimension`.
- From the page, `engine.regenerateWorld('moon')`.
- From a plugin, `ctx.switchDimension`, which also moves the player:

@code dimension.plugin.ts

Switching drops the current chunks and generates the new ones.
