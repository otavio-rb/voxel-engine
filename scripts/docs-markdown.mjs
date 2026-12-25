/**
 * Markdown dos capitulos do manual para HTML. Cobre so o que eles usam: titulos, paragrafos,
 * listas, tabelas, avisos, codigo e links. O que nao reconhece vira paragrafo.
 *
 *   ## Titulo                    vira ancora e entra em "Nesta pagina"
 *   > [!aviso] texto             caixa de destaque: `nota`, `dica` ou `aviso`
 *   @code arquivo.ts | rotulo    codigo de docs/pages/snippets/
 *   [texto](capitulo#ancora)     link para outro capitulo do manual
 */
export const slug = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[`*]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const CALLOUTS = { nota: 'info', dica: 'tip', aviso: 'warning' };

/**
 * `highlight` colore codigo TypeScript, `snippet` le um arquivo de codigo, e `prefix` separa as
 * ancoras dos dois idiomas, que moram na mesma pagina.
 */
export function renderMarkdown(source, { highlight, escapeHtml, snippet, prefix = '' }) {
  const lines = source.replace(/\r/g, '').split('\n');
  const headings = [];
  const out = [];

  const inline = (text) => {
    const codes = [];
    const kept = text.replace(/`([^`]+)`/g, (_, code) => `\u0000${codes.push(escapeHtml(code)) - 1}\u0000`);
    return escapeHtml(kept)
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => `<a href="${link(href, prefix)}">${label}</a>`)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
  };
  const code = (text, language, label) =>
    `<figure class="code">${label ? `<figcaption>${escapeHtml(label)}</figcaption>` : ''}<pre tabindex="0"><code>${
      language === 'ts' ? highlight(text) : escapeHtml(text)}</code></pre></figure>`;
  /** Junta as linhas seguintes enquanto `test` valer. */
  const take = (i, test) => {
    const start = i;
    while (i < lines.length && test(lines[i])) i++;
    return [lines.slice(start, i), i];
  };

  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    let block;
    if (line.trim() === '') { i++; continue; }

    const heading = /^(#{2,3}) (.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length, id = prefix + slug(heading[2]);
      headings.push({ level, id, html: inline(heading[2]) });
      out.push(`<h${level} id="${id}">${inline(heading[2])}</h${level}>`);
      i++;
    } else if (line.startsWith('```')) {
      [block, i] = take(i + 1, (l) => !l.startsWith('```'));
      out.push(code(block.join('\n'), line.slice(3).trim()));
      i++;
    } else if (line.startsWith('@code ')) {
      const [file, label] = line.slice(6).split('|').map((s) => s.trim());
      out.push(code(snippet(file).trimEnd(), /\.ts$/.test(file) ? 'ts' : '', label ?? file));
      i++;
    } else if (line.startsWith('|')) {
      [block, i] = take(i, (l) => l.startsWith('|'));
      // A barra dentro de codigo, como em `on|off`, escreve-se `\|` e nao separa colunas.
      const rows = block.map((row) => row.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => inline(cell.replace(/\\\|/g, '|').trim())));
      const row = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}>${cell}</${tag}>`).join('')}</tr>`;
      out.push(`<div class="table-scroll" tabindex="0"><table><thead>${row(rows[0], 'th')}</thead><tbody>${
        rows.slice(2).map((cells) => row(cells, 'td')).join('')}</tbody></table></div>`);
    } else if (line.startsWith('> ')) {
      [block, i] = take(i, (l) => l.startsWith('> '));
      const [, kind, text] = /^\[!(\w+)\] ([\s\S]+)$/.exec(block.map((l) => l.slice(2)).join(' ')) ?? [];
      if (!CALLOUTS[kind]) throw new Error(`Aviso sem tipo conhecido: ${line}`);
      out.push(`<aside class="${CALLOUTS[kind]}">${inline(text)}</aside>`);
    } else if (/^(- |\d+\. )/.test(line)) {
      const tag = line.startsWith('- ') ? 'ul' : 'ol';
      [block, i] = take(i, (l) => /^(- |\d+\. |  )/.test(l));
      const items = block.reduce((all, l) => {
        if (l.startsWith('  ')) all[all.length - 1] += ` ${l.trim()}`;
        else all.push(l.replace(/^(- |\d+\. )/, ''));
        return all;
      }, []);
      out.push(`<${tag}>${items.map((item) => `<li>${inline(item)}</li>`).join('')}</${tag}>`);
    } else {
      [block, i] = take(i, (l) => l.trim() !== '' && !/^(#{2,3} |```|@code |\||> |- |\d+\. )/.test(l));
      out.push(`<p>${inline(block.join(' '))}</p>`);
    }
  }
  return { html: out.join('\n'), headings };
}

/** `capitulo#ancora` vira rota do manual; caminho absoluto e URL ficam como estao. */
function link(href, prefix) {
  if (/^(https?:|\/)/.test(href)) return href;
  const [page, anchor] = href.split('#');
  return `${page ? `/docs/${page}/` : ''}${anchor ? `#${prefix}${anchor}` : ''}`;
}
