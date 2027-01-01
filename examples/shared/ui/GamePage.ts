import { VoxelEngine, type EngineStats } from '@voxel/engine';
import { EffectSounds } from './EffectSounds';
import MobileControls from './MobileControls';
import UI, { type UIOptions } from './UI';

export interface GamePageOptions {
  worker: Worker;
  /** O mundo que ja vem escolhido no menu. */
  defaultWorld: string;
  /** O texto do menu para cada mundo. */
  descriptions: Record<string, string>;
  ui?: UIOptions;
  labels?: Partial<Labels>;
}

const LABELS = {
  flight: 'Criativo',
  flightHint: 'Voo livre e sem restrições.',
  /** Antes de "Ativado" e "Desativado", nos botoes do menu. */
  shaders: '',
  stats: ''
};
type Labels = typeof LABELS;

const onOff = (label: string, on: boolean) => `${label}${on ? 'Ativado' : 'Desativado'}`;

/** A pagina de um jogo de blocos: menu de mundos, chat, inventario, barra de blocos, toque e sons. */
export class GamePage {
  public readonly engine: VoxelEngine;
  public readonly ui: UI;
  private readonly sounds: EffectSounds;
  private readonly labels: Labels;
  private readonly mobileControls: MobileControls;

  private isMenuOpen = true;
  public selectedWorldType: string;
  private selectedMode: 'debug' | 'normal' = 'debug';
  private shadersEnabled = true;

  /** Os blocos ja precisam estar registrados: a interface mostra todos. */
  constructor(private readonly options: GamePageOptions) {
    this.selectedWorldType = options.defaultWorld;
    this.labels = { ...LABELS, ...options.labels };
    this.ui = new UI(options.ui);

    const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
    this.engine = new VoxelEngine({
      canvas,
      worker: options.worker
    });
    this.sounds = new EffectSounds(this.engine);
    this.engine.setInputBlocked(true);

    this.mobileControls = new MobileControls({
      engine: this.engine,
      ui: this.ui,
      onOpenMenu: () => this.openMenu()
    });

    this.bindEngineEvents();
    this.bindUIEvents();
    this.initMenu();
  }

  public openMenu(): void {
    if (this.isMenuOpen) return;
    if (this.ui.isInventoryOpen) {
      this.ui.toggleInventory(false);
    }
    this.isMenuOpen = true;
    this.engine.setInputBlocked(true);
    this.engine.unlockPointer();
    this.mobileControls.setVisible(false);

    const menuEl = document.getElementById('world-menu');
    if (!menuEl) return;
    menuEl.classList.remove('hidden');

    const titleEl = document.getElementById('menu-title');
    const resumeBtn = document.getElementById('btn-resume');
    const generateBtnText = document.getElementById('btn-generate-text');

    if (this.engine.hasStarted()) {
      if (titleEl) titleEl.innerText = 'Jogo Pausado';
      if (resumeBtn) resumeBtn.style.display = 'block';
      if (generateBtnText) generateBtnText.innerText = 'Recriar Mundo';
    } else {
      if (titleEl) titleEl.innerText = 'Criar Novo Mundo';
      if (resumeBtn) resumeBtn.style.display = 'none';
      if (generateBtnText) generateBtnText.innerText = 'Criar Novo Mundo';
    }
  }

  public closeMenu(): void {
    this.isMenuOpen = false;
    this.engine.setInputBlocked(this.ui.isChatOpen);
    if (!this.ui.isChatOpen) {
      this.mobileControls.setVisible(true);
    }
    const menuEl = document.getElementById('world-menu');
    if (menuEl) {
      menuEl.classList.add('hidden');
    }
  }

  public startGame(): void {
    this.closeMenu();

    const resumeBtn = document.getElementById('btn-resume');
    if (resumeBtn) resumeBtn.style.display = 'block';

    this.engine.start({
      worldType: this.selectedWorldType,
      flight: this.selectedMode === 'debug',
      shaders: this.shadersEnabled
    });

    this.engine.send('hotbar:set', this.ui.currentHotbar);
    this.engine.send('hotbar:slot', this.ui.activeSlot);

    this.mobileControls.setVisible(true);
  }

  public resumeGame(): void {
    if (!this.engine.hasStarted()) return;
    this.closeMenu();
    this.engine.lockPointer();
  }

  private bindEngineEvents(): void {
    this.engine.on<EngineStats>('stats', (stats) => {
      this.ui.update(stats);

      const overlay = document.getElementById('underwater-overlay');
      if (overlay) {
        overlay.style.display = stats.isUnderwater ? 'block' : 'none';
      }
    });

    this.engine.on<{ type: number; slot?: number } | number>('selection_change', (payload) => {
      if (typeof payload === 'number') {
        this.ui.updateSelectedBlock(payload);
      } else if (payload && typeof payload.type === 'number') {
        this.ui.updateSelectedBlock(payload.type, payload.slot);
      }
    });

    const showInChat = ({ text }: { text: string }) => {
      this.ui.addChatMessage(text);
      this.sounds.hear(text);
    };
    this.engine.on('chat:message', showInChat);
    this.engine.on('command:output', showInChat);

    this.engine.on('ui:openMenu', () => {
      this.openMenu();
    });

    this.engine.on<{ mode: 'debug' | 'normal' }>('player:mode', ({ mode }) => {
      this.selectedMode = mode;
      const modeText = document.getElementById('mode-text');
      const modeDesc = document.getElementById('mode-desc');
      if (mode === 'normal') {
        if (modeText) modeText.innerText = 'Sobrevivência';
        if (modeDesc) modeDesc.innerText = 'Física e gravidade ativadas.';
      } else {
        if (modeText) modeText.innerText = this.labels.flight;
        if (modeDesc) modeDesc.innerText = this.labels.flightHint;
      }
    });

    this.engine.on<{ isLocked: boolean; wasLocked: boolean }>('lock_change', ({ isLocked, wasLocked }) => {
      if (wasLocked && !isLocked) {
        if (!this.ui.isChatOpen && !this.ui.isInventoryOpen && this.engine.hasStarted() && !this.isMenuOpen) {
          this.openMenu();
        }
      }
    });
  }

  private bindUIEvents(): void {
    // Teclado global de atalhos do jogo/menu
    document.addEventListener('keydown', (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;

      if (e.key.toLowerCase() === 'e') {
        if (this.isMenuOpen || this.ui.isChatOpen) return;
        e.preventDefault();
        this.ui.toggleInventory();
        return;
      }

      if (e.key === 'Escape') {
        if (this.ui.isInventoryOpen) {
          e.preventDefault();
          this.ui.toggleInventory(false);
          return;
        }
        if (this.isMenuOpen) {
          if (this.engine.hasStarted()) {
            e.preventDefault();
            this.resumeGame();
          }
        } else if (!this.ui.isChatOpen && this.engine.hasStarted()) {
          e.preventDefault();
          this.openMenu();
        }
        return;
      }

      if (e.key === 'F3') {
        e.preventDefault();
        const visible = this.ui.toggleDebugOverlay();
        const debugText = document.getElementById('debug-text');
        if (debugText) debugText.innerText = onOff(this.labels.stats, visible);
        return;
      }

      if (e.key.toLowerCase() === ';') {
        if (this.isMenuOpen || this.ui.isInventoryOpen) return;
        e.preventDefault();
        this.ui.toggleChat();
        return;
      }

      if (e.key === '/') {
        if (this.isMenuOpen || this.ui.isInventoryOpen || this.ui.isChatOpen) return;
        e.preventDefault();
        this.ui.toggleChat(true, '/');
      }
    });

    this.ui.onToggle = (isOpen: boolean) => {
      this.engine.setInputBlocked(isOpen || this.isMenuOpen || this.ui.isInventoryOpen);
      this.mobileControls.setVisible(!isOpen && !this.isMenuOpen && !this.ui.isInventoryOpen);
      if (isOpen) {
        this.engine.unlockPointer();
      } else {
        if (!this.isMenuOpen && !this.ui.isInventoryOpen && this.engine.hasStarted()) {
          this.engine.lockPointer();
        }
      }
    };

    this.ui.onToggleInventory = (isOpen: boolean) => {
      this.engine.setInputBlocked(isOpen || this.isMenuOpen || this.ui.isChatOpen);
      this.mobileControls.setVisible(!isOpen && !this.isMenuOpen && !this.ui.isChatOpen);
      if (isOpen) {
        this.engine.unlockPointer();
      } else {
        if (!this.isMenuOpen && !this.ui.isChatOpen && this.engine.hasStarted()) {
          this.engine.lockPointer();
        }
      }
    };

    this.ui.onUpdateHotbar = (types: number[]) => {
      this.engine.send('hotbar:set', types);
    };

    this.ui.onOpenMenu = () => {
      this.openMenu();
    };

    this.ui.onSelectSlot = (slot: number) => {
      this.engine.send('hotbar:slot', slot);
    };

    this.ui.onSelectBlock = (type: number) => {
      this.engine.send('hotbar:block', type);
    };

    this.ui.onCommand = (cmd: string, args: string[]) => {
      this.engine.sendCommand(cmd, args);
    };
  }

  private initMenu(): void {
    const menuEl = document.getElementById('world-menu')!;
    const generateBtn = document.getElementById('btn-generate')!;
    const resumeBtn = document.getElementById('btn-resume')!;
    const worldBtns = document.querySelectorAll<HTMLButtonElement>('.world-btn');
    const descBox = document.getElementById('world-desc');
    const modeBtn = document.getElementById('btn-mode-toggle');
    const modeText = document.getElementById('mode-text');
    const modeDesc = document.getElementById('mode-desc');
    const shadersBtn = document.getElementById('shaders-toggle');
    const shadersText = document.getElementById('shaders-text');

    menuEl.addEventListener('mousedown', (e: MouseEvent) => e.stopPropagation());
    menuEl.addEventListener('click', (e: MouseEvent) => e.stopPropagation());

    worldBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        worldBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const type = btn.getAttribute('data-type') || this.options.defaultWorld;
        this.selectedWorldType = type;
        const description = this.options.descriptions[type];
        if (descBox && description) {
          descBox.innerText = description;
        }
      });
    });

    if (modeBtn && modeText && modeDesc) {
      modeBtn.addEventListener('click', () => {
        if (this.selectedMode === 'debug') {
          this.selectedMode = 'normal';
          modeText.innerText = 'Sobrevivência';
          modeDesc.innerText = 'Física e gravidade ativadas.';
        } else {
          this.selectedMode = 'debug';
          modeText.innerText = 'Criativo';
          modeDesc.innerText = 'Voo livre e sem restrições.';
        }

        if (this.engine.hasStarted()) {
          this.engine.setFlightMode(this.selectedMode === 'debug');
        }
      });
    }

    if (shadersBtn && shadersText) {
      shadersBtn.addEventListener('click', () => {
        this.shadersEnabled = !this.shadersEnabled;
        shadersText.innerText = onOff(this.labels.shaders, this.shadersEnabled);

        if (this.engine.hasStarted()) {
          this.engine.toggleShaders(this.shadersEnabled);
        }
      });
    }

    const debugBtn = document.getElementById('debug-toggle');
    const debugText = document.getElementById('debug-text');
    if (debugBtn && debugText) {
      debugBtn.addEventListener('click', () => {
        const visible = this.ui.toggleDebugOverlay();
        debugText.innerText = onOff(this.labels.stats, visible);
      });
    }

    generateBtn.addEventListener('click', () => {
      this.startGame();
    });

    resumeBtn.addEventListener('click', () => {
      this.resumeGame();
    });
  }
}
