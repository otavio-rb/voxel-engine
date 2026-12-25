Uma dimensão reúne um gerador, a física e a atmosfera. Uma aplicação pode ter várias e trocar entre elas.

@code dimension.ts

Registre as dimensões no engine worker. O campo `generatorId` aponta para um gerador registrado no chunk worker. Sem nenhuma dimensão, a engine usa uma chamada `default`, com céu diurno e o gerador `default`.

## Física

`gravity` é a aceleração por passo, e 0,008 equivale à gravidade normal. A engine guarda os valores de `physics`, mas **não os aplica ao jogador**: chame `ctx.player.setGravity` ao trocar de dimensão, como no exemplo abaixo.

## Atmosfera

| Campo | Descrição |
| --- | --- |
| `skyType` | `skybox`, `space`, `hell`, `void` ou `subterranean` |
| `daySkyColor`, `nightSkyColor`, `horizonColor` | Cores do céu |
| `ambientDayColor`, `ambientNightColor`, `ambientIntensity` | Luz ambiente |
| `sunColor`, `sunHorizonColor`, `sunScale` | Sol a pino, sol no horizonte e tamanho |
| `fogNear`, `fogFar`, `fogColor` | Névoa. Feche-a antes do fim da região carregada |
| `hasDayNightCycle`, `hasClouds`, `hasSun`, `hasMoon`, `starsVisible` | O que aparece no céu |
| `hasSkyLight` | `false` para um mundo fechado |
| `minLight` | Claridade mínima no escuro total |
| `alwaysLit` | Mantém a iluminação mesmo sem efeitos |

Para mostrar dados, use uma atmosfera neutra: sem ciclo de dia, com `alwaysLit` e luz branca. A cor de um voxel não deve mudar com a hora.

## Trocar

- Na abertura, `world.initialDimension`.
- Da página, `engine.regenerateWorld('moon')`.
- De um plugin, `ctx.world.switchDimension`:

@code dimension.plugin.ts

A troca descarta os chunks atuais e gera os novos.
