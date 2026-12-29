import { blockRegistry, generatorData, volumeGenerator, worldGeneratorRegistry } from '@voxel/engine/chunk-worker';
import { CLASSES, type ColorMode } from './settings';
import type { GeoVolume } from './voxelVolume';

/** O que o engine worker entrega aos geradores, com o nome `lidar`. */
export interface LidarData {
  readonly volume: GeoVolume;
  readonly color: ColorMode;
}

const HEIGHT_STEPS = 24;
const HEIGHT_FIRST = 1;
const CLASS_FIRST = HEIGHT_FIRST + HEIGHT_STEPS;

/** Rampa de altitude, do ponto mais baixo ao mais alto. */
const RAMP = [0x30448c, 0x2f8fb3, 0x3fae7a, 0xa8c64a, 0xf2c14e, 0xe4703a, 0xc23b4b];

function rampColor(t: number): number {
  const at = t * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(at)), f = at - i;
  const mix = (shift: number) => {
    const a = (RAMP[i] >> shift) & 255, b = (RAMP[i + 1] >> shift) & 255;
    return Math.round(a + (b - a) * f) << shift;
  };
  return mix(16) | mix(8) | mix(0);
}

/** Os registros sao um por thread: o engine worker e cada chunk worker chamam isto. */
export function registerContent(): void {
  for (let i = 0; i < HEIGHT_STEPS; i++) {
    blockRegistry.register({ id: HEIGHT_FIRST + i, name: `altura_${i}`, color: rampColor(i / (HEIGHT_STEPS - 1)) });
  }
  CLASSES.forEach(({ id, color }, i) => blockRegistry.register({ id: CLASS_FIRST + i, name: `classe_${id}`, color }));

  const data = () => generatorData<LidarData>('lidar');
  worldGeneratorRegistry.register(volumeGenerator({
    id: 'lidar',
    volume: () => data()?.volume,
    block(value, _x, y) {
      const { volume, color } = data()!;
      return color === 'height' ? HEIGHT_FIRST + Math.floor((y / volume.size[1]) * HEIGHT_STEPS) : classBlock(value - 1);
    }
  }));
}

function classBlock(kind: number): number {
  return CLASS_FIRST + Math.max(0, CLASSES.findIndex(({ id }) => id === kind));
}
