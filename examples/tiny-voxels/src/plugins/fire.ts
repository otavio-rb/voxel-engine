import type { EnginePlugin, FixedUpdateEvent } from '@voxel/engine/worker';
import { SETTINGS } from '../settings';

/** Ate onde o fogo solta faisca e fumaca, em metros. */
const REACH = SETTINGS.phone ? 14 : 26;
/** Quantas por segundo saem de cada pedaco de fogo, e o teto do conjunto: muitas tochas nao enchem o ar. */
const SPARKS = 1.6, SMOKE = 1.1, MOST = SETTINGS.phone ? 8 : 24;
const GREYS = [0xcfcbc4, 0xe0dcd5, 0xb9b5ae];

/** O que sai das chamas do mundo: a faisca que sobe e apaga, e a fumaca que o vento leva. */
export const firePlugin: EnginePlugin = {
  name: 'tiny-fire',
  setup(ctx) {
    const { world, particles, voxelsPerBlock: m } = ctx, cube = m < 20 ? 0.5 : 1;
    const fires: Array<{ x: number; y: number; z: number }> = [];
    const around = () => (Math.random() - 0.5) * 0.3 * m;
    let look = 0;
    ctx.on<FixedUpdateEvent>('fixedUpdate', ({ deltaMs }) => {
      if ((look -= deltaMs) <= 0) {
        look = 500;
        fires.length = 0;
        world.flamesNear(world.viewpoint, REACH * m, ({ x, y, z }) => fires.push({ x, y, z }));
      }
      if (!fires.length) return;
      const share = Math.min(1, MOST / fires.length) * (deltaMs / 1000);
      for (const { x, y, z } of fires) {
        if (Math.random() < SPARKS * share) particles.emit({
          position: { x: x + around(), y, z: z + around() }, velocity: { x: around() * 0.08, y: (0.05 + Math.random() * 0.05) * m, z: around() * 0.08 },
          color: Math.random() < 0.5 ? 0xffa030 : 0xff6a1a, glow: true, size: cube * 0.4, upright: true, gravity: 0, drag: 0.97, flutter: 0.02 * m, drift: 0.5, lifetime: 16 + Math.random() * 20
        });
        // Sem colisao: a fumaca da lareira sobe por dentro da chamine e aparece em cima.
        if (Math.random() < SMOKE * share) particles.emit({
          position: { x: x + around() * 0.6, y: y + 0.4 * m, z: z + around() * 0.6 }, velocity: { x: 0, y: 0.045 * m, z: 0 },
          color: GREYS[Math.floor(Math.random() * GREYS.length)], size: cube * (0.5 + Math.random() * 0.6), upright: true, gravity: -0.00035 * m, drag: 0.985, flutter: 0.012 * m, drift: 0.22,
          collide: false, lifetime: 90 + Math.random() * 70
        });
      }
    });
  }
};
