import { AIR } from '../blocks/BlockRegistry';

const FULL = 255;
/** Lamina que gruda no chao seco em vez de se espalhar sem fim, em voxels. */
const FILM = 0.3;
/** Voxels por passo de uma porcao no ar. */
const MAX_SPEED = 8;
/** Diferenca, em unidades de nivel, a partir da qual o voxel de cima e reescrito. */
const REPAINT = 40;
/** Mudanca que faz uma coluna parada comecar a olhar em volta. */
const STIR = 50;
/** De quantos em quantos passos procurar o que parou, e quanto e parado, em niveis. */
const CALM_EVERY = 25;
const CALM = 25;
/** Voxels de ar conferidos acima da agua. */
const HEADROOM = 16;
/** Degrau, em voxels, a partir do qual a agua sai no ar em vez de passar para a coluna ao lado. */
const STEP = 2;
/** Velocidade, em metros por segundo, e agua em cima, em voxels, a partir das quais ela leva uma planta. */
const TEARS_SPEED = 1;
const TEARS_DEPTH = 3;
const CLOSED = -2;
/** Ha particulas nesta celula: a agua das colunas nao entra nela pelo lado, mas cai e sobe por ela. */
const BUSY = -3;
/** Velocidade, em m/s, e fundura, em voxels, a partir das quais a agua vira particulas. */
const RUSH_SPEED = 1.4;
/** Com um degrau destes entre uma coluna e a outra, em voxels, basta esta parte da velocidade. */
const RUSH_STEP = 3;
const RUSH_PUSH = 0.35;
const RUSH_DEPTH = 2.5;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

export interface ColumnBrick {
  key: number;
  bx: number; by: number; bz: number;
  ids: Int16Array;
  levels: Uint8Array;
  /** De quem e a agua de cada celula: coluna (indice + 1), porcao no ar (-indice - 1) ou ninguem. */
  own: Int32Array | null;
  /** Celulas com dono. */
  owned: number;
  /** Os bricks em volta ja foram pedidos. */
  fetched: boolean;
  /** Agua das particulas por cima desta: ver `FluidParticles`. */
  show: Uint8Array | null;
}

export interface ColumnHost {
  brickAt(bx: number, by: number, bz: number): ColumnBrick | null;
  /** Falta este brick. Quando ele chegar, `arrived` e chamado. */
  need(bx: number, by: number, bz: number): void;
  /** Uma celula do brick mudou. */
  moved(brick: ColumnBrick, i: number): void;
  /** Ha corrente nesta celula, que leva embora a agua que sobrou nela? */
  swept(brick: ColumnBrick, i: number, level: number): boolean;
  /** A agua desta celula parou, e nao e mais de ninguem. */
  stopped(brick: ColumnBrick, i: number): void;
  /** A corrente em regime constante levou esta porcao? A celula dela ja saiu, se sim. */
  drains(from: ColumnBrick, i: number, into: ColumnBrick, j: number): boolean;
  plant(id: number): boolean;
  /** A agua de uma queda que estava nesta celula passa para as colunas. */
  absorbed(brick: ColumnBrick, i: number): void;
  uprooted(brick: ColumnBrick, i: number): void;
  /** Entrega esta agua as particulas, com a velocidade em voxels por passo. Falso se nao cabe. */
  /** As particulas deste brick se mexem, e dao conta da agua dele? */
  stirred(brick: ColumnBrick): boolean;
  /** Particulas barram a agua desta celula: olhar de novo quando elas se forem. */
  later(x: number, y: number, z: number): void;
  /** Ver `FluidParticles.tired`: a agua que so balanca segue nas colunas. */
  tired(): number;
  launch(x: number, y: number, z: number, level: number, vx: number, vy: number, vz: number): boolean;
}

const columnKey = (x: number, z: number) => (x + 4194304) * 8388608 + z + 4194304;

/**
 * A agua com velocidade. A que esta apoiada anda em colunas: cada uma sabe quanta agua tem, e entre
 * duas vizinhas ha uma velocidade, empurrada pela diferenca de altura (aguas rasas). A que esta no ar
 * anda em porcoes, uma por voxel, em queda livre. Uma vira a outra ao cair de um degrau e ao pousar.
 *
 * Uma coluna e um vao vertical aberto, do chao ao teto, entao pode haver varias na mesma vertical:
 * dentro e fora de uma caverna. Cheia ate o teto, ela ganha pressao, e a agua sobe do outro lado.
 *
 * O volume e contado em niveis inteiros, e so muda de coluna: nada se cria nem se perde.
 */
export class FluidColumns {
  /** O fluido que anda assim: o primeiro a se mexer. -1 = nenhum ainda. */
  public fluid = -1;
  private readonly gravity: number;
  private readonly tears: number;
  private tick = 0;

  // Colunas.
  private size = 0;
  private live = 0;
  private freeShafts: number[] = [];
  private alive = new Uint8Array(0);
  private sx = new Int32Array(0);
  private sz = new Int32Array(0);
  private floor = new Int32Array(0);
  private ceil = new Int32Array(0);
  private vol = new Int32Array(0);
  /** O que ja esta escrito nos voxels. */
  private written = new Int32Array(0);
  /** Volume na ultima vez em que se olhou em volta, e na ultima conferencia de calma. */
  private from = new Int32Array(0);
  private mark = new Int32Array(0);
  /** Voxel mais alto ate onde os lados foram olhados. */
  private seen = new Int32Array(0);
  private isOpen = new Uint8Array(0);
  /** O chao dela e uma planta: ali nada gruda. */
  private slick = new Uint8Array(0);
  private head = new Float64Array(0);
  private top = new Float64Array(0);
  private leaving = new Float64Array(0);
  private coming = new Float64Array(0);
  private adj: number[][] = [];
  private readonly at = new Map<number, number[]>();

  // Ligacoes entre colunas vizinhas; sem `lb`, a agua sai no ar.
  private links = 0;
  private freeLinks: number[] = [];
  private la = new Int32Array(0);
  private lb = new Int32Array(0);
  private lo = new Int32Array(0);
  private hi = new Int32Array(0);
  private side = new Int8Array(0);
  private lv = new Float64Array(0);
  private flux = new Int32Array(0);
  private owed = new Float64Array(0);
  /** Altura de agua na passagem. */
  private deep = new Float64Array(0);
  private linkCount = 0;

  // Porcoes no ar.
  private drops = 0;
  private dropCount = 0;
  private freeDrops: number[] = [];
  private dx = new Int32Array(0);
  private dy = new Int32Array(0);
  private dz = new Int32Array(0);
  private dv = new Float64Array(0);
  private doff = new Float64Array(0);
  private dvol = new Uint8Array(0);

  private readonly queue: number[] = [];
  /** Colunas que pararam num brick que falta, pelo lugar delas: elas podem dormir antes de ele chegar. */
  private readonly waiting = new Map<number, Map<number, number>>();

  // Ultima celula lida.
  private brick: ColumnBrick | null = null;
  private bx = NaN;
  private by = 0;
  private bz = 0;
  private i = 0;

  constructor(voxelsPerMetre: number, stepsPerSecond: number, private readonly solid: Uint8Array, private readonly host: ColumnHost) {
    this.gravity = 9.8 * voxelsPerMetre / stepsPerSecond ** 2;
    this.tears = TEARS_SPEED * voxelsPerMetre / stepsPerSecond;
  }

  public get busy(): number { return this.live + this.dropCount + this.queue.length + this.extra.length; }
  public get cells(): number { return this.live + this.dropCount; }

  /** Agua das colunas que ainda nao foi escrita nos voxels. */
  public get unwritten(): number {
    let sum = 0;
    for (let s = 0; s < this.size; s++) if (this.alive[s]) sum += this.vol[s] - this.written[s];
    for (let e = 3; e < this.extra.length; e += 4) sum += this.extra[e];
    return sum;
  }

  public clear(): void {
    this.size = this.live = this.links = this.linkCount = this.drops = this.dropCount = 0;
    this.freeShafts = []; this.freeLinks = []; this.freeDrops = [];
    this.adj = [];
    this.at.clear();
    this.waiting.clear();
    this.queue.length = this.undermined.length = this.extra.length = 0;
    this.bx = NaN;
  }

  // --- Avisos de quem guarda os bricks ----------------------------------------

  /** Agua que ninguem move ainda: vira coluna ou porcao no proximo passo. */
  public adopt(x: number, y: number, z: number): void {
    this.queue.push(x, y, z);
  }

  public arrived(brick: ColumnBrick): void {
    this.bx = NaN;
    const waiting = this.waiting.get(brick.key);
    if (!waiting) return;
    this.waiting.delete(brick.key);
    for (const [slot, y] of waiting) {
      const column = Math.floor(slot / 16), z = column % 8388608 - 4194304, x = Math.floor(column / 8388608) - 4194304;
      const s = this.at.get(column)?.find((c) => this.floor[c] === y);
      // Ela parou enquanto esperava: o que barrava ou apoiava essa agua pode nao existir.
      if (s === undefined) { this.adopt(x, y, z); continue; }
      if (this.floats(s)) { this.undermined.push(this.sx[s], this.floor[s], this.sz[s]); continue; }
      this.isOpen[s] = 0;
      this.from[s] = -FULL;
      this.roof(s);
    }
  }

  /** O que apoiava a agua daqui para cima sumiu. */
  public undermine(x: number, y: number, z: number): void {
    this.undermined.push(x, y, z);
  }
  private readonly undermined: number[] = [];

  /** O chao desta coluna nao existe: era um brick que faltava, ou uma planta que saiu. */
  private floats(s: number): boolean {
    const id = this.read(this.sx[s], this.floor[s] - 1, this.sz[s]);
    return id !== CLOSED && this.passes(id);
  }

  /** O brick vai embora com a agua que tem: quem esta nele deixa de existir aqui. */
  public leave(brick: ColumnBrick): void {
    if (brick.own && brick.owned > 0) for (let i = 0; i < 512; i++) {
      const o = brick.own[i];
      if (o > 0) this.release(o - 1); else if (o < 0) this.settleDrop(-o - 1);
    }
    this.bx = NaN;
  }

  /** Esta celula fica no vao de alguma coluna? */
  public holds(x: number, y: number, z: number): boolean {
    const list = this.at.get(columnKey(x, z));
    if (list) for (const s of list) if (y >= this.floor[s] && y < this.ceil[s]) return true;
    return false;
  }

  /** Algo vai mexer nesta celula por fora. Os voxels ficam em dia, e a agua em volta e olhada de novo. */
  public disturb(x: number, y: number, z: number): void {
    for (let n = -1; n < 4; n++) {
      const cx = n < 0 ? x : x + SIDES[n][0], cz = n < 0 ? z : z + SIDES[n][1], list = this.at.get(columnKey(cx, cz));
      if (list) for (const s of [...list]) if (y >= this.floor[s] - 1 && y <= this.ceil[s]) {
        this.adopt(cx, this.floor[s], cz);
        this.release(s);
      }
      for (let d = -1; d <= 1; d++) this.adopt(cx, y + d, cz);
    }
    if (this.read(x, y, z) !== CLOSED) {
      const o = this.brick!.own?.[this.i] ?? 0;
      if (o < 0) this.settleDrop(-o - 1);
    }
  }

  // --- Celulas ----------------------------------------------------------------

  private read(x: number, y: number, z: number): number {
    const bx = x >> 3, by = y >> 3, bz = z >> 3;
    if (bx !== this.bx || by !== this.by || bz !== this.bz) {
      this.brick = this.host.brickAt(bx, by, bz);
      this.bx = bx; this.by = by; this.bz = bz;
    }
    if (!this.brick) return CLOSED;
    this.i = ((y & 7) << 6) | ((z & 7) << 3) | (x & 7);
    const id = this.brick.ids[this.i];
    return this.brick.show && id !== this.fluid && this.brick.show[this.i] >= 128 ? BUSY : id;
  }

  /** Ar, ou agua que anda: por aqui passa. */
  private passes(id: number): boolean {
    return id === AIR || id === this.fluid || id === BUSY || (id >= 0 && this.solid[id] === 0 && !this.host.plant(id));
  }

  /** Dono da celula lida por ultimo. */
  private owner(): number {
    return this.brick!.own ? this.brick!.own[this.i] : 0;
  }

  /** Escreve na celula lida por ultimo. */
  private put(level: number, owner: number): void {
    const b = this.brick!, i = this.i, before = b.ids[i];
    if (level > 0 && before >= 0 && before !== this.fluid && b.levels[i] > 0) {
      this.host.absorbed(b, i);
      this.extra.push(b.bx * 8 + (i & 7), b.by * 8 + (i >> 6), b.bz * 8 + ((i >> 3) & 7), b.levels[i]);
    }
    if (level > 0) {
      b.ids[i] = this.fluid;
      b.levels[i] = level;
    } else {
      b.ids[i] = AIR;
      b.levels[i] = 0;
    }
    this.own(b, i, owner);
    if (level > 0 && before >= 0 && before !== this.fluid && this.host.plant(before)) this.host.uprooted(b, i);
    this.host.moved(b, i);
  }

  private own(b: ColumnBrick, i: number, owner: number): void {
    const own = b.own ??= new Int32Array(512);
    if (own[i] !== 0) b.owned--;
    if (owner !== 0) b.owned++;
    own[i] = owner;
  }

  private want(x: number, y: number, z: number, s: number): void {
    const bx = x >> 3, by = y >> 3, bz = z >> 3;
    this.host.need(bx, by, bz);
    if (s < 0) return;
    const key = ((bx + 65536) * 131072 + (by + 65536)) * 131072 + (bz + 65536), floor = this.floor[s];
    let waiting = this.waiting.get(key);
    if (!waiting) this.waiting.set(key, waiting = new Map());
    waiting.set(columnKey(this.sx[s], this.sz[s]) * 16 + (floor & 15), floor);
  }

  // --- Colunas ----------------------------------------------------------------

  private growShafts(): void {
    const n = Math.max(1024, this.alive.length * 2);
    const i32 = (a: Int32Array) => { const b = new Int32Array(n); b.set(a); return b; };
    const u8 = (a: Uint8Array) => { const b = new Uint8Array(n); b.set(a); return b; };
    const f64 = (a: Float64Array) => { const b = new Float64Array(n); b.set(a); return b; };
    this.alive = u8(this.alive); this.isOpen = u8(this.isOpen); this.slick = u8(this.slick);
    this.sx = i32(this.sx); this.sz = i32(this.sz); this.floor = i32(this.floor); this.ceil = i32(this.ceil);
    this.vol = i32(this.vol); this.written = i32(this.written); this.from = i32(this.from); this.mark = i32(this.mark); this.seen = i32(this.seen);
    this.head = f64(this.head); this.top = f64(this.top); this.leaving = f64(this.leaving); this.coming = f64(this.coming);
  }

  /** A coluna com chao em `(x, y, z)`; nasce com a agua sem dono que ja houver ali. */
  private shaft(x: number, y: number, z: number): number {
    const key = columnKey(x, z);
    let list = this.at.get(key);
    if (list) { for (const s of list) if (this.floor[s] === y) return s; } else this.at.set(key, list = []);
    const s = this.freeShafts.pop() ?? this.size++;
    if (s >= this.alive.length) this.growShafts();
    list.push(s);
    this.live++;
    this.alive[s] = 1;
    this.sx[s] = x; this.sz[s] = z; this.floor[s] = y;
    this.isOpen[s] = 0;
    this.seen[s] = y - 1;
    this.head[s] = 0;
    this.adj[s] = [];
    const under = this.read(x, y - 1, z);
    this.slick[s] = under >= 0 && this.host.plant(under) ? 1 : 0;
    let sum = 0, uneven = false;
    for (let h = y; ; h++) {
      if (this.read(x, h, z) !== this.fluid || this.owner() !== 0) break;
      const level = this.brick!.levels[this.i];
      if (sum !== (h - y) * FULL) uneven = true;
      sum += level;
      this.own(this.brick!, this.i, s + 1);
    }
    this.vol[s] = this.written[s] = this.from[s] = this.mark[s] = sum;
    // Camadas com falhas no meio (agua que o automato deixou) se juntam embaixo.
    if (uneven) this.repack(s);
    this.roof(s);
    return s;
  }

  private repack(s: number): void {
    const x = this.sx[s], z = this.sz[s];
    let left = this.vol[s];
    for (let y = this.floor[s]; ; y++) {
      if (this.read(x, y, z) !== this.fluid || this.owner() !== s + 1) break;
      const level = Math.min(FULL, left);
      left -= level;
      if (this.brick!.levels[this.i] !== level) this.put(level, level > 0 ? s + 1 : 0);
    }
  }

  /** Procura o teto ate um pouco acima da agua. */
  private roof(s: number): void {
    const x = this.sx[s], z = this.sz[s], start = this.floor[s], end = start + Math.ceil(this.vol[s] / FULL) + HEADROOM;
    let y = start + Math.floor(this.vol[s] / FULL);
    for (; y < end; y++) {
      const id = this.read(x, y, z);
      if (id === CLOSED) { this.want(x, y, z, s); break; }
      // Particulas em cima nao sao teto: a agua sobe, e elas sobem com ela.
      if (!this.passes(id)) break;
    }
    this.ceil[s] = Math.max(y, start + 1);
  }

  /** Esquece a coluna. A agua fica nos voxels, sem dono. */
  private release(s: number): void {
    if (!this.alive[s]) return;
    this.paint(s);
    const x = this.sx[s], z = this.sz[s];
    if (this.vol[s] > this.written[s]) this.extra.push(x, this.floor[s], z, this.vol[s] - this.written[s]);
    for (let y = this.floor[s], n = Math.ceil(this.written[s] / FULL); n > 0; n--, y++) {
      if (this.read(x, y, z) !== CLOSED && this.owner() === s + 1) { this.own(this.brick!, this.i, 0); this.host.stopped(this.brick!, this.i); }
    }
    for (const l of [...this.adj[s]]) {
      // A vizinha perdeu a ligacao com esta agua, e precisa procura-la de novo.
      const other = this.la[l] === s ? this.lb[l] : this.la[l];
      if (other >= 0) { this.isOpen[other] = 0; this.from[other] = -FULL; }
      this.unlink(l);
    }
    this.alive[s] = 0;
    this.live--;
    this.freeShafts.push(s);
    const key = columnKey(x, z), list = this.at.get(key)!;
    list.splice(list.indexOf(s), 1);
    if (list.length === 0) this.at.delete(key);
  }

  /** Leva o volume da coluna aos voxels dela. */
  private paint(s: number): void {
    const x = this.sx[s], z = this.sz[s], base = this.floor[s];
    let y = base + Math.floor(Math.min(this.vol[s], this.written[s]) / FULL);
    for (; y < base + Math.ceil(Math.max(this.vol[s], this.written[s]) / FULL); y++) {
      let id = this.read(x, y, z);
      const owned = id === this.fluid ? this.owner() : 0;
      if (id === CLOSED || !this.passes(id)) {
        // O brick de cima saiu, ou ha um teto novo: o que nao cabe fica na conta da coluna e escoa por baixo.
        this.written[s] = Math.min(this.vol[s], (y - base) * FULL);
        if (id === CLOSED) this.want(x, y, z, s);
        this.ceil[s] = Math.max(base + 1, y);
        return;
      }
      let level = Math.max(0, Math.min(FULL, this.vol[s] - (y - base) * FULL));
      const owner = owned;
      if (level > 0 && owner > 0 && owner !== s + 1) { this.swallow(s, owner - 1); id = this.read(x, y, z); level = Math.max(0, Math.min(FULL, this.vol[s] - (y - base) * FULL)); }
      // Subiu ate uma porcao que caia, ou ate agua parada: agora e tudo dela.
      if (level > 0 && id === this.fluid && owner !== s + 1) {
        this.vol[s] += this.brick!.levels[this.i];
        if (owner < 0) this.forgetDrop(-owner - 1);
        level = Math.min(FULL, this.vol[s] - (y - base) * FULL);
      }
      if (level === 0 && owner !== s + 1) continue;
      this.put(level, level > 0 ? s + 1 : 0);
    }
    this.written[s] = this.vol[s];
  }

  /** Junta a `s` a coluna que esta logo em cima. A agua dela fica nos voxels, para `paint` recolher. */
  private swallow(s: number, other: number): void {
    // Os voxels dela podem mostrar mais do que ela tem: antes, em dia.
    if (this.vol[other] < this.written[other]) this.paint(other);
    this.vol[s] += this.vol[other] - this.written[other];
    this.vol[other] = this.written[other];
    this.release(other);
  }

  // --- Ligacoes ---------------------------------------------------------------

  private link(a: number, b: number, lo: number, hi: number, side: number): void {
    const l = this.freeLinks.pop() ?? this.links++;
    if (l >= this.la.length) {
      const n = Math.max(2048, this.la.length * 2);
      const i32 = (v: Int32Array) => { const w = new Int32Array(n); w.set(v); return w; };
      const f64 = (v: Float64Array) => { const w = new Float64Array(n); w.set(v); return w; };
      this.la = i32(this.la); this.lb = i32(this.lb); this.lo = i32(this.lo); this.hi = i32(this.hi);
      const w = new Int8Array(n); w.set(this.side); this.side = w;
      this.lv = f64(this.lv); this.flux = i32(this.flux); this.owed = f64(this.owed); this.deep = f64(this.deep);
    }
    this.la[l] = a; this.lb[l] = b; this.lo[l] = lo; this.hi[l] = hi; this.side[l] = side;
    this.flux[l] = this.owed[l] = this.deep[l] = 0;
    // So no seco: entre duas aguas a velocidade vem da altura delas, e copia-la criaria movimento.
    this.lv[l] = b < 0 || this.vol[b] > FULL ? 0 : this.carry(a, side);
    this.adj[a].push(l);
    if (b >= 0) this.adj[b].push(l);
    this.linkCount++;
  }

  /** A frente da onda segue com a velocidade de quem a trouxe. */
  private carry(a: number, side: number): number {
    const [x, z] = SIDES[side];
    for (const l of this.adj[a]) {
      const [lx, lz] = SIDES[this.side[l]], along = lx * x + lz * z;
      if (this.lb[l] >= 0 && along !== 0 && (this.lb[l] === a) === (along > 0)) return Math.max(0, this.lv[l] * along) * 0.95;
    }
    return 0;
  }

  private unlink(l: number): void {
    const a = this.la[l], b = this.lb[l];
    if (a < 0) return;
    this.adj[a].splice(this.adj[a].indexOf(l), 1);
    if (b >= 0) this.adj[b].splice(this.adj[b].indexOf(l), 1);
    this.la[l] = -1;
    this.flux[l] = 0;
    this.linkCount--;
    this.freeLinks.push(l);
  }

  /** Olha os quatro lados da coluna, do voxel `first` ate o topo da agua, e liga o que estiver aberto. */
  private look(s: number, first: number): void {
    const last = this.floor[s] + Math.max(0, Math.ceil(this.vol[s] / FULL) - 1);
    let speed = 0;
    for (const l of this.adj[s]) speed = Math.max(speed, Math.abs(this.lv[l]));
    for (let n = 0; n < 4; n++) {
      const x = this.sx[s] + SIDES[n][0], z = this.sz[s] + SIDES[n][1];
      let before = first > this.floor[s] && this.free(x, first - 1, z, false, -1);
      for (let y = first; y <= last; y++) {
        const strong = speed > this.tears || last - y >= TEARS_DEPTH, open = this.free(x, y, z, strong, s);
        if (open && !before) {
          const b = this.beside(x, y, z);
          // Poco cheio de particulas: por elas a agua ja esta apoiada.
          if (b === BUSY) { this.host.later(this.sx[s], this.floor[s], this.sz[s]); before = open; continue; }
          if (b < 0) { if (!this.adj[s].some((l) => this.lb[l] < 0 && this.side[l] === n && this.lo[l] === y)) this.link(s, -1, y, y + HEADROOM, n); }
          else if (b !== s && !this.adj[s].some((l) => this.la[l] === b || this.lb[l] === b)) this.link(s, b, Math.max(this.floor[s], this.floor[b]), 0, n);
        }
        before = open;
      }
    }
    this.seen[s] = last;
    this.isOpen[s] = 1;
    this.from[s] = this.vol[s];
  }

  /** A agua desta coluna baixou: a das vizinhas que ficou mais alta, e dormia, pode ter para onde ir. */
  private wakeAbove(s: number, last: number): void {
    for (const [dx, dz] of SIDES) for (let y = last + 1; y <= this.seen[s]; y++) {
      if (this.read(this.sx[s] + dx, y, this.sz[s] + dz) === this.fluid && this.owner() === 0) this.adopt(this.sx[s] + dx, y, this.sz[s] + dz);
    }
    this.seen[s] = last;
  }

  private free(x: number, y: number, z: number, strong: boolean, s: number): boolean {
    const id = this.read(x, y, z);
    if (id === CLOSED) { if (s >= 0) this.want(x, y, z, s); return false; }
    // Uma agua por lugar: as duas contas juntas no mesmo poco se empurrariam sem parar.
    if (id === BUSY || (this.brick!.show !== null && this.host.stirred(this.brick!))) {
      if (s >= 0) this.host.later(this.sx[s], this.floor[s], this.sz[s]);
      return false;
    }
    if (this.passes(id)) return true;
    if (!strong || !this.host.plant(id)) return false;
    const b = this.brick!, i = this.i;
    b.ids[i] = AIR;
    b.levels[i] = 0;
    this.host.uprooted(b, i);
    this.host.moved(b, i);
    return true;
  }

  /** A coluna que recebe a agua que passa por esta celula. -1: ela cai no ar. */
  private beside(x: number, y: number, z: number): number {
    for (let d = 0; ; d++) {
      const id = this.read(x, y - d, z);
      if (id === this.fluid) {
        const o = this.owner();
        if (o > 0) return o - 1;
        if (o === 0) return this.under(x, y - d, z);
      }
      const below = this.read(x, y - d - 1, z);
      if (below === CLOSED) { const s = this.shaft(x, y - d, z); this.want(x, y - d - 1, z, s); return s; }
      if (below === BUSY) return BUSY;
      if (!this.passes(below)) return this.shaft(x, y - d, z);
      if (d >= STEP && below !== this.fluid) return -1;
      if (d >= STEP + 1) { const o = this.owner(); return o > 0 ? o - 1 : o === 0 ? this.under(x, y - d - 1, z) : -1; }
    }
  }

  /** A coluna da agua sem dono nesta celula. -1 se ela nao tem apoio. */
  private under(x: number, y: number, z: number): number {
    for (;; y--) {
      const id = this.read(x, y - 1, z);
      if (id === this.fluid) {
        const o = this.owner();
        if (o === 0) continue;
        if (o < 0) return -1;
        // Agua solta em cima de uma coluna: `paint` a recolhe.
        const s = o - 1;
        this.gather(s, x, y, z);
        return s;
      }
      if (id === BUSY) return BUSY;
      if (id !== CLOSED && this.passes(id)) return -1;
      const s = this.shaft(x, y, z);
      if (id === CLOSED) this.want(x, y - 1, z, s);
      return s;
    }
  }

  private gather(s: number, x: number, y: number, z: number): void {
    let sum = 0;
    for (; this.read(x, y, z) === this.fluid && this.owner() === 0; y++) { sum += this.brick!.levels[this.i]; this.put(0, 0); }
    this.vol[s] += sum;
  }

  /** Agua que nao coube nos voxels quando a coluna dela acabou: volta para a primeira que houver ali. */
  private readonly extra: number[] = [];

  public spare(x: number, y: number, z: number, level: number): void {
    this.extra.push(x, y, z, level);
  }

  private giveBack(): void {
    const { extra } = this;
    for (let e = extra.length - 4; e >= 0; e -= 4) {
      const [x, y, z] = [extra[e], extra[e + 1], extra[e + 2]];
      const id = this.read(x, y, z);
      if (id === AIR) {
        // Cai dali, um voxel por passo.
        const level = Math.min(FULL, extra[e + 3]);
        this.drop(x, y, z, level, 0, 0, 0, 0.5, 0.5);
        extra[e + 3] -= level;
      } else if (id === this.fluid && this.owner() > 0) {
        this.vol[this.owner() - 1] += extra[e + 3];
        extra[e + 3] = 0;
      } else if (id === this.fluid && this.owner() === 0) {
        // Agua parada: enche o que falta nela, e o resto sobe.
        const level = this.brick!.levels[this.i], more = Math.min(FULL - level, extra[e + 3]);
        if (more > 0) { this.put(level + more, 0); extra[e + 3] -= more; this.adopt(x, y, z); } else this.seep(e);
      } else if (id !== CLOSED && this.host.swept(this.brick!, this.i, extra[e + 3])) {
        extra[e + 3] = 0;
      } else if (id !== this.fluid && id !== CLOSED) this.seep(e);
      if (extra[e + 3] === 0) extra.splice(e, 4);
    }
  }

  private chance = 1;

  /** Nao coube aqui: sobe, ou anda sob o teto ate achar por onde. */
  private seep(e: number): void {
    const { extra } = this, x = extra[e], y = extra[e + 1], z = extra[e + 2];
    if (this.passes(this.read(x, y + 1, z))) { extra[e + 1]++; return; }
    this.chance = Math.imul(this.chance, 1664525) + 1013904223 >>> 0;
    for (let n = 0; n < 4; n++) {
      const [sx, sz] = SIDES[(n + (this.chance >>> 28)) & 3];
      if (this.passes(this.read(x + sx, y, z + sz))) { extra[e] += sx; extra[e + 2] += sz; return; }
    }
    if (this.read(x, y + 1, z) !== CLOSED) extra[e + 1]++;
  }

  private takeIn(): void {
    const { queue, undermined } = this;
    for (let q = 0; q < undermined.length; q += 3) {
      const [x, y, z] = [undermined[q], undermined[q + 1], undermined[q + 2]], s = this.at.get(columnKey(x, z))?.find((c) => this.floor[c] === y);
      if (s === undefined || !this.floats(s)) continue;
      this.release(s);
      queue.push(x, y, z);
    }
    undermined.length = 0;
    for (let q = 0; q < queue.length; q += 3) {
      const x = queue[q], z = queue[q + 2];
      let y = queue[q + 1];
      if (this.read(x, y, z) !== this.fluid || this.owner() < 0) continue;
      const o = this.owner(), s = o > 0 ? o - 1 : this.under(x, y, z);
      if (s === BUSY) { this.host.later(x, y, z); continue; }
      if (s >= 0) { this.isOpen[s] = 0; this.from[s] = -FULL; continue; }
      // Sem apoio: tudo o que esta junto aqui cai.
      while (this.read(x, y - 1, z) === this.fluid && this.owner() === 0) y--;
      for (; this.read(x, y, z) === this.fluid && this.owner() === 0; y++) this.drop(x, y, z, this.brick!.levels[this.i], 0, 0, 0, 0.5, 0.5);
    }
    queue.length = 0;
    if (this.extra.length > 0) this.giveBack();
  }

  // --- Porcoes no ar ----------------------------------------------------------

  private drop(x: number, y: number, z: number, level: number, vx: number, vy: number, vz: number, ox: number, oz: number): void {
    if (this.read(x, y, z) !== CLOSED) {
      // A celula ainda pode ter esta mesma agua, sem dono: ela sai daqui antes.
      const had = this.brick!.ids[this.i] === this.fluid ? this.brick!.levels[this.i] : 0;
      if (had === 0 || had === level) {
        if (had > 0) this.put(0, 0);
        if (this.host.launch(x, y, z, level, vx, vy, vz)) return;
      }
    }
    const d = this.freeDrops.pop() ?? this.drops++;
    if (d >= this.dx.length) {
      const n = Math.max(1024, this.dx.length * 2);
      const i32 = (v: Int32Array) => { const w = new Int32Array(n); w.set(v); return w; };
      const f64 = (v: Float64Array) => { const w = new Float64Array(n * 3); w.set(v); return w; };
      this.dx = i32(this.dx); this.dy = i32(this.dy); this.dz = i32(this.dz);
      this.dv = f64(this.dv); this.doff = f64(this.doff);
      const w = new Uint8Array(n); w.set(this.dvol); this.dvol = w;
    }
    this.dropCount++;
    this.dx[d] = x; this.dy[d] = y; this.dz[d] = z; this.dvol[d] = level;
    this.dv[d * 3] = vx; this.dv[d * 3 + 1] = vy; this.dv[d * 3 + 2] = vz;
    this.doff[d * 3] = ox; this.doff[d * 3 + 1] = 0.5; this.doff[d * 3 + 2] = oz;
    this.read(x, y, z);
    this.put(level, -d - 1);
  }

  private forgetDrop(d: number): void {
    this.dvol[d] = 0;
    this.dropCount--;
    this.freeDrops.push(d);
  }

  /** A porcao vira agua sem dono onde esta. */
  private settleDrop(d: number): void {
    if (this.read(this.dx[d], this.dy[d], this.dz[d]) !== CLOSED) this.own(this.brick!, this.i, 0);
    this.forgetDrop(d);
  }

  private order = new Int32Array(0);

  private fall(): void {
    if (this.dropCount === 0) { this.drops = 0; this.freeDrops.length = 0; return; }
    // De baixo para cima: quem cai acha livre o lugar de quem ia na frente.
    let low = Infinity, high = -Infinity;
    for (let d = 0; d < this.drops; d++) if (this.dvol[d]) { if (this.dy[d] < low) low = this.dy[d]; if (this.dy[d] > high) high = this.dy[d]; }
    const starts = new Int32Array(high - low + 2);
    for (let d = 0; d < this.drops; d++) if (this.dvol[d]) starts[this.dy[d] - low + 1]++;
    for (let y = 1; y < starts.length; y++) starts[y] += starts[y - 1];
    const count = this.dropCount;
    if (this.order.length < count) this.order = new Int32Array(Math.ceil(count * 1.5));
    for (let d = 0; d < this.drops; d++) if (this.dvol[d]) this.order[starts[this.dy[d] - low]++] = d;
    for (let e = 0; e < count; e++) if (this.dvol[this.order[e]]) this.fly(this.order[e]);
  }

  private fly(d: number): void {
    const k = d * 3, { dv, doff } = this, p = [this.dx[d], this.dy[d], this.dz[d]];
    dv[k + 1] = Math.max(-MAX_SPEED, dv[k + 1] - this.gravity);
    const o = [doff[k] + dv[k], doff[k + 1] + dv[k + 1], doff[k + 2] + dv[k + 2]];
    const x0 = p[0], y0 = p[1], z0 = p[2], level = this.dvol[d];
    for (let guard = 0; guard < 24; guard++) {
      let axis = -1, most = 0;
      for (let a = 0; a < 3; a++) { const over = o[a] < 0 ? -o[a] : o[a] >= 1 ? o[a] - 1 + 1e-9 : 0; if (over > most) { most = over; axis = a; } }
      if (axis < 0) break;
      const way = o[axis] < 0 ? -1 : 1, q = [p[0], p[1], p[2]];
      q[axis] += way;
      const id = this.read(q[0], q[1], q[2]);
      let free = id === AIR || (id !== CLOSED && id !== this.fluid && this.passes(id));
      if (id === CLOSED) this.want(q[0], q[1], q[2], -1);
      else if (id === this.fluid) {
        const own = this.owner();
        // Outra porcao na frente: seguem com a mesma velocidade.
        if (own < 0) {
          const m = (-own - 1) * 3 + axis, mean = (dv[k + axis] + dv[m]) / 2;
          if ((dv[k + axis] - dv[m]) * way > 0) dv[k + axis] = dv[m] = mean;
        } else {
          const s = own > 0 ? own - 1 : this.under(q[0], q[1], q[2]);
          if (s >= 0 && this.join(d, s, x0, y0, z0)) return;
        }
      } else if (!free && this.host.plant(id) && Math.abs(dv[k + axis]) > this.tears) free = this.free(q[0], q[1], q[2], true, -1);
      else if (!free) {
        const to = this.brick!, j = this.i;
        this.read(x0, y0, z0);
        if (axis === 1 && this.host.drains(this.brick!, this.i, to, j)) { this.own(this.brick!, this.i, 0); this.forgetDrop(d); return; }
      }
      if (free) {
        p[axis] += way;
        o[axis] -= way;
        continue;
      }
      if (axis === 1 && way < 0 && id !== this.fluid && id !== CLOSED) {
        // Chao: a coluna comeca aqui. A celula de agora ainda pode ser a de partida.
        this.read(x0, y0, z0);
        this.put(0, 0);
        const s = this.shaft(p[0], p[1], p[2]);
        this.vol[s] += level;
        this.push(s, d, level);
        this.forgetDrop(d);
        return;
      }
      if (id !== this.fluid) dv[k + axis] = 0;
      o[axis] = way < 0 ? 0 : 0.999;
    }
    doff[k] = Math.min(0.999, Math.max(0, o[0])); doff[k + 1] = Math.min(0.999, Math.max(0, o[1])); doff[k + 2] = Math.min(0.999, Math.max(0, o[2]));
    if (p[0] === x0 && p[1] === y0 && p[2] === z0) return;
    this.read(x0, y0, z0);
    this.put(0, 0);
    this.read(p[0], p[1], p[2]);
    this.put(level, -d - 1);
    this.dx[d] = p[0]; this.dy[d] = p[1]; this.dz[d] = p[2];
  }

  /** A porcao entra na agua de uma coluna, se couber. */
  private join(d: number, s: number, x: number, y: number, z: number): boolean {
    const level = this.dvol[d];
    if (this.vol[s] + level > (this.ceil[s] - this.floor[s]) * FULL) return false;
    this.read(x, y, z);
    this.put(0, 0);
    this.vol[s] += level;
    this.push(s, d, level);
    this.forgetDrop(d);
    return true;
  }

  /** O que pousa empurra a agua para onde ia. */
  private push(s: number, d: number, level: number): void {
    const k = d * 3, share = level / Math.max(FULL, this.vol[s]);
    if (!this.isOpen[s]) this.from[s] = -FULL;
    for (const l of this.adj[s]) {
      const [x, z] = SIDES[this.side[l]], want = this.dv[k] * x + this.dv[k + 2] * z;
      this.lv[l] += (want - this.lv[l]) * share * 0.5;
    }
  }

  // --- Escoamento -------------------------------------------------------------

  private readonly front: number[] = [];

  /** Anda `time` passos, em `subs` partes. */
  private flow(time: number, subs: number, first = 0): void {
    const dt = time / subs, { gravity, la, lb, lo, hi, lv, flux, deep, floor, ceil, vol, head, top, leaving, coming, slick } = this;
    // Em agua funda a onda correria mais de uma coluna por subpasso: ali ela anda no limite.
    const deepest = 0.35 / (gravity * dt * dt), fastest = 0.9 / dt, pull = gravity * dt;
    let { links } = this;
    for (let l = 0; l < links; l++) if (la[l] >= 0 && lb[l] >= 0) hi[l] = Math.min(ceil[la[l]], ceil[lb[l]]);
    for (let n = first; n < subs; n++) {
      for (let s = 0; s < this.size; s++) { top[s] = floor[s] + vol[s] / FULL; leaving[s] = coming[s] = 0; }
      for (let l = 0; l < links; l++) {
        const a = la[l], b = lb[l];
        if (a < 0 || b < 0) continue;
        flux[l] = 0;
        const base = lo[l], ha = top[a], hb = top[b], ta = ha > base ? ha : base, tb = hb > base ? hb : base, high = ta > tb ? ta : tb, d = (high < hi[l] ? high : hi[l]) - base;
        if (d <= 0) { lv[l] = deep[l] = 0; continue; }
        const push = ta + head[a] - tb - head[b];
        let v = (lv[l] + (d > deepest ? deepest / d : 1) * push * pull) * (1 - (0.02 + 0.3 / (1 + d * d)) * dt);
        // Nunca mais rapida que a onda que a leva.
        const most = 1.96 * gravity * (d + (push < 0 ? -push : push));
        if (v * v > most) v = v < 0 ? -Math.sqrt(most) : Math.sqrt(most);
        lv[l] = v > fastest ? fastest : v < -fastest ? -fastest : v;
        deep[l] = d;
      }
      this.squeeze(dt);
      const units = dt * FULL;
      for (let l = 0; l < links; l++) {
        const v = lv[l];
        if (v === 0) continue;
        const a = la[l], b = lb[l];
        if (a < 0 || b < 0) continue;
        const base = lo[l], src = v > 0 ? a : b, dst = v > 0 ? b : a, high = top[src], up = (high < hi[l] ? high : hi[l]) - base;
        if (up <= 0 || (up < FILM && slick[src] === 0 && top[dst] >= base - 0.5 && vol[dst] < FILM * FULL)) { lv[l] = 0; continue; }
        const f = (v * up * units) | 0, size = f < 0 ? -f : f;
        flux[l] = f;
        leaving[src] += size;
        coming[dst] += size;
      }
      // Nunca sai mais agua do que ha, e nunca entra mais do que cabe.
      for (let s = 0; s < this.size; s++) {
        const has = vol[s], out = leaving[s], came = coming[s], room = (ceil[s] - floor[s]) * FULL - has;
        leaving[s] = out > has ? has / out : 1;
        coming[s] = came <= room ? 1 : came > room + out * leaving[s] ? Math.max(0, room + out * leaving[s]) / came : 1;
      }
      for (let l = 0; l < links; l++) {
        const f = flux[l];
        if (f === 0) continue;
        const a = la[l], b = lb[l], fit = f > 0 ? coming[b] : coming[a], g = flux[l] = (f * (f > 0 ? leaving[a] : leaving[b]) * fit) | 0;
        if (fit < 1) lv[l] *= 0.5 + 0.5 * fit;
        vol[a] -= g;
        vol[b] += g;
      }
      // A frente da onda abre caminho no mesmo passo: uma coluna por passo seria devagar demais.
      for (let s = 0, end = this.size; s < end; s++) if (this.isOpen[s] === 0 && this.alive[s] && vol[s] > 0 && Math.abs(vol[s] - this.from[s]) >= STIR) this.front.push(s);
      if (this.front.length > 0) {
        for (const s of this.front) this.look(s, floor[s]);
        this.front.length = 0;
        // As listas podem ter crescido: o resto do passo continua com as novas.
        if (lv !== this.lv || vol !== this.vol) { this.flow(time, subs, n + 1); return; }
        links = this.links;
        for (let l = 0; l < links; l++) if (la[l] >= 0 && lb[l] >= 0) hi[l] = Math.min(ceil[la[l]], ceil[lb[l]]);
      }
    }
  }

  /**
   * Colunas cheias ate o teto: a pressao delas sobe ate nao entrar mais do que sai. So empurra, nunca
   * puxa, e parte da do subpasso anterior, entao poucas varreduras bastam.
   */
  private squeeze(dt: number): void {
    const { ceil, floor, vol, head, lv, deep, la, lb, tight } = this, lift = this.gravity * dt;
    tight.length = 0;
    for (let s = 0; s < this.size; s++) if (this.alive[s] === 1 && (head[s] > 0 || (ceil[s] - floor[s]) * FULL - vol[s] < 2 * FULL)) tight.push(s);
    if (tight.length === 0) return;
    for (let n = 0; n < 12; n++) for (let e = 0; e < tight.length; e++) {
      const s = tight[n & 1 ? tight.length - 1 - e : e];
      let net = 0, wide = 0;
      for (const l of this.adj[s]) if (lb[l] >= 0 && deep[l] > 0) { net += (lb[l] === s ? lv[l] : -lv[l]) * deep[l]; wide += deep[l]; }
      if (wide === 0) { head[s] = 0; continue; }
      const room = (ceil[s] - floor[s]) - vol[s] / FULL, before = head[s] * lift;
      const after = Math.max(0, before + 1.5 * (net - room / dt) / wide), d = after - before;
      if (d === 0) continue;
      head[s] = after / lift;
      for (const l of this.adj[s]) if (lb[l] >= 0 && deep[l] > 0) lv[l] += lb[l] === s ? -d : d;
    }
  }
  private readonly tight: number[] = [];

  /** A agua que passa de um degrau sai no ar, com a velocidade que tem. */
  private spill(): void {
    for (let l = 0; l < this.links; l++) {
      const a = this.la[l];
      if (a < 0 || this.lb[l] >= 0) continue;
      const base = this.lo[l], depth = this.floor[a] + this.vol[a] / FULL - base;
      if (depth <= (this.slick[a] ? 0 : FILM)) { this.lv[l] = this.owed[l] = 0; continue; }
      const v = this.lv[l] = Math.min(this.lv[l] + this.gravity * 0.5 * Math.min(depth, 2), 1.2 * Math.sqrt(this.gravity * depth), MAX_SPEED);
      this.owed[l] = Math.min(this.owed[l] + v * depth, 3 * Math.ceil(depth));
      const [sx, sz] = SIDES[this.side[l]], high = Math.ceil(depth);
      for (let r = 1; r <= Math.min(3, Math.ceil(v)); r++) for (let h = 0; h < high; h++) {
        const left = this.vol[a] - (base - this.floor[a]) * FULL, level = Math.min(FULL, left);
        if (level <= 0 || this.owed[l] < level / FULL) { r = 4; break; }
        const x = this.sx[a] + sx * r, z = this.sz[a] + sz * r;
        if (r > 1 && !this.passes(this.read(this.sx[a] + sx * (r - 1), base + h, this.sz[a] + sz * (r - 1)))) continue;
        if (this.read(x, base + h, z) !== AIR) continue;
        this.vol[a] -= level;
        this.owed[l] -= level / FULL;
        this.drop(x, base + h, z, level, sx * v, 0, sz * v, 0.5, 0.5);
      }
    }
  }

  // --- Passo ------------------------------------------------------------------

  /** `span`: por quantos passos este vale, quando houve atraso. */
  public step(span = 1): void {
    this.tick++;
    if (this.fluid < 0) { this.queue.length = this.undermined.length = 0; return; }
    this.bx = NaN;
    this.takeIn();
    // Muita agua: partes maiores (com voxel grande a onda cruza menos deles por passo), e maiores ainda se ja houve atraso.
    const many = this.gravity > 0.25 ? 40000 : 15000, wide = this.linkCount > many, subs = this.linkCount > 3 * many ? 3 : wide ? 4 : 6;
    if (wide && span > 1) this.flow(span, Math.ceil(subs * span * 0.6));
    for (let n = 0; n < span; n++) {
      this.fall();
      if (!wide || span === 1) this.flow(1, subs);
      this.spill();
    }
    this.rush();
    const every = this.tick % CALM_EVERY === 0;
    for (let s = 0; s < this.size; s++) {
      if (!this.alive[s]) continue;
      const change = this.vol[s] - this.written[s];
      if (change >= REPAINT || change <= -REPAINT || (change !== 0 && this.vol[s] === 0)) this.paint(s);
      if (!this.isOpen[s]) {
        if (this.vol[s] > 0 && Math.abs(this.vol[s] - this.from[s]) >= STIR) this.look(s, this.floor[s]);
      } else {
        const last = this.floor[s] + Math.ceil(this.vol[s] / FULL) - 1;
        if (last < this.seen[s] - 1) this.wakeAbove(s, last);
        if (last > this.seen[s]) this.look(s, Math.max(this.floor[s], this.seen[s] + 1 - TEARS_DEPTH));
        if (last + 4 > this.ceil[s] && (this.tick + s) % 4 === 0) this.roof(s);
      }
    }
    if (this.tick % 4 === 0) this.refill();
    if (every) this.rest();
    this.ahead();
  }

  /** Agua funda que correu demais para uma coluna: vira particulas, com a velocidade que tem. */
  private rush(): void {
    const fast = RUSH_SPEED * (1 + 3 * this.host.tired()) * this.tears / TEARS_SPEED;
    for (let l = 0; l < this.links; l++) {
      const a = this.la[l], b = this.lb[l], v = Math.abs(this.lv[l]);
      if (a < 0 || b < 0 || this.deep[l] < RUSH_DEPTH || v < fast * RUSH_PUSH) continue;
      const steep = Math.abs(this.floor[a] + this.vol[a] / FULL - this.floor[b] - this.vol[b] / FULL) >= RUSH_STEP;
      if (v < fast && !steep) continue;
      this.burst(this.lv[l] > 0 ? a : b);
    }
  }

  private burst(s: number): void {
    let vx = 0, vz = 0, nx = 0, nz = 0;
    for (const l of this.adj[s]) {
      if (this.lb[l] < 0) continue;
      const [x, z] = SIDES[this.side[l]];
      vx += this.lv[l] * x; vz += this.lv[l] * z; nx += Math.abs(x); nz += Math.abs(z);
    }
    vx /= Math.max(1, nx); vz /= Math.max(1, nz);
    const x = this.sx[s], z = this.sz[s], floor = this.floor[s];
    this.release(s);
    for (let y = floor; this.read(x, y, z) === this.fluid && this.owner() === 0; y++) {
      const level = this.brick!.levels[this.i];
      this.put(0, 0);
      if (this.host.launch(x, y, z, level, vx, 0, vz)) continue;
      this.read(x, y, z);
      this.put(level, 0);
      this.adopt(x, floor, z);
      return;
    }
  }

  /** Solta a coluna que tem esta celula, se houver: outra coisa vai levar a agua dela. */
  public yieldCell(brick: ColumnBrick, i: number): void {
    const o = brick.own ? brick.own[i] : 0;
    if (o > 0) this.release(o - 1); else if (o < 0) this.settleDrop(-o - 1);
  }

  /** Degrau que encheu: a queda dali vira ligacao com a coluna de baixo. */
  private refill(): void {
    for (let l = 0; l < this.links; l++) {
      const a = this.la[l];
      if (a < 0 || this.lb[l] >= 0) continue;
      const [sx, sz] = SIDES[this.side[l]], x = this.sx[a] + sx, z = this.sz[a] + sz, y = this.lo[l];
      let wet = false;
      for (let d = 0; d <= STEP && !wet; d++) wet = this.read(x, y - d, z) === this.fluid && this.owner() > 0;
      if (!wet) continue;
      const b = this.owner() - 1;
      this.unlink(l);
      if (!this.adj[a].some((m) => this.la[m] === b || this.lb[m] === b)) this.link(a, b, Math.max(this.floor[a], this.floor[b]), 0, this.indexOfSide(sx, sz));
    }
  }

  private indexOfSide(x: number, z: number): number {
    return x === 1 ? 0 : x === -1 ? 1 : z === 1 ? 2 : 3;
  }

  /** O que parou sai da conta: as ligacoes entre colunas paradas, e depois as colunas. */
  private rest(): void {
    const calm = new Uint8Array(this.size);
    for (let s = 0; s < this.size; s++) {
      if (!this.alive[s]) continue;
      calm[s] = Math.abs(this.vol[s] - this.mark[s]) < CALM ? 1 : 0;
      this.mark[s] = this.vol[s];
      if (!calm[s]) continue;
      // Parada, ela fica em dia nos voxels mesmo que as vizinhas ainda andem.
      if (this.vol[s] !== this.written[s]) this.paint(s);
      for (const l of this.adj[s]) if (Math.abs(this.flux[l]) > 6 || this.owed[l] > 0.5) { calm[s] = 0; break; }
    }
    for (let l = 0; l < this.links; l++) {
      const a = this.la[l], b = this.lb[l];
      if (a < 0 || !calm[a] || (b >= 0 && !calm[b])) continue;
      for (const s of b < 0 ? [a] : [a, b]) if (this.isOpen[s]) { this.isOpen[s] = 0; this.from[s] = this.vol[s]; }
      this.unlink(l);
    }
    for (let s = 0; s < this.size; s++) if (this.alive[s] && calm[s] && this.adj[s].length === 0) this.release(s);
  }

  /** Pede cedo os bricks em volta da agua que se mexe: a resposta demora alguns passos. */
  private ahead(): void {
    const fetch = (x: number, y: number, z: number) => {
      if (this.read(x, y, z) === CLOSED) return;
      const b = this.brick!;
      if (b.fetched) return;
      b.fetched = true;
      for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!this.host.brickAt(b.bx + dx, b.by + dy, b.bz + dz)) this.host.need(b.bx + dx, b.by + dy, b.bz + dz);
      }
      if (!this.host.brickAt(b.bx, b.by - 2, b.bz)) this.host.need(b.bx, b.by - 2, b.bz);
    };
    for (let d = 0; d < this.drops; d++) if (this.dvol[d]) fetch(this.dx[d], this.dy[d], this.dz[d]);
    for (let s = this.tick & 3; s < this.size; s += 4) if (this.alive[s] && this.isOpen[s]) fetch(this.sx[s], this.floor[s] + Math.floor(Math.max(0, this.vol[s] - 1) / FULL), this.sz[s]);
    // A frente rapida cruza um brick antes de a resposta chegar: pede o seguinte tambem.
    for (let l = this.tick & 3; l < this.links; l += 4) {
      const v = this.lv[l], a = this.la[l];
      if (a < 0 || (v < 1 && v > -1)) continue;
      const [x, z] = SIDES[this.side[l]], way = v > 0 ? 16 : -16, bx = (this.sx[a] + x * way) >> 3, bz = (this.sz[a] + z * way) >> 3, by = this.lo[l] >> 3;
      for (let y = by - 1; y <= by; y++) if (!this.host.brickAt(bx, y, bz)) this.host.need(bx, y, bz);
    }
  }
}
