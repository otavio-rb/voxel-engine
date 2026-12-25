/** O que a pagina e os workers dividem. Nao importa a engine, para nao levar a engine para a pagina. */

export type ColorMode = 'height' | 'class';

/** Altura do mundo, em chunks de 32 voxels. O que passar disso fica de fora, e e avisado. */
export const WORLD_CHUNKS_Y = 12;
export const CHUNK = 32;

/** Cores por classe ASPRS. O que nao estiver aqui usa a primeira. */
export const CLASSES: ReadonlyArray<{ id: number; label: string; color: number }> = [
  { id: 0, label: 'Sem classe', color: 0x9aa3ad },
  { id: 2, label: 'Solo', color: 0xa67c52 },
  { id: 3, label: 'Vegetação baixa', color: 0x9ccc65 },
  { id: 4, label: 'Vegetação média', color: 0x66a84f },
  { id: 5, label: 'Vegetação alta', color: 0x2e7d32 },
  { id: 6, label: 'Edificação', color: 0xe57373 },
  { id: 9, label: 'Água', color: 0x42a5f5 },
  { id: 14, label: 'Cabo', color: 0xffee58 },
  { id: 15, label: 'Torre', color: 0xab47bc }
];
