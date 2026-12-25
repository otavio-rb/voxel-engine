## O jogador

O jogador é uma caixa com câmera em primeira pessoa. Ele tem dois modos:

| Modo | Comando | Comportamento |
| --- | --- | --- |
| `debug` | `/fly` | Voa e atravessa o mundo |
| `normal` | `/walk` | Anda, com gravidade e colisão |

As opções vão no campo `player` de `runEngineWorker`: dimensões, altura dos olhos, velocidade de voo, altura de degrau e tabela de movimento. Com voxels pequenos, defina `stepHeight`, para que o jogador suba degraus sem pular.

`playerScale` muda o tamanho do jogador, e `voxelsPerBlock` ajusta as velocidades à escala do mundo.

Para uma aplicação sem jogador, passe `player: false`. O mundo continua carregando em volta da câmera, que passa a ser sua: mova `ctx.camera` no evento `render`. Nesse modo, `ctx.player` e `ctx.interaction` são `null`.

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

## Raio

`raycastVoxel(mundo, origem, direcao, alcance)` responde o que está na mira. O último parâmetro, opcional, decide quais blocos param o raio. Ver [Leitura e edição](editing).
