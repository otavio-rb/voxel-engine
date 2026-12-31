import type { EnginePlugin } from '@voxel/engine/worker';
import { RNG } from '@voxel/engine/worker';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { chat } from '../../../shared/plugins/chat';
import { createTraveler } from '../../../shared/plugins/journey';
import { BIOMES, findBiome, type BiomeDef } from '../content/world/biomes';
import { nearestBiome } from '../content/world/search';
import { WorldShape } from '../content/world/shape';

/** `/bioma <tipo>`: leva ao bioma mais proximo desse tipo. Sem tipo, diz onde o jogador esta. */
export const biomesPlugin: EnginePlugin = {
  name: 'tiny-biomes',
  setup(ctx) {
    const { player, world, commands, voxelsPerBlock: s } = ctx;
    if (!player) return;
    const travel = createTraveler(ctx);
    let shape: WorldShape | null = null;
    const names = BIOMES.map((b) => (b.id === 'desert' ? 'deserto, oasis' : b.aliases[0])).join(', ');

    commands.register(['/bioma', '/biome'], (args) => {
      const { seed } = world.params;
      if (shape?.seed !== seed) shape = new WorldShape(new SimplexNoise(new RNG(seed)), seed);
      const x = player.camera.position.x / s, z = player.camera.position.z / s, weights = shape.biome(x, z);
      const here = BIOMES.reduce((a: BiomeDef, b, i) => (weights[i] > weights[BIOMES.indexOf(a)] ? b : a));
      const wanted = args.join(' '), def = findBiome(wanted);
      if (!def) {
        return chat(ctx, wanted
          ? `Não conheço o bioma "${wanted}". Tipos: ${names}.`
          : `🧭 Você está em: ${here.name}.\nPara viajar: /bioma <tipo>. Tipos: ${names}.`);
      }
      const atWater = /^o[aá]sis$/i.test(wanted.trim());
      if (def === here && !atWater) return chat(ctx, `🧭 Você já está em: ${here.name}.`);
      const spots = nearestBiome(shape, def, s, x, z, atWater);
      if (!spots.length) return chat(ctx, `Nenhum lugar de "${def.name}" por perto.`);
      travel({
        spots, search: { up: Math.round(1.5 * s), down: Math.round(1.5 * s), clearance: Math.ceil(player.body.eyeHeight * 1.3) },
        arrived: (spot) => chat(ctx, `🧭 ${def.name}: a ${Math.round(Math.hypot(spot.x / s - x, spot.z / s - z))} metros de onde você estava.`)
      });
    }, {
      usage: '<tipo>',
      description: 'Leva ao bioma mais próximo do tipo pedido. Sem tipo, mostra o bioma atual e a lista.'
    });
  }
};
