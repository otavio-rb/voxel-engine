// O manual: links e ancoras que existem, os dois idiomas com a mesma estrutura, e codigo que roda.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { loadEngine } from './helpers.mjs';

const root = resolve(import.meta.dirname, '..');
const docs = join(root, 'docs');
const manual = ['', ...readdirSync(docs).filter((name) => !['api', 'src', 'pages', 'site'].includes(name) && statSync(join(docs, name)).isDirectory())];
const read = (page) => readFileSync(join(docs, page, 'index.html'), 'utf8');

test('manual: todo link interno leva a uma pagina e a uma ancora que existem', () => {
  for (const page of manual) {
    const html = read(page);
    for (const [, href] of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
      if (href.startsWith('http')) continue;
      const [path, anchor] = href.split('#');
      const target = path ? join(root, path, 'index.html') : join(docs, page, 'index.html');
      assert.ok(existsSync(target), `${page || 'inicio'}: ${href}`);
      if (anchor) assert.ok(readFileSync(target, 'utf8').includes(`id="${anchor}"`), `${page || 'inicio'}: ${href}`);
    }
  }
});

test('manual: portugues e ingles tem os mesmos titulos, tabelas e codigos', () => {
  const shape = (lang, name) => readFileSync(join(docs, 'pages', lang, name), 'utf8').split('\n')
    .map((line) => /^(#{2,3} |@code [\w./]+|\|)/.exec(line)?.[0]).filter(Boolean);
  const names = readdirSync(join(docs, 'pages', 'pt'));
  assert.deepEqual(readdirSync(join(docs, 'pages', 'en')), names);
  for (const name of names) assert.deepEqual(shape('en', name), shape('pt', name), name);
});

test('manual: o exemplo do FluidVolume conserva a agua que recebeu', async (t) => {
  const [{ litres, balance }] = await loadEngine(t, '/docs/pages/snippets/fluid.volume.ts');
  assert.ok(Math.abs(litres - 1) < 1e-9);
  assert.equal(balance, 0);
});

test('README: os arquivos do mundo minimo sao os mesmos que o manual mostra', () => {
  const start = join(docs, 'pages', 'snippets', 'start');
  for (const readme of ['README.md', 'README.en.md']) {
    const text = readFileSync(join(root, readme), 'utf8').replaceAll('\r\n', '\n');
    for (const file of readdirSync(start)) {
      const code = readFileSync(join(start, file), 'utf8').replaceAll('\r\n', '\n').trim();
      assert.ok(text.includes(code), `${readme}: ${file}`);
    }
  }
});
