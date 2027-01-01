import type { EnginePlugin } from '@voxel/engine/worker';
import { dimensionsPlugin } from '../../shared/plugins/dimensions';
import { effectsPlugin } from '../../shared/plugins/effects';
import { weatherPlugin } from '../../shared/plugins/weather';
import { biomesPlugin } from '../../shared/plugins/biomes';
import { volcanoPlugin } from '../../shared/plugins/volcano';
import { wildlifePlugin } from '../../shared/plugins/wildlife';
import { blockParticlesPlugin } from '../../shared/plugins/blockParticles';
import { physicsPlugin } from '../../shared/plugins/physics';
import { BlockType, isLog } from '../../shared/content/blocks';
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
  biomesPlugin,
  volcanoPlugin,
  wildlifePlugin,
  blockParticlesPlugin,
  physicsPlugin({ material: BlockType.Wood, isTrunk: isLog, hangs: (id) => id === BlockType.CaveVine }),
  networkPlugin,
  menuPlugin
];

