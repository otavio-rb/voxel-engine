import type { BrushSizes } from './brush';

/** Mensagem `tiny:set_brush`, da interface para o escultor. */
export type SetBrushMessage = Partial<BrushSizes>;

/** Evento `tiny:health`, uma vez por segundo, para o painel. */
export interface HealthMessage {
  /** 95% dos quadros do ultimo segundo ficaram abaixo disto, em ms. */
  p95: number;
  /** Tamanho da tela em pixels, e a fracao dele em que o mundo e desenhado. */
  width: number;
  height: number;
  scale: number;
  glErrors: number;
  bricks: number;
  bricksTotal: number;
  bricksMissing: number;
}
