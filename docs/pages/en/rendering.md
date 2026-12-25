## Mesh or raymarch

The `world.chunkRenderer` option chooses how the world is drawn. The rest of the code stays the same.

| | `'mesh'` | `'raymarch'` |
| --- | --- | --- |
| How it draws | One mesh per chunk | One ray per pixel, in a single draw |
| Best for | Large voxels and flat surfaces | Voxels of a few centimetres |
| Cost grows with | Amount of geometry | Number of pixels |
| Light | Computed in the workers, in 15 levels | Traced per pixel, coloured |
| Custom shapes (`meshBuilder`) | Yes | No |
| Less detail in the distance (`lodRings`) | Yes | No |
| Volume fluid | No | Yes |

Start with the mesh. Move to raymarch when voxels get smaller than about 10 cm, because at that size faces barely merge and the mesh becomes larger than the data itself.

In raymarch mode, only 8³ bricks with more than one material take video memory. If `ctx.world.brickMapStats().allocFailures` goes above zero, raise `brickAtlasSlots`. The symptom is patches of a single material.

## Effect quality

| Level | Includes |
| --- | --- |
| `off` | No effects |
| `low` | Tone and colour grading |
| `medium` | Plus bloom and edge smoothing |
| `high` | Plus sun shadows and light shafts |
| `ultra` | Plus ambient occlusion and higher resolution shadows |

Switch with the command `/shaders high` or, in a plugin, with `ctx.setShaderQuality('high')`. The default is `high`. The [commands](commands#image) adjust each effect separately.

## Dynamic resolution

With `dynamicResolution: true` in `runEngineWorker`, the engine lowers the internal resolution when the GPU goes over 7 ms per frame. The floor is 60% per axis. Both values can be changed:

```
dynamicResolution: { targetMs: 10, minScale: 0.5 }
```

## Custom passes

A screen pass receives the previous image in `tDiffuse` and draws over it:

@code pass.ts | False-colour image

Passes run in ascending `order`. With `needsDepth: true`, the pass also gets the depth in `tDepth`. Uniforms such as `uTime`, `uResolution`, `uSunDirection` and `uCameraPos` are filled in when the material declares them.

## Three.js objects

`ctx.scene` is an ordinary scene. Meshes, lines and lights added by a plugin appear together with the world, in both modes. Positions are in voxels.

Voxel particles come from `ctx.particles.emit`, with position, velocity, colour, size and lifetime. They collide with the world.
