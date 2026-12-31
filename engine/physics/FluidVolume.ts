import { AIR, SWAY_GRASS, SWAY_PLANT, blockRegistry, type FluidCurrent } from '../blocks/BlockRegistry';
import { FluidColumns } from './FluidColumns';
import { FluidParticles, particlesSupported, type ParticleBrick } from './FluidParticles';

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

/** Agua corrente: ver `FluidCurrent`. A ordem importa: ate `FALL` sao celulas em regime constante. */
const PLAIN = 0, RUN = 1, STILL = 2, SOURCE = 3, FALL = 4, DROP = 5;
/** Os oito rumos de uma correnteza, em oitavos de volta. */
const HEAD_X = [1, 1, 0, -1, -1, -1, 0, 1], HEAD_Z = [0, 1, 1, 1, 0, -1, -1, -1];
/** Quanto do alcance um canal aberto pelo jogador perde por celula: uns 85 voxels ate parar. */
const CHANNEL_LOSS = 3;
/** Maior espessura de uma lamina, em celulas. */
const SHEET = 6;
/** Agua solta no ar, em celulas cheias, que cada celula de borda pode manter. */
const POUR_AIR = 260;
/** Agua de queda que pode empocar fora do leito, em celulas cheias. O que passar disso respinga e some. */
const POUR_POOL = 2500;
/** Pontos de impacto entregues por passo, para quem desenha os respingos. */
const MAX_IMPACTS = 8;

const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [[1, 0], [0, 1], [-1, 0], [0, -1]];

interface Brick extends ParticleBrick {
  /** Os 26 bricks em volta (e ele mesmo no meio); `null` = nao esta aqui. */
  near: Array<Brick | null>;
  /** Ha corrente em regime constante aqui, que precisa saber do que muda em volta. */
  steady: boolean;
  /** Os mesmos `levels`, de quatro em quatro. */
  words: Uint32Array;
  springs: number[];
  /** As celulas em regime constante precisam ser conferidas: algo em volta delas mudou. */
  check: boolean;
  /** Longe de todo mundo: as bordas daqui nao soltam agua, e a queda embaixo delas esta congelada cheia. */
  resting: boolean;
  /** Ids e niveis da ultima entrega, para nao reenviar o que voltou a ficar igual. */
  sentIds: Int16Array;
  sentLevels: Uint8Array;
  /** Passos seguidos sem mudanca. */
  idle: number;
}

/** Bricks mudados, em lote: tres coordenadas, 512 ids e 512 niveis por brick. */
export interface FluidBricks {
  at: Int32Array;
  ids: Int16Array;
  levels: Uint8Array;
  /** Quantos bricks valem, se os vetores forem maiores que isso. */
  count?: number;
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

/** Sorteio de 0 a 1 preso a uma coluna e a um trecho da agua que desce por ela. */
function pattern(x: number, z: number, k: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 1274126177) ^ Math.imul(k, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function isDry(brick: Brick): boolean {
  const { words } = brick;
  for (let i = 0; i < words.length; i++) if (words[i] !== 0) return false;
  return true;
}

/** Voxels de planta que caem, no maximo, quando a agua leva um. */
const MAX_UPROOTED = 64;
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
  /** Bricks pedidos por causa de uma mudanca encostada neles: a corrente de la se confere ao chegar. */
  private readonly stale = new Set<number>();
  private reactions: FluidReactionEvent[] = [];
  private readonly fluidsSeen = new Set<number>();
  private tick = 0;
  private stepChanged = false;

  /** Volume que as nascentes criaram, e o que reacoes e edicoes tiraram ou puseram. */
  public emitted = 0;
  public consumed = 0;

  /** Agua solta por quedas que ainda esta no ar, e a que empocou fora do leito. */
  public airborne = 0;
  public pooled = 0;
  private pouring = 0;
  /** Bricks em que uma queda bate, e o passo em que bateu pela ultima vez. */
  private readonly landings = new Map<Brick, number>();
  /** Onde a agua bateu neste passo: uma amostra, tres coordenadas por ponto, e quantas foram ao todo. */
  private impacts: number[] = [];
  private hits = 0;

  /** Por id: papel na corrente, fluido comum e direcao. */
  private readonly kinds = new Uint8Array(1024);
  private readonly base = Int16Array.from({ length: 1024 }, (_, id) => id);
  private readonly currents: Array<FluidCurrent | undefined> = [];

  constructor() {
    const roles = { run: RUN, still: STILL, source: SOURCE, fall: FALL, drop: DROP };
    for (const { id } of blockRegistry.getAll()) {
      const current = blockRegistry.getFluidCurrent(id);
      if (!current || id < 0) continue;
      this.kinds[id] = roles[current.role];
      this.base[id] = current.fluid;
      this.currents[id] = current;
    }
  }

  /** Agua com velocidade e pressao, se ligada por `enableMomentum`. */
  private momentum: FluidColumns | null = null;
  /** A agua agitada, em particulas. Sem WASM SIMD fica tudo nas colunas. */
  private spray: FluidParticles | null = null;
  private barrier = new Uint8Array(1024);

  // Resultado de `locate`, para nao alocar por celula.
  private atBrick!: Brick;
  private atIndex = 0;

  public get activeCount(): number { return this.active.size + (this.momentum?.busy ?? 0) + this.particleCount; }
  public get particleCount(): number { return this.spray?.count ?? 0; }
  public get brickCount(): number { return this.bricks.size; }

  public get volume(): number {
    let sum = 0;
    for (const { levels } of this.bricks.values()) for (let i = 0; i < FLUID_CELLS; i++) sum += levels[i];
    return sum + (this.momentum?.unwritten ?? 0) + (this.spray?.volume ?? 0);
  }

  public clear(): void {
    this.bricks.clear();
    this.active.clear();
    this.changed.clear();
    this.asked.clear();
    this.stale.clear();
    this.requests = [];
    this.reactions = [];
    this.airborne = this.pooled = 0;
    this.landings.clear();
    this.momentum?.clear();
    this.spray?.clear();
    this.settled.clear();
    this.takeImpacts();
  }

  public has(bx: number, by: number, bz: number): boolean {
    return this.bricks.has(brickKey(bx, by, bz));
  }

  /** Nivel de uma celula como o mundo a ve, com as particulas, ou -1 se o brick dela nao esta aqui. */
  public levelAt(x: number, y: number, z: number): number {
    const brick = this.bricks.get(brickKey(x >> 3, y >> 3, z >> 3)), i = cellIndex(x & 7, y & 7, z & 7);
    if (!brick) return -1;
    return brick.show && this.covers(brick, i) ? Math.min(FULL, brick.levels[i] + brick.show[i]) : brick.levels[i];
  }

  public idAt(x: number, y: number, z: number): number {
    const brick = this.bricks.get(brickKey(x >> 3, y >> 3, z >> 3)), i = cellIndex(x & 7, y & 7, z & 7);
    if (!brick) return AIR;
    return brick.show && this.covers(brick, i) ? this.momentum!.fluid : brick.ids[i];
  }

  /** Aqui se ve a agua das particulas: numa planta, por exemplo, nao. */
  private covers(brick: Brick, i: number): boolean {
    return brick.show![i] > 0 && (brick.ids[i] === AIR || brick.ids[i] === this.momentum!.fluid);
  }

  /**
   * Recebe um brick do mundo. Chega dormindo, a nao ser que `wake` ou que tenha nascente: se
   * chegasse acordado, mexer na beira de um lago acordaria o lago inteiro, brick a brick.
   */
  public load(bx: number, by: number, bz: number, ids: ArrayLike<number>, levels: ArrayLike<number>, wake = false): void {
    const key = brickKey(bx, by, bz);
    const waiting = this.asked.get(key);
    this.remove(bx, by, bz);

    const own = Uint8Array.from(levels);
    const brick: Brick = {
      key, bx, by, bz,
      ids: Int16Array.from(ids), levels: own, words: new Uint32Array(own.buffer),
      near: new Array<Brick | null>(27).fill(null),
      sentIds: Int16Array.from(ids), sentLevels: Uint8Array.from(levels),
      springs: [], check: wake, resting: !wake, idle: 0,
      own: null, owned: 0, fetched: false, show: null, hard: null, wet: false, steady: false
    };
    for (let i = 0; i < FLUID_CELLS; i++) {
      const id = brick.ids[i];
      if (blockRegistry.isFluid(id)) {
        this.fluidsSeen.add(this.base[id]);
        if (brick.levels[i] === 0) brick.levels[i] = FULL;
        if (this.kinds[id] === DROP) this.airborne += brick.levels[i];
        else if (this.kinds[id] !== PLAIN) brick.steady = true;
        if (this.currents[id]?.pours !== undefined) brick.springs.push(i);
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
    if (waiting) for (const other of waiting) if (this.bricks.get(other.key) === other) { other.check = true; this.wake(other); }
    if (waiting && brick.steady && this.refed(brick)) { brick.check = true; this.wake(brick); }
    if (wake || brick.springs.some(i => this.kinds[brick.ids[i]] === PLAIN)) this.wake(brick);
    if (this.stale.delete(key) && brick.steady) { brick.check = true; this.wake(brick); }
    if (this.momentum) {
      this.momentum.arrived(brick);
      if (wake) this.stir(brick);
    }
  }

  /** Uma corrente que voltou encosta em agua que parou neste brick enquanto ele estava fora. */
  private refed(brick: Brick): boolean {
    for (let i = 0; i < FLUID_CELLS; i++) {
      if (this.kindAt(brick, i) !== STILL) continue;
      const x = i & 7, z = (i >> 3) & 7;
      for (const [dx, dz] of DIRECTIONS) {
        const ax = x + dx, az = z + dz;
        if (((ax | az) & ~7) === 0) continue;
        const other = brick.near[12 + ((az >> 3)) * 3 + (ax >> 3) + 1];
        const kind = other ? this.kindAt(other, cellIndex(ax & 7, i >> 6, az & 7)) : PLAIN;
        if (kind === RUN || kind === SOURCE) return true;
      }
    }
    return false;
  }

  /** Esquece um brick. O fluido dele fica como esta no mundo. */
  public remove(bx: number, by: number, bz: number): void {
    const key = brickKey(bx, by, bz);
    this.asked.delete(key);
    const brick = this.bricks.get(key);
    if (!brick) return;
    this.momentum?.leave(brick);
    this.spray?.forget(brick);
    this.settled.delete(brick);
    this.bricks.delete(key);
    this.active.delete(brick);
    this.landings.delete(brick);
    for (let i = 0; i < FLUID_CELLS; i++) if (brick.levels[i] > 0 && this.kinds[brick.ids[i]] === DROP) this.airborne -= brick.levels[i];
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
    this.momentum?.disturb(x, y, z);
    if (this.spray) this.spray.tired = 0;
    if (fluid) this.fluidsSeen.add(this.base[id]);
    if (this.kindAt(brick, i) === DROP) this.airborne -= brick.levels[i];
    if (fluid && this.kinds[id] === DROP) this.airborne += next;
    this.consumed += brick.levels[i] - next;
    // O mundo pos algo onde as particulas mostravam agua, ou tirou a agua dali.
    if (brick.show && brick.show[i] > 0 && id < 0) this.consumed += this.spray!.remove(brick.bx, brick.by, brick.bz, i);

    const spring = brick.springs.indexOf(i);
    if (spring >= 0) brick.springs.splice(spring, 1);
    if (id > 0 && blockRegistry.isFluidEmitter(id)) brick.springs.push(i);

    brick.hard = null;
    brick.ids[i] = brick.sentIds[i] = id;
    brick.levels[i] = brick.sentLevels[i] = next;
    this.touch(brick, x & 7, y & 7, z & 7, true);
    if (this.momentum) this.learn(brick);
  }

  /** Liga ou desliga as bordas que soltam agua num brick. A que ja esta no ar termina de cair. */
  public pour(bx: number, by: number, bz: number, on: boolean): void {
    const brick = this.bricks.get(brickKey(bx, by, bz));
    if (!brick || brick.resting !== on) return;
    brick.resting = !on;
    this.wake(brick);
    if (!on) for (const i of [...brick.springs]) {
      const current = this.currents[brick.ids[i]];
      if (current?.pours !== undefined) this.freeze(brick, i, current.below!);
    }
  }

  /** Troca as porcoes que caem embaixo de uma borda por agua em regime constante, cheia ate o fim. */
  private freeze(brick: Brick, i: number, fall: number): void {
    for (let b: Brick = brick, at = i; this.locate(b, at & 7, (at >> 6) - 1, (at >> 3) & 7);) {
      b = this.atBrick;
      at = this.atIndex;
      if (!this.open(b, at)) return;
      this.create(b, at, fall, FULL);
    }
  }

  /** O contrario: a partir desta celula, a coluna congelada volta a cair. */
  private melt(brick: Brick, i: number, drop: number): void {
    for (let b = brick, at = i; this.kindAt(b, at) === FALL && this.currents[b.ids[at]]!.pours === undefined;) {
      this.set(b, at, drop, FULL);
      if (!this.locate(b, at & 7, (at >> 6) - 1, (at >> 3) & 7)) return;
      b = this.atBrick;
      at = this.atIndex;
    }
  }

  /** Da velocidade e pressao a agua que se mexe. `voxelsPerMetre` acerta a gravidade. */
  public enableMomentum(voxelsPerMetre: number, stepsPerSecond = 25): void {
    const solid = new Uint8Array(1024);
    for (const { id } of blockRegistry.getAll()) {
      if (id < 0) continue;
      const loose = this.kinds[id] === DROP || (this.kinds[id] === PLAIN && this.runs(id));
      if (blockRegistry.isSolid(id) || (blockRegistry.isFluid(id) && !loose)) solid[id] = 1;
    }
    this.barrier = solid;
    this.momentum = new FluidColumns(voxelsPerMetre, stepsPerSecond, solid, {
      brickAt: (bx, by, bz) => this.bricks.get(brickKey(bx, by, bz)) ?? null,
      need: (bx, by, bz) => this.need(bx, by, bz),
      moved: (b, i) => this.carried(b as Brick, i),
      drains: (from, i, into, j) => {
        if (!this.sweeps(into as Brick, j, from.ids[i], false)) return false;
        this.sweeping = true;
        this.sweep(from as Brick, i, into as Brick);
        this.sweeping = false;
        return true;
      },
      swept: (b, i, level) => {
        const kind = this.kindAt(b as Brick, i);
        if (kind !== RUN && kind !== SOURCE && kind !== FALL) return false;
        this.consumed += level;
        return true;
      },
      stopped: (b, i) => this.nudge(b as Brick, i),
      plant: (id) => this.plant(id),
      absorbed: (b, i) => {
        if (this.kindAt(b as Brick, i) !== DROP) return;
        const level = b.levels[i];
        this.airborne -= level;
        // A queda que cai em agua solta tem o mesmo limite de `splash`: a fonte dela nao seca nunca.
        if (this.pooled + level <= POUR_POOL * FULL) { this.pooled += level; return; }
        this.consumed += level;
        b.levels[i] = 0;
      },
      uprooted: (b, i) => this.uproot(b as Brick, i),
      stirred: (b) => b.show !== null,
      later: (x, y, z) => { const b = this.bricks.get(brickKey(x >> 3, y >> 3, z >> 3)); if (b) this.settled.add(b); },
      tired: () => this.spray?.tired ?? 0,
      launch: (x, y, z, level, vx, vy, vz) => {
        const speed = stepsPerSecond / voxelsPerMetre;
        if (!this.spray) return false;
        this.spray.fluid = this.momentum!.fluid;
        return this.spray.launch(x, y, z, level, vx * speed, vy * speed, vz * speed);
      }
    });
    if (!particlesSupported()) return;
    this.spray = new FluidParticles(voxelsPerMetre, stepsPerSecond, {
      brickAt: (bx, by, bz) => this.bricks.get(brickKey(bx, by, bz)) ?? null,
      need: (bx, by, bz) => this.need(bx, by, bz),
      blocked: (id) => id >= 0 && solid[id] === 1,
      plant: (id) => this.plant(id),
      tear: (b, i) => {
        b.ids[i] = AIR;
        b.levels[i] = 0;
        this.uproot(b as Brick, i);
        this.carried(b as Brick, i);
      },
      still: (b, i) => this.momentum!.yieldCell(b, i),
      grab: (b, i) => {
        this.momentum!.yieldCell(b, i);
        const level = b.levels[i];
        b.ids[i] = AIR;
        b.levels[i] = 0;
        this.carried(b as Brick, i);
        return level;
      },
      lay: (b, i, level) => {
        const { fluid } = this.momentum!, had = b.ids[i] === fluid ? b.levels[i] : 0;
        b.ids[i] = fluid;
        b.levels[i] = had + level;
        this.carried(b as Brick, i);
        this.settled.add(b as Brick);
      },
      swept: (b, i, level) => {
        const kind = this.kindAt(b as Brick, i);
        if (kind !== RUN && kind !== SOURCE && kind !== FALL) return false;
        this.consumed += level;
        return true;
      },
      spare: (x, y, z, level) => this.momentum!.spare(x, y, z, level),
      leave: (x, y, z) => this.momentum!.adopt(x, y, z),
      shown: (b) => { this.changed.add(b as Brick); }
    });
  }

  /** O numero de particulas segue o tempo que a maquina leva: para quando ha alguem esperando o passo. */
  public pace(): void {
    if (this.spray) this.spray.paced = true;
  }

  /** Agua que as particulas deixaram parada: as colunas alisam o que ficou torto. */
  private readonly settled = new Set<Brick>();

  /** Colunas em conta e porcoes no ar, para o relatorio. */
  public get rushingCells(): number { return (this.momentum?.cells ?? 0) + this.particleCount; }

  /** Fluido comum e pouco viscoso: o que pode correr. */
  private runs(id: number): boolean {
    return id >= 0 && this.kinds[id] === PLAIN && blockRegistry.isFluid(id) && blockRegistry.getFluidViscosity(id) === 1;
  }

  /** Qual fluido anda em colunas: o primeiro que aparecer. */
  private learn(brick: Brick): boolean {
    const momentum = this.momentum!;
    for (let i = 0; i < FLUID_CELLS && momentum.fluid < 0; i++) if (this.runs(brick.ids[i])) momentum.fluid = brick.ids[i];
    return momentum.fluid >= 0;
  }

  /** Entrega as colunas a agua deste brick que ainda nao tem quem a mova. */
  private stir(brick: Brick): void {
    if (!this.learn(brick)) return;
    const { fluid } = this.momentum!;
    for (let i = 0; i < FLUID_CELLS; i++) if (brick.ids[i] === fluid && (i < 64 || brick.ids[i - 64] !== fluid)) this.momentum!.adopt(brick.bx * 8 + (i & 7), brick.by * 8 + (i >> 6), brick.bz * 8 + ((i >> 3) & 7));
  }

  private need(bx: number, by: number, bz: number): void {
    const key = brickKey(bx, by, bz);
    if (this.asked.has(key)) return;
    this.asked.set(key, new Set());
    this.requests.push(bx, by, bz);
  }
  private sweeping = false;

  /** A agua das colunas entrou ou saiu desta celula. */
  private carried(brick: Brick, i: number): void {
    brick.hard = null;
    this.changed.add(brick);
    this.wake(brick);
    this.nudge(brick, i);
  }

  /** A corrente em volta desta celula confere se ainda corre. */
  private nudge(brick: Brick, i: number): void {
    if (brick.steady) { brick.check = true; this.wake(brick); }
    const x = i & 7, y = i >> 6, z = (i >> 3) & 7;
    for (let a = 0; a < 3; a++) {
      const v = a === 0 ? x : a === 1 ? y : z;
      if (v !== 0 && v !== 7) continue;
      const other = brick.near[13 + (v === 0 ? -1 : 1) * (a === 0 ? 1 : a === 1 ? 9 : 3)];
      if (other?.steady) { other.check = true; this.wake(other); }
    }
  }

  /** Capim ou planta. Copa de arvore nao conta. */
  private plant(id: number): boolean {
    if (id < 0) return false;
    const sway = blockRegistry.getSway(id);
    return sway === SWAY_GRASS || sway === SWAY_PLANT;
  }

  /** A agua tomou o lugar de uma planta: cai o que ficou sem base em cima, com a folha que se inclina e as petalas. */
  private uproot(brick: Brick, i: number): void {
    const { atBrick, atIndex } = this, lost = [brick.bx * 8 + (i & 7), brick.by * 8 + (i >> 6), brick.bz * 8 + ((i >> 3) & 7)];
    const [x0, y0, z0] = [brick.bx * 8, brick.by * 8, brick.bz * 8];
    for (let n = 0; n < lost.length && lost.length < 3 * MAX_UPROOTED; n += 3) {
      for (let dy = 0; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const x = lost[n] + dx, y = lost[n + 1] + dy, z = lost[n + 2] + dz;
        // So o brick e os vizinhos dele: mais longe a planta nao chega.
        const lx = x - x0, ly = y - y0, lz = z - z0;
        if (lx < -8 || lx > 15 || ly < -8 || ly > 15 || lz < -8 || lz > 15) continue;
        if (!brick.near[((ly >> 3) + 1) * 9 + ((lz >> 3) + 1) * 3 + (lx >> 3) + 1]) continue;
        this.locate(brick, lx, ly, lz);
        const b = this.atBrick, j = this.atIndex;
        if (!this.plant(b.ids[j])) continue;
        // Com chao ou outra planta embaixo, ela tem a propria base.
        if (ly > -8 && brick.near[(((ly - 1) >> 3) + 1) * 9 + ((lz >> 3) + 1) * 3 + (lx >> 3) + 1]) {
          this.locate(brick, lx, ly - 1, lz);
          const under = this.atBrick.ids[this.atIndex];
          if (under >= 0 && (this.barrier[under] === 1 || this.plant(under))) continue;
        }
        b.ids[j] = AIR;
        b.levels[j] = 0;
        this.carried(b, j);
        this.momentum?.undermine(x, y + 1, z);
        lost.push(x, y, z);
      }
    }
    this.momentum?.undermine(lost[0], lost[1] + 1, lost[2]);
    this.stepChanged = true;
    this.atBrick = atBrick;
    this.atIndex = atIndex;
  }

  private kindAt(brick: Brick, i: number): number {
    const id = brick.ids[i];
    return id < 0 ? PLAIN : this.kinds[id];
  }

  public wakeBrick(bx: number, by: number, bz: number): void {
    const brick = this.bricks.get(brickKey(bx, by, bz));
    if (brick) this.wake(brick);
  }

  private wake(brick: Brick): void {
    brick.idle = 0;
    this.active.add(brick);
  }

  /** Um passo fixo. `span`: por quantos ele vale para a agua que corre, quando houve atraso. O automato anda um so. */
  public step(span = 1): void {
    this.tick++;
    this.pouring = 0;
    for (const brick of this.active) if (!brick.resting) this.pouring += brick.springs.length;
    // De baixo para cima: quem cai acha o lugar ja liberado, e cai uma vez so por passo.
    for (const [brick, last] of this.landings) {
      if (this.tick - last <= 16) continue;
      // Parou de cair agua aqui: quem era alimentado por ela confere se ainda corre.
      this.landings.delete(brick);
      brick.check = true;
      this.wake(brick);
    }
    this.momentum?.step(span);
    if (this.spray) {
      this.spray.fluid = this.momentum!.fluid;
      this.spray.step(span);
      // So depois que o agito em volta acabou.
      if (this.tick % 4 === 0) for (const brick of this.settled) {
        if (brick.near.some((b) => b !== null && b.show !== null)) continue;
        this.settled.delete(brick);
        this.stir(brick);
      }
    }
    const order = [...this.active].sort((a, b) => a.by - b.by || a.key - b.key);
    if (this.tick & 1) this.reverseLayers(order);
    for (const brick of order) {
      if (!this.active.has(brick)) continue;
      this.stepChanged = false;
      if (brick.springs.length === 0 && (isDry(brick) || (brick.owned > 0 && !brick.steady && this.airborne === 0 && this.fluidsSeen.size < 2))) {
        // Nada aqui para o automato: ou a agua toda anda em colunas, ou nao ha agua.
        brick.check = false;
        this.active.delete(brick);
        continue;
      }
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
    const check = brick.check;
    brick.check = false;
    for (let y = 0; y < 8; y++) {
      for (let a = 0; a < 8; a++) {
        const z = a ^ flipZ;
        for (let b = 0; b < 8; b++) {
          const x = b ^ flipX;
          const i = cellIndex(x, y, z);
          if (levels[i] === 0) continue;
          const kind = this.kinds[ids[i]];
          if (kind !== PLAIN && kind !== DROP && !check && this.fluidsSeen.size < 2) continue;
          if (kind === DROP && this.fluidsSeen.size < 2 && this.plunge(brick, i)) continue;
          const viscosity = blockRegistry.getFluidViscosity(ids[i]);
          if (viscosity > 1 && this.tick % viscosity !== 0) continue;
          if (this.fluidsSeen.size > 1 && this.react(brick, i, x, y, z)) continue;
          if (kind === PLAIN && this.momentum && ids[i] === this.momentum.fluid) continue;
          if (kind === PLAIN || kind === DROP) this.flow(brick, i, x, y, z);
          else if (check) this.steady(brick, i, x, y, z, kind);
        }
      }
    }
    for (let k = brick.springs.length - 1; k >= 0; k--) {
      const spring = brick.springs[k];
      const pours = this.currents[brick.ids[spring]]?.pours;
      if (pours === undefined) this.emit(brick, spring);
      else if (!brick.resting) this.release(brick, spring, pours);
    }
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
    // Uma porcao que cai se junta a agua comum; a corrente em regime constante ja esta cheia.
    if (this.base[there] === this.base[id] && this.loose(there) && this.loose(id)) return FULL - brick.levels[i];
    // Num mundo de voxels finos, a agua mansa contorna as plantas; quem as leva e a que corre.
    if (this.momentum && this.plant(there)) return 0;
    return blockRegistry.isSolid(there) || blockRegistry.isFluid(there) ? 0 : FULL;
  }

  /** A celula e corrente, e leva embora o fluido `id` que encosta nela por cima. */
  private sweeps(brick: Brick, i: number, id: number, drop: boolean): boolean {
    const kind = this.kindAt(brick, i);
    return (kind === RUN || kind === SOURCE || (kind === STILL && drop)) && this.base[brick.ids[i]] === this.base[id];
  }

  private sweep(brick: Brick, i: number, into: Brick): void {
    const level = brick.levels[i];
    if (this.kindAt(brick, i) !== DROP) this.pooled = Math.max(0, this.pooled - level);
    else {
      if (!this.landings.has(into)) { into.check = true; this.wake(into); }
      this.landings.set(into, this.tick);
      // Amostra por reservatorio: cada batida tem a mesma chance de virar respingo.
      const slot = this.hits < MAX_IMPACTS ? this.hits : Math.floor(pattern(this.tick, i, brick.key % 65521) * (this.hits + 1));
      this.hits++;
      if (slot < MAX_IMPACTS) {
        this.impacts[slot * 3] = brick.bx * 8 + (i & 7);
        this.impacts[slot * 3 + 1] = brick.by * 8 + (i >> 6);
        this.impacts[slot * 3 + 2] = brick.bz * 8 + ((i >> 3) & 7);
      }
    }
    this.consumed += level;
    this.set(brick, i, AIR, 0);
  }

  private loose(id: number): boolean {
    const kind = this.kinds[id];
    return kind === PLAIN || kind === DROP;
  }

  /**
   * O caso comum de uma queda: nada nas quatro celulas de baixo, e a porcao anda inteira. Da o mesmo
   * que `flow`, sem procurar vizinhos: quase todo o custo de uma cachoeira passa por aqui.
   */
  private plunge(brick: Brick, i: number): boolean {
    const { ids, levels } = brick;
    const inside = i >= FALL_CELLS << 6;
    const to = inside ? brick : brick.near[4];
    if (!to) return false;
    for (let d = 1; d <= FALL_CELLS; d++) {
      const j = i - (d << 6);
      if ((j >= 0 ? ids[j] : to.ids[j + FLUID_CELLS]) >= 0) return false;
    }
    const j = i - (FALL_CELLS << 6) + (inside ? 0 : FLUID_CELLS);
    to.ids[j] = ids[i];
    to.levels[j] = levels[i];
    ids[i] = AIR;
    levels[i] = 0;
    this.stepChanged = true;
    this.changed.add(brick);
    if (!inside) { this.changed.add(to); this.wake(to); }
    // Quem esperava em cima desta porcao, no brick de cima, ja pode descer.
    if (i >= 7 << 6) { const above = brick.near[22]; if (above) this.wake(above); }
    return true;
  }

  private flow(brick: Brick, i: number, x: number, y: number, z: number): void {
    const id = brick.ids[i], drop = this.kinds[id] === DROP;

    // --- Queda: ate a celula vazia mais baixa ao alcance, ou dentro do fluido logo abaixo ---
    let target: Brick | null = null;
    let targetIndex = 0;
    for (let d = 1; d <= FALL_CELLS; d++) {
      if (!this.locate(brick, x, y - d, z)) break;
      const room = this.room(this.atBrick, this.atIndex, id);
      if (room === 0) {
        // Bateu na corrente antes do fim do passo: entra nela agora, senao a coluna de cima engarrafa.
        if (drop && this.sweeps(this.atBrick, this.atIndex, id, true)) { this.sweep(brick, i, this.atBrick); return; }
        break;
      }
      if (room < FULL && d > 1) break;
      target = this.atBrick;
      targetIndex = this.atIndex;
      if (room < FULL) break;
    }
    if (target) {
      this.move(brick, i, target, targetIndex, Math.min(brick.levels[i], this.room(target, targetIndex, id)));
      if (brick.levels[i] === 0) return;
    }

    // --- Chegou na corrente: o que entra nela sai por ela ---
    if (this.locate(brick, x, y - 1, z)) {
      if (this.sweeps(this.atBrick, this.atIndex, id, drop)) { this.sweep(brick, i, this.atBrick); return; }
      if (drop) {
        const kind = this.kindAt(this.atBrick, this.atIndex);
        if (kind === FALL) this.melt(this.atBrick, this.atIndex, id);
        // Em cima de outra porcao ela so espera a vez.
        else if (!target && kind !== DROP) this.splash(brick, i, id);
        return;
      }
    } else if (drop) return;

    // --- Para os lados, so com algo embaixo ---
    for (let n = 0; n < 4; n++) {
      const [dx, dz] = DIRECTIONS[(n + this.tick) & 3];
      if (!this.locate(brick, x + dx, y, z + dz)) continue;
      const side = this.atBrick, sideIndex = this.atIndex;
      if (this.room(side, sideIndex, id) === 0) continue;
      const level = brick.levels[i];

      if (side.ids[sideIndex] === id || (side.levels[sideIndex] > 0 && this.base[side.ids[sideIndex]] === this.base[id])) {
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
    if (this.reconcile(to, j, id) || this.reconcile(from, i, id)) {
      // As colunas em volta puseram os voxels em dia: vale o que ha agora.
      if (from.ids[i] !== id) return;
      amount = Math.min(amount, from.levels[i], this.room(to, j, id));
      if (amount <= 0) return;
    }
    const there = to.ids[j];
    const joins = there >= 0 && to.levels[j] > 0 && this.base[there] === this.base[id];
    this.set(to, j, joins ? there : id, joins ? to.levels[j] + amount : amount);
    const left = from.levels[i] - amount;
    this.set(from, i, left > 0 ? id : AIR, left);
  }

  /** Avisa as colunas de que esta celula vai receber `id`, se isso toca na agua delas. */
  private reconcile(brick: Brick, i: number, id: number): boolean {
    const { momentum } = this;
    if (!momentum || this.sweeping) return false;
    if (momentum.fluid < 0 && this.runs(id)) momentum.fluid = id;
    if (momentum.fluid < 0) return false;
    const x = brick.bx * 8 + (i & 7), y = brick.by * 8 + (i >> 6), z = brick.bz * 8 + ((i >> 3) & 7);
    const theirs = brick.ids[i] === momentum.fluid || id === momentum.fluid;
    // Uma celula seca tambem pode ser o vao de uma coluna, e a corrente a fecharia sem ela saber.
    if (!theirs && !(id >= 0 && this.barrier[id] === 1 && momentum.holds(x, y, z))) return false;
    momentum.disturb(x, y, z);
    return true;
  }

  private set(brick: Brick, i: number, id: number, level: number): void {
    this.reconcile(brick, i, id);
    const before = this.kindAt(brick, i), after = id < 0 ? PLAIN : this.kinds[id];
    if (before === DROP) this.airborne -= brick.levels[i];
    if (after === DROP) this.airborne += level;
    // Uma porcao caindo no ar nao muda nada para a corrente ao lado: conferi-la custaria a queda inteira por passo.
    const matters = (before !== DROP && brick.ids[i] >= 0) || (after !== DROP && id >= 0);
    if (before === FALL && brick.springs.length > 0) {
      const at = brick.springs.indexOf(i);
      if (at >= 0) brick.springs.splice(at, 1);
    }
    if (after === FALL && this.currents[id]!.pours !== undefined) {
      brick.springs.push(i);
      brick.resting = false;
    }
    const uproots = this.momentum !== null && id >= 0 && this.plant(brick.ids[i]);
    if (matters && after !== PLAIN && after !== DROP) brick.steady = true;
    brick.ids[i] = id;
    brick.levels[i] = level;
    brick.hard = null;
    this.changed.add(brick);
    this.stepChanged = true;
    this.touch(brick, i & 7, i >> 6, (i >> 3) & 7, matters);
    if (uproots) this.uproot(brick, i);
  }

  // --- Agua corrente ---------------------------------------------------------

  /** Ar, planta ou porcao caindo: lugar que a corrente toma. */
  private open(brick: Brick, i: number): boolean {
    const id = brick.ids[i];
    if (id < 0) return true;
    return this.kinds[id] === DROP || !(blockRegistry.isSolid(id) || blockRegistry.isFluid(id));
  }

  /**
   * Agua comum e parada que a corrente cobre como cobriria o chao seco, vindo no sentido `(dx, dz)`: uma poca
   * rasa, ou o que ficou preso entre ela e um trecho do leito que parou. Um lago nao e nem uma coisa nem outra:
   * as celulas dele sao cheias, ou tem mais agua embaixo, e do outro lado ha margem.
   */
  private puddle(brick: Brick, i: number, fluid: number, dx: number, dz: number): boolean {
    if (brick.own?.[i] || brick.show?.[i] || brick.ids[i] !== fluid || this.kinds[fluid] !== PLAIN) return false;
    const x = i & 7, y = i >> 6, z = (i >> 3) & 7;
    if (brick.levels[i] < FULL && this.locate(brick, x, y - 1, z) && this.atBrick.ids[this.atIndex] !== fluid) return true;
    for (let r = 1; r <= SHEET; r++) {
      if (!this.locate(brick, x + dx * r, y, z + dz * r)) return false;
      if (this.kindAt(this.atBrick, this.atIndex) === STILL) return true;
      if (this.atBrick.ids[this.atIndex] !== fluid) return false;
    }
    return false;
  }

  /** Agua comum que esta caindo: ha ar, ou uma porcao que cai, logo abaixo dela. */
  private falling(brick: Brick, i: number, fluid: number): boolean {
    for (let d = 0; d <= SHEET; d++) {
      if (!this.locate(brick, i & 7, (i >> 6) - d, (i >> 3) & 7)) return false;
      const id = this.atBrick.ids[this.atIndex];
      if (id !== fluid) return id < 0 || this.kinds[id] === DROP;
    }
    return false;
  }

  /**
   * O nivel que a corrente de tras entrega a esta celula, ou 0 se nada chega. Ele nunca sobe ao longo do
   * caminho, e fora do leito original cai em cada curva: celulas em roda nao se alimentam sozinhas depois de o
   * rio secar.
   */
  private inflow(brick: Brick, x: number, y: number, z: number, heading: number, running: boolean): number {
    const straight = (bend: number) => bend === 0 || (running && (bend === 1 || bend === 7));
    let best = 0;
    for (const turn of [4, 5, 3]) {
      const n = (heading + turn) & 7;
      if (!this.locate(brick, x + HEAD_X[n], y, z + HEAD_Z[n])) { if (running) return FULL; continue; }
      const from = this.atBrick, j = this.atIndex, kind = this.kindAt(from, j);
      if (kind === SOURCE) return FULL;
      // Uma queda so alimenta o que esta embaixo dela: de lado, e a borda que depende da corrente.
      if (kind !== RUN) continue;
      const other = this.currents[from.ids[j]]!.heading!, bend = (other - heading) & 7, level = from.levels[j];
      if (HEAD_X[other] * HEAD_X[n] + HEAD_Z[other] * HEAD_Z[n] > 0) continue;
      best = Math.max(best, straight(bend) || (running && level === FULL) ? level : level - 1);
    }
    return best;
  }

  /** A celula alimenta quem esta depois dela. */
  private feeds(brick: Brick, x: number, y: number, z: number, side = false, unknown = true): boolean {
    if (!this.locate(brick, x, y, z)) return unknown;
    const kind = this.kindAt(this.atBrick, this.atIndex);
    return kind === RUN || kind === SOURCE || (kind === FALL && !side);
  }

  /**
   * Uma celula de corrente em regime constante. Ela nao muda enquanto tiver de onde receber e para
   * onde mandar; quando perde um dos dois, so ela muda, e a mudanca acorda a proxima.
   *
   * Assim uma barragem para o riacho de cima para baixo e apaga a queda, um buraco no leito vira
   * outra queda, e tirar a barragem traz tudo de volta. Nada disso soma agua sem fim: a corrente
   * que chega num chao seco termina ali, e um canal novo tem alcance.
   */
  private steady(brick: Brick, i: number, x: number, y: number, z: number, kind: number): void {
    const id = brick.ids[i], current = this.currents[id]!, level = brick.levels[i];

    if (kind === FALL) {
      let fed = this.feeds(brick, x, y + 1, z);
      for (let n = 0; n < 8 && !fed; n++) {
        const dx = HEAD_X[n], dz = HEAD_Z[n];
        // A lamina tem alguns voxels de espessura: em linha reta ate o leito, ou ate quem recebe de cima.
        for (let r = 1; r <= SHEET && !fed; r++) {
          fed = this.feeds(brick, x + dx * r, y, z + dz * r, true);
          if (fed || this.kindAt(this.atBrick, this.atIndex) !== FALL) break;
          fed = this.feeds(brick, x + dx * r, y + 1, z + dz * r);
        }
      }
      if (!fed) {
        const drop = this.dropOf(current);
        this.set(brick, i, drop, level);
        return;
      }
      // Borda acordada solta porcoes que caem; so a que dorme se estende como coluna cheia.
      if (current.pours !== undefined && !brick.resting) return;
      for (let d = 1; d <= FALL_CELLS; d++) {
        if (!this.locate(brick, x, y - d, z) || !this.open(this.atBrick, this.atIndex)) break;
        this.create(this.atBrick, this.atIndex, current.below ?? id, FULL);
      }
      return;
    }

    if (kind !== SOURCE) {
      // De um vizinho que nao esta aqui nada se sabe: a que corre segue correndo, e a parada segue parada.
      const above = this.feeds(brick, x, y + 1, z, false, kind === RUN) || this.underFall(brick, x, y, z);
      const inflow = above ? FULL : this.inflow(brick, x, y, z, current.heading!, kind === RUN), fed = inflow >= (kind === RUN ? level : 1);
      if (fed !== (kind === RUN)) { this.set(brick, i, current.twin ?? current.fluid, fed ? Math.min(level, inflow) : level); return; }
    }

    const hole = this.locate(brick, x, y - 1, z) && this.open(this.atBrick, this.atIndex);
    if (hole && kind !== STILL) this.create(this.atBrick, this.atIndex, current.below!, FULL);
    let spills = hole;
    for (let n = 0; n < 4; n++) {
      const [dx, dz] = DIRECTIONS[n];
      if (!this.locate(brick, x + dx, y, z + dz)) continue;
      const side = this.atBrick, j = this.atIndex, free = this.open(side, j);
      if (!free && (kind === STILL || !this.puddle(side, j, current.fluid, dx, dz))) continue;
      spills = true;
      if (kind === STILL) break;
      if (!free) this.pooled = Math.max(0, this.pooled - side.levels[j]);
      if (!this.locate(brick, x + dx, y - 1, z + dz)) continue;
      if (this.open(this.atBrick, this.atIndex)) this.create(side, j, current.ledge!, FULL);
      else if (level > CHANNEL_LOSS) this.create(side, j, current.runs![n * 2], level - CHANNEL_LOSS);
    }
    // Agua parada com para onde ir volta a ser agua comum, e escorre.
    if (spills && kind === STILL) this.set(brick, i, current.fluid, level);
  }

  /** Ha uma queda batendo aqui? Entre um fio e outro ha vaos, entao olha alguns voxels acima. */
  private underFall(brick: Brick, x: number, y: number, z: number): boolean {
    for (let d = 1; d <= 8; d++) {
      if (!this.locate(brick, x, y + d, z)) return false;
      const kind = this.kindAt(this.atBrick, this.atIndex);
      if (kind === DROP || kind === FALL) return true;
      if (this.atBrick.ids[this.atIndex] >= 0) return false;
    }
    return false;
  }

  private dropOf(current: FluidCurrent): number {
    return current.pours ?? this.currents[current.ledge ?? -1]?.pours ?? current.fluid;
  }

  /** A corrente toma uma celula vazia. */
  private create(brick: Brick, i: number, id: number, level: number): void {
    this.consumed += brick.levels[i];
    this.emitted += level;
    this.set(brick, i, id, level);
  }

  /** Porcao que bateu em chao seco: empoca, ate um limite, e depois disso respinga e some. */
  private splash(brick: Brick, i: number, id: number): void {
    const level = brick.levels[i];
    if (this.pooled + level > POUR_POOL * FULL) {
      this.consumed += level;
      this.set(brick, i, AIR, 0);
      return;
    }
    this.pooled += level;
    this.set(brick, i, this.base[id], level);
  }

  /**
   * Solta agua no ar em volta da borda: tantas celulas quantas ela cai num passo, para o fio sair
   * continuo. O desenho dos fios e um ruido preso a agua, nao ao lugar, entao desce com ela.
   */
  private release(brick: Brick, i: number, drop: number): void {
    if (this.airborne > this.pouring * POUR_AIR * FULL) return;
    const x = i & 7, y = i >> 6, z = (i >> 3) & 7;
    let edge = false;
    for (const [dx, dz] of DIRECTIONS) if (this.locate(brick, x + dx, y, z + dz) && this.open(this.atBrick, this.atIndex)) edge = true;
    // A propria coluna: cheia por dentro, com poucas falhas na face de fora.
    for (let d = 1; d <= FALL_CELLS; d++) {
      if (!this.locate(brick, x, y - d, z)) break;
      if (this.kindAt(this.atBrick, this.atIndex) === FALL) { this.melt(this.atBrick, this.atIndex, drop); break; }
      const there = this.atBrick, at = this.atIndex;
      if (there.ids[at] >= 0) {
        // Um pedaco de agua comum caindo aqui engoliria tudo o que a borda solta: ele cai junto, em porcoes.
        if (there.ids[at] !== this.base[drop] || !this.falling(there, at, there.ids[at])) break;
        this.set(there, at, drop, there.levels[at]);
        continue;
      }
      if (edge && pattern(brick.bx * 8 + x, brick.bz * 8 + z, ((this.tick * FALL_CELLS - d) >> 3) + 9) < 0.18) continue;
      this.emitted += FULL;
      this.set(there, at, drop, FULL);
    }
    for (const [dx, dz] of DIRECTIONS) {
      const strand = pattern(brick.bx * 8 + x + dx, brick.bz * 8 + z + dz, 0);
      for (let d = 0; d < FALL_CELLS; d++) {
        if (!this.locate(brick, x + dx, y - d, z + dz) || this.atBrick.ids[this.atIndex] >= 0) break;
        const along = this.tick * FALL_CELLS - d, k = Math.floor(along / 7), t = (along / 7 - k);
        const a = pattern(brick.bx * 8 + x + dx, brick.bz * 8 + z + dz, k + 1), b = pattern(brick.bx * 8 + x + dx, brick.bz * 8 + z + dz, k + 2);
        if (strand * 0.45 + (a + (b - a) * t) * 0.55 < 0.47) continue;
        this.emitted += FULL;
        this.set(this.atBrick, this.atIndex, drop, FULL);
      }
    }
  }

  /** Acorda o brick e os que encostam na celula; pede os que faltam. */
  private touch(brick: Brick, x: number, y: number, z: number, check: boolean): void {
    this.wake(brick);
    if (check) brick.check = true;
    const ex = x === 0 ? -1 : x === 7 ? 1 : 0;
    const ey = y === 0 ? -1 : y === 7 ? 1 : 0;
    const ez = z === 0 ? -1 : z === 7 ? 1 : 0;
    if ((ex | ey | ez) === 0) return;
    for (let n = 1; n < 8; n++) {
      const dx = n & 1 ? ex : 0, dy = n & 2 ? ey : 0, dz = n & 4 ? ez : 0;
      if ((n & 1 && !ex) || (n & 2 && !ey) || (n & 4 && !ez)) continue;
      const other = brick.near[(dy + 1) * 9 + (dz + 1) * 3 + dx + 1];
      if (other) {
        this.wake(other);
        if (check) other.check = true;
      } else {
        this.request(brick, dx, dy, dz);
        if (check) this.stale.add(brickKey(brick.bx + dx, brick.by + dy, brick.bz + dz));
      }
    }
  }

  /** Aplica a regra declarada entre dois fluidos que se encostam (agua e lava viram basalto). */
  private react(brick: Brick, i: number, x: number, y: number, z: number): boolean {
    const id = brick.ids[i];
    const rules = blockRegistry.getFluidReactions(this.base[id]);
    if (!rules) return false;
    for (let n = 0; n < 6; n++) {
      const side = n & 1 ? 1 : -1;
      const dx = n < 2 ? side : 0, dy = n >= 2 && n < 4 ? side : 0, dz = n >= 4 ? side : 0;
      const ox = x + dx, oy = y + dy, oz = z + dz;
      // Sem pedir brick que falta: reagir nao e motivo para acordar o que esta parado.
      const near = brick.near[((oy >> 3) + 1) * 9 + ((oz >> 3) + 1) * 3 + (ox >> 3) + 1];
      if (!near) continue;
      const j = cellIndex(ox & 7, oy & 7, oz & 7);
      const rule = rules[near.ids[j] < 0 ? AIR : this.base[near.ids[j]]];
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

  /**
   * Os bricks que mudaram desde a ultima chamada, inteiros. `null` se nenhum. `spare`: uma entrega
   * antiga, ja usada, para escrever por cima em vez de alocar.
   *
   * No meio de uma queda cada celula se esvazia e se enche no mesmo passo: a agua andou, e o brick
   * ficou como estava. Esse nao sai daqui.
   */
  public takeChanges(spare?: FluidBricks | null): FluidBricks | null {
    for (const brick of this.changed) {
      const { ids, levels, sentIds, sentLevels, show } = brick;
      let same = true;
      if (show) {
        const { fluid } = this.momentum!;
        for (let i = 0; i < FLUID_CELLS; i++) {
          const over = this.covers(brick, i), id = over ? fluid : ids[i], level = over ? Math.min(FULL, levels[i] + show[i]) : levels[i];
          if (id === sentIds[i] && level === sentLevels[i]) continue;
          same = false;
          sentIds[i] = id;
          sentLevels[i] = level;
        }
        if (same) this.changed.delete(brick);
        continue;
      }
      for (let i = 0; i < FLUID_CELLS && same; i++) same = ids[i] === sentIds[i] && levels[i] === sentLevels[i];
      if (same) this.changed.delete(brick);
      else { sentIds.set(ids); sentLevels.set(levels); }
    }
    const n = this.changed.size;
    if (n === 0) return null;
    const fits = !!spare && spare.at.length >= n * 3;
    // Folga na hora de crescer: a quantidade oscila de um passo para o outro.
    const room = fits ? 0 : spare === undefined ? n : Math.ceil(n * 1.25);
    const out: FluidBricks = fits ? spare! : {
      at: new Int32Array(room * 3), ids: new Int16Array(room * FLUID_CELLS), levels: new Uint8Array(room * FLUID_CELLS)
    };
    out.count = n;
    let k = 0;
    for (const brick of this.changed) {
      out.at[k * 3] = brick.bx;
      out.at[k * 3 + 1] = brick.by;
      out.at[k * 3 + 2] = brick.bz;
      out.ids.set(brick.sentIds, k * FLUID_CELLS);
      out.levels.set(brick.sentLevels, k * FLUID_CELLS);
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

  /** Alguns dos pontos em que a queda bateu na agua desde a ultima chamada, tres coordenadas por ponto. */
  public takeImpacts(): number[] {
    const out = this.impacts;
    this.impacts = [];
    this.hits = 0;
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
      // Borda acordada que parou so espera o chunk de baixo chegar: esquecida, a queda nunca comecaria.
      if (this.active.has(brick) || this.settled.has(brick) || brick.near.some((b) => b !== null && (b.owned > 0 || b.show !== null)) || (!brick.resting && brick.springs.some(i => this.kinds[brick.ids[i]] === FALL))) continue;
      brick.idle += steps;
      if (brick.idle < DROP_STEPS || this.changed.has(brick)) continue;
      out.push(brick.bx, brick.by, brick.bz);
    }
    for (let i = 0; i < out.length; i += 3) this.remove(out[i], out[i + 1], out[i + 2]);
    return out;
  }
}
