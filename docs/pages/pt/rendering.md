## Malha ou raymarch

A opção `world.chunkRenderer` escolhe como o mundo é desenhado. O resto do código não muda.

| | `'mesh'` | `'raymarch'` |
| --- | --- | --- |
| Como desenha | Uma malha por chunk | Um raio por pixel, em um único desenho |
| Melhor para | Voxels grandes e superfícies planas | Voxels de poucos centímetros |
| Custo cresce com | Quantidade de geometria | Quantidade de pixels |
| Luz | Calculada nos workers, em 15 níveis | Traçada por pixel, colorida |
| Formas próprias (`meshBuilder`) | Sim | Não |
| Detalhe menor ao longe (`lodRings`) | Sim | Não |
| Fluido por volume | Não | Sim |

Comece pela malha. Mude para o raymarch quando o voxel ficar menor que uns 10 cm, porque nesse tamanho as faces quase não se unem e a malha fica maior que os próprios dados.

No raymarch, só os blocos de 8³ com mais de um material ocupam a memória de vídeo. Se `ctx.world.brickMapStats().allocFailures` passar de zero, aumente `brickAtlasSlots`. O sintoma são manchas de um só material.

## Qualidade dos efeitos

| Nível | Inclui |
| --- | --- |
| `off` | Sem efeitos |
| `low` | Ajuste de tom e cor |
| `medium` | Mais brilho e suavização de bordas |
| `high` | Mais sombras do sol e raios de luz |
| `ultra` | Mais oclusão de ambiente e sombras em resolução maior |

Troque com o comando `/shaders high` ou, em um plugin, com `ctx.setShaderQuality('high')`. O padrão é `high`. Os [comandos](commands#imagem) ajustam cada efeito em separado.

## Resolução dinâmica

Com `dynamicResolution: true` em `runEngineWorker`, a engine reduz a resolução interna quando a GPU passa de 7 ms por quadro. O limite é 60% por eixo. Os dois valores são ajustáveis:

```
dynamicResolution: { targetMs: 10, minScale: 0.5 }
```

## Passes próprios

Um passe de tela recebe a imagem anterior em `tDiffuse` e desenha por cima:

@code pass.ts | Imagem em cores falsas

Passes rodam em ordem crescente de `order`. Com `needsDepth: true`, o passe também recebe a profundidade em `tDepth`. Uniforms como `uTime`, `uResolution`, `uSunDirection` e `uCameraPos` são preenchidos quando o material os declara.

## Objetos Three.js

`ctx.scene` é uma cena comum. Malhas, linhas e luzes adicionadas por um plugin aparecem junto com o mundo, nos dois modos. As posições são em voxels.

As partículas de voxel saem de `ctx.particles.emit`, com posição, velocidade, cor, tamanho e duração. Elas colidem com o mundo.
