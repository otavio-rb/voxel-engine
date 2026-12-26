import { DynamicResolution, type EngineContext, type EnginePlugin } from '@voxel/engine/worker';
import { PHONE_DYNAMIC, PHONE_RESOLUTION, SETTINGS, WIND, type Effects, type Resolution, type WindChoice } from '../settings';
import type { HealthMessage } from '../types';

/** Qualidade que a pagina troca com o jogo aberto, e os numeros que o painel mostra. */
export class DevicePlugin implements EnginePlugin {
  public readonly name = 'tiny-device';

  public setup(ctx: EngineContext): void {
    const post = ctx.postProcessor;
    const resolution = (choice: Resolution) => {
      post.dynamicResolution = PHONE_RESOLUTION[choice].dynamic ? new DynamicResolution(PHONE_DYNAMIC) : null;
      post.renderScale = 1;
    };
    const effects = (quality: Effects) => ctx.setShaderQuality(quality);
    if (SETTINGS.phone) {
      resolution(SETTINGS.resolution);
      effects(SETTINGS.effects);
    }
    ctx.onMessage<Resolution>('tiny:resolution', resolution);
    ctx.onMessage<Effects>('tiny:effects', effects);
    ctx.onMessage<number | null>('tiny:max_fps', (fps) => { ctx.maxFps = fps; });
    ctx.onMessage<WindChoice>('tiny:wind', (choice) => { if (WIND[choice]) ctx.world.wind.set(WIND[choice]); });

    const frames: number[] = [];
    let elapsed = 0, glErrors = 0;
    ctx.on<{ frameDeltaMs: number }>('render', ({ frameDeltaMs }) => {
      frames.push(frameDeltaMs);
      elapsed += frameDeltaMs;
      if (elapsed < 1000) return;
      const gl = ctx.renderer.getContext();
      // `getError` espera a placa; uma vez por segundo, e so onde ele serve para algo.
      if (SETTINGS.phone && !gl.isContextLost() && gl.getError() !== gl.NO_ERROR) glErrors++;
      const sorted = frames.splice(0).sort((a, b) => a - b), map = ctx.world.brickMapStats();
      ctx.emitToMain('tiny:health', {
        p95: sorted[Math.floor((sorted.length - 1) * 0.95)],
        width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, scale: post.renderScale,
        glErrors, bricks: map?.slotsUsed ?? 0, bricksTotal: map?.totalSlots ?? 0, bricksMissing: map?.allocFailures ?? 0
      } satisfies HealthMessage);
      elapsed = 0;
    });
  }
}
