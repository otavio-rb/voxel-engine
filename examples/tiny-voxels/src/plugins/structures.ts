import type { EnginePlugin } from '@voxel/engine/worker';
import { RNG } from '@voxel/engine/worker';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { chat } from '../../../shared/plugins/chat';
import { createTraveler } from '../../../shared/plugins/journey';
import { BIOMES, biomeOf } from '../content/world/biomes';
import { viewsOf } from '../content/world/search';
import { WorldShape } from '../content/world/shape';
import { STRUCTURES, architectureOf, findStructure } from '../content/world/structures';

/** Ate onde se procura, em metros. */
const REACH = 3000;

/** `/estrutura <nome>`: leva a construcao mais proxima desse tipo. Sem nome, lista as do bioma e as outras. */
export const structuresPlugin: EnginePlugin = {
  name: 'tiny-structures',
  setup(ctx) {
    const { player, world, commands, voxelsPerBlock: s } = ctx;
    if (!player) return;
    const travel = createTraveler(ctx);
    let shape: WorldShape | null = null;
    const names = (list: readonly { aliases: readonly string[] }[]) => list.map((d) => d.aliases[0]).join(', ');

    commands.register(['/estrutura', '/estruturas', '/structure'], (args) => {
      const { seed } = world.params;
      if (shape?.seed !== seed) shape = new WorldShape(new SimplexNoise(new RNG(seed)), seed);
      const x = player.camera.position.x / s, z = player.camera.position.z / s, wanted = args.join(' '), def = findStructure(wanted);
      if (!def) {
        const here = biomeOf(shape.biome(x, z), x, z, seed), { large, small } = architectureOf(here.id), local = [...large, ...small];
        return chat(ctx, `${wanted ? `Não conheço a estrutura "${wanted}".` : `🏛️ Em ${here.name}: ${names(local)}.`}\nPara viajar: /estrutura <nome>. ${wanted ? 'Nomes' : 'Outras'}: ${names(wanted ? STRUCTURES : STRUCTURES.filter((d) => !local.includes(d)))}.`);
      }
      const site = shape.nearestSite(def, x, z, REACH), spots = site ? viewsOf(shape, site, s) : [];
      if (!site || !spots.length) return chat(ctx, `Nenhuma estrutura "${def.name}" por perto.`);
      travel({
        spots, search: { up: Math.round(1.5 * s), down: Math.round(1.5 * s), clearance: Math.ceil(player.body.eyeHeight * 1.3) },
        arrived: () => chat(ctx, `🏛️ ${def.name}: a ${Math.round(Math.hypot(site.x - x, site.z - z))} metros de onde você estava.`)
      });
    }, {
      usage: '<nome>',
      description: `Leva à estrutura mais próxima do tipo pedido. Sem nome, mostra a lista. São ${STRUCTURES.length} tipos em ${BIOMES.length} biomas.`
    });
  }
};
