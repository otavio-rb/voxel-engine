import { VoxelEngine, type EngineStats } from '@voxel/engine';
import UI from '../../game/ui/UI';
import { registerBlocks, TINY_BLOCK_METAS } from './content/blocks';
import { DEFAULT_HOTBAR, VOXELS_PER_BLOCK } from './config';
import { BRUSH_RADII, DEFAULT_BRUSH, brushLabel, type BrushAction } from './brush';

type Mode = 'debug' | 'normal';

const BRUSHES: Array<{ action: BrushAction; name: string; less: string; more: string }> = [
  { action: 'carve', name: 'Quebrar', less: 'z', more: 'x' },
  { action: 'build', name: 'Construir', less: 'r', more: 't' }
];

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
  /** Posicao em `BRUSH_RADII` de cada tamanho. */
  private readonly brush: Record<BrushAction, number> = { carve: DEFAULT_BRUSH, build: DEFAULT_BRUSH };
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
          ['Quebrar', brushLabel(this.brush.carve)],
          ['Construir', brushLabel(this.brush.build)],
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
    this.bindBrush();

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

    byId('btn-mode-toggle').addEventListener('click', () => {
      this.setMode(this.mode === 'normal' ? 'debug' : 'normal');
      this.engine.setFlightMode(this.mode === 'debug');
    });
    byId('shaders-toggle').addEventListener('click', () => {
      this.effects = !this.effects;
      byId('shaders-text').innerText = this.effects ? 'Ativado' : 'Desativado';
      this.engine.toggleShaders(this.effects);
    });
    const start = byId<HTMLButtonElement>('btn-resume');
    start.addEventListener('click', () => this.play());
    start.innerText = 'Jogar';
    start.disabled = false;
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

  /** Os mesmos botoes ao lado da barra, no inventario e na pausa: todo `.brush` da pagina. */
  private bindBrush(): void {
    for (const box of document.querySelectorAll('.brush')) for (const { action, name, less, more } of BRUSHES) {
      const row = document.createElement('div');
      row.className = 'brush-row';
      row.innerHTML = `<span class="brush-name">${name}</span><button type="button" title="Diminuir (${less.toUpperCase()})">−</button>` +
        `<span class="brush-size" data-brush="${action}"></span><button type="button" title="Aumentar (${more.toUpperCase()})">+</button>` +
        `<span class="brush-key">${less.toUpperCase()} ${more.toUpperCase()}</span>`;
      [...row.querySelectorAll('button')].forEach((button, i) => {
        // Sem tirar o foco da busca nem deixar o espaco apertar o botao durante o jogo.
        button.addEventListener('mousedown', (e) => e.preventDefault());
        button.addEventListener('click', () => this.setBrush(action, this.brush[action] + (i ? 1 : -1)));
      });
      box.appendChild(row);
    }
    for (const { action } of BRUSHES) this.setBrush(action, this.brush[action]);
  }

  private setBrush(action: BrushAction, index: number): void {
    const last = BRUSH_RADII.length - 1, i = this.brush[action] = Math.max(0, Math.min(last, index));
    this.engine.send('tiny:set_brush', { [action]: BRUSH_RADII[i] });
    for (const size of document.querySelectorAll<HTMLElement>(`.brush-size[data-brush=${action}]`)) {
      size.innerText = brushLabel(i);
      const [less, more] = size.parentElement!.querySelectorAll('button');
      less.disabled = i === 0;
      more.disabled = i === last;
    }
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
      // Digitando, as teclas sao texto; mas Esc fecha o inventario mesmo com o cursor na busca.
      if (document.activeElement?.tagName === 'INPUT' && !(e.key === 'Escape' && this.ui.isInventoryOpen)) return;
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
        const next = (Math.max(this.brush.carve, this.brush.build) + 1) % BRUSH_RADII.length;
        for (const { action } of BRUSHES) this.setBrush(action, next);
      } else {
        const brush = playing ? BRUSHES.find((b) => b.less === key || b.more === key) : undefined;
        if (!brush || e.ctrlKey || e.metaKey || e.altKey) return;
        this.setBrush(brush.action, this.brush[brush.action] + (key === brush.more ? 1 : -1));
      }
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
