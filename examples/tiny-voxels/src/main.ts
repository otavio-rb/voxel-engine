import { SpatialAudio, VoxelEngine, type EngineStats, type PadBrand } from '@voxel/engine';
import UI from '../../game/ui/UI';
import { registerBlocks, TINY_BLOCK_METAS } from './content/blocks';
import { DEFAULT_HOTBAR, VOXELS_PER_BLOCK } from './config';
import { BRUSH_RADII, DEFAULT_BRUSH, brushLabel, type BrushAction } from './brush';
import { hideNotice, showNotice, whatIsMissing } from './device';
import { KEYS, hintsFor, type Action, type ActionTarget, type Device, type Held } from './input/actions';
import { MenuFocus } from './input/menuFocus';
import { PadControls } from './input/pad';
import { TouchControls, tapToClick } from './input/touch';
import { buildOptions } from './options';
import { PHONE_RESOLUTION, SETTINGS, SOUND_VOLUME, isPhone, maxFpsOf, workerName } from './settings';
import { SOUNDS } from './sounds';
import type { HealthMessage } from './types';

type Mode = 'debug' | 'normal';

const BRUSHES: Array<{ action: BrushAction; name: string; less: string; more: string }> = [
  { action: 'carve', name: 'Quebrar', less: 'z', more: 'x' },
  { action: 'build', name: 'Construir', less: 'r', more: 't' }
];
/** Como a engine conhece cada acao segurada. */
const HELD_KEYS: Partial<Record<Held, string>> = { jump: ' ', crouch: 'Shift', run: 'Control' };
const HELD_MOUSE: Partial<Record<Held, number>> = { carve: 0, build: 2 };
/** Pontos de mouse por ponto de dedo, na sensibilidade 3: ~500 pontos de tela dao meia volta. */
const FINGER_LOOK = 3.2;
/** Na pausa o mundo continua soando, ao longe. */
const PAUSED_SOUND = 0.3;
/** Quanto esperar a placa de video voltar antes de oferecer recarregar. */
const CONTEXT_PATIENCE_MS = 8000;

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
class TinyGame implements ActionTarget {
  private readonly engine: VoxelEngine;
  private readonly ui: UI;
  private readonly audio: SpatialAudio;

  private isMenuOpen = true;
  /** O mundo carrega atras do menu; isto so vira verdade quando o jogador entra. */
  private hasPlayed = false;
  private mode: Mode = 'normal';
  private effects = true;
  /** Posicao em `BRUSH_RADII` de cada tamanho. */
  private readonly brush: Record<BrushAction, number> = { carve: DEFAULT_BRUSH, build: DEFAULT_BRUSH };
  private aim = 'Nada';
  private stats: EngineStats | null = null;
  private health: HealthMessage | null = null;
  private shaderErrors = 0;

  /** O ultimo aparelho usado: decide as dicas, os botoes na tela e se o mouse precisa ser preso. */
  private device: Device = 'keyboard';
  private brand: PadBrand = 'xbox';
  private switching = false;
  private readonly touch = new TouchControls(this, () => SETTINGS.gestures);
  private readonly focus = new MenuFocus();
  /** No toque o F3 passa por: desligado, resumo, completo. */
  private panel: 'off' | 'short' | 'full' = 'full';

  constructor() {
    registerBlocks();
    this.ui = new UI({
      blockNames: nameOf,
      categories: categories(),
      catalog: new Set(TINY_BLOCK_METAS.map((m) => m.id)),
      hotbar: DEFAULT_HOTBAR,
      focusSearch: () => this.device === 'keyboard',
      extraStats: () => ({
        title: 'TINY VOXELS',
        rows: [
          ...this.healthRows(),
          ['Voxel', `${(100 / VOXELS_PER_BLOCK).toFixed(1)} cm (${VOXELS_PER_BLOCK} por metro)`],
          ['Modo', this.mode === 'normal' ? 'Sobrevivência' : 'Criativo (voo)'],
          ['Mira', this.aim]
        ]
      })
    });

    this.engine = new VoxelEngine({
      canvas: document.querySelector<HTMLCanvasElement>('#scene')!,
      worker: new Worker(new URL('./workers/engine.worker.ts', import.meta.url), { type: 'module', /* @vite-ignore */ name: workerName() }),
      maxPixelRatio: SETTINGS.phone ? PHONE_RESOLUTION[SETTINGS.resolution].pixelRatio : undefined
    });
    this.audio = new SpatialAudio(this.engine, {
      sounds: SOUNDS, voxelsPerBlock: VOXELS_PER_BLOCK, volume: SOUND_VOLUME[SETTINGS.sound], hrtf: !SETTINGS.phone
    });
    this.audio.setDuck(PAUSED_SOUND);
    // Com a entrada bloqueada, `start` comeca a carregar o mundo sem prender o mouse.
    this.engine.setInputBlocked(true);
    this.engine.start();
    this.engine.send('hotbar:set', this.ui.currentHotbar);
    this.engine.send('hotbar:slot', this.ui.activeSlot);

    this.bindEngine();
    this.bindUI();
    this.bindMenu();
    this.bindBrush();
    this.bindDevices();

    /** No console do navegador: `tinyVoxels.cmd('/scale', '0.5')`. O chat faz o mesmo. */
    (window as unknown as Record<string, unknown>).tinyVoxels = {
      engine: this.engine,
      audio: this.audio,
      cmd: (command: string, ...args: string[]) => this.engine.sendCommand(command, args)
    };
  }

  // ─── Menu ────────────────────────────────────────────────────────────────

  private openMenu(): void {
    if (this.isMenuOpen) return;
    this.isMenuOpen = true;
    this.audio.setDuck(PAUSED_SOUND);
    if (this.ui.isInventoryOpen) this.ui.toggleInventory(false);
    if (this.ui.isChatOpen) this.ui.toggleChat(false);
    this.touch.reset();
    this.engine.setInputBlocked(true);
    this.engine.unlockPointer();
    byId('menu-title').innerText = 'Jogo Pausado';
    byId('btn-resume').innerText = 'Voltar ao Jogo';
    byId('btn-spawn').style.display = 'block';
    byId('world-menu').classList.remove('hidden');
    this.showDevice();
  }

  private play(): void {
    this.hasPlayed = true;
    this.isMenuOpen = false;
    this.audio.setDuck(1);
    byId('world-menu').classList.add('hidden');
    this.engine.setInputBlocked(false);
    this.engine.lockPointer();
    this.showDevice();
    // O botao de voltar do celular pausa, em vez de sair da pagina e perder o mundo.
    if (this.device === 'touch' && !history.state?.playing) history.pushState({ playing: true }, '');
    if (this.device !== 'keyboard') navigator.wakeLock?.request('screen').catch(() => {});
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
    this.touch.setFlying(mode === 'debug');
  }

  // ─── Acoes ───────────────────────────────────────────────────────────────

  private get isPlaying(): boolean {
    return !this.isMenuOpen && !this.ui.isInventoryOpen && !this.ui.isChatOpen;
  }

  /** Se a acao cabe na tela aberta. */
  private allows(action: Action): boolean {
    if (action === 'panel' || action === 'fullscreen') return true;
    if (action === 'pause') return !this.ui.isChatOpen;
    if (action === 'inventory') return !this.isMenuOpen && !this.ui.isChatOpen;
    return this.isPlaying;
  }

  /** Teclado, toque, controle e menu terminam todos aqui. */
  public run(action: Action): void {
    const { carve, build } = this.brush;
    switch (action) {
      case 'inventory': this.ui.toggleInventory(); break;
      case 'pause':
        if (this.ui.isInventoryOpen) this.ui.toggleInventory(false);
        else if (!this.isMenuOpen) this.openMenu();
        else if (this.hasPlayed) this.play();
        break;
      case 'chat': case 'command':
        this.ui.toggleChat(true, action === 'command' ? '/' : '');
        // Com o controle na mao os comandos prontos bastam; o teclado do celular os cobriria.
        if (this.device === 'pad') (document.activeElement as HTMLElement | null)?.blur();
        break;
      case 'panel': this.togglePanel(); break;
      case 'fullscreen':
        if (document.fullscreenElement) void document.exitFullscreen();
        else document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
          .catch(() => this.ui.addChatMessage('O navegador não deixou abrir a tela cheia. Pelo controle, ela precisa de um toque ou clique.'));
        break;
      case 'carveLess': this.setBrush('carve', carve - 1); break;
      case 'carveMore': this.setBrush('carve', carve + 1); break;
      case 'buildLess': this.setBrush('build', build - 1); break;
      case 'buildMore': this.setBrush('build', build + 1); break;
      case 'bothSizes': {
        const next = (Math.max(carve, build) + 1) % BRUSH_RADII.length;
        for (const { action: size } of BRUSHES) this.setBrush(size, next);
        break;
      }
      case 'nextBlock': this.engine.sendWheel(1); break;
      case 'previousBlock': this.engine.sendWheel(-1); break;
      default: this.engine.send('tiny:action', action);
    }
  }

  public hold(action: Held, on: boolean): void {
    // Voando, a tecla de correr desce.
    if (on && action === 'run' && this.mode === 'debug') return;
    const key = HELD_KEYS[action], button = HELD_MOUSE[action];
    if (key !== undefined) on ? this.engine.sendKeyDown(key) : this.engine.sendKeyUp(key);
    if (button !== undefined) on ? this.engine.sendMouseDown(button) : this.engine.sendMouseUp(button);
  }

  public move(x: number, z: number): void {
    this.engine.sendMove(x, z);
  }

  public look(dx: number, dy: number): void {
    // O controle ja manda a sua velocidade pronta (input/pad.ts).
    const scale = this.device === 'touch' ? FINGER_LOOK * (SETTINGS.sensitivity / 3) : 1;
    const flip = this.device === 'touch' && SETTINGS.invertY ? -1 : 1;
    this.engine.sendMouseMove(dx * scale, dy * scale * flip);
  }

  private togglePanel(): void {
    const next = { off: 'short', short: 'full', full: 'off' } as const;
    if (this.device === 'touch') this.setPanel(next[this.panel]);
    else this.setPanel(this.panel === 'off' ? 'full' : 'off');
  }

  private setPanel(panel: 'off' | 'short' | 'full'): void {
    this.panel = panel;
    this.ui.toggleDebugOverlay(panel !== 'off');
    document.body.classList.toggle('panel-short', panel === 'short');
  }

  // ─── Aparelhos ───────────────────────────────────────────────────────────

  private bindDevices(): void {
    document.body.prepend(this.touch.root);
    for (const box of document.querySelectorAll('#hotbar, #interface > .brush')) tapToClick(box, '.hotbar-slot, button');

    const allowed = () => SETTINGS.controls !== 'keyboard';
    const initial = () => (SETTINGS.controls === 'touch' || (SETTINGS.controls === 'auto' && isPhone()) ? 'touch' : 'keyboard');
    // Antes da engine: ela ainda precisa decidir se este clique prende o mouse.
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') { if (allowed()) this.use('touch'); }
      else if (SETTINGS.controls !== 'touch') this.use('keyboard');
    }, true);
    window.addEventListener('keydown', (e) => {
      const typing = document.activeElement?.tagName === 'INPUT';
      if (e.isTrusted && this.device === 'pad' && !typing) this.use('keyboard');
    }, true);

    new PadControls({
      run: (action) => { if (this.allows(action) || action === 'pause') this.run(action); },
      hold: (action, on) => this.hold(action, on),
      move: (x, z) => this.move(x, z),
      look: (dx, dy) => this.look(dx, dy),
      menu: () => {
        if (!byId('notice').classList.contains('hidden')) return byId('notice');
        if (this.isMenuOpen) return byId('world-menu');
        if (this.ui.isInventoryOpen) return byId('inventory-modal');
        return this.ui.isChatOpen ? document.querySelector<HTMLElement>('.chat-wrapper') : null;
      },
      back: () => {
        if (this.ui.isChatOpen) this.ui.toggleChat(false);
        else this.run('pause');
      },
      used: (brand) => {
        if (this.device === 'pad' && this.brand === brand) return;
        this.brand = brand;
        this.use('pad');
      },
      lost: () => {
        this.openMenu();
        this.use(initial());
        this.ui.addChatMessage('Controle desconectado. O jogo ficou pausado.');
      },
      unsupported: (id) => this.ui.addChatMessage(
        `Este controle não veio no formato padrão do navegador (${id}), então os botões sairiam trocados. ` +
        'Tente por cabo, ou no modo Xbox se ele tiver um.'),
      options: () => SETTINGS
    }, this.focus);

    for (const button of document.querySelectorAll<HTMLElement>('#options [data-action]')) {
      button.addEventListener('click', () => {
        const action = button.dataset.action as Action;
        // O chat fecha a pausa: escrever e jogar ao mesmo tempo e o que ele faz.
        if (action === 'chat') this.play();
        this.run(action);
      });
    }
    buildOptions(byId('options'), (key) => {
      if (key === 'controls') this.use(initial());
      if (key === 'resolution') {
        this.engine.setMaxPixelRatio(PHONE_RESOLUTION[SETTINGS.resolution].pixelRatio);
        this.engine.send('tiny:resolution', SETTINGS.resolution);
      }
      if (key === 'playerHeight') this.engine.send('tiny:height', SETTINGS.playerHeight);
      if (key === 'animals') this.engine.send('tiny:animals', SETTINGS.animals);
      if (key === 'leaves') this.engine.send('tiny:leaves', SETTINGS.leaves);
      if (key === 'sound') this.audio.setVolume(SOUND_VOLUME[SETTINGS.sound]);
      if (key === 'wind') this.engine.send('tiny:wind', SETTINGS.wind);
      if (key === 'fpsLimit') this.engine.send('tiny:max_fps', maxFpsOf(SETTINGS));
      if (key === 'effects') this.engine.send('tiny:effects', SETTINGS.effects);
    });

    for (const button of document.querySelectorAll<HTMLElement>('.chat-quick button')) {
      button.addEventListener('click', () => {
        const command = button.innerText.trim();
        this.ui.toggleChat(false);
        this.ui.addChatMessage(command);
        this.engine.sendCommand(command, []);
      });
    }

    // Aba em segundo plano ou tela girada no meio de um gesto: nada fica apertado.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.device !== 'keyboard') this.openMenu();
    });
    window.addEventListener('resize', () => this.touch.reset());
    window.addEventListener('popstate', () => {
      if (this.ui.isInventoryOpen) this.ui.toggleInventory(false);
      else if (this.ui.isChatOpen) this.ui.toggleChat(false);
      else if (!this.isMenuOpen) this.openMenu();
      else return history.back();
      if (!this.isMenuOpen) history.pushState({ playing: true }, '');
    });
    // O teclado do celular cobre a pagina sem mudar o tamanho dela: o chat sobe por esta medida.
    const view = window.visualViewport;
    const keyboard = () => document.documentElement.style.setProperty('--keyboard',
      `${Math.max(0, Math.round(window.innerHeight - view!.height - view!.offsetTop))}px`);
    view?.addEventListener('resize', keyboard);
    view?.addEventListener('scroll', keyboard);

    this.use(initial());
    if (this.device === 'touch') this.setPanel('off');
    this.showDevice();
  }

  /** Troca o aparelho em uso. Dedo e controle jogam sem prender o mouse. */
  private use(device: Device): void {
    const free = device !== 'keyboard';
    this.switching = true;
    if (this.device !== device) {
      this.touch.reset();
      this.move(0, 0);
      this.device = device;
      if (device !== 'pad') this.focus.hide();
      if (device !== 'touch' && this.panel === 'short') this.setPanel('full');
    }
    if (free !== this.engine.getMobileMode()) {
      if (free) {
        this.engine.setMobileMode(true);
        if (document.pointerLockElement) document.exitPointerLock();
      } else {
        this.engine.setMobileLocked(false);
        this.engine.setMobileMode(false);
        if (this.isPlaying) this.engine.lockPointer();
      }
    }
    this.switching = false;
    this.showDevice();
  }

  private showDevice(): void {
    const hints = hintsFor(this.device, this.brand), body = document.body;
    body.dataset.device = this.device;
    body.classList.toggle('playing', !this.isMenuOpen);
    body.classList.toggle('phone', SETTINGS.phone);
    byId('tips').innerHTML = hints.tips.join('<br />');
    byId('inventory-tip').innerHTML = hints.inventory;
    const welcome = document.getElementById('welcome');
    if (welcome) welcome.innerText = hints.welcome;
    for (const { action } of BRUSHES) for (const size of document.querySelectorAll(`.brush-size[data-brush=${action}]`)) {
      size.parentElement!.querySelector<HTMLElement>('.brush-key')!.innerText = hints.sizes[action === 'carve' ? 0 : 1];
    }
  }

  // ─── Falhas ──────────────────────────────────────────────────────────────

  /** O resumo do painel: o que diz como este aparelho esta se saindo, curto o bastante para uma foto. */
  private healthRows(): Array<[string, string]> {
    const h = this.health, s = this.stats;
    if (!h || !s) return [];
    const problems = [
      h.glErrors && `${h.glErrors} do WebGL`, this.shaderErrors && `${this.shaderErrors} de shader`,
      h.bricksMissing && `${h.bricksMissing} blocos sem memória`
    ].filter(Boolean);
    return [
      ...(SETTINGS.phone ? [['Placa', s.gpuRenderer], ['FPS', `${s.fps} | p95 ${h.p95.toFixed(1)} ms`]] as Array<[string, string]> : []),
      ['Resolução', `${Math.round(h.width * h.scale)} x ${Math.round(h.height * h.scale)} (${Math.round(h.scale * 100)}%)`],
      ['Memória do mundo', `${Math.round(100 * h.bricks / Math.max(1, h.bricksTotal))}% de ${Math.round(s.gpuMemoryMB)} MB`],
      ['Erros', problems.join(', ') || 'Nenhum']
    ];
  }

  private bindFailures(): void {
    const fail = (detail: unknown) => {
      const memory = /memoria|limite|memory/i.test(String(detail));
      showNotice('Não deu para abrir o mundo', memory
        ? 'A placa de vídeo deste aparelho não tem memória para este mundo. Feche outros aplicativos e recarregue; se continuar, escolha a distância Perto na pausa.'
        : 'A placa de vídeo deste aparelho recusou o mundo. Atualize o navegador e recarregue.');
    };
    this.engine.on('fatal_error', fail);
    this.engine.on('worker_error', (detail) => { if (!this.stats) fail(detail); });
    this.engine.on('engine:shader_error', (log) => { if (++this.shaderErrors === 1) fail(log); });

    let patience: ReturnType<typeof setTimeout> | undefined;
    this.engine.on<{ lost: boolean }>('engine:context', ({ lost }) => {
      clearTimeout(patience);
      if (!lost) return hideNotice();
      this.openMenu();
      const text = 'O aparelho tirou a placa de vídeo do jogo por um instante. O que você construiu está guardado.';
      showNotice('Recuperando a imagem', text, false);
      patience = setTimeout(() => showNotice('A imagem não voltou', 'Recarregue a página para continuar. O mundo começa de novo.'), CONTEXT_PATIENCE_MS);
    });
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
    this.engine.on<EngineStats>('stats', (stats) => {
      this.stats = stats;
      this.ui.update(stats);
    });
    this.engine.on<HealthMessage>('tiny:health', (health) => { this.health = health; });
    this.bindFailures();
    this.engine.on<{ type: number; slot?: number }>('selection_change', ({ type, slot }) => this.ui.updateSelectedBlock(type, slot));
    this.engine.on<{ text: string }>('chat:message', ({ text }) => this.ui.addChatMessage(text));
    this.engine.on<{ text: string }>('command:output', ({ text }) => this.ui.addChatMessage(text));
    this.engine.on<{ text: string }>('tiny:notice', ({ text }) => this.ui.addChatMessage(text));
    this.engine.on<{ mode: Mode }>('player:mode', ({ mode }) => this.setMode(mode));
    this.engine.on<{ target: number | null; meters: number }>('tiny:stats_update', ({ target, meters }) => {
      this.aim = target === null ? 'Nada' : `${this.ui.getBlockDisplayName(target)} (${meters.toFixed(1)} m)`;
    });
    this.engine.on<{ isLocked: boolean; wasLocked: boolean }>('lock_change', ({ isLocked, wasLocked }) => {
      if (!this.switching && wasLocked && !isLocked && !this.ui.isChatOpen && !this.ui.isInventoryOpen) this.openMenu();
    });
  }

  /** Atalhos e foco do mouse iguais aos do jogo de blocos (`examples/game/main.ts`), mais o pincel. */
  private bindUI(): void {
    document.addEventListener('keydown', (e) => {
      // Digitando, as teclas sao texto; mas Esc fecha o inventario mesmo com o cursor na busca.
      if (document.activeElement?.tagName === 'INPUT' && !(e.key === 'Escape' && this.ui.isInventoryOpen)) return;
      const action = KEYS[e.key.toLowerCase()];
      if (!action || !this.allows(action)) return;
      const sizes = /^(carve|build)/.test(action);
      if (sizes && (e.ctrlKey || e.metaKey || e.altKey)) return;
      if (!e.repeat || sizes || action === 'bothSizes') this.run(action);
      e.preventDefault();
    });

    const focus = () => {
      const busy = this.isMenuOpen || this.ui.isChatOpen || this.ui.isInventoryOpen;
      this.engine.setInputBlocked(busy);
      if (busy) {
        this.touch.reset();
        this.engine.unlockPointer();
      }
      else this.engine.lockPointer();
    };
    this.ui.onToggle = focus;
    this.ui.onToggleInventory = focus;
    this.ui.onUpdateHotbar = (types) => this.engine.send('hotbar:set', types);
    this.ui.onOpenMenu = () => this.openMenu();
    this.ui.onSelectSlot = (slot) => this.engine.send('hotbar:slot', slot);
    this.ui.onCommand = (command, args) => this.engine.sendCommand(command, args);
  }
}

const missing = whatIsMissing();
if (missing) showNotice('Este aparelho não abre o jogo', missing, false);
else new TinyGame();
