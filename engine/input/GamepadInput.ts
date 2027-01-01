/** Botoes do mapeamento "standard" da Gamepad API, na ordem dela, com os nomes do controle de Xbox. */
export const PAD_BUTTONS = [
  'a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'start', 'ls', 'rs', 'up', 'down', 'left', 'right', 'home'
] as const;
export type PadButton = (typeof PAD_BUTTONS)[number];
export type PadBrand = 'xbox' | 'playstation';

export interface StickOptions {
  /** Raio, de 0 a 1, em que a alavanca parada e ignorada. */
  deadzone: number;
  /** 1 e linear; acima disso o comeco do curso fica mais fino. */
  curve: number;
}

/**
 * Zona morta em circulo e curva de resposta. O que sobra e reescalado, para o movimento comecar em
 * zero na borda da zona morta em vez de dar um salto, e a direcao nao muda.
 */
export function shapeStick(x: number, y: number, { deadzone, curve }: StickOptions): [number, number] {
  const size = Math.hypot(x, y);
  if (!(size > deadzone)) return [0, 0];
  const out = Math.min(1, (size - deadzone) / (1 - deadzone)) ** curve;
  return [(x / size) * out, (y / size) * out];
}

export const padBrand = (id: string): PadBrand =>
  /054c|playstation|dualshock|dualsense|^wireless controller/i.test(id) ? 'playstation' : 'xbox';

/** O pedaco de `Gamepad` que se le aqui. */
export type PadLike = Pick<Gamepad, 'id' | 'index' | 'connected' | 'mapping' | 'axes'> & {
  buttons: ReadonlyArray<{ pressed: boolean; value: number }>;
};

export interface GamepadInputOptions {
  onButton: (button: PadButton, pressed: boolean) => void;
  /** Um controle em uso sumiu; os botoes que estavam apertados ja foram soltos. */
  onDisconnect?: () => void;
  /** Um controle fora do mapeamento padrao: os botoes nao teriam como ser adivinhados. */
  onUnsupported?: (id: string) => void;
  read?: () => ArrayLike<PadLike | null>;
}

export interface PadFrame {
  id: string;
  left: [number, number];
  right: [number, number];
  /** Falso com o controle parado na mao: nao deve tirar o jogador do teclado ou do toque. */
  active: boolean;
}

/** Quanto um gatilho precisa descer, e subir, para contar como apertado e solto. */
const TRIGGER_ON = 0.35, TRIGGER_OFF = 0.2;
/** Alavanca acima disto e intencao de jogar, seja qual for a zona morta. */
const AWAKE = 0.5;

/**
 * Le o controle de videogame, uma vez por quadro (`poll`), e avisa so o que mudou.
 *
 * O navegador nao manda evento de botao: o estado e lido. E so mostra o controle depois que algum
 * botao dele foi apertado com a pagina em foco.
 */
export class GamepadInput {
  private index = -1;
  private readonly down = new Set<PadButton>();
  private readonly refused = new Set<string>();

  constructor(private readonly options: GamepadInputOptions) {}

  public get connected(): boolean {
    return this.index >= 0;
  }

  public poll(): PadFrame | null {
    const pads = Array.from(this.options.read?.() ?? navigator.getGamepads?.() ?? [])
      .filter((pad): pad is PadLike => !!pad && pad.connected !== false);
    for (const pad of pads) {
      if (pad.mapping === 'standard' || this.refused.has(pad.id)) continue;
      this.refused.add(pad.id);
      this.options.onUnsupported?.(pad.id);
    }
    const usable = pads.filter((pad) => pad.mapping === 'standard');
    let pad = usable.find((p) => p.index === this.index);
    if (!pad && this.index >= 0) {
      this.index = -1;
      this.release();
      this.options.onDisconnect?.();
    }
    // Com dois controles, vale o ultimo em que se mexeu.
    if (!pad || !awake(pad)) pad = usable.find(awake) ?? pad ?? usable[0];
    if (!pad) return null;
    if (pad.index !== this.index) {
      this.release();
      this.index = pad.index;
    }

    let active = awake(pad);
    PAD_BUTTONS.forEach((name, i) => {
      const button = pad.buttons[i], was = this.down.has(name);
      const trigger = name === 'lt' || name === 'rt';
      const is = !button ? false : trigger ? button.value > (was ? TRIGGER_OFF : TRIGGER_ON) : button.pressed;
      if (is === was) return;
      active = true;
      if (is) this.down.add(name);
      else this.down.delete(name);
      this.options.onButton(name, is);
    });
    const axis = (i: number) => (Number.isFinite(pad.axes[i]) ? pad.axes[i] : 0);
    return { id: pad.id, left: [axis(0), axis(1)], right: [axis(2), axis(3)], active };
  }

  private release(): void {
    const held = [...this.down];
    this.down.clear();
    for (const button of held) this.options.onButton(button, false);
  }
}

function awake(pad: PadLike): boolean {
  return pad.buttons.some((b) => b.pressed) || pad.axes.slice(0, 4).some((v) => Math.abs(v) > AWAKE);
}
