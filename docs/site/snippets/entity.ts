import { Entity, type EnginePlugin, type ProceduralWorld } from '@voxel/engine/worker';

const FRAME_MS = 1000 / 60;

class Crate extends Entity {
  constructor(world: ProceduralWorld, x: number, y: number, z: number) {
    super(world, { width: 0.9, height: 0.9 }, 0xb5813f);
    this.position.set(x, y, z);
  }

  update(deltaMs: number): void {
    this.applyPhysics(deltaMs / FRAME_MS);
  }
}

export const cratesPlugin: EnginePlugin = {
  name: 'crates',
  setup(ctx) {
    ctx.on('start', () => ctx.world.getEntityManager().add(new Crate(ctx.world, 0, 60, 0)));
  }
};
