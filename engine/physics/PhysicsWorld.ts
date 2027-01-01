import { Quaternion, Vector3 } from 'three';
import { AIR, blockRegistry } from '../blocks/BlockRegistry';
import { EventEmitter } from '../core/EventEmitter';
import type { VoxelEditListener } from '../world/WorldEditor';
import type { AABB, KinematicBody, ObstacleSource } from './AABBPhysics';
import { LooseBody } from './LooseBody';
import type { PhysicsSolver, SolverFactory } from './PhysicsSolver';
import { createRapierSolver } from './RapierSolver';
import { SupportSearch, neighboursOf, type LooseGroup, type SupportWorld } from './SupportSearch';
import { TerrainColliders, stopsBodies, type ColliderTerrain } from './TerrainColliders';
import { coverWithBoxes, finish, gatherPiece, massOf, type Sliced, type VoxelPiece } from './VoxelPiece';

/** O que a fisica precisa do mundo de voxels. */
export interface PhysicsTerrain extends ColliderTerrain, SupportWorld {
  readonly voxelsPerBlock: number;
  readonly timePaused: boolean;
  readonly viewpoint: Readonly<Vector3>;
  readonly events: EventEmitter;
  onVoxelEdit: VoxelEditListener | null;
  obstacles: ObstacleSource | null;
  clearVoxels(cells: ArrayLike<number>): void;
}

/** Quem anda pelo mundo com `KinematicBody`, sobe nos corpos e os empurra. */
export interface PhysicsWalker {
  readonly body: KinematicBody;
  /** Falso enquanto ele atravessa tudo. */
  readonly collides: boolean;
  /** O que a colisao tirou do passo dele neste tick, em voxels: para onde ele esta empurrando. */
  readonly pressing: Readonly<Vector3>;
}

/** Quem desenha os corpos. Sem um, a fisica roda igual. */
export interface BodyView {
  /** `origin`: o canto da peca no mundo, para o grao dos voxels continuar o mesmo depois de solta. */
  build(piece: VoxelPiece, origin: Vector3): Sliced<BodySkin>;
  update(bodies: ReadonlySet<LooseBody>, frameDeltaMs: number): void;
  renderShadows(bodies: ReadonlySet<LooseBody>): void;
  dispose(): void;
}

export interface BodySkin {
  attach(body: LooseBody): void;
  dispose(): void;
}

export interface PhysicsOptions {
  /** Em blocos por segundo ao quadrado. Default 9,81. */
  gravity?: number;
  /** Passos por segundo. Default 60. */
  stepsPerSecond?: number;
  friction?: number;
  /** Quanto do impacto volta, de 0 a 1. Default 0,05. */
  restitution?: number;
  /** Solta o que perde o apoio depois de uma edicao. Default true; muda depois em `support`. */
  support?: boolean;
  /** Voxels visitados ate uma estrutura contar como apoiada. Default 60 000. */
  maxSupportVoxels?: number;
  /** Ate onde um grupo solto leva o que se agarra nele, em blocos. Default 5. */
  clingReach?: number;
  /** Corpos ao mesmo tempo. Acima disto sai o mais antigo, os parados primeiro. Default 150. */
  maxBodies?: number;
  /** Distancia da camera em que um corpo some, em blocos. Default 96. */
  maxDistance?: number;
  /** Segundos parado ate um corpo sumir; `null` nunca. Default 180. Farelo de poucos voxels some em 8. */
  restSeconds?: number | null;
  /** Caixas do colisor de um corpo. Mais delas seguem melhor a forma e custam mais por passo. Default 40. */
  maxBoxes?: number;
  /** Tempo por tick para procurar apoio e montar corpos, e para montar o terreno em volta deles, em ms. */
  jobBudgetMs?: number;
  terrainBudgetMs?: number;
  /** Forca com que quem anda empurra um corpo, em newtons. Default 800. */
  pushForce?: number;
  solver?: SolverFactory;
}

export interface SpawnOptions {
  rotation?: Quaternion;
  /** Em voxels por segundo e radianos por segundo. */
  velocity?: Vector3;
  spin?: Vector3;
  friction?: number;
  restitution?: number;
}

/** `body:impact`: um corpo bateu em alguma coisa. */
export interface BodyImpact {
  body: LooseBody;
  /** Velocidade que a batida tirou dele num passo, em blocos por segundo. */
  speed: number;
  /** Embaixo do corpo, em voxels. */
  at: Vector3;
}

/** Um empurrao recente, que tambem vale para o que ele mesmo soltou e ainda vai virar corpo. */
interface Blow { center: Vector3; radius: number; speed: number; maxImpulse: number; until: number }

const BLOW_SECONDS = 0.8;
const CRUMB_SECONDS = 8;
/** Preso por falta de chunk por mais que isto, o corpo sai do mundo. */
const HELD_SECONDS = 20;
const MAX_STEPS = 2;
/** Abaixo disto, em blocos por segundo, e so um corpo se ajeitando. */
const IMPACT_SPEED = 0.8;

/**
 * Corpos rigidos feitos de voxels: caem, tombam, empilham e param.
 *
 * Roda em passo fixo, no tick; o desenho interpola entre os dois ultimos passos. O terreno so vira
 * colisor em volta de corpos, e segue as edicoes do mundo. Depois de uma edicao, o que perdeu o apoio sai
 * da grade e vira corpo (`body:detached` em `events`), num trabalho dividido entre os ticks.
 * Uma batida emite `body:impact` ({ body, speed, at }).
 *
 * Articulacao, veiculo e boneco entrariam em `PhysicsSolver`, ligando corpos por `id`. Boiar seria uma forca
 * por corpo em `simulate`, com a agua lida pelo `blockAt` dele. Em rede, quem manda enviaria as pecas ao criar
 * e as poses dos corpos acordados.
 */
export class PhysicsWorld {
  public readonly events = new EventEmitter();
  /** Resolve quando a biblioteca de fisica carregou. Antes disso os corpos ja existem, parados. */
  public readonly ready: Promise<void>;
  /** Se edicoes soltam o que perde o apoio. */
  public support: boolean;

  private readonly live = new Set<LooseBody>();
  private readonly skins = new Map<LooseBody, BodySkin>();
  private readonly options: Required<Omit<PhysicsOptions, 'solver' | 'support'>>;
  private solver: PhysicsSolver | null = null;
  private terrain: TerrainColliders | null = null;
  private readonly unit: number;
  private readonly step: number;
  private pending = 0;
  private stepCount = 0;
  private clock = 0;

  /** Solidos que sairam e ainda nao foram olhados, e voxels de onde comecar uma busca. */
  private removed: number[] = [];
  private seeds: number[] = [];
  /** Voxels que mudaram desde o ultimo passo, para acordar quem esta encostado. */
  private touched: number[] = [];
  private search: SupportSearch | null = null;
  private detaching = false;
  private idle = false;
  private job: Sliced<never>;
  private blows: Blow[] = [];
  private readonly unsubscribe: () => void;
  private readonly a = new Vector3();
  private readonly b = new Vector3();

  constructor(
    private readonly world: PhysicsTerrain,
    options: PhysicsOptions = {},
    private readonly view: BodyView | null = null,
    private readonly walker: PhysicsWalker | null = null
  ) {
    const { solver = createRapierSolver, support = true, ...rest } = options;
    this.options = {
      gravity: 9.81, stepsPerSecond: 60, friction: 0.7, restitution: 0.05, maxSupportVoxels: 60_000, clingReach: 5,
      maxBodies: 150, maxDistance: 96, restSeconds: 180, maxBoxes: 40, jobBudgetMs: 2, terrainBudgetMs: 2, pushForce: 800,
      ...rest
    };
    this.support = support;
    this.unit = world.voxelsPerBlock;
    this.step = 1 / this.options.stepsPerSecond;
    this.job = this.watchSupport();
    world.onVoxelEdit = (x, y, z, was, now) => this.voxelEdited(x, y, z, was, now);
    this.unsubscribe = world.events.on('world:clear', () => this.clear());
    this.ready = solver({ gravity: this.options.gravity * this.unit, voxelsPerBlock: this.unit }).then((made) => {
      this.solver = made;
      this.terrain = new TerrainColliders(world, made);
      for (const body of this.live) this.register(body);
    });
    this.ready.catch((error) => console.error('[physics] o resolvedor nao carregou:', error));
  }

  public get bodies(): ReadonlySet<LooseBody> {
    return this.live;
  }

  public get stats(): { bodies: number; awake: number; terrainCells: number; searching: boolean } {
    let awake = 0;
    for (const body of this.live) if (!body.sleeping) awake++;
    return { bodies: this.live.size, awake, terrainCells: this.terrain?.count ?? 0, searching: !this.idle };
  }

  /** Poe uma peca no mundo com o meio em `center`, em voxels. */
  public spawn(piece: VoxelPiece, center: Vector3, options: SpawnOptions = {}): LooseBody {
    const mass = massOf(piece, this.unit), rotation = options.rotation ?? new Quaternion();
    const corner = new Vector3(...piece.size).multiplyScalar(-0.5);
    const position = mass.center.clone().add(corner).applyQuaternion(rotation).add(center);
    const skin = this.view ? finish(this.view.build(piece, center.clone().add(corner).round())) : null;
    return this.add(piece, mass, finish(coverWithBoxes(piece, this.options.maxBoxes)), position, skin, { ...options, rotation });
  }

  public remove(body: LooseBody): void {
    if (!this.live.delete(body)) return;
    if (body.id) this.solver?.removeBody(body.id);
    this.skins.get(body)?.dispose();
    this.skins.delete(body);
    if (this.live.size === 0) this.world.obstacles = null;
    this.events.emit('body:removed', body);
  }

  /** Tira todos os corpos e esquece o terreno e as buscas em andamento. */
  public clear(): void {
    for (const body of [...this.live]) this.remove(body);
    this.terrain?.clear();
    this.removed = [];
    this.seeds = [];
    this.touched = [];
    this.blows = [];
    this.search = null;
    this.job = this.watchSupport();
  }

  /**
   * Empurra para longe de `center` o que esta a menos de `radius` voxels, como uma explosao. Encostado, um
   * corpo leve sai a `speed` voxels por segundo; `maxImpulse` (kg * voxel / s) e o que segura os pesados. Vale
   * tambem para o que se soltar logo depois.
   */
  public push(center: Vector3, radius: number, speed: number, maxImpulse = Infinity): void {
    const blow: Blow = { center: center.clone(), radius, speed, maxImpulse, until: this.clock + BLOW_SECONDS };
    for (const body of this.live) this.hit(body, blow);
    this.blows.push(blow);
  }

  /** Muda a velocidade de um corpo em `change` voxels por segundo, como se a forca viesse no ponto `at`. */
  public nudge(body: LooseBody, change: Vector3, at: Vector3 = body.position): void {
    if (body.id) {
      this.solver!.applyImpulse(body.id, this.b.copy(change).multiplyScalar(body.mass.mass), at);
      body.sleeping = false;
      body.restedFor = 0;
    }
    body.velocity.add(change);
  }

  /** O primeiro corpo que um raio encontra, e a que distancia; `direction` tem comprimento 1. */
  public raycast(origin: Vector3, direction: Vector3, maxDistance: number): { body: LooseBody; distance: number } | null {
    let hit: { body: LooseBody; distance: number } | null = null, limit = maxDistance;
    for (const body of this.live) {
      const b = body.bounds;
      let from = 0, to = limit;
      for (const [o, d, lo, hi] of [[origin.x, direction.x, b.minX, b.maxX], [origin.y, direction.y, b.minY, b.maxY], [origin.z, direction.z, b.minZ, b.maxZ]]) {
        if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) to = -1; continue; }
        const p = (lo - o) / d, q = (hi - o) / d;
        from = Math.max(from, Math.min(p, q));
        to = Math.min(to, Math.max(p, q));
      }
      for (let t = from; t <= to; t += 0.1) {
        if (body.blockAt(origin.x + direction.x * t, origin.y + direction.y * t, origin.z + direction.z * t) === AIR) continue;
        hit = { body, distance: t };
        limit = t;
        break;
      }
    }
    return hit;
  }

  /** Um tick do mundo. */
  public update(deltaMs: number): void {
    if (this.world.timePaused) return;
    const { solver, terrain } = this;
    if (!solver || !terrain) return;
    this.runJobs();
    terrain.applyEdits();
    this.wakeTouched();
    if (this.live.size === 0) {
      if (++this.stepCount % 60 === 0) terrain.forget(this.stepCount);
      this.blows.length = 0;
      return;
    }

    this.pending += deltaMs / 1000;
    let steps = 0;
    while (this.pending + 1e-6 >= this.step && steps++ < MAX_STEPS) {
      this.pending -= this.step;
      this.simulate(solver, terrain);
    }
    if (this.pending > this.step) this.pending = 0;
    this.pending = Math.max(0, this.pending);
  }

  /** Uma vez por quadro. `alpha`: quanto do proximo tick ja passou; `tickMs`: a duracao dele. */
  public render(alpha: number, tickMs: number, frameDeltaMs: number): void {
    if (this.live.size === 0) return;
    const at = this.world.timePaused ? 1 : Math.min(1, (this.pending + alpha * tickMs / 1000) / this.step);
    for (const body of this.live) body.place(at);
    this.view?.update(this.live, frameDeltaMs);
  }

  public renderShadows(): void {
    this.view?.renderShadows(this.live);
  }

  public dispose(): void {
    this.clear();
    this.unsubscribe();
    this.world.onVoxelEdit = null;
    this.view?.dispose();
    this.solver?.dispose();
    this.solver = this.terrain = null;
  }

  // ─── Corpos ──────────────────────────────────────────────────────────────

  private add(piece: VoxelPiece, mass: LooseBody['mass'], boxes: number[], position: Vector3, skin: BodySkin | null, options: SpawnOptions = {}): LooseBody {
    const body = new LooseBody(piece, mass, boxes, options.friction ?? this.options.friction, options.restitution ?? this.options.restitution);
    body.position.copy(position);
    if (options.rotation) body.rotation.copy(options.rotation);
    if (options.velocity) body.velocity.copy(options.velocity);
    if (options.spin) body.spin.copy(options.spin);
    body.keepPose();
    body.poseChanged();
    body.place(1);
    this.live.add(body);
    this.world.obstacles ??= (region, out) => this.collectObstacles(region, out);
    if (skin) {
      this.skins.set(body, skin);
      skin.attach(body);
    }
    if (this.solver) this.register(body);
    this.makeRoom(body);
    return body;
  }

  private register(body: LooseBody): void {
    body.id = this.solver!.addBody(body);
    this.solver!.setEnabled(body.id, false);
  }

  /** Acima do limite sai o que esta parado ha mais tempo; se nenhum parou, o mais antigo. */
  private makeRoom(newest: LooseBody): void {
    while (this.live.size > this.options.maxBodies) {
      let worst: LooseBody | null = null, score = -1;
      for (const body of this.live) {
        const s = body.sleeping ? 1e6 + body.restedFor : body.age;
        if (body !== newest && s > score) { worst = body; score = s; }
      }
      if (!worst) return;
      this.remove(worst);
    }
  }

  private hit(body: LooseBody, { center, radius, speed, maxImpulse }: Blow): void {
    const b = body.bounds, clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const near = new Vector3(clamp(center.x, b.minX, b.maxX), clamp(center.y, b.minY, b.maxY), clamp(center.z, b.minZ, b.maxZ));
    const proximity = 1 - near.distanceTo(center) / radius;
    if (proximity <= 0) return;
    const away = new Vector3().subVectors(body.position, center);
    if (away.lengthSq() < 1e-4) away.set(0, 1, 0);
    away.normalize();
    away.y += 0.35;
    // No ponto mais proximo, e nao no centro: e o que faz o pedaco sair girando.
    near.lerp(body.position, 0.75);
    this.nudge(body, away.multiplyScalar(proximity * Math.min(speed, maxImpulse / body.mass.mass)), near);
  }

  private wakeTouched(): void {
    const { touched } = this;
    if (touched.length === 0) return;
    this.touched = [];
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < touched.length; i++) {
      min[i % 3] = Math.min(min[i % 3], touched[i]);
      max[i % 3] = Math.max(max[i % 3], touched[i]);
    }
    for (const body of this.live) {
      const b = body.bounds;
      if (!body.id || !body.sleeping || b.minX > max[0] + 2 || b.maxX < min[0] - 1 || b.minY > max[1] + 2 || b.maxY < min[1] - 1
        || b.minZ > max[2] + 2 || b.maxZ < min[2] - 1) continue;
      for (let i = 0; i < touched.length; i += 3) {
        const x = touched[i], y = touched[i + 1], z = touched[i + 2];
        if (x + 2 < b.minX || x - 1 > b.maxX || y + 2 < b.minY || y - 1 > b.maxY || z + 2 < b.minZ || z - 1 > b.maxZ) continue;
        this.solver!.wake(body.id);
        body.sleeping = false;
        break;
      }
    }
  }

  // ─── Passo ───────────────────────────────────────────────────────────────

  private simulate(solver: PhysicsSolver, terrain: TerrainColliders): void {
    const dt = this.step, deadline = performance.now() + this.options.terrainBudgetMs;
    this.clock += dt;
    this.stepCount++;
    if (this.blows.length > 0) this.blows = this.blows.filter((blow) => blow.until > this.clock);
    this.moveWalker(solver);

    for (const body of this.live) {
      body.age += dt;
      body.sleeping = !body.held && solver.isSleeping(body.id);
      body.restedFor = body.sleeping || body.held ? body.restedFor + dt : 0;
      const b = body.bounds;
      if (body.sleeping) {
        // Parado, ele so diz que o terreno em volta continua em uso.
        if (this.stepCount % 60 === 0) terrain.require([b.minX - 1, b.minY - 1, b.minZ - 1], [b.maxX + 1, b.maxY + 1, b.maxZ + 1], this.stepCount, 0);
        continue;
      }
      const reach = 1 + 2 * dt * (body.velocity.length() + this.options.gravity * this.unit * dt);
      const whole = terrain.require([b.minX - reach, b.minY - reach, b.minZ - reach], [b.maxX + reach, b.maxY + reach, b.maxZ + reach], this.stepCount, deadline);
      body.held = !whole;
      solver.setEnabled(body.id, whole);
    }
    this.buildAhead(terrain, deadline);

    solver.step(dt);

    const hits: BodyImpact[] = [];
    for (const body of this.live) {
      body.keepPose();
      if (body.held || body.sleeping) continue;
      solver.read(body.id, body.position, body.rotation);
      // O que o passo mudou alem da gravidade veio de um contato.
      this.a.copy(body.velocity).setY(body.velocity.y - this.options.gravity * this.unit * dt);
      solver.velocity(body.id, body.velocity);
      body.poseChanged();
      const speed = this.a.distanceTo(body.velocity) / this.unit;
      if (speed > IMPACT_SPEED) hits.push({ body, speed, at: new Vector3(body.position.x, body.bounds.minY, body.position.z) });
    }
    // Fora do laco: quem ouve pode por ou tirar corpos.
    for (const hit of hits) if (this.live.has(hit.body)) this.events.emit('body:impact', hit);
    if (this.stepCount % 30 === 0) {
      this.sweep();
      terrain.forget(this.stepCount);
    }
  }

  /** Com o tempo que sobrou, monta o terreno por onde os corpos vao passar no proximo quarto de segundo. */
  private buildAhead(terrain: TerrainColliders, deadline: number): void {
    for (const { sleeping, held, bounds: b, velocity: v } of this.live) {
      if (performance.now() > deadline) return;
      if (sleeping || held) continue;
      const t = 0.25, fall = 0.5 * this.options.gravity * this.unit * t * t, low = v.y * t - fall;
      terrain.require(
        [b.minX + Math.min(0, v.x * t) - 4, b.minY + Math.min(0, low) - 4, b.minZ + Math.min(0, v.z * t) - 4],
        [b.maxX + Math.max(0, v.x * t) + 4, b.maxY + Math.max(0, v.y * t) + 4, b.maxZ + Math.max(0, v.z * t) + 4], this.stepCount, deadline);
    }
  }

  /** Tira quem foi longe demais, caiu do mundo, ficou preso ou ja descansou o bastante. */
  private sweep(): void {
    const { maxDistance, restSeconds } = this.options, eye = this.world.viewpoint, floor = (this.world.chunkYMin * this.world.chunkSize) - 8 * this.unit;
    const crumb = Math.max(1, 0.003 * this.unit ** 3);
    for (const body of [...this.live]) {
      const rest = this.unit > 1 && body.piece.count <= crumb ? CRUMB_SECONDS : restSeconds ?? Infinity;
      const { x, y, z } = body.position;
      if (y < floor || !Number.isFinite(x + y + z) || Math.hypot(x - eye.x, y - eye.y, z - eye.z) > maxDistance * this.unit
        || body.restedFor > (body.held ? HELD_SECONDS : rest)) this.remove(body);
    }
  }

  // ─── Quem anda ───────────────────────────────────────────────────────────

  private moveWalker(solver: PhysicsSolver): void {
    const { walker } = this;
    if (!walker || !walker.collides) { solver.setCharacter(null, this.b); return; }
    const box = walker.body.getBounds(), u = this.unit;
    // Menor que o corpo de verdade: quem o para e a colisao dele. Isto e so para nada atravessa-lo.
    const width = box.maxX - box.minX, height = box.maxY - box.minY, trim = 0.15 * width;
    this.a.set((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2 + 0.04 * height, (box.minZ + box.maxZ) / 2);
    solver.setCharacter(this.a, this.b.set(width / 2 - trim, height * 0.44, (box.maxZ - box.minZ) / 2 - trim));

    const { pressing } = walker, amount = Math.hypot(pressing.x, pressing.z);
    if (amount < 1e-5) return;
    const dx = pressing.x / amount, dz = pressing.z / amount, gap = 0.3 * u;
    const probe: AABB = {
      minX: box.minX + Math.min(0, dx * gap), maxX: box.maxX + Math.max(0, dx * gap),
      minY: box.minY + 0.05 * u, maxY: box.maxY,
      minZ: box.minZ + Math.min(0, dz * gap), maxZ: box.maxZ + Math.max(0, dz * gap)
    };
    for (const body of this.live) {
      const found: AABB[] = [];
      this.sample(body, probe, found);
      if (found.length === 0) continue;
      const along = body.velocity.x * dx + body.velocity.z * dz, wanted = 2 * u - along;
      if (wanted <= 0) continue;
      const change = Math.min(wanted, this.options.pushForce * u * this.step / body.mass.mass);
      // Na altura do peito, ou no alto do que for mais baixo que isso.
      const height = Math.min(body.bounds.maxY, Math.max(body.position.y, box.minY + 0.6 * (box.maxY - box.minY)));
      this.nudge(body, new Vector3(dx * change, 0, dz * change), new Vector3(body.position.x, height, body.position.z));
    }
  }

  private collectObstacles(region: AABB, out: AABB[]): void {
    for (const body of this.live) this.sample(body, region, out);
  }

  /** O corpo dentro de `region`, em cubos alinhados ao mundo: um giro qualquer vira degraus que da para pisar. */
  private sample(body: LooseBody, region: AABB, out: AABB[]): void {
    const b = body.bounds, g = this.unit >= 8 ? 1 : this.unit >= 2 ? 0.5 : 0.25;
    const x0 = Math.floor(Math.max(b.minX, region.minX) / g), x1 = Math.ceil(Math.min(b.maxX, region.maxX) / g);
    const y0 = Math.floor(Math.max(b.minY, region.minY) / g), y1 = Math.ceil(Math.min(b.maxY, region.maxY) / g);
    const z0 = Math.floor(Math.max(b.minZ, region.minZ) / g), z1 = Math.ceil(Math.min(b.maxZ, region.maxZ) / g);
    for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      if (body.blockAt((x + 0.5) * g, (y + 0.5) * g, (z + 0.5) * g) === AIR) continue;
      out.push({ minX: x * g, minY: y * g, minZ: z * g, maxX: (x + 1) * g, maxY: (y + 1) * g, maxZ: (z + 1) * g });
    }
  }

  // ─── Perda de apoio ──────────────────────────────────────────────────────

  private voxelEdited(x: number, y: number, z: number, was: number, now: number): void {
    const before = blockRegistry.isSolid(was), after = blockRegistry.isSolid(now), stops = stopsBodies(now);
    if (stopsBodies(was) !== stops) {
      this.terrain?.voxelEdited(x, y, z, stops);
      if (this.live.size > 0) this.touched.push(x, y, z);
    }
    if (before === after) return;
    if (this.detaching) return;
    this.search?.voxelEdited(x, y, z);
    if (before && this.support) this.removed.push(x, y, z);
  }

  private runJobs(): void {
    const deadline = performance.now() + this.options.jobBudgetMs;
    do {
      this.idle = false;
      this.job.next();
    } while (!this.idle && performance.now() < deadline);
  }

  /** Nunca termina: cada `yield` devolve o tick, com `idle` quando nao ha nada a fazer. */
  private *watchSupport(): Sliced<never> {
    for (;;) {
      const { removed } = this;
      if (removed.length > 0) {
        this.removed = [];
        for (let i = 0; i < removed.length; i += 3) {
          neighboursOf(this.world, removed[i], removed[i + 1], removed[i + 2], this.seeds);
          if (i % 768 === 765) yield;
        }
      }
      const { seeds } = this;
      if (seeds.length === 0) {
        this.search = null;
        this.idle = true;
        yield;
        continue;
      }

      const far: number[] = [];
      const search = this.search = new SupportSearch(this.world, {
        maxVoxels: this.options.maxSupportVoxels, clingReach: Math.ceil(this.options.clingReach * this.unit),
        clingGap: this.unit === 1 ? 0 : 6,
        cornersJoinSameOnly: this.unit === 1
      }, seeds[seeds.length - 3], seeds[seeds.length - 2], seeds[seeds.length - 1]);
      let turns = 0;
      while (seeds.length > 0 && !search.stale) {
        const z = seeds.pop()!, y = seeds.pop()!, x = seeds.pop()!;
        if (!search.covers(x, y, z)) { far.push(x, y, z); continue; }
        const group = yield* search.from(x, y, z);
        if (search.stale || (group && !(yield* this.detach(search, group)))) seeds.push(x, y, z);
        else if (++turns % 64 === 0) yield;
      }
      seeds.push(...far);
      yield;
    }
  }

  /** Tira o grupo da grade e o poe no mundo como corpo, no mesmo tick. `false` se algo mudou no caminho. */
  private *detach(search: SupportSearch, group: LooseGroup): Sliced<boolean> {
    const { piece, origin } = yield* gatherPiece(group.cells, (x, y, z) => this.world.getBlock(x, y, z));
    const boxes = yield* coverWithBoxes(piece, this.options.maxBoxes);
    const mass = massOf(piece, this.unit);
    const skin = this.view ? yield* this.view.build(piece, origin) : null;
    yield;
    if (search.stale) {
      skin?.dispose();
      return false;
    }
    this.detaching = true;
    this.world.clearVoxels(group.cells);
    this.detaching = false;
    for (const value of group.left) this.seeds.push(value);

    const body = this.add(piece, mass, boxes, origin.add(mass.center), skin);
    this.events.emit('body:detached', body);
    for (const blow of this.blows) this.hit(body, blow);
    return true;
  }
}
