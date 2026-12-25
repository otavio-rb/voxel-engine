A engine tem três simuladores. Este capítulo diz como ligar cada um em um mundo. Para usar a água como simulação, fora de um mundo, veja [Simulação de fluidos](fluid-simulation).

## Escolher

| Modo | `fluidSimulation` | Como funciona | Use quando |
| --- | --- | --- | --- |
| Escalar | `'scalar'` | Nível que diminui com a distância da fonte | Blocos grandes, visual clássico |
| Autômato celular | `'cellular_automata'` | Cada voxel está cheio ou vazio, e se move | Voxels pequenos, volumes moderados |
| Volume | `'volume'` | Cada voxel guarda de 0 a 255 e o total se conserva | Volume importa, ou há muita água |
| Nenhum | `'none'` | Água parada | O mundo não precisa de água viva |

O padrão é o autômato quando `voxelsPerBlock` é maior que 1, e o escalar nos outros casos.

## Registrar fluidos

@code fluid.blocks.ts

| Campo de `fluidConfig` | Descrição |
| --- | --- |
| `viscosity` | Passos entre dois movimentos. 1 para água, 3 para lava |
| `reactions` | O que acontece ao tocar outro fluido. A chave é o id do outro |
| `isSpring`, `emitsFluidId` | O bloco é uma nascente e solta esse fluido sem parar |

## Autômato celular

A cada passo, uma célula de água tenta, nesta ordem: cair, descer na diagonal e andar para o lado. Para o lado, ela só anda se houver um degrau próximo ou água por cima.

Células que não têm para onde ir dormem e deixam de custar. Um lago parado não consome processamento. Mexer perto dele acorda a região.

Ele roda no engine worker, com até 3000 células por passo. `ctx.world.fluidCA` dá acesso a ele: `wakeRadius`, `addSpring`, `activeCount`, `springCount` e `enabled`.

> [!nota] O autômato move voxels inteiros. Um voxel de água não se divide, então uma superfície grande pode parar com um degrau de um voxel.

## Volume

Este modo roda em um worker próprio e só existe com o raymarch:

@code fluid.worker.ts

@code fluid.engine.worker.ts | engine.worker.ts

Sem `createFluidWorker` ou sem raymarch, a engine avisa no console e usa o autômato.

O mundo continua dono dos voxels. O worker recebe só as regiões em que há água se mexendo, e uma edição do usuário vale mais que a simulação. A borda de um chunk que não carregou funciona como parede.

`ctx.world.volumeFluids.stats` mostra os blocos ativos e o tempo do último passo.

## Nascentes e quedas

Uma nascente é um bloco comum com `isSpring`. Coloque-a no alto de uma encosta e a água desce até achar onde parar. Duas regras evitam surpresas:

- **Dê uma saída à água.** Sem saída, a poça cresce sem parar, e o custo cresce com ela.
- **Conte com o descarregamento.** Água criada por uma nascente se perde quando o chunk sai da memória.

A nascente solta até 64 unidades por passo no modo volume, um quarto de voxel, e uma célula a cada 4 passos no autômato.

> [!nota] Uma cachoeira para o tiny-voxels, feita com o fluido por volume, está em desenvolvimento e ainda não faz parte da engine. Este manual descreve só o que já está nela.

## Controlar em execução

O comando `/fluid` alterna modos e mostra o estado: `off`, `on`, `ca`, `scalar`, `volume`, `clear` e `wake [raio]`.
