Esta página descreve a versão atual. Leia antes de escolher a engine para um projeto.

## Dados

- **Sem salvamento.** Edições e água se perdem quando o chunk descarrega. É preciso [guardar e reaplicar](editing#edicoes-e-descarregamento).
- **Sem leitores de formatos.** A engine não abre LAS, DICOM, GeoTIFF nem malhas. O exemplo de lidar traz um leitor de LAS simples, sem LAZ.
- **Um número por voxel.** Cada posição guarda o id do bloco e o nível de fluido. Outros atributos ficam em uma estrutura sua.
- **Até 1024 tipos de bloco**, e 255 no raymarch.
- **Sem georreferência.** A conversão entre coordenadas do mundo real e voxels é da aplicação.

## Imagem

- **Só WebGL 2.** Não há WebGPU.
- **Sem texturas.** Voxels têm cor, brilho e aspereza.
- **Tela inteira.** O canvas ocupa a janela. Um mundo dentro de um painel exige trabalho próprio.
- **Raymarch sem detalhe por distância.** O alcance é limitado pela memória de vídeo.

## Simulação

- **Física simples.** Caixas contra a grade. Sem corpos rígidos, juntas ou veículos.
- **Fluido sem tempo físico.** O volume se conserva, mas não há pressão nem inércia. Ver [o que o modelo não calcula](fluid-simulation#o-que-este-modelo-nao-calcula).
- **Autômato com área limitada.** Ele aceita posições de -20.000 a 20.000 voxels em X e Z.

## Uso

- **Fora do npm.** A engine é usada pelo repositório.
- **API em mudança.** A versão é 0.1.0, e nomes ainda podem mudar.
- **Sem multiplayer.** O jogo de exemplo tem um servidor próprio.
- **Sem interface.** Menus, chat e controles de toque são da aplicação.
