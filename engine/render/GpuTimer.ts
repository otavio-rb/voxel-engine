import type { WebGLRenderer } from 'three';

/** Constantes de EXT_disjoint_timer_query_webgl2, que o TypeScript nao conhece. */
interface TimerQueryExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

/**
 * Tempo de GPU por trecho do quadro.
 *
 * O relogio da CPU nao enxerga a GPU: o `desenho` do FrameProfiler mede so quanto custou
 * enfileirar os comandos, e num raymarch isso e 0,1 ms de um quadro de 6. Aqui cada trecho vira
 * uma consulta `TIME_ELAPSED`, lida quadros depois, quando a GPU terminou, sem esperar por ela.
 *
 * Consultas deste tipo nao aninham. Por isso a interface e uma so marca: `mark(nome)` fecha o
 * trecho anterior e abre o proximo.
 */
export class GpuTimer {
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: TimerQueryExtension | null;
  private readonly free: WebGLQuery[] = [];
  private readonly pending: Array<{ name: string; query: WebGLQuery; frame: number }> = [];
  private readonly collecting = new Map<number, number>();
  private frame = 0;
  private open = false;

  /** Soma dos trechos do ultimo quadro completo, em ms. 0 enquanto nao houver leitura. */
  public lastFrameMs = 0;
  /** Chamado com cada trecho lido. */
  public onSample: ((name: string, ms: number) => void) | null = null;

  constructor(renderer: WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQueryExtension | null;
  }

  /** Falso quando o navegador nao oferece a extensao: tudo vira no-op. */
  public get supported(): boolean {
    return this.ext !== null;
  }

  public mark(name: string): void {
    if (!this.ext) return;
    this.close();
    // GPU muito atrasada: melhor perder amostra que acumular consulta sem fim.
    if (this.pending.length > 256) return;
    const query = this.free.pop() ?? this.gl.createQuery();
    if (!query) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    this.pending.push({ name, query, frame: this.frame });
    this.open = true;
  }

  /** Fecha o quadro e recolhe o que ja ficou pronto. */
  public endFrame(): void {
    if (!this.ext) return;
    this.close();
    this.frame++;
    this.collect(this.ext);
  }

  private close(): void {
    if (!this.open || !this.ext) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.open = false;
  }

  private collect(ext: TimerQueryExtension): void {
    const gl = this.gl;
    // Depois de um evento "disjoint" (mudanca de clock, por exemplo) os tempos nao valem.
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    while (this.pending.length > 0) {
      const { name, query, frame } = this.pending[0];
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      const ms = (gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6;
      this.pending.shift();
      this.free.push(query);
      if (disjoint) continue;
      this.onSample?.(name, ms);
      this.collecting.set(frame, (this.collecting.get(frame) ?? 0) + ms);
      if (this.pending[0]?.frame !== frame) {
        this.lastFrameMs = this.collecting.get(frame)!;
        this.collecting.clear();
      }
    }
  }
}
