/** O lado do navegador de uma pagina de `docs/site/`: o filtro do menu e o codigo editavel. */

/** A mesma escolha de `docs/src/lang-switcher.js`: o endereco e depois a ultima visita. */
const lang = new URLSearchParams(location.search).get('lang') ?? localStorage.getItem('voxel_docs_lang');
const en = lang === 'en';

// ─── Menu ───────────────────────────────────────────────────────────────────
const menu = document.getElementById('menu')!;
const filter = document.getElementById('menu-filter') as HTMLInputElement;
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

if (en) filter.placeholder = filter.ariaLabel = filter.dataset.en!;
const chapters = [...menu.querySelectorAll<HTMLDetailsElement>('nav details')];
/** Os capitulos abertos antes da busca, que abre todos os que tem resultado. */
let openBefore: boolean[] | null = null;
filter.addEventListener('input', () => {
  const words = fold(filter.value).split(/\s+/).filter(Boolean);
  if (words.length && !openBefore) openBefore = chapters.map((chapter) => chapter.open);
  let shown = 0;
  for (const section of chapters) {
    const chapter = fold(section.querySelector('summary')!.textContent!);
    let visible = 0;
    for (const item of section.querySelectorAll('li')) {
      const text = `${chapter} ${fold(item.textContent!)}`;
      item.hidden = !words.every((word) => text.includes(word));
      if (!item.hidden) visible++;
    }
    section.hidden = visible === 0;
    if (words.length) section.open = visible > 0;
    shown += visible;
  }
  if (!words.length && openBefore) {
    chapters.forEach((chapter, i) => (chapter.open = openBefore![i]));
    openBefore = null;
  }
  document.getElementById('menu-empty')!.hidden = shown > 0;
});

const toggle = document.getElementById('menu-toggle')!;
toggle.addEventListener('click', () => toggle.setAttribute('aria-expanded', String(menu.classList.toggle('open'))));

const body = document.getElementById('menu-body')!;
const current = menu.querySelector<HTMLElement>('[aria-current]');
if (current && current.offsetTop + current.offsetHeight > body.clientHeight) body.scrollTop = current.offsetTop - body.clientHeight / 2;

// ─── Demonstracao ───────────────────────────────────────────────────────────
const root = document.getElementById('demo');
if (root) void startDemo(root);

/** O playground traz a engine junto, entao so as paginas com demonstracao o baixam. */
async function startDemo(root: HTMLElement): Promise<void> {
  const data = JSON.parse(document.getElementById('demo-data')!.textContent!) as {
    id: string;
    code: { pt: string; en: string };
    visual?: '2d' | 'webgl';
    manual?: boolean;
  };
  const { Playground } = await import('../api/playground');

  const demo = new Playground(
    { id: en ? `${data.id}:en` : data.id, code: en ? data.code.en : data.code.pt, visual: data.visual },
    root,
    {
      background: 0x000000,
      autoRunMs: data.manual ? 0 : 900,
      size: (width, aspect) => ({ width, height: Math.round(aspect ? width / aspect : Math.min(520, Math.max(300, width * 0.68))) }),
      labels: en
        ? {
            copy: 'Copy', copied: 'Copied', running: 'running…', stopped: 'stopped', demoStopped: '', error: 'error',
            frozen: 'The last edit froze the page, so it did not run by itself. Fix the code and run it, or reset it.'
          }
        : { copy: 'Copiar', copied: 'Copiado', demoStopped: '' }
    }
  );
  if (!data.manual) demo.start();

  // O palco e medido ao executar; se a coluna mudar de largura, a cena precisa ser montada de novo.
  const result = root.querySelector('.result')!;
  let width = result.clientWidth;
  let timer = 0;
  new ResizeObserver(() => {
    if (Math.abs(result.clientWidth - width) < 2) return;
    width = result.clientWidth;
    if (!demo.running) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => void demo.run(), 250);
  }).observe(result);
}
