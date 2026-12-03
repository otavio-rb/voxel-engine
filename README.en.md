# @voxel/engine (voxel-engine.js)

[Português](README.md) | [English](README.en.md) | [Documentation](https://voxel-engine-js.vercel.app/docs/?lang=en) | [API Reference](https://voxel-engine-js.vercel.app/docs/api/?lang=en) | [Demo](https://voxel-engine-js.vercel.app/)

3D voxel engine for web browsers built with TypeScript and Three.js, structured around multi-threaded Web Worker concurrency and strict isolation between the engine core and application layers.

- **Main application:** https://voxel-engine-js.vercel.app/
- **Technical documentation:** https://voxel-engine-js.vercel.app/docs/?lang=en
- **API reference:** https://voxel-engine-js.vercel.app/docs/api/?lang=en

---

## Live Applications

| Application | Link | Description |
| :--- | :--- | :--- |
| Technical Documentation | https://voxel-engine-js.vercel.app/docs/?lang=en | Architecture manual, guides, and API reference |
| Main Game (`examples/game`) | https://voxel-engine-js.vercel.app/ | 1 m³ voxel world, dimensions, weather, and WebSocket multiplayer |
| Tiny-Voxels (`examples/tiny-voxels`) | https://voxel-engine-js.vercel.app/examples/tiny-voxels/ | 4 cm voxels (25 vx/m), global BrickMap GPU raymarching, and sculpting |
| Geo-Voxels (`examples/geo-voxels`) | https://voxel-engine-js.vercel.app/examples/geo-voxels/ | 1:1 scale real-world terrain and OpenStreetMap buildings |

---

## Table of Contents

- [Overview](#overview)
- [Technical Characteristics](#technical-characteristics)
- [Module Architecture](#module-architecture)
  - [Thread Topology](#thread-topology)
- [Integration Guide](#integration-guide)
- [Core Subsystems](#core-subsystems)
- [Reference Applications](#reference-applications)
- [Local Development](#local-development)
- [License](#license)

---

## Overview

`@voxel/engine` separates UI, physics simulation, and chunk synthesis into dedicated Web Workers. The main thread only owns the canvas and input handling; world state, physics, and rendering run inside the Engine Worker; procedural generation, lighting, and meshing run across a pool of Chunk Workers.

The engine provides two interchangeable rendering paths (polygonal Greedy Meshing and GPU volumetric Raymarching over a global BrickMap), 3D cellular automata fluid simulation, dual-channel volumetric flood-fill lighting (sky light and block light), and fixed-timestep kinematic physics decoupled from rendering framerate.

---

## Technical Characteristics

| Subsystem | Implementation |
| :--- | :--- |
| Concurrency | 3 domains: Main Thread (canvas/input), Engine Worker (fixed simulation loop and scene), and Chunk Worker pool |
| Cross-thread transfer | Zero-copy `Transferable Objects` (`ArrayBuffer`) for mesh and volume buffers |
| Polygonal rendering | 2D-slice Greedy Meshing with interior face culling, smooth lighting, and per-vertex Ambient Occlusion |
| Volumetric rendering | GPU 3D DDA raymarching over a global sparse BrickMap (`GlobalBrickMap` + `GlobalRaymarchPass`) in a single draw call |
| Far-field LOD | `FarFieldStreamer` with strided sampling to extend view distance in dense voxel worlds |
| Fluid simulation | 3D cellular automaton (`FluidCellularAutomata`) with gravity, slope cascading, hydrostatic spreading, sleeping cells, and fluid reactions |
| Volumetric lighting | Dual 4-bit channel BFS flood fill (0 to 15): Sky Light and Block Light, with asynchronous chunk border stitching and incremental updates |
| Kinematic physics | Fixed-step simulation decoupled from render rate, axis-by-axis AABB collision, per-block friction, and crouch edge lock (*sneak*) |
| Parametric scale | Configurable resolution per world via `voxelsPerBlock` (from 1 m³ blocks down to centimeter-scale subvoxels) |
| Extensibility | Typed registries for blocks, entities, dimensions, commands (`CommandRegistry`), world generators, and plugins (`EnginePlugin`) |

---

## Module Architecture

The repository enforces a strict boundary between the core in `engine/` and applications in `examples/`, statically checked via `npm run check:boundary`.

```
engine/                     Engine core (@voxel/engine)
  ├── index.ts              Main Thread entry point (VoxelEngine)
  ├── worker.ts             Engine Worker entry point (@voxel/engine/worker)
  ├── chunk-worker.ts       Chunk Worker entry point (@voxel/engine/chunk-worker)
  ├── blocks/               BlockRegistry (physics properties, opacity, light, and fluids)
  ├── camera/               Camera controllers and rigs
  ├── chunk/                ChunkData and ChunkGeometry (Greedy Meshing)
  ├── core/                 VoxelEngine, GameLoop, EventEmitter, and FrameProfiler
  ├── dimension/            DimensionRegistry, atmosphere, and gravity settings
  ├── effects/              VoxelParticles and emitters
  ├── entities/             Entity, EntityManager, and EntityRegistry
  ├── physics/              AABBPhysics, VoxelRaycaster, FluidCellularAutomata, and WaterSimulator
  ├── player/               Player, PlayerInteraction, and HeadlessControls
  ├── render/               ShaderPipeline, PostProcessor, ShadowMap, and brickmap/ (GPU DDA)
  ├── runtime/              EngineRuntime, ChunkRuntime, and CommandRegistry
  ├── utils/                Deterministic utilities (RNG)
  ├── wasm/                 Auxiliary WebAssembly modules
  ├── world/                ProceduralWorld, LightEngine, WorkerPool, FarFieldStreamer, and generation/
  └── types.ts              TypeScript contracts and interfaces

examples/                   Applications built on the public engine API
  ├── game/                 Full voxel game with multiple dimensions and WebSocket multiplayer
  ├── geo-voxels/           1:1 real-world topographic exploration from OpenStreetMap and elevation data
  └── tiny-voxels/          4 cm micro-voxels (25 vx/m) with global BrickMap and spherical sculpting
```

### Thread Topology

```mermaid
flowchart LR
    subgraph MT ["Main Thread"]
        direction TB
        VE["VoxelEngine"]
        Canvas["WebGL Canvas"]
        Input["Input Controller"]
        HUD["DOM / HUD"]

        Input --> VE
        VE --> Canvas
        VE --> HUD
    end

    subgraph EW ["Engine Worker"]
        direction TB
        ER["EngineRuntime"]
        PW["ProceduralWorld"]
        PP["Player / AABBPhysics"]
        FCA["FluidCellularAutomata"]
        Plugins["Plugins / Commands"]

        ER --> PW
        ER --> PP
        ER --> FCA
        ER --> Plugins
    end

    subgraph CW ["Chunk Worker Pool"]
        direction TB
        CR["ChunkRuntime"]
        WG["WorldGenerator"]
        Light["LightEngine (BFS 0-15)"]
        Mesher["ChunkGeometry / Volume"]

        CR --> WG
        WG --> Light
        Light --> Mesher
    end

    VE <-->|"postMessage (input, stats)"| ER
    ER <-->|"Transferable ArrayBuffer"| CR
    ER -.->|"OffscreenCanvas / GPU"| Canvas
```

---

## Integration Guide

### 1. Main Thread Initialization

```ts
import { VoxelEngine } from '@voxel/engine';

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const worker = new Worker(
  new URL('./workers/engine.worker.ts', import.meta.url),
  { type: 'module' }
);

const engine = new VoxelEngine({ canvas, worker });
engine.on('stats', (stats) => {
  // Frame, chunk, and memory telemetry
});
engine.start();
```

### 2. Engine Worker Configuration

```ts
import { runEngineWorker, type EnginePlugin } from '@voxel/engine/worker';

const myPlugin: EnginePlugin = {
  name: 'my-plugin',
  setup(ctx) {
    ctx.commands.register(['/ping'], () => {
      ctx.emitToMain('chat:message', { text: 'pong' });
    });

    ctx.on('fixedUpdate', ({ deltaMs }) => {
      // Runs on each fixed simulation step
    });
  }
};

runEngineWorker({
  createChunkWorker: () => new Worker(
    new URL('./chunk.worker.ts', import.meta.url),
    { type: 'module' }
  ),
  plugins: [myPlugin],
  world: {
    chunkSize: 32,
    voxelsPerBlock: 1
  }
});
```

### 3. Registering Blocks and Generator in the Chunk Worker

```ts
import {
  runChunkWorker,
  blockRegistry,
  worldGeneratorRegistry,
  type ChunkContext,
  type WorldGenerator
} from '@voxel/engine/chunk-worker';

class MyGenerator implements WorldGenerator {
  public readonly id = 'my_generator';

  generate(ctx: ChunkContext): void {
    const { startX, endX, startY, endY, startZ, endZ } = ctx;
    for (let x = startX; x < endX; x++) {
      for (let z = startZ; z < endZ; z++) {
        const height = Math.floor(ctx.simplex.noise(x * 0.02, z * 0.02) * 10) + 16;
        for (let y = startY; y < endY; y++) {
          if (y <= height) ctx.setBlock(x, y, z, 1);
          else if (y <= 14) ctx.setBlock(x, y, z, 2);
        }
      }
    }
  }
}

runChunkWorker({
  setup() {
    blockRegistry.register({ id: 1, name: 'Stone', color: 0x7A7D84, solid: true, opaque: true });
    blockRegistry.register({ id: 2, name: 'Water', color: 0x3388CC, solid: false, fluid: true, transparent: true });
    worldGeneratorRegistry.register(new MyGenerator());
  }
});
```

For detailed documentation on every subsystem, see https://voxel-engine-js.vercel.app/docs/?lang=en.

---

## Core Subsystems

- **Fluid Simulation (`engine/physics/FluidCellularAutomata.ts`)**: Conservative 3D lattice cellular automaton with downward gravity flow, diagonal slope cascading, horizontal hydrostatic equalization, resting cell hibernation (*sleeping cells*), inter-fluid reactions (e.g., water and lava forming basalt), and continuous springs.
- **GPU BrickMap & Raymarching (`engine/render/brickmap/`)**: Global sparse structure composed of an indirection grid and an `8x8x8` brick atlas (`GlobalBrickMap` and `GlobalRaymarchPass`). Only heterogeneous bricks allocate atlas slots; uniform regions (air or solid rock) are represented by a single grid entry.
- **Greedy Meshing (`engine/chunk/ChunkGeometry.ts`)**: 2D slice sweep discarding occluded faces between opaque blocks, merging coplanar quads with matching material and lighting state, and computing per-vertex normals, UVs, and Ambient Occlusion.
- **Physics & Collision (`engine/physics/AABBPhysics.ts`, `engine/player/Player.ts`)**: Fixed-step axis-by-axis AABB collision resolution, configurable surface friction, fluid movement, and crouch edge lock (*sneak*).

---

## Reference Applications

1. **[`examples/game`](https://voxel-engine-js.vercel.app/)** — Main application at 1 m³ block scale, featuring multiple dimensions (*Overworld*, *Aether*, *Nether*, *Volcanic*, *Cavern*, *Lunar*), day/night cycle, weather system, and WebSocket multiplayer.
2. **[`examples/tiny-voxels`](https://voxel-engine-js.vercel.app/examples/tiny-voxels/)** — Procedural world at 4 cm voxel scale (25 voxels/m), rendered via global BrickMap raymarching in a single draw call, with a far-field LOD ring (`FarFieldStreamer`) and spherical sculpting tools. See [examples/tiny-voxels/README.md](examples/tiny-voxels/README.md).
3. **[`examples/geo-voxels`](https://voxel-engine-js.vercel.app/examples/geo-voxels/)** — Real-world exploration at 1:1 scale (1 block = 1 meter) generated from OpenStreetMap vectors and Digital Elevation Models. See [examples/geo-voxels/README.md](examples/geo-voxels/README.md).

---

## Local Development

### Prerequisites

- Node.js 18 or higher
- npm

### Commands

```bash
# Install dependencies
npm install

# Start development server (Vite)
# Main application runs at http://localhost:5173/
# Local documentation runs at http://localhost:5173/docs/?lang=en
npm run dev

# Type checking, engine boundary validation, and shared chunk checks
npm run check

# Production build
npm run build

# Preview production build
npm run preview
```

### Validation Scripts

- `npm run check:boundary`: Ensures no file inside `engine/` imports from `examples/`.
- `npm run check:shared`: Validates the Copy-on-Write policy across shared chunk buffers.

---

## License

Distributed under the MIT License. See [LICENSE](LICENSE).
