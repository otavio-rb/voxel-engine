import { AIR } from '../blocks/BlockRegistry';

/** Lado do brick em celulas da grade de pressao, que tem o dobro do lado de um voxel. */
const COARSE = 64;
const FULL = 255;
/** Varreduras da pressao por passo. A do passo anterior serve de partida, entao poucas bastam. */
const SWEEPS = 24;
const RELAX = 1.6;
/** Quanto da velocidade antiga cada porcao guarda. O resto vem da grade, e e o que amortece. */
const KEEP = 0.97;
/** Atrito com o chao, por passo. */
const FLOOR = 0.95;
/** Voxels por passo. Perto de um brick, o vizinho nao chegaria a tempo. */
const MAX_SPEED = 7;
/** Acima disto, em voxels por passo, o brick chama a agua dos vizinhos. */
const PULL = 0.4;
/** Corrente de porcoes que se empurram num passo. */
const MAX_CHAIN = 300;
/** Passos quase parado ate devolver o brick ao automato. */
const CALM_STEPS = 10;
/** Celulas em movimento ao mesmo tempo. O que passar disso fica no automato. */
const MAX_CELLS = 40000;

/** O que uma celula de agua em movimento leva alem do nivel. */
export interface Rush {
  /** Velocidade, em voxels por passo, e posicao dentro da celula, de 0 a 1. Tres por celula. */
  vel: Float32Array;
  off: Float32Array;
  /** Em que passo a celula ja andou. */
  stamp: Int32Array;
  pressure: Float32Array;
  slot: number;
  calm: number;
  moves: number;
  speed: number;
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
  /** Vaos abertos por face da grade de pressao, 0 a 4, e voxels abertos por celula. `null`: refazer. */
  faces: Uint8Array | null;
  room: Uint8Array | null;
}

export interface MomentumHost {
  /** Um voxel do brick mudou por causa do movimento. */
  moved(brick: MomentumBrick, i: number): void;
  /** Falta o vizinho nesta direcao. */
  missing(brick: MomentumBrick, dx: number, dy: number, dz: number): void;
  /** A corrente em regime constante levou esta porcao embora? */
  drains(from: MomentumBrick, i: number, into: MomentumBrick, j: number): boolean;
  calmed(brick: MomentumBrick): void;
  started(brick: MomentumBrick): void;
}

const STRIDE = [1, 64, 8];
/** Vizinho em `near` para um passo em cada eixo: x, y, z. */
const NEAR = [1, 9, 3];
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
  private tick = 0;

  private slots: MomentumBrick[] = [];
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
  }

  public clear(): void {
    this.rushing.clear();
    this.cellCount = 0;
  }

  public forget(brick: MomentumBrick): void {
    this.rushing.delete(brick);
    brick.rush = null;
  }

  /** Passa um brick a este regime. Falso se o teto ja foi atingido. */
  public start(brick: MomentumBrick): boolean {
    if (brick.rush) { brick.rush.calm = 0; return true; }
    if (this.fluid < 0 || this.cellCount >= MAX_CELLS) return false;
    let cells = 0;
    for (let i = 0; i < 512; i++) if (brick.ids[i] === this.fluid) cells++;
    this.cellCount += cells;
    brick.rush = {
      vel: new Float32Array(1536), off: new Float32Array(1536).fill(0.5), stamp: new Int32Array(512).fill(-1),
      pressure: new Float32Array(COARSE), slot: -1, calm: 0, moves: 0, speed: 0, cells, list: new Uint16Array(512), mixed: true
    };
    this.rushing.add(brick);
    this.host.started(brick);
    return true;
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

  public step(): void {
    if (this.rushing.size === 0) { this.cellCount = 0; return; }
    this.tick++;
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

  /** Um trecho da grade por brick em movimento e por vizinho de face, com as faces abertas de cada um. */
  private layout(): void {
    const slots = this.slots = [...this.rushing], index = new Map<MomentumBrick, number>();
    slots.forEach((brick, k) => { index.set(brick, k); brick.rush!.slot = k; });
    const moving = slots.length;
    for (let k = 0; k < moving; k++) for (const n of NEAR) for (const side of [13 - n, 13 + n]) {
      const other = slots[k].near[side];
      if (other && !index.has(other)) { index.set(other, slots.length); slots.push(other); }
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
    const step = [1, 16, 4];
    for (let k = 0; k < slots.length; k++) {
      const brick = slots[k], o = k * COARSE, faces = brick.faces ?? this.readFaces(brick), room = brick.room!;
      for (let a = 0; a < 3; a++) {
        const after = brick.near[13 + NEAR[a]], to = after ? index.get(after) : undefined, area = this.area[a], next = this.next[a];
        for (let c = 0; c < COARSE; c++) {
          area[o + c] = faces[a * COARSE + c];
          const last = ((c / step[a]) & 3) === 3;
          next[o + c] = !last ? o + c + step[a] : to === undefined ? nowhere : to * COARSE + c - 3 * step[a];
        }
      }
      for (let c = 0; c < COARSE; c++) this.slack[o + c] = room[c];
    }
    // Agua que dorme ao lado segura a que se mexe, ate ser chamada.
    for (let k = moving; k < slots.length; k++) {
      const { levels } = slots[k], o = k * COARSE;
      for (let i = 0; i < 512; i++) if (levels[i] > 0) this.mass[o + coarse(i)] += levels[i] / FULL;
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
    let cells = 0, wet = 0;
    for (const brick of this.rushing) {
      const rush = brick.rush!, { vel, off } = rush, { ids, levels } = brick, o = rush.slot * COARSE;
      rush.cells = 0;
      rush.mixed = false;
      for (let i = 0; i < 512; i++) {
        const level = levels[i];
        if (level === 0) continue;
        if (ids[i] !== fluid) {
          rush.mixed = true;
          // Agua de outro papel (a que cai da cachoeira) ocupa lugar, mas anda por conta propria.
          if (!this.blocked(ids[i])) slack[o + coarse(i)] -= level / FULL;
          continue;
        }
        rush.list[rush.cells++] = i;
        const m = level / FULL, k = i * 3, c = o + coarse(i);
        vel[k + 1] -= gravity;
        mass[c] += m;
        for (let a = 0; a < 3; a++) {
          const f = ((at3(i, a) & 1) + off[k + a]) * 0.5, n = next[a][c], v = vel[k + a];
          u[a][c] += m * (1 - f) * v;
          weight[a][c] += m * (1 - f);
          u[a][n] += m * f * v;
          weight[a][n] += m * f;
        }
      }
      cells += rush.cells;
      for (let c = o; c < o + COARSE; c++) if (mass[c] > 0) { this.wet[wet++] = c; this.p[c] = rush.pressure[c - o]; } else this.p[c] = 0;
    }
    this.cellCount = cells;
    const size = this.slots.length * COARSE;
    for (let a = 0; a < 3; a++) for (let c = 0; c < size; c++) {
      const w = weight[a][c], v = w > 0 ? u[a][c] / w : 0;
      this.old[a][c] = v;
      u[a][c] = this.area[a][c] > 0 ? v : 0;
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
      slack[c] = Math.max(0, slack[c] - mass[c]);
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
    const { u, old, next } = this;
    for (const brick of this.rushing) {
      const rush = brick.rush!, { vel, off, pressure } = rush, { ids } = brick, o = rush.slot * COARSE;
      let fastest = 0;
      for (let c = 0; c < COARSE; c++) pressure[c] = this.p[o + c] * 0.95;
      for (let e = 0; e < rush.cells; e++) {
        const i = rush.list[e], k = i * 3, c = o + coarse(i);
        for (let a = 0; a < 3; a++) {
          const f = ((at3(i, a) & 1) + off[k + a]) * 0.5, n = next[a][c];
          const now = (1 - f) * u[a][c] + f * u[a][n], was = (1 - f) * old[a][c] + f * old[a][n];
          let v = KEEP * (vel[k + a] + now - was) + (1 - KEEP) * now;
          v = v > MAX_SPEED ? MAX_SPEED : v < -MAX_SPEED ? -MAX_SPEED : v;
          vel[k + a] = v;
          const speed = v < 0 ? -v : v;
          if (speed > fastest) fastest = speed;
        }
        const under = i >= 64 ? ids[i - 64] : brick.near[4]?.ids[i + 448] ?? AIR;
        if (this.blocked(under)) { vel[k] *= FLOOR; vel[k + 2] *= FLOOR; }
      }
      rush.speed = fastest;
      rush.moves = 0;
    }
  }

  // --- Movimento -------------------------------------------------------------

  /**
   * Leva uma porcao ate onde a velocidade manda, voxel a voxel. Se ha outra no caminho que ainda nao
   * andou neste passo, ela anda primeiro: uma coluna inteira desce junta, sem abrir falhas.
   */
  private advance(brick: MomentumBrick, i: number, depth: number): void {
    const { tick, fluid } = this;
    let b = brick, rush = brick.rush!;
    rush.stamp[i] = tick;
    let k = i * 3;
    const px = [rush.off[k] + rush.vel[k], rush.off[k + 1] + rush.vel[k + 1], rush.off[k + 2] + rush.vel[k + 2]];
    let stuck = 0;
    for (let guard = 0; guard < 24; guard++) {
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
      if (id < 0 || (this.solid[id] === 0 && to.levels[j] === 0)) {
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
        b = to; rush = tr; i = j; k = q;
        px[axis] -= side;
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
      stuck |= 1 << axis;
      px[axis] = side < 0 ? 0 : 0.999;
    }
    for (let a = 0; a < 3; a++) rush.off[k + a] = Math.min(0.999, Math.max(0, px[a]));
  }

  /** Quem parou volta ao automato, que nivela o resto e dorme. Quem corre chama a agua ao lado. */
  private settle(): void {
    for (const brick of [...this.rushing]) {
      const rush = brick.rush!;
      if (rush.speed > PULL && rush.moves > rush.cells * 0.04) {
        for (const n of NEAR) for (const side of [13 - n, 13 + n]) {
          const other = brick.near[side];
          if (other && !other.rush && this.hasFluid(other)) this.start(other);
        }
      }
      if (rush.cells === 0 && rush.moves === 0 && !this.hasFluid(brick)) {
        this.forget(brick);
        continue;
      }
      if (rush.moves > rush.cells * 0.02) rush.calm = 0;
      else if (++rush.calm > CALM_STEPS) {
        this.forget(brick);
        this.host.calmed(brick);
      }
    }
  }
}

/** Celula da grade de pressao, dentro do brick, de um voxel. */
function coarse(i: number): number {
  return ((i >> 7) << 4) | (((i >> 4) & 3) << 2) | ((i >> 1) & 3);
}
