Um voxel pode guardar qualquer coisa que tenha posição. Este capítulo mostra quatro usos fora de jogos. O de lidar é uma aplicação completa do repositório, e os outros são a parte central do código, para você adaptar.

O caminho é sempre o mesmo:

1. **Ler** o dado no formato original.
2. **Converter** para a grade: subtrair uma origem, dividir pelo tamanho do voxel e arredondar para baixo.
3. **Escolher o bloco** que representa o valor, como uma faixa de altitude.
4. **Entregar** à engine por um gerador ou por escrita direta.
5. **Guardar a origem e a escala**, para transformar um clique de volta em uma medida real.

## Lidar de drone

O exemplo `examples/lidar` abre uma nuvem de pontos e a mostra em voxels. Com o servidor de desenvolvimento ligado, ele fica em `/examples/lidar/`.

- Abre **LAS** de 1.0 a 1.4 sem compressão, e texto **XYZ** ou **CSV** com `x y z classe`.
- Sem arquivo, usa um levantamento fictício de 220 × 220 m, com relevo, córrego, prédios, árvores e rede elétrica.
- O voxel vai de 50 cm a 5 m, e a cor mostra altitude ou classe.
- Um clique mostra a coordenada do levantamento e a distância até o clique anterior.

A amostra tem 345.819 pontos. Com voxel de 1 m, eles viram 94.671 voxels em cerca de 0,2 s na máquina em que foi testada.

### Como funciona

| Arquivo | Papel |
| --- | --- |
| `pointCloud.ts` | Lê LAS e texto. Não conhece a engine |
| `voxelVolume.ts` | Agrupa pontos em voxels e volta do voxel para a coordenada |
| `content.ts` | Blocos por altitude e classe, e o gerador |
| `plugin.ts` | Recebe o arquivo, distribui o volume e trata o clique |

Vários pontos caem no mesmo voxel. O exemplo fica com a classe da maioria, o que evita que um ponto isolado mude a cor.

Os eixos mudam no caminho. O levantamento usa Z para cima, e a engine usa Y. Leste vira X, altitude vira Y e norte vira -Z.

### Cuidados com um levantamento real

- **Coordenadas grandes.** UTM tem sete dígitos. Mantenha os pontos em 64 bits até subtrair a origem.
- **Voxel e densidade.** Com um voxel menor que a distância entre os pontos, o chão fica furado. Comece com o dobro dessa distância.
- **LAZ.** O formato comprimido não é lido. Converta antes, por exemplo com o PDAL: `pdal translate entrada.laz saida.las`.
- **Precisão.** A medida tem a precisão do voxel. Para um laudo, meça na nuvem original.
- **Arquivos muito grandes.** O exemplo carrega tudo na memória do navegador. Para bilhões de pontos, converta antes em pedaços e use o [carregamento sob demanda](async-loading#por-pedacos-sob-demanda).

## Tomografia

Um exame é uma pilha de fatias com um valor por posição. Um intervalo de valores vira um material:

@code tomography.ts

O exemplo separa tecido e osso pela escala Hounsfield. Para ver o interior, corte com `editSphere` ou deixe de gerar um dos lados. A engine não lê DICOM, então extraia as fatias antes com uma biblioteca própria.

> [!aviso] É uma visualização. A engine não foi validada para diagnóstico.

## Relevo e água reais

Uma grade de altitudes, como a de um modelo digital de terreno, preenche cada coluna até a sua altura:

@code heightmap.ts

O campo `seaLevel` alaga tudo abaixo de uma cota. Mudar o valor e chamar `ctx.world.reset()` mostra, por exemplo, a área de um reservatório cheio. Isso é um corte por altura: a água aparece também em baixadas sem ligação com o rio. Para a água correr, use a [simulação de fluidos](fluid-simulation).

## Gêmeo digital

Aqui a geometria é fixa e o estado muda. A página recebe leituras de sensores e as repassa com `engine.send('sensor', leitura)`. O plugin repinta a sala:

@code twin.plugin.ts

O mapa de salas liga o nome do sensor a uma caixa de voxels. O mesmo desenho serve para ocupação de um armazém, estado de máquinas ou consumo por andar.

## Outros usos

- **Escavação e volume.** `editSphere` devolve os voxels removidos. A contagem vezes o volume do voxel dá os metros cúbicos.
- **Linha de visada.** `raycastVoxel` entre dois pontos diz se há algo no caminho, para antenas ou câmeras.
- **Obra por etapas.** Um bloco por fase e um gerador que recebe a data mostram o andamento.
