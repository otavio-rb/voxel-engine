## Registrar

Cada voxel guarda só um número, o id do bloco. O registro diz o que esse número significa.

@code blocks.ts

Registre os mesmos blocos no engine worker e nos chunk workers. Ids vão de 0 a 1023, e `AIR` vale -1. No [raymarch](rendering#malha-ou-raymarch), o maior id é 254, e ficar até 127 gasta menos memória.

## Propriedades

| Campo | Padrão | Descrição |
| --- | --- | --- |
| `id`, `name`, `color` | obrigatórios | Cor em hexadecimal, como `0x8a8d93` |
| `solid` | `true` | Bloqueia o jogador e as entidades |
| `opaque` | `true` | Esconde as faces vizinhas e barra a luz |
| `transparent` | `false` | Desenhado com transparência |
| `luminance` | 0 | Luz emitida, de 0 a 15, ou de 0 a 1 |
| `lightOpacity` | conforme o tipo | Luz perdida ao atravessar, de 0 a 15 |
| `slipperiness` | 0,6 | Atrito do chão. O gelo usa 0,98 |
| `roughness` | conforme o material | Aspereza do brilho, de 0,03 a 1 |
| `surfaceType` | `'default'` | `stone`, `foliage`, `magma`, `water` ou `lava` |
| `meshType`, `meshBuilder` | `'cube'` | Formas menores que um voxel |
| `fluid`, `flows`, `swimmable`, `fluidConfig` | não é fluido | Ver [Fluidos](fluids) |
| `air` | `false` | Tratado como vazio |

> [!aviso] Um fluido precisa de `solid: false` e `opaque: false`. Os dois começam em `true`, e sem isso o jogador anda sobre a água.

## Formas próprias

Com `meshType: 'microvoxel'` e um `meshBuilder`, o bloco vira um conjunto de caixas pequenas, como o capim do exemplo acima. As cores vão de 0 a 1. Isso só existe no modo de malha. No raymarch, todo voxel é um cubo.

## Consultar

`blockRegistry.get(id)` devolve a configuração, e `getByName` procura pelo nome. `isSolid`, `isOpaque` e `isFluid` leem tabelas prontas e podem ser chamados por voxel.

## Cor como dado

A engine não usa texturas. Para mostrar uma grandeza, como altitude ou temperatura, registre um bloco por faixa de valor e escolha o id na geração. Os exemplos de [aplicações práticas](practical) fazem isso.
