## The player

The player is a box with a first-person camera. It has two modes:

| Mode | Command | Behaviour |
| --- | --- | --- |
| `debug` | `/fly` | Flies and passes through the world |
| `normal` | `/walk` | Walks, with gravity and collision |

The options go in the `player` field of `runEngineWorker`: dimensions, eye height, flying speed, step height and movement table. With small voxels, set `stepHeight` so the player climbs steps without jumping.

`playerScale` changes the player's size, and `voxelsPerBlock` adjusts speeds to the world scale.

For an application with no player, pass `player: false`. The world keeps loading around the camera, which becomes yours: move `ctx.camera` in the `render` event. In this mode, `ctx.player` is `null`.

## Collision

`KinematicBody` moves a box against the grid, one axis at a time. There are no rigid bodies, rotation or stacking. The result says which axes were hit and whether there is ground.

| Field | Default | Description |
| --- | --- | --- |
| `dimensions` | required | `width`, `height` and `depth` |
| `gravity` | 0.008 | Acceleration per step |
| `friction` | 0.9 | How much horizontal speed remains after each step |
| `stepHeight` | 0 | Step the body climbs on its own |
| `followGround` | `false` | Follows the ground when descending. Useful with small voxels |

Speeds are per step of 1/60 of a second. `stepPhysics` and `applyPhysics` take how many of those steps have passed, like the `dtScale` of the `fixedUpdate` event.

## Entities

An entity is a body with a mesh. Extend `Entity`, move it in `update` and call `applyPhysics`:

@code entity.ts

`ctx.world.getEntityManager()` holds the entities and calls `update` on each at every fixed step, with the time in milliseconds. `entityRegistry` stores factories by name, to create entities from a command or a file.

The height of `position` is at the feet.

## Scene objects

Whatever has its own geometry and does not collide with the grid, such as a marker, a beam or a planet, extends `SceneObject`: a Three.js `Group` with `update`, in seconds, and `dispose`, which takes it out of the scene and frees its geometry and materials. `SceneObjects` holds those of one type:

@code scene.object.ts

The terrain covers the object and the object covers the terrain, with meshes or with raymarching. The world's light, shadow and fog do not reach it: they belong to the material you choose. The position is in voxels.

A material kept outside the object is not freed on its own. Do that in `release`.

## Pushing and pulling

`bodiesWithin(world, player, center, radius)` returns the player and the entities within reach of a point, with the direction, the distance and the proximity, from 0 to 1. `push` adds a velocity to the body, in voxels per step. To pull, flip the direction.

To dig as well, use `ctx.world.editSphere`.

## Rays

`raycastVoxel(world, origin, direction, reach)` answers what is being targeted. The last, optional parameter decides which blocks stop the ray. See [Reading and editing](editing).
