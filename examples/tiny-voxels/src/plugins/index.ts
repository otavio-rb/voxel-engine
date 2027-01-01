import { gameModesPlugin } from '../../../shared/gameModes';
import { HotbarPlugin } from '../../../shared/hotbar';
import { DEFAULT_HOTBAR } from '../config';
import { SculptorPlugin } from './sculptor';
import { OrbitCameraPlugin } from './orbitCamera';
import { FluidPlugin } from './fluid';
import { DevicePlugin } from './device';
import { NaturePlugin, songOfBird, songPerch } from './nature';
import { AmbiencePlugin } from './ambience';
import { FoleyPlugin } from './foley';
import { ExplosionPlugin } from './explosion';
import { physicsPlugin } from '../../../shared/plugins/physics';
import { biomesPlugin } from './biomes';
import { structuresPlugin } from './structures';
import { firePlugin } from './fire';
import { TinyBlockType } from '../content/blocks';
import { isTrunk } from '../content/world/palette';

const hotbar = new HotbarPlugin(DEFAULT_HOTBAR);

export const tinyPlugins = [
  hotbar,
  gameModesPlugin,
  new SculptorPlugin(hotbar),
  new OrbitCameraPlugin(),
  new FluidPlugin(),
  new ExplosionPlugin(),
  physicsPlugin({ material: TinyBlockType.RedBrick, size: 0.5, isTrunk }),
  biomesPlugin,
  structuresPlugin,
  new NaturePlugin(),
  firePlugin,
  new DevicePlugin(),
  new AmbiencePlugin({ perch: songPerch, songOf: songOfBird }),
  new FoleyPlugin()
];

export * from './sculptor';
export * from './orbitCamera';
export * from './fluid';
export * from './explosion';
export * from './device';
export * from './nature';
export * from './ambience';
export * from './foley';
