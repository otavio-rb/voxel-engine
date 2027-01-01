import { type EngineContext, type EnginePlugin, type FixedUpdateEvent } from '@voxel/engine/worker';
import { ExplosionManager } from '../../../shared/effects/ExplosionManager';
import { chat } from '../../../shared/plugins/chat';
import { aimedPoint } from '../../../shared/plugins/physics';
import { REACH } from '../config';

const STANDARD = 1, MAX = 2.5;

/** `/explode`: abre uma cratera na mira e lanca o que se soltar. O raio vem em metros. */
export class ExplosionPlugin implements EnginePlugin {
  public readonly name = 'tiny-explosion';

  public setup(ctx: EngineContext): void {
    const { player, world, voxelsPerBlock: s } = ctx;
    if (!player) return;
    const explosions = new ExplosionManager(ctx.scene, ctx.physics);
    explosions.onExplosion = ({ position, radius }) => ctx.sound.play('explosion', position, { gain: 0.6 + 0.4 * radius / (MAX * s), rate: 1.2 - 0.3 * radius / (MAX * s) });
    ctx.on<FixedUpdateEvent>('fixedUpdate', ({ deltaMs }) => explosions.update(deltaMs));

    ctx.commands.register(['/explode', '/boom'], ([arg]) => {
      const radius = arg === undefined ? STANDARD : Number(arg.replace(',', '.'));
      if (!(radius > 0)) return chat(ctx, `Uso: /explode [raio em metros, até ${MAX}]. Exemplo: /explode ${STANDARD}`);
      const position = aimedPoint(ctx, REACH * 3, 6 * s);
      // Os detritos do efeito sao cubos de meio voxel: aqui quem voa sao os pedacos soltos.
      explosions.createExplosion({ position, radius: Math.min(radius, MAX) * s, triggerDebris: false }, world, player);
    }, { usage: '[raio em metros]', description: 'Explode o que está na mira e lança os pedaços.' });
  }
}
