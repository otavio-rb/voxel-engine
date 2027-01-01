import type { Action, ActionTarget, Held } from './actions';
import { HOLD_MS, LookFinger, TAP_MS, stickAt } from './gesture';

const TOP: Array<[Action, string, string]> = [
  ['pause', 'Pausa', 'Pausar'], ['inventory', 'Blocos', 'Abrir o inventário'], ['chat', 'Chat', 'Abrir o chat'],
  ['panel', 'F3', 'Painel de desempenho'], ['bobbing', 'Balanço', 'Balanço da câmera'], ['fullscreen', 'Tela', 'Tela cheia']
];
const SIDE: Array<[Held | 'flight', string]> = [
  ['run', 'Correr'], ['flight', 'Voar'], ['jump', 'Pular'], ['crouch', 'Agachar'], ['carve', 'Quebrar'], ['build', 'Construir']
];

const make = (className: string, text = '', label = ''): HTMLElement => {
  const el = document.createElement('div');
  el.className = className;
  el.innerText = text;
  if (label) el.setAttribute('aria-label', label);
  return el;
};

/**
 * Tudo o que o teclado e o mouse fazem, com os dedos. Cada dedo e seguido pelo seu `pointerId`:
 * da para andar, olhar e quebrar ao mesmo tempo.
 *
 * O toque nunca vira clique de mouse (`touchstart` cancelado), senao a engine quebraria um bloco a
 * cada botao apertado; e o navegador nem gera clique quando ha outro dedo na tela.
 */
export class TouchControls {
  public readonly root = make('touch');
  private readonly stick = make('touch-stick');
  private readonly knob = make('touch-knob');
  private readonly buttons = new Map<string, HTMLElement>();
  /** O que fazer quando cada dedo se mexe e quando ele sai. */
  private readonly fingers = new Map<number, { move?: (e: PointerEvent) => void; end: (e: PointerEvent | null) => void }>();
  private runLocked = false;
  private runPulled = false;
  private crouchLocked = false;
  private flying = false;

  constructor(private readonly target: ActionTarget, private readonly gestures: () => boolean) {
    this.stick.append(...Array.from({ length: 4 }, () => make('touch-arrow', '▲')), this.knob);
    this.stick.setAttribute('aria-label', 'Direcional');
    const top = make('touch-top'), side = make('touch-side');
    for (const [action, text, label] of TOP) top.append(this.button(action, text, label));
    for (const [action, text] of SIDE) side.append(this.button(action, text));
    this.root.append(this.stick, side, top);

    noMouse(this.root);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
    this.root.addEventListener('pointerdown', (e) => this.down(e));
    this.root.addEventListener('pointermove', (e) => this.fingers.get(e.pointerId)?.move?.(e));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.root.addEventListener(type, (e) => this.up(e.pointerId, type === 'pointerup' ? e : null));
    }
  }

  /** Solta tudo: pausa, chat, tela girada, aba em segundo plano. */
  public reset(): void {
    for (const id of [...this.fingers.keys()]) this.up(id, null);
    this.setRun(false, false);
    if (this.crouchLocked) this.setCrouch(false);
  }

  public setFlying(flying: boolean): void {
    if (flying === this.flying) return;
    this.setRun(false, false);
    if (this.crouchLocked) this.setCrouch(false);
    this.flying = flying;
    this.root.classList.toggle('flying', flying);
    this.buttons.get('flight')!.innerText = flying ? 'Andar' : 'Voar';
    this.buttons.get('jump')!.innerText = flying ? 'Subir' : 'Pular';
    this.buttons.get('crouch')!.innerText = flying ? 'Descer' : 'Agachar';
  }

  private button(action: string, text: string, label = text): HTMLElement {
    const el = make('touch-btn', text, label);
    el.setAttribute('role', 'button');
    el.dataset.action = action;
    this.buttons.set(action, el);
    return el;
  }

  private down(e: PointerEvent): void {
    if (this.fingers.has(e.pointerId)) return;
    const el = e.target as HTMLElement;
    this.root.setPointerCapture(e.pointerId);
    const button = el.closest<HTMLElement>('.touch-btn');
    if (button) this.press(e, button);
    else if (el.closest('.touch-stick')) this.steer(e);
    else this.free(e);
  }

  private up(id: number, e: PointerEvent | null): void {
    const finger = this.fingers.get(id);
    if (!finger) return;
    this.fingers.delete(id);
    finger.end(e);
  }

  private press(e: PointerEvent, el: HTMLElement): void {
    const action = el.dataset.action!, start = performance.now();
    el.classList.add('down');
    const lift = () => el.classList.remove('down');

    if (action === 'jump' || action === 'carve' || action === 'build') {
      this.target.hold(action, true);
      let { clientX: x, clientY: y } = e;
      this.fingers.set(e.pointerId, {
        // Arrastar a partir de Quebrar ou Construir mira sem tirar o dedo.
        move: action === 'jump' ? undefined : (m) => {
          this.target.look(m.clientX - x, m.clientY - y);
          x = m.clientX;
          y = m.clientY;
        },
        end: () => { lift(); this.target.hold(action, false); }
      });
    } else if (action === 'crouch') {
      const wasLocked = this.crouchLocked;
      this.crouchLocked = false;
      this.setCrouch(true);
      this.fingers.set(e.pointerId, {
        end: (last) => {
          lift();
          const lock = !!last && !this.flying && !wasLocked && performance.now() - start < TAP_MS;
          this.setCrouch(lock);
          this.crouchLocked = lock;
        }
      });
    } else {
      // Tela cheia e teclado do celular so abrem ao soltar o dedo: antes disso o navegador recusa.
      this.fingers.set(e.pointerId, {
        end: (last) => {
          lift();
          if (!last || document.elementFromPoint(last.clientX, last.clientY) !== el) return;
          if (action === 'run') this.setRun(!this.runLocked, this.runPulled);
          else this.target.run(action as Action);
        }
      });
    }
  }

  private steer(e: PointerEvent): void {
    const box = this.stick.getBoundingClientRect(), radius = box.width / 2;
    const steer = (p: PointerEvent) => {
      const dx = p.clientX - box.left - radius, dy = p.clientY - box.top - radius;
      const { x, z, run } = stickAt(dx, dy, radius * 0.8);
      const k = Math.min(1, (radius * 0.8) / (Math.hypot(dx, dy) || 1));
      this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      this.target.move(x, z);
      this.setRun(this.runLocked, run);
    };
    this.stick.classList.add('down');
    steer(e);
    this.fingers.set(e.pointerId, {
      move: steer,
      end: () => {
        this.stick.classList.remove('down');
        this.knob.style.transform = '';
        this.target.move(0, 0);
        this.setRun(this.runLocked, false);
      }
    });
  }

  private free(e: PointerEvent): void {
    const finger = new LookFinger(e.clientX, e.clientY, performance.now());
    const timer = setTimeout(() => {
      if (!this.gestures() || !finger.startsHolding(performance.now() + 5)) return;
      navigator.vibrate?.(15);
      this.target.hold('carve', true);
    }, HOLD_MS);
    this.fingers.set(e.pointerId, {
      move: (m) => {
        const [dx, dy] = finger.move(m.clientX, m.clientY);
        if (dx || dy) this.target.look(dx, dy);
      },
      end: (last) => {
        clearTimeout(timer);
        if (finger.holding) this.target.hold('carve', false);
        else if (last && this.gestures() && finger.isTap(performance.now())) {
          this.target.hold('build', true);
          this.target.hold('build', false);
        }
      }
    });
  }

  private setRun(locked: boolean, pulled: boolean): void {
    const before = this.runLocked || this.runPulled;
    this.runLocked = locked;
    this.runPulled = pulled;
    const now = (locked || pulled) && !this.flying;
    this.buttons.get('run')!.classList.toggle('on', now);
    if (now !== before) this.target.hold('run', now);
  }

  private setCrouch(on: boolean): void {
    this.crouchLocked = false;
    this.buttons.get('crouch')!.classList.toggle('on', on);
    this.target.hold('crouch', on);
  }
}

/** O toque aqui nao gera os eventos de mouse que o navegador inventa depois dele. */
function noMouse(el: Element): void {
  el.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
}

/** Faz `selector` responder a um toque mesmo com outros dedos na tela, quando nao haveria clique. */
export function tapToClick(root: Element, selector: string): void {
  noMouse(root);
  const pressed = new Map<number, HTMLElement>();
  const find = (e: PointerEvent) => document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(selector) ?? null;
  root.addEventListener('pointerdown', (event) => {
    const e = event as PointerEvent, el = find(e);
    if (e.pointerType === 'touch' && el) pressed.set(e.pointerId, el);
  });
  root.addEventListener('pointerup', (event) => {
    const e = event as PointerEvent, el = pressed.get(e.pointerId);
    pressed.delete(e.pointerId);
    if (el && find(e) === el) el.click();
  });
  root.addEventListener('pointercancel', (e) => pressed.delete((e as PointerEvent).pointerId));
}
