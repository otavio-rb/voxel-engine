import type { EnginePlugin, FixedUpdateEvent } from '@voxel/engine/worker';

export const clockPlugin: EnginePlugin = {
  name: 'clock',
  setup(ctx) {
    let elapsed = 0;
    ctx.on<FixedUpdateEvent>('fixedUpdate', ({ deltaMs }) => { elapsed += deltaMs; });

    ctx.commands.register('/clock', () => {
      ctx.emitToMain('command:output', { text: `${(elapsed / 1000).toFixed(1)} s` });
    }, { description: 'Shows the simulated time.' });
  }
};
