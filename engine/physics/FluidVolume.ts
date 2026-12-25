import { AIR, blockRegistry } from '../blocks/BlockRegistry';

/** Lado do brick de fluido, em celulas. O mesmo do brickmap, para um brick mudado ser um envio. */
export const FLUID_BRICK = 8;
export const FLUID_CELLS = FLUID_BRICK ** 3;
/** Celula cheia. */
export const FULL = 255;

/** Celulas que um fluido cai por passo, no ar livre: a 25 passos por segundo e 4 cm, 4 m/s. */
const FALL_CELLS = 4;
/**
 * Uma celula so se divide para o lado, em chao plano, com mais que isto. Abaixo, a poca para.
 *
 * Sem o limite, um balde viraria uma pelicula de nivel 1 cobrindo 255 celulas por celula, e cada
 * uma aparece na tela como um voxel inteiro.
 */
const SPREAD_LEVEL = 160;
/** Quanto uma nascente solta por passo. */
const SPRING_RATE = 64;
/** Passos sem mudar nada ate o brick dormir. Maior que qualquer viscosidade usual. */
const SLEEP_STEPS = 12;
/** Passos dormindo ate o brick sair da memoria. */
const DROP_STEPS = 100;

const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [[1, 0], [0, 1], [-1, 0], [0, -1]];

interface Brick {
  key: number;
  bx: number; by: number; bz: number;
  /** Id de bloco por celula, `(y * 8 + z) * 8 + x`. */
  ids: Int16Array;
  /** Nivel por celula; maior que zero se, e so se, a celula tem fluido. */
  levels: Uint8Array;
  /** Os 26 bricks em volta (e ele mesmo no meio); `null` = nao esta aqui. */
  near: Array<Brick | null>;
  springs: number[];
  /** Passos seguidos sem mudanca. */
  idle: number;
}

/** Bricks mudados, em lote: tres coordenadas, 512 ids e 512 niveis por brick. */
export interface FluidBricks {
  at: Int32Array;
  ids: Int16Array;
  levels: Uint8Array;
}

/** Uma reacao entre dois fluidos, para quem desenha o vapor. */
export interface FluidReactionEvent {
  x: number; y: number; z: number;
  color: number;
}

/** Coordenada de brick num numero exato: 17 bits por eixo. */
export function brickKey(bx: number, by: number, bz: number): number {
  return ((bx + 65536) * 131072 + (by + 65536)) * 131072 + (bz + 65536);
}

const cellIndex = (x: number, y: number, z: number) => (((y << 3) | z) << 3) | x;

/**
 * Fluido por volume, em bricks esparsos: cada celula guarda de 0 a 255, e mover fluido e sempre
 * tirar de uma e por em outra. Nada se cria nem se perde fora do que `emitted` e `consumed` contam.
 *
 * So existem aqui os bricks em que ha fluido se mexendo e os vizinhos deles. O que falta e
 * pedido por `takeRequests`, e ate chegar vale como parede: um chunk que ainda nao carregou
 * segura a agua, em vez de engoli-la.
 *
 * Nao conhece worker nem mundo. Ver `FluidRuntime` e `VolumeFluids`.
 */
export class FluidVolume {
  private readonly bricks = new Map<number, Brick>();
  private readonly active = new Set<Brick>();
  private readonly changed = new Set<Brick>();
  /** Bricks que faltam, com quem parou neles; `requests` tem os que ainda nao foram pedidos. */
  private readonly asked = new Map<number, Set<Brick>>();
  private requests: number[] = [];
  private reactions: FluidReactionEvent[] = [];
  private readonly fluidsSeen = new Set<number>();
  private tick = 0;
  private stepChanged = false;

  /** Volume que as nascentes criaram, e o que reacoes e edicoes tiraram ou puseram. */
  public emitted = 0;
  public consumed = 0;

  // Resultado de `locate`, para nao alocar por celula.
  private atBrick!: Brick;
  private atIndex = 0;

  public get activeCount(): number { return this.active.size; }
  public get brickCount(): number { return this.bricks.size; }

  public get volume(): number {
    let sum = 0;
    for (const { levels } of this.bricks.values()) for (let i = 0; i < FLUID_CELLS; i++) sum += levels[i];
    return sum;
  }

  public clear(): void {
    this.bricks.clear();
    this.active.clear();
    this.changed.clear();
    this.asked.clear();
    this.requests = [];
    this.reactions = [];
  }

  public has(bx: number, by: number, bz: number): boolean {
    return this.bricks.has(brickKey(bx, by, bz));
  }

  /** Nivel de uma celula, ou -1 se o brick dela nao esta aqui. */
  public levelAt(x: number, y: number, z: number): number {
    const brick = this.bricks.get(brickKey(x >> 3, y >> 3, z >> 3));
    return brick ? brick.levels[cellIndex(x & 7, y & 7, z & 7)] : -1;
  }

  public idAt(x: number, y: number, z: number): number {
    const brick = this.bricks.get(brickKey(x >> 3, y >> 3, z >> 3));
    return brick ? brick.ids[cellIndex(x & 7, y & 7, z & 7)] : AIR;
  }

  /**
   * Recebe um brick do mundo. Chega dormindo, a nao ser que `wake` ou que tenha nascente: se
   * chegasse acordado, mexer na beira de um lago acordaria o lago inteiro, brick a brick.
   */
  public load(bx: number, by: number, bz: number, ids: ArrayLike<number>, levels: ArrayLike<number>, wake = false): void {
    const key = brickKey(bx, by, bz);
    const waiting = this.asked.get(key);
    this.remove(bx, by, bz);

    const brick: Brick = {
      key, bx, by, bz,
      ids: Int16Array.from(ids), levels: Uint8Array.from(levels),
      near: new Array<Brick | null>(27).fill(null),
      springs: [], idle: 0
    };
    for (let i = 0; i < FLUID_CELLS; i++) {
      const id = brick.ids[i];
      if (blockRegistry.isFluid(id)) {
        this.fluidsSeen.add(id);
        if (brick.levels[i] === 0) brick.levels[i] = FULL;
      } else {
        brick.levels[i] = 0;
        if (id > 0 && blockRegistry.isSpring(id)) brick.springs.push(i);
      }
    }
    this.bricks.set(key, brick);

    for (let n = 0; n < 27; n++) {
      const dx = (n % 3) - 1, dz = (((n / 3) | 0) % 3) - 1, dy = ((n / 9) | 0) - 1;
      const other: Brick | null = n === 13 ? brick : this.bricks.get(brickKey(bx + dx, by + dy, bz + dz)) ?? null;
      brick.near[n] = other;
      if (other && other !== brick) other.near[26 - n] = brick;
    }
    // So quem estava encostado nesta parede de mentira olha de novo: acordar todo vizinho faria os
    // bricks parados que chegam acordarem uns aos outros, e o lago inteiro viria junto.
    if (waiting) for (const other of waiting) if (this.bricks.get(other.key) === other) this.wake(other);
    if (wake || brick.springs.length > 0) this.wake(brick);
  }

  /** Esquece um brick. O fluido dele fica como esta no mundo. */
  public remove(bx: number, by: number, bz: number): void {
    const key = brickKey(bx, by, bz);
    this.asked.delete(key);
    const brick = this.bricks.get(key);
    if (!brick) return;
    this.bricks.delete(key);
    this.active.delete(brick);
    this.changed.delete(brick);
    for (let n = 0; n < 27; n++) {
      const other: Brick | null = brick.near[n];
      if (other && other !== brick) other.near[26 - n] = null;
    }
  }

  /** Uma edicao do mundo. Vale mais que a simulacao: a celula fica como o mundo disse. */
  public edit(x: number, y: number, z: number, id: number, level: number): void {
    const brick = this.bricks.get(brickKey(x >> 3, y >> 3, z >> 3));
    if (!brick) return;
    const i = cellIndex(x & 7, y & 7, z & 7);
    const fluid = blockRegistry.isFluid(id);
    const next = fluid ? level || FULL : 0;
    if (fluid) this.fluidsSeen.add(id);
    this.consumed += brick.levels[i] - next;

    const spring = brick.springs.indexOf(i);
    if (spring >= 0) brick.springs.splice(spring, 1);
    if (id > 0 && blockRegistry.isSpring(id)) brick.springs.push(i);

    brick.ids[i] = id;
    brick.levels[i] = next;
    this.touch(brick, x & 7, y & 7, z & 7);
  }

  public wakeBrick(bx: number, by: number, bz: number): void {
    const brick = this.bricks.get(brickKey(bx, by, bz));
    if (brick) this.wake(brick);
  }

  private wake(brick: Brick): void {
    brick.idle = 0;
    this.active.add(brick);
  }

  /** Um passo fixo. */
  public step(): void {
    this.tick++;
    // De baixo para cima: quem cai acha o lugar ja liberado, e cai uma vez so por passo.
    const order = [...this.active].sort((a, b) => a.by - b.by || a.key - b.key);
    if (this.tick & 1) this.reverseLayers(order);
    for (const brick of order) {
      if (!this.active.has(brick)) continue;
      this.stepChanged = false;
      this.stepBrick(brick);
      if (this.stepChanged) brick.idle = 0;
      else if (++brick.idle > SLEEP_STEPS) this.active.delete(brick);
    }
  }

  /** Alterna o sentido dentro de cada andar, para o fluido nao preferir um lado. */
  private reverseLayers(order: Brick[]): void {
    for (let start = 0; start < order.length;) {
      let end = start + 1;
      while (end < order.length && order[end].by === order[start].by) end++;
      for (let i = start, j = end - 1; i < j; i++, j--) [order[i], order[j]] = [order[j], order[i]];
      start = end;
    }
  }

  private stepBrick(brick: Brick): void {
    const { levels, ids } = brick;
    const flipX = this.tick & 1 ? 7 : 0;
    const flipZ = this.tick & 2 ? 7 : 0;
    for (let y = 0; y < 8; y++) {
      for (let a = 0; a < 8; a++) {
        const z = a ^ flipZ;
        for (let b = 0; b < 8; b++) {
          const x = b ^ flipX;
          const i = cellIndex(x, y, z);
          if (levels[i] === 0) continue;
          const viscosity = blockRegistry.getFluidViscosity(ids[i]);
          if (viscosity > 1 && this.tick % viscosity !== 0) continue;
          if (this.fluidsSeen.size > 1 && this.react(brick, i, x, y, z)) continue;
          this.flow(brick, i, x, y, z);
        }
      }
    }
    for (const spring of brick.springs) this.emit(brick, spring);
  }

  /**
   * Acha a celula `(x, y, z)`, relativa ao brick e no maximo um brick para fora dele. Falso, e um
   * pedido feito, se o brick dela nao esta aqui.
   */
  private locate(brick: Brick, x: number, y: number, z: number): boolean {
    if (((x | y | z) & ~7) === 0) {
      this.atBrick = brick;
      this.atIndex = cellIndex(x, y, z);
      return true;
    }
    const dx = x >> 3, dy = y >> 3, dz = z >> 3;
    const other = brick.near[(dy + 1) * 9 + (dz + 1) * 3 + dx + 1];
    if (!other) {
      this.request(brick, dx, dy, dz);
      return false;
    }
    this.atBrick = other;
    this.atIndex = cellIndex(x & 7, y & 7, z & 7);
    return true;
  }

  private request(from: Brick, dx: number, dy: number, dz: number): void {
    const bx = from.bx + dx, by = from.by + dy, bz = from.bz + dz;
    const key = brickKey(bx, by, bz);
    const waiting = this.asked.get(key);
    if (waiting) {
      waiting.add(from);
      return;
    }
    this.asked.set(key, new Set([from]));
    this.requests.push(bx, by, bz);
  }

  /** Quanto fluido `id` cabe na celula: 0 se ela e solida, cheia ou de outro fluido. */
  private room(brick: Brick, i: number, id: number): number {
    const there = brick.ids[i];
    if (there === id) return FULL - brick.levels[i];
    if (there < 0) return FULL;
    return blockRegistry.isSolid(there) || blockRegistry.isFluid(there) ? 0 : FULL;
  }

  private flow(brick: Brick, i: number, x: number, y: number, z: number): void {
    const id = brick.ids[i];

    // --- Queda: ate a celula vazia mais baixa ao alcance, ou dentro do fluido logo abaixo ---
    let target: Brick | null = null;
    let targetIndex = 0;
    for (let d = 1; d <= FALL_CELLS; d++) {
      if (!this.locate(brick, x, y - d, z)) break;
      const room = this.room(this.atBrick, this.atIndex, id);
      if (room === 0) break;
      if (room < FULL && d > 1) break;
      target = this.atBrick;
      targetIndex = this.atIndex;
      if (room < FULL) break;
    }
    if (target) {
      this.move(brick, i, target, targetIndex, Math.min(brick.levels[i], this.room(target, targetIndex, id)));
      if (brick.levels[i] === 0) return;
    }

    // --- Para os lados, so com algo embaixo ---
    for (let n = 0; n < 4; n++) {
      const [dx, dz] = DIRECTIONS[(n + this.tick) & 3];
      if (!this.locate(brick, x + dx, y, z + dz)) continue;
      const side = this.atBrick, sideIndex = this.atIndex;
      if (this.room(side, sideIndex, id) === 0) continue;
      const level = brick.levels[i];

      if (side.ids[sideIndex] === id) {
        const flow = (level - side.levels[sideIndex]) >> 1;
        if (flow > 0) this.move(brick, i, side, sideIndex, flow);
        continue;
      }
      const ledge = this.locate(brick, x + dx, y - 1, z + dz) && this.room(this.atBrick, this.atIndex, id) > 0;
      if (ledge) {
        this.move(brick, i, side, sideIndex, level);
        return;
      }
      if (level > SPREAD_LEVEL) this.move(brick, i, side, sideIndex, level >> 1);
    }
  }

  private move(from: Brick, i: number, to: Brick, j: number, amount: number): void {
    if (amount <= 0) return;
    const id = from.ids[i];
    this.set(to, j, id, to.ids[j] === id ? to.levels[j] + amount : amount);
    const left = from.levels[i] - amount;
    this.set(from, i, left > 0 ? id : AIR, left);
  }

  private set(brick: Brick, i: number, id: number, level: number): void {
    brick.ids[i] = id;
    brick.levels[i] = level;
    this.changed.add(brick);
    this.stepChanged = true;
    this.touch(brick, i & 7, i >> 6, (i >> 3) & 7);
  }

  /** Acorda o brick e os que encostam na celula; pede os que faltam. */
  private touch(brick: Brick, x: number, y: number, z: number): void {
    this.wake(brick);
    const ex = x === 0 ? -1 : x === 7 ? 1 : 0;
    const ey = y === 0 ? -1 : y === 7 ? 1 : 0;
    const ez = z === 0 ? -1 : z === 7 ? 1 : 0;
    if ((ex | ey | ez) === 0) return;
    for (let n = 1; n < 8; n++) {
      const dx = n & 1 ? ex : 0, dy = n & 2 ? ey : 0, dz = n & 4 ? ez : 0;
      if ((n & 1 && !ex) || (n & 2 && !ey) || (n & 4 && !ez)) continue;
      const other = brick.near[(dy + 1) * 9 + (dz + 1) * 3 + dx + 1];
      if (other) this.wake(other);
      else this.request(brick, dx, dy, dz);
    }
  }

  /** Aplica a regra declarada entre dois fluidos que se encostam (agua e lava viram basalto). */
  private react(brick: Brick, i: number, x: number, y: number, z: number): boolean {
    const id = brick.ids[i];
    const rules = blockRegistry.getFluidReactions(id);
    if (!rules) return false;
    for (let n = 0; n < 6; n++) {
      const side = n & 1 ? 1 : -1;
      const dx = n < 2 ? side : 0, dy = n >= 2 && n < 4 ? side : 0, dz = n >= 4 ? side : 0;
      const ox = x + dx, oy = y + dy, oz = z + dz;
      // Sem pedir brick que falta: reagir nao e motivo para acordar o que esta parado.
      const near = brick.near[((oy >> 3) + 1) * 9 + ((oz >> 3) + 1) * 3 + (ox >> 3) + 1];
      if (!near) continue;
      const j = cellIndex(ox & 7, oy & 7, oz & 7);
      const rule = rules[near.ids[j]];
      if (!rule) continue;
      this.become(near, j, rule.neighborBecomes ?? rule.resultBlockId ?? AIR);
      this.become(brick, i, rule.selfBecomes ?? rule.otherResultBlockId ?? AIR);
      this.reactions.push({
        x: brick.bx * 8 + ox, y: brick.by * 8 + oy, z: brick.bz * 8 + oz,
        color: rule.particleColor ?? 0xEEF2F7
      });
      return true;
    }
    return false;
  }

  private become(brick: Brick, i: number, id: number): void {
    const level = blockRegistry.isFluid(id) ? brick.levels[i] : 0;
    this.consumed += brick.levels[i] - level;
    this.set(brick, i, id, level);
  }

  /** Solta fluido logo abaixo da nascente ou, se nao couber, ao lado. */
  private emit(brick: Brick, i: number): void {
    const id = blockRegistry.getSpringEmittedFluidId(brick.ids[i]);
    if (id < 0) return;
    const x = i & 7, y = i >> 6, z = (i >> 3) & 7;
    for (let n = -1; n < 4; n++) {
      const [dx, dz] = n < 0 ? [0, 0] : DIRECTIONS[n];
      if (!this.locate(brick, x + dx, n < 0 ? y - 1 : y, z + dz)) continue;
      const to = this.atBrick, j = this.atIndex;
      const amount = Math.min(SPRING_RATE, this.room(to, j, id));
      if (amount === 0) continue;
      this.fluidsSeen.add(id);
      this.set(to, j, id, to.ids[j] === id ? to.levels[j] + amount : amount);
      this.emitted += amount;
      return;
    }
  }

  // --- Saida ----------------------------------------------------------------

  /** Os bricks que mudaram desde a ultima chamada, inteiros. `null` se nenhum. */
  public takeChanges(): FluidBricks | null {
    const n = this.changed.size;
    if (n === 0) return null;
    const out: FluidBricks = {
      at: new Int32Array(n * 3), ids: new Int16Array(n * FLUID_CELLS), levels: new Uint8Array(n * FLUID_CELLS)
    };
    let k = 0;
    for (const brick of this.changed) {
      out.at.set([brick.bx, brick.by, brick.bz], k * 3);
      out.ids.set(brick.ids, k * FLUID_CELLS);
      out.levels.set(brick.levels, k * FLUID_CELLS);
      k++;
    }
    this.changed.clear();
    return out;
  }

  /** Coordenadas dos bricks que fizeram falta, tres por brick. */
  public takeRequests(): number[] {
    const out = this.requests;
    this.requests = [];
    return out;
  }

  public takeReactions(): FluidReactionEvent[] {
    const out = this.reactions;
    this.reactions = [];
    return out;
  }

  /**
   * Solta da memoria os bricks que dormem ha tempo, e devolve quais. Chamar depois de
   * `takeChanges`: brick com mudanca por entregar nunca sai. `steps`: passos desde a ultima vez.
   */
  public dropSleeping(steps = 1): number[] {
    const out: number[] = [];
    for (const brick of this.bricks.values()) {
      if (this.active.has(brick)) continue;
      brick.idle += steps;
      if (brick.idle < DROP_STEPS || this.changed.has(brick)) continue;
      out.push(brick.bx, brick.by, brick.bz);
    }
    for (let i = 0; i < out.length; i += 3) this.remove(out[i], out[i + 1], out[i + 2]);
    return out;
  }
}
