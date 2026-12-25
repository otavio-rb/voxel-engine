Toda leitura e escrita de voxels acontece no engine worker, por `ctx.world`.

@code editing.ts

## Ler

| Método | Resultado |
| --- | --- |
| `getBlock(x, y, z)` | Id do bloco. `AIR` se está vazio **ou** se o chunk não carregou |
| `isColumnLoaded(x, y, z)` | Diz se o chunk daquela posição está carregado |
| `isBlockSolid(x, y, z)` | Se há colisão ali |
| `getWaterLevel(x, y, z)` | Nível de fluido, de 0 a 255 |
| `drySurfaceAt(x, z, topo, base)` | Altura do primeiro chão seco, ou `null` |

`raycastVoxel` segue um raio e devolve o voxel atingido, a face, o ponto exato e a distância. Ele percorre a grade, sem depender de malha.

## Escrever

| Método | Quando usar |
| --- | --- |
| `setBlockAt(x, y, z, id)` | Um voxel. Atualiza a imagem e acorda os fluidos |
| `editSphere(centro, raio, modo, id)` | Escavar com `destroy`, preencher com `fill` ou trocar material com `paint` |
| `setBlockFast` e `flushDirtyChunks` | Muitos voxels de uma vez |
| `destroyBlock`, `addBlock` | A partir de um ponto e de uma face, como em um clique |

`editSphere` devolve o que mudou, com o bloco anterior. É o necessário para desfazer, para contar volume ou para enviar a outro usuário.

> [!dica] Nunca chame `setBlockAt` em um laço grande, porque cada chamada refaz o chunk. Use `setBlockFast`, que só anota, e um `flushDirtyChunks` no fim.

`setBlockFast` não acorda os fluidos em volta. Se o lote abrir passagem para água, chame `ctx.world.fluidCA.wakeRadius(x, y, z, raio)`, ou use `editSphere`.

## Edições e descarregamento

As edições vivem na memória do chunk. **Quando ele é descarregado, elas se perdem**, e o gerador recria o original na volta. A engine não tem salvamento. Para manter as edições:

1. Guarde cada mudança em um mapa por chunk. `block:break`, `block:place` e o retorno de `editSphere` dão o que é preciso.
2. No evento `chunk:ready`, reaplique as daquele chunk com `setBlockFast`.
3. Grave o mapa no IndexedDB ou em um servidor.

O código de [dados ao vivo](async-loading#dados-ao-vivo) já faz os dois primeiros passos.

## Eventos do mundo

`ctx.world.events` emite `chunk:ready` uma vez a cada carregamento de chunk, com `key`, `data` e `chunkSize`.
