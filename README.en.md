# @voxel/engine

[Português](README.md) | [English](README.en.md) | [Manual](https://voxel-engine-js.vercel.app/docs/?lang=en) | [API reference](https://voxel-engine-js.vercel.app/docs/api/?lang=en)

A voxel engine for the browser, written in TypeScript and Three.js. It generates, lights, draws and simulates voxel worlds on separate threads, so the page stays responsive.

It works for games and for real data as well: lidar point clouds, 3D maps, CT scans and fluid simulation.

## What it does

| Area | Features |
| --- | --- |
| World | Chunks streamed around the camera, configurable voxel size, dimensions and real-time editing |
| Generation | Terrain, biomes, ores and caves from configuration, a density field, or a hand-written generator |
| External data | Asynchronous voxel loading from the network, files or sensors |
| Image | Mesh with merged faces or GPU raymarching, shadows, SSAO, bloom, light shafts and dynamic resolution |
| Fluids | Three modes: simple spreading, cellular automaton and conserved volume, with reactions such as lava and water |
| Physics | Box collision, player, raycast, entities and particles |
| Extension | Plugins, commands and messages between the page and the worker |

## Examples

| Example | Local address | What it shows |
| --- | --- | --- |
| [Lidar](examples/lidar) | `/examples/lidar/` | Drone points (LAS, XYZ, CSV) become voxels, with measurement |
| [Fluid lab](examples/fluid-lab) | `/examples/fluid-lab/` | Dam break, with volume, outflow and flooded area |
| [Geo-voxels](examples/geo-voxels) | [`/examples/geo-voxels/`](https://voxel-engine-js.vercel.app/examples/geo-voxels/) | Real places from Google Photorealistic 3D Tiles |
| [Tiny-voxels](examples/tiny-voxels) | [`/examples/tiny-voxels/`](https://voxel-engine-js.vercel.app/examples/tiny-voxels/) | 4 cm voxels, raymarching, sculpting and fluids |
| [Game](examples/game) | [`/`](https://voxel-engine-js.vercel.app/) | Dimensions, weather, creatures and multiplayer |

## Run the project

You need Node.js 18 or newer and a browser with WebGL 2 and `OffscreenCanvas`.

```bash
git clone https://github.com/otavio-rb/voxel-engine.git
cd voxel-engine
npm install
npm run dev
```

The game opens at `http://localhost:5173/` and the manual at `http://localhost:5173/docs/?lang=en`.

## A minimal world

The engine is not on npm yet. In another project, point the dependency at the `engine/` folder:

```json
"dependencies": { "@voxel/engine": "file:../voxel-engine/engine" }
```

The package exposes TypeScript, with no build step. In Vite, add `@voxel/engine` to `optimizeDeps.exclude` and allow the folder in `server.fs.allow`. Then create these five files in the same folder:

**index.html**

```html
<!doctype html>
<html>
  <head>
    <style>body { margin: 0; overflow: hidden; } canvas { display: block; }</style>
  </head>
  <body>
    <canvas></canvas>
    <script type="module" src="./main.ts"></script>
  </body>
</html>
```

**main.ts**: the page

```ts
import { VoxelEngine, type EngineStats } from '@voxel/engine';

const canvas = document.querySelector('canvas')!;
const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
const engine = new VoxelEngine({ canvas, worker });

engine.on<EngineStats>('stats', ({ fps, loadedChunks }) => {
  document.title = `${Math.round(fps)} FPS, ${loadedChunks} chunks`;
});
canvas.addEventListener('click', () => engine.lockPointer());

engine.start({ flight: true });
```

**engine.worker.ts**: world, player, physics and image

```ts
import { runEngineWorker } from '@voxel/engine/worker';
import { registerContent } from './content';

runEngineWorker({
  setup: registerContent,
  createChunkWorker: () => new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module' }),
  spawnPoint: { x: 0, y: 60, z: 0 }
});
```

**chunk.worker.ts**: generation, light and mesh

```ts
import { runChunkWorker } from '@voxel/engine/chunk-worker';
import { registerContent } from './content';

runChunkWorker({ setup: registerContent });
```

**content.ts**: blocks and generator, used by both workers

```ts
import { blockRegistry, worldGeneratorRegistry, type ChunkContext } from '@voxel/engine/chunk-worker';

export function registerContent(): void {
  blockRegistry.register({ id: 1, name: 'stone', color: 0x8a8d93 });
  blockRegistry.register({ id: 2, name: 'grass', color: 0x6aa84f });
  blockRegistry.register({
    id: 3, name: 'water', color: 0x2f86d8,
    solid: false, opaque: false, transparent: true, fluid: true, flows: true, swimmable: true
  });

  worldGeneratorRegistry.register({
    id: 'default',
    generate(ctx: ChunkContext) {
      for (let x = ctx.startX; x < ctx.endX; x++) {
        for (let z = ctx.startZ; z < ctx.endZ; z++) {
          const height = Math.floor(24 + ctx.octaveBaseNoise(x, z, 1, 4) * 14);
          for (let y = ctx.startY; y < ctx.endY; y++) {
            if (y < height) ctx.setBlock(x, y, z, 1);
            else if (y === height) ctx.setBlock(x, y, z, 2);
            else if (y <= 20) ctx.setBlock(x, y, z, 3);
          }
        }
      }
    }
  });
}
```

Block and generator registries exist once per thread, which is why both workers call `registerContent`. The generator is named `default` because that is the name the default dimension looks for.

## Architecture

```mermaid
flowchart LR
    Page["Page<br/>VoxelEngine"] <-->|"input, commands, events"| Engine["Engine worker<br/>runEngineWorker"]
    Engine <-->|"jobs and volumes"| Chunks["Chunk workers<br/>runChunkWorker"]
    Engine <-->|"cells that changed"| Fluid["Fluid worker (optional)<br/>runFluidWorker"]
    Engine -->|OffscreenCanvas| GPU
```

```
engine/
  index.ts          page entry: @voxel/engine
  worker.ts         engine worker entry: @voxel/engine/worker
  chunk-worker.ts   chunk worker and fluid worker entry: @voxel/engine/chunk-worker
  blocks/ chunk/ world/ dimension/     blocks, volumes, generation, streaming and dimensions
  render/ effects/ camera/             mesh, raymarching, effects and orbit camera
  physics/ player/ entities/           collision, fluids, player and entities
  runtime/ core/ utils/                workers, commands, events and fixed loop
examples/           applications that use the engine through its API
docs/               manual and API reference, in Portuguese and English
tests/              tests, run with node --test
```

`engine/` never imports from `examples/` nor speaks of game rules: modes, the block bar and chat live in `examples/shared/` and in each example. The `npm run check` command verifies it.

## Manual

1. [Getting started](https://voxel-engine-js.vercel.app/docs/getting-started/?lang=en)
2. [Architecture](https://voxel-engine-js.vercel.app/docs/architecture/?lang=en)
3. [The page: VoxelEngine](https://voxel-engine-js.vercel.app/docs/core/?lang=en)
4. [Engine worker and plugins](https://voxel-engine-js.vercel.app/docs/runtime/?lang=en)
5. [Blocks](https://voxel-engine-js.vercel.app/docs/blocks/?lang=en)
6. [Chunks and world options](https://voxel-engine-js.vercel.app/docs/chunk-worker/?lang=en)
7. [Procedural generation](https://voxel-engine-js.vercel.app/docs/procedural-generation/?lang=en)
8. [Asynchronous loading](https://voxel-engine-js.vercel.app/docs/async-loading/?lang=en)
9. [Reading and editing](https://voxel-engine-js.vercel.app/docs/editing/?lang=en)
10. [Dimensions](https://voxel-engine-js.vercel.app/docs/dimensions/?lang=en)
11. [Rendering](https://voxel-engine-js.vercel.app/docs/rendering/?lang=en)
12. [Physics, player and entities](https://voxel-engine-js.vercel.app/docs/physics/?lang=en)
13. [Fluids](https://voxel-engine-js.vercel.app/docs/fluids/?lang=en)
14. [Practical applications](https://voxel-engine-js.vercel.app/docs/practical/?lang=en)
15. [Fluid simulation](https://voxel-engine-js.vercel.app/docs/fluid-simulation/?lang=en)
16. [Repository examples](https://voxel-engine-js.vercel.app/docs/examples/?lang=en)
17. [Commands](https://voxel-engine-js.vercel.app/docs/commands/?lang=en)
18. [Performance](https://voxel-engine-js.vercel.app/docs/performance/?lang=en)
19. [Current limits](https://voxel-engine-js.vercel.app/docs/limits/?lang=en)

The [API reference](https://voxel-engine-js.vercel.app/docs/api/?lang=en) has an editable example, running in the page, for every module.

## Repository commands

| Command | Effect |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build in `dist/` |
| `npm run preview` | Opens the build |
| `npm run check` | Types, engine boundary and shared chunk writes |
| `npm test` | Tests |
| `npm run server` | Multiplayer server for the game |
| `npm run gen:api` | Generates the API reference pages |
| `node scripts/gen-docs-pages.mjs` | Generates the manual pages |

The manual text lives in `docs/pages/pt` and `docs/pages/en`, and its code in `docs/pages/snippets`. The `docs/*/index.html` pages are generated: edit the Markdown and run the command.

## Current limits

The version is 0.1.0 and the API may still change. The engine does not save the world, does not open file formats by itself and only uses WebGL 2. The full list is in [Limits](https://voxel-engine-js.vercel.app/docs/limits/?lang=en).

## License

MIT.
