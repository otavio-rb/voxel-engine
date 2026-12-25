A água da engine não depende de jogo, jogador nem mundo carregado. Este capítulo usa o simulador sozinho, em uma cena própria, com medidas.

## O laboratório

O exemplo `examples/fluid-lab` simula o rompimento de uma barragem em um vale de 256 × 192 m, com células de 2 m. Com o servidor de desenvolvimento ligado, ele fica em `/examples/fluid-lab/`.

- **Romper** abre uma brecha na barragem.
- **Cheia** liga uma linha de nascentes na cabeceira.
- A cor da água mostra a profundidade.
- O painel mostra área alagada, maior lâmina, volume no vale, o que entrou, o que saiu e a diferença do balanço.

A diferença precisa ser zero: toda a água que entrou está no vale ou saiu pela foz. Um teste do repositório cobra isso.

## O modelo

`FluidVolume` é um autômato celular em três dimensões. Cada célula guarda de 0 a 255, e mover água é tirar de uma célula e pôr em outra. Nada é criado ou perdido.

A cada passo, para cada célula com água:

1. **Queda.** A água desce até 4 células, ou completa a que está logo abaixo.
2. **Nivelamento.** Entre vizinhas com água, passa metade da diferença.
3. **Espalhamento.** Em chão plano, uma célula só se divide com mais de 160 unidades. Sem esse limite, um balde viraria uma película sem fim.
4. **Borda.** Se o vizinho é um degrau, toda a água vai para ele.

As células ficam em blocos de 8³. Um bloco que passa 12 passos sem mudar dorme, e a água parada deixa de custar.

## Usar o simulador

@code fluid.volume.ts

> [!nota] `FluidVolume` ainda não é exportado pelo pacote. Dentro do repositório, importe pelo caminho do arquivo, como acima.

| Método | Uso |
| --- | --- |
| `load(bx, by, bz, ids, levels, wake)` | Entrega um bloco de 8³. A ordem é `(y * 8 + z) * 8 + x` |
| `edit(x, y, z, id, nivel)` | Muda uma célula e acorda a região |
| `step()` | Avança um passo |
| `levelAt`, `idAt` | Lê uma célula. `levelAt` devolve -1 se o bloco não existe |
| `takeChanges()` | Os blocos que mudaram desde a última chamada, ou `null` |
| `takeRequests()` | Blocos que a água alcançou e que faltam |
| `takeReactions()` | Reações entre fluidos, para efeitos |
| `volume`, `emitted`, `consumed` | Contabilidade, em unidades de 1/255 de célula |
| `activeCount`, `brickCount` | Blocos acordados e blocos na memória |

Um bloco ausente vale como parede. Isso deixa montar qualquer recipiente e carregar o domínio aos poucos: responda a `takeRequests` com `load`.

## Das unidades para medidas

- **Volume.** `volume / 255` vezes o volume da célula. Com células de 2 m, uma célula cheia tem 8 m³.
- **Profundidade.** Some os níveis da coluna, divida por 255 e multiplique pela altura da célula.
- **Área alagada.** Conte as colunas com água e multiplique pela área da célula.
- **Vazão de saída.** Esvazie as células da borda com `edit`. O que sai se acumula em `consumed`.

## Montar o seu caso

1. Escolha a célula e o domínio. Dobrar a resolução multiplica as células por oito.
2. Converta o terreno em blocos sólidos, por exemplo a partir de uma [grade de altitudes](practical#relevo-e-agua-reais).
3. Ponha a água: células cheias para um reservatório, nascentes para um rio.
4. Defina a saída.
5. Rode os passos e registre as medidas. Pare quando `activeCount` chegar a zero.

Em um domínio grande, rode `step` em um worker. O laboratório roda na página, com um limite de 8 ms por quadro.

## O que este modelo não calcula

- **Tempo real.** Um passo não corresponde a um tempo físico. A frente da água anda por difusão e perde velocidade em chão plano, mais do que uma onda de verdade.
- **Inércia.** A água não ganha velocidade, não faz ondas e não ressalta.
- **Pressão.** Ela não sobe pelo outro lado de um tubo em U.
- **Atrito do leito e turbulência.**

> [!aviso] Use para visualizar, ensinar, comparar formas de terreno e estimar onde a água se acumula. Não use para mapa de risco, projeto de barragem ou plano de evacuação. Para isso existem modelos hidráulicos validados, como o HEC-RAS.

## Em um mundo da engine

Para a mesma água dentro de um mundo, com chunks e jogador, ligue `fluidSimulation: 'volume'`. O capítulo [Fluidos](fluids#volume) mostra como, e compara com o autômato de células inteiras.
