import { AIR } from '../blocks/BlockRegistry';
import type { ParticleOptions, VoxelParticles } from './VoxelParticles';

/** Blocos que soltam particulas sozinhos: a copa que perde folhas, a brasa que solta fagulha. */
export interface BlockParticleRule {
  blocks: Iterable<number>;
  /** De que lado precisa haver ar, e de onde a particula sai. Default 'below'. */
  side?: 'below' | 'above';
  /** Vao livre exigido desse lado, em blocos: evita soltar folha num buraco dentro da copa. Default: um voxel. */
  clearance?: number;
  /** Chance de cada voxel sorteado soltar uma. Default 1. */
  chance?: number;
  /** A particula que sai de `(x, y, z)`, ja no vazio ao lado do bloco. `null` desiste. */
  emit(x: number, y: number, z: number, block: number): ParticleOptions | null;
}

export interface BlockParticlesOptions {
  /** Raio da area sorteada em volta do centro, em blocos. Default 14. */
  radius?: number;
  /** Faixa vertical sorteada em relacao ao centro, em blocos. Default [-3, 12]. */
  height?: readonly [number, number];
  /** Voxels sorteados por segundo. Default: 100 por voxel de resolucao linear do mundo. */
  samplesPerSecond?: number;
}

export interface BlockParticleWorld {
  readonly voxelsPerBlock: number;
  getBlock(x: number, y: number, z: number): number;
}

/**
 * Particulas de ambiente que saem dos blocos do mundo.
 *
 * Ninguem guarda onde estao as copas: a cada tick alguns voxels em volta do centro sao sorteados, e o
 * que cair num bloco com regra emite. O custo nao depende do mundo, e bloco posto ou tirado pelo
 * jogador vale na hora.
 */
export class BlockParticles {
  public enabled = true;
  private readonly rules = new Map<number, BlockParticleRule[]>();
  private readonly radius: number;
  private readonly height: readonly [number, number];
  private readonly rate: number;
  private due = 0;

  constructor(private readonly world: BlockParticleWorld, private readonly particles: VoxelParticles, options: BlockParticlesOptions = {}) {
    const s = world.voxelsPerBlock, [low, high] = options.height ?? [-3, 12];
    this.radius = (options.radius ?? 14) * s;
    this.height = [low * s, high * s];
    this.rate = options.samplesPerSecond ?? 100 * s;
  }

  public add(rule: BlockParticleRule): this {
    for (const block of rule.blocks) {
      const list = this.rules.get(block);
      if (list) list.push(rule);
      else this.rules.set(block, [rule]);
    }
    return this;
  }

  /** Chame a cada tick, com o centro em unidades do mundo. */
  public update(deltaMs: number, center: { x: number; y: number; z: number }): void {
    if (!this.enabled || this.rules.size === 0) return;
    this.due += (deltaMs / 1000) * this.rate;
    const { world, radius, height: [low, high] } = this;
    for (; this.due >= 1; this.due--) {
      const angle = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius;
      const x = Math.floor(center.x + Math.cos(angle) * r), z = Math.floor(center.z + Math.sin(angle) * r);
      const y = Math.floor(center.y + low + Math.random() * (high - low));
      const block = world.getBlock(x, y, z);
      if (block === AIR) continue;
      for (const rule of this.rules.get(block) ?? []) {
        if (rule.chance !== undefined && Math.random() >= rule.chance) continue;
        const up = rule.side === 'above';
        if (!this.isClear(x, y, z, up ? 1 : -1, rule.clearance ?? 0)) continue;
        const particle = rule.emit(x + 0.5, up ? y + 1.5 : y - 0.5, z + 0.5, block);
        if (particle) this.particles.emit(particle);
      }
    }
  }

  private isClear(x: number, y: number, z: number, step: 1 | -1, clearance: number): boolean {
    const count = Math.max(1, Math.round(clearance * this.world.voxelsPerBlock));
    for (let i = 1; i <= count; i++) if (this.world.getBlock(x, y + i * step, z) !== AIR) return false;
    return true;
  }
}
