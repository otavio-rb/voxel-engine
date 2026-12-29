import { Vector3 } from 'three';
import type ProceduralWorld from '../world/ProceduralWorld';
import type { VoxelModel } from '../models/VoxelModel';
import type { VoxelModelInstance } from '../models/VoxelModelInstance';
import { Entity } from './Entity';
import { angleTo } from './ground';

/** O que uma `VoxelEntity` faz da vida. Uma instancia por entidade: pode guardar estado. */
export interface EntityBehavior {
  /** Uma vez por tick. Move `entity.position` e escolhe a animacao. */
  update(entity: VoxelEntity, seconds: number): void;
  /** Avisa quem nasceu no mesmo grupo, a propria entidade incluida. O primeiro e o lider. */
  join?(group: readonly VoxelEntity[]): void;
}

export interface VoxelEntityOptions {
  model: VoxelModel;
  behavior: EntityBehavior;
  /** Tamanho em relacao ao modelo. Default 1. */
  scale?: number;
}

/**
 * Entidade com corpo de mini voxels: junta um `VoxelModel` (como aparece) a um `EntityBehavior` (como
 * se comporta).
 *
 * `position` e o chao entre os pes. `velocity` esta em unidades do mundo por tick de 1/60 s, como em
 * toda `Entity`; `perTick` converte de metros por segundo.
 */
export class VoxelEntity extends Entity {
  public readonly visual: VoxelModelInstance;
  public readonly behavior: EntityBehavior;
  /** Para onde olha: 0 e +Z, e cresce para +X. */
  public yaw = Math.random() * Math.PI * 2;
  public pitch = 0;
  public roll = 0;
  /** Velocidade de 1 m/s, em `velocity`. */
  public readonly perTick: number;

  private readonly from = new Vector3(NaN);
  private fromYaw = 0;
  private fromPitch = 0;
  private fromRoll = 0;

  constructor(world: ProceduralWorld, { model, behavior, scale = 1 }: VoxelEntityOptions) {
    const s = world.voxelsPerBlock * scale;
    super(world, {
      width: (model.max[0] - model.min[0]) * s, height: (model.max[1] - model.min[1]) * s, depth: (model.max[2] - model.min[2]) * s
    }, null);
    this.behavior = behavior;
    this.perTick = world.voxelsPerBlock / 60;
    this.visual = world.models.spawn(model);
    this.visual.scale = scale;
    this.visual.visible = false;
  }

  /** O mundo em que ela vive, para o comportamento. */
  public get surroundings(): ProceduralWorld {
    return this.world;
  }

  /** Unidades do mundo por metro. */
  public get metre(): number {
    return this.world.voxelsPerBlock;
  }

  public update(deltaMs: number): void {
    this.from.copy(this.position);
    this.fromYaw = this.yaw;
    this.fromPitch = this.pitch;
    this.fromRoll = this.roll;
    // Fora da area carregada nao ha chao: espera em vez de cair.
    const { x, y, z } = this.position;
    if (this.world.isColumnLoaded(Math.floor(x), Math.floor(y), Math.floor(z))) this.behavior.update(this, Math.min(deltaMs, 50) / 1000);
  }

  public render(alpha: number): void {
    const { visual, from, position } = this;
    // Teletransporte, ou primeiro quadro: aparece no lugar, sem riscar o caminho.
    const jump = !(from.distanceToSquared(position) < (2 * this.metre) ** 2);
    const k = jump ? 1 : alpha;
    if (jump) visual.position.copy(position);
    else visual.position.lerpVectors(from, position, k);
    visual.yaw = this.fromYaw + angleTo(this.fromYaw, this.yaw) * k;
    visual.pitch = this.fromPitch + (this.pitch - this.fromPitch) * k;
    visual.roll = this.fromRoll + (this.roll - this.fromRoll) * k;
    visual.visible = true;
  }

  public dispose(): void {
    this.world.models.release(this.visual);
    super.dispose();
  }
}
