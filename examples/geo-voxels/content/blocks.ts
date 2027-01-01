import { blockRegistry } from '@voxel/engine/chunk-worker';
import { BlockType, registerBlocks as registerSharedBlocks } from '../../shared/content/blocks';
import { GEO_COLOR_PALETTE } from './geoPalette';

export { BlockType, GEO_COLOR_PALETTE };

/** Primeiro id de bloco ocupado pela paleta fotorrealista. Declarado aqui porque
 *  `COLOR_LUT` e construido na carga do modulo e consulta este valor. */
export const GEO_BLOCK_ID_BASE = 73;

/** Limite de ExG a partir do qual uma cor da paleta conta como folhagem. */
export const FOLIAGE_EXG_THRESHOLD = 0.02;

export function registerBlocks(): void {
  registerSharedBlocks();

  // ── Paleta fotorrealista derivada dos tiles reais (Google 3D Tiles) ──
  // Ver geoPalette.ts: 746 cores por median-cut das texturas, nao uma grade HSL a mao.
  for (let i = 0; i < GEO_COLOR_PALETTE.length; i++) {
    const [r, g, b] = GEO_COLOR_PALETTE[i];
    const id = GEO_BLOCK_ID_BASE + i;
    const hex = (r << 16) | (g << 8) | b;
    blockRegistry.register({
      id,
      name: `geo_color_${id}`,
      color: hex,
      solid: true,
      opaque: true,
      surfaceType: excessGreen(r, g, b) > FOLIAGE_EXG_THRESHOLD ? 'foliage' : 'default'
    });
  }
}

function colorDistSq(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const rmean = (r1 + r2) / 2;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (((512 + rmean) * dr * dr) >> 8) + 4 * dg * dg + (((767 - rmean) * db * db) >> 8);
}

// Tabela de busca instantânea O(1) de 32x32x32 células (64 KB em cache L1/L2)
function buildColorLUT(): Uint16Array {
  const lut = new Uint16Array(32 * 32 * 32);
  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | 4;
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | 4;
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | 4;
        let best = 0;
        let minD = Infinity;
        for (let i = 0; i < GEO_COLOR_PALETTE.length; i++) {
          const d = colorDistSq(r, g, b, GEO_COLOR_PALETTE[i][0], GEO_COLOR_PALETTE[i][1], GEO_COLOR_PALETTE[i][2]);
          if (d < minD) {
            minD = d;
            best = i;
          }
        }
        lut[(r5 << 10) | (g5 << 5) | b5] = GEO_BLOCK_ID_BASE + best;
      }
    }
  }
  return lut;
}

const COLOR_LUT = buildColorLUT();

/**
 * Converte qualquer cor original RGB (0..255) das texturas fotográficas da Google Maps Platform
 * diretamente no bloco com a cor mais próxima e fiel, com mais de 700 tons disponíveis de forma 100% automática e instantânea O(1).
 */
export function rgbToGeoBlockId(rawR: number, rawG: number, rawB: number): number {
  const r = Math.max(0, Math.min(255, rawR)) >> 3;
  const g = Math.max(0, Math.min(255, rawG)) >> 3;
  const b = Math.max(0, Math.min(255, rawB)) >> 3;
  return COLOR_LUT[(r << 10) | (g << 5) | b];
}

/**
 * Indice de excesso de verde (ExG), normalizado pela soma dos canais:
 * `(2g - r - b) / (r + g + b)`. E o indice padrao de vegetacao para imagem RGB sem
 * infravermelho, e e usado aqui em lugar de comparacoes diretas tipo `g > r * 1.08`
 * porque essas comparacoes escalam com o brilho e perdem a copa na sombra.
 *
 * Medido sobre a paleta assada: o teste antigo marcava 63 das 746 cores como folhagem e
 * apenas 2 das 64 cores escuras -- ou seja, copa sombreada pela foto aerea nao era
 * reconhecida, e era exatamente ela que sobrava como gororoba depois da limpeza.
 * Com ExG > 0.02: 204 cores no total e 19 das 64 escuras.
 */
export function excessGreen(r: number, g: number, b: number): number {
  const sum = r + g + b;
  if (sum <= 0) return 0;
  return (2 * g - r - b) / sum;
}

/**
 * Quao "vegetacao" e a COR de um bloco, de 0 a 1. E so um voto: a classificacao de
 * arvores no voxelizador decide por geometria (altura sobre o terreno, penetrabilidade
 * vertical, rugosidade do topo) e usa esta pontuacao apenas para desempatar e para
 * escolher a especie. Cor sozinha nunca basta -- fachada de vidro esverdeada pontua
 * alto, copa em contraluz pontua baixo.
 */
export function geoVegetationScore(blockId: number): number {
  if (
    blockId === BlockType.Leaves ||
    blockId === BlockType.BirchLeaves ||
    blockId === BlockType.PineLeaves ||
    blockId === BlockType.JungleLeaves ||
    blockId === BlockType.CherryLeaves ||
    blockId === BlockType.Moss
  ) {
    return 1;
  }
  const palIdx = blockId - GEO_BLOCK_ID_BASE;
  if (palIdx < 0 || palIdx >= GEO_COLOR_PALETTE.length) return 0;
  const [r, g, b] = GEO_COLOR_PALETTE[palIdx];
  const exg = excessGreen(r, g, b);
  if (exg <= 0) return 0;
  // 0.02 (limite da folhagem) -> 0; 0.16 (verde franco de copa iluminada) -> 1.
  return Math.max(0, Math.min(1, (exg - FOLIAGE_EXG_THRESHOLD) / 0.14));
}

