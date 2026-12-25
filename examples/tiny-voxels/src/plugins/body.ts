import type { EngineContext } from '@voxel/engine/worker';
import { playerBody } from '../config';

type Player = NonNullable<EngineContext['player']>;

/**
 * Da ao jogador a altura pedida, em metros, com corpo e movimento proporcionais (config.ts) e os
 * pes onde estao. Sem espaco para crescer ali, nao muda nada e devolve `false`.
 */
export function applyBody(player: Player, height: number): boolean {
  const s = player.voxelsPerBlock, to = playerBody(height), before = { ...player.getDimensions() };
  const was = player.body.checkCollisionAt(player.body.position, player.world);
  player.setDimensions({ width: to.width * s, height: to.height * s, eyeHeight: to.eyes * s }, true);
  if (!was && player.body.checkCollisionAt(player.body.position, player.world)) {
    player.setDimensions(before, true);
    return false;
  }
  player.stepHeight = Math.round(to.step * s);
  player.body.followGround = true;
  player.mv.SNEAK_EYE_DROP = to.crouch * s;
  player.setGait(to.gait);
  return true;
}
