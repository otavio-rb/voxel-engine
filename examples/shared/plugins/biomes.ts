import type { EnginePlugin, FixedUpdateEvent } from '@voxel/engine/worker';
import { BIOMES, findBiome, type BiomeInfo } from '../content/generators/overworldBiomes';
import { nearestBiome, type Landing } from '../content/generators/overworldSearch';
import { surfaceOf } from '../content/surface';
import { chat } from './chat';

/** Ticks a espera do terreno de um destino antes de desistir de medir o chao. */
const PATIENCE = 600;

/** `/bioma <tipo>`: leva ao bioma mais proximo desse tipo. Sem tipo, diz onde o jogador esta. */
export const biomesPlugin: EnginePlugin = {
  name: 'biomes',
  setup(ctx) {
    const { player, world, commands } = ctx;
    if (!player) return;

    // Um destino recem-escolhido ainda nao tem terreno: o jogador espera parado ate ele chegar.
    let trip: { biome: BiomeInfo; spots: Landing[]; next: number; ticks: number; from: number } | null = null;

    ctx.on<FixedUpdateEvent>('fixedUpdate', () => {
      if (!trip) return;
      if (world.activeDimension.generatorId !== 'standard') { trip = null; return; }
      const spot = trip.spots[trip.next];
      const ground = world.findGround(spot.x, spot.z, spot.y + 5, spot.y - 4, 3);
      if (ground === null && trip.next < trip.spots.length - 1) {
        trip.next++;
        return;
      }
      const y = ground ?? spot.y;
      player.teleport(spot.x + 0.5, y + 1 + player.body.eyeHeight, spot.z + 0.5);
      if (ground === undefined && ++trip.ticks < PATIENCE) return;
      chat(ctx, `🧭 ${trip.biome.name}: ${spot.x}, ${y + 1}, ${spot.z} (a ${trip.from} blocos).`);
      trip = null;
    });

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
      ctx.started = true;
      trip = { biome, spots, next: 0, ticks: 0, from: Math.round(Math.hypot(spots[0].x - x, spots[0].z - z)) };
    }, {
      usage: '<tipo>',
      description: 'Leva ao bioma mais próximo do tipo pedido. Sem tipo, mostra o bioma atual e a lista.'
    });
  }
};
