/** Quanto o dedo pode tremer sem virar arrasto, em pontos da tela. */
export const SLOP = 10;
/** Um toque dura menos que isto; parado por mais que `HOLD_MS`, e segurar. */
export const TAP_MS = 220;
export const HOLD_MS = 350;

/**
 * Um dedo na area livre da tela: olhar, tocar ou segurar.
 *
 * Quem decide e o comeco do gesto. Um dedo que arrastou esta olhando ate sair da tela, mesmo que
 * pare; um que ficou parado passa a segurar, e dali em diante arrastar mira sem soltar.
 */
export class LookFinger {
  private state: 'waiting' | 'looking' | 'holding' = 'waiting';
  private x: number;
  private y: number;

  constructor(private readonly startX: number, private readonly startY: number, private readonly startTime: number) {
    this.x = startX;
    this.y = startY;
  }

  /** Quanto olhar com este movimento. */
  public move(x: number, y: number): [dx: number, dy: number] {
    if (this.state === 'waiting') {
      if (Math.hypot(x - this.startX, y - this.startY) <= SLOP) return [0, 0];
      // O tremor engolido ate aqui nao vira um tranco da camera.
      this.state = 'looking';
      this.x = x;
      this.y = y;
      return [0, 0];
    }
    const moved: [number, number] = [x - this.x, y - this.y];
    this.x = x;
    this.y = y;
    return moved;
  }

  /** Verdadeiro uma vez, quando o dedo parado vira segurar. */
  public startsHolding(time: number): boolean {
    if (this.state !== 'waiting' || time - this.startTime < HOLD_MS) return false;
    this.state = 'holding';
    return true;
  }

  public get holding(): boolean {
    return this.state === 'holding';
  }

  public isTap(time: number): boolean {
    return this.state === 'waiting' && time - this.startTime <= TAP_MS;
  }
}

/** O direcional: centro a borda vira 0 a 1, e puxar alem da borda corre. */
export function stickAt(dx: number, dy: number, radius: number): { x: number; z: number; run: boolean } {
  const size = Math.hypot(dx, dy) / radius;
  if (size < 0.15) return { x: 0, z: 0, run: false };
  const scale = 1 / (Math.max(1, size) * radius);
  return { x: dx * scale, z: -dy * scale, run: size > 1.15 && -dy > Math.abs(dx) };
}
