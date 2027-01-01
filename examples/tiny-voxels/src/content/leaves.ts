import { blockRegistry, type BlockParticleRule, type ParticleOptions } from '@voxel/engine/worker';
import { TONE, type Tone } from './world/palette';

const tones = (...names: Tone[]) => names.map((name) => TONE[name]);

/** Uma folha: um cubinho reto, como os do mundo, balancando e levado pelo vento. `size` em voxels, `fall` em metros por segundo. */
function leaf(m: number, color: number, x: number, y: number, z: number, size: number, fall: number): ParticleOptions {
  return {
    position: { x, y, z }, velocity: { x: 0, y: 0, z: 0 }, color,
    size, upright: true,
    // Com arrasto de 0,9 por tique, a queda se acerta em `fall` metros por segundo.
    gravity: (fall / 20) * m * 0.105, drag: 0.9,
    flutter: 0.05 * m, drift: 0.9, floats: true,
    lifetime: 260 + Math.random() * 140, groundFriction: 0.4
  };
}

/** Folhas das copas, petalas da cerejeira e agulhas do pinheiro. Cada especie solta no seu ritmo. */
export function leafRules(m: number): BlockParticleRule[] {
  // Uns 4 cm: meio voxel no mundo de 8 cm, um inteiro no de 4 cm. Petala e agulha, metade disso.
  const whole = m < 20 ? 0.5 : 1, half = whole / 2;
  const rule = (blocks: number[], chance: number, size: number, fall: number): BlockParticleRule => ({
    blocks, chance, clearance: 0.8,
    emit: (x, y, z, block) => leaf(m, blockRegistry.getColor(block), x, y, z, size, fall * (0.8 + Math.random() * 0.4))
  });
  return [
    rule(tones('leafRed', 'leafScarlet', 'leafOrange', 'leafAmber', 'leafHoney', 'leafGold'), 0.9, whole, 0.75),
    rule(tones('petalDeep', 'petalMid', 'petalLight'), 1, half, 0.5),
    rule(tones('leafDark', 'leafGreen', 'leafLight', 'leafLime', 'leafSlate', 'leafTeal', 'leafMist', 'leafAcacia', 'leafAcaciaLight'), 0.35, whole, 0.8),
    rule(tones('pineDark', 'pineMid', 'pineLight'), 0.15, half, 1.1)
  ];
}
