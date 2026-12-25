## Criar e iniciar

`VoxelEngine` é a única classe de que a página precisa. Ela recebe o canvas e o engine worker:

@code start/main.ts | main.ts

`start` aceita três opções:

| Opção | Efeito |
| --- | --- |
| `worldType` | Id de um gerador ou dimensão a carregar no lugar do inicial |
| `flight` | `true` começa voando, `false` começa andando com colisão |
| `shaders` | `true` ou `false` para os efeitos de imagem |

`destroy` remove os ouvintes e encerra o worker. Um canvas só pode ser entregue uma vez, então crie um elemento novo antes de criar outra engine.

## Mensagens

`send` leva um dado da página para os plugins, e `on` recebe o que eles emitem.

@code messages.main.ts | Na página

@code messages.plugin.ts | No engine worker

Os dados são copiados na passagem. Arquivos grandes, como um `ArrayBuffer`, também podem ser enviados, com o custo da cópia.

## Eventos

| Evento | Conteúdo | Quando |
| --- | --- | --- |
| `stats` | `EngineStats` | A cada quadro desenhado, depois do início |
| `lock_change` | `isLocked`, `wasLocked` | O ponteiro foi preso ou solto |
| `block:break` | `position`, `normal`, `blockType` | O jogador quebrou um bloco |
| `block:place` | `position`, `normal`, `blockType` | O jogador colocou um bloco |
| `selection_change` | `type`, `slot` | Mudou o bloco selecionado |
| `chat:message` | `text` | Um comando respondeu |
| `keydown` | tecla | Tecla apertada na página |

Qualquer nome emitido por um plugin com `ctx.emitToMain` chega do mesmo jeito.

`stats` traz posição, direção, `fps`, `frameTimeMs`, `renderTimeMs`, `worstFrameMs`, `triangles`, `loadedChunks`, memória e o estado dos workers. Como chega a cada quadro, limite a atualização da sua interface.

> [!aviso] Um erro fatal no engine worker aparece no console, mas não gera evento. Para tratá-lo na página, escute `message` no próprio `Worker` e procure o tipo `fatal_error`.

## Entrada

| Método | Uso |
| --- | --- |
| `lockPointer()`, `unlockPointer()`, `isLockedPointer()` | Prender e soltar o ponteiro |
| `setInputBlocked(true)` | Ignorar teclado e mouse enquanto um menu está aberto |
| `sendKeyDown(key)`, `sendKeyUp(key)` | Simular teclas, por exemplo com botões na tela |
| `sendMouseMove`, `sendMouseDown`, `sendMouseUp` | Simular o mouse |
| `setMobileMode(true)` | Dispensar o ponteiro preso em telas de toque |

## Controle do mundo

| Método | Uso |
| --- | --- |
| `sendCommand('/time', ['noon'])` | Executar um [comando](commands) |
| `teleport(x, y, z)` | Mover o jogador |
| `setFlightMode(true)` | Alternar entre voar e andar |
| `toggleShaders(true)` | Ligar e desligar os efeitos |
| `regenerateWorld('moon')` | Trocar de mundo |
| `setHotbar([1, 2])`, `selectBlock(1)`, `selectSlot(0)` | Barra de blocos |

## Câmera orbital

`createOrbitCameraRig` monta uma câmera que gira em volta de um alvo. Ela roda na página e serve a cenas Three.js próprias, sem o engine worker. O [laboratório de fluidos](fluid-simulation) usa esse arranjo.
