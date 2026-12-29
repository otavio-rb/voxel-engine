import { SceneObject, SceneObjects, bodiesWithin, type EnginePlugin, type FixedUpdateEvent } from '@voxel/engine/worker';
import { Mesh, MeshBasicMaterial, SphereGeometry, type Vector3 } from 'three';

/** Um pulso que cresce por dois segundos e some. */
class Pulse extends SceneObject {
  private age = 0;

  constructor(at: Vector3) {
    super();
    this.position.copy(at);
    this.add(new Mesh(new SphereGeometry(1), new MeshBasicMaterial({ color: 0x66ccff, wireframe: true })));
  }

  update(dtSeconds: number): void {
    this.age += dtSeconds;
    this.scale.setScalar(1 + this.age * 6);
    if (this.age > 2) this.dispose();
  }
}

export const pulsePlugin: EnginePlugin = {
  name: 'pulse',
  setup(ctx) {
    const pulses = new SceneObjects<Pulse>(ctx.scene);
    ctx.on<FixedUpdateEvent>('fixedUpdate', ({ deltaMs }) => pulses.update(deltaMs / 1000));

    ctx.commands.register('/pulse', () => {
      const center = pulses.add(new Pulse(ctx.camera.position)).position;
      for (const { entity, away, proximity, push } of bodiesWithin(ctx.world, ctx.player, center, 12)) {
        if (entity) push(away.multiplyScalar(proximity * 0.4));
      }
    });
  }
};
