/**
 * Gera o manual (`docs/index.html` e `docs/<id>/index.html`) a partir de `docs/pages/`.
 *
 * O sumario e `registry.ts`, o texto e `pt/<id>.md` e `en/<id>.md`, e o codigo mostrado e
 * `snippets/`. Os dois idiomas saem na mesma pagina, alternados por `docs/src/lang-switcher.js`.
 *
 *   node scripts/gen-docs-pages.mjs
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { renderMarkdown } from './docs-markdown.mjs';
import { breadcrumb, footerPager, head, l, mobileMenuScript, sidebar, topbar } from './docs-shell.mjs';

const docsDir = resolve(import.meta.dirname, '..', 'docs');
const pagesDir = join(docsDir, 'pages');

async function compile(entryPoint) {
  const bundle = await build({ entryPoints: [entryPoint], bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'error' });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
}

const { GROUPS, PAGES } = await compile(join(pagesDir, 'registry.ts'));
const { GROUPS: API_GROUPS } = await compile(join(docsDir, 'api', 'registry.ts'));
const { highlight, escapeHtml } = await compile(join(docsDir, 'api', 'highlight.ts'));

const manualHead = (...texts) => head(...texts).replace('</head>', '  <link rel="stylesheet" href="/docs/src/manual.css"/>\n</head>');

function chapter(id, lang) {
  return renderMarkdown(readFileSync(join(pagesDir, lang, `${id}.md`), 'utf8'), {
    highlight,
    escapeHtml,
    snippet: (file) => readFileSync(join(pagesDir, 'snippets', file), 'utf8'),
    prefix: lang === 'en' ? 'en-' : ''
  });
}

/** O mesmo bloco nos dois idiomas, com o ingles escondido ate o lang-switcher agir. */
const both = (tag, cls, pt, en) =>
  `<${tag} data-lang="pt" class="${cls}">${pt}</${tag}>\n<${tag} data-lang="en" class="${cls}" lang="en" hidden>${en}</${tag}>`;

function toc(pt, en) {
  const links = ({ headings }) => headings.map(({ level, id, html }) =>
    `<a class="block hover:text-emerald-700 py-1 ${level === 3 ? 'pl-5' : 'pl-2'} transition-colors" href="#${id}">${html.replace(/<\/?a[^>]*>/g, '')}</a>`).join('\n');
  return `
    <aside class="fixed right-0 top-16 bottom-0 w-60 bg-white border-l border-slate-200 z-40 hidden xl:flex flex-col px-4 py-6 overflow-y-auto">
      <span class="mb-3 text-slate-900 text-xs font-semibold">${l({ pt: 'Nesta página', en: 'On this page' })}</span>
      ${both('nav', 'text-xs text-slate-600', links(pt), links(en))}
    </aside>`;
}

function chapterPage(page, prev, next) {
  const pt = chapter(page.id, 'pt'), en = chapter(page.id, 'en');
  return `${manualHead(`${page.title.pt} · Manual @voxel/engine`, `${page.title.en} · @voxel/engine Manual`, page.lead.pt, page.lead.en)}
<body class="bg-white font-body-md text-slate-800 antialiased selection:bg-emerald-100 selection:text-emerald-900">
${topbar('manual')}
${sidebar(GROUPS, page.id)}
${toc(pt, en)}
  <div class="md:pl-72 xl:pr-60">
    <main class="w-full min-h-screen pt-20 bg-white px-6 lg:px-12 max-w-[900px] mx-auto pb-20">
${breadcrumb([{ label: page.title.pt }], [{ label: page.title.en }])}
      <header class="flex flex-col gap-3 mb-10">
        <h1 class="text-3xl font-extrabold tracking-tight text-slate-900 font-display">${l(page.title)}</h1>
        <p class="text-base text-slate-600 leading-relaxed">${l(page.lead)}</p>
      </header>
${both('article', 'manual', pt.html, en.html)}
${footerPager(prev, next)}
    </main>
  </div>
${mobileMenuScript}
  <script type="module" src="/docs/src/lang-switcher.js"></script>
</body>
</html>
`;
}

function landingPage() {
  const modules = API_GROUPS.reduce((n, group) => n + group.modules.length, 0);
  const pt = chapter('index', 'pt'), en = chapter('index', 'en');
  return `${manualHead(
    'Manual · @voxel/engine', 'Manual · @voxel/engine',
    'Manual da @voxel/engine: como usar a engine de voxels para navegador, do primeiro mundo a aplicações com dados reais.',
    'The @voxel/engine manual: how to use the browser voxel engine, from a first world to applications on real data.'
  )}
<body class="bg-white font-body-md text-slate-800 antialiased selection:bg-emerald-100 selection:text-emerald-900">
${topbar('manual')}
${sidebar(GROUPS, 'intro')}
  <div class="md:pl-72">
    <main class="w-full min-h-screen pt-24 bg-white px-6 lg:px-12 max-w-[980px] mx-auto pb-24">
      <h1 class="font-display text-4xl font-extrabold tracking-tight text-slate-900 mb-6">@voxel/engine</h1>
${both('article', 'manual', pt.html, en.html)}
      ${GROUPS.map((group) => `
      <section class="mt-10">
        <h2 class="text-lg font-bold text-slate-900 mb-3">${l(group.title)}</h2>
        <ul class="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
          ${group.pages.map((page) => `<li>
            <a class="text-emerald-700 font-semibold hover:text-emerald-800" href="/docs/${page.id}/">${l(page.title)}</a>
            <p class="text-sm text-slate-600 leading-relaxed">${l(page.lead)}</p>
          </li>`).join('\n          ')}
        </ul>
      </section>`).join('')}
      <section class="mt-10">
        <h2 class="text-lg font-bold text-slate-900 mb-3">${l({ pt: 'Referência de API', en: 'API reference' })}</h2>
        <p class="text-sm text-slate-600 leading-relaxed">${l({
          pt: `Assinaturas exatas de ${modules} módulos, cada um com um exemplo que roda na página. <a class="text-emerald-700 font-semibold" href="/docs/api/">Abrir a referência</a>`,
          en: `Exact signatures for ${modules} modules, each with an example that runs on the page. <a class="text-emerald-700 font-semibold" href="/docs/api/">Open the reference</a>`
        })}</p>
      </section>
    </main>
  </div>
${mobileMenuScript}
  <script type="module" src="/docs/src/lang-switcher.js"></script>
</body>
</html>
`;
}

// Capitulo que saiu do sumario nao deixa pagina para tras. So apaga pasta que este script gerou.
const { PAGES: SITE_PAGES } = await compile(join(docsDir, 'site', 'pages', 'index.ts'));
const ids = new Set([...PAGES, ...SITE_PAGES].map((page) => page.id));
for (const name of readdirSync(docsDir)) {
  const dir = join(docsDir, name);
  if (ids.has(name) || ['api', 'src', 'pages', 'site'].includes(name) || !statSync(dir).isDirectory()) continue;
  if (readdirSync(dir).join() === 'index.html') rmSync(dir, { recursive: true });
}

let written = 0;
function write(file, html) {
  if (existsSync(file) && readFileSync(file, 'utf8') === html) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html, 'utf8');
  written++;
}
PAGES.forEach((page, i) => write(join(docsDir, page.id, 'index.html'), chapterPage(page, PAGES[i - 1], PAGES[i + 1])));
write(join(docsDir, 'index.html'), landingPage());
console.log(`manual: ${PAGES.length + 1} páginas (${written} atualizadas)`);
