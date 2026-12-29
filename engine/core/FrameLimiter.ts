/** Quantos intervalos entre callbacks a medida da tela lembra, e a partir de quantos ela vale. */
const HISTORY = 120, ENOUGH = 20;
/** 90 numa tela de 180,02 Hz continua sendo "um sim, um nao". */
const TOLERANCE = 1.05;

/**
 * Escolhe quais callbacks do `requestAnimationFrame` viram quadro.
 *
 * Uma placa que leva 9 ms por quadro numa tela de 180 Hz solta uns quadros rapidos e depois um
 * buraco. Desenhar menos vezes, sempre no mesmo passo da tela, e mais liso que desenhar o maximo.
 *
 * O passo e um numero inteiro de atualizacoes da tela, o menor que nao passa do limite: com 90, um
 * em dois a 180 Hz, um em dois a 144 (72) e a 120 (60), e todos a 60. Qualquer outra conta
 * alternaria intervalos curtos e longos. A taxa da tela vem dos proprios timestamps.
 */
export class FrameLimiter {
  private readonly gaps: number[] = [];
  private cursor = 0;
  private lastCallback = -Infinity;
  private lastDrawn = -Infinity;
  private refresh = 0;
  private limit = 0;
  private every = 1;

  /** `null` ou 0: sem limite. */
  constructor(maxFps: number | null = null) {
    this.maxFps = maxFps;
  }

  public get maxFps(): number | null {
    return this.limit || null;
  }

  public set maxFps(fps: number | null) {
    this.limit = fps && Number.isFinite(fps) && fps > 0 ? fps : 0;
    this.choose();
  }

  /** Um quadro a cada quantas atualizacoes da tela. 1 enquanto a taxa dela nao foi medida. */
  public get divisor(): number {
    return this.every;
  }

  /**
   * Chame em todo callback, com o timestamp dele. `true`: desenhe. Conta desde o ultimo quadro
   * desenhado, e nao desde quando ele deveria ter saido: depois de um buraco nada sai em rajada.
   */
  public accept(time: number): boolean {
    this.measure(time);
    // Meia atualizacao de folga, para o arredondamento do timestamp nao decidir nada.
    if (this.every > 1 && time - this.lastDrawn < (this.every - 0.5) * this.refresh) return false;
    this.lastDrawn = time;
    return true;
  }

  private measure(time: number): void {
    const gap = time - this.lastCallback;
    this.lastCallback = time;
    // Fora disto e callback repetido ou aba escondida, nao a tela.
    if (!(gap > 1.5 && gap < 100)) return;
    this.gaps[this.cursor] = gap;
    this.cursor = (this.cursor + 1) % HISTORY;
    if (this.gaps.length < ENOUGH || this.cursor % ENOUGH !== 0) return;
    // Quadro perdido so alonga intervalo, entao a tela esta entre os curtos: a media dos que
    // ficam perto do decimo mais curto, para a variacao de um nao valer por todos.
    const sorted = [...this.gaps].sort((a, b) => a - b), short = sorted[Math.floor(sorted.length / 10)];
    let sum = 0, count = 0;
    for (const g of sorted) if (g <= short * 1.6) { sum += g; count++; }
    this.refresh = sum / count;
    this.choose();
  }

  private choose(): void {
    this.every = this.limit > 0 && this.refresh > 0
      ? Math.max(1, Math.ceil(1000 / this.refresh / (this.limit * TOLERANCE)))
      : 1;
  }
}
