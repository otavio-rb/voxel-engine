import { Vector3 } from 'three';
import { blockRegistry, type EngineContext, type EnginePlugin, raycastVoxel } from '@voxel/engine/worker';
import { BRUSH_RADII, brushCenter, keepForward, playerBox } from '../brush';
import { REACH } from '../config';
import { TinyBlockType } from '../content/blocks';

const MAX_RADIUS = BRUSH_RADII[BRUSH_RADII.length - 1];

const POURS = [
  { names: ['/water', '/agua'], type: TinyBlockType.ClearWater, radius: 0.5, icon: '💧', what: 'de água' },
  { names: ['/lava', '/magma'], type: TinyBlockType.LavaCore, radius: 0.5, icon: '🔥', what: 'de lava' },
  { names: ['/spring', '/fonte'], type: TinyBlockType.WaterSpring, radius: 0.3, icon: '🌊', what: 'de nascente' }
];

/** Raio pedido no chat, em metros, dentro do que se edita sem travar. `null` se nao for um raio. */
export function pourRadius(arg: string | undefined, standard: number): number | null {
  if (arg === undefined) return standard;
  const radius = Number(arg.replace(',', '.'));
  return radius > 0 ? Math.min(radius, MAX_RADIUS) : null;
}

/** `/water`, `/lava` e `/spring`: uma esfera de fluido na mira. So ocupa espaco vazio. */
export class FluidPlugin implements EnginePlugin {
  public readonly name = 'tiny-fluid';

  public setup(ctx: EngineContext): void {
    const { player } = ctx;
    if (!player) return;
    const look = new Vector3();
    const center = new Vector3();

    for (const { names, type, radius: standard, icon, what } of POURS) {
      ctx.commands.register(names, ([arg]) => {
        const say = (text: string) => ctx.emitToMain('chat:message', { text });
        const metres = pourRadius(arg, standard);
        if (metres === null) {
          say(`Uso: ${names[0]} [raio em metros, até ${MAX_RADIUS}]. Exemplo: ${names[0]} ${standard}`);
          return;
        }
        const radius = metres * ctx.voxelsPerBlock;
        ctx.camera.getWorldDirection(look);
        const hit = raycastVoxel(ctx.world, ctx.camera.position, look, REACH * 2);
        // A nascente e solida: como qualquer bloco, nao pode nascer em cima do jogador.
        const avoid = player && blockRegistry.isSolid(type) ? playerBox(player.body) : undefined;
        if (hit?.hit) {
          keepForward(look, ctx.camera);
          brushCenter(center, hit, radius, 'build', look, avoid);
        } else center.copy(ctx.camera.position).addScaledVector(look, 4 * ctx.voxelsPerBlock);

        const count = ctx.world.editSphere(center, radius, 'fill', type).length;
        say(count > 0
          ? `${icon} ${count.toLocaleString('pt-BR')} voxels ${what} em ${Math.round(metres * 200)} cm de largura.`
          : `${icon} Nada foi colocado: ali não há espaço vazio, já tem água, lava ou bloco. Mire em outro lugar.`);
      }, { usage: '[raio em metros]', description: `Coloca uma esfera ${what} na mira.` });
    }
  }
}
