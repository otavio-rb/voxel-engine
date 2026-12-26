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
| `hotbar` | nenhum | Blocos das teclas 1 a 9 |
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
| `ctx.interaction` | Mira e blocos, ou `null` |
| `ctx.commands` | Registro de [comandos](commands) |
| `ctx.particles` | Partículas de voxel, com colisão |
| `ctx.shaders`, `ctx.postProcessor` | [Efeitos de imagem](rendering) |
| `ctx.voxelsPerBlock` | Escala do mundo |

Os métodos `teleportToSpawn`, `executeCommand`, `setShadersEnabled` e `setShaderQuality` completam o contexto.

## Eventos do contexto

| Evento | Conteúdo | Uso |
| --- | --- | --- |
| `start` | nenhum | A simulação começou |
| `fixedUpdate` | `deltaMs`, `dtScale` | Lógica e física, em passo fixo |
| `render` | `alpha`, `frameDeltaMs` | Animação, uma vez por quadro |
| `predraw`, `postdraw` | nenhum | Imediatamente antes e depois do desenho |
| `shaders`, `shaders:quality` | estado | Os efeitos mudaram |
| `keydown`, `keyup` | tecla | Teclado |
| `block:break`, `block:place` | `position`, `normal`, `blockType` | O jogador editou o mundo |

Mudanças de câmera feitas em `predraw` precisam ser desfeitas em `postdraw`.

## Passo fixo

A simulação anda em passos de tamanho constante, separados da taxa de quadros. Se um quadro demorar, a engine faz no máximo dois passos e descarta o atraso. O mundo fica mais lento por um instante em vez de travar cada vez mais.

Para animar em `render` algo que se move em `fixedUpdate`, interpole com `alpha`.

## Interceptar cliques

`ctx.interaction.clickHandler` recebe o botão antes da engine. Devolva `true` para dizer que o clique foi tratado, e nenhum bloco é quebrado ou colocado. O exemplo de [lidar](practical#lidar-de-drone) usa isso para medir distâncias.
