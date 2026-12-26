// A documentacao: links e ancoras que existem, enderecos antigos que levam a paginas, os dois
// idiomas em tudo e codigo que roda.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { loadEngine } from './helpers.mjs';

const root = resolve(import.meta.dirname, '..');
const docs = join(root, 'docs');
const pages = ['', ...readdirSync(docs).filter((name) => existsSync(join(docs, name, 'index.html')))];
const isRedirect = (html) => html.includes('location.replace(');
const read = (page) => readFileSync(join(docs, page, 'index.html'), 'utf8');

test('documentacao: todo link interno leva a uma pagina e a uma ancora que existem', () => {
  for (const page of pages) {
    const html = read(page);
    for (const [, href] of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
      if (href.startsWith('http')) continue;
      const [path, anchor] = href.split('#');
      const target = path ? join(root, path, 'index.html') : join(docs, page, 'index.html');
      assert.ok(existsSync(target), `${page || 'inicio'}: ${href}`);
      const found = readFileSync(target, 'utf8');
      if (!isRedirect(html)) assert.ok(!isRedirect(found), `${page || 'inicio'}: ${href} é um endereço antigo`);
      if (anchor) assert.ok(found.includes(`id="${anchor}"`), `${page || 'inicio'}: ${href}`);
    }
  }
});

test('documentacao: os enderecos do manual e da referencia antigos levam a uma pagina', () => {
  const old = ['getting-started', 'async-loading', 'fluid-simulation', 'practical', 'api', 'api/voxel-engine', 'api/post-passes'];
  for (const page of old) {
    const html = read(page), target = /location\.replace\('([^']+)' \+ location\.search\)/.exec(html)?.[1];
    assert.ok(target, `${page}: não redireciona`);
    assert.ok(!isRedirect(readFileSync(join(root, target, 'index.html'), 'utf8')), `${page}: leva a outro redirecionamento`);
  }
});

test('documentacao: todo texto traduzido existe nos dois idiomas', () => {
  for (const page of pages) {
    const html = read(page), count = (lang) => html.split(`data-lang="${lang}"`).length;
    assert.equal(count('pt'), count('en'), page || 'inicio');
  }
});

test('documentacao: o exemplo do FluidVolume conserva a agua que recebeu', async (t) => {
  const [{ litres, balance }] = await loadEngine(t, '/docs/site/snippets/fluid.volume.ts');
  assert.ok(Math.abs(litres - 1) < 1e-9);
  assert.equal(balance, 0);
});

test('README: os arquivos do mundo minimo sao os mesmos que a documentacao mostra', () => {
  const start = join(docs, 'site', 'snippets', 'start');
  for (const readme of ['README.md', 'README.en.md']) {
    const text = readFileSync(join(root, readme), 'utf8').replaceAll('\r\n', '\n');
    for (const file of readdirSync(start)) {
      const code = readFileSync(join(start, file), 'utf8').replaceAll('\r\n', '\n').trim();
      assert.ok(text.includes(code), `${readme}: ${file}`);
    }
  }
});
