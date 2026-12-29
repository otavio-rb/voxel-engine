import { AIR } from '../blocks/BlockRegistry';

/** Lado do brick em celulas da grade de pressao, que tem o dobro do lado de um voxel. */
const COARSE = 64;
const FULL = 255;
/** Varreduras da pressao por passo. A do passo anterior serve de partida, entao poucas bastam. */
const SWEEPS = 16;
const RELAX = 1.6;
/** Quanto da velocidade antiga cada porcao guarda. O resto vem da grade, e e o que amortece. */
const KEEP = 0.97;
/** Atrito com o chao, por passo, e o da lamina de um voxel que ja anda devagar: a frente da onda nao freia. */
const FLOOR = 0.95;
const FILM = 0.85;
const FILM_SPEED = 1;
/** Voxels por passo. Perto de um brick, o vizinho nao chegaria a tempo. */
const MAX_SPEED = 7;
/** Voxels que uma porcao anda de uma vez, quando um passo vale por varios. */
const MAX_REACH = 14;
/** Acima disto, em voxels por passo, o brick chama a agua dos vizinhos. */
const PULL = 0.4;
/** Degraus que uma porcao desce de lado num passo, e a velocidade com que sai, em voxels por passo. */
const MAX_SLIPS = 3;
const SLIP_SPEED = 0.8;
/** Ordem em que os outros lados sao tentados: o preferido, os dois de lado, o de tras. */
const ORDER = [0, 2, 3, 1];
/** Corrente de porcoes que se empurram num passo. */
const MAX_CHAIN = 300;
/** Passos quase parado ate devolver o brick ao automato. */
const CALM_STEPS = 10;
/**
 * Com mais celulas que isto em movimento, a agua parada ao lado nao e mais chamada, e a que menos
 * anda volta ao automato. A que ja corre nunca e barrada: barrada, ela ficaria em pe, como parede.
 */
const MAX_CELLS = 20000;
/** Velocidade, em metros por segundo, e altura de agua em cima, em voxels, a partir das quais ela leva uma planta. */
const TEARS_SPEED = 1;
const TEARS_DEPTH = 3;
/** Fracao das porcoes de um brick que precisa andar para ele seguir correndo. */
const LIVELY = 0.05;
/** Passos que um brick dispensado espera antes de poder ser chamado de novo. */
const REST_STEPS = 25;
/**
 * Velocidade media, em voxels por passo, abaixo da qual um brick pode ser dispensado pelo teto. Cresce
 * com o excesso: a lamina que so escorre anda igual no automato, e custa muito menos la.
 */
const SLOW = 0.3;
/** Velocidade media de queda a partir da qual ele nunca e dispensado. */
const SINKING = 0.2;

/** O que uma celula de agua em movimento leva alem do nivel. */
export interface Rush {
  /** Velocidade, em voxels por passo, e posicao dentro da celula, de 0 a 1. Tres por celula. */
  vel: Float32Array;
  off: Float32Array;
  /** Em que passo a celula ja andou. */
  stamp: Int32Array;
  pressure: Float32Array;
  calm: number;
  moves: number;
  /** Velocidade media, e quanto dela e para baixo. */
  speed: number;
  sink: number;
  /** Porcoes no ultimo passo, e onde estavam. */
  cells: number;
  list: Uint16Array;
  /** Ha outro fluido no brick, que o automato precisa andar. */
  mixed: boolean;
}

export interface MomentumBrick {
  key: number;
  by: number;
  ids: Int16Array;
  levels: Uint8Array;
  near: Array<MomentumBrick | null>;
  rush: Rush | null;
  /** Passo ate o qual ele nao e chamado de novo. */
  rests: number;
  /** Vaos abertos por face da grade de pressao, 0 a 4, e voxels abertos por celula. `null`: refazer. */
  faces: Uint8Array | null;
  room: Uint8Array | null;
  /** Os niveis de quatro em quatro, para achar depressa um brick seco. */
  words: Uint32Array;
  /** Trecho da grade de pressao, e o passo em que foi dado. */
  slot: number;
  slotTick: number;
}

export interface MomentumHost {
  /** Um voxel do brick mudou por causa do movimento. */
  moved(brick: MomentumBrick, i: number): void;
  /** Falta o vizinho nesta direcao. */
  missing(brick: MomentumBrick, dx: number, dy: number, dz: number): void;
  /** A corrente em regime constante levou esta porcao embora? */
  drains(from: MomentumBrick, i: number, into: MomentumBrick, j: number): boolean;
  plant(id: number): boolean;
  /** A agua tomou o lugar de uma planta. */
  uprooted(brick: MomentumBrick, i: number): void;
  calmed(brick: MomentumBrick): void;
  started(brick: MomentumBrick): void;
}

const STRIDE = [1, 64, 8];
/** Vizinho em `near` para um passo em cada eixo: x, y, z. */
const NEAR = [1, 9, 3];
/** Por voxel do brick: a celula da grade de pressao, e em cada eixo se ele e a metade de tras (0) ou da frente (1). */
const CELL = Uint8Array.from({ length: 512 }, (_, i) => coarse(i));
const HALF = [0, 6, 3].map((shift) => Uint8Array.from({ length: 512 }, (_, i) => (i >> shift) & 1));
/** Passo da grade de pressao em cada eixo, e por celula se ela e a ultima do brick. */
const COARSE_STRIDE = [1, 16, 4];
const LAST = [0, 4, 2].map((shift) => Uint8Array.from({ length: COARSE }, (_, c) => ((c >> shift) & 3) === 3 ? 1 : 0));
const at3 = (i: number, axis: number) => axis === 0 ? i & 7 : axis === 1 ? i >> 6 : (i >> 3) & 7;

/**
 * A agua que se mexe: velocidade por voxel e pressao numa grade com o dobro do lado, no esquema FLIP.
 *
 * Cada porcao e uma celula do `FluidVolume`, e nunca ha duas no mesmo voxel. Por isso nao existe
 * conversao entre particula e voxel: o volume se conserva exato, o que se ve e o que se simula, e a
 * colisao e com os voxels de verdade, nao com a grade grossa.
 *
 * A pressao so empurra (nunca puxa) e so age onde entraria mais agua do que cabe. E a mesma regra do
 * movimento, em que uma porcao so entra num voxel depois que a de la saiu.
 */
export class FluidMomentum {
  public readonly rushing = new Set<MomentumBrick>();
  /** O fluido que anda assim: o primeiro a se mexer. -1 = nenhum ainda. */
  public fluid = -1;
  public cellCount = 0;
  private readonly gravity: number;
  /** Voxels por passo a partir dos quais uma planta cede. */
  private readonly tears: number;
  /** Onde cada porcao da corrente que se empurra quer chegar, por profundidade. */
  private readonly reach = Array.from({ length: MAX_CHAIN + 1 }, () => new Float64Array(3));
  private tick = 0;
  /** Passos normais que o de agora vale. */
  private span = 1;

  private slots: MomentumBrick[] = [];
  /** Estados devolvidos, para reusar. */
  private readonly spare: Rush[] = [];
  private capacity = 0;
  private u: Float32Array[] = [];
  private old: Float32Array[] = [];
  private weight: Float32Array[] = [];
  private area: Float32Array[] = [];
  /** Celula seguinte em cada eixo. */
  private next: Int32Array[] = [];
  private mass = new Float32Array(0);
  private slack = new Float32Array(0);
  private p = new Float32Array(0);
  private open = new Float32Array(0);
  private wet = new Int32Array(0);

  constructor(
    voxelsPerMetre: number,
    stepsPerSecond: number,
    /** Por id: 1 se a agua nao entra ali. */
    private readonly solid: Uint8Array,
    private readonly host: MomentumHost
  ) {
    this.gravity = 9.8 * voxelsPerMetre / stepsPerSecond ** 2;
    this.tears = TEARS_SPEED * voxelsPerMetre / stepsPerSecond;
  }

  public clear(): void {
    this.rushing.clear();
    this.cellCount = 0;
  }

  public forget(brick: MomentumBrick): void {
    if (this.rushing.delete(brick) && this.spare.length < 512) this.spare.push(brick.rush!);
    brick.rush = null;
  }

  /** Passa um brick a este regime. */
  public start(brick: MomentumBrick): boolean {
    if (brick.rush) { brick.rush.calm = 0; return true; }
    if (this.fluid < 0) return false;
    let cells = 0;
    for (let i = 0; i < 512; i++) if (brick.ids[i] === this.fluid) cells++;
    this.cellCount += cells;
    const used = this.spare.pop();
    if (used) {
      used.vel.fill(0);
      used.off.fill(0.5);
      used.stamp.fill(-1);
      used.pressure.fill(0);
      Object.assign(used, { calm: 0, moves: 0, speed: 0, sink: 0, cells, mixed: true });
    }
    brick.rush = used ?? {
      vel: new Float32Array(1536), off: new Float32Array(1536).fill(0.5), stamp: new Int32Array(512).fill(-1),
      pressure: new Float32Array(COARSE), calm: 0, moves: 0, speed: 0, sink: 0, cells, list: new Uint16Array(512), mixed: true
    };
    this.rushing.add(brick);
    this.host.started(brick);
    return true;
  }

  /** Dispensado ha pouco pelo teto. Chamado logo de volta, ele recomecaria sempre do zero e nunca cairia. */
  public resting(brick: MomentumBrick): boolean {
    return brick.rests > this.tick;
  }

  public hasFluid(brick: MomentumBrick): boolean {
    for (let i = 0; i < 512; i++) if (brick.ids[i] === this.fluid) return true;
    return false;
  }

  /** Solido posto ou tirado: as faces deste brick e as dos tres seguintes mudam. */
  public solidsChanged(brick: MomentumBrick): void {
    brick.faces = brick.room = null;
    for (const n of NEAR) { const other = brick.near[13 + n]; if (other) other.faces = null; }
  }

  /** `span`: por quantos passos este vale. Quem se atrasou anda mais de uma vez, em vez de ficar em camera lenta. */
  public step(span = 1): void {
    if (this.rushing.size === 0) { this.cellCount = 0; return; }
    this.tick++;
    this.span = span;
    this.layout();
    this.toGrid();
    this.solve();
    this.fromGrid();
    const order = [...this.rushing].sort((a, b) => a.by - b.by || a.key - b.key);
    for (const brick of order) {
      const { stamp, list, cells } = brick.rush!;
      // Alterna o lado de partida, para a agua nao preferir nenhum.
      const flip = this.tick & 1;
      for (let e = 0; e < cells; e++) {
        const i = list[flip ? cells - 1 - e : e];
        if (brick.levels[i] > 0 && brick.ids[i] === this.fluid && stamp[i] !== this.tick) this.advance(brick, i, 0);
      }
    }
    this.settle();
  }

  // --- Grade de pressao ------------------------------------------------------

  private grow(cells: number): void {
    if (cells + 1 <= this.capacity) return;
    const n = this.capacity = Math.ceil(cells * 1.5) + 1, floats = () => [0, 1, 2].map(() => new Float32Array(n));
    this.u = floats();
    this.old = floats();
    this.weight = floats();
    this.area = floats();
    this.next = [0, 1, 2].map(() => new Int32Array(n));
    this.mass = new Float32Array(n);
    this.slack = new Float32Array(n);
    this.p = new Float32Array(n);
    this.open = new Float32Array(n);
    this.wet = new Int32Array(n);
  }

  private give(brick: MomentumBrick): void {
    brick.slot = this.slots.length;
    brick.slotTick = this.tick;
    this.slots.push(brick);
  }

  /** Um trecho da grade por brick em movimento e por vizinho de face que importa, com as faces abertas de cada um. */
  private layout(): void {
    const slots = this.slots, { tick } = this;
    slots.length = 0;
    for (const brick of this.rushing) this.give(brick);
    const moving = slots.length;
    for (let k = 0; k < moving; k++) for (const n of NEAR) {
      const after = slots[k].near[13 + n], before = slots[k].near[13 - n];
      if (after && after.slotTick !== tick) this.give(after);
      // A face com o de tras fica neste brick: seco, ele nao tem o que dizer.
      if (before && before.slotTick !== tick && !dry(before)) this.give(before);
    }
    const cells = slots.length * COARSE;
    this.grow(cells);
    const nowhere = this.capacity - 1;
    for (let a = 0; a < 3; a++) {
      this.u[a].fill(0, 0, cells);
      this.weight[a].fill(0, 0, cells);
      this.u[a][nowhere] = this.weight[a][nowhere] = this.area[a][nowhere] = 0;
    }
    this.mass.fill(0, 0, cells);
    for (let k = 0; k < slots.length; k++) {
      const brick = slots[k], o = k * COARSE, faces = brick.faces ?? this.readFaces(brick);
      for (let a = 0; a < 3; a++) {
        const after = brick.near[13 + NEAR[a]], area = this.area[a], next = this.next[a], stride = COARSE_STRIDE[a], last = LAST[a];
        const known = after !== null && after !== undefined && after.slotTick === tick, to = known ? after.slot * COARSE - 3 * stride : 0;
        for (let c = 0, f = a * COARSE; c < COARSE; c++) {
          area[o + c] = faces[f + c];
          next[o + c] = last[c] === 0 ? o + c + stride : known ? to + c : nowhere;
        }
      }
      if (k < moving) this.slack.set(brick.room!, o);
    }
    // Agua que dorme ao lado segura a que se mexe, ate ser chamada.
    for (let k = moving; k < slots.length; k++) {
      if (dry(slots[k])) continue;
      const { levels } = slots[k], o = k * COARSE;
      for (let i = 0; i < 512; i++) if (levels[i] > 0) this.mass[o + CELL[i]] += levels[i] / FULL;
      for (let c = o; c < o + COARSE; c++) if (this.mass[c] >= 4) for (let a = 0; a < 3; a++) {
        this.area[a][c] = 0;
        this.area[a][this.next[a][c]] = 0;
      }
    }
  }

  private blocked(id: number): boolean {
    return id >= 0 && this.solid[id] === 1;
  }

  private readFaces(brick: MomentumBrick): Uint8Array {
    const faces = brick.faces = new Uint8Array(3 * COARSE), room = brick.room = new Uint8Array(COARSE), { ids } = brick;
    for (let i = 0; i < 512; i++) {
      if (this.blocked(ids[i])) continue;
      const c = coarse(i);
      room[c]++;
      for (let a = 0; a < 3; a++) {
        const v = at3(i, a);
        if (v & 1) continue;
        const before = v > 0 ? brick : brick.near[13 - NEAR[a]];
        if (before && !this.blocked(before.ids[v > 0 ? i - STRIDE[a] : i + 7 * STRIDE[a]])) faces[a * COARSE + c]++;
      }
    }
    return faces;
  }

  private toGrid(): void {
    const { fluid, u, weight, next, mass, slack, gravity } = this;
    const fall = gravity * this.span;
    let cells = 0, wet = 0;
    for (const brick of this.rushing) {
      const rush = brick.rush!, { vel, off } = rush, { ids, levels } = brick, o = brick.slot * COARSE;
      rush.cells = 0;
      rush.mixed = false;
      for (let i = 0; i < 512; i++) {
        const level = levels[i];
        if (level === 0) continue;
        if (ids[i] !== fluid) {
          rush.mixed = true;
          // Agua de outro papel (a que cai da cachoeira) ocupa lugar, mas anda por conta propria.
          if (!this.blocked(ids[i])) slack[o + CELL[i]] -= level / FULL;
          continue;
        }
        rush.list[rush.cells++] = i;
        vel[i * 3 + 1] -= fall;
        mass[o + CELL[i]] += level / FULL;
      }
      const { list, cells: count } = rush;
      for (let a = 0; a < 3; a++) {
        const ua = u[a], wa = weight[a], na = next[a], half = HALF[a];
        for (let e = 0; e < count; e++) {
          const i = list[e], k = i * 3 + a, c = o + CELL[i], n = na[c], m = levels[i] / FULL;
          const ahead = m * (half[i] + off[k]) * 0.5, behind = m - ahead, v = vel[k];
          ua[c] += behind * v;
          wa[c] += behind;
          ua[n] += ahead * v;
          wa[n] += ahead;
        }
      }
      cells += rush.cells;
      for (let c = o; c < o + COARSE; c++) if (mass[c] > 0) { this.wet[wet++] = c; this.p[c] = rush.pressure[c - o]; } else this.p[c] = 0;
    }
    this.cellCount = cells;
    const size = this.slots.length * COARSE;
    for (let a = 0; a < 3; a++) {
      const ua = u[a], wa = weight[a], was = this.old[a], area = this.area[a];
      for (let c = 0; c < size; c++) {
        const w = wa[c], v = w > 0 ? ua[c] / w : 0;
        was[c] = v;
        ua[c] = area[c] > 0 ? v : 0;
      }
    }
    this.old[0][this.capacity - 1] = this.old[1][this.capacity - 1] = this.old[2][this.capacity - 1] = 0;
    for (let a = 0; a < 3; a++) u[a][this.capacity - 1] = 0;
    this.wetCount = wet;
  }
  private wetCount = 0;

  /** Pressao que impede cada celula de receber mais do que cabe. */
  private solve(): void {
    const { wet, wetCount, p, slack, mass, open } = this, [ux, uy, uz] = this.u, [ax, ay, az] = this.area, [nx, ny, nz] = this.next;
    for (let e = 0; e < wetCount; e++) {
      const c = wet[e], x = nx[c], y = ny[c], z = nz[c], start = p[c];
      open[c] = ax[c] + ax[x] + ay[c] + ay[y] + az[c] + az[z];
      slack[c] = Math.max(0, slack[c] - mass[c]) / this.span;
      if (start === 0) continue;
      if (ax[c]) ux[c] -= start; if (ax[x]) ux[x] += start;
      if (ay[c]) uy[c] -= start; if (ay[y]) uy[y] += start;
      if (az[c]) uz[c] -= start; if (az[z]) uz[z] += start;
    }
    for (let s = 0; s < SWEEPS; s++) for (let e = 0; e < wetCount; e++) {
      const c = wet[s & 1 ? wetCount - 1 - e : e];
      if (open[c] === 0) continue;
      const x = nx[c], y = ny[c], z = nz[c];
      const inflow = ax[c] * ux[c] - ax[x] * ux[x] + ay[c] * uy[c] - ay[y] * uy[y] + az[c] * uz[c] - az[z] * uz[z];
      const before = p[c], after = Math.max(0, before + RELAX * (inflow - slack[c]) / open[c]), d = after - before;
      if (d === 0) continue;
      p[c] = after;
      if (ax[c]) ux[c] -= d; if (ax[x]) ux[x] += d;
      if (ay[c]) uy[c] -= d; if (ay[y]) uy[y] += d;
      if (az[c]) uz[c] -= d; if (az[z]) uz[z] += d;
    }
  }

  private fromGrid(): void {
    const { u, old, next, span } = this;
    const keep = KEEP ** span, floor = FLOOR ** span, film = FILM ** span, top = Math.min(MAX_SPEED, MAX_REACH / span);
    for (const brick of this.rushing) {
      const rush = brick.rush!, { vel, off, pressure } = rush, { ids } = brick, o = brick.slot * COARSE;
      let total = 0, down = 0;
      for (let c = 0; c < COARSE; c++) pressure[c] = this.p[o + c] * 0.95;
      const { list, cells } = rush, below = brick.near[4], above = brick.near[22];
      for (let a = 0; a < 3; a++) {
        const ua = u[a], wa = old[a], na = next[a], half = HALF[a];
        for (let e = 0; e < cells; e++) {
          const i = list[e], k = i * 3 + a, c = o + CELL[i], n = na[c], f = (half[i] + off[k]) * 0.5;
          const now = (1 - f) * ua[c] + f * ua[n], was = (1 - f) * wa[c] + f * wa[n];
          let v = keep * (vel[k] + now - was) + (1 - keep) * now;
          v = v > top ? top : v < -top ? -top : v;
          vel[k] = v;
          total += v < 0 ? -v : v;
        }
      }
      for (let e = 0; e < cells; e++) {
        const i = list[e], under = i >= 64 ? ids[i - 64] : below ? below.ids[i + 448] : AIR;
        if (this.blocked(under)) {
          const over = i < 448 ? brick.levels[i + 64] : above ? above.levels[i - 448] : 0, vx = vel[i * 3], vz = vel[i * 3 + 2];
          const drag = over > 0 || vx * vx + vz * vz > FILM_SPEED * FILM_SPEED ? floor : film;
          vel[i * 3] *= drag;
          vel[i * 3 + 2] *= drag;
        }
        down -= vel[i * 3 + 1];
      }
      rush.speed = rush.cells > 0 ? total / rush.cells : 0;
      rush.sink = rush.cells > 0 ? down / rush.cells : 0;
      rush.moves = 0;
    }
  }

  // --- Movimento -------------------------------------------------------------

  /**
   * Leva uma porcao ate onde a velocidade manda, voxel a voxel. Se ha outra no caminho que ainda nao
   * andou neste passo, ela anda primeiro: uma coluna inteira desce junta, sem abrir falhas.
   */
  private advance(brick: MomentumBrick, i: number, depth: number): void {
    const { tick, fluid, span } = this;
    let b = brick, rush = brick.rush!;
    rush.stamp[i] = tick;
    let k = i * 3;
    const px = this.reach[depth], x0 = rush.off[k] + rush.vel[k] * span, y0 = rush.off[k + 1] + rush.vel[k + 1] * span, z0 = rush.off[k + 2] + rush.vel[k + 2] * span;
    if (x0 >= 0 && x0 < 1 && y0 >= 0 && y0 < 1 && z0 >= 0 && z0 < 1) {
      rush.off[k] = x0; rush.off[k + 1] = y0; rush.off[k + 2] = z0;
      return;
    }
    px[0] = x0; px[1] = y0; px[2] = z0;
    let stuck = 0, slips = 0, fall = false;
    for (let guard = 0; guard < 48; guard++) {
      let axis = -1, most = 0;
      for (let a = 0; a < 3; a++) {
        if (stuck & (1 << a)) continue;
        const over = px[a] < 0 ? -px[a] : px[a] - 1;
        if (over > most || (over === 0 && px[a] === 1 && most === 0)) { most = over; axis = a; }
      }
      if (axis < 0) break;
      const side = px[axis] < 0 ? -1 : 1, v = at3(i, axis) + side, crosses = v < 0 || v > 7;
      const to = crosses ? b.near[13 + side * NEAR[axis]] : b;
      const j = i + side * STRIDE[axis] * (crosses ? -7 : 1);
      if (!to) {
        this.host.missing(b, axis === 0 ? side : 0, axis === 1 ? side : 0, axis === 2 ? side : 0);
        stuck |= 1 << axis;
        px[axis] = side < 0 ? 0 : 0.999;
        continue;
      }
      let id = to.ids[j];
      if (id === fluid && to.levels[j] > 0 && to.rush && to.rush.stamp[j] !== tick && depth < MAX_CHAIN) {
        this.advance(to, j, depth + 1);
        // Uma volta fechada de porcoes pode ter trazido outra para ca, ou levado esta.
        if (b.levels[i] === 0 || b.ids[i] !== fluid) return;
        id = to.ids[j];
      }
      const plant = id >= 0 && id !== fluid && to.levels[j] === 0 && this.host.plant(id);
      if (id < 0 || (this.solid[id] === 0 && to.levels[j] === 0 && (!plant || Math.abs(rush.vel[k + axis]) > this.tears || this.deep(b, i)))) {
        if (!to.rush && !this.start(to)) { stuck |= 1 << axis; px[axis] = side < 0 ? 0 : 0.999; continue; }
        const tr = to.rush!, q = j * 3;
        to.ids[j] = fluid;
        to.levels[j] = b.levels[i];
        b.ids[i] = AIR;
        b.levels[i] = 0;
        for (let a = 0; a < 3; a++) { tr.vel[q + a] = rush.vel[k + a]; rush.vel[k + a] = 0; }
        tr.stamp[j] = tick;
        rush.moves++;
        this.host.moved(b, i);
        this.host.moved(to, j);
        if (plant) this.host.uprooted(to, j);
        b = to; rush = tr; i = j; k = q;
        px[axis] -= side;
        if (fall) { fall = false; px[1] = -0.5; stuck &= ~2; }
        continue;
      }
      if (id === fluid) {
        const spare = FULL - to.levels[j];
        if (spare > 0 && to.rush) {
          const amount = Math.min(spare, b.levels[i]), share = amount / (to.levels[j] + amount), q = j * 3;
          for (let a = 0; a < 3; a++) to.rush.vel[q + a] += (rush.vel[k + a] - to.rush.vel[q + a]) * share;
          to.levels[j] += amount;
          b.levels[i] -= amount;
          this.host.moved(to, j);
          if (b.levels[i] === 0) {
            b.ids[i] = AIR;
            rush.vel[k] = rush.vel[k + 1] = rush.vel[k + 2] = 0;
            this.host.moved(b, i);
            return;
          }
          this.host.moved(b, i);
        }
        if (to.rush) {
          // Bate na da frente: as duas saem com a mesma velocidade.
          const q = j * 3 + axis, mean = (rush.vel[k + axis] + to.rush.vel[q]) / 2;
          if ((rush.vel[k + axis] - to.rush.vel[q]) * side > 0) rush.vel[k + axis] = to.rush.vel[q] = mean;
        } else if (rush.calm === 0 && Math.abs(rush.vel[k + axis]) > PULL) this.start(to);
        else rush.vel[k + axis] = 0;
      } else {
        if (this.host.drains(b, i, to, j)) return;
        rush.vel[k + axis] = 0;
      }
      if (axis === 1 && side < 0 && slips < MAX_SLIPS) {
        // Em cima de outra porcao e com um degrau vazio ao lado: escorrega para ele. Sem isto, uma
        // coluna fina ficaria em pe, porque nao enche nem uma celula da grade de pressao.
        const way = this.slope(b, i, rush.vel[k], rush.vel[k + 2]);
        if (way >= 0) {
          const h = way < 2 ? 0 : 2, to = way & 1 ? 1 : -1;
          slips++;
          stuck &= ~(1 << h);
          px[h] = to < 0 ? -0.5 : 1.5;
          if (rush.vel[k + h] * to < SLIP_SPEED) rush.vel[k + h] = to * SLIP_SPEED;
          // O lado vem antes: a queda recomeca na coluna nova.
          px[1] = 0;
          fall = true;
          continue;
        }
      }
      stuck |= 1 << axis;
      px[axis] = side < 0 ? 0 : 0.999;
    }
    for (let a = 0; a < 3; a++) rush.off[k + a] = Math.min(0.999, Math.max(0, px[a]));
  }

  /** Lado para onde a porcao desce um degrau: 0 e 1 em x, 2 e 3 em z, para tras e para a frente. -1 = nenhum. */
  private slope(b: MomentumBrick, i: number, vx: number, vz: number): number {
    const first = Math.abs(vx) > Math.abs(vz) ? (vx > 0 ? 1 : 0) : Math.abs(vz) > 0 ? (vz > 0 ? 3 : 2) : (this.tick + i) & 3;
    for (let n = 0; n < 4; n++) {
      const way = first ^ ORDER[n], axis = way < 2 ? 0 : 2, side = way & 1 ? 1 : -1, v = at3(i, axis) + side, crosses = v < 0 || v > 7;
      const to = crosses ? b.near[13 + side * NEAR[axis]] : b;
      if (!to) continue;
      const j = i + side * STRIDE[axis] * (crosses ? -7 : 1);
      if (to.levels[j] > 0 || this.blocked(to.ids[j])) continue;
      const under = j >= 64 ? to : to.near[4], u = j >= 64 ? j - 64 : j + 448;
      if (under && under.levels[u] === 0 && !this.blocked(under.ids[u])) return way;
    }
    return -1;
  }

  /** Quem parou volta ao automato, que nivela o resto e dorme. Quem corre chama a agua ao lado. */
  private settle(): void {
    const full = this.cellCount > MAX_CELLS;
    for (const brick of [...this.rushing]) {
      const rush = brick.rush!, share = rush.moves / Math.max(1, rush.cells);
      if (rush.cells === 0 && rush.moves === 0 && !this.hasFluid(brick)) {
        this.forget(brick);
        continue;
      }
      if (!full && rush.speed > PULL && share > LIVELY) {
        for (const n of NEAR) for (const side of [13 - n, 13 + n]) {
          const other = brick.near[side];
          if (other && !other.rush && !this.resting(other) && this.hasFluid(other)) this.start(other);
        }
      }
      if (share > LIVELY) rush.calm = 0;
      else if (++rush.calm > CALM_STEPS) this.release(brick);
    }
    if (!full) return;
    const limit = SLOW * this.cellCount / MAX_CELLS;
    const slow = [...this.rushing].filter(({ rush }) => rush!.cells > 0 && rush!.speed < limit && rush!.sink < SINKING);
    slow.sort((a, b) => a.rush!.speed - b.rush!.speed);
    for (const brick of slow) {
      if (this.cellCount <= MAX_CELLS) return;
      this.cellCount -= brick.rush!.cells;
      brick.rests = this.tick + REST_STEPS;
      this.release(brick);
    }
  }

  /** Ha agua funda em cima desta porcao? */
  private deep(brick: MomentumBrick, i: number): boolean {
    const u = i + (TEARS_DEPTH << 6), at = u < 512 ? brick : brick.near[22];
    return !!at && at.levels[u & 511] > 0;
  }

  private release(brick: MomentumBrick): void {
    this.forget(brick);
    this.host.calmed(brick);
  }
}

/** Celula da grade de pressao, dentro do brick, de um voxel. */
function coarse(i: number): number {
  return ((i >> 7) << 4) | (((i >> 4) & 3) << 2) | ((i >> 1) & 3);
}

function dry(brick: MomentumBrick): boolean {
  for (let w = 0; w < 128; w++) if (brick.words[w] !== 0) return false;
  return true;
}
