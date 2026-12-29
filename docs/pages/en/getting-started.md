## Installation

The engine is not published on npm yet. Use the repository directly:

```
git clone https://github.com/otavio-rb/voxel-engine.git
cd voxel-engine
npm install
npm run dev
```

The sample game opens at `http://localhost:5173/` and this manual at `http://localhost:5173/docs/`. You need Node.js 18 or newer and a browser with WebGL 2 and `OffscreenCanvas`.

To use the engine in another project, point the dependency at the `engine/` folder, which is a package with three entry points:

```
"dependencies": { "@voxel/engine": "file:../voxel-engine/engine" }
```

The package exposes TypeScript, with no build step. In Vite, add `@voxel/engine` to `optimizeDeps.exclude` and allow the folder in `server.fs.allow`.

## The five files of a world

A world needs a page, two workers and one content file that both workers share. The files below are complete: copy all five into a folder and the world opens.

### 1. The page

@code start/index.html | index.html

The canvas always fills the whole window. The engine resizes it for you.

### 2. The main thread

@code start/main.ts | main.ts

`start` turns the simulation on and tries to lock the pointer. The browser only allows that after a click, which is why clicking the canvas calls `lockPointer` again.

### 3. The engine worker

@code start/engine.worker.ts | engine.worker.ts

### 4. The chunk worker

@code start/chunk.worker.ts | chunk.worker.ts

### 5. The content

@code start/content.ts | content.ts

> [!aviso] The block and generator registries exist once **per thread**. Call the same `setup` function in both workers. If the engine worker does not know the blocks, the world shows up, but collision, targeting and fluids do not work.

The generator is called `default` because that is the name the default dimension looks for. To use another name, register a [dimension](dimensions) that points to it.

## Controls

| Input | Effect |
| --- | --- |
| W, A, S, D | Walk or fly |
| Space | Jump, or go up while flying |
| Shift | Sneak, or go down while flying |
| Ctrl, or W twice | Sprint |

The engine delivers clicks, the wheel and keys, but does not decide what they do: see [Clicks](runtime#clicks). Menus, chat, inventory and the block bar belong to your application, and a ready-made version lives in `examples/game/ui/` and `examples/shared/`.

## Next step

Read [Architecture](architecture) to learn what can run on each thread. Then choose between [generating the world](procedural-generation) and [loading it from outside](async-loading).
