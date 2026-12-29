import type { EnginePlugin } from '@voxel/engine/worker';
import { blockParticlesPlugin } from '../../shared/plugins/blockParticles';
import { dimensionsPlugin } from '../../shared/plugins/dimensions';
import { effectsPlugin } from '../../shared/plugins/effects';
import { volcanoPlugin } from '../../shared/plugins/volcano';
import { weatherPlugin } from '../../shared/plugins/weather';
import { wildlifePlugin } from '../../shared/plugins/wildlife';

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

/** Default plugin bundle for geo-voxels (decoupled from multiplayer server). */
export const gamePlugins: EnginePlugin[] = [
  dimensionsPlugin,
  weatherPlugin,
  effectsPlugin,
  volcanoPlugin,
  wildlifePlugin,
  blockParticlesPlugin,
  menuPlugin
];

export {
  blockParticlesPlugin,
  dimensionsPlugin,
  effectsPlugin,
  volcanoPlugin,
  weatherPlugin,
  wildlifePlugin
};
