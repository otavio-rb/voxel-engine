import { AIR } from '../blocks/BlockRegistry';
import type { ColumnBrick } from './FluidColumns';
import { MPM_WASM } from './mpm/mpmWasm';

const FULL = 255;
/** Numeros por particula na memoria do modulo: ver `P` em mpm.c. */
const STRIDE = 20;
const X = 0, Y = 1, Z = 2, MASS = 3, VX = 4, VY = 5, VZ = 6, RHO = 7, UNITS = 11, CALM = 15;
/** Velocidade do som, em m/s. Menor custa menos partes por passo, e deixa a agua funda encolher. */
const SOUND = 12;
/** Quanto a onda de som anda por parte, em celulas da grade. Acima de 0.45 a conta explode. */
const COURANT = 0.38;
/** O que cada parte tira da velocidade junto ao chao e as paredes: sem isso a agua parada ferve. */
const WALL_DRAG = 0.8;
/** Em m/s, a velocidade em que esse atrito ja caiu pela metade. */
const WALL_SLOW = 0.35;
/** Aspereza do chao, por metro: uma lamina rapida perde a velocidade em poucos metros. */
const ROUGH = 0.8;
/** Quanto a marola, abaixo de uns 0.7 m/s, perde de velocidade por segundo. */
const STILL = 1;
/** Ate quanto do passo, em ms, a conta pode tomar. O numero de particulas se ajusta a isto. */
const BUDGET_MS = 24;
/** Custo de um passo comum, em ms, a partir do qual recuperar atraso so atrasaria mais. */
const LATE_MS = 34;
const MIN_PARTICLES = 6000;
/** Em m/s: abaixo de `REST` a particula conta como parada; acima de `STIRS` ela acorda a agua ao lado. */
const REST = 0.25;
const STIRS = 0.8;
/** A mesma conta de mpm.c: densidade que vale 1 quando a agua enche a celula. */
const DENSE = 0.1328;
/** Passos parada ate virar voxel de novo. */
const CALM_STEPS = 12;
/** Em m/s, a partir da qual a agua cheia arranca uma planta. */
const TEARS = 2.5;
/** Segundos sem agito novo ate a agua toda voltar a ser voxel. */
const TIRES = 1.6;
/** Em m/s: enquanto uma parte da agua anda assim, o agito e novo. */
const LIVELY = 1.5;
/** Voxels de agua parada acordados por passo, no maximo. */
const MAX_WOKEN = 9000;

interface Solver {
  memory: { buffer: ArrayBuffer };
  particles(): number; cells(): number; blocks(): number; capacity(): number;
  reset(): void; block(x: number, y: number, z: number): number; prepare(): void; reorder(n: number): void;
  run(n: number, parts: number, dt: number, gravity: number, sound2: number, drag: number, slow: number, rough: number, still: number, fastest: number): void;
}

export interface ParticleBrick extends ColumnBrick {
  /** Agua das particulas em cada celula, por cima do que o brick guarda. So existe onde elas estao. */
  show: Uint8Array | null;
  /** O que e parede para as particulas, e se ha agua parada aqui. `null`: mudou, e precisa ser refeito. */
  hard: Uint8Array | null;
  wet: boolean;
}

export interface ParticleHost {
  brickAt(bx: number, by: number, bz: number): ParticleBrick | null;
  need(bx: number, by: number, bz: number): void;
  /** 0: a particula passa. 1: parede. */
  blocked(id: number): boolean;
  plant(id: number): boolean;
  tear(brick: ParticleBrick, i: number): void;
  /** Poe em dia a agua desta celula, e a tira da coluna que a tiver. O nivel dela pode mudar. */
  still(brick: ParticleBrick, i: number): void;
  /** Tira a agua parada desta celula, e devolve quanto havia. */
  grab(brick: ParticleBrick, i: number): number;
  /** Esta agua nao coube onde estava: as colunas acham lugar para ela. */
  spare(x: number, y: number, z: number, level: number): void;
  /** Poe agua nesta celula, que tem lugar. */
  lay(brick: ParticleBrick, i: number, level: number): void;
  /** A corrente em regime constante leva esta agua? */
  swept(brick: ParticleBrick, i: number, level: number): boolean;
  /** A agua desta celula tem para onde ir, mas nao cabe mais particula. */
  leave(x: number, y: number, z: number): void;
  /** O que as particulas mostram neste brick mudou. */
  shown(brick: ParticleBrick): void;
}

function instantiate(): Solver {
  const text = atob(MPM_WASM), bytes = new Uint8Array(text.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i);
  return new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports as unknown as Solver;
}

/** Navegador com WASM SIMD: sem ele a agua fica toda nas colunas. */
export function particlesSupported(): boolean {
  try { instantiate(); return true; } catch { return false; }
}

const SIX = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]] as const;

/**
 * A agua agitada, em particulas (MLS-MPM: ver mpm/mpm.c). Cada particula e um voxel de agua solto, com
 * a posicao, a velocidade e o giro dela; uma grade grossa troca pressao entre elas. Daqui saem a onda,
 * o respingo e a queda.
 *
 * A agua parada continua em voxels, e para as particulas e chao. Uma vira a outra: a particula rapida
 * acorda o voxel que toca, e a que para volta a ser voxel. O volume passa inteiro, em niveis.
 */
export class FluidParticles {
  public count = 0;
  public limit: number;
  /** Ajusta quantas particulas cabem ao tempo que elas tomam. Sem isso o resultado nao depende da maquina. */
  public paced = false;
  /** O fluido que anda assim, dito pelas colunas. */
  public fluid = -1;
  private readonly solver = instantiate();
  private readonly capacity = this.solver.capacity();
  private readonly gravity: number;
  private readonly parts: number;
  /** Nos por segundo para cada m/s. */
  private readonly scale: number;
  private f = new Float32Array(0);
  private u = new Int32Array(0);
  private cells = new Uint8Array(0);
  private tick = 0;
  /** Origem das posicoes, em bricks: perto das particulas, para o numero ter precisao. */
  private ox = 0; private oy = 0; private oz = 0;
  /** Bricks com `show`, e os do passo: onde ha particula, e em volta. */
  private showing = new Set<ParticleBrick>();
  /** Lados ja vistos de cada brick com particula. */
  private readonly done = new Map<number, number>();
  private readonly around = new Map<number, ParticleBrick | null>();
  private cost = 0;
  private woken = 0;
  private seed = 1;

  private brick: ParticleBrick | null = null;
  private bx = NaN; private by = 0; private bz = 0;
  private i = 0;

  constructor(private readonly voxelsPerMetre: number, private readonly stepsPerSecond: number, private readonly host: ParticleHost) {
    this.scale = voxelsPerMetre / 2;
    this.gravity = 9.8 * this.scale;
    this.parts = Math.ceil(SOUND * this.scale / stepsPerSecond / COURANT);
    this.limit = Math.min(this.capacity, 30000);
  }

  public clear(): void {
    this.count = 0;
    this.showing.clear();
    this.bx = NaN;
  }

  public get volume(): number {
    this.view();
    let sum = 0;
    for (let p = 0; p < this.count; p++) sum += this.u[p * STRIDE + UNITS];
    return sum;
  }

  public get crowded(): boolean { return this.count >= this.limit; }

  private view(): void {
    const { solver } = this;
    this.f = new Float32Array(solver.memory.buffer, solver.particles(), this.capacity * STRIDE);
    this.u = new Int32Array(solver.memory.buffer, solver.particles(), this.capacity * STRIDE);
  }

  private read(x: number, y: number, z: number): number {
    const bx = x >> 3, by = y >> 3, bz = z >> 3;
    if (bx !== this.bx || by !== this.by || bz !== this.bz) {
      this.brick = this.host.brickAt(bx, by, bz);
      this.bx = bx; this.by = by; this.bz = bz;
    }
    if (!this.brick) return -2;
    this.i = ((y & 7) << 6) | ((z & 7) << 3) | (x & 7);
    return this.brick.ids[this.i];
  }

  /** Densidade de quem tem em cima a agua parada desta coluna. */
  private pressed(x: number, y: number, z: number): number {
    let deep = 0;
    while (deep < 40 && this.read(x, y + deep + 1, z) === this.fluid) deep++;
    return deep === 0 ? 7.5 : (1.03 + this.gravity * deep / 2 / (SOUND * this.scale) ** 2) / DENSE;
  }

  /** Um voxel de agua se solta daqui, com esta velocidade em m/s. Falso se nao cabe mais nenhum. */
  public launch(x: number, y: number, z: number, level: number, vx: number, vy: number, vz: number, rho = this.pressed(x, y, z)): boolean {
    if (this.count >= this.limit) return false;
    if (this.count === 0) { this.ox = x >> 3; this.oy = y >> 3; this.oz = z >> 3; }
    if (Math.abs((x >> 3) - this.ox) > 31 || Math.abs((y >> 3) - this.oy) > 31 || Math.abs((z >> 3) - this.oz) > 31) return false;
    if (this.f.byteOffset !== this.solver.particles() || this.f.length === 0) this.view();
    const { f, u } = this, o = this.count++ * STRIDE;
    f.fill(0, o, o + STRIDE);
    // Um pouco fora do centro: num reticulado perfeito a agua cai em colunas.
    const shake = () => 0.5 + (this.random() - 0.5) * 0.3;
    f[o + X] = (x - this.ox * 8 + shake()) / 2; f[o + Y] = (y - this.oy * 8 + shake()) / 2; f[o + Z] = (z - this.oz * 8 + shake()) / 2;
    f[o + MASS] = level / FULL;
    f[o + VX] = vx * this.scale; f[o + VY] = vy * this.scale; f[o + VZ] = vz * this.scale;
    f[o + RHO] = rho;
    u[o + UNITS] = level;
    this.read(x, y, z);
    if (this.brick) {
      const show = this.brick.show ??= new Uint8Array(512);
      show[this.i] = Math.max(show[this.i], level);
      this.showing.add(this.brick);
      this.host.shown(this.brick);
    }
    return true;
  }

  /** O brick sai daqui. O mundo fica com os voxels que as particulas mostravam. */
  public forget(brick: ParticleBrick): void {
    this.bx = NaN;
    if (!brick.show) return;
    this.showing.delete(brick);
    this.remove(brick.bx, brick.by, brick.bz, -1);
  }

  /** O mundo pos outra coisa nesta celula, ou tirou a agua dela. */
  public remove(bx: number, by: number, bz: number, cell: number): number {
    if (this.count === 0) return 0;
    this.view();
    const { f, u } = this;
    let sum = 0;
    for (let p = this.count - 1; p >= 0; p--) {
      const o = p * STRIDE, x = Math.floor(f[o + X] * 2), y = Math.floor(f[o + Y] * 2), z = Math.floor(f[o + Z] * 2);
      if ((x >> 3) + this.ox !== bx || (y >> 3) + this.oy !== by || (z >> 3) + this.oz !== bz) continue;
      if (cell >= 0 && cell !== (((y & 7) << 6) | ((z & 7) << 3) | (x & 7))) continue;
      sum += u[o + UNITS];
      this.kill(p);
    }
    return sum;
  }

  /** Sorteio com semente: a mesma agua corre sempre igual. */
  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0;
    return (this.seed >>> 0) / 4294967296;
  }

  private kill(p: number): void {
    const last = --this.count;
    if (p !== last) this.f.copyWithin(p * STRIDE, last * STRIDE, (last + 1) * STRIDE);
  }

  // --- Passo ------------------------------------------------------------------

  public step(span = 1): void {
    this.tick++;
    this.bx = NaN;
    this.woken = 0;
    if (this.count === 0) { this.tired = Math.max(0, this.tired - 0.5 / this.stepsPerSecond); if (this.showing.size > 0) this.paint(); return; }
    const start = performance.now(), before = this.count, { scale, parts } = this;
    // Atrasada, ela recupera num passo maior, se um passo comum couber no tempo dele.
    const times = !this.paced || this.cost < LATE_MS ? span : 1;
    for (let n = 0; n < times && this.count > 0; n++) {
      this.surround(span);
      this.solver.reorder(this.count);
      this.solver.run(this.count, parts, 1 / this.stepsPerSecond / parts, this.gravity, (SOUND * scale) ** 2, WALL_DRAG, WALL_SLOW * scale, ROUGH / scale, STILL * (1 + 2 * this.tired), 0.45 * parts * this.stepsPerSecond);
      this.view();
      this.wake();
      this.settle();
    }
    this.paint();
    const spent = performance.now() - start;
    this.cost = this.cost === 0 ? spent / times : this.cost * 0.8 + spent / times * 0.2;
    if (this.paced && before > MIN_PARTICLES / 2) this.limit = Math.round(Math.max(MIN_PARTICLES, Math.min(this.capacity, this.limit * 0.9 + 0.1 * before * BUDGET_MS / this.cost)));
  }

  /** Leva ao modulo os bricks com particula e os 26 em volta, e pede os que faltam. */
  private surround(span: number): void {
    const { f, around, solver, host } = this;
    if (this.f.byteOffset !== solver.particles()) this.view();
    around.clear();
    this.done.clear();
    solver.reset();
    const soon = 0.25, reach = 1 / this.stepsPerSecond;
    for (let p = 0; p < this.count; p++) {
      const o = p * STRIDE, x = f[o + X] / 4, y = f[o + Y] / 4, z = f[o + Z] / 4, bx = Math.floor(x), by = Math.floor(y), bz = Math.floor(z);
      const vx = f[o + VX], vy = f[o + VY], vz = f[o + VZ];
      // A rapida cruza um brick antes de a resposta chegar: pede o do caminho.
      if ((p + this.tick) % 8 === 0 && Math.abs(vx) + Math.abs(vy) + Math.abs(vz) > 8) {
        for (let t = soon / 2; t <= soon * span; t += soon / 2) {
          const ax = Math.floor((f[o + X] + vx * t) / 4) + this.ox, ay = Math.floor((f[o + Y] + vy * t) / 4) + this.oy, az = Math.floor((f[o + Z] + vz * t) / 4) + this.oz;
          if (!host.brickAt(ax, ay, az)) host.need(ax, ay, az);
        }
      }
      // So os bricks que ela alcanca neste passo, com o nucleo de tres nos: quase sempre 8, e nao 27.
      const mx = 0.55 + Math.abs(vx) * reach / 4, my = 0.55 + Math.abs(vy) * reach / 4, mz = 0.55 + Math.abs(vz) * reach / 4;
      const x0 = x - bx < mx ? -1 : 0, x1 = x - bx > 1 - mx ? 1 : 0, y0 = y - by < my ? -1 : 0, y1 = y - by > 1 - my ? 1 : 0, z0 = z - bz < mz ? -1 : 0, z1 = z - bz > 1 - mz ? 1 : 0;
      const key = ((by + 512) * 1024 + bz + 512) * 1024 + bx + 512;
      const mask = (x0 & 1) | (x1 << 1) | ((y0 & 1) << 2) | (y1 << 3) | ((z0 & 1) << 4) | (z1 << 5), had = this.done.get(key) ?? -1;
      if (had >= 0 && (had & mask) === mask) continue;
      this.done.set(key, had < 0 ? mask : had | mask);
      for (let dy = y0; dy <= y1; dy++) for (let dz = z0; dz <= z1; dz++) for (let dx = x0; dx <= x1; dx++) {
        const near = key + (dy * 1024 + dz) * 1024 + dx;
        if (around.has(near)) continue;
        const ax = bx + dx + this.ox, ay = by + dy + this.oy, az = bz + dz + this.oz, brick = host.brickAt(ax, ay, az);
        around.set(near, brick);
        if (!brick) { host.need(ax, ay, az); continue; }
        const block = solver.block(bx + dx, by + dy, bz + dz);
        if (block >= 0) this.fill(block, brick);
      }
    }
    solver.prepare();
  }

  private fill(block: number, brick: ParticleBrick): void {
    if (this.cells.buffer !== this.solver.memory.buffer) this.cells = new Uint8Array(this.solver.memory.buffer);
    if (!brick.hard) {
      const { ids, levels } = brick, { fluid, host } = this, hard = brick.hard = new Uint8Array(512);
      brick.wet = false;
      for (let i = 0; i < 512; i++) {
        const id = ids[i];
        if (id === AIR) continue;
        if (id === fluid) { brick.wet = true; hard[i] = levels[i] >= 128 ? 1 : 0; } else hard[i] = host.blocked(id) ? 1 : 0;
      }
    }
    this.cells.set(brick.hard, this.solver.cells() + block * 512);
  }

  /** A celula da agua parada `(x, y, z)` vira particula. */
  private stir(x: number, y: number, z: number, vx: number, vy: number, vz: number): boolean {
    if (this.count >= this.limit || this.woken >= MAX_WOKEN) return false;
    // Ja nasce com a pressao da agua que tem em cima: sem ela o resto do lago desabaria para ca.
    const rho = this.pressed(x, y, z);
    this.read(x, y, z);
    const level = this.host.grab(this.brick!, this.i);
    if (level === 0) return false;
    this.woken++;
    if (!this.launch(x, y, z, level, vx, vy, vz, rho)) { this.read(x, y, z); this.host.lay(this.brick!, this.i, level); return false; }
    return true;
  }

  /** A celula aceita agua: ar, ou planta, e nenhuma particula nela. */
  private free(x: number, y: number, z: number): boolean {
    const id = this.read(x, y, z);
    if (id === -2 || id === this.fluid || this.host.blocked(id)) return false;
    return !this.brick!.show || this.brick!.show[this.i] < 64;
  }

  private wake(): void {
    const { fluid, scale } = this, tired = this.tired, fast = STIRS * (1 + tired) * scale, sound2 = (SOUND * scale) ** 2, n = this.count;
    // A onda de quem perde o apoio entra pela agua a uns 7 m/s, bem mais que um voxel por passo.
    const deep = Math.max(1, Math.round(7 * this.voxelsPerMetre / this.stepsPerSecond));
    // A particula rapida acorda a agua parada que toca, e a que esta no caminho dela.
    for (let p = 0; p < n; p++) {
      const o = p * STRIDE, { f } = this, vx = f[o + VX], vy = f[o + VY], vz = f[o + VZ], v = Math.sqrt(vx * vx + vy * vy + vz * vz);
      const x = Math.floor(f[o + X] * 2) + this.ox * 8, y = Math.floor(f[o + Y] * 2) + this.oy * 8, z = Math.floor(f[o + Z] * 2) + this.oz * 8;
      // Agua que esta particula segura, em voxels de fundura.
      const r = f[o + RHO] * DENSE, holds = r > 1 ? sound2 * (r * r - 1 / r) / 3 / this.gravity * 2 : 0;
      for (const [dx, dy, dz] of SIX) {
        if (this.read(x + dx, y + dy, z + dz) !== fluid) continue;
        // A agua parada ao lado empurra com o peso do que tem em cima. Sem quem a segure ela desaba,
        // e a onda disso entra por ela.
        let falls = false;
        if (dy === 0 && tired < TIRES) {
          const need = Math.ceil(Math.max(2, holds * 2.5) * (1 + tired));
          falls = need < 40;
          for (let up = need >> 1; up <= need && falls; up += Math.max(1, need >> 2)) falls = this.read(x + dx, y + up, z + dz) === fluid;
          if (falls) falls = this.read(x + dx, y + need, z + dz) === fluid;
        }
        if (v < fast && !falls) continue;
        for (let r = 1, most = falls ? deep : 1; r <= most && this.read(x + dx * r, y + dy * r, z + dz * r) === fluid; r++) this.stir(x + dx * r, y + dy * r, z + dz * r, vx / scale * 0.3, vy / scale * 0.3, vz / scale * 0.3);
      }
      if (v < fast) continue;
      for (let r = 2, most = Math.min(4, v / fast); r <= most; r++) {
        const ax = Math.round(x + vx / v * r), ay = Math.round(y + vy / v * r), az = Math.round(z + vz / v * r);
        if (this.read(ax, ay, az) === fluid) this.stir(ax, ay, az, 0, 0, 0);
      }
    }
    if (tired >= TIRES) return;
    // A agua parada que ficou com um degrau ao lado, ou sem apoio, desaba.
    for (const brick of this.around.values()) {
      if (!brick || (brick.hard && !brick.wet)) continue;
      const { ids } = brick, x0 = brick.bx * 8, y0 = brick.by * 8, z0 = brick.bz * 8;
      for (let i = 0; i < 512; i++) {
        if (ids[i] !== fluid) continue;
        const x = x0 + (i & 7), y = y0 + (i >> 6), z = z0 + ((i >> 3) & 7);
        let sx = 0, sz = 0, go = this.free(x, y - 1, z);
        if (!go && this.read(x, y + 1, z) === fluid) for (let n = 0; n < 4 && !go; n++) {
          sx = SIX[n][0]; sz = SIX[n][2];
          go = this.free(x + sx, y, z + sz) && this.free(x + sx, y + 1, z + sz);
        }
        if (!go || this.read(x, y, z) !== fluid) continue;
        if (this.read(x, y, z) !== fluid || !this.stir(x, y, z, 0, 0, 0)) { this.host.leave(x, y, z); continue; }
        if (sx !== 0 || sz !== 0) for (let r = 1; r < deep && this.read(x - sx * r, y, z - sz * r) === fluid; r++) this.stir(x - sx * r, y, z - sz * r, 0, 0, 0);
      }
    }
  }

  /** O que parou em cima de alguma coisa volta a ser voxel. O que ficou dentro de parede sai dela. */
  private settle(): void {
    const { scale, fluid, host } = this, rest = (REST * scale) ** 2, tears = (TEARS * scale) ** 2;
    const lively2 = (LIVELY * scale) ** 2, all = this.count;
    let lively = 0;
    if (this.f.byteOffset !== this.solver.particles()) this.view();
    const { f, u } = this;
    for (let p = this.count - 1; p >= 0; p--) {
      const o = p * STRIDE, x = Math.floor(f[o + X] * 2) + this.ox * 8, z = Math.floor(f[o + Z] * 2) + this.oz * 8;
      let y = Math.floor(f[o + Y] * 2) + this.oy * 8;
      const v = f[o + VX] ** 2 + f[o + VY] ** 2 + f[o + VZ] ** 2, id = this.read(x, y, z);
      if (id === -2) { this.kill(p); continue; }
      if (v > lively2) lively++;
      if (id >= 0 && id !== fluid) {
        if (host.plant(id)) {
          // A corrente arranca a planta inteira, com o pe: o mundo solta o que ficou em cima.
          if (v > tears && this.brick!.show && this.brick!.show[this.i] >= FULL) for (let down = 0; down < 40; down++) {
            const at = this.read(x, y - down, z);
            if (at < 0 || !host.plant(at)) break;
            host.tear(this.brick!, this.i);
          }
        }
        else if (host.blocked(id)) {
          if (host.swept(this.brick!, this.i, u[o + UNITS])) { this.kill(p); continue; }
          // Um bloco foi posto aqui, ou a agua em volta parou: sobe ate onde couber.
          for (let up = 1; up <= 8; up++) if (!host.blocked(this.read(x, y + up, z)) && this.brick) { f[o + Y] = (y + up - this.oy * 8 + 0.1) / 2; f[o + VY] = Math.max(0, f[o + VY]); break; }
          continue;
        }
      }
      else if (id === fluid && this.brick!.levels[this.i] >= 128) {
        // A agua parada subiu ate aqui: a particula fica em cima dela.
        const above = this.read(x, y + 1, z);
        if (above === AIR || (above >= 0 && above !== fluid && !host.blocked(above))) { y++; f[o + Y] = (y - this.oy * 8 + 0.1) / 2; f[o + VY] = Math.max(0, f[o + VY]); }
      }
      u[o + CALM] = v < rest ? u[o + CALM] + 1 : 0;
      const below = this.read(x, y - 1, z);
      if (below === -2 || (below !== fluid && !host.blocked(below))) continue;
      if (below >= 0 && below !== fluid && host.swept(this.brick!, this.i, u[o + UNITS])) { this.kill(p); continue; }
      // Uma poca funda se acalma inteira, em `finish`. Aqui so a que parou sozinha, rasa, num lugar fechado dos lados.
      if (u[o + CALM] < CALM_STEPS) continue;
      if (this.read(x, y + 1, z) !== AIR || (this.brick!.show && this.brick!.show[this.i] > 0)) continue;
      let open = false;
      if (below === fluid) for (let n = 0; n < 4 && !open; n++) open = this.free(x + SIX[n][0], y, z + SIX[n][2]);
      if (!open) this.deposit(p, x, y, z, 3);
    }
    // Uns respingos que sobraram nao sao agito novo.
    this.tired = lively > all * (all > 1000 ? 0.03 : 0.3) && (this.tired < TIRES || lively > 150) ? 0 : Math.min(5, this.tired + 1 / this.stepsPerSecond);
    // Pousada, ela nao se agita de novo sozinha com os degraus que ficaram.
    if (this.tired >= TIRES) { this.finish(); this.tired = Math.max(this.tired, 3); }
  }

  /** Passou o agito: a agua toda volta a ser voxel de uma vez, de baixo para cima, e as colunas a nivelam. */
  private finish(): void {
    const { f } = this;
    // Os indices em ordem de altura.
    const order = Uint32Array.from({ length: this.count }, (_, p) => p).sort((a, b) => f[a * STRIDE + Y] - f[b * STRIDE + Y]);
    const gone: number[] = [];
    for (const p of order) {
      const o = p * STRIDE, x = Math.floor(f[o + X] * 2) + this.ox * 8, z = Math.floor(f[o + Z] * 2) + this.oz * 8;
      let y = Math.floor(f[o + Y] * 2) + this.oy * 8, fall = 0;
      for (; fall < 4; fall++) { const id = this.read(x, y - 1, z); if (id !== AIR && !(id === this.fluid && this.brick!.levels[this.i] < FULL)) break; y--; }
      if (fall === 4) continue;
      this.spread(x, y, z, this.u[o + UNITS]);
      gone.push(p);
    }
    gone.sort((a, b) => b - a);
    for (const p of gone) this.kill(p);
  }

  /** Cabe agua aqui: ar, ou agua parada que nao enche a celula. */
  private roomy(x: number, y: number, z: number): boolean {
    if (this.read(x, y, z) === AIR) return true;
    if (this.brick === null || this.brick.ids[this.i] !== this.fluid) return false;
    // A coluna que a tem poe os voxels em dia: o nivel escrito pode estar atrasado.
    this.host.still(this.brick, this.i);
    return this.read(x, y, z) === AIR || (this.brick!.ids[this.i] === this.fluid && this.brick!.levels[this.i] < FULL);
  }

  /** Assenta agua: sobe ate a superficie e escorre para o lado mais baixo, para nao deixar um paliteiro. */
  private spread(x: number, y: number, z: number, left: number): void {
    const { host, fluid } = this;
    for (let tries = 0; left > 0 && tries < 4; tries++) {
      let climb = 0;
      while (climb < 80 && !this.roomy(x, y, z)) {
        const id = this.read(x, y, z);
        if (id !== fluid) break;
        y++; climb++;
      }
      if (!this.roomy(x, y, z)) {
        // Bateu no teto de um vao cheio: fica na agua, e dali anda sob o teto ate uma saida.
        if (climb > 0) y--;
        break;
      }
      for (let walk = 0; walk < 12; walk++) {
        let to = -1;
        for (let n = 0; n < 4 && to < 0; n++) {
          const turn = (n + this.tick + walk) & 3;
          if (this.roomy(x + SIX[turn][0], y, z + SIX[turn][2]) && this.roomy(x + SIX[turn][0], y - 1, z + SIX[turn][2])) to = turn;
        }
        if (to < 0) break;
        x += SIX[to][0]; z += SIX[to][2]; y--;
        for (let down = 0; down < 8 && this.roomy(x, y - 1, z); down++) y--;
      }
      if (!this.roomy(x, y, z)) break;
      const more = Math.min(left, this.brick!.ids[this.i] === fluid ? FULL - this.brick!.levels[this.i] : FULL);
      host.lay(this.brick!, this.i, more);
      left -= more;
    }
    if (left > 0) host.spare(x, y, z, left);
  }

  /** A agua da particula passa para os voxels desta celula para cima. */
  private deposit(p: number, x: number, y: number, z: number, climb: number): void {
    const { f, u, fluid, host } = this, o = p * STRIDE;
      // Enche o que falta embaixo antes de subir.
      if (this.read(x, y - 1, z) === fluid) { host.still(this.brick!, this.i); if (this.read(x, y - 1, z) !== fluid || this.brick!.levels[this.i] < FULL) y--; }
      let left = u[o + UNITS];
      for (let up = 0; up < climb && left > 0; up++, y++) {
        if (this.read(x, y, z) === fluid) host.still(this.brick!, this.i);
        const there = this.read(x, y, z);
        if (there === fluid) {
          const more = Math.min(left, FULL - this.brick!.levels[this.i]);
          if (more > 0) { host.lay(this.brick!, this.i, more); left -= more; }
        } else if (there === AIR) { host.lay(this.brick!, this.i, left); left = 0; }
        else break;
      }
      if (left === 0) { this.kill(p); return; }
      u[o + UNITS] = left; f[o + MASS] = left / FULL;
  }

  /** Particulas em cada brick. */
  private readonly full = new Map<ParticleBrick, number>();
  /** Quanto falta de forca a agua, de 0 (agito novo) para cima: cansada, ela acorda menos a do lado, e para. */
  public tired = 0;
  private readonly crowd: number[] = [];

  /** O que as particulas mostram: um voxel cada, e o que se amontoou numa celula passa para a vizinha vazia. */
  private paint(): void {
    const { f, u, crowd } = this, before = this.showing;
    for (const brick of before) brick.show!.fill(0);
    this.showing = new Set();
    this.full.clear();
    crowd.length = 0;
    for (let p = 0; p < this.count; p++) {
      const o = p * STRIDE, x = Math.floor(f[o + X] * 2) + this.ox * 8, y = Math.floor(f[o + Y] * 2) + this.oy * 8, z = Math.floor(f[o + Z] * 2) + this.oz * 8;
      this.read(x, y, z);
      const { brick, i } = this;
      if (!brick) continue;
      const show = brick.show ??= new Uint8Array(512);
      this.showing.add(brick);
      const sum = show[i] + u[o + UNITS];
      show[i] = sum > FULL ? FULL : sum;
      this.full.set(brick, (this.full.get(brick) ?? 0) + 1);
      if (sum >= FULL + 96) crowd.push(x, y, z, Math.min(FULL, sum - FULL));
    }
    for (let c = 0; c < crowd.length; c += 4) {
      const x = crowd[c], y = crowd[c + 1], z = crowd[c + 2], turn = c >> 2;
      for (let n = 0; n < 6; n++) {
        const [dx, dy, dz] = SIX[(n + turn) % 6];
        if (this.read(x + dx, y + dy, z + dz) !== AIR) continue;
        const show = this.brick!.show ??= new Uint8Array(512);
        if (show[this.i] >= 96) continue;
        this.showing.add(this.brick!);
        show[this.i] = crowd[c + 3];
        break;
      }
    }
    // Buraco de um voxel dentro da agua e so onde nenhuma particula caiu agora.
    for (const [brick, many] of this.full) {
      if (many < 64) continue;
      const show = brick.show!;
      for (let i = 0; i < 512; i++) {
        if (show[i] !== 0 || brick.ids[i] !== AIR) continue;
        const x = i & 7, y = i >> 6, z = (i >> 3) & 7;
        let wet = 0;
        for (let n = 0; n < 6; n++) {
          const ax = x + SIX[n][0], ay = y + SIX[n][1], az = z + SIX[n][2];
          if (((ax | ay | az) & ~7) === 0) { const j = (ay << 6) | (az << 3) | ax; if (show[j] >= 64 || brick.ids[j] === this.fluid) wet++; }
          else { const id = this.read(brick.bx * 8 + ax, brick.by * 8 + ay, brick.bz * 8 + az); if (id === this.fluid || (id !== -2 && this.brick!.show && this.brick!.show[this.i] >= 64)) wet++; }
        }
        if (wet >= 4) show[i] = 1;
      }
    }
    for (const brick of before) if (!this.showing.has(brick)) { brick.show = null; this.host.shown(brick); }
    for (const brick of this.showing) this.host.shown(brick);
  }
}
