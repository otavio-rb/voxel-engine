import { SETTINGS } from './settings';

/**
 * Escala do mundo, compartilhada entre a pagina e os workers.
 *
 * **1 metro = 25 voxels = 4 cm por voxel.** Mais fino que os 10 cm do Teardown.
 *
 * ## O que esse numero custa
 *
 * A distancia de visao custa VOXELS, nao metros: resolucao linear 2x mais fina sao 8x mais voxels
 * por volume, e o alcance paga. Com 4 cm se enxerga 30 m; com 8,3 cm (12 voxels por metro), 62 m.
 * Este numero e o unico lugar a mexer: o gerador e as distancias estao escritos em metros.
 */
export const VOXELS_PER_BLOCK = voxelsPerMeter();

/** `VITE_VOXELS_PER_METER=12` troca o tamanho do voxel sem editar codigo; o celular tem o seu. */
function voxelsPerMeter(): number {
  if (SETTINGS.voxels > 0) return SETTINGS.voxels;
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const asked = Math.round(Number(env?.VITE_VOXELS_PER_METER));
  return asked >= 8 && asked <= 32 ? asked : 25;
}

/** Altura media do terreno, em metros (ver content/world/shape.ts). */
export const SURFACE_BLOCK_Y = 64;

/**
 * O corpo do personagem, em METROS: o unico lugar a mexer, vale para qualquer tamanho de voxel.
 *
 * Mais baixo que o do jogo de blocos (1,8 e 1,62): com grama e pedra em escala real, olhar de
 * 1,62 parece alto demais. `crouch` e quanto os olhos descem ao agachar.
 */
export const PLAYER_BODY = { height: 1.55, eyes: 1.4, width: 0.43, crouch: 0.07, step: 0.4 };

/**
 * Escala do personagem inteiro, corpo e movimento. Com 1, passo, pulo e gravidade sao os do jogo
 * de blocos, em metros. No chat, `/scale 0.9` experimenta outro valor.
 */
export const DEFAULT_PLAYER_SCALE = 1;

import { TinyBlockType } from './content/blocks';

/**
 * Hotbar inicial sincronizada entre HTML, UI e workers.
 */
export const DEFAULT_HOTBAR: number[] = [
  TinyBlockType.LushGrass,
  TinyBlockType.DarkSlate,
  TinyBlockType.RichSoil,
  TinyBlockType.Marble,
  TinyBlockType.RedBrick,
  TinyBlockType.DeepOak,
  TinyBlockType.PineEmerald,
  TinyBlockType.WarmLantern,
  TinyBlockType.ClearWater
];

/**
 * Como o mundo e desenhado.
 *
 *  'mesh'     greedy meshing: uma malha por chunk.
 *  'raymarch' brickmap global: zero malhas, UM draw call para o mundo inteiro.
 *
 * O motivo de o raymarch existir esta na medicao do caminho de malha neste mundo: num chunk
 * 64^3 de superficie, o greedy meshing funde apenas 1,99x (20.270 faces expostas viram 10.161
 * quads), gera 2,7 MB de geometria contra 256 KB de dados de voxel, e leva ~76 ms por chunk.
 * A fusao baixa nao e acidente: greedy meshing precisa de superficie plana, e superficie plana
 * e exatamente o que faz um minivoxel parecer um bloco grande. Quanto melhor o terreno fica,
 * pior a malha fica.
 *
 * ## O que mudou desde o prototipo
 *
 * A primeira versao do raymarch desenhava uma CAIXA POR CHUNK, cada uma com a sua textura 3D
 * e o seu clone de material. Isso trocava o custo de meshing por um custo pior: a visao
 * configurada pedia ~28.000 chunks vivos, ou seja 28.000 draw calls e mais de 1 GB de VRAM em
 * texturas de 34^3. Era o motivo real da travada -- nao o tracado do raio.
 *
 * Agora os voxels do mundo inteiro vivem em UMA estrutura esparsa na GPU (grade de indirecao
 * + atlas de bricks de 8^3) e um unico triangulo de tela cheia percorre o DDA por pixel. So
 * bricks MISTOS ocupam espaco; ar puro e rocha macica custam 4 bytes por 512 voxels. A luz
 * nao e mais um lightmap: sol, ceu e cada cristal emissivo sao raios secundarios tracados na
 * mesma estrutura. Ver engine/render/brickmap/.
 */
export const CHUNK_RENDERER: 'mesh' | 'raymarch' = 'raymarch';

/**
 * Com o raymarch ligado, pinta cada pixel pelo numero de passos de DDA gastos: verde barato,
 * vermelho caro. E a leitura direta de onde falta pular espaco vazio.
 */
export const RAYMARCH_DEBUG_STEPS = false;

/**
 * Se true, usa greedy meshing para fundir faces adjacentes coplanares.
 * Se false, usa naive meshing (emite quads diretamente por face exposta).
 * Em minivoxels, desligar greedy meshing remove o custo de varredura bidimensional de faces.
 */
export const GREEDY_MESHING = false;

