## runEngineWorker

@code start/engine.worker.ts | engine.worker.ts

| Opção | Padrão | Descrição |
| --- | --- | --- |
| `createChunkWorker` | obrigatória | Cria um chunk worker |
| `createFluidWorker` | nenhum | Cria o worker do [fluido por volume](fluids#volume) |
| `setup` | nenhum | Roda antes do mundo existir. Registre aqui blocos, dimensões e entidades |
| `plugins` | nenhum | Lista de plugins |
| `world` | ver [opções do mundo](chunk-worker) | Escala, alcance, gerador e renderizador |
| `spawnPoint` | `0, 40, 0` | Onde o jogador nasce. A engine procura o chão seco mais próximo |
| `targetTps` | 60 | Passos fixos de simulação por segundo |
| `maxFps` | sem limite | Máximo de quadros por segundo: a taxa da tela dividida por um inteiro que não passe dele. Muda em jogo por `ctx.maxFps` |
| `initialPlayerMode` | `'debug'` | `'debug'` voa sem colisão e `'normal'` anda |
| `player` | jogador padrão | Dimensões e velocidades. `false` cria um mundo sem jogador |
| `playerScale` | 1 | Tamanho do jogador em relação ao normal |
| `dynamicResolution` | desligada | Baixa a resolução interna quando a GPU passa do tempo |

## Plugins

Um plugin é um objeto com nome e uma função `setup`, chamada uma vez, com o mundo e o jogador já criados. É onde entra a lógica da aplicação.

@code plugin.ts | Um comando que mostra o tempo simulado

O contexto que ele recebe dá acesso a tudo:

| Campo | O que é |
| --- | --- |
| `ctx.world` | O mundo: [leitura e edição](editing), dimensão, hora do dia |
| `ctx.scene`, `ctx.camera`, `ctx.renderer` | Os objetos do Three.js. Adicione as suas malhas à cena |
| `ctx.player` | O jogador, ou `null` |
| `ctx.commands` | Registro de [comandos](commands) |
| `ctx.particles` | Partículas de voxel, com colisão |
| `ctx.shaders`, `ctx.postProcessor` | [Efeitos de imagem](rendering) |
| `ctx.voxelsPerBlock` | Escala do mundo |

Os métodos `teleportToSpawn`, `switchDimension`, `setFlight`, `executeCommand`, `setShadersEnabled` e `setShaderQuality` completam o contexto.

## Eventos do contexto

| Evento | Conteúdo | Uso |
| --- | --- | --- |
| `start` | nenhum | A simulação começou |
| `fixedUpdate` | `deltaMs`, `dtScale` | Lógica e física, em passo fixo |
| `render` | `alpha`, `frameDeltaMs` | Animação, uma vez por quadro |
| `predraw`, `postdraw` | nenhum | Imediatamente antes e depois do desenho |
| `shaders`, `shaders:quality` | estado | Os efeitos mudaram |
| `keydown`, `keyup` | tecla | Teclado |
| `mousedown`, `mouseup` | botão | Clique, com o ponteiro preso |
| `wheel` | `1` ou `-1` | Roda do mouse |
| `lock` | `true` ou `false` | O ponteiro foi preso ou solto |

Mudanças de câmera feitas em `predraw` precisam ser desfeitas em `postdraw`.

## Passo fixo

A simulação anda em passos de tamanho constante, separados da taxa de quadros. Se um quadro demorar, a engine faz no máximo dois passos e descarta o atraso. O mundo fica mais lento por um instante em vez de travar cada vez mais.

Para animar em `render` algo que se move em `fixedUpdate`, interpole com `alpha`.

## Cliques

A engine entrega o clique, e um plugin decide o que ele faz. Para editar voxels, use a `VoxelTool`: ela mira, mostra o contorno, repete enquanto o botão está segurado e emite `voxel:edit` no worker e na página.

@code clicks.plugin.ts

`before` recebe a edição antes de ela acontecer. Mude `radius`, `center` ou `material`, ou devolva `false` para cancelar. Com `radius` zero, a edição é de um voxel só.

| Campo de `voxel:edit` | Conteúdo |
| --- | --- |
| `action` | `remove` ou `add` |
| `position`, `normal` | O voxel editado e a face atingida |
| `material` | O bloco que saiu ou que entrou |
| `radius` | Raio da esfera, ou zero |

Troque `tool.material` quando a pessoa escolher outro bloco. A barra de blocos dos jogos do repositório faz isso, em `examples/shared/hotbar.ts`. O exemplo de [lidar](practical#lidar-de-drone) usa o clique para medir distâncias, sem a ferramenta.
