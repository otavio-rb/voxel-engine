import { BlockInteractionPlugin } from '../../../shared/blockInteraction';
import { gameModesPlugin } from '../../../shared/gameModes';
import { DEFAULT_HOTBAR } from '../config';
import { SculptorPlugin } from './sculptor';
import { OrbitCameraPlugin } from './orbitCamera';
import { FluidPlugin } from './fluid';
import { DevicePlugin } from './device';
import { NaturePlugin, songOfBird, songPerch } from './nature';
import { AmbiencePlugin } from './ambience';

const blocks = new BlockInteractionPlugin(DEFAULT_HOTBAR);

export const tinyPlugins = [
  blocks,
  gameModesPlugin,
  new SculptorPlugin(blocks),
  new OrbitCameraPlugin(),
  new FluidPlugin(),
  new NaturePlugin(),
  new DevicePlugin(),
  new AmbiencePlugin({ perch: songPerch, songOf: songOfBird })
];

export * from './sculptor';
export * from './orbitCamera';
export * from './fluid';
export * from './device';
export * from './nature';
export * from './ambience';
