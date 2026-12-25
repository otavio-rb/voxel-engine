import { Vector3 } from 'three';
import { angleTo, fluidSurface, groundNear } from './ground';
import type { EntityBehavior, VoxelEntity } from './VoxelEntity';

const between = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** Fracao que falta percorrer em `dt`, para suavizar igual em qualquer taxa de ticks. */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Distancia ate quem olha o mundo, em metros. */
function threatDistance(e: VoxelEntity): number {
  return e.position.distanceTo(e.surroundings.viewpoint as Vector3) / e.metre;
}

function awayFromThreat(e: VoxelEntity): number {
  const v = e.surroundings.viewpoint;
  return Math.atan2(e.position.x - v.x, e.position.z - v.z);
}

export interface WalkOptions {
  /** Metros por segundo. */
  speed: number;
  /** Velocidade fugindo. Default: o triplo de `speed`. */
  fleeSpeed?: number;
  /** Foge de quem chega mais perto que isto, em metros. Default 0: nao foge. */
  fear?: number;
  /** Maior degrau que sobe ou desce sem cair, em metros. Default 0,35. */
  step?: number;
  /** Metros andados num ciclo da animacao de andar: casa a passada com o chao. Default 1. */
  stride?: number;
  /** O mesmo para a de fugir. Default: `stride`. */
  fleeStride?: number;
  /** Radianos por segundo. Default 2,5. */
  turnRate?: number;
  /** Quanto fica parado entre dois passeios, em segundos. Default [2, 7]. */
  rest?: readonly [number, number];
  /** Avanco em cada fase da passada, para quem anda aos pulos. Media 1. */
  gait?: (phase: number) => number;
  /** Nomes das animacoes. `idle` pode ter varias, sorteadas a cada parada. */
  clips: { idle: readonly string[]; walk: string; flee?: string };
}

/** Passeia pelo chao: para, anda, desvia de parede, agua e buraco, e foge de quem chega perto. */
export class WalkBehavior implements EntityBehavior {
  private mode: 'rest' | 'walk' | 'flee' = 'rest';
  private left = Math.random() * 2;
  private heading = NaN;
  private speed = 0;
  private falling = 0;
  private blocked = 0;
  private group: readonly VoxelEntity[] = [];
  private idle = '';

  constructor(private readonly options: WalkOptions) {}

  public join(group: readonly VoxelEntity[]): void {
    this.group = group;
  }

  public update(e: VoxelEntity, dt: number): void {
    const o = this.options, world = e.surroundings, m = e.metre, p = e.position;
    if (Number.isNaN(this.heading)) this.heading = e.yaw;
    this.left -= dt;
    this.decide(e);

    const wanted = this.mode === 'rest' ? 0 : this.mode === 'walk' ? o.speed : o.fleeSpeed ?? o.speed * 3;
    this.speed += (wanted - this.speed) * ease(this.mode === 'flee' ? 8 : 4, dt);
    const turn = (o.turnRate ?? 2.5) * (this.mode === 'flee' ? 2.5 : 1) * dt;
    if (this.mode !== 'rest') e.yaw += clamp(angleTo(e.yaw, this.heading), -turn, turn);

    const step = (o.step ?? 0.35) * m;
    const forward = this.speed * (o.gait ? o.gait(e.visual.phase) : 1) * m * dt;
    const dx = Math.sin(e.yaw), dz = Math.cos(e.yaw);
    if (forward > 0 && this.falling === 0) {
      // Olha meio corpo a frente: o focinho nao entra na parede.
      const nose = e.dimensions.depth! * 0.5 + Math.max(1, forward);
      if (this.passable(e, p.x + dx * nose, p.z + dz * nose, step)) {
        p.x += dx * forward;
        p.z += dz * forward;
        this.blocked = 0;
      } else {
        this.blocked += dt;
        this.speed *= 0.5;
        // Alterna o lado e abre o angulo ate achar saida.
        if (Math.abs(angleTo(e.yaw, this.heading)) < 0.1) this.heading = e.yaw + (Math.random() < 0.5 ? -1 : 1) * between(0.6, 1.4 + this.blocked);
      }
    }

    this.settle(e, step, dt);
    this.animate(e);
  }

  private decide(e: VoxelEntity): void {
    const { fear = 0, rest = [2, 7] } = this.options;
    const danger = fear > 0 && threatDistance(e) < fear * (this.mode === 'flee' ? 1.8 : 1);
    if (danger) {
      if (this.mode !== 'flee' || (this.left <= 0 && this.blocked === 0)) {
        this.mode = 'flee';
        this.left = between(0.8, 1.6);
        this.heading = awayFromThreat(e) + between(-0.5, 0.5);
      }
      return;
    }
    if (this.left > 0) return;
    if (this.mode !== 'rest' && Math.random() < 0.6) {
      this.mode = 'rest';
      this.left = between(rest[0], rest[1]);
      return;
    }
    this.mode = 'walk';
    this.left = between(2, 6);
    this.heading = e.yaw + between(-1.6, 1.6);
    const leader = this.group.find((other) => !other.expired);
    if (leader && leader !== e) {
      const dx = leader.position.x - e.position.x, dz = leader.position.z - e.position.z;
      if (Math.hypot(dx, dz) > 4 * e.metre) this.heading = Math.atan2(dx, dz) + between(-0.4, 0.4);
    }
  }

  private passable(e: VoxelEntity, x: number, z: number, step: number): boolean {
    const world = e.surroundings, y = e.position.y;
    const ground = groundNear(world, x, y, z, step, step * 1.5);
    if (ground === null || world.isBlockFluid(Math.floor(x), ground, Math.floor(z))) return false;
    for (let k = 1; k <= 3; k++) {
      if (world.isBlockSolid(Math.floor(x), Math.floor(ground + (e.dimensions.height * k) / 3.2), Math.floor(z))) return false;
    }
    return true;
  }

  /** Assenta no chao e acompanha a inclinacao dele; sem chao, cai. */
  private settle(e: VoxelEntity, step: number, dt: number): void {
    const world = e.surroundings, p = e.position, m = e.metre;
    let ground = groundNear(world, p.x, p.y, p.z, step, step * 1.5);
    if (ground === null) {
      if (world.isBlockSolid(Math.floor(p.x), Math.floor(p.y + step), Math.floor(p.z))) {
        p.y += 3 * m * dt; // soterrado por uma construcao: sobe ate sair
        return;
      }
      this.falling = Math.min(this.falling + 14 * dt, 20);
      const drop = this.falling * m * dt;
      ground = groundNear(world, p.x, p.y, p.z, 0, drop + 1);
      if (ground === null || ground < p.y - drop) { p.y -= drop; return; }
      p.y = ground;
    }
    this.falling = 0;
    p.y += (ground - p.y) * ease(18, dt);

    const half = e.dimensions.depth! * 0.35, dx = Math.sin(e.yaw) * half, dz = Math.cos(e.yaw) * half;
    const front = groundNear(world, p.x + dx, p.y, p.z + dz, step, step) ?? ground;
    const back = groundNear(world, p.x - dx, p.y, p.z - dz, step, step) ?? ground;
    e.pitch += (clamp(Math.atan2(front - back, half * 2), -0.5, 0.5) - e.pitch) * ease(6, dt);
  }

  private animate(e: VoxelEntity): void {
    const { clips, stride = 1, fleeStride = stride } = this.options;
    if (this.speed > this.options.speed * 0.25) {
      const run = this.mode === 'flee' && clips.flee !== undefined;
      const name = run ? clips.flee! : clips.walk;
      const seconds = e.visual.model.clips.get(name)!.seconds;
      e.visual.play(name, { rate: (Math.max(this.speed, this.options.speed * 0.5) / (run ? fleeStride : stride)) * seconds });
      this.idle = '';
    } else if (this.idle === '' || (this.mode === 'rest' && Math.random() < 0.002)) {
      this.idle = clips.idle[Math.floor(Math.random() * clips.idle.length)];
      e.visual.play(this.idle, { blend: 0.35 });
    }
  }
}

export interface FlyOptions {
  /** Metros por segundo. */
  speed: number;
  /** Altura sobre o que ha embaixo, em metros. */
  altitude: readonly [number, number];
  /** Raio do passeio em volta de onde nasceu, em metros. Default 14. */
  range?: number;
  /** Quao depressa muda de direcao. Default 2. */
  agility?: number;
  /** Zigue-zague de borboleta, em m/s. Default 0. */
  flutter?: number;
  /** Pousa depois de voar tantos segundos. Sem isto, nunca pousa. */
  perchAfter?: readonly [number, number];
  /** Quanto fica pousado, em segundos. Default [4, 12]. */
  perchFor?: readonly [number, number];
  /** Levanta voo se alguem chega mais perto que isto, em metros. Default 0. */
  fear?: number;
  /** `glide` toca nas descidas; `perch` pode ter varias. */
  clips: { fly: string; glide?: string; perch?: readonly string[] };
}

/** Voa em volta de onde nasceu, sozinho ou em bando, desvia do que ha no caminho e pousa. */
export class FlyBehavior implements EntityBehavior {
  private mode: 'fly' | 'land' | 'perch' = 'fly';
  private readonly home = new Vector3(NaN);
  private readonly goal = new Vector3(NaN);
  private readonly wish = new Vector3();
  /** Metros por segundo. */
  private readonly motion = new Vector3();
  private left: number;
  private goalLeft = 0;
  private clock = Math.random() * 10;
  private group: readonly VoxelEntity[] = [];

  constructor(private readonly options: FlyOptions) {
    this.left = options.perchAfter ? between(...options.perchAfter) : Infinity;
  }

  public join(group: readonly VoxelEntity[]): void {
    this.group = group;
  }

  public update(e: VoxelEntity, dt: number): void {
    if (Number.isNaN(this.home.x)) {
      this.home.copy(e.position);
      this.motion.set(Math.sin(e.yaw), 0, Math.cos(e.yaw)).multiplyScalar(this.options.speed);
    }
    this.clock += dt;
    this.left -= dt;
    this.goalLeft -= dt;
    if (this.mode === 'perch') this.perched(e, dt);
    else this.fly(e, dt);
  }

  private perched(e: VoxelEntity, dt: number): void {
    const { fear = 0, perchAfter = [10, 20], clips } = this.options, { x, y, z } = e.position;
    e.pitch += -e.pitch * ease(10, dt);
    e.roll += -e.roll * ease(10, dt);
    const gone = !e.surroundings.isBlockSolid(Math.floor(x), Math.floor(y) - 1, Math.floor(z));
    if (this.left > 0 && !gone && !(fear > 0 && threatDistance(e) < fear)) {
      if (clips.perch && clips.perch.length > 1 && Math.random() < 0.006) e.visual.play(clips.perch[Math.floor(Math.random() * clips.perch.length)]);
      return;
    }
    this.mode = 'fly';
    this.left = between(...perchAfter);
    const away = fear > 0 ? awayFromThreat(e) + between(-0.6, 0.6) : e.yaw;
    this.goal.set(x + Math.sin(away) * 7 * e.metre, y + 4 * e.metre, z + Math.cos(away) * 7 * e.metre);
    this.goalLeft = 3;
    this.motion.set(Math.sin(away) * 0.6, 1.4, Math.cos(away) * 0.6);
  }

  private fly(e: VoxelEntity, dt: number): void {
    const o = this.options, world = e.surroundings, m = e.metre, p = e.position, { motion, wish, goal } = this;
    const leader = this.group.find((other) => !other.expired);
    const follows = leader !== undefined && leader !== e && this.mode === 'fly' && leader.behavior instanceof FlyBehavior && leader.behavior.mode === 'fly';
    if (follows) goal.copy((leader.behavior as FlyBehavior).goal);
    else if (Number.isNaN(goal.x) || this.goalLeft <= 0 || goal.distanceTo(p) < 1.2 * m) {
      if (this.mode === 'land' && goal.distanceTo(p) < 1.2 * m) { /* a chegada e tratada abaixo */ }
      else this.nextGoal(e);
    }
    if (Number.isNaN(goal.x)) this.nextGoal(e);

    const distance = goal.distanceTo(p) / m;
    if (this.mode === 'land' && distance < 0.12 + o.speed * dt) return this.touchDown(e);

    wish.copy(goal).sub(p).normalize();
    if (follows) this.flock(e, leader);
    const near = this.mode === 'land' && distance < 1.6;
    if (!near) this.avoid(e);
    wish.normalize().multiplyScalar(near ? Math.max(0.5, o.speed * distance / 1.6) : o.speed);
    if (o.flutter && !near) {
      const t = this.clock;
      wish.x += Math.sin(t * 5.1) * o.flutter;
      wish.y += (Math.sin(t * 7.3) + Math.sin(t * 3.1)) * o.flutter;
      wish.z += Math.cos(t * 4.3) * o.flutter;
    }
    motion.lerp(wish, ease((o.agility ?? 2) * (near ? 4 : 1), dt));

    const nx = p.x + motion.x * m * dt, ny = p.y + motion.y * m * dt, nz = p.z + motion.z * m * dt;
    if (near || !world.isBlockSolid(Math.floor(nx), Math.floor(ny), Math.floor(nz))) p.set(nx, ny, nz);
    else {
      // Encostou: sobe rente em vez de atravessar.
      motion.x *= -0.4; motion.z *= -0.4; motion.y = Math.abs(motion.y) + 0.5;
      if (!world.isBlockSolid(Math.floor(p.x), Math.floor(p.y + 1), Math.floor(p.z))) p.y += Math.min(1, m * dt);
      this.goalLeft = 0;
      if (this.mode === 'land') this.mode = 'fly';
    }
    this.pose(e, dt);
  }

  private pose(e: VoxelEntity, dt: number): void {
    const { motion } = this, { clips } = this.options, flat = Math.hypot(motion.x, motion.z);
    if (flat > 0.15) {
      const turn = angleTo(e.yaw, Math.atan2(motion.x, motion.z)) * ease(7, dt);
      e.yaw += turn;
      e.roll += (clamp((-turn / dt) * 0.35, -0.7, 0.7) - e.roll) * ease(4, dt);
    }
    e.pitch += (clamp(Math.atan2(motion.y, Math.max(flat, 0.5)), -0.7, 0.7) * 0.7 - e.pitch) * ease(5, dt);
    // Bate asa para subir e plana de vez em quando; descendo, so plana.
    const glide = clips.glide !== undefined && this.mode === 'fly' && (motion.y < -0.6 || (motion.y < 0.4 && Math.sin(this.clock * 0.9) > 0.35));
    const name = glide ? clips.glide! : clips.fly;
    if (e.visual.playing !== name) e.visual.play(name, { blend: 0.25, phase: Math.random() });
  }

  private touchDown(e: VoxelEntity): void {
    const { perchFor = [4, 12], clips } = this.options;
    e.position.copy(this.goal);
    this.motion.set(0, 0, 0);
    this.mode = 'perch';
    this.left = between(...perchFor);
    e.visual.play(clips.perch?.[0] ?? clips.fly, { blend: 0.3 });
  }

  private nextGoal(e: VoxelEntity): void {
    const { altitude, range = 14 } = this.options, m = e.metre, p = e.position, world = e.surroundings;
    if (this.mode === 'land') this.mode = 'fly'; // demorou demais para chegar
    if (this.left <= 0) {
      const spot = this.landing(e);
      if (spot) {
        this.goal.copy(spot);
        this.goalLeft = 9;
        this.mode = 'land';
        return;
      }
      this.left = 2;
    }
    const angle = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * range * m;
    const x = this.home.x + Math.cos(angle) * r, z = this.home.z + Math.sin(angle) * r;
    const floor = groundNear(world, x, p.y, z, 12 * m, 25 * m) ?? this.home.y - altitude[0] * m;
    this.goal.set(x, floor + between(altitude[0], altitude[1]) * m, z);
    this.goalLeft = between(3, 7);
  }

  /** Um lugar seco por perto para pousar: chao, pedra ou copa, o que estiver por cima. */
  private landing(e: VoxelEntity): Vector3 | null {
    const m = e.metre, { x, y, z } = e.position, world = e.surroundings;
    for (let i = 0; i < 4; i++) {
      const a = Math.random() * Math.PI * 2, r = between(2, 8) * m;
      const lx = Math.floor(x + Math.cos(a) * r) + 0.5, lz = Math.floor(z + Math.sin(a) * r) + 0.5;
      const top = groundNear(world, lx, y, lz, 1, 18 * m);
      if (top !== null && !world.isBlockFluid(Math.floor(lx), top, Math.floor(lz))) return this.wish.set(lx, top, lz).clone();
    }
    return null;
  }

  /** Junto do lider, mas nao em cima de ninguem. */
  private flock(e: VoxelEntity, leader: VoxelEntity): void {
    const m = e.metre, p = e.position, to = leader.position.distanceTo(p) / m;
    if (to > 1.5) this.wish.addScaledVector(OFFSET.copy(leader.position).sub(p).normalize(), Math.min(1.5, to * 0.25));
    for (const other of this.group) {
      if (other === e || other.expired) continue;
      const d = other.position.distanceTo(p) / m;
      if (d < 0.9 && d > 0.001) this.wish.addScaledVector(OFFSET.copy(p).sub(other.position).normalize(), (0.9 - d) * 2.5);
    }
  }

  private avoid(e: VoxelEntity): void {
    const world = e.surroundings, m = e.metre, p = e.position, { wish, motion } = this, low = this.mode === 'land' ? 0 : this.options.altitude[0];
    const speed = motion.length();
    if (speed > 0.1) for (const ahead of [0.35, 0.7, 1.1]) {
      const t = ahead * m; // segundos de voo a frente, ja em voxels
      if (!world.isBlockSolid(Math.floor(p.x + motion.x * t), Math.floor(p.y + motion.y * t), Math.floor(p.z + motion.z * t))) continue;
      const push = 1.2 / ahead, side = Math.sin(this.clock * 0.4) > 0 ? 1 : -1;
      wish.y += push;
      wish.x += (motion.z / speed) * push * 0.6 * side;
      wish.z -= (motion.x / speed) * push * 0.6 * side;
      break;
    }
    if (low > 0 && groundNear(world, p.x, p.y, p.z, 0, low * 0.7 * m) !== null) wish.y += 0.9;
  }
}

const OFFSET = new Vector3();

export interface SwimOptions {
  /** Metros por segundo. */
  speed: number;
  /** Boia na superficie em vez de nadar por baixo dela. */
  surface?: boolean;
  /** Quanto do corpo fica abaixo da superficie, em metros: calado de quem boia, folga de quem mergulha. Default 0,08. */
  draft?: number;
  /** Acelera e se afasta de quem chega mais perto que isto, em metros. Default 0. */
  fear?: number;
  clips: { swim: string; idle?: string };
}

/** Nada: por baixo da superficie, ou boiando nela. Fora d'agua, cai e some depois de um tempo. */
export class SwimBehavior implements EntityBehavior {
  private heading = NaN;
  private speed = 0;
  private wanted = 0;
  private left = 0;
  private depth = Math.random();
  private stranded = 0;
  private clock = Math.random() * 10;

  constructor(private readonly options: SwimOptions) {}

  public update(e: VoxelEntity, dt: number): void {
    const { surface = false, draft = 0.08, fear = 0, clips } = this.options;
    const world = e.surroundings, m = e.metre, p = e.position;
    if (Number.isNaN(this.heading)) this.heading = e.yaw;
    this.clock += dt;
    // Quem boia fica com os pes logo abaixo da linha d'agua.
    const top = fluidSurface(world, p.x, surface ? p.y : p.y + 0.5, p.z, 12 * m) ?? fluidSurface(world, p.x, p.y - 1, p.z, 12 * m);
    if (top === null) return this.strand(e, dt);
    this.stranded = 0;

    this.left -= dt;
    const scared = fear > 0 && threatDistance(e) < fear;
    if (this.left <= 0) {
      this.left = scared ? between(0.6, 1.2) : between(1.5, 5);
      this.heading = scared ? awayFromThreat(e) + between(-0.6, 0.6) : e.yaw + between(-1.3, 1.3);
      this.wanted = scared ? this.options.speed * 2.2 : Math.random() < 0.3 ? 0.03 : this.options.speed * between(0.5, 1);
      this.depth = Math.random();
    }
    this.speed += (this.wanted - this.speed) * ease(2, dt);
    const turn = angleTo(e.yaw, this.heading) * ease(2.2, dt);
    e.yaw += turn;

    const dx = Math.sin(e.yaw), dz = Math.cos(e.yaw), nose = e.dimensions.depth! * 0.5 + 0.12 * m;
    const level = surface ? top - 1 : p.y + 0.5;
    if (world.isBlockFluid(Math.floor(p.x + dx * nose), Math.floor(level), Math.floor(p.z + dz * nose))) {
      p.x += dx * this.speed * m * dt;
      p.z += dz * this.speed * m * dt;
    } else {
      this.speed *= 0.9;
      if (Math.abs(angleTo(e.yaw, this.heading)) < 0.2) this.heading = e.yaw + (Math.random() < 0.5 ? -1 : 1) * between(1, 2.4);
    }

    let aim: number;
    if (surface) aim = top - draft * m + Math.sin(this.clock * 1.7) * 0.012 * m;
    else {
      const bed = groundNear(world, p.x, p.y, p.z, 0.2 * m, 6 * m) ?? p.y - m;
      const high = top - e.dimensions.height - draft * m, low = Math.min(high, bed + 0.06 * m);
      aim = low + (high - low) * this.depth;
    }
    const before = p.y;
    p.y += (aim - p.y) * ease(surface ? 8 : 0.9, dt);
    if (!surface) e.pitch += (clamp((p.y - before) / Math.max(0.01, this.speed * m * dt), -0.4, 0.4) - e.pitch) * ease(3, dt);
    e.visual.play(clips.idle && this.speed < 0.08 ? clips.idle : clips.swim, { rate: 0.5 + this.speed / this.options.speed });
  }

  private strand(e: VoxelEntity, dt: number): void {
    this.stranded += dt;
    if (this.stranded > 4) e.expired = true;
    const drop = 4 * e.metre * dt, ground = groundNear(e.surroundings, e.position.x, e.position.y, e.position.z, 1, drop + 1);
    e.position.y = ground === null ? e.position.y - drop : Math.max(ground, e.position.y - drop);
  }
}
