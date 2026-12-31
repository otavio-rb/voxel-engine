import type { EnginePlugin } from '@voxel/engine/worker';
import { VOLCANO_CELL, getVolcanoInCell, type VolcanoInfo } from '../content/generators/overworldShape';
import { surfaceOf } from '../content/surface';
import { chat } from './chat';

/** `/volcano`: teleports to the nearest supervolcano of the standard generator. */
export const volcanoPlugin: EnginePlugin = {
  name: 'volcano',
  setup(ctx) {
    const { player, world } = ctx;
    if (!player) return;

    ctx.commands.register(['/volcano', '/vulcao'], () => {
      const shape = surfaceOf(world);
      if (!shape) {
        chat(ctx, 'O comando /vulcao só funciona no mundo padrão.');
        return;
      }
      const { x, z } = player.camera.position;
      let nearestV = getVolcanoInCell(1, 1); // este existe sempre
      const distance = (v: VolcanoInfo) => Math.hypot(v.x - x, v.z - z);
      for (let dx = -3; dx <= 3; dx++) {
        for (let dz = -3; dz <= 3; dz++) {
          const v = shape.volcanoIn(x + dx * VOLCANO_CELL, z + dz * VOLCANO_CELL);
          if (v && distance(v) < distance(nearestV)) nearestV = v;
        }
      }
      const rimX = nearestV.x + nearestV.craterR;
      player.teleport(rimX, shape.at(rimX, nearestV.z).height + 4, nearestV.z);
      chat(ctx, `🌋 Teleportado para o topo do vulcão em (${nearestV.x}, ${nearestV.z})!`);
    });
  }
};
