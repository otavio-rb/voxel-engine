import { blockRegistry, type BlockParticleRule, type ParticleOptions } from '@voxel/engine/worker';
import { TONE, type Tone } from './world/palette';

const tones = (...names: Tone[]) => names.map((name) => TONE[name]);

/** Uma folha: chata, girando, levada pelo vento. Medidas em metros e tiques de 50 ms. */
function leaf(m: number, color: number, x: number, y: number, z: number, size: number, fall: number): ParticleOptions {
  return {
    position: { x, y, z }, velocity: { x: 0, y: 0, z: 0 }, color,
    size: size * m, shape: [1, 0.22, 0.7],
    // Com arrasto de 0,9 por tique, a queda se acerta em `fall` metros por segundo.
    gravity: (fall / 20) * m * 0.105, drag: 0.9,
    flutter: 0.05 * m, spin: 0.09 + Math.random() * 0.12, drift: 0.9, floats: true,
    lifetime: 260 + Math.random() * 140, groundFriction: 0.4
  };
}

/** Folhas das copas, petalas da cerejeira e agulhas do pinheiro. Cada especie solta no seu ritmo. */
export function leafRules(m: number): BlockParticleRule[] {
  const rule = (blocks: number[], chance: number, size: readonly [number, number], fall: number): BlockParticleRule => ({
    blocks, chance, clearance: 0.8,
    emit: (x, y, z, block) => leaf(m, blockRegistry.getColor(block), x, y, z, size[0] + Math.random() * (size[1] - size[0]), fall * (0.8 + Math.random() * 0.4))
  });
  return [
    rule(tones('leafRed', 'leafScarlet', 'leafOrange', 'leafAmber', 'leafHoney', 'leafGold'), 0.9, [0.06, 0.095], 0.75),
    rule(tones('petalDeep', 'petalMid', 'petalLight'), 1, [0.04, 0.06], 0.5),
    rule(tones('leafDark', 'leafGreen', 'leafLight', 'leafLime', 'leafSlate', 'leafTeal', 'leafMist'), 0.35, [0.055, 0.085], 0.8),
    rule(tones('pineDark', 'pineMid', 'pineLight'), 0.15, [0.03, 0.045], 1.1)
  ];
}
