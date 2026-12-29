# @voxel/engine

[Português](README.md) | [English](README.en.md) | [Documentation](https://voxel-engine-js.vercel.app/docs/?lang=en)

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

The game opens at `http://localhost:5173/` and the documentation at `http://localhost:5173/docs/?lang=en`.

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
docs/               documentation, in Portuguese and English
tests/              tests, run with node --test
```

`engine/` never imports from `examples/` nor speaks of game rules: modes, the block bar and chat live in `examples/shared/` and in each example. The `npm run check` command verifies it.

## Documentation

Each page covers one module. The ones with a demo show the result next to the code, which you can edit and run right there.

1. [Start](https://voxel-engine-js.vercel.app/docs/?lang=en): what it is, first world, how it works, units, glossary and limits
2. [The page](https://voxel-engine-js.vercel.app/docs/voxel-engine/?lang=en): `VoxelEngine`, events and orbit camera
3. [Engine worker](https://voxel-engine-js.vercel.app/docs/run-engine-worker/?lang=en): plugins, commands and fixed loop
4. [Blocks](https://voxel-engine-js.vercel.app/docs/block-registry/?lang=en): registry, colour, surface, light and shapes
5. [Chunks and generation](https://voxel-engine-js.vercel.app/docs/run-chunk-worker/?lang=en): generators, terrain, regions, biomes, caves and noise
6. [World](https://voxel-engine-js.vercel.app/docs/procedural-world/?lang=en): options, editing, [asynchronous loading](https://voxel-engine-js.vercel.app/docs/async-voxels/?lang=en), light, dimensions and sky
7. [Physics, player and entities](https://voxel-engine-js.vercel.app/docs/kinematic-body/?lang=en): collision, ray, player, entities and particles
8. [Fluids](https://voxel-engine-js.vercel.app/docs/choose-fluid/?lang=en): cellular automaton and volume simulation
9. [Rendering](https://voxel-engine-js.vercel.app/docs/mesh-or-raymarch/?lang=en): mesh, raymarch, shadows and effects
10. [Performance](https://voxel-engine-js.vercel.app/docs/measure/?lang=en): measuring and tuning
11. [Applications](https://voxel-engine-js.vercel.app/docs/lidar/?lang=en): lidar, tomography, [Avenida Paulista](https://voxel-engine-js.vercel.app/docs/real-places/?lang=en), digital twin and [fluid simulation](https://voxel-engine-js.vercel.app/docs/fluid-lab/?lang=en)

## Repository commands

| Command | Effect |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build in `dist/` |
| `npm run preview` | Opens the build |
| `npm run check` | Types, engine boundary and shared chunk writes |
| `npm test` | Tests |
| `npm run server` | Multiplayer server for the game |
| `npm run gen:docs` | Generates the documentation pages |

The documentation text lives in `docs/site/pages`, in both languages, and the longer code in `docs/site/snippets`. The `docs/*/index.html` pages are generated: edit the text and run `npm run gen:docs`.

## Current limits

The version is 0.1.0 and the API may still change. The engine does not save the world, does not open file formats by itself and only uses WebGL 2. The full list is in [Limits](https://voxel-engine-js.vercel.app/docs/current-limits/?lang=en).

## License

MIT.
