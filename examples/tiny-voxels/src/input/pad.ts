import { GamepadInput, padBrand, shapeStick, type PadBrand, type PadButton } from '@voxel/engine';
import { PAD_ACTIONS, PAD_HELD, type ActionTarget } from './actions';
import type { MenuFocus } from './menuFocus';

export interface PadHost extends ActionTarget {
  /** O menu aberto, ou `null` durante o jogo. */
  menu(): HTMLElement | null;
  /** Fecha o que estiver aberto. */
  back(): void;
  /** O jogador passou a usar o controle. */
  used(brand: PadBrand): void;
  lost(): void;
  unsupported(id: string): void;
  options(): { sensitivity: number; invertY: boolean; deadzone: number };
}

/** Dois apertos do pulo dentro disto ligam e desligam o voo. */
const DOUBLE_MS = 280;
/** Repeticao do direcional num menu e nos tamanhos. */
const REPEAT_FIRST = 380, REPEAT = 110;
/** Pontos de mouse por segundo com a alavanca no fim: meia volta em ~0,65 s na sensibilidade 3. */
const LOOK_SPEED = 2400;
const DIRECTIONS: Partial<Record<PadButton, [number, number]>> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

/** O controle de videogame: durante o jogo vira acoes, num menu anda pelo foco. */
export class PadControls {
  private readonly pad = new GamepadInput({
    onButton: (button, on) => this.button(button, on),
    onDisconnect: () => this.host.lost(),
    onUnsupported: (id) => this.host.unsupported(id)
  });
  private lastTime = 0;
  private lastJump = -Infinity;
  private repeat: { button: PadButton; at: number } | null = null;
  private stickStep = 0;
  private moving = false;
  private brand: PadBrand = 'xbox';

  constructor(private readonly host: PadHost, private readonly focus: MenuFocus) {
    const tick = (time: number) => {
      requestAnimationFrame(tick);
      this.tick(time);
    };
    requestAnimationFrame(tick);
  }

  public tick(time: number): void {
    // O tempo do quadro entra na conta do olhar: a mesma volta em qualquer FPS.
    const seconds = Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
    this.lastTime = time;
    const frame = this.pad.poll();
    if (!frame) return;
    this.brand = padBrand(frame.id);
    if (frame.active) this.host.used(this.brand);

    const { deadzone, sensitivity, invertY } = this.host.options(), menu = this.host.menu();
    const left = shapeStick(...frame.left, { deadzone, curve: 1.3 });
    const right = shapeStick(...frame.right, { deadzone, curve: 1.8 });
    if (menu) {
      this.stopMoving();
      this.menuSticks(menu, left, right, time, seconds);
    } else {
      if (left[0] || left[1]) {
        this.moving = true;
        this.host.move(left[0], -left[1]);
      } else this.stopMoving();
      const speed = LOOK_SPEED * (sensitivity / 3) * seconds;
      if (right[0] || right[1]) this.host.look(right[0] * speed, right[1] * speed * 0.75 * (invertY ? -1 : 1));
    }
    if (this.repeat && time >= this.repeat.at) {
      this.repeat.at = time + REPEAT;
      this.direction(this.repeat.button);
    }
  }

  private stopMoving(): void {
    if (this.moving) this.host.move(0, 0);
    this.moving = false;
  }

  private button(button: PadButton, on: boolean): void {
    if (on) this.host.used(this.brand);
    if (DIRECTIONS[button]) {
      this.repeat = on ? { button, at: performance.now() + REPEAT_FIRST } : null;
      if (on) this.direction(button);
      return;
    }
    const held = PAD_HELD[button];
    // Soltar vale sempre, tambem com o menu aberto por cima.
    if (held && !on) this.host.hold(held, false);
    if (!on) return;

    const menu = this.host.menu();
    if (menu) {
      if (button === 'a') this.focus.press(menu);
      else if (button === 'b' || button === 'start' || (button === 'y' && menu.id === 'inventory-modal')) this.host.back();
      else if (button === 'lb' || button === 'rb') this.focus.tab(menu, button === 'rb' ? 1 : -1);
      return;
    }
    if (held) {
      this.host.hold(held, true);
      if (button === 'a') {
        const now = performance.now();
        if (now - this.lastJump < DOUBLE_MS) this.host.run('flight');
        this.lastJump = now - this.lastJump < DOUBLE_MS ? -Infinity : now;
      }
    } else if (PAD_ACTIONS[button]) this.host.run(PAD_ACTIONS[button]!);
  }

  private direction(button: PadButton): void {
    const menu = this.host.menu();
    if (menu) this.focus.go(menu, ...DIRECTIONS[button]!);
    else this.host.run(PAD_ACTIONS[button]!);
  }

  private menuSticks(menu: HTMLElement, left: [number, number], right: [number, number], time: number, seconds: number): void {
    const [x, y] = left;
    if (Math.max(Math.abs(x), Math.abs(y)) < 0.4) this.stickStep = 0;
    else if (time >= this.stickStep) {
      this.focus.go(menu, ...(Math.abs(x) > Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)]) as [number, number]);
      this.stickStep = time + (this.stickStep ? REPEAT : REPEAT_FIRST);
    }
    if (right[1]) this.focus.scroll(menu, right[1] * 900 * seconds);
  }
}
