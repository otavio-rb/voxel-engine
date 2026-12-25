Há três formas de gerar um mundo, da mais pronta à mais livre. As três produzem um `WorldGenerator`, registrado no chunk worker.

## Relevo por camadas e densidade

@code world.ts

### createWorld

Junta relevo, biomas, camadas de solo, minérios e cavernas:

- `terrain` aplica as camadas em ordem. Comece por `baseTerrain` e acrescente `mountains`, `hills` ou uma camada sua.
- `overrides` troca o relevo dentro de um retângulo, por exemplo para deixar um terreno plano.
- `biomes.rules` é testada em ordem, com temperatura e umidade. A primeira que servir vence, então termine com uma que sempre aceita.
- `layers` diz, por bioma, o que fica na superfície e abaixo dela.
- `ores` e `caves` são opcionais.

### customGenerator

Recebe uma função chamada para cada voxel. Onde `density` é maior que zero, há material. Serve para formas que um mapa de alturas não descreve: esferas, ilhas, túneis, volumes medidos.

## WorldGenerator direto

É a forma mais rápida, porque você controla o laço. Os [primeiros passos](getting-started) mostram um gerador completo. O contexto oferece:

| Campo | Uso |
| --- | --- |
| `startX`, `endX`, e os de Y e Z | Limites do chunk. O fim não é incluído |
| `setBlock(x, y, z, id)` | Escreve um voxel. Fora do chunk, é ignorado |
| `getBlock`, `clearBlock` | Lê e apaga dentro do chunk |
| `octaveBaseNoise(x, z, escala, oitavas)` | Ruído em camadas, entre -1 e 1 |
| `simplex` | Ruído 2D e 3D, já com a semente |
| `worldParams` | Semente e tipo do mundo |
| `voxelsPerBlock` | Multiplique por ele toda medida escrita em blocos |

As peças de `createWorld` também são exportadas: `sampleHeight`, `classifyBiome`, `applySurfaceLayers`, `scatterOres` e `CaveCarver`. Use-as em um gerador seu.

## Regras para um gerador correto

- Não use `Math.random`. Use o ruído, ou `cellHash2` e `cellHash3`, que dependem só da posição.
- Um objeto maior que um chunk tem que ser desenhado por todos os chunks que toca.
- Percorra só a interseção entre o chunk e o que há para escrever. A maior parte dos chunks é ar.
- No raymarch, evite sortear o material voxel a voxel dentro da rocha maciça. Cada bloco de 8³ com mais de um material ocupa memória de vídeo.
- Água colocada na geração deve nascer em repouso, abaixo da margem. Assim ela não acorda a simulação ao carregar.
