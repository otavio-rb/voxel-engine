import { VoxelEngine, type EngineStats } from '@voxel/engine';
import UI from '../../game/ui/UI';
import { registerBlocks, TINY_BLOCK_METAS } from './content/blocks';
import { DEFAULT_HOTBAR, VOXELS_PER_BLOCK } from './config';
import { BRUSH_RADII_BLOCKS } from './plugins/sculptor';

type Mode = 'debug' | 'normal';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const nameOf = Object.fromEntries(TINY_BLOCK_METAS.map((m) => [m.id, m.name])) as Record<number, string>;

/** Blocos de cada aba do inventario. */
function categories(): Record<string, Set<number>> {
  const sets: Record<string, Set<number>> = {};
  for (const meta of TINY_BLOCK_METAS) (sets[meta.category] ??= new Set()).add(meta.id);
  return sets;
}

/**
 * Tela do tiny-voxels: a mesma interface do jogo de blocos (`examples/game/ui/UI.ts` e o CSS dele),
 * com os blocos daqui e um menu com o que faz sentido aqui.
 */
class TinyGame {
  private readonly engine: VoxelEngine;
  private readonly ui: UI;

  private isMenuOpen = true;
  /** O mundo carrega atras do menu; isto so vira verdade quando o jogador entra. */
  private hasPlayed = false;
  private mode: Mode = 'normal';
  private effects = true;
  private brush = 0;
  private aim = 'Nada';

  constructor() {
    registerBlocks();
    this.ui = new UI({
      blockNames: nameOf,
      categories: categories(),
      catalog: new Set(TINY_BLOCK_METAS.map((m) => m.id)),
      hotbar: DEFAULT_HOTBAR,
      extraStats: () => ({
        title: 'TINY VOXELS',
        rows: [
          ['Voxel', `${(100 / VOXELS_PER_BLOCK).toFixed(1)} cm (${VOXELS_PER_BLOCK} por metro)`],
          ['Modo', this.mode === 'normal' ? 'Sobrevivência' : 'Criativo (voo)'],
          ['Pincel', this.brushLabel(this.brush)],
          ['Mira', this.aim]
        ]
      })
    });

    this.engine = new VoxelEngine({
      canvas: document.querySelector<HTMLCanvasElement>('#scene')!,
      worker: new Worker(new URL('./workers/engine.worker.ts', import.meta.url), { type: 'module' })
    });
    // Com a entrada bloqueada, `start` comeca a carregar o mundo sem prender o mouse.
    this.engine.setInputBlocked(true);
    this.engine.start();
    this.engine.setHotbar(this.ui.currentHotbar);
    this.engine.selectSlot(this.ui.activeSlot);

    this.bindEngine();
    this.bindUI();
    this.bindMenu();
    this.setBrush(0);

    /** No console do navegador: `tinyVoxels.cmd('/scale', '0.5')`. O chat faz o mesmo. */
    (window as unknown as Record<string, unknown>).tinyVoxels = {
      engine: this.engine,
      cmd: (command: string, ...args: string[]) => this.engine.sendCommand(command, args)
    };
  }

  // ─── Menu ────────────────────────────────────────────────────────────────

  private openMenu(): void {
    if (this.isMenuOpen) return;
    if (this.ui.isInventoryOpen) this.ui.toggleInventory(false);
    this.isMenuOpen = true;
    this.engine.setInputBlocked(true);
    this.engine.unlockPointer();
    byId('menu-title').innerText = 'Jogo Pausado';
    byId('btn-resume').innerText = 'Voltar ao Jogo';
    byId('btn-spawn').style.display = 'block';
    byId('world-menu').classList.remove('hidden');
  }

  private play(): void {
    this.hasPlayed = true;
    this.isMenuOpen = false;
    byId('world-menu').classList.add('hidden');
    this.engine.setInputBlocked(false);
    this.engine.lockPointer();
  }

  private bindMenu(): void {
    const menu = byId('world-menu');
    menu.addEventListener('mousedown', (e) => e.stopPropagation());
    menu.addEventListener('click', (e) => e.stopPropagation());

    BRUSH_RADII_BLOCKS.forEach((radius, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mc-btn';
      button.innerText = `${Math.round(radius * 200)} cm`;
      button.addEventListener('click', () => this.setBrush(i));
      byId('brush-grid').appendChild(button);
    });

    byId('btn-mode-toggle').addEventListener('click', () => {
      this.setMode(this.mode === 'normal' ? 'debug' : 'normal');
      this.engine.setFlightMode(this.mode === 'debug');
    });
    byId('shaders-toggle').addEventListener('click', () => {
      this.effects = !this.effects;
      byId('shaders-text').innerText = this.effects ? 'Ativado' : 'Desativado';
      this.engine.toggleShaders(this.effects);
    });
    byId('btn-resume').addEventListener('click', () => this.play());
    byId('btn-spawn').addEventListener('click', () => {
      this.engine.sendCommand('/spawn', ['--silent']);
      this.play();
    });
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    byId('mode-text').innerText = mode === 'normal' ? 'Sobrevivência' : 'Criativo';
    byId('mode-desc').innerText = mode === 'normal' ? 'Física e gravidade ativadas.' : 'Voo livre e sem restrições.';
  }

  // ─── Pincel ──────────────────────────────────────────────────────────────

  private brushLabel(index: number): string {
    const meters = BRUSH_RADII_BLOCKS[index], r = meters * VOXELS_PER_BLOCK;
    return `${Math.round(meters * 200)} cm (~${Math.round((4 / 3) * Math.PI * r ** 3).toLocaleString('pt-BR')} voxels)`;
  }

  private setBrush(index: number): void {
    this.brush = index;
    this.engine.send('tiny:set_sculpt', { brushRadiusBlocks: BRUSH_RADII_BLOCKS[index] });
    [...byId('brush-grid').children].forEach((b, i) => b.classList.toggle('active', i === index));
    byId('brush-desc').innerText = `Cada clique cava ou constrói uma esfera de ${this.brushLabel(index)}.`;
  }

  // ─── Ligacoes ────────────────────────────────────────────────────────────

  private bindEngine(): void {
    this.engine.on<EngineStats>('stats', (stats) => this.ui.update(stats));
    this.engine.on<{ type: number; slot?: number }>('selection_change', ({ type, slot }) => this.ui.updateSelectedBlock(type, slot));
    this.engine.on<{ text: string }>('chat:message', ({ text }) => this.ui.addChatMessage(text));
    this.engine.on<{ text: string }>('tiny:notice', ({ text }) => this.ui.addChatMessage(text));
    this.engine.on<{ mode: Mode }>('player:mode', ({ mode }) => this.setMode(mode));
    this.engine.on<{ target: number | null; meters: number }>('tiny:stats_update', ({ target, meters }) => {
      this.aim = target === null ? 'Nada' : `${this.ui.getBlockDisplayName(target)} (${meters.toFixed(1)} m)`;
    });
    this.engine.on<{ isLocked: boolean; wasLocked: boolean }>('lock_change', ({ isLocked, wasLocked }) => {
      if (wasLocked && !isLocked && !this.ui.isChatOpen && !this.ui.isInventoryOpen) this.openMenu();
    });
  }

  /** Atalhos e foco do mouse iguais aos do jogo de blocos (`examples/game/main.ts`), mais o pincel. */
  private bindUI(): void {
    document.addEventListener('keydown', (e) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      const key = e.key.toLowerCase(), playing = !this.isMenuOpen && !this.ui.isInventoryOpen && !this.ui.isChatOpen;

      if (key === 'e' && !this.isMenuOpen && !this.ui.isChatOpen) this.ui.toggleInventory();
      else if (key === 'escape') {
        if (this.ui.isInventoryOpen) this.ui.toggleInventory(false);
        else if (this.isMenuOpen) { if (this.hasPlayed) this.play(); }
        else if (!this.ui.isChatOpen) this.openMenu();
      } else if (key === 'f3') this.ui.toggleDebugOverlay();
      else if (key === ';' && playing) this.ui.toggleChat(true);
      else if (key === '/' && playing) this.ui.toggleChat(true, '/');
      else if (key === 'b' && playing) {
        this.setBrush((this.brush + 1) % BRUSH_RADII_BLOCKS.length);
        this.ui.addChatMessage(`Pincel: ${this.brushLabel(this.brush)}.`);
      } else return;
      e.preventDefault();
    });

    const focus = () => {
      const busy = this.isMenuOpen || this.ui.isChatOpen || this.ui.isInventoryOpen;
      this.engine.setInputBlocked(busy);
      if (busy) this.engine.unlockPointer();
      else this.engine.lockPointer();
    };
    this.ui.onToggle = focus;
    this.ui.onToggleInventory = focus;
    this.ui.onUpdateHotbar = (types) => this.engine.setHotbar(types);
    this.ui.onOpenMenu = () => this.openMenu();
    this.ui.onSelectSlot = (slot) => this.engine.selectSlot(slot);
    this.ui.onCommand = (command, args) => this.engine.sendCommand(command, args);
  }
}

new TinyGame();
