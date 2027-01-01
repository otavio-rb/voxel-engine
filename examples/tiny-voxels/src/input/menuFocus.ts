export interface Box { x: number; y: number; w: number; h: number }

/**
 * O proximo item na direcao (dx, dy). Para os lados, so na mesma linha; para cima e para baixo, o mais
 * perto na mesma coluna e, sem ninguem nela, na diagonal. -1 quando nao ha nada para la.
 */
export function nextInDirection(from: Box, items: Box[], dx: number, dy: number): number {
  let best = -1, bestCost = Infinity;
  const cx = from.x + from.w / 2, cy = from.y + from.h / 2;
  items.forEach((item, i) => {
    const ix = item.x + item.w / 2 - cx, iy = item.y + item.h / 2 - cy;
    const ahead = ix * dx + iy * dy;
    // Ainda que o centro fique adiante, quem se sobrepoe nesta direcao esta ao lado, nao a frente.
    if (ahead < 2 || ahead < ((dx ? item.w : item.h) / 2) * 0.5) return;
    // Itens que se sobrepoem na outra direcao estao na mesma linha ou coluna.
    const gap = dx ? Math.max(0, Math.abs(iy) - (item.h + from.h) / 2) : Math.max(0, Math.abs(ix) - (item.w + from.w) / 2);
    if (dx && gap > 0) return;
    const cost = ahead + (gap > 0 ? 1000 + gap * 4 : 0) + Math.abs(dx ? iy : ix) * 0.3;
    if (cost < bestCost) [best, bestCost] = [i, cost];
  });
  return best;
}

const ITEMS = 'button, .hotbar-slot';
const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
};

/** Foco visivel para andar num menu sem mouse. Os itens sao os mesmos que se clicam. */
export class MenuFocus {
  private current: HTMLElement | null = null;
  private menu: HTMLElement | null = null;
  private box: Box = { x: 0, y: 0, w: 0, h: 0 };

  /** Com outro aparelho em uso o contorno some. */
  public hide(): void {
    this.current?.classList.remove('pad-focus');
    this.current = null;
    this.menu = null;
  }

  public go(menu: HTMLElement, dx: number, dy: number): void {
    const from = this.sync(menu);
    if (!from) return;
    const items = this.items(menu), i = nextInDirection(boxOf(from), items.map(boxOf), dx, dy);
    if (i >= 0) this.set(items[i]);
  }

  public press(menu: HTMLElement): void {
    this.sync(menu)?.click();
    // O clique pode refazer a lista: o foco volta para quem ficou no mesmo lugar.
    if (this.menu === menu) this.sync(menu);
  }

  /** Aba seguinte ou anterior, onde houver abas. */
  public tab(menu: HTMLElement, step: number): void {
    const tabs = [...menu.querySelectorAll<HTMLElement>('.inv-cat-btn')];
    if (tabs.length === 0) return;
    const at = tabs.findIndex((tab) => tab.classList.contains('active'));
    tabs[(at + step + tabs.length) % tabs.length].click();
    this.sync(menu);
  }

  public scroll(menu: HTMLElement, by: number): void {
    for (const el of [menu, ...menu.querySelectorAll<HTMLElement>('*')]) {
      if (el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
        el.scrollTop += by;
        return;
      }
    }
  }

  /** O item em foco, escolhendo um se o menu acabou de abrir ou se o antigo sumiu. */
  public sync(menu: HTMLElement): HTMLElement | null {
    if (this.menu === menu && this.current?.isConnected && this.items(menu).includes(this.current)) return this.current;
    const items = this.items(menu);
    if (items.length === 0) return null;
    let next = menu.querySelector<HTMLElement>('[data-first]:not(:disabled), .inv-catalog-slot') ?? items[0];
    if (this.menu === menu) {
      const far = (el: Element) => { const b = boxOf(el); return Math.hypot(b.x - this.box.x, b.y - this.box.y); };
      next = items.reduce((a, b) => (far(b) < far(a) ? b : a));
    }
    this.menu = menu;
    this.set(next);
    return next;
  }

  private items(menu: HTMLElement): HTMLElement[] {
    return [...menu.querySelectorAll<HTMLElement>(ITEMS)]
      .filter((el) => el.offsetParent !== null && !(el as HTMLButtonElement).disabled);
  }

  private set(el: HTMLElement): void {
    this.current?.classList.remove('pad-focus');
    this.current = el;
    el.classList.add('pad-focus');
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.box = boxOf(el);
  }
}
