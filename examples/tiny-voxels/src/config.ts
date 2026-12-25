import { DEFAULT_PLAYER_HEIGHT, SETTINGS } from './settings';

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
 * O personagem inteiro, corpo e movimento, a partir da ALTURA dele em metros: o unico lugar a
 * mexer, e vale para qualquer tamanho de voxel. Velocidade, passo, pulo e balanco crescem junto,
 * entao o chao passa pelos olhos no mesmo ritmo em qualquer altura.
 */
export function playerBody(height: number) {
  const eyes = height * 0.9;
  return {
    height, eyes, width: height * 0.3,
    /** Quanto os olhos descem ao agachar. */
    crouch: eyes * 0.2,
    /** Degrau que se sobe andando. As escadas do castelo tem 33 cm: menos que isso prenderia nelas. */
    step: Math.max(0.36, height * 0.34),
    gait: {
      walk: eyes * 2.2, run: eyes * 4.2, crouch: eyes * 1.1, swim: eyes * 1.7, fly: 7,
      start: 0.09, stop: 0.07, air: 0.45,
      jump: eyes * 0.75, gravity: 20,
      step: eyes * 0.45, stepPerSpeed: 0.17,
      bobUp: eyes * 0.009, bobSide: eyes * 0.007, runBob: 1.7,
      eyeLag: eyes * 0.5, eyeEase: 14, runFov: 1.05
    }
  };
}
/**
 * Campo de visao vertical, em graus. Os 75 da engine esticam o chao perto dos pes e encolhem o
 * que esta na frente, e o personagem parece mais alto do que e. Em pe, o celular precisa deles.
 */
export const FOV = { wide: 66, tall: 75 };
/** Ver `playerHeight` em settings.ts, que o jogador troca na pausa. */
export const PLAYER_BODY = playerBody(DEFAULT_PLAYER_HEIGHT);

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

