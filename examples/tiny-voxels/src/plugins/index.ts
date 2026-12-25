import { SculptorPlugin } from './sculptor';
import { OrbitCameraPlugin } from './orbitCamera';
import { FluidPlugin } from './fluid';
import { DevicePlugin } from './device';
import { NaturePlugin } from './nature';

export const tinyPlugins = [
  new SculptorPlugin(),
  new OrbitCameraPlugin(),
  new FluidPlugin(),
  new NaturePlugin(),
  new DevicePlugin()
];

export * from './sculptor';
export * from './orbitCamera';
export * from './fluid';
export * from './device';
export * from './nature';
