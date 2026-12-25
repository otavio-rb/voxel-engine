## Registering

Each voxel stores a single number, the block id. The registry says what that number means.

@code blocks.ts

Register the same blocks in the engine worker and in the chunk workers. Ids go from 0 to 1023, and `AIR` is -1. In [raymarch](rendering#mesh-or-raymarch) mode the highest id is 254, and staying at 127 or below uses less memory.

## Properties

| Field | Default | Description |
| --- | --- | --- |
| `id`, `name`, `color` | required | Hexadecimal colour, such as `0x8a8d93` |
| `solid` | `true` | Blocks the player and entities |
| `opaque` | `true` | Hides neighbouring faces and stops light |
| `transparent` | `false` | Drawn with transparency |
| `luminance` | 0 | Emitted light, from 0 to 15, or from 0 to 1 |
| `lightOpacity` | depends on the type | Light lost when passing through, from 0 to 15 |
| `slipperiness` | 0.6 | Ground friction. Ice uses 0.98 |
| `roughness` | depends on the material | Specular roughness, from 0.03 to 1 |
| `surfaceType` | `'default'` | `stone`, `foliage`, `magma`, `water` or `lava` |
| `meshType`, `meshBuilder` | `'cube'` | Shapes smaller than a voxel |
| `fluid`, `flows`, `swimmable`, `fluidConfig` | not a fluid | See [Fluids](fluids) |
| `air` | `false` | Treated as empty |

> [!aviso] A fluid needs `solid: false` and `opaque: false`. Both start as `true`, and without this the player walks on water.

## Custom shapes

With `meshType: 'microvoxel'` and a `meshBuilder`, the block becomes a set of small boxes, like the grass blades above. Colours go from 0 to 1. This exists only in mesh mode. In raymarch mode every voxel is a cube.

## Looking up

`blockRegistry.get(id)` returns the configuration, and `getByName` searches by name. `isSolid`, `isOpaque` and `isFluid` read prebuilt tables and can be called per voxel.

## Colour as data

The engine does not use textures. To show a quantity such as altitude or temperature, register one block per value range and pick the id during generation. The examples in [practical applications](practical) do this.
