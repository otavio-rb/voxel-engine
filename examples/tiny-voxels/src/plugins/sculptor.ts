import { BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, Vector3 } from 'three';
import { type EngineContext, type EnginePlugin, blockRegistry, raycastVoxel } from '@voxel/engine/worker';
import { BRUSH_RADII, DEFAULT_BRUSH, brushCenter, type BrushAction, type BrushSizes } from '../brush';
import type { SetBrushMessage } from '../types';
import { applyBody } from './body';

/** Tres aneis de raio 1: o desenho de uma esfera que se enxerga de qualquer lado. */
function rings(): BufferGeometry {
  const n = 48, points: number[] = [];
  for (let axis = 0; axis < 3; axis++) for (let i = 0; i < n * 2; i++) {
    const a = (Math.floor((i + 1) / 2) / n) * Math.PI * 2, p = [Math.cos(a), Math.sin(a)];
    p.splice(axis, 0, 0);
    points.push(...p);
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3));
}

/**
 * Quebra com o botao esquerdo e constroi com o direito, em esferas, cada um com o seu tamanho.
 * O contorno preto na mira e o que quebra; o branco, o que constroi.
 */
export class SculptorPlugin implements EnginePlugin {
  public readonly name = 'tiny-sculptor';

  private readonly sizes: BrushSizes = { carve: BRUSH_RADII[DEFAULT_BRUSH], build: BRUSH_RADII[DEFAULT_BRUSH] };
  private readonly look = new Vector3();
  private readonly center = new Vector3();

  public setup(ctx: EngineContext): void {
    const { interaction, player } = ctx;
    if (!interaction || !player) return;

    // Alcance em blocos: esculpir minivoxel exige chegar longe
    interaction.reach = 8 * ctx.voxelsPerBlock;

    const max = BRUSH_RADII[BRUSH_RADII.length - 1];
    ctx.onMessage<SetBrushMessage>('tiny:set_brush', (data) => {
      for (const action of ['carve', 'build'] as const) {
        const radius = data?.[action];
        if (typeof radius === 'number' && radius > 0) this.sizes[action] = Math.min(max, radius);
      }
    });

    ctx.commands.register(['/scale', '/escala'], (args, cmdCtx) => {
      if (!cmdCtx.player) return;
      const val = parseFloat(args[0]);
      if (!Number.isFinite(val) || val <= 0.05 || val > 3.0) {
        ctx.emitToMain('tiny:notice', { text: 'Uso: /scale <0.1 a 3.0> (ex: /scale 0.35 para miniatura, 1.0 para normal)' });
        return;
      }
      applyBody(cmdCtx.player, val);
      ctx.emitToMain('tiny:notice', { text: `Escala do personagem ajustada para ${val}x.` });
    });

    const aim = () => {
      ctx.camera.getWorldDirection(this.look);
      const hit = raycastVoxel(ctx.world, ctx.camera.position, this.look, interaction.reach);
      return hit?.hit ? hit : null;
    };
    type Hit = NonNullable<ReturnType<typeof aim>>;
    const place = (hit: Hit, action: BrushAction) => {
      // Olhando reto para baixo nao ha "frente": vale para onde o corpo esta virado.
      if (Math.hypot(this.look.x, this.look.z) < 0.05) this.look.set(0, 1, 0).applyQuaternion(ctx.camera.quaternion);
      const { position: p, eyeHeight, dimensions } = player.body;
      const solid = blockRegistry.isSolid(interaction.getSelectedBlockType());
      return brushCenter(this.center, hit, this.sizes[action] * ctx.voxelsPerBlock, action, this.look,
        solid ? { x: p.x, feet: p.y - eyeHeight, z: p.z, width: dimensions.width, height: dimensions.height } : undefined);
    };

    // Substitui a interacao de 1 voxel da engine por edicao de volume.
    interaction.clickHandler = (button: number) => {
      const hit = aim();
      if (!hit || (button !== 0 && button !== 2)) return true;
      const action: BrushAction = button === 0 ? 'carve' : 'build';
      ctx.world.editSphere(place(hit, action), this.sizes[action] * ctx.voxelsPerBlock,
        action === 'carve' ? 'destroy' : 'fill', interaction.getSelectedBlockType());
      return true;
    };

    const geometry = rings();
    const outline = (color: number, opacity: number) => {
      const lines = new LineSegments(geometry, new LineBasicMaterial({ color, transparent: true, opacity, depthTest: false }));
      lines.renderOrder = 3;
      lines.visible = false;
      ctx.scene.add(lines);
      return lines;
    };
    const outlines = { carve: outline(0x000000, 0.8), build: outline(0xffffff, 0.4) };
    ctx.on('render', () => {
      const hit = aim();
      for (const action of ['carve', 'build'] as const) {
        const lines = outlines[action], radius = this.sizes[action] * ctx.voxelsPerBlock;
        // Um voxel so ja tem o contorno da engine.
        lines.visible = hit !== null && radius > 0.5;
        if (!lines.visible) continue;
        lines.position.copy(place(hit!, action));
        lines.scale.setScalar(radius);
      }
    });
  }
}
