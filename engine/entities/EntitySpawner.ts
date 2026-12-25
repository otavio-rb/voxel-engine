import { Vector3, type PerspectiveCamera } from 'three';
import type ProceduralWorld from '../world/ProceduralWorld';
import type { Entity } from './Entity';
import type { EntityRegistry } from './EntityRegistry';
import { fluidSurface } from './ground';
import { VoxelEntity } from './VoxelEntity';

/** Procura um lugar na coluna `(x, z)`, a partir da altura `y` do observador. `null` se nao serve. */
export type Habitat = (world: ProceduralWorld, x: number, y: number, z: number) => Vector3 | null;

export interface SpawnRule {
  /** Tipo registrado no `EntityRegistry`. */
  type: string;
  /** Quantos manter por perto. */
  max: number;
  /** Quantos nascem juntos. Default [1, 1]. */
  group?: readonly [number, number];
  habitat: Habitat;
}

export interface EntitySpawnerOptions {
  /** Distancia de quem olha em que se nasce, em metros. Default [8, 28]. */
  distance?: readonly [number, number];
  /** Some quem passa disto, em metros. Default: 1,4 vez a maior distancia de nascer. */
  despawn?: number;
  /** Intervalo entre duas tentativas, em ms. Default 200. */
  intervalMs?: number;
}

/**
 * Mantem o mundo povoado em volta de quem olha: poe ate `max` de cada tipo e tira quem ficou longe.
 *
 * Depois de o lugar encher pela primeira vez, ninguem mais nasce a vista: so atras da camera, ou la no
 * fim do alcance.
 */
export class EntitySpawner {
  public enabled = true;
  /** Fracao da populacao de cada regra a manter; ao menos um de cada. */
  public share = 1;
  private readonly rules: Array<{ rule: SpawnRule; alive: Set<Entity> }> = [];
  private readonly near: number;
  private readonly far: number;
  private readonly despawn: number;
  private readonly interval: number;
  private wait = 0;
  private turn = 0;
  /** Tentativas que ainda podem nascer a vista. Volta a encher num teletransporte. */
  private grace = 0;
  private readonly lastView = new Vector3(NaN);
  private readonly look = new Vector3();

  constructor(
    private readonly world: ProceduralWorld,
    private readonly registry: EntityRegistry,
    private readonly camera: PerspectiveCamera,
    options: EntitySpawnerOptions = {}
  ) {
    [this.near, this.far] = options.distance ?? [8, 28];
    this.despawn = options.despawn ?? this.far * 1.4;
    this.interval = options.intervalMs ?? 200;
  }

  public add(...rules: SpawnRule[]): this {
    for (const rule of rules) this.rules.push({ rule, alive: new Set() });
    return this;
  }

  /** Quantos vivos ha de cada tipo. */
  public census(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const { rule, alive } of this.rules) out[rule.type] = (out[rule.type] ?? 0) + alive.size;
    return out;
  }

  /** Tira todos os que ele criou. */
  public clear(): void {
    for (const { alive } of this.rules) {
      for (const entity of alive) { entity.expired = true; this.world.getEntityManager().remove(entity); }
      alive.clear();
    }
    this.grace = GRACE;
  }

  /** Chame a cada tick. */
  public update(deltaMs: number): void {
    this.wait -= deltaMs;
    if (this.wait > 0 || this.rules.length === 0) return;
    this.wait = this.interval;
    const view = this.world.viewpoint as Vector3, m = this.world.voxelsPerBlock;
    if (!(this.lastView.distanceTo(view) < this.far * m)) this.grace = GRACE;
    this.lastView.copy(view);

    for (const { alive } of this.rules) for (const entity of alive) {
      const { x, y, z } = entity.position;
      if (entity.expired) alive.delete(entity);
      else if (entity.position.distanceTo(view) > this.despawn * m || !this.world.isColumnLoaded(Math.floor(x), Math.floor(y), Math.floor(z))) {
        alive.delete(entity);
        entity.expired = true;
        this.world.getEntityManager().remove(entity);
      }
    }
    if (!this.enabled) return;
    // Uma regra por vez, em rodizio: a procura de lugar e o que custa.
    for (let i = 0; i < this.rules.length; i++) {
      const slot = this.rules[this.turn++ % this.rules.length];
      if (slot.alive.size >= this.most(slot.rule)) continue;
      this.trySpawn(slot, view, m);
      return;
    }
  }

  private most(rule: SpawnRule): number {
    return Math.max(1, Math.round(rule.max * this.share));
  }

  private trySpawn({ rule, alive }: { rule: SpawnRule; alive: Set<Entity> }, view: Vector3, m: number): void {
    this.camera.getWorldDirection(this.look);
    const settled = this.grace <= 0;
    if (!settled) this.grace--;
    for (let i = 0; i < 6; i++) {
      const angle = Math.random() * Math.PI * 2, r = Math.sqrt(this.near ** 2 + Math.random() * (this.far ** 2 - this.near ** 2));
      const dx = Math.cos(angle), dz = Math.sin(angle);
      if (settled && r < this.far * 0.85 && dx * this.look.x + dz * this.look.z > -0.1) continue;
      const spot = rule.habitat(this.world, view.x + dx * r * m, view.y, view.z + dz * r * m);
      if (!spot) continue;

      const [least, most] = rule.group ?? [1, 1], count = Math.min(this.most(rule) - alive.size, least + Math.floor(Math.random() * (most - least + 1)));
      const group: VoxelEntity[] = [];
      for (let k = 0; k < count; k++) {
        const at = k === 0 ? spot : rule.habitat(this.world, spot.x + (Math.random() - 0.5) * 3 * m, spot.y, spot.z + (Math.random() - 0.5) * 3 * m);
        if (!at) continue;
        const entity = this.registry.create(rule.type, this.world, at.x, at.y, at.z);
        if (!entity) throw new Error(`EntitySpawner: tipo '${rule.type}' nao registrado`);
        entity.position.copy(at);
        this.world.getEntityManager().add(entity);
        alive.add(entity);
        if (entity instanceof VoxelEntity) group.push(entity);
      }
      for (const entity of group) entity.behavior.join?.(group);
      return;
    }
  }
}

const GRACE = 90;

/** Em chao seco e aberto. Com `on`, so em cima destes blocos: e o que separa o gramado da copa. */
export function onGround(on?: ReadonlySet<number>, reach = 10, headroom = 1): Habitat {
  return (world, x, y, z) => {
    const m = world.voxelsPerBlock, bx = Math.floor(x), bz = Math.floor(z);
    let air = 0;
    for (let by = Math.floor(y + reach * m); by >= y - reach * m; by--) {
      if (!world.isBlockSolid(bx, by, bz)) { air = world.isBlockFluid(bx, by, bz) ? 0 : air + 1; continue; }
      if (air >= headroom * m && (!on || on.has(world.getBlock(bx, by, bz)))) return new Vector3(bx + 0.5, by + 1, bz + 0.5);
      air = 0;
    }
    return null;
  };
}

/** No ar, entre `low` e `high` metros acima do que houver embaixo. */
export function inAir(low: number, high: number, reach = 14): Habitat {
  const floor = onGround(undefined, reach, low);
  return (world, x, y, z) => {
    const at = floor(world, x, y, z), m = world.voxelsPerBlock;
    if (!at) return null;
    at.y += (low + Math.random() * (high - low)) * m;
    return world.isBlockSolid(Math.floor(at.x), Math.floor(at.y), Math.floor(at.z)) ? null : at;
  };
}

/** Dentro d'agua com pelo menos `depth` metros; com `surface`, na linha d'agua. */
export function inWater(depth: number, surface = false, reach = 8): Habitat {
  return (world, x, y, z) => {
    const m = world.voxelsPerBlock, bx = Math.floor(x), bz = Math.floor(z);
    for (let by = Math.floor(y + 2 * m); by >= y - reach * m; by--) {
      if (world.isBlockSolid(bx, by, bz)) return null;
      const top = fluidSurface(world, bx, by, bz, 1);
      if (top === null) continue;
      if (!world.isBlockFluid(bx, Math.floor(by - depth * m), bz)) return null;
      return new Vector3(bx + 0.5, surface ? top - 1 : by - depth * m * 0.5, bz + 0.5);
    }
    return null;
  };
}
