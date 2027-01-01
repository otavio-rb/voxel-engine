import { blendEnvironment, clearEnvironment, type EnginePlugin, type Environment, type FixedUpdateEvent } from '@voxel/engine/worker';
import { Color } from 'three';

const clear = clearEnvironment();
const overcast: Environment = {
  ...clear, cloudCover: 0.9, cloudColor: new Color(0x7c8594), daylight: 0.6, waterRoughness: 0.4
};

export const overcastPlugin: EnginePlugin = {
  name: 'overcast',
  setup(ctx) {
    let target = 0, amount = 0;
    ctx.commands.register('/overcast', () => { target = 1 - target; });
    ctx.on<FixedUpdateEvent>('fixedUpdate', ({ deltaMs }) => {
      if (amount === target) return;
      const step = deltaMs / 5000;
      amount = target > amount ? Math.min(1, amount + step) : Math.max(0, amount - step);
      ctx.world.setEnvironment(blendEnvironment(clear, overcast, amount));
    });
  }
};
