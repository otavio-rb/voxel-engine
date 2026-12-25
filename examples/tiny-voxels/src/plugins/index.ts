import { SculptorPlugin } from './sculptor';
import { OrbitCameraPlugin } from './orbitCamera';
import { FluidPlugin } from './fluid';
import { DevicePlugin } from './device';
import { AmbiencePlugin } from './ambience';

export const tinyPlugins = [
  new SculptorPlugin(),
  new OrbitCameraPlugin(),
  new FluidPlugin(),
  new DevicePlugin(),
  new AmbiencePlugin()
];

export * from './sculptor';
export * from './orbitCamera';
export * from './fluid';
export * from './device';
export * from './ambience';
