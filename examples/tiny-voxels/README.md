# Tiny Voxels

Mundo procedural infinito em voxels de **4 cm** (25 por metro) — mais fino que os 10 cm do
Teardown. Todo o relevo e feito desses voxels, nao uma casca fina sobre blocos grandes.

O mundo e desenhado por **raymarch sobre um brickmap global**: zero malhas, um draw call para
tudo o que se ve. Ver `engine/render/brickmap/`.

## A convencao de escala

**1 metro = 1 bloco = 25 voxels.** O personagem tem 1,8 m, e portas, escadas e tuneis sao feitos
para ele. Arvores vao de 4 a 12 m; o chao ondula entre 55 e 80 m de altitude.

**A distancia de visao custa VOXELS, nao metros.** `VOXELS_PER_BLOCK` em `src/config.ts` e o unico
lugar a mexer, e a variavel `VITE_VOXELS_PER_METER` troca o valor sem editar nada:

| resolucao | alcance |
| --- | --- |
| **25 voxels/m (4 cm)** | **30 m** |
| 12 voxels/m (8,3 cm) | 62 m |

**O voxel nao e unidade de interacao.** Nenhuma ferramenta remove um voxel so: tudo opera em
esfera, via `editSphere` da engine.

## Renderizacao: brickmap global

O caminho de malha (greedy meshing) nao serve a este mundo, e a medicao e direta: num chunk de
superficie, o greedy meshing funde apenas 1,99x, gera 10,9x mais geometria que dados de voxel
e leva ~76 ms por chunk. A fusao baixa nao e acidente — greedy meshing precisa de superficie
plana, e superficie plana e justamente o que faz um minivoxel parecer um bloco grande. Quanto
melhor o terreno fica, pior a malha fica.

O primeiro prototipo de raymarch trocou isso por algo pior: uma caixa por chunk, cada uma com
a sua textura 3D e o seu material. A visao configurada pedia ~28.000 chunks vivos, ou seja
28.000 draw calls e mais de 1 GB de VRAM. **O custo era a contagem de objetos, nao o tracado
do raio** — nenhum conserto de shader mudaria o numero.

Hoje existem duas texturas e um draw call para o mundo inteiro:

| | o que guarda |
| --- | --- |
| grade de indirecao | um texel R32UI por brick de 8³: ar, solido uniforme, ou indice no atlas |
| atlas de bricks | R8UI com os ids de bloco dos bricks **mistos**, e so deles |

A economia vem de nao armazenar o que e uniforme: ar aberto e rocha macica custam 4 bytes por
512 voxels em vez de 512. So a casca — superficie, parede de caverna, veio de cristal — chega
ao atlas. O enderecamento e em toro (`b mod N`), entao andar nao move nada na GPU.

### Coerencia de brick: a regra que o gerador tem de respeitar

Como so brick MISTO gasta memoria, **variar material voxel a voxel dentro de rocha macica e o
maior consumidor de memoria do mundo**. Um `hash3(x, y, z)` escolhendo entre dois tipos de
pedra nas camadas profundas tornava todo brick de rocha misto: a rocha profunda custava 45 a
62 slots por chunk contra 9 a 20 perto da superficie, e a visao inteira pedia mais slots do
que o atlas tinha. Daqui para baixo da pele, a variacao e por brick (`brickHash`) ou em faixas
multiplas de 8 voxels. No gerador atual quem cuida disso e o `core` de cada `Coat` (`world/plan.ts`):
so a casca visivel tem varios tons, o miolo e de um bloco so.

### Luz

Nao ha lightmap. Sol, ceu e cada aglomerado de cristal emissivo sao **raios secundarios**
tracados na mesma estrutura, o que da luz colorida de verdade (o verde do musgo e o azul do
cristal na mesma parede) sem custo de carregamento de chunk.

Um filtro importa muito: so voxel emissivo **exposto ao ar** entra na lista de luzes. O
gerador semeia veios de gema dentro da rocha e a esmagadora maioria nunca encosta em ar —
medido, 99,2% das candidatas sao cristais enterrados que nao iluminam nada.

## Distancias e o que as fixa

**30 m na horizontal, 14 m para cima e 18 m para baixo, tudo em resolucao cheia.** Nao ha LOD: a
nevoa fecha pouco antes da borda carregada (`ProceduralWorld.raymarchReach`). Para cima cabem as
arvores e as torres do castelo. As medidas estao em `src/workers/engine.worker.ts`.

O orcamento e o atlas: se estourar, `world.brickMapStats().allocFailures` deixa de ser zero e
aparecem manchas de pedra uniforme.

## O gerador

`src/content/world/`. Tudo e medido em **metros** e feito para caber na distancia que se enxerga: o
ambiente muda em dezenas de metros, o chao em degraus de poucos centimetros.

| arquivo | o que decide |
| --- | --- |
| `shape.ts` | forma do chao, ambientes, lagos, riachos, trilhas, degraus, onde fica cada caverna e construcao |
| `TinyWorldGenerator.ts` | monta o chunk: chao, cavernas, construcoes, arvores, capim |
| `plan.ts` | desenha um objeto grande por pecas, a fatia que cai em cada chunk |
| `trees.ts`, `props.ts` | especies de arvore; arbustos, pedras, troncos, flores, samambaias |
| `caves.ts`, `buildings.ts` | tuneis, camaras, cristais, lampioes; castelo, ruinas, pontes |
| `palette.ts` | os tons, ids 32 a 127 |
| `spawn.ts` | acha a margem de lago onde o jogador nasce |

### Tres regras

1. **Funcao pura da semente e da posicao.** Os chunks nascem em varios workers e em qualquer ordem.
   Cache so guarda o que daria para recalcular.
2. **Nada e escrito "no chunk onde nasce".** Uma arvore de 8 m atravessa dezenas de chunks de 1,28 m;
   cada chunk pergunta o que o toca e desenha a sua parte. O gerador anterior fazia o contrario, e
   toda arvore saia cortada na borda do primeiro chunk.
3. **Agua nasce em repouso.** Lago fica abaixo da margem mais baixa, e riacho e uma escada de trechos
   nivelados. Assim nenhuma agua acorda o simulador de fluidos ao carregar.

`tests/tiny-world.test.mjs` cobra as tres, e tambem que se possa entrar andando nas cavernas.

## Rodando

```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck
npm run build
```

O chat (`;` ou `/`) aceita os comandos da engine e os daqui: `/help` lista todos, `/water`, `/lava`
e `/spring` derramam fluido na mira, `/scale 0.9` muda a escala do personagem.

| Tecla | Faz |
| --- | --- |
| E | inventario |
| `;` ou `/` | chat |
| F3 | painel de desempenho |
| Esc | pausa |
| B | tamanho do pincel |
| F | voo |
| V | balanco de passo |
| G | passos do raio |

## Estrutura

```
src/
  content/      blocos, dimensao e o gerador de mundo (`world/`)
  plugins/      escultor (pincel de cavar e construir), jogador e fluidos
  main.ts       menu, atalhos e a interface do jogo de blocos (`examples/game/ui/UI.ts` e o CSS dele)
  workers/      entradas do engine worker e do chunk worker
```

## Dependencia da engine

A engine e consumida como **dependencia real**, nao como pasta compartilhada:

```json
"@voxel/engine": "file:../voxel-engine.js/engine"
```

`npm install` cria um symlink, e o pacote expoe TypeScript direto (`exports` aponta para os
`.ts`), entao editar a engine recarrega este jogo na hora via HMR. O `vite.config.ts` cuida
dos dois detalhes que isso exige: `optimizeDeps.exclude` para o Vite nao pre-bundlar o pacote,
e `server.fs.allow` porque o symlink resolve para fora da raiz do projeto.
