import type { BlockPosition, EngineContext, EnginePlugin, RenderEvent } from '@voxel/engine/worker';
import type { Vector3 } from 'three';
import PlayerInteraction from './PlayerInteraction';

/** `block:break` e `block:place`, para os plugins e para a pagina. */
export interface BlockInteractionEvent {
  position: BlockPosition;
  normal: BlockPosition;
  blockType?: number;
}

/**
 * Quebrar, colocar e a barra de blocos. Instale antes dos plugins que usam `interaction`.
 *
 * Emite `block:break` e `block:place` (BlockInteractionEvent) no worker e na pagina, e
 * `selection_change` ({ type, slot }) na pagina. A pagina manda `hotbar:set` (ids),
 * `hotbar:slot` (indice) e `hotbar:block` (id).
 */
export class BlockInteractionPlugin implements EnginePlugin {
  public readonly name = 'block-interaction';
  /** Criada no `setup`; `null` num mundo sem jogador. */
  public interaction: PlayerInteraction | null = null;

  /** `hotbar`: ids nas teclas 1 a 9 e na roda do mouse. */
  constructor(private readonly hotbar: number[] = []) {}

  public setup(ctx: EngineContext): void {
    if (!ctx.player) return;
    const interaction = this.interaction = new PlayerInteraction(ctx.camera, ctx.world);
    interaction.setHotbar(this.hotbar);

    const announce = (name: string) => (pos: Vector3, normal: Vector3, blockType?: number) => {
      const event: BlockInteractionEvent = {
        position: { x: pos.x, y: pos.y, z: pos.z },
        normal: { x: normal.x, y: normal.y, z: normal.z },
        blockType
      };
      ctx.emit(name, event);
      ctx.emitToMain(name, event);
    };
    interaction.onBlockDestroyed = announce('block:break');
    interaction.onBlockPlaced = announce('block:place');
    interaction.onSelectionChange = (type, slot) => ctx.emitToMain('selection_change', { type, slot });

    ctx.on<string>('keydown', (key) => interaction.onKeyDown(key));
    ctx.on<number>('mousedown', (button) => interaction.onMouseDown(button));
    ctx.on<number>('mouseup', (button) => interaction.onMouseUp(button));
    ctx.on<number>('wheel', (direction) => interaction.onWheel(direction));
    ctx.on<boolean>('lock', (locked) => interaction.setLock(locked));
    ctx.on<RenderEvent>('render', ({ frameDeltaMs }) => interaction.update(frameDeltaMs));

    ctx.onMessage<number[]>('hotbar:set', (types) => { if (Array.isArray(types)) interaction.setHotbar(types); });
    ctx.onMessage<number>('hotbar:slot', (slot) => interaction.selectSlot(slot));
    ctx.onMessage<number>('hotbar:block', (type) => interaction.setSelectedBlockType(type));
  }
}
