import { Scene, Vector3 } from 'three';
import { Explosion, ExplosionOptions } from './Explosion';
import { NuclearExplosion, NuclearExplosionOptions } from './NuclearExplosion';
import { SceneObjects, bodiesWithin, type PhysicsWorld, type Player, type ProceduralWorld } from '@voxel/engine/worker';

/** Empurrao da explosao num corpo encostado nela; cai ate zero no limite do alcance. */
interface Blast {
  push: number;
  /** Quanto sobe alem do empurrao. */
  lift: number;
  minLift: number;
}

function blast(world: ProceduralWorld, player: Player, center: Vector3, reach: number, onPlayer: Blast, onEntity: Blast, shake: (proximity: number) => number): void {
  for (const { entity, away, proximity, push } of bodiesWithin(world, player, center, reach)) {
    const b = entity ? onEntity : onPlayer;
    const velocity = away.multiplyScalar(proximity * b.push);
    velocity.y = Math.max(b.minLift, velocity.y + b.lift * proximity);
    push(velocity);
    if (!entity) player.addCameraShake(shake(proximity));
  }
}

export class ExplosionManager {
  private readonly explosions: SceneObjects<Explosion>;
  private readonly nuclearExplosions: SceneObjects<NuclearExplosion>;

  public onExplosion?: (info: {
    position: Vector3;
    radius: number;
    soundType?: 'explosion' | 'lightning' | 'nuke';
  }) => void;

  /** `physics`: os corpos soltos tambem sao lancados. */
  constructor(scene: Scene, private readonly physics: PhysicsWorld | null = null) {
    this.explosions = new SceneObjects(scene);
    this.nuclearExplosions = new SceneObjects(scene);
  }

  public createExplosion(
    options: ExplosionOptions,
    world: ProceduralWorld,
    player: Player
  ): Explosion {
    const radius = Math.max(1.0, options.radius ?? 4.5);
    const power = Math.max(0.1, options.power ?? 1.0);

    // ── 1. Destruição Instantânea de Terreno em Lote ─────────────────────────
    const destroyedBlocks = world.destroySphere(options.position, radius);

    // ── 2. Criar e Adicionar Visual da Explosão ──────────────────────────────
    const explosion = new Explosion({
      ...options,
      radius,
      power,
      debrisBlocks: destroyedBlocks
    });

    this.explosions.add(explosion);

    // ── 3. Empurrao no jogador e nas entidades, e tremor na camera ───────────
    blast(world, player, options.position, radius * 3.2,
      { push: 0.35 * power, lift: 0.2 * power, minLift: 0.15 * power },
      { push: 0.45 * power, lift: 0.3 * power, minLift: 0.25 * power },
      (proximity) => proximity * 0.75 * Math.min(2.0, power));
    const scale = world.voxelsPerBlock, blocks = radius / scale;
    this.physics?.push(options.position, radius * 2.4, 14 * power * scale, 5000 * blocks * power * scale);

    // ── 4. Notificar Evento Sonoro ──────────────────────────────────────────
    this.onExplosion?.({
      position: options.position,
      radius,
      soundType: radius >= 12 ? 'nuke' : 'explosion'
    });

    return explosion;
  }

  public createNuclearExplosion(
    options: NuclearExplosionOptions,
    world: ProceduralWorld,
    player: Player
  ): NuclearExplosion {
    const radius = Math.max(8.0, options.radius ?? 18.0);
    const cloudHeight = Math.max(40.0, options.cloudHeight ?? 75.0);

    // 1. Destruição colossal em lote da cratera
    const destroyedBlocks = world.destroySphere(options.position, radius);

    // 2. Criar e adicionar o cogumelo nuclear
    const nuke = new NuclearExplosion({
      ...options,
      radius,
      cloudHeight,
      debrisBlocks: destroyedBlocks
    });

    this.nuclearExplosions.add(nuke);

    // 3. Onda de choque no jogador e nas entidades, e tremor na camera
    blast(world, player, options.position, radius * 5.2,
      { push: 1.4, lift: 0.45, minLift: 0.4 },
      { push: 1.6, lift: 0.7, minLift: 0.6 },
      (proximity) => Math.min(2.0, proximity * 1.8));
    this.physics?.push(options.position, radius * 4, 40 * world.voxelsPerBlock, 25_000 * radius);

    // 4. Notificar áudio de Nuke
    this.onExplosion?.({
      position: options.position,
      radius,
      soundType: 'nuke'
    });

    return nuke;
  }

  public update(delta: number): void {
    this.explosions.update(delta / 1000);
    this.nuclearExplosions.update(delta / 1000);
  }

  public getExplosions(): Iterable<Explosion> {
    return this.explosions;
  }

  public getNuclearExplosions(): Iterable<NuclearExplosion> {
    return this.nuclearExplosions;
  }

  public clear(): void {
    this.explosions.clear();
    this.nuclearExplosions.clear();
  }

  public get count(): number {
    return this.explosions.size + this.nuclearExplosions.size;
  }
}
