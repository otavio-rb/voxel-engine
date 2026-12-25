import type { EngineContext } from '@voxel/engine/worker';
import { PLAYER_BODY } from '../config';

type Player = NonNullable<EngineContext['player']>;

/** Aplica as medidas de config.ts, vezes `scale`, mantendo os pes onde estao. */
export function applyBody(player: Player, scale = player.playerScale): void {
  const feet = player.body.position.y - player.body.eyeHeight;
  if (scale !== player.playerScale) player.setScale(scale);
  const s = player.voxelsPerBlock * scale;
  player.setDimensions({ width: PLAYER_BODY.width * s, height: PLAYER_BODY.height * s, eyeHeight: PLAYER_BODY.eyes * s });
  player.mv.SNEAK_EYE_DROP = PLAYER_BODY.crouch * s;
  player.stepHeight = Math.round(PLAYER_BODY.step * s);
  player.body.followGround = true;
  player.body.position.y = feet + PLAYER_BODY.eyes * s;
}
