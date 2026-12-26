/**
 * Entrada de uma página de módulo (`/docs/api/<id>/`): renderiza o cartão do módulo a partir do
 * `registry` e monta o playground de `playground.ts`.
 */
import { GROUPS, findModule, type ApiModule, type ApiMember } from './registry';
import { isEn, GROUP_TRANSLATIONS_EN, MODULE_TRANSLATIONS_EN, translateDesc, translateNote } from './i18n';
import { Playground } from './playground';
import './playground.css';

const KIND_LABEL: Record<ApiModule['kind'], string> = {
  class: 'class',
  singleton: 'singleton',
  function: 'function',
  interface: 'interface',
  const: 'const',
  guide: 'guide'
};

// ─── Render da página ───────────────────────────────────────────────────────
const SECTION_ORDER: { kind: ApiMember['kind']; pt: string; en: string }[] = [
  { kind: 'constructor', pt: 'Construtor', en: 'Constructor' },
  { kind: 'property', pt: 'Propriedades', en: 'Properties' },
  { kind: 'method', pt: 'Métodos', en: 'Methods' },
  { kind: 'event', pt: 'Eventos', en: 'Events' }
];

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/&lt;|&gt;|&amp;/g, '-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function memberSections(module: ApiModule, en: boolean): string {
  return SECTION_ORDER.map(({ kind, pt, en: enLabel }) => {
    const members = module.members.filter((m) => m.kind === kind);
    if (!members.length) return '';
    const rows = members
      .map((m) => {
        const desc = translateDesc(m.desc, en);
        const anchor = `m-${kind}-${slug(m.signature)}`;
        return `
      <div class="api-member" id="${anchor}">
        <a class="api-member-anchor" href="#${anchor}"><code>${m.signature}</code></a>
        <p>${desc}</p>
      </div>`;
      })
      .join('');
    return `
    <h2 class="api-section-title">${en ? enLabel : pt}</h2>
    <div class="api-members api-members-${kind}">${rows}
    </div>`;
  }).join('');
}

function moduleBody(module: ApiModule): string {
  const en = isEn();
  const t = en ? MODULE_TRANSLATIONS_EN[module.id] : undefined;
  const summary = t?.summary ?? module.summary;
  const exampleTitle = t?.exampleTitle ?? module.example.title;
  const note = translateNote(module.id, module.example.note, en);
  const related = en ? (t?.related ?? module.related) : module.related;

  const demoNote = note ? `<p class="pg-hint note">${note}</p>` : '';
  const relatedBlock = related
    ? `<div class="api-related"><strong>${en ? 'See also' : 'Veja também'}</strong><span>${related}</span></div>`
    : '';

  return `
    <header class="api-module-head">
      <div class="api-module-title">
        <h1>${module.name}</h1>
        <span class="kind">${KIND_LABEL[module.kind]}</span>
      </div>
      <a class="api-module-file" href="https://github.com/otavio-rb/voxel-engine/blob/main/${module.file}" target="_blank" rel="noreferrer">
        <span class="material-symbols-outlined">code</span>${module.file}
      </a>
    </header>

    <p class="api-module-summary">${summary}</p>

    ${relatedBlock}

    <div class="api-import"><code>${module.entry.replace(/</g, '&lt;')}</code></div>

    ${memberSections(module, en)}

    <h2 class="api-section-title">${en ? 'Proof of Concept' : 'Prova de conceito'}</h2>
    <section class="playground">
      <header class="pg-head">
        <div class="pg-head-left">
          <span class="material-symbols-outlined">play_circle</span>
          <span>${exampleTitle}</span>
          <span class="pg-edited hidden">${en ? 'edited' : 'editado'}</span>
        </div>
        <div class="pg-actions">
          <span class="pg-status idle">${en ? 'ready' : 'pronto'}</span>
          <button class="pg-copy" type="button">${en ? 'copy' : 'copiar'}</button>
          <button class="pg-reset" type="button">${en ? 'reset' : 'restaurar'}</button>
          <button class="pg-stop hidden" type="button">${en ? 'stop' : 'parar'}</button>
          <button class="pg-run" type="button"><span class="material-symbols-outlined">play_arrow</span>${en ? 'Run' : 'Executar'}</button>
        </div>
      </header>

      <p class="pg-hint">${en ? 'Edit and run (<kbd>Ctrl</kbd>+<kbd>Enter</kbd>). Runs against real engine modules; edits persist in this browser.' : 'Edite e execute (<kbd>Ctrl</kbd>+<kbd>Enter</kbd>). Roda contra os módulos reais da engine; as edições ficam salvas neste navegador.'}</p>
      ${demoNote}

      <div class="pg-stage hidden">
        <canvas class="pg-canvas"></canvas>
        <div class="pg-hud"></div>
      </div>

      <div class="pg-code">
        <pre class="pg-highlight" aria-hidden="true"></pre>
        <textarea class="pg-editor" spellcheck="false"></textarea>
      </div>

      <div class="pg-output"></div>
    </section>`;
}

function sidebarNav(currentId: string, en: boolean): string {
  return GROUPS.map(
    (group) => {
      const title = en ? (GROUP_TRANSLATIONS_EN[group.id]?.title ?? group.title) : group.title;
      return `
    <div class="nav-group">
      <span class="nav-group-title">${title}</span>
      ${group.modules
        .map(
          (m) =>
            `<a class="nav-link ${m.id === currentId ? 'active' : ''}" href="/docs/api/${m.id}/${en ? '?lang=en' : ''}">${m.name}</a>`
        )
        .join('')}
    </div>`;
    }
  ).join('');
}

function render(): void {
  const id = document.body.dataset.module ?? '';
  const found = findModule(id);
  const root = document.getElementById('api-module');
  if (!found || !root) return;

  const { module, group, previous, next } = found;

  document.title = `${module.name} · API @voxel/engine`;
  root.innerHTML = moduleBody(module);

  const en = isEn();

  const nav = document.getElementById('api-nav');
  if (nav) nav.innerHTML = sidebarNav(module.id, en);

  const crumb = document.getElementById('api-crumb');
  if (crumb) crumb.textContent = en ? (GROUP_TRANSLATIONS_EN[group.id]?.title ?? group.title) : group.title;

  const prevEl = document.getElementById('api-prev') as HTMLAnchorElement | null;
  if (prevEl) {
    if (previous) {
      prevEl.href = `/docs/api/${previous.id}/${en ? '?lang=en' : ''}`;
      prevEl.querySelector('span.name')!.textContent = previous.name;
      const small = prevEl.querySelector('small');
      if (small) small.textContent = en ? 'previous' : 'anterior';
    } else {
      prevEl.classList.add('hidden');
    }
  }

  const nextEl = document.getElementById('api-next') as HTMLAnchorElement | null;
  if (nextEl) {
    if (next) {
      nextEl.href = `/docs/api/${next.id}/${en ? '?lang=en' : ''}`;
      nextEl.querySelector('span.name')!.textContent = next.name;
      const small = nextEl.querySelector('small');
      if (small) small.textContent = en ? 'next' : 'próximo';
    } else {
      nextEl.classList.add('hidden');
    }
  }

  // Header/sidebar já saem bilíngues da casca estática (scripts/docs-shell.mjs, via
  // [data-lang]) e os hrefs internos ganham `?lang=en` genericamente em
  // docs/src/lang-switcher.js — nada para corrigir aqui em runtime.

  // A página existe para a demo: ela começa sozinha.
  void new Playground({ id: module.id, ...module.example }, root).run();

  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
    document.getElementById('docs-sidebar')?.classList.toggle('-translate-x-full');
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
else render();
