## O que é um chunk

O mundo é dividido em cubos de `chunkSize` voxels de lado. O chunk é a unidade de geração, de carregamento e de memória. A região carregada é um cilindro em volta da câmera.

## O worker

@code start/chunk.worker.ts | chunk.worker.ts

`runChunkWorker` só aceita `setup`. Geradores e blocos são registrados dentro dela.

## Opções do mundo

Todas vão no campo `world` de `runEngineWorker`.

### Tamanho e alcance

| Opção | Padrão | Descrição |
| --- | --- | --- |
| `seed` | sorteada a cada abertura | Semente do ruído |
| `chunkSize` | 16 | Lado do chunk, em voxels. Múltiplo de 8 no raymarch |
| `voxelsPerBlock` | 1 | Voxels por bloco |
| `renderDistance` | 8 | Raio horizontal, em chunks |
| `verticalRenderDistance` | 6 | Alcance vertical, em chunks |
| `verticalRenderDistanceDown` | igual ao de cima | Alcance para baixo |
| `chunkYRange` | `[-32, 8]` | Faixa vertical do mundo, em chunks |
| `surfacePinRange` | `[0, 7]` | Camada sempre carregada. Use `null` em mundos com voxel pequeno |
| `initialDimension` | a primeira registrada | Dimensão inicial |
| `workerCount` | núcleos menos 1 | Quantidade de chunk workers, no mínimo 2 |

### Imagem

| Opção | Padrão | Descrição |
| --- | --- | --- |
| `chunkRenderer` | `'mesh'` | `'mesh'` ou `'raymarch'`. Ver [Renderização](rendering) |
| `greedyMeshing` | `true` | Une faces vizinhas iguais |
| `lodRings` | nenhum | Malha mais simples ao longe |
| `voxelGrain`, `voxelEdge` | 0,06 e 0 | Variação de tom e contorno de cada voxel |
| `chunkRiseAnimation` | `true` | Chunks novos sobem do chão |
| `brickAtlasSlots` | 98.304 | Raymarch: espaço para blocos de 8³ na GPU, com 512 bytes cada |
| `lightShadowBudget` | 3 | Raymarch: sombras de luzes próximas por pixel |
| `raymarchLook` | ver a referência | Raymarch: alcance da sombra, céu e água |

### Simulação e memória

| Opção | Padrão | Descrição |
| --- | --- | --- |
| `fluidSimulation` | conforme a escala | Ver [Fluidos](fluids) |
| `fluidTickIntervalMs` | 40 | Intervalo do autômato celular |
| `fluidMaxUpdatesPerTick` | 3000 | Células processadas por passo do autômato |
| `shareUniformChunks` | `true` | Chunks de um só material dividem memória |
| `openSkyMinY` | 0 | Altura em que falta de chunk acima vale como céu aberto |

> [!aviso] No raymarch, `verticalRenderDistance` não pode ser maior que a diferença entre os dois valores de `chunkYRange`. Com `[0, 5]`, o máximo é 5. Acima disso, a engine não inicia e mostra um erro do `GlobalBrickMap` no console.

## Como dimensionar

O número de chunks cresce com o quadrado do raio horizontal, e o de voxels com o cubo da resolução. Decida nesta ordem:

1. **Tamanho do voxel**, pelo detalhe de que você precisa.
2. **Alcance em metros**, convertido para chunks. Com voxel de 4 cm e chunk de 32, um chunk tem 1,28 m, e 30 m pedem 23 chunks.
3. **Faixa vertical**, a menor que contém os seus dados. Chunks fora de `chunkYRange` nem são pedidos.

O exemplo tiny-voxels mediu, com voxel de 4 cm e raymarch:

| Alcance | Chunks | Memória de vídeo do mundo |
| --- | --- | --- |
| 20 m | 18.000 | 173 MB |
| 30 m | 38.000 | 402 MB |
| 40 m | 69.000 | 687 MB |

Cada chunk worker tem a sua própria memória. Se o gerador guarda um conjunto grande de dados, reduza `workerCount`.
