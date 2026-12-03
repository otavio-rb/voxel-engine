# @voxel/engine (voxel-engine.js)

[Português](README.md) | [English](README.en.md) | [Documentação](https://voxel-engine-js.vercel.app/docs/) | [Referência de API](https://voxel-engine-js.vercel.app/docs/api/) | [Demo](https://voxel-engine-js.vercel.app/)

Motor voxel 3D para navegadores web desenvolvido em TypeScript e Three.js, estruturado sobre concorrência multi-thread com Web Workers e isolamento estrito entre o núcleo da engine e a camada de aplicação.

- **Aplicação principal:** https://voxel-engine-js.vercel.app/
- **Documentação técnica:** https://voxel-engine-js.vercel.app/docs/
- **Referência de API:** https://voxel-engine-js.vercel.app/docs/api/

---

## Aplicações Online

| Aplicação | Link | Descrição |
| :--- | :--- | :--- |
| Documentação Técnica | https://voxel-engine-js.vercel.app/docs/ | Manual arquitetural, guias de uso e referência de API |
| Jogo Principal (`examples/game`) | https://voxel-engine-js.vercel.app/ | Mundo voxel 1 m³, dimensões, clima e multiplayer via WebSocket |
| Tiny-Voxels (`examples/tiny-voxels`) | https://voxel-engine-js.vercel.app/examples/tiny-voxels/ | Voxels de 4 cm (25 vx/m), raymarching em BrickMap global e escultura |
| Geo-Voxels (`examples/geo-voxels`) | https://voxel-engine-js.vercel.app/examples/geo-voxels/ | Reconstrução 1:1 de relevo real e edificações do OpenStreetMap |

---

## Sumário

- [Visão Geral](#visão-geral)
- [Características Técnicas](#características-técnicas)
- [Arquitetura de Módulos](#arquitetura-de-módulos)
  - [Topologia de Threads](#topologia-de-threads)
- [Guia de Integração](#guia-de-integração)
- [Subsistemas Centrais](#subsistemas-centrais)
- [Aplicações de Referência](#aplicações-de-referência)
- [Desenvolvimento Local](#desenvolvimento-local)
- [Licença](#licença)

---

## Visão Geral

O `@voxel/engine` separa interface, simulação física e síntese de chunks em threads dedicadas por meio de Web Workers. A thread principal controla apenas o canvas e a captura de entrada; a lógica de mundo, física e renderização ocorre no Engine Worker; e a geração procedural, iluminação e tesselação executam em um pool de Chunk Workers.

O motor oferece dois caminhos de renderização intercambiáveis (Greedy Meshing poligonal e Raymarching volumétrico sobre BrickMap global em GPU), simulação de fluidos por autômato celular 3D, propagação volumétrica de luz com canais separados (sky light e block light) e física cinemática em passo fixo desacoplado da taxa de quadros.

---

## Características Técnicas

| Subsistema | Implementação |
| :--- | :--- |
| Concorrência | 3 domínios: Main Thread (canvas/input), Engine Worker (loop fixo e cena) e pool de Chunk Workers |
| Transferência entre threads | `Transferable Objects` (`ArrayBuffer`) sem cópia de memória para buffers de malha e volume |
| Renderização poligonal | Greedy Meshing em fatias 2D com descarte de faces ocultas, iluminação suave e Ambient Occlusion por vértice |
| Renderização volumétrica | Raymarching DDA em GPU sobre BrickMap esparso global (`GlobalBrickMap` + `GlobalRaymarchPass`) em um único draw call |
| LOD de longo alcance | `FarFieldStreamer` com amostragem por `stride` para estender a distância de visão em mundos densos |
| Simulação de fluidos | Autômato celular 3D (`FluidCellularAutomata`) com gravidade, escoamento em encostas, equalização hidrostática, estado de repouso (*sleeping cells*) e reações entre fluidos |
| Iluminação volumétrica | Flood fill BFS em dois canais de 4 bits (0 a 15): Sky Light e Block Light, com costura assíncrona entre chunks e recálculo incremental |
| Física cinemática | Passo fixo desacoplado da taxa de renderização, colisão AABB por eixo, atrito configurável por bloco e trava de borda ao agachar (*sneak*) |
| Escala paramétrica | Resolução configurável por mundo via `voxelsPerBlock` (de blocos de 1 m³ até subvoxels de poucos centímetros) |
| Extensibilidade | Registros tipados de blocos, entidades, dimensões, comandos (`CommandRegistry`), geradores procedurais e plugins (`EnginePlugin`) |

---

## Arquitetura de Módulos

O repositório impõe uma fronteira estrita entre o núcleo em `engine/` e as aplicações em `examples/`, validada estaticamente via `npm run check:boundary`.

```
engine/                     Núcleo da engine (@voxel/engine)
  ├── index.ts              Entrada da Main Thread (VoxelEngine)
  ├── worker.ts             Entrada do Engine Worker (@voxel/engine/worker)
  ├── chunk-worker.ts       Entrada do Chunk Worker (@voxel/engine/chunk-worker)
  ├── blocks/               BlockRegistry (propriedades físicas, opacidade, luz e fluidos)
  ├── camera/               Controladores e rigs de câmera
  ├── chunk/                ChunkData e ChunkGeometry (Greedy Meshing)
  ├── core/                 VoxelEngine, GameLoop, EventEmitter e FrameProfiler
  ├── dimension/            DimensionRegistry e parâmetros de atmosfera e gravidade
  ├── effects/              VoxelParticles e emissores
  ├── entities/             Entity, EntityManager e EntityRegistry
  ├── physics/              AABBPhysics, VoxelRaycaster, FluidCellularAutomata e WaterSimulator
  ├── player/               Player, PlayerInteraction e HeadlessControls
  ├── render/               ShaderPipeline, PostProcessor, ShadowMap e brickmap/ (DDA GPU)
  ├── runtime/              EngineRuntime, ChunkRuntime e CommandRegistry
  ├── utils/                Utilitários determinísticos (RNG)
  ├── wasm/                 Módulos WebAssembly auxiliares
  ├── world/                ProceduralWorld, LightEngine, WorkerPool, FarFieldStreamer e generation/
  └── types.ts              Contratos e interfaces TypeScript

examples/                   Aplicações construídas sobre a API pública da engine
  ├── game/                 Jogo voxel completo com múltiplas dimensões e multiplayer via WebSocket
  ├── geo-voxels/           Exploração topográfica 1:1 a partir do OpenStreetMap e elevação real
  └── tiny-voxels/          Micro-voxels de 4 cm (25 vx/m) com BrickMap global e escultura esférica
```

### Topologia de Threads

```mermaid
flowchart LR
    subgraph MT ["Main Thread"]
        direction TB
        VE["VoxelEngine"]
        Canvas["Canvas WebGL"]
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

## Guia de Integração

### 1. Inicialização na Main Thread

```ts
import { VoxelEngine } from '@voxel/engine';

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const worker = new Worker(
  new URL('./workers/engine.worker.ts', import.meta.url),
  { type: 'module' }
);

const engine = new VoxelEngine({ canvas, worker });
engine.on('stats', (stats) => {
  // Telemetria de quadro, chunks e memoria
});
engine.start();
```

### 2. Configuração do Engine Worker

```ts
import { runEngineWorker, type EnginePlugin } from '@voxel/engine/worker';

const meuPlugin: EnginePlugin = {
  name: 'meu-plugin',
  setup(ctx) {
    ctx.commands.register(['/ping'], () => {
      ctx.emitToMain('chat:message', { text: 'pong' });
    });

    ctx.on('fixedUpdate', ({ deltaMs }) => {
      // Executado a cada passo fixo de simulacao
    });
  }
};

runEngineWorker({
  createChunkWorker: () => new Worker(
    new URL('./chunk.worker.ts', import.meta.url),
    { type: 'module' }
  ),
  plugins: [meuPlugin],
  world: {
    chunkSize: 32,
    voxelsPerBlock: 1
  }
});
```

### 3. Registro de Blocos e Gerador no Chunk Worker

```ts
import {
  runChunkWorker,
  blockRegistry,
  worldGeneratorRegistry,
  type ChunkContext,
  type WorldGenerator
} from '@voxel/engine/chunk-worker';

class MeuGerador implements WorldGenerator {
  public readonly id = 'meu_gerador';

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
    blockRegistry.register({ id: 1, name: 'Pedra', color: 0x7A7D84, solid: true, opaque: true });
    blockRegistry.register({ id: 2, name: 'Água', color: 0x3388CC, solid: false, fluid: true, transparent: true });
    worldGeneratorRegistry.register(new MeuGerador());
  }
});
```

Para documentação detalhada de cada etapa, consulte o manual completo em https://voxel-engine-js.vercel.app/docs/.

---

## Subsistemas Centrais

- **Simulação de Fluidos (`engine/physics/FluidCellularAutomata.ts`)**: Autômato celular conservativo em grade 3D com fluxo gravitacional, escoamento diagonal em encostas, equalização hidrostática horizontal, hibernação de células em repouso (*sleeping cells*), reações entre fluidos (ex.: água e lava formando basalto) e nascentes contínuas.
- **BrickMap e Raymarching em GPU (`engine/render/brickmap/`)**: Estrutura esparsa global composta por grade de indireção e atlas de bricks `8x8x8` (`GlobalBrickMap` e `GlobalRaymarchPass`). Apenas bricks heterogêneos ocupam espaço no atlas; regiões uniformes (ar ou rocha maciça) são representadas por uma única entrada na grade.
- **Greedy Meshing (`engine/chunk/ChunkGeometry.ts`)**: Varredura em fatias 2D com descarte de faces internas entre blocos opacos, fusão de quads coplanares de mesmo material e estado de luz, e cálculo de normais, UVs e Ambient Occlusion por vértice.
- **Física e Colisão (`engine/physics/AABBPhysics.ts`, `engine/player/Player.ts`)**: Resolução de colisões AABB por eixo em passo fixo, atrito configurável por superfície, movimentação em fluidos e trava de borda ao agachar (*sneak*).

---

## Aplicações de Referência

1. **[`examples/game`](https://voxel-engine-js.vercel.app/)** — Aplicação principal em escala de 1 m³ por bloco, com múltiplas dimensões (*Overworld*, *Aether*, *Nether*, *Volcanic*, *Cavern*, *Lunar*), ciclo dia/noite, sistema climático e multiplayer via WebSocket.
2. **[`examples/tiny-voxels`](https://voxel-engine-js.vercel.app/examples/tiny-voxels/)** — Mundo procedural em voxels de 4 cm (25 voxels/m), renderizado por raymarching em BrickMap global em um único draw call, com anel de LOD distante (`FarFieldStreamer`) e ferramentas de escultura esférica. Ver [examples/tiny-voxels/README.md](examples/tiny-voxels/README.md).
3. **[`examples/geo-voxels`](https://voxel-engine-js.vercel.app/examples/geo-voxels/)** — Exploração de mapas reais em escala 1:1 (1 bloco = 1 metro) gerados a partir de dados do OpenStreetMap e Modelos Digitais de Elevação. Ver [examples/geo-voxels/README.md](examples/geo-voxels/README.md).

---

## Desenvolvimento Local

### Pré-requisitos

- Node.js 18 ou superior
- npm

### Comandos

```bash
# Instalar dependencias
npm install

# Iniciar servidor de desenvolvimento (Vite)
# A aplicacao principal sobe em http://localhost:5173/
# A documentacao local fica disponivel em http://localhost:5173/docs/
npm run dev

# Checagem de tipos, fronteira da engine e escrita em chunks compartilhados
npm run check

# Build de producao
npm run build

# Pre-visualizacao do build
npm run preview
```

### Scripts de Validação

- `npm run check:boundary`: Verifica que nenhum arquivo dentro de `engine/` importa código de `examples/`.
- `npm run check:shared`: Valida a política de Copy-on-Write em buffers de chunks compartilhados.

---

## Licença

Distribuído sob licença MIT. Consulte o arquivo [LICENSE](LICENSE).
