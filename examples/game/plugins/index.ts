import type { EnginePlugin } from '@voxel/engine/worker';
import { dimensionsPlugin } from './dimensions';
import { effectsPlugin } from './effects';
import { weatherPlugin } from './weather';
import { volcanoPlugin } from './volcano';
import { wildlifePlugin } from './wildlife';
import { blockParticlesPlugin } from './blockParticles';
import { networkPlugin } from './network';

const menuPlugin: EnginePlugin = {
  name: 'menu',
  setup(ctx) {
    ctx.commands.register('/menu', () => {
      ctx.emitToMain('ui:openMenu', {});
    }, {
      description: 'Abre o menu principal.'
    });
  }
};

/** Order matters: plugins receive `fixedUpdate` in this order. */
export const gamePlugins: EnginePlugin[] = [
  dimensionsPlugin,
  effectsPlugin,
  weatherPlugin,
  volcanoPlugin,
  wildlifePlugin,
  blockParticlesPlugin,
  networkPlugin,
  menuPlugin
];

