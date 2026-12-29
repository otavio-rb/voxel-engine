import { VoxelTool, type EngineContext, type EnginePlugin } from '@voxel/engine/worker';

/**
 * A barra de blocos, que escolhe o material da `VoxelTool` da engine. Instale antes dos plugins que usam `tool`.
 *
 * Emite `selection_change` ({ type, slot }) na pagina, que manda `hotbar:set` (ids),
 * `hotbar:slot` (indice) e `hotbar:block` (id).
 */
export class HotbarPlugin implements EnginePlugin {
  public readonly name = 'hotbar';
  /** Criada no `setup`; `null` num mundo sem jogador. */
  public tool: VoxelTool | null = null;
  private slot = 0;

  /** `types`: ids nas teclas 1 a 9 e na roda do mouse. */
  constructor(private types: number[] = []) {}

  public setup(ctx: EngineContext): void {
    if (!ctx.player) return;
    const tool = this.tool = new VoxelTool(ctx, { material: this.types[0] }).listen(ctx);

    const select = (type: number, slot: number) => {
      if (type === tool.material && slot === this.slot) return;
      tool.material = type;
      this.slot = slot;
      ctx.emitToMain('selection_change', { type, slot });
    };
    const selectSlot = (slot: number) => { if (slot in this.types) select(this.types[slot], slot); };

    ctx.on<string>('keydown', (key) => { if (key >= '1' && key <= '9') selectSlot(parseInt(key, 10) - 1); });
    ctx.on<number>('wheel', (direction) => {
      const n = this.types.length;
      if (n > 0) selectSlot((((this.slot + direction) % n) + n) % n);
    });
    ctx.onMessage<number[]>('hotbar:set', (types) => {
      if (!Array.isArray(types)) return;
      this.types = [...types];
      this.slot = Math.min(this.slot, Math.max(0, types.length - 1));
      selectSlot(this.slot);
    });
    ctx.onMessage<number>('hotbar:slot', selectSlot);
    ctx.onMessage<number>('hotbar:block', (type) => {
      const slot = this.types.indexOf(type);
      select(type, slot === -1 ? this.slot : slot);
    });
  }
}
