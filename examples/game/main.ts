import EngineWorker from './workers/engine.worker.ts?worker';
import { registerBlocks } from '../shared/content/blocks';
import { WORLD_DESCRIPTIONS } from '../shared/content/worldDescriptions';
import { GamePage } from '../shared/ui/GamePage';
import { WorldType } from './types';

registerBlocks();

const page = new GamePage({
  worker: new EngineWorker(),
  defaultWorld: WorldType.Standard,
  descriptions: {
    ...WORLD_DESCRIPTIONS,
    [WorldType.Standard]: 'Mundo padrão: 17 biomas que se misturam sem degrau: florestas de carvalho, bétula, outono e cerejeiras, taiga, selva, savana, pântano, campos de flores, deserto com oásis, cânion de terracota, tundra, geleira, montanhas e vulcões. Use /bioma para viajar. Por baixo, cavernas em camadas: rocha nua à superfície e, à medida que se desce, carso calcário, grutas verdejantes, florestas fúngicas, veios de cristal com geodos de ametista e, no fundo, o abismo de lava. Ravinas, poços e salões com lagos ligam tudo.'
  }
});

// O servidor, quando ha um, escolhe o mundo.
page.engine.on('world_init', (config) => {
  page.selectedWorldType = config?.type || WorldType.Standard;
  page.startGame();
});

page.engine.on('world_regen', (config) => {
  if (config?.type) {
    page.engine.regenerateWorld(config.type);
  }
});
