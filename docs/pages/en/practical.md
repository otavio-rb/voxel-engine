A voxel can hold anything that has a position. This chapter shows four uses outside games. The lidar one is a complete application in the repository, and the others are the core of the code, for you to adapt.

The path is always the same:

1. **Read** the data in its original format.
2. **Convert** to the grid: subtract an origin, divide by the voxel size and round down.
3. **Choose the block** that represents the value, such as an altitude range.
4. **Hand it** to the engine through a generator or by direct writing.
5. **Keep the origin and scale**, to turn a click back into a real measurement.

## Drone lidar

The `examples/lidar` example opens a point cloud and shows it in voxels. With the development server running, it is at `/examples/lidar/`.

- Opens uncompressed **LAS** 1.0 to 1.4, and **XYZ** or **CSV** text with `x y z class`.
- With no file, it uses a fictional 220 × 220 m survey with terrain, a stream, buildings, trees and a power line.
- Voxels go from 50 cm to 5 m, and colour shows altitude or class.
- A click shows the survey coordinate and the distance to the previous click.

The sample has 345,819 points. With 1 m voxels, they become 94,671 voxels in about 0.2 s on the machine where it was tested.

### How it works

| File | Role |
| --- | --- |
| `pointCloud.ts` | Reads LAS and text. Knows nothing about the engine |
| `voxelVolume.ts` | Groups points into voxels and goes from a voxel back to its coordinate |
| `content.ts` | Blocks by altitude and class, and the generator |
| `plugin.ts` | Receives the file, distributes the volume and handles the click |

Several points fall in the same voxel. The example keeps the majority class, so a stray point does not change the colour.

The axes change on the way. The survey uses Z up, and the engine uses Y. East becomes X, altitude becomes Y and north becomes -Z.

### Care with a real survey

- **Large coordinates.** UTM has seven digits. Keep the points in 64 bits until the origin is subtracted.
- **Voxel and density.** With a voxel smaller than the distance between points, the ground has holes. Start with twice that distance.
- **LAZ.** The compressed format is not read. Convert it first, for example with PDAL: `pdal translate input.laz output.las`.
- **Precision.** The measurement is as precise as the voxel. For a formal report, measure on the original cloud.
- **Very large files.** The example loads everything into browser memory. For billions of points, convert into tiles first and use [on-demand loading](async-loading#in-tiles-on-demand).

## Tomography

A scan is a stack of slices with one value per position. A range of values becomes a material:

@code tomography.ts

The example separates tissue and bone on the Hounsfield scale. To see inside, cut with `editSphere` or skip one side during generation. The engine does not read DICOM, so extract the slices first with a dedicated library.

> [!aviso] This is a visualisation. The engine has not been validated for diagnosis.

## Real terrain and water

An elevation grid, such as a digital terrain model, fills each column up to its height:

@code heightmap.ts

The `seaLevel` field floods everything below a level. Changing the value and calling `ctx.world.reset()` shows, for example, the area of a full reservoir. This is a cut by height: water also appears in low ground that is not connected to the river. To make the water flow, use the [fluid simulation](fluid-simulation).

## Digital twin

Here the geometry is fixed and the state changes. The page receives sensor readings and passes them on with `engine.send('sensor', reading)`. The plugin repaints the room:

@code twin.plugin.ts

The room map ties the sensor name to a box of voxels. The same design works for warehouse occupancy, machine status or energy use per floor.

## Other uses

- **Excavation and volume.** `editSphere` returns the removed voxels. The count times the volume of a voxel gives cubic metres.
- **Line of sight.** `raycastVoxel` between two points tells whether something is in the way, for antennas or cameras.
- **Staged construction.** One block per phase and a generator that receives the date show progress.
