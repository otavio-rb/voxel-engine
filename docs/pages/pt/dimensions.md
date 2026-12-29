Uma dimensão reúne um gerador, a física e a atmosfera. Uma aplicação pode ter várias e trocar entre elas.

@code dimension.ts

Registre as dimensões no engine worker. O campo `generatorId` aponta para um gerador registrado no chunk worker. Sem nenhuma dimensão, a engine usa uma chamada `default`, com céu diurno e o gerador `default`.

## Física

`gravity` é a aceleração por passo, e 0,008 equivale à gravidade normal. `ctx.switchDimension` a aplica ao jogador; `friction` e `jumpForce` ficam guardados para a sua aplicação ler.

## Atmosfera

| Campo | Descrição |
| --- | --- |
| `daySkyColor`, `nightSkyColor`, `horizonColor` | Cores do céu |
| `ambientDayColor`, `ambientNightColor`, `ambientIntensity` | Luz ambiente |
| `sunColor`, `sunHorizonColor`, `sunScale` | Sol a pino, sol no horizonte e tamanho |
| `fogNear`, `fogFar`, `fogColor` | Névoa. Feche-a antes do fim da região carregada |
| `hasDayNightCycle`, `hasClouds`, `hasSun`, `hasMoon`, `starsVisible` | O que aparece no céu |
| `hasSkyLight` | `false` para um mundo fechado |
| `minLight` | Claridade mínima no escuro total |
| `alwaysLit` | Mantém a iluminação mesmo sem efeitos |

Para mostrar dados, use uma atmosfera neutra: sem ciclo de dia, com `alwaysLit` e luz branca. A cor de um voxel não deve mudar com a hora.

## Mudanças no ar

`ctx.world.setEnvironment` muda nuvens, luz, névoa e agitação da água por cima da atmosfera da dimensão. `blendEnvironment` calcula um ponto da passagem entre dois estados:

@code environment.plugin.ts

| Campo | Descrição |
| --- | --- |
| `cloudCover`, `cloudColor`, `skyColor` | Nuvens, de 0 a 1, e as cores que tingem o céu |
| `fogNear`, `fogFar`, `fogColor` | Névoa, em blocos |
| `daylight` | Multiplica a luz do sol e a ambiente |
| `flash` | Clarão no céu inteiro, de 0 a 1 |
| `waterRoughness` | Agitação da superfície da água, de 0 a 1 |

Um campo `null` deixa o valor da dimensão. `setEnvironment(null)` desfaz tudo.

## Trocar

- Na abertura, `world.initialDimension`.
- Da página, `engine.regenerateWorld('moon')`.
- De um plugin, `ctx.switchDimension`, que também leva o jogador:

@code dimension.plugin.ts

A troca descarta os chunks atuais e gera os novos.
