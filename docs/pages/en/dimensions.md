A dimension bundles a generator, physics and an atmosphere. An application can have several and switch between them.

@code dimension.ts

Register dimensions in the engine worker. The `generatorId` field points to a generator registered in the chunk worker. With no dimension at all, the engine uses one called `default`, with a daytime sky and the `default` generator.

## Physics

`gravity` is the acceleration per step, and 0.008 equals normal gravity. The engine stores the values in `physics` but **does not apply them to the player**: call `ctx.player.setGravity` when switching dimensions, as in the example below.

## Atmosphere

| Field | Description |
| --- | --- |
| `skyType` | `skybox`, `space`, `hell`, `void` or `subterranean` |
| `daySkyColor`, `nightSkyColor`, `horizonColor` | Sky colours |
| `ambientDayColor`, `ambientNightColor`, `ambientIntensity` | Ambient light |
| `sunColor`, `sunHorizonColor`, `sunScale` | Overhead sun, horizon sun and size |
| `fogNear`, `fogFar`, `fogColor` | Fog. Close it before the edge of the loaded region |
| `hasDayNightCycle`, `hasClouds`, `hasSun`, `hasMoon`, `starsVisible` | What appears in the sky |
| `hasSkyLight` | `false` for an enclosed world |
| `minLight` | Minimum brightness in total darkness |
| `alwaysLit` | Keeps the lighting even without effects |

To display data, use a neutral atmosphere: no day cycle, with `alwaysLit` and white light. The colour of a voxel should not change with the hour.

## Switching

- On load, `world.initialDimension`.
- From the page, `engine.regenerateWorld('moon')`.
- From a plugin, `ctx.world.switchDimension`:

@code dimension.plugin.ts

Switching drops the current chunks and generates the new ones.
