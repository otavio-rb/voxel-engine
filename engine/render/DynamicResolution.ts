export interface DynamicResolutionOptions {
  /** Tempo de GPU por quadro que se quer manter, em ms. */
  targetMs?: number;
  /** Menor fracao da resolucao por eixo, de 0.25 a 1. */
  minScale?: number;
  /**
   * Intervalo entre quadros que se quer manter, em ms, para quando o navegador nao informa o tempo
   * de GPU (comum em celular). Sem ele, a resolucao fica parada nesse caso.
   */
  frameMs?: number;
}

const STEP = 0.05;
/** Folga exigida para subir: sem ela a escala oscila entre dois degraus. */
const HEADROOM = 0.85;
/** Quadros com a escala nova antes de decidir de novo; cobre o atraso da leitura da GPU. */
const SETTLE_FRAMES = 40;
/** Pelo intervalo, quantos quadros de folga pedir antes de tentar subir de novo. */
const RETRY_FRAMES = 300;

/**
 * Escolhe a resolucao interna pelo tempo de GPU.
 *
 * O custo de um quadro cresce com o numero de pixels, ou seja, com o quadrado da escala. A escala
 * anda em degraus de 5% porque cada mudanca realoca os alvos de renderizacao.
 */
export class DynamicResolution {
  public readonly targetMs: number;
  public readonly minScale: number;
  public readonly frameMs: number;
  public scale = 1;

  private averageMs = 0;
  private frames = 0;
  /** Quadros folgados que faltam para subir; dobra cada vez que subir nao deu certo. */
  private retry = RETRY_FRAMES;
  private calm = 0;
  private raised = false;

  constructor(options: DynamicResolutionOptions = {}) {
    this.targetMs = Math.max(1, options.targetMs ?? 7);
    this.minScale = Math.min(1, Math.max(0.25, options.minScale ?? 0.6));
    this.frameMs = Math.max(0, options.frameMs ?? 0);
  }

  /**
   * O mesmo, pelo intervalo entre quadros. Ele nunca e menor que o da tela, entao folga nao se
   * mede: sobe um degrau depois de muito tempo bem, e espera o dobro se tiver que voltar.
   */
  public updateFromInterval(intervalMs: number): number {
    // Uma travada isolada (aba voltando, mundo carregando) nao fala do custo dos pixels.
    if (!(this.frameMs > 0) || !(intervalMs > 0) || intervalMs > 200) return this.scale;
    this.frames++;
    this.averageMs = this.averageMs === 0 ? intervalMs : this.averageMs * 0.95 + intervalMs * 0.05;
    if (this.frames < SETTLE_FRAMES) return this.scale;

    if (this.averageMs > this.frameMs) {
      if (this.raised) this.retry = Math.min(this.retry * 2, RETRY_FRAMES * 16);
      this.step(this.scale - STEP * 2, false);
    } else if (++this.calm >= this.retry) this.step(this.scale + STEP, true);
    return this.scale;
  }

  private step(wanted: number, raised: boolean): void {
    const next = Math.round(Math.min(1, Math.max(this.minScale, wanted)) * 100) / 100;
    this.calm = 0;
    if (next === this.scale) return;
    this.scale = next;
    this.raised = raised;
    this.frames = 0;
    this.averageMs = 0;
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
