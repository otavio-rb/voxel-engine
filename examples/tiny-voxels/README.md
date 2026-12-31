# Tiny Voxels

Mundo procedural infinito em voxels de **8 cm** (12 por metro) ou de **4 cm** (25 por metro), mais
finos que os 10 cm do Teardown. Todo o relevo e feito desses voxels, nao uma casca fina sobre blocos grandes.

O mundo e desenhado por **raymarch sobre um brickmap global**: zero malhas, um draw call para
tudo o que se ve. Ver `engine/render/brickmap/`.

## A convencao de escala

**1 metro = 1 bloco = 12 ou 25 voxels.** O personagem tem 1,10 m, e portas, escadas e tuneis sao feitos
para ele. Arvores vao de 4 a 12 m; o chao ondula entre 55 e 80 m de altitude.

**A distancia de visao custa VOXELS, nao metros.** Quem joga troca o tamanho na pausa, ou no endereco
com `?voxel=4` e `?voxel=8`. O padrao de quem nunca escolheu e `DESKTOP_VOXELS`, em `src/settings.ts`;
a variavel `VITE_VOXELS_PER_METER` o troca sem editar nada:

| resolucao | alcance |
| --- | --- |
| **12 voxels/m (8,3 cm)** | **62 m** |
| 25 voxels/m (4 cm) | 30 m |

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

## Bichos, folhas e outros objetos que se mexem

O terreno e tracado por raio; o que se mexe e malha, desenhada por cima com a mesma luz, nevoa e agua.
Um draw call por modelo, qualquer que seja o numero de copias. Tudo isto e da engine:

| peca | o que faz |
| --- | --- |
| `VoxelSculpt` | um punhado de voxels coloridos: `box`, `ellipsoid`, `paint`, `mirrored` |
| `VoxelModel` | pecas articuladas e animacoes; serve para bicho, porta, moinho, navio |
| `world.models` | poe copias no mundo: `spawn(model)`, depois mova `position` e `yaw` e chame `play` |
| `VoxelEntity` | entidade com corpo de voxels e um `EntityBehavior` (o que ela faz da vida) |
| `WalkBehavior`, `FlyBehavior`, `SwimBehavior` | comportamentos prontos, regulados por opcoes |
| `EntitySpawner` | mantem o mundo povoado em volta de quem olha, cada tipo no seu habitat |
| `BlockParticles` | blocos que soltam particulas: folha de copa, fagulha de brasa |
| `particles.wind` | o vento que leva as particulas, uma funcao `(x, z, tempo, saida)` em m/s |

```ts
const moinho = new VoxelModel({
  id: 'moinho', voxelSize: 0.08,
  parts: {
    torre: { voxels: new VoxelSculpt().box(-3, 0, -3, 3, 24, 3, 0xe8dcc0) },
    pas: { voxels: new VoxelSculpt().box(-14, 20, 5, 14, 21, 5, 0x8a5a34), pivot: [0, 21, 5], parent: 'torre' }
  },
  clips: { girar: { seconds: 6, pose: (t, p) => p.rotate('pas', 0, 0, t * Math.PI * 2) } }
});
const m = world.models.spawn(moinho);
m.position.set(x, y, z);
m.play('girar');
```

Os bichos deste jogo estao em `src/content/creatures/`, as folhas em `src/content/leaves.ts`, e quem
liga tudo e `src/plugins/nature.ts`. No chat: `/animal <tipo> [quantos]`, `/animais [on|off]` e
`/folhas [on|off]`.

## O gerador

`src/content/world/`. Tudo e medido em **metros** e feito para caber na distancia que se enxerga: o
ambiente muda em dezenas de metros, o chao em degraus de poucos centimetros.

| arquivo | o que decide |
| --- | --- |
| `shape.ts` | forma do chao, ambientes, lagos, riachos, trilhas, degraus, onde fica cada caverna e construcao |
| `TinyWorldGenerator.ts` | monta o chunk: chao, cavernas, construcoes, arvores, capim |
| `plan.ts` | desenha um objeto grande por pecas, a fatia que cai em cada chunk |
| `trees.ts`, `props.ts` | especies de arvore; arbustos, pedras, troncos, flores, samambaias |
| `caves.ts`, `buildings.ts` | tuneis, camaras, cristais, lampioes; pontes, e como uma construcao entra no chunk |
| `structures/` | cada construcao, e quais existem em cada bioma (`index.ts`); `/estrutura <nome>` leva ate uma |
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

## Som

Vento, folhas, agua e passaros (`src/sounds.ts`), e quebrar, por, andar, pular, nadar e cair
(`src/foley.ts`), gerados por codigo: nao ha arquivo de audio nem licenca envolvida. O recurso e da engine (`engine/audio/`) e serve para qualquer jogo:

| parte | onde roda | o que faz |
| --- | --- | --- |
| `ctx.sound` (`SoundStage`) | engine worker | `play`, `set`, `stop` e `setBed`; mede a parede entre a fonte e o ouvido |
| `FallingWater` | engine worker | acha a agua que cai: a que tem ar do lado. Serve para a gerada e para a derramada |
| `SpatialAudio` | pagina | toca em volta do jogador: distancia, direcao, abafamento e eco de caverna |
| `synth` | qualquer uma | ruido, filtros e notas para criar sons |

`src/plugins/ambience.ts` decide o que soa: a agua mais perto, o vento em rajadas e os passaros, que
cantam das copas de dia. O plugin aceita outro vento (`wind`) e outros poleiros (`perch`), e um
passaro de verdade pode cantar com `ctx.sound.play(songOf('thrush'), posicao)`. O volume fica na
pausa. O navegador so libera som depois do primeiro toque, clique ou tecla.

`src/plugins/foley.ts` toca o que o jogador faz e o que desaba. Cada bloco tem um material
(`src/content/materials.ts`), e cada material, uma receita usada para quebrar, por e pisar. Um tom novo
da paleta cai num material pelo nome; sem nenhum que case, e pedra. Os passos seguem `player.strides`, no
ritmo do balanco da camera, e as batidas vem de `body:impact`, da fisica. O que acontece quase junto e
agrupado (`SoundGroup`): derrubar uma casa sao dois sons por vez, e nao centenas. `tests/foley.test.mjs`
mede os volumes: passo abaixo de por, por abaixo de quebrar, quebrar abaixo da cachoeira.

## Rodando

```bash
npm install
npm run dev        # http://localhost:5173/examples/tiny-voxels/
npm run typecheck
npm run build
```

No PC o jogo desenha no maximo 90 quadros por segundo: sem limite, numa tela de 180 Hz, a placa nao
acompanha e os quadros saem em rajadas. O real e a taxa da tela dividida por um inteiro (90 a 180 Hz,
72 a 144 Hz, 60 a 120 e a 60 Hz). "Limite de FPS", na pausa, tira o limite na hora.

O chat (`;` ou `/`) aceita os comandos da engine e os daqui: `/help` lista todos, `/water`, `/lava`
e `/spring` derramam fluido na mira, `/scale 0.9` muda a escala do personagem.

| Tecla | Faz |
| --- | --- |
| E | inventario |
| `;` ou `/` | chat |
| F3 | painel de desempenho |
| Esc | pausa |
| Z e X | diminui e aumenta o raio de quebrar |
| R e T | diminui e aumenta o raio de construir |
| B | proximo tamanho, nos dois |
| F | voo |
| V | balanco de passo |
| G | passos do raio |

## Estrutura

```
src/
  content/      blocos, dimensao e o gerador de mundo (`world/`)
  plugins/      escultor (pincel de cavar e construir), jogador, fluidos e sons
  sounds.ts     os sons do ambiente, gerados por codigo
  foley.ts      os sons do que se faz e do que cai
  main.ts       menu, atalhos e a interface comum dos exemplos (`examples/shared/ui/UI.ts` e o CSS dela)
  workers/      entradas do engine worker, do chunk worker e do worker de fluido
```

## Dependencia da engine

Dentro deste repositorio, `@voxel/engine` e um atalho para a pasta `engine/`, definido no
`vite.config.ts` e no `tsconfig.json` da raiz. Editar a engine recarrega o exemplo na hora. Para
usar a engine em outro projeto, veja o README da raiz.
