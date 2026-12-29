# @voxel/engine

[Português](README.md) | [English](README.en.md) | [Manual](https://voxel-engine-js.vercel.app/docs/) | [Referência de API](https://voxel-engine-js.vercel.app/docs/api/)

Engine de voxels para o navegador, em TypeScript e Three.js. Ela gera, ilumina, desenha e simula mundos feitos de voxels em threads separadas, para que a página continue respondendo.

Serve para jogos e também para dados reais: nuvens de pontos de lidar, mapas 3D, tomografias e simulação de fluidos.

## O que ela faz

| Área | Recursos |
| --- | --- |
| Mundo | Chunks carregados em volta da câmera, tamanho de voxel configurável, dimensões e edição em tempo real |
| Geração | Terreno, biomas, minérios e cavernas por configuração, campo de densidade ou gerador escrito à mão |
| Dados externos | Carregamento assíncrono de voxels da rede, de arquivos ou de sensores |
| Imagem | Malha com junção de faces ou raymarch na GPU, sombras, SSAO, bloom, raios de luz e resolução dinâmica |
| Fluidos | Três modos: espalhamento simples, autômato celular e volume conservado, com reações como lava e água |
| Física | Colisão por caixas, jogador, raycast, entidades e partículas |
| Extensão | Plugins, comandos e mensagens entre a página e o worker |

## Exemplos

| Exemplo | Endereço local | O que mostra |
| --- | --- | --- |
| [Lidar](examples/lidar) | `/examples/lidar/` | Pontos de drone (LAS, XYZ, CSV) viram voxels, com medição |
| [Laboratório de fluidos](examples/fluid-lab) | `/examples/fluid-lab/` | Rompimento de barragem, com volume, vazão e área alagada |
| [Geo-voxels](examples/geo-voxels) | [`/examples/geo-voxels/`](https://voxel-engine-js.vercel.app/examples/geo-voxels/) | Lugares reais a partir do Google Photorealistic 3D Tiles |
| [Tiny-voxels](examples/tiny-voxels) | [`/examples/tiny-voxels/`](https://voxel-engine-js.vercel.app/examples/tiny-voxels/) | Voxels de 4 cm, raymarch, escultura e fluidos |
| [Jogo](examples/game) | [`/`](https://voxel-engine-js.vercel.app/) | Dimensões, clima, criaturas e multiplayer |

## Rodar o projeto

É preciso Node.js 18 ou mais novo e um navegador com WebGL 2 e `OffscreenCanvas`.

```bash
git clone https://github.com/otavio-rb/voxel-engine.git
cd voxel-engine
npm install
npm run dev
```

O jogo abre em `http://localhost:5173/` e o manual em `http://localhost:5173/docs/`.

## Um mundo mínimo

A engine ainda não está no npm. Em outro projeto, aponte a dependência para a pasta `engine/`:

```json
"dependencies": { "@voxel/engine": "file:../voxel-engine/engine" }
```

O pacote expõe TypeScript, sem etapa de build. No Vite, inclua `@voxel/engine` em `optimizeDeps.exclude` e libere a pasta em `server.fs.allow`. Depois crie estes cinco arquivos na mesma pasta:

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

**main.ts**: a página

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

**engine.worker.ts**: mundo, jogador, física e imagem

```ts
import { runEngineWorker } from '@voxel/engine/worker';
import { registerContent } from './content';

runEngineWorker({
  setup: registerContent,
  createChunkWorker: () => new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module' }),
  spawnPoint: { x: 0, y: 60, z: 0 }
});
```

**chunk.worker.ts**: geração, luz e malha

```ts
import { runChunkWorker } from '@voxel/engine/chunk-worker';
import { registerContent } from './content';

runChunkWorker({ setup: registerContent });
```

**content.ts**: blocos e gerador, usados pelos dois workers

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

Os registros de blocos e geradores existem uma vez por thread, e por isso os dois workers chamam `registerContent`. O gerador se chama `default` porque é o nome que a dimensão padrão procura.

## Arquitetura

```mermaid
flowchart LR
    Page["Página<br/>VoxelEngine"] <-->|"entrada, comandos, eventos"| Engine["Engine worker<br/>runEngineWorker"]
    Engine <-->|"trabalhos e volumes"| Chunks["Chunk workers<br/>runChunkWorker"]
    Engine <-->|"células que mudaram"| Fluid["Worker de fluido (opcional)<br/>runFluidWorker"]
    Engine -->|OffscreenCanvas| GPU
```

```
engine/
  index.ts          entrada da página: @voxel/engine
  worker.ts         entrada do engine worker: @voxel/engine/worker
  chunk-worker.ts   entrada do chunk worker e do worker de fluido: @voxel/engine/chunk-worker
  blocks/ chunk/ world/ dimension/     blocos, volumes, geração, streaming e dimensões
  render/ effects/ camera/             malha, raymarch, efeitos e câmera orbital
  physics/ player/ entities/           colisão, fluidos, jogador e entidades
  runtime/ core/ utils/                workers, comandos, eventos e laço fixo
examples/           aplicações que usam a engine pela API
docs/               manual e referência de API, em português e inglês
tests/              testes, com node --test
```

`engine/` nunca importa de `examples/` nem fala de regra de jogo: modos, barra de blocos e chat ficam em `examples/shared/` e em cada exemplo. O comando `npm run check` confere isso.

## Manual

1. [Primeiros passos](https://voxel-engine-js.vercel.app/docs/getting-started/)
2. [Arquitetura](https://voxel-engine-js.vercel.app/docs/architecture/)
3. [A página: VoxelEngine](https://voxel-engine-js.vercel.app/docs/core/)
4. [Engine worker e plugins](https://voxel-engine-js.vercel.app/docs/runtime/)
5. [Blocos](https://voxel-engine-js.vercel.app/docs/blocks/)
6. [Chunks e opções do mundo](https://voxel-engine-js.vercel.app/docs/chunk-worker/)
7. [Geração procedural](https://voxel-engine-js.vercel.app/docs/procedural-generation/)
8. [Carregamento assíncrono](https://voxel-engine-js.vercel.app/docs/async-loading/)
9. [Leitura e edição](https://voxel-engine-js.vercel.app/docs/editing/)
10. [Dimensões](https://voxel-engine-js.vercel.app/docs/dimensions/)
11. [Renderização](https://voxel-engine-js.vercel.app/docs/rendering/)
12. [Física, jogador e entidades](https://voxel-engine-js.vercel.app/docs/physics/)
13. [Fluidos](https://voxel-engine-js.vercel.app/docs/fluids/)
14. [Aplicações práticas](https://voxel-engine-js.vercel.app/docs/practical/)
15. [Simulação de fluidos](https://voxel-engine-js.vercel.app/docs/fluid-simulation/)
16. [Exemplos do repositório](https://voxel-engine-js.vercel.app/docs/examples/)
17. [Comandos](https://voxel-engine-js.vercel.app/docs/commands/)
18. [Desempenho](https://voxel-engine-js.vercel.app/docs/performance/)
19. [Limites atuais](https://voxel-engine-js.vercel.app/docs/limits/)

A [referência de API](https://voxel-engine-js.vercel.app/docs/api/) tem um exemplo editável, que roda na página, para cada módulo.

## Comandos do repositório

| Comando | Efeito |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Build de produção em `dist/` |
| `npm run preview` | Abre o build |
| `npm run check` | Tipos, fronteira da engine e escrita em chunks compartilhados |
| `npm test` | Testes |
| `npm run server` | Servidor de multiplayer do jogo |
| `npm run gen:api` | Gera as páginas da referência de API |
| `node scripts/gen-docs-pages.mjs` | Gera as páginas do manual |

O texto do manual fica em `docs/pages/pt` e `docs/pages/en`, e os códigos em `docs/pages/snippets`. As páginas em `docs/*/index.html` são geradas: edite o Markdown e rode o comando.

## Limites atuais

A versão é 0.1.0 e a API ainda pode mudar. A engine não salva o mundo, não abre formatos de arquivo sozinha e usa só WebGL 2. A lista completa está em [Limites](https://voxel-engine-js.vercel.app/docs/limits/).

## Licença

MIT.
