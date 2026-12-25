## Medir primeiro

O evento `stats` traz o que é preciso:

| Campo | O que indica |
| --- | --- |
| `fps`, `worstFrameMs` | Média e pior quadro. As travadas aparecem no segundo |
| `renderTimeMs` | Tempo do engine worker para preparar o desenho |
| `workers.queued` | Chunks na fila. Sempre alto significa gerador lento |
| `loadedChunks`, `voxelRamMB`, `gpuMemoryMB` | Tamanho do mundo na memória |
| `calls`, `triangles` | Peso da malha |

`FrameProfiler`, exportado por `@voxel/engine/worker`, mede trechos do seu próprio código por fase.

## Encontrar o gargalo

| Sintoma | Causa provável | O que fazer |
| --- | --- | --- |
| Melhora ao diminuir a janela | Pixels | `/shaders medium`, ou `dynamicResolution` |
| Trava ao andar | Chegada de chunks | Reduzir `renderDistance`, ou acelerar o gerador |
| Mundo demora a aparecer | Gerador ou rede | Mais `workerCount`, menos trabalho por voxel |
| Memória alta | Alcance ou resolução | Menor alcance, faixa vertical mais justa |
| Cai com água se mexendo | Muitas células ativas | Dar saída à água, ou usar o modo volume |

## O que mais pesa

1. **O tamanho do voxel.** Metade do lado são oito vezes mais voxels no mesmo espaço.
2. **O alcance horizontal.** O dobro do raio são quatro vezes mais chunks.
3. **O gerador.** Ele roda para cada voxel de cada chunk. Calcule por coluna o que não depende da altura, e saia cedo quando o chunk está vazio.
4. **Escritas soltas.** Junte-as com `setBlockFast`. Ver [Leitura e edição](editing#escrever).

Material uniforme é barato. Um chunk todo de ar ou de rocha divide a memória com os outros iguais, e no raymarch não ocupa espaço de blocos na memória de vídeo.

## Números de referência

Medidos com o tiny-voxels, em 1920 × 1080, no Chrome sem janela, com uma Radeon RX 9060 XT. O valor é o tempo que 95% dos quadros não passam:

| Cena | Tempo por quadro |
| --- | --- |
| Voxel de 4 cm, parado | 7,2 ms |
| Voxel de 8 cm, parado | 6,5 ms |
| Voxel de 4 cm, andando | 8,3 ms |
| Voxel de 4 cm, com muita água se mexendo | 11,1 ms |

Nesses testes ainda houve quadros isolados de até 61 ms. Meça no seu equipamento e com os seus dados.

## Verificações do repositório

- `npm run check` confere os tipos, a fronteira entre engine e exemplos e as escritas em memória compartilhada.
- `npm test` roda os testes.
- `npm run build` gera a versão de produção, com o manual e os exemplos.
