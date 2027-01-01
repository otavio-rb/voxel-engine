import HeadlessControls from './HeadlessControls';
import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import ProceduralWorld from '../world/ProceduralWorld';
import { AABB, KinematicBody } from '../physics/AABBPhysics';
import { blockRegistry } from '../blocks/BlockRegistry';
import { approach, type Gait } from './Gait';

export type PlayerMode = 'normal' | 'debug';

export interface PlayerDimensions {
  width: number;
  height: number;
  eyeHeight: number;
}

export interface PlayerOptions {
  camera: PerspectiveCamera;
  world: ProceduralWorld;
  mode?: PlayerMode;
  /**
   * Quantos voxels cabem em um bloco (um metro). 1 e o voxel classico; 8 significa
   * minivoxels de 1/8 de bloco. O grid de voxels continua sendo a unidade da cena,
   * entao o jogador e a fisica e que crescem nessa proporcao.
   */
  voxelsPerBlock?: number;
  /**
   * Escala relativa do corpo do jogador (1.0 = proporção humana padrão;
   * valores menores como 0.35 criam um personagem menor adequado para mundos micro-voxel).
   */
  scale?: number;
  /** Custom player collider dimensions (in world voxel units). */
  dimensions?: Partial<PlayerDimensions>;
  /** Maximum obstacle height (in world voxel units) the player steps up automatically when grounded. */
  stepHeight?: number;
  /**
   * Para mundos de voxel pequeno, em que o chao e uma escada de degraus minusculos: o corpo desce
   * desniveis de ate `stepHeight` sem cair (ver `KinematicBody.followGround`) e os olhos
   * acompanham cada degrau com suavizacao, em vez de pular junto com ele. Default false.
   */
  followGround?: boolean;
  /** Optional movement parameter overrides applied on top of `scaleMovement(voxelsPerBlock)`. */
  movement?: Partial<MovementTable>;
  /**
   * World Y threshold below which the player is automatically teleported back to origin spawn.
   * Default `-500 * voxelsPerBlock`. Pass `null` to disable void reset.
   */
  voidResetY?: number | null;
}

/**
 * Default human-scale movement profile (units: blocks and ticks of 50 ms) — fully
 * overridable per instance via `PlayerOptions.movement`, or replace `Player` with your own
 * class built on `KinematicBody` for a different feel entirely. The numbers below happen to
 * match Minecraft 1.8's formulas (a well-documented, well-tuned walking/jumping feel —
 * see https://www.mcpk.wiki/wiki/Horizontal_Movement_Formulas and
 * https://www.mcpk.wiki/wiki/Vertical_Movement_Formulas), not because the engine assumes
 * Minecraft-style gameplay.
 */
export const MOVEMENT = {
  TICK_MS: 50,
  GRAVITY: 0.08,
  VERTICAL_DRAG: 0.98,
  JUMP_VELOCITY: 0.42,
  SPRINT_JUMP_BOOST: 0.2,
  /** Ticks before holding jump triggers another jump. */
  JUMP_COOLDOWN: 10,
  /** Horizontal momentum kept each tick while airborne (multiplied by slipperiness on ground). */
  AIR_MOMENTUM: 0.91,
  WALK_SPEED: 0.1,
  SPRINT_MULTIPLIER: 1.3,
  SNEAK_MULTIPLIER: 0.3,
  /** Every movement input is scaled by 0.98, which is why 45° strafing is faster. */
  INPUT_FACTOR: 0.98,
  AIR_ACCELERATION: 0.02,
  SPRINT_AIR_ACCELERATION: 0.026,
  /** (0.6 * 0.91)³: ground acceleration is `speed * this / (slipperiness * 0.91)³`. */
  GROUND_ACCEL_NUMERATOR: 0.16277136,
  /** Velocities below this are zeroed at the start of each tick (1.8 value). */
  MOMENTUM_THRESHOLD: 0.005,
  FLUID_ACCELERATION: 0.02,
  WATER_DRAG: 0.8,
  LAVA_DRAG: 0.5,
  FLUID_SINK: 0.02,
  FLUID_SWIM_UP: 0.04,
  /** Boost when pushing against a wall at the fluid surface, to climb out. */
  FLUID_JUMP_OUT: 0.3,
  /** Stop sprinting when forward input drops below this. */
  SPRINT_MIN_FORWARD: 0.8,
  /** Max ticks between two forward presses to start sprinting. */
  DOUBLE_TAP_TICKS: 7,
  SNEAK_EYE_DROP: 0.08,
  SPRINT_FOV_MULTIPLIER: 1.15,
  /** View bobbing (EntityRenderer.setupViewBobbing): stride = distance walked × this. */
  BOB_STRIDE: 0.6,
  BOB_MAX: 0.1,
  BOB_SMOOTHING: 0.4,
  FALL_TILT_SMOOTHING: 0.8,
  /** Free-fly (debug) speed per tick. */
  FLY_SPEED: 1.8
} as const;

export type MovementTable = { -readonly [K in keyof typeof MOVEMENT]: number };

/** Grandezas de MOVEMENT que sao comprimentos (por tick) e portanto escalam com o voxel. */
const MOVEMENT_LENGTHS = [
  'GRAVITY', 'JUMP_VELOCITY', 'SPRINT_JUMP_BOOST', 'WALK_SPEED', 'AIR_ACCELERATION',
  'SPRINT_AIR_ACCELERATION', 'MOMENTUM_THRESHOLD', 'FLUID_ACCELERATION', 'FLUID_SINK',
  'FLUID_SWIM_UP', 'FLUID_JUMP_OUT', 'SNEAK_EYE_DROP', 'BOB_MAX', 'FLY_SPEED'
] as const satisfies ReadonlyArray<keyof typeof MOVEMENT>;

/**
 * Reescala MOVEMENT para um mundo cujos voxels sao menores que um bloco.
 *
 * So comprimentos escalam. Arrastos, multiplicadores, suavizacoes e contagens de tick
 * sao adimensionais e precisam ficar parados, senao a fisica do MC 1.8 deixa de valer.
 * BOB_STRIDE e fase-por-comprimento, logo escala ao contrario, para que o balanco da
 * caminhada mantenha a mesma frequencia visual.
 */
export function scaleMovement(voxelsPerBlock: number, playerScale: number = 1): MovementTable {
  const table = { ...MOVEMENT } as MovementTable;
  const factor = voxelsPerBlock * playerScale;
  if (factor === 1) return table;
  for (const key of MOVEMENT_LENGTHS) table[key] = MOVEMENT[key] * factor;
  table.BOB_STRIDE = MOVEMENT.BOB_STRIDE / factor;
  return table;
}

/** `setGravity` keeps the engine's historical unit, where 0.008 means 1 G. */
const GRAVITY_UNIT = 0.008;

/** Rapidez (1/s) com que os olhos alcancam o corpo depois de um degrau: assenta em ~0,2 s. */
const STEP_EASE = 20;
/** Atraso maximo dos olhos, em blocos. */
const STEP_EASE_MAX = 0.6;

/** 60 Hz step used by `externalVelocity`, which effects feed in per-frame units. */
const EXTERNAL_STEP_MS = 1000 / 60;

export default class Player {
  public readonly camera: PerspectiveCamera;
  public readonly controls: HeadlessControls;
  public readonly world: ProceduralWorld;
  public readonly body: KinematicBody;

  private readonly keys: Record<string, boolean> = {};
  /** Direcao de um controle analogico, somada as teclas: `x` para a direita, `z` para a frente. */
  private readonly analog = { x: 0, z: 0 };
  /** Voxels por bloco; 1 no voxel classico. Ver PlayerOptions.voxelsPerBlock. */
  public readonly voxelsPerBlock: number;
  /** Escala relativa do corpo do jogador. */
  public playerScale: number;
  /**
   * Velocidade de voo livre, em unidades de mundo por tick de 50 ms. Default: o valor do
   * MC 1.8 escalado (1.8 blocos/tick, ~36 blocos/s).
   */
  public flySpeed: number;
  /** Mutable movement physics table for this player instance. */
  public mv: MovementTable;
  private readonly dimensions: PlayerDimensions;
  public voidResetY: number | null;
  private canMove = true;
  private mode: PlayerMode;
  /** Velocity pushed by effects (wind, explosions), in blocks per 60 Hz frame. */
  public externalVelocity = new Vector3();
  private readonly pendingExternal = new Vector3();
  private shakeIntensity = 0;

  // ── Fixed 20 TPS simulation, interpolated for rendering ──────────────────
  private tickAccumulator = 0;
  private tickCount = 0;
  private readonly prevPosition = new Vector3();
  private renderT = 1;

  // ── Movement state ───────────────────────────────────────────────────────
  private sprinting = false;
  private sneaking = false;
  private jumpTicks = 0;
  private collidedHorizontally = false;
  /** O que a colisao tirou do ultimo passo, em voxels: para onde o jogador empurra o que esta na frente. */
  public readonly pressing = new Vector3();
  private lastForwardTapTick = -Infinity;
  private sprintRequested = false;

  // ── Camera feel ──────────────────────────────────────────────────────────
  private baseFov: number;
  private fovMultiplier = 1;
  private eyeDrop = 0;
  /** Distancia vertical dos olhos ate o lugar deles no corpo, e a velocidade dela por segundo. */
  private stepOffset = 0;
  private stepOffsetSpeed = 0;

  /** Sway the camera while walking, like Minecraft's "View Bobbing" option. */
  public viewBobbing = true;
  private distanceWalked = 0;
  private prevDistanceWalked = 0;
  private bobAmount = 0;
  private prevBobAmount = 0;
  private fallTilt = 0;
  private prevFallTilt = 0;
  private readonly basePosition = new Vector3();
  private readonly baseQuaternion = new Quaternion();
  private viewEffectsApplied = false;

  /** Ver `setGait`. */
  private gait: Gait | null = null;
  /** Quanto do balanco de corrida esta ligado, de 0 a 1. */
  private runAmount = 0;
  private readonly wish = new Vector3();

  constructor({
    camera,
    world,
    mode = 'debug',
    voxelsPerBlock = 1,
    scale = 1,
    dimensions,
    stepHeight,
    followGround = false,
    movement,
    voidResetY
  }: PlayerOptions) {
    this.voxelsPerBlock = voxelsPerBlock;
    this.playerScale = scale;
    const factor = voxelsPerBlock * scale;
    this.mv = { ...scaleMovement(voxelsPerBlock, scale), ...movement };
    this.flySpeed = this.mv.FLY_SPEED;
    this.dimensions = {
      width:     dimensions?.width     ?? 0.6 * factor,
      height:    dimensions?.height    ?? 1.8 * factor,
      eyeHeight: dimensions?.eyeHeight ?? 1.62 * factor
    };
    this.voidResetY = voidResetY === undefined ? -500 * voxelsPerBlock : voidResetY;
    this.camera = camera;
    this.camera.rotation.order = 'YXZ';
    this.world = world;
    this.mode = mode;
    this.baseFov = camera.fov;

    this.controls = new HeadlessControls(camera);

    this.body = new KinematicBody({
      dimensions: { width: this.dimensions.width, height: this.dimensions.height },
      eyeHeight: this.dimensions.eyeHeight,
      stepHeight: stepHeight ?? 0.6 * factor,
      gravity: GRAVITY_UNIT,
      unitScale: factor
    });
    this.body.followGround = followGround;

    this.camera.position.set(2 * voxelsPerBlock, 41.6 * voxelsPerBlock, 2 * voxelsPerBlock);
    this.body.position.copy(this.camera.position);
    this.prevPosition.copy(this.body.position);
  }

  /**
   * Altera a escala do corpo e da física do jogador dinamicamente.
   */
  public setScale(scale: number): void {
    if (!Number.isFinite(scale) || scale <= 0.05) return;
    this.playerScale = scale;
    this.mv = scaleMovement(this.voxelsPerBlock, scale);
    if (this.gait) this.mv.TICK_MS = EXTERNAL_STEP_MS;
    this.flySpeed = this.mv.FLY_SPEED;
    const factor = this.voxelsPerBlock * scale;
    this.setDimensions({
      width:     0.6 * factor,
      height:    1.8 * factor,
      eyeHeight: 1.62 * factor
    });
    this.body.stepHeight = 0.6 * factor;
  }

  /**
   * Troca a fisica de ticks do mundo de blocos por uma em metros e segundos (ver `Gait`), ou volta
   * a ela com `null`. Corpo, passo automatico e `followGround` continuam os de sempre.
   */
  public setGait(gait: Gait | null): void {
    const changed = (gait === null) !== (this.gait === null);
    this.gait = gait;
    if (!changed) return;
    this.mv.TICK_MS = gait ? EXTERNAL_STEP_MS : MOVEMENT.TICK_MS;
    this.tickAccumulator = 0;
    this.body.velocity.set(0, 0, 0);
    this.bobAmount = this.prevBobAmount = this.fallTilt = this.prevFallTilt = 0;
    this.prevPosition.copy(this.body.position);
  }

  public getGait(): Readonly<Gait> | null {
    return this.gait;
  }

  /** Passos dados andando com um `Gait`, no ritmo do balanco da camera: um pe toca o chao a cada inteiro. */
  public get strides(): number {
    return this.distanceWalked;
  }

  /** Current motion in world units per tick (20 per second; 60 with a `Gait`). */
  public get velocity(): Vector3 {
    return this.body.velocity;
  }

  public get isGrounded(): boolean {
    return this.body.isGrounded;
  }

  public get isSprinting(): boolean {
    return this.sprinting;
  }

  public get isSneaking(): boolean {
    return this.sneaking;
  }

  public get stepHeight(): number {
    return this.body.stepHeight;
  }

  public set stepHeight(value: number) {
    this.body.stepHeight = value;
  }

  public getMode(): PlayerMode {
    return this.mode;
  }

  /** Com `keepFeet`, uma nova altura dos olhos sobe ou desce a camera em vez de afundar os pes. */
  public setDimensions(dims: Partial<PlayerDimensions>, keepFeet = false): void {
    if (keepFeet && dims.eyeHeight !== undefined) {
      const rise = dims.eyeHeight - this.dimensions.eyeHeight;
      this.body.position.y += rise;
      this.prevPosition.y += rise;
    }
    if (dims.width !== undefined) {
      this.dimensions.width = dims.width;
      this.body.dimensions.width = dims.width;
    }
    if (dims.height !== undefined) {
      this.dimensions.height = dims.height;
      this.body.dimensions.height = dims.height;
    }
    if (dims.eyeHeight !== undefined) {
      this.dimensions.eyeHeight = dims.eyeHeight;
      this.body.eyeHeight = dims.eyeHeight;
    }
  }

  public getDimensions(): Readonly<PlayerDimensions> {
    return this.dimensions;
  }

  /** Falso voando, quando ele atravessa tudo. */
  public get collides(): boolean {
    return this.mode === 'normal';
  }

  public setMode(mode: PlayerMode): void {
    this.mode = mode;
    this.body.velocity.set(0, 0, 0);
    this.sprinting = false;
    if (mode === 'debug') this.body.isGrounded = false;
  }

  public teleport(x: number, y: number, z: number, yaw?: number, pitch?: number): void {
    this.camera.position.set(x, y, z);
    this.body.position.copy(this.camera.position);
    this.prevPosition.copy(this.body.position);
    this.stepOffset = this.stepOffsetSpeed = 0;
    this.body.velocity.set(0, 0, 0);
    // Pushes queued before the teleport must not carry over
    this.externalVelocity.set(0, 0, 0);
    this.pendingExternal.set(0, 0, 0);
    if (yaw !== undefined || pitch !== undefined) {
      this.controls.setOrientation(yaw ?? 0, pitch ?? 0);
    }
  }

  /** Campo de visao vertical em repouso, em graus; correr o abre um pouco a partir dele. */
  public setFov(degrees: number): void {
    if (degrees === this.baseFov) return;
    this.baseFov = degrees;
    this.camera.fov = degrees * this.fovMultiplier;
    this.camera.updateProjectionMatrix();
  }

  /** Gravity in engine units (0.008 = 1 G, as used by dimensions). */
  public setGravity(value: number): void {
    this.body.gravity = value;
  }

  public applyForce(force: Vector3): void {
    if (Number.isFinite(force.x) && Number.isFinite(force.y) && Number.isFinite(force.z)) {
      this.externalVelocity.add(force);
    }
  }

  public addCameraShake(intensity: number): void {
    if (Number.isFinite(intensity) && intensity > 0) {
      this.shakeIntensity = Math.min(0.4, this.shakeIntensity + intensity);
    }
  }

  public onKeyDown(key: string): void {
    const k = key.toLowerCase();
    const isRepeat = this.keys[k];
    this.keys[k] = true;

    // Duplo toque em W inicia o sprint
    if (k === 'w' && !isRepeat) {
      if (this.tappedForward()) this.sprintRequested = true;
      this.lastForwardTapTick = this.tickCount;
    }

    if (k === ' ' && !isRepeat && this.tappedForward()) this.sprintRequested = true;
  }

  private tappedForward(): boolean {
    const ticks = this.mv.DOUBLE_TAP_TICKS * MOVEMENT.TICK_MS / this.mv.TICK_MS;
    return this.tickCount - this.lastForwardTapTick <= ticks;
  }

  public onKeyUp(key: string): void {
    this.keys[key.toLowerCase()] = false;
  }

  /** Andar com intensidade, de -1 a 1 por eixo. Vale ate a proxima chamada ou ate soltar a trava. */
  public setMove(x: number, z: number): void {
    const size = Math.max(1, Math.hypot(x, z));
    this.analog.x = Number.isFinite(x) ? x / size : 0;
    this.analog.z = Number.isFinite(z) ? z / size : 0;
  }

  public onMouseMove(movementX: number, movementY: number): void {
    this.controls.onMouseMove(movementX, movementY);
  }

  public setLock(locked: boolean): void {
    this.canMove = locked;
    if (locked) {
      this.controls.lock();
    } else {
      this.controls.unlock();
      Object.keys(this.keys).forEach((k) => (this.keys[k] = false));
      this.setMove(0, 0);
      this.sprinting = false;
    }
  }

  /** Advances the simulation; called at the engine's fixed rate. */
  public update(deltaMs: number): void {
    if (!this.canMove) return;

    // Effects push in 60 Hz frame units: accumulate them as displacement for the next tick.
    const steps = deltaMs / EXTERNAL_STEP_MS;
    this.pendingExternal.addScaledVector(this.externalVelocity, steps * this.voxelsPerBlock);
    this.externalVelocity.multiplyScalar(Math.pow(0.9, steps));
    if (this.externalVelocity.lengthSq() < 0.00001) {
      this.externalVelocity.set(0, 0, 0);
    }

    this.tickAccumulator += deltaMs;
    while (this.tickAccumulator >= this.mv.TICK_MS) {
      this.tickAccumulator -= this.mv.TICK_MS;
      this.prevPosition.copy(this.body.position);
      this.tick();
      this.pendingExternal.set(0, 0, 0);
    }
  }

  /**
   * Places the camera between the last two ticks. `extraMs` is the time elapsed since
   * the last `update`, so motion stays smooth at any frame rate.
   */
  public render(extraMs: number, frameDeltaMs: number): void {
    const t = Math.min(1, Math.max(0, (this.tickAccumulator + extraMs) / this.mv.TICK_MS));
    this.renderT = t;
    this.camera.position.lerpVectors(this.prevPosition, this.body.position, t);

    const smoothing = 1 - Math.exp(-frameDeltaMs / 60);
    const targetDrop = this.sneaking && this.mode === 'normal' ? this.mv.SNEAK_EYE_DROP : 0;
    this.eyeDrop += (targetDrop - this.eyeDrop) * smoothing;
    this.camera.position.y -= this.eyeDrop;
    this.camera.position.y += this.easeStep(frameDeltaMs / 1000);
    if (this.stepOffset > 0) this.keepEyesBelowCeiling();

    const targetFov = this.sprinting ? this.gait?.runFov ?? this.mv.SPRINT_FOV_MULTIPLIER : 1;
    const nextFov = this.fovMultiplier + (targetFov - this.fovMultiplier) * smoothing;
    if (Math.abs(nextFov - this.fovMultiplier) > 1e-4) {
      this.fovMultiplier = nextFov;
      this.camera.fov = this.baseFov * this.fovMultiplier;
      this.camera.updateProjectionMatrix();
    }

    if (this.shakeIntensity > 0.001) {
      this.shakeIntensity *= Math.pow(0.82, frameDeltaMs / EXTERNAL_STEP_MS);
    }
  }

  /**
   * Mola criticamente amortecida ate zero, resolvida na forma exata: o resultado nao depende de
   * em quantos quadros o tempo foi dividido.
   */
  private easeStep(seconds: number): number {
    if (this.stepOffset === 0 && this.stepOffsetSpeed === 0) return 0;
    const ease = this.gait?.eyeEase ?? STEP_EASE;
    const pull = (this.stepOffsetSpeed + ease * this.stepOffset) * seconds;
    const decay = Math.exp(-ease * seconds);
    this.stepOffset = (this.stepOffset + pull) * decay;
    this.stepOffsetSpeed = (this.stepOffsetSpeed - ease * pull) * decay;
    if (Math.abs(this.stepOffset) < 1e-4 && Math.abs(this.stepOffsetSpeed) < 1e-3) {
      this.stepOffset = this.stepOffsetSpeed = 0;
    }
    return this.stepOffset;
  }

  /** Descendo sob teto baixo, os olhos atrasados ficariam dentro dele: param logo abaixo. */
  private keepEyesBelowCeiling(): void {
    const eye = this.camera.position, gap = 0.05 * this.voxelsPerBlock * this.playerScale;
    const x = Math.floor(eye.x), z = Math.floor(eye.z), rest = eye.y - this.stepOffset;
    for (let y = Math.floor(rest); y <= Math.floor(eye.y + gap); y++) {
      if (!this.world.isBlockSolid(x, y, z)) continue;
      eye.y = Math.max(rest, y - gap);
      this.stepOffset = eye.y - rest;
      return;
    }
  }

  /**
   * O corpo andou `dy` na vertical sem sair do chao. A fisica ja esta la; a posicao de onde a
   * camera interpola sobe junto e os olhos descontam o mesmo tanto, entao este quadro nao pula.
   */
  private absorbStep(dy: number): void {
    const limit = this.gait ? this.gait.eyeLag * this.voxelsPerBlock : STEP_EASE_MAX * this.voxelsPerBlock * this.playerScale;
    const offset = Math.max(-limit, Math.min(limit, this.stepOffset - dy));
    // So o que coube no limite: o resto a camera percorre ao longo do tick, como sempre.
    this.prevPosition.y += this.stepOffset - offset;
    this.stepOffset = offset;
  }

  /**
   * Adds purely visual camera motion (view bobbing, fall tilt, shake) right before drawing.
   * Call `clearViewEffects` after rendering so aiming and physics keep the clean pose.
   */
  public applyViewEffects(): void {
    if (this.viewEffectsApplied) return;
    this.basePosition.copy(this.camera.position);
    this.baseQuaternion.copy(this.camera.quaternion);
    this.viewEffectsApplied = true;

    if (this.viewBobbing && this.gait) {
      const t = this.renderT, s = this.voxelsPerBlock;
      const phase = (this.prevDistanceWalked + (this.distanceWalked - this.prevDistanceWalked) * t) * Math.PI;
      const bob = this.prevBobAmount + (this.bobAmount - this.prevBobAmount) * t;
      // Uma onda inteira por passo para cima, uma a cada dois passos para o lado, sem bicos.
      this.camera.translateX(Math.sin(phase) * bob * this.gait.bobSide * s);
      this.camera.position.y -= Math.cos(phase * 2) * bob * this.gait.bobUp * s;
    } else if (this.viewBobbing) {
      const t = this.renderT;
      const stride = this.distanceWalked - this.prevDistanceWalked;
      const phase = -(this.distanceWalked + stride * t) * Math.PI;
      const bob = this.prevBobAmount + (this.bobAmount - this.prevBobAmount) * t;
      const tilt = this.prevFallTilt + (this.fallTilt - this.prevFallTilt) * t;

      // Deslocamento lateral/vertical no espaço da câmera
      this.camera.translateX(-Math.sin(phase) * bob * 0.5);
      this.camera.translateY(Math.abs(Math.cos(phase) * bob));

      // Graus por BLOCO de amplitude: com `bob` em voxels, a 25 por metro a tela rolava 15 graus.
      const deg = Math.PI / 180 / (this.voxelsPerBlock * this.playerScale);
      const pitch = -(Math.abs(Math.cos(phase - 0.2) * bob) * 5 * deg + tilt * Math.PI / 180);
      const roll = -Math.sin(phase) * bob * 3 * deg;
      this.camera.rotateX(pitch);
      this.camera.rotateZ(roll);
    }

    if (this.shakeIntensity > 0.001) {
      const shake = this.shakeIntensity * this.voxelsPerBlock;
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
      this.camera.position.z += (Math.random() - 0.5) * shake;
    }
  }

  public clearViewEffects(): void {
    if (!this.viewEffectsApplied) return;
    this.camera.position.copy(this.basePosition);
    this.camera.quaternion.copy(this.baseQuaternion);
    this.viewEffectsApplied = false;
  }

  private tick(): void {
    this.tickCount++;
    this.prevDistanceWalked = this.distanceWalked;
    this.prevBobAmount = this.bobAmount;
    this.prevFallTilt = this.fallTilt;

    const pos = this.body.position;
    this.world.setUnderwater(
      blockRegistry.isSwimmable(this.world.getBlock(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z)))
    );

    if (this.mode === 'debug') {
      this.tickFlying();
    } else {
      this.tickWalking();
    }

    // Reset de queda abismal (quando configurado)
    if (this.voidResetY !== null && pos.y < this.voidResetY) {
      this.teleport(0, 41.6 * this.voxelsPerBlock, 0);
    }
  }

  /** Free noclip flight (mode 'debug'). */
  private tickFlying(): void {
    if (this.gait) return this.tickGaitFlying(this.gait);
    const { forward, right } = this.horizontalAxes();
    const dir = new Vector3()
      .addScaledVector(forward, this.moveForward())
      .addScaledVector(right, this.moveRight());
    if (dir.lengthSq() > 1) dir.normalize();

    const pos = this.body.position;
    pos.addScaledVector(dir, this.flySpeed).add(this.pendingExternal);
    if (this.keys[' ']) pos.y += this.flySpeed;
    if (this.keys['shift'] || this.keys['control']) pos.y -= this.flySpeed;
    this.sprinting = false;
    this.sneaking = false;
    this.updateBobbing();
  }

  /** One tick of Minecraft 1.8 walking physics (EntityLivingBase.moveEntityWithHeading). */
  private tickWalking(): void {
    if (this.gait) return this.tickGait(this.gait);
    const m = this.body.velocity;
    const gravityScale = this.body.gravity / GRAVITY_UNIT;

    if (Math.abs(m.x) < this.mv.MOMENTUM_THRESHOLD) m.x = 0;
    if (Math.abs(m.y) < this.mv.MOMENTUM_THRESHOLD) m.y = 0;
    if (Math.abs(m.z) < this.mv.MOMENTUM_THRESHOLD) m.z = 0;

    // ── Input ──────────────────────────────────────────────────────────────
    this.sneaking = !!this.keys['shift'];
    let forward = this.moveForward();
    let strafe = this.moveRight();
    if (this.sneaking) {
      forward *= this.mv.SNEAK_MULTIPLIER;
      strafe *= this.mv.SNEAK_MULTIPLIER;
    }

    const wantsSprint = this.sprintRequested || !!this.keys['control'];
    this.sprintRequested = false;
    if (!this.sprinting && wantsSprint && forward >= this.mv.SPRINT_MIN_FORWARD) {
      this.sprinting = true;
    }
    if (this.sprinting && (forward < this.mv.SPRINT_MIN_FORWARD || this.collidedHorizontally)) {
      this.sprinting = false;
    }

    forward *= this.mv.INPUT_FACTOR;
    strafe *= this.mv.INPUT_FACTOR;

    const inWater = this.isInFluid((id) => blockRegistry.isSwimmable(id));
    const inLava = !inWater && this.isInFluid((id) => blockRegistry.isFluid(id) && !blockRegistry.isSwimmable(id));

    // ── Jump ───────────────────────────────────────────────────────────────
    if (this.jumpTicks > 0) this.jumpTicks--;
    if (this.keys[' ']) {
      if (inWater || inLava) {
        m.y += this.mv.FLUID_SWIM_UP;
      } else if (this.body.isGrounded && this.jumpTicks === 0) {
        m.y = this.mv.JUMP_VELOCITY;
        if (this.sprinting) {
          m.addScaledVector(this.horizontalAxes().forward, this.mv.SPRINT_JUMP_BOOST);
        }
        this.jumpTicks = this.mv.JUMP_COOLDOWN;
      }
    } else {
      this.jumpTicks = 0;
    }

    // ── Move ───────────────────────────────────────────────────────────────
    m.y += this.pendingExternal.y * 3;

    if (inWater || inLava) {
      const startY = this.body.position.y;
      this.moveRelative(strafe, forward, this.mv.FLUID_ACCELERATION);
      this.move();

      const drag = inWater ? this.mv.WATER_DRAG : this.mv.LAVA_DRAG;
      m.multiplyScalar(drag);
      m.y -= this.mv.FLUID_SINK * gravityScale;

      // Sair da água empurrando contra uma borda
      const climbY = m.y + 0.6 * this.voxelsPerBlock - (this.body.position.y - startY);
      if (this.collidedHorizontally && this.isOffsetFree(m.x, climbY, m.z)) {
        m.y = this.mv.FLUID_JUMP_OUT;
      }
      this.updateBobbing();
      return;
    }

    const momentum = this.body.isGrounded
      ? this.groundSlipperiness() * this.mv.AIR_MOMENTUM
      : this.mv.AIR_MOMENTUM;
    const acceleration = this.body.isGrounded
      ? this.mv.WALK_SPEED * (this.sprinting ? this.mv.SPRINT_MULTIPLIER : 1) *
        (this.mv.GROUND_ACCEL_NUMERATOR / (momentum * momentum * momentum))
      : (this.sprinting ? this.mv.SPRINT_AIR_ACCELERATION : this.mv.AIR_ACCELERATION);

    this.moveRelative(strafe, forward, acceleration);
    this.move();

    m.y -= this.mv.GRAVITY * gravityScale;
    m.y *= this.mv.VERTICAL_DRAG;
    m.x *= momentum;
    m.z *= momentum;
    this.updateBobbing();
  }

  // ─── Movimento em metros e segundos (Gait) ───────────────────────────────

  /** Para onde o jogador quer ir, no plano, com tamanho de 0 a 1. */
  private wishDirection(): Vector3 {
    const { forward, right } = this.horizontalAxes();
    this.wish.set(0, 0, 0).addScaledVector(forward, this.moveForward()).addScaledVector(right, this.moveRight());
    if (this.wish.lengthSq() > 1) this.wish.normalize();
    return this.wish;
  }

  private tickGaitFlying(gait: Gait): void {
    const dt = this.mv.TICK_MS / 1000, m = this.body.velocity, wish = this.wishDirection();
    wish.y = (this.keys[' '] ? 1 : 0) - (this.keys['shift'] || this.keys['control'] ? 1 : 0);
    const speed = gait.fly * this.voxelsPerBlock * dt;
    m.lerp(wish.multiplyScalar(speed), approach(dt, wish.lengthSq() > 0 ? gait.start : gait.stop));
    this.body.position.add(m).add(this.pendingExternal);
    this.sprinting = this.sneaking = false;
    this.gaitStride(gait, 0, dt);
  }

  private tickGait(gait: Gait): void {
    const s = this.voxelsPerBlock, dt = this.mv.TICK_MS / 1000, m = this.body.velocity;
    const gravity = gait.gravity * (this.body.gravity / GRAVITY_UNIT) * s * dt * dt;
    this.sneaking = !!this.keys['shift'];
    const wantsRun = this.sprintRequested || !!this.keys['control'];
    this.sprintRequested = false;
    const canRun = !this.sneaking && this.moveForward() >= this.mv.SPRINT_MIN_FORWARD;
    // Raspar num tronco nao corta a corrida; parar de frente para uma parede, sim.
    const stuck = this.collidedHorizontally && Math.hypot(m.x, m.z) < 0.3 * gait.walk * s * dt;
    this.sprinting = canRun && !stuck && (this.sprinting || wantsRun);

    const wish = this.wishDirection();
    const inWater = this.isInFluid((id) => blockRegistry.isSwimmable(id));
    const inLava = !inWater && this.isInFluid((id) => blockRegistry.isFluid(id) && !blockRegistry.isSwimmable(id));
    if (this.jumpTicks > 0) this.jumpTicks--;
    m.y += this.pendingExternal.y * 3;
    if (inWater || inLava) return this.tickGaitSwim(gait, dt, inLava ? 0.5 : 1);

    const grounded = this.body.isGrounded, moving = wish.lengthSq() > 1e-4;
    if (!this.keys[' ']) this.jumpTicks = 0;
    else if (grounded && this.jumpTicks === 0) {
      // Meio passo de gravidade a menos: a soma passo a passo chega na altura pedida.
      m.y = Math.sqrt(2 * gravity * gait.jump * s) - gravity / 2;
      this.jumpTicks = Math.round(0.25 / dt);
    }

    // Com os olhos ainda alcancando o corpo, a ladeira e ingreme: anda-se mais devagar nela.
    const slope = this.stepOffset / (gait.eyeLag * s);
    const speed = (this.sneaking ? gait.crouch : this.sprinting ? gait.run : gait.walk) / (1 + 6 * slope * slope);
    if (grounded || moving) {
      const k = approach(dt, !grounded ? gait.air : moving ? gait.start : gait.stop);
      m.x += (wish.x * speed * s * dt - m.x) * k;
      m.z += (wish.z * speed * s * dt - m.z) * k;
    }
    const fall = m.y;
    this.move();
    // Os joelhos dobram um pouco ao cair.
    if (!grounded && this.body.isGrounded && fall < 0) this.stepOffsetSpeed += Math.max(fall / dt, -6 * s) * 0.3;
    m.y -= gravity;
    this.gaitStride(gait, this.body.isGrounded ? Math.hypot(m.x, m.z) / (s * dt) : 0, dt);
  }

  private tickGaitSwim(gait: Gait, dt: number, ease: number): void {
    const m = this.body.velocity, eye = this.body.position, unit = this.voxelsPerBlock * dt;
    const deep = blockRegistry.isFluid(this.world.getBlock(Math.floor(eye.x), Math.floor(eye.y), Math.floor(eye.z)));
    const up = this.keys[' '] ? (deep ? 1 : 0.25) : this.sneaking ? -1 : -0.25;
    const speed = gait.swim * ease * unit, k = approach(dt, 0.2), startY = eye.y;
    m.x += (this.wish.x * speed - m.x) * k;
    m.z += (this.wish.z * speed - m.z) * k;
    m.y += (up * speed - m.y) * k;
    this.move();
    // Empurrando a margem com espaco livre logo acima, sobe nela.
    const climb = m.y + 1.5 * this.body.stepHeight - (eye.y - startY);
    if (this.collidedHorizontally && this.wish.lengthSq() > 0.01 && this.isOffsetFree(this.wish.x, climb, this.wish.z)) {
      m.y = Math.sqrt(2 * gait.gravity * gait.jump) * 0.8 * unit;
    }
    this.gaitStride(gait, 0, dt);
  }

  /** O balanco entra e sai aos poucos, e o passo segue a distancia andada. `speed` em m/s. */
  private gaitStride(gait: Gait, speed: number, dt: number): void {
    this.distanceWalked += speed * dt / (gait.step + gait.stepPerSpeed * speed);
    this.runAmount += ((this.sprinting ? 1 : 0) - this.runAmount) * approach(dt, 0.25);
    const target = Math.min(1, speed / gait.walk) * (1 + (gait.runBob - 1) * this.runAmount);
    this.bobAmount += (target - this.bobAmount) * approach(dt, 0.18);
  }

  /** EntityPlayer.onLivingUpdate: bob follows ground speed, tilt follows vertical speed in the air. */
  private updateBobbing(): void {
    const m = this.body.velocity;
    const flying = this.mode === 'debug';
    const grounded = this.body.isGrounded && !flying;

    const speed = grounded ? Math.min(this.mv.BOB_MAX, Math.hypot(m.x, m.z)) : 0;
    const tilt = grounded || flying ? 0 : Math.atan(-m.y / (this.voxelsPerBlock * this.playerScale) * 0.2) * 15;

    this.bobAmount += (speed - this.bobAmount) * this.mv.BOB_SMOOTHING;
    this.fallTilt += (tilt - this.fallTilt) * this.mv.FALL_TILT_SMOOTHING;
  }

  /** Minecraft's moveFlying: adds input-direction acceleration, normalized when |input| > 1. */
  private moveRelative(strafe: number, forward: number, acceleration: number): void {
    let magnitude = strafe * strafe + forward * forward;
    if (magnitude < 1e-4) return;
    magnitude = Math.max(1, Math.sqrt(magnitude));
    const scale = acceleration / magnitude;

    const { forward: f, right: r } = this.horizontalAxes();
    this.body.velocity.x += (f.x * forward + r.x * strafe) * scale;
    this.body.velocity.z += (f.z * forward + r.z * strafe) * scale;
  }

  /** Applies motion plus pending external displacement, cancelling blocked axes. */
  private move(): void {
    const m = this.body.velocity;
    const wasGrounded = this.body.isGrounded;
    const result = this.body.moveAndCollide(
      this.world,
      m.x + this.pendingExternal.x * 3,
      m.y,
      m.z + this.pendingExternal.z * 3,
      this.sneaking
    );
    if (this.body.followGround && wasGrounded && this.body.isGrounded && result.y !== 0) this.absorbStep(result.y);
    if (!this.gait) this.distanceWalked += Math.hypot(result.x, result.z) * this.mv.BOB_STRIDE;
    this.pressing.set(result.collidedX ? m.x : 0, 0, result.collidedZ ? m.z : 0);
    if (result.collidedX) m.x = 0;
    if (result.collidedY) m.y = 0;
    if (result.collidedZ) m.z = 0;
    this.collidedHorizontally = result.collidedX || result.collidedZ;
  }

  private groundSlipperiness(): number {
    const pos = this.body.position;
    const feetY = Math.floor(pos.y - this.dimensions.eyeHeight + 1e-6) - 1;
    return blockRegistry.getSlipperiness(this.world.getBlock(Math.floor(pos.x), feetY, Math.floor(pos.z)));
  }

  /** Fluid check with Minecraft's box: shrunk 0.4 vertically and 0.001 on every side. */
  private isInFluid(match: (id: number) => boolean): boolean {
    const box = this.body.getBounds();
    const s = this.voxelsPerBlock, trim = this.gait ? 0.3 * this.dimensions.height : 0.4 * s;
    return this.anyBlock({
      minX: box.minX + 0.001 * s, minY: box.minY + trim, minZ: box.minZ + 0.001 * s,
      maxX: box.maxX - 0.001 * s, maxY: box.maxY - trim, maxZ: box.maxZ - 0.001 * s
    }, match);
  }

  /** True when the box, moved by the offset, touches neither solids nor fluids. */
  private isOffsetFree(dx: number, dy: number, dz: number): boolean {
    const b = this.body.getBounds();
    const moved: AABB = {
      minX: b.minX + dx, minY: b.minY + dy, minZ: b.minZ + dz,
      maxX: b.maxX + dx, maxY: b.maxY + dy, maxZ: b.maxZ + dz
    };
    return !KinematicBody.intersectsSolid(this.world, moved) &&
      !this.anyBlock(moved, (id) => blockRegistry.isFluid(id));
  }

  private anyBlock(box: AABB, match: (id: number) => boolean): boolean {
    for (let x = Math.floor(box.minX); x <= Math.floor(box.maxX); x++) {
      for (let y = Math.floor(box.minY); y <= Math.floor(box.maxY); y++) {
        for (let z = Math.floor(box.minZ); z <= Math.floor(box.maxZ); z++) {
          if (match(this.world.getBlock(x, y, z))) return true;
        }
      }
    }
    return false;
  }

  /** Unit vectors along the ground plane for where the camera faces. */
  private horizontalAxes(): { forward: Vector3; right: Vector3 } {
    const yaw = this.controls.getYaw();
    const forward = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new Vector3(-forward.z, 0, forward.x);
    return { forward, right };
  }

  private axis(positive: string, negative: string): number {
    return (this.keys[positive] ? 1 : 0) - (this.keys[negative] ? 1 : 0);
  }

  private moveForward(): number {
    return Math.max(-1, Math.min(1, this.axis('w', 's') + this.analog.z));
  }

  private moveRight(): number {
    return Math.max(-1, Math.min(1, this.axis('d', 'a') + this.analog.x));
  }
}
