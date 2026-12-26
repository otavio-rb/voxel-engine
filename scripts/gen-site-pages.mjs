/**
 * Gera as paginas da documentacao (`docs/<id>/index.html`) a partir de `docs/site/`.
 * O texto sai pronto nos dois idiomas, alternados por `docs/src/lang-switcher.js`; no navegador,
 * `docs/site/page.ts` so cuida do menu e do codigo editavel.
 *
 *   npm run gen:docs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';

const docsDir = resolve(import.meta.dirname, '..', 'docs');

async function compile(entryPoint) {
  const bundle = await build({ entryPoints: [entryPoint], bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'error' });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
}

const { CHAPTERS, ITEMS } = await compile(join(docsDir, 'site', 'menu.ts'));
const { chapterIcon } = await compile(join(docsDir, 'site', 'icons.ts'));
const { PAGES } = await compile(join(docsDir, 'site', 'pages', 'index.ts'));
const { highlight, escapeHtml } = await compile(join(docsDir, 'api', 'highlight.ts'));

const { REDIRECTS } = await compile(join(docsDir, 'site', 'redirects.ts'));

const written = new Set(PAGES.map((page) => page.id));
const items = new Map(ITEMS.map((item) => [item.id, item]));
for (const { id } of ITEMS) if (!written.has(id)) throw new Error(`${id}: está no menu e não tem página`);
for (const page of PAGES) if (!items.has(page.id)) throw new Error(`${page.id}: página fora do menu`);

/** A primeira pagina e a entrada da documentacao. */
const pathOf = (id) => (id === ITEMS[0].id ? '/docs/' : `/docs/${id}/`);

const hrefOf = (id) => {
  if (!items.has(id)) throw new Error(`link para "${id}", que não está no menu`);
  return pathOf(id);
};
const anchor = (target, label) => {
  if (/^(https?:|\/)/.test(target)) return `<a href="${target}">${label}</a>`;
  const [id, part] = target.split('#');
  return `<a href="${hrefOf(id)}${part ? `#${part}` : ''}">${label}</a>`;
};

/** `codigo`, **forte** e [texto](id). */
function inline(text) {
  const codes = [];
  return escapeHtml(text.replace(/`([^`]+)`/g, (_, code) => `\u0000${codes.push(escapeHtml(code)) - 1}\u0000`))
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, id) => anchor(id, label))
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}

const both = (tag, text, attrs = '') =>
  text.pt === text.en
    ? `<${tag}${attrs}>${inline(text.pt)}</${tag}>`
    : `<${tag}${attrs} data-lang="pt">${inline(text.pt)}</${tag}><${tag}${attrs} data-lang="en" lang="en" hidden>${inline(text.en)}</${tag}>`;
const t = (pt, en) => both('span', { pt, en });
const slug = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const menu = (current) => CHAPTERS.map((chapter) => `
      <details${chapter.items.some((item) => item.id === current) ? ' open' : ''}>
        <summary>${chapterIcon(chapter.icon)}${both('span', chapter.title)}</summary>
        <ul>${chapter.items.map((item) => `
          <li><a href="${hrefOf(item.id)}"${item.id === current ? ' aria-current="page"' : ''}>${both('span', item.title)}</a></li>`).join('')}
        </ul>
      </details>`).join('');

const entry = (e) => `
        <div class="entry">
          <h3><code>${escapeHtml(e.name)}</code>${e.type ? `<span class="type">${escapeHtml(e.type)}</span>` : ''}</h3>
          <div>${both('p', e.desc)}${
            e.required ? `<p class="meta">${t('Obrigatório', 'Required')}</p>`
              : e.def ? `<p class="meta">${t('Padrão', 'Default')} <code>${escapeHtml(e.def)}</code></p>` : ''}</div>
        </div>`;

const codeBlock = ({ label, file, text, plain }) => {
  const source = (text ?? readFileSync(join(docsDir, 'site', 'snippets', file), 'utf8')).replaceAll('\r\n', '\n').trim();
  return `
        ${label ? `<p class="file"><code>${escapeHtml(label)}</code></p>` : ''}<pre class="import" tabindex="0"><code>${plain ? escapeHtml(source) : highlight(source)}</code></pre>`;
};

const table = ({ head, rows }) => `
        <div class="table" tabindex="0"><table>
          <thead><tr>${head.map((cell) => `<th>${both('span', cell)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((row) => {
            if (row.length !== head.length) throw new Error(`tabela torta em "${row[0].pt}"`);
            return `
            <tr>${row.map((cell) => `<td>${both('span', cell)}</td>`).join('')}</tr>`;
          }).join('')}</tbody>
        </table></div>`;

const list = (tag, items) => `
        <${tag} class="list">${items.map((text) => `
          <li>${both('span', text)}</li>`).join('')}
        </${tag}>`;

const section = (s) => `
      <section>
        <h2 id="${slug(s.title.pt)}">${both('span', s.title)}</h2>${s.intro ? `
        ${both('p', s.intro)}` : ''}${s.steps ? list('ol', s.steps) : ''}${s.list ? list('ul', s.list) : ''}${
          s.table ? table(s.table) : ''}${(s.code ?? []).map(codeBlock).join('')}${(s.entries ?? []).map(entry).join('')}${s.note ? `
        ${both('p', s.note, ' class="note"')}` : ''}
      </section>`;

const figure = (svg) => `
    <div class="figure" data-lang="pt">${svg.pt}</div>
    <div class="figure" data-lang="en" lang="en" hidden>${svg.en}</div>`;

const playground = (demo, id) => `
    <section id="demo" aria-label="Demonstração">
      <div class="bar">
        ${both('p', demo.hint)}
        <span class="pg-status idle" role="status"></span>
        <span class="pg-edited hidden">${t('editado', 'edited')}</span>
        <button class="pg-copy" type="button">${t('Copiar', 'Copy')}</button>
        <button class="pg-reset" type="button">${t('Restaurar', 'Reset')}</button>
        <button class="pg-stop hidden" type="button">${t('Parar', 'Stop')}</button>
        <button class="pg-run" type="button" title="Ctrl + Enter">${t('Executar', 'Run')}</button>
      </div>
      <div class="split">
        <div class="result">
          <div class="pg-stage hidden"><canvas class="pg-canvas"></canvas><div class="pg-hud"></div></div>
          <div class="pg-output" tabindex="0" aria-label="Saída"></div>
        </div>
        <div class="code"><div class="scroll">
          <pre class="pg-highlight" aria-hidden="true"></pre>
          <textarea class="pg-editor" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" aria-label="Código editável"></textarea>
        </div></div>
      </div>
    </section>
    <script id="demo-data" type="application/json">${
      JSON.stringify({ id, code: demo.code, visual: demo.visual, manual: demo.manual }).replace(/</g, '\\u003c')}</script>`;

function pager(id) {
  const at = ITEMS.findIndex((item) => item.id === id);
  const link = (item, rel, label) => (item ? `<a rel="${rel}" href="${hrefOf(item.id)}"><small>${label}</small>${both('span', item.title)}</a>` : '<span></span>');
  return `
      <nav class="pager">
        ${link(ITEMS[at - 1], 'prev', t('Anterior', 'Previous'))}
        ${link(ITEMS[at + 1], 'next', t('Próxima', 'Next'))}
      </nav>`;
}

function render(page) {
  const { title } = items.get(page.id);
  const chapter = CHAPTERS.find((c) => c.items.some((item) => item.id === page.id));
  const plain = (text) => escapeHtml(text.replace(/[`*]|\]\([^)]*\)|\[/g, '')).replace(/"/g, '&quot;');
  return `<!DOCTYPE html>
<html lang="pt-BR" data-bilingual="true">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>${escapeHtml(title.pt)} · voxel</title>
  <meta name="description" content="${plain(page.lead.pt)}"/>
  <link rel="icon" type="image/svg+xml" href="/docs/src/favicon.svg"/>
  <link rel="preconnect" href="https://fonts.googleapis.com"/>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Rubik:wght@400;500;700&family=JetBrains+Mono:wght@400;500&display=swap"/>
  <link rel="stylesheet" href="/docs/site/page.css"/>
</head>
<body>
  <aside id="menu">
    <div class="brand">
      <a href="/docs/"><img src="/docs/src/favicon.svg" alt="" width="34" height="34"/>voxel</a>
      <button id="menu-toggle" type="button" aria-expanded="false" aria-controls="menu-body">Menu</button>
      <div id="docs-lang-toggle"><button type="button" data-lang="pt">PT</button><button type="button" data-lang="en">EN</button></div>
    </div>
    <div id="menu-body">
      <input id="menu-filter" type="search" placeholder="Buscar página" aria-label="Buscar no menu" data-en="Find a page"/>
      <nav aria-label="Documentação">${menu(page.id)}
      </nav>
      <p id="menu-empty" hidden>${t('Nada com esse nome.', 'Nothing by that name.')}</p>
    </div>
  </aside>
  <main>
    <header class="intro">
      ${chapterIcon(chapter.icon)}
      <div>
        <h1>${both('span', title).replace(/(?<=[a-z])(?=[A-Z][a-z]+[^<>]*<)/g, '<wbr/>')}</h1>
        ${both('p', page.lead)}
      </div>
    </header>${page.demo ? `
${playground(page.demo, page.id)}` : ''}${page.figure ? figure(page.figure) : ''}

    <article>${page.when ? `
      <section>
        <h2 id="quando-usar">${t('Quando usar', 'When to use it')}</h2>
        ${both('p', page.when)}
      </section>` : ''}${page.runsIn ? `
      <section>
        <h2 id="importar">${t('Onde roda e como importar', 'Where it runs and how to import it')}</h2>
        ${both('p', page.runsIn)}${page.entry ? codeBlock({ text: page.entry }) : ''}
      </section>` : ''}${(page.sections ?? []).map(section).join('')}${page.cautions ? `
      <section>
        <h2 id="cuidados">${t('Cuidados', 'Watch out for')}</h2>${list('ul', page.cautions)}
      </section>` : ''}
      <section>
        <h2 id="relacionadas">${t('Páginas relacionadas', 'Related pages')}</h2>
        <p class="related">${page.related.map((id) => anchor(id, both('span', items.get(id).title))).join('')}</p>${page.source ? `
        <p class="source">${t('Código-fonte', 'Source')} <a href="https://github.com/otavio-rb/voxel-engine/blob/main/${page.source}" target="_blank" rel="noreferrer">${page.source}</a></p>` : ''}
      </section>${pager(page.id)}
    </article>
  </main>
  <script type="module" src="/docs/site/page.ts"></script>
  <script type="module" src="/docs/src/lang-switcher.js"></script>
</body>
</html>
`;
}

/** Um endereco antigo: leva a pagina nova e mantem o idioma da visita. */
const redirect = (id) => `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8"/>
  <title>${escapeHtml(items.get(id).title.pt)} · voxel</title>
  <script>location.replace('${hrefOf(id)}' + location.search);</script>
  <noscript><meta http-equiv="refresh" content="0; url=${hrefOf(id)}"/></noscript>
</head>
<body><a href="${hrefOf(id)}">${both('span', items.get(id).title)}</a></body>
</html>
`;

let updated = 0;
function write(path, html) {
  const file = join(docsDir, path, 'index.html');
  if (existsSync(file) && readFileSync(file, 'utf8') === html) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html, 'utf8');
  updated++;
}
for (const page of PAGES) write(page.id === ITEMS[0].id ? '' : page.id, render(page));
for (const [from, to] of Object.entries(REDIRECTS)) {
  if (items.has(from)) throw new Error(`${from}: é página e endereço antigo ao mesmo tempo`);
  write(from, redirect(to));
}
console.log(`documentação: ${PAGES.length} páginas e ${Object.keys(REDIRECTS).length} endereços antigos (${updated} arquivos atualizados)`);
