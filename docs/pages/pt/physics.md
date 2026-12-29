## O jogador

O jogador é uma caixa com câmera em primeira pessoa. Ele tem dois modos:

| Modo | Comando | Comportamento |
| --- | --- | --- |
| `debug` | `/fly` | Voa e atravessa o mundo |
| `normal` | `/walk` | Anda, com gravidade e colisão |

As opções vão no campo `player` de `runEngineWorker`: dimensões, altura dos olhos, velocidade de voo, altura de degrau e tabela de movimento. Com voxels pequenos, defina `stepHeight`, para que o jogador suba degraus sem pular.

`playerScale` muda o tamanho do jogador, e `voxelsPerBlock` ajusta as velocidades à escala do mundo.

Para uma aplicação sem jogador, passe `player: false`. O mundo continua carregando em volta da câmera, que passa a ser sua: mova `ctx.camera` no evento `render`. Nesse modo, `ctx.player` é `null`.

## Colisão

`KinematicBody` move uma caixa contra a grade, um eixo por vez. Não há corpo rígido, rotação nem empilhamento. O resultado diz em quais eixos bateu e se há chão.

| Campo | Padrão | Descrição |
| --- | --- | --- |
| `dimensions` | obrigatório | `width`, `height` e `depth` |
| `gravity` | 0,008 | Aceleração por passo |
| `friction` | 0,9 | Quanto da velocidade horizontal sobra a cada passo |
| `stepHeight` | 0 | Degrau que o corpo sobe sozinho |
| `followGround` | `false` | Acompanha o chão ao descer. Útil com voxels pequenos |

As velocidades são por passo de 1/60 de segundo. `stepPhysics` e `applyPhysics` recebem quantos desses passos se passaram, como o `dtScale` do evento `fixedUpdate`.

## Entidades

Uma entidade é um corpo com malha. Estenda `Entity`, mova em `update` e chame `applyPhysics`:

@code entity.ts

`ctx.world.getEntityManager()` guarda as entidades e chama o `update` de cada uma a cada passo fixo, com o tempo em milissegundos. `entityRegistry` guarda fábricas por nome, para criar entidades a partir de um comando ou de um arquivo.

A altura de `position` é a dos pés.

## Objetos de cena

O que tem geometria própria e não colide com a grade, como um marcador, um feixe ou um planeta, estende `SceneObject`: um `Group` do Three.js com `update`, em segundos, e `dispose`, que o tira de cena e libera a geometria e os materiais. `SceneObjects` guarda os de um tipo:

@code scene.object.ts

O terreno cobre o objeto e o objeto cobre o terreno, com malha ou com raymarch. A luz, a sombra e a névoa do mundo não chegam nele: elas são do material que você escolher. A posição é em voxels.

Material guardado fora do objeto não é liberado sozinho. Faça isso em `release`.

## Empurrar e puxar

`bodiesWithin(mundo, jogador, centro, raio)` devolve o jogador e as entidades ao alcance de um ponto, com a direção, a distância e a proximidade, de 0 a 1. `push` soma uma velocidade ao corpo, em voxels por passo. Para puxar, use a direção com sinal trocado.

Para escavar junto, use `ctx.world.editSphere`.

## Raio

`raycastVoxel(mundo, origem, direcao, alcance)` responde o que está na mira. O último parâmetro, opcional, decide quais blocos param o raio. Ver [Leitura e edição](editing).
