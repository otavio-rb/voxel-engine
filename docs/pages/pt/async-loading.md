Nem todo mundo é gerado por fórmula. Os voxels podem vir de um servidor, de um arquivo ou de um sensor. Este capítulo mostra as quatro formas de fazer isso, com o exemplo geo-voxels, que busca dados do Google Maps.

O gerador é síncrono: quando `generate` roda, os dados precisam estar na memória do chunk worker. O trabalho assíncrono acontece **antes** dele. Enquanto isso, a página e o engine worker continuam livres.

## Escolher a forma

| Situação | Forma |
| --- | --- |
| Uma área fixa, baixada uma vez | [Esperar o conjunto inteiro](#area-inteira-o-geo-voxels) |
| Uma área grande, em pedaços | [Um pedaço por região](#por-pedacos-sob-demanda) |
| Um arquivo aberto pelo usuário | [Enviar o volume aos workers](#volume-enviado-por-mensagem) |
| Dados que chegam o tempo todo | [Escrever nos chunks carregados](#dados-ao-vivo) |

## Área inteira: o geo-voxels

O exemplo `examples/geo-voxels` mostra lugares reais, como a Avenida Paulista, a partir do Google Photorealistic 3D Tiles. A área tem 300 × 300 m, com 160 m de altura e voxels de 1 m.

1. O chunk worker recebe um pedido e, antes de repassá-lo à engine, espera `ensurePresetLoaded`.
2. Na primeira vez, o código desce a árvore de tiles, escolhe os que têm detalhe suficiente e baixa até 16 arquivos por vez.
3. Os triângulos são convertidos para o plano local em metros e marcados na grade de voxels, com a cor da foto.
4. O volume é guardado no IndexedDB. Na próxima visita, ele abre sem rede.
5. O pedido segue para a engine, e o gerador só lê o volume.

O progresso chega à página por um `BroadcastChannel`, com as fases `tileset`, `downloading`, `solidifying`, `ready` e `error`. Assim o usuário vê uma barra, e não uma tela vazia.

O exemplo usa `workerCount: 1`, porque cada worker baixaria e guardaria a sua cópia do volume.

> [!nota] O geo-voxels baixa a área toda e depois gera os chunks. Ele não busca regiões novas enquanto o usuário anda. Para isso, use a forma por pedaços.

### Chave da API

O exemplo lê a chave de `VITE_GOOGLE_MAPS_API_KEY`, em um arquivo `.env` que não vai para o repositório. Sem chave, ele mostra um volume simples de reserva.

> [!aviso] Toda variável `VITE_` é copiada para o código que o navegador baixa. Restrinja a chave aos seus domínios no console do Google e defina um limite de uso. Confira também os termos do Google sobre guardar os tiles em cache.

## Por pedaços, sob demanda

Aqui cada chunk espera só o pedaço de que precisa. A câmera anda, a engine pede chunks novos, e os pedaços chegam pela rede.

@code async.chunk.worker.ts | chunk.worker.ts

Quatro cuidados fazem esse código funcionar:

- **Sempre responder.** O worker só recebe outro trabalho depois de devolver o atual. Se o `fetch` falhar e o erro não for tratado, aquele worker para de vez. Por isso o `catch` devolve `null`, e o chunk sai vazio.
- **Guardar a promessa.** Vários chunks pedem o mesmo pedaço. Com a promessa no mapa, ele é baixado uma vez por worker.
- **Não esperar em reconstruções.** Quando `existingBlocks` está presente, o trabalho só refaz a malha de um chunk editado.
- **`workerCount` limita os downloads.** Cada worker espera um pedaço por vez. Se a rede for o gargalo, aumente o número. Se for a memória, diminua.

Em uso longo, limite também o mapa de pedaços, apagando os mais antigos.

## Volume enviado por mensagem

Quando os dados nascem no engine worker, como um arquivo que o usuário abriu, ele pode entregá-los aos chunk workers. O exemplo de [lidar](practical#lidar-de-drone) funciona assim:

1. `createChunkWorker` guarda cada worker criado em uma lista.
2. O plugin converte o arquivo e envia o volume a todos com `postMessage`.
3. O chunk worker separa essa mensagem dos trabalhos da engine.
4. `ctx.world.reset()` refaz o mundo. As mensagens chegam em ordem, então os novos chunks já leem o volume novo.

## Dados ao vivo

Para um sensor ou uma simulação que não para, escreva direto nos chunks carregados, dentro de um tempo máximo por passo:

@code live.plugin.ts

Uma escrita em um chunk que ainda não carregou é ignorada. O plugin guarda os voxels por chunk e os aplica de novo no evento `chunk:ready`, o que também os recupera depois de um descarregamento.
