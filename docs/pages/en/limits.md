This page describes the current version. Read it before choosing the engine for a project.

## Data

- **No saving.** Edits and water are lost when a chunk unloads. You need to [store and reapply them](editing#edits-and-unloading).
- **No format readers.** The engine does not open LAS, DICOM, GeoTIFF or meshes. The lidar example includes a simple LAS reader, without LAZ.
- **One number per voxel.** Each position stores the block id and the fluid level. Other attributes go in a structure of your own.
- **Up to 1024 block types**, and 255 in raymarch mode.
- **No georeferencing.** Converting between real-world coordinates and voxels is up to the application.

## Image

- **WebGL 2 only.** There is no WebGPU.
- **No textures.** Voxels have colour, glow and roughness.
- **Full window.** The canvas fills the window. A world inside a panel takes work of your own.
- **Raymarch without distance detail.** Range is limited by video memory.

## Simulation

- **Simple physics.** Boxes against the grid. No rigid bodies, joints or vehicles.
- **Fluid without physical time.** Volume is conserved, but there is no pressure or inertia. See [what the model does not compute](fluid-simulation#what-this-model-does-not-compute).
- **Automaton with a limited area.** It accepts positions from -20,000 to 20,000 voxels in X and Z.

## Use

- **Not on npm.** The engine is used through the repository.
- **Changing API.** The version is 0.1.0, and names can still change.
- **No multiplayer.** The sample game has its own server.
- **No interface.** Menus, chat and touch controls belong to the application.
