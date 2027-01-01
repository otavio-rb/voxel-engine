import type { EnginePlugin } from '@voxel/engine/worker';
import { BIOMES, findBiome } from '../content/generators/overworldBiomes';
import { nearestBiome } from '../content/generators/overworldSearch';
import { surfaceOf } from '../content/surface';
import { chat } from './chat';
import { createTraveler } from './journey';

/** `/bioma <tipo>`: leva ao bioma mais proximo desse tipo. Sem tipo, diz onde o jogador esta. */
export const biomesPlugin: EnginePlugin = {
  name: 'biomes',
  setup(ctx) {
    const { player, world, commands } = ctx;
    if (!player) return;

    const travel = createTraveler(ctx, () => world.activeDimension.generatorId === 'standard');

    commands.register(['/bioma', '/biome'], (args) => {
      const shape = surfaceOf(world);
      if (!shape) {
        chat(ctx, 'O comando /bioma só funciona no mundo padrão.');
        return;
      }
      const { x, z } = player.camera.position;
      const here = BIOMES[shape.at(Math.floor(x), Math.floor(z)).biome];
      const biome = findBiome(args.join(' '));
      if (!biome) {
        const names = Object.values(BIOMES).map((b) => b.aliases[0] ?? b.id).join(', ');
        chat(ctx, args.length
          ? `Não conheço o bioma "${args.join(' ')}". Tipos: ${names}.`
          : `🧭 Você está em: ${here.name}.\nPara viajar: /bioma <tipo>. Tipos: ${names}.`);
        return;
      }
      if (biome === here) {
        chat(ctx, `🧭 Você já está em: ${here.name}.`);
        return;
      }
      const spots = nearestBiome(shape, biome, x, z);
      if (!spots.length) {
        chat(ctx, `Nenhum lugar de "${biome.name}" por perto.`);
        return;
      }
      const from = Math.round(Math.hypot(spots[0].x - x, spots[0].z - z));
      travel({
        spots, search: { up: 5, down: 4, clearance: 3 },
        arrived: (spot, y) => chat(ctx, `🧭 ${biome.name}: ${spot.x}, ${y + 1}, ${spot.z} (a ${from} blocos).`)
      });
    }, {
      usage: '<tipo>',
      description: 'Leva ao bioma mais próximo do tipo pedido. Sem tipo, mostra o bioma atual e a lista.'
    });
  }
};
