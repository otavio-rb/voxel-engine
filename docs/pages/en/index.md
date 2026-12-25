A voxel engine for the browser, in TypeScript and Three.js. It handles the chunked world, background generation, rendering, collision, fluids and real-time editing. Your application decides what each voxel means: a block in a game, a point measured by a drone or a cell of water.

@code start/main.ts | main.ts

That is the page side. The complete world takes four more small files, shown in [Getting started](getting-started).

## Where to start

- To create a world from scratch, read [Getting started](getting-started) and then [Architecture](architecture).
- To show real data such as lidar, tomography or terrain, go to [Practical applications](practical).
- To fetch voxels from the network while the user moves around, go to [Asynchronous loading](async-loading).
- To simulate water, inside or outside a game, go to [Fluid simulation](fluid-simulation).
- To find out whether the engine fits your case, check the [Current limits](limits).
