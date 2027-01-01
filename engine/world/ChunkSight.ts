/** Um chunk visto por `ChunkSight`: onde esta, em chunks, e por onde se enxerga atraves dele. */
export interface SightChunk {
  cx: number;
  cy: number;
  cz: number;
  /** Resultado de `sightThrough`; sem ele o chunk conta como aberto. */
  sight?: Uint8Array;
}

/** Acima disto a grade nao compensa: a camera esta longe demais do que foi carregado. */
const MAX_CELLS = 1 << 20;

/**
 * Quais chunks a camera pode enxergar, seguindo o espaco aberto de chunk em chunk.
 *
 * Uma linha de visao nunca volta: em cada eixo ela so anda num sentido. Entao ha oito sentidos
 * possiveis, um por octante, e em cada um a busca so usa tres direcoes. Uma caverna que so se
 * alcanca descendo e depois subindo fica de fora, e nada que apareca na tela fica: chunk que
 * ainda nao chegou conta como aberto. A direcao em que a camera olha nao entra, entao virar a
 * cabeca nao pede outra busca.
 */
export class ChunkSight {
  private open = new Uint8Array(0);
  private entered = new Uint8Array(0);
  private seen = new Uint8Array(0);
  private queue = new Int32Array(0);

  /**
   * Devolve, na ordem de `chunks`, 1 para o que pode aparecer. `from` e a faixa de chunks em que
   * o olho pode estar, inclusive. Null quando nao vale a pena procurar: mostre tudo.
   */
  public find(
    chunks: readonly SightChunk[],
    from: { min: readonly number[]; max: readonly number[] }
  ): Uint8Array | null {
    const lo = [...from.min], hi = [...from.max];
    for (const c of chunks) {
      if (c.cx < lo[0]) lo[0] = c.cx; if (c.cx > hi[0]) hi[0] = c.cx;
      if (c.cy < lo[1]) lo[1] = c.cy; if (c.cy > hi[1]) hi[1] = c.cy;
      if (c.cz < lo[2]) lo[2] = c.cz; if (c.cz > hi[2]) hi[2] = c.cz;
    }
    const n = [hi[0] - lo[0] + 1, hi[1] - lo[1] + 1, hi[2] - lo[2] + 1];
    const cells = n[0] * n[1] * n[2];
    if (!(cells <= MAX_CELLS)) return null;
    if (this.seen.length < cells) {
      this.open = new Uint8Array(cells * 6);
      this.entered = new Uint8Array(cells);
      this.seen = new Uint8Array(cells);
      this.queue = new Int32Array(cells * 3);
    }
    const { open, entered, seen, queue } = this;
    const step = [1, n[0] * n[2], n[0]];
    const cellOf = (x: number, y: number, z: number) =>
      (x - lo[0]) + (y - lo[1]) * step[1] + (z - lo[2]) * step[2];

    open.fill(63, 0, cells * 6);
    seen.fill(0, 0, cells);
    for (const c of chunks) if (c.sight) open.set(c.sight, cellOf(c.cx, c.cy, c.cz) * 6);

    for (let octant = 0; octant < 8; octant++) {
      entered.fill(0, 0, cells);
      let head = 0, tail = 0;

      // Entra no vizinho de `cell` pelo eixo `a`, se ele existe e ainda nao foi visto por ali.
      const enter = (cell: number, a: number) => {
        const forward = (octant >> a) & 1;
        const at = Math.floor(cell / step[a]) % n[a];
        if (at === (forward ? n[a] - 1 : 0)) return;
        const next = cell + (forward ? step[a] : -step[a]);
        if (entered[next] & (1 << a)) return;
        entered[next] |= 1 << a;
        seen[next] = 1;
        queue[tail++] = next * 3 + a;
      };

      for (let x = from.min[0]; x <= from.max[0]; x++)
        for (let y = from.min[1]; y <= from.max[1]; y++)
          for (let z = from.min[2]; z <= from.max[2]; z++) {
            const cell = cellOf(x, y, z);
            seen[cell] = 1;
            for (let a = 0; a < 3; a++) enter(cell, a);
          }

      while (head < tail) {
        const item = queue[head++];
        const cell = (item / 3) | 0, axis = item - cell * 3;
        // Andando para +X entra-se pela face -X (0); para -X, pela +X (1). Idem nos outros eixos.
        const exits = open[cell * 6 + axis * 2 + (((octant >> axis) & 1) ^ 1)];
        for (let a = 0; a < 3; a++) {
          if (exits & (1 << (a * 2 + ((octant >> a) & 1)))) enter(cell, a);
        }
      }
    }

    const visible = new Uint8Array(chunks.length);
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      visible[i] = seen[cellOf(c.cx, c.cy, c.cz)];
    }
    return visible;
  }
}
