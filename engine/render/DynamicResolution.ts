export interface DynamicResolutionOptions {
  /** Tempo de GPU por quadro que se quer manter, em ms. */
  targetMs?: number;
  /** Menor fracao da resolucao por eixo, de 0.25 a 1. */
  minScale?: number;
}

const STEP = 0.05;
/** Folga exigida para subir: sem ela a escala oscila entre dois degraus. */
const HEADROOM = 0.85;
/** Quadros com a escala nova antes de decidir de novo; cobre o atraso da leitura da GPU. */
const SETTLE_FRAMES = 40;

/**
 * Escolhe a resolucao interna pelo tempo de GPU.
 *
 * O custo de um quadro cresce com o numero de pixels, ou seja, com o quadrado da escala. A escala
 * anda em degraus de 5% porque cada mudanca realoca os alvos de renderizacao.
 */
export class DynamicResolution {
  public readonly targetMs: number;
  public readonly minScale: number;
  public scale = 1;

  private averageMs = 0;
  private frames = 0;

  constructor(options: DynamicResolutionOptions = {}) {
    this.targetMs = Math.max(1, options.targetMs ?? 7);
    this.minScale = Math.min(1, Math.max(0.25, options.minScale ?? 0.6));
  }

  /** Recebe o tempo de GPU do ultimo quadro lido e devolve a escala a usar. */
  public update(gpuMs: number): number {
    if (!(gpuMs > 0)) return this.scale;
    this.frames++;
    if (this.frames <= SETTLE_FRAMES / 2) return this.scale;
    this.averageMs = this.averageMs === 0 ? gpuMs : this.averageMs * 0.9 + gpuMs * 0.1;
    if (this.frames < SETTLE_FRAMES) return this.scale;

    let next = this.scale;
    if (this.averageMs > this.targetMs) {
      const wanted = this.scale * Math.sqrt(this.targetMs / this.averageMs);
      next = Math.min(this.scale - STEP, Math.floor(wanted / STEP) * STEP);
    } else {
      const up = this.scale + STEP;
      if (this.averageMs * (up / this.scale) ** 2 < this.targetMs * HEADROOM) next = up;
    }
    next = Math.round(Math.min(1, Math.max(this.minScale, next)) * 100) / 100;

    if (next !== this.scale) {
      this.scale = next;
      this.frames = 0;
      this.averageMs = 0;
    }
    return this.scale;
  }
}
