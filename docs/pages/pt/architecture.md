## As threads

| Thread | Entrada | Responsabilidade |
| --- | --- | --- |
| Principal | `@voxel/engine` | Canvas, teclado, mouse e a interface da página |
| Engine worker | `@voxel/engine/worker` | Mundo, jogador, física, plugins e desenho |
| Chunk workers | `@voxel/engine/chunk-worker` | Geração dos chunks, luz inicial e malha |
| Fluid worker, opcional | `@voxel/engine/chunk-worker` | Fluido por volume |

A página entrega o canvas ao engine worker como `OffscreenCanvas`. A partir daí, travar a página não trava o mundo, e gerar o mundo não trava a página.

## O caminho de um chunk

1. O engine worker vê que a câmera se aproximou de uma região vazia e pede um chunk.
2. Um chunk worker livre chama o seu gerador, que preenche os voxels.
3. No modo de malha, o worker também calcula a luz e a geometria. No modo raymarch, ele classifica os voxels em blocos de 8³.
4. O resultado volta por transferência de memória, sem cópia.
5. O engine worker o publica dentro de um orçamento por quadro e emite `chunk:ready`.

Quando a câmera se afasta, o chunk é descarregado. Ele será gerado de novo se a câmera voltar.

## Regras que decorrem disso

- **Um registro por thread.** Blocos, geradores e dimensões precisam ser registrados em cada worker que os usa.
- **O gerador é uma função pura.** Os chunks nascem em qualquer ordem, em workers diferentes. O mesmo lugar tem que dar sempre o mesmo resultado, e um chunk não pode depender de outro já ter sido gerado.
- **Um objeto grande atravessa chunks.** Uma árvore não pode ser escrita só no chunk em que nasce. Cada chunk pergunta o que o toca e desenha a sua parte.
- **A página não tem acesso ao mundo.** Ela conversa com os plugins por [mensagens](core#mensagens).
- **Edições não são salvas.** Veja [Leitura e edição](editing#edicoes-e-descarregamento).

## Coordenadas

Uma unidade da cena é **um voxel**. O eixo Y aponta para cima. Um voxel na posição inteira `(x, y, z)` ocupa o cubo entre ela e `(x + 1, y + 1, z + 1)`.

A opção `voxelsPerBlock` diz quantos voxels formam um bloco. Ela serve para que gravidade, velocidade, alcance e altura do jogador continuem com o mesmo tamanho quando o voxel diminui. Com `voxelsPerBlock: 25`, um bloco de 1 m tem 25 voxels de 4 cm.

## Organização do repositório

| Pasta | Conteúdo |
| --- | --- |
| `engine/` | A engine. Nunca importa nada de `examples/`, e `npm run check:boundary` cobra isso |
| `examples/` | As aplicações, que usam a engine pelas três entradas públicas |
| `docs/` | Este manual e a referência de API |
| `tests/` | Testes, com `npm test` |
