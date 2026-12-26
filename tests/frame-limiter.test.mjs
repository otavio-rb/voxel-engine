// Limite de quadros: o ritmo tem de ser regular em qualquer tela, e nada sai em rajada.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine, random } from './helpers.mjs';

/** Callbacks de uma tela de `hz`, com `jitter` ms de variacao, e os que viraram quadro. */
function screen(limiter, hz, { count = 2000, jitter = 0, from = 1000, seed = 1 } = {}) {
  const rnd = random(seed), drawn = [];
  for (let i = 0; i < count; i++) if (limiter.accept(from + (i * 1000) / hz + (rnd() - 0.5) * 2 * jitter)) drawn.push(i);
  return drawn;
}
/** Os passos entre quadros, em atualizacoes da tela, depois que a taxa foi medida. */
const steps = (drawn) => new Set(drawn.slice(60).map((n, i, a) => (i ? n - a[i - 1] : null)).filter((n) => n !== null));

test('limite de 90: um passo so em cada tela, com e sem variacao', async (t) => {
  const [{ FrameLimiter }] = await loadEngine(t, '/engine/core/FrameLimiter.ts');
  for (const [hz, every] of [[60, 1], [75, 1], [90, 1], [120, 2], [144, 2], [165, 2], [180, 2], [180.02, 2], [240, 3]]) {
    for (const jitter of [0, 0.1, 0.8]) {
      const l = new FrameLimiter(90);
      assert.deepEqual([...steps(screen(l, hz, { jitter }))], [every], `${hz} Hz, variacao ${jitter}`);
      assert.equal(l.divisor, every);
    }
  }
});

test('depois de um buraco: desenha na hora e volta ao passo, sem rajada', async (t) => {
  const [{ FrameLimiter }] = await loadEngine(t, '/engine/core/FrameLimiter.ts');
  const tick = 1000 / 180, l = new FrameLimiter(90);
  screen(l, 180, { count: 400, from: 0 });
  for (const hole of [3, 4, 9, 400]) {
    const from = 400 * tick * 10 + hole * 1e5;
    l.accept(from - hole * tick);
    const drawn = [];
    for (let i = 0; i < 40; i++) if (l.accept(from + i * tick)) drawn.push(i);
    assert.deepEqual(drawn, Array.from({ length: 20 }, (_, i) => i * 2), `buraco de ${hole}`);
  }
});

test('com a placa atrasada: nunca dois quadros a menos de dois passos', async (t) => {
  const [{ FrameLimiter }] = await loadEngine(t, '/engine/core/FrameLimiter.ts');
  const tick = 1000 / 180, l = new FrameLimiter(90), rnd = random(7);
  screen(l, 180, { count: 200, from: 0 });
  let n = 1000, last = -Infinity;
  for (let i = 0; i < 5000; i++) {
    n += rnd() < 0.3 ? 2 + Math.floor(rnd() * 5) : 1;
    if (l.accept(n * tick)) { assert.ok(n - last >= 2, `passo ${n - last}`); last = n; }
  }
  assert.equal(l.divisor, 2);
});

test('sem limite todo callback desenha, e a troca vale na hora nos dois sentidos', async (t) => {
  const [{ FrameLimiter }] = await loadEngine(t, '/engine/core/FrameLimiter.ts');
  const l = new FrameLimiter();
  assert.equal(l.maxFps, null);
  assert.equal(screen(l, 180, { count: 300, from: 0 }).length, 300);
  l.maxFps = 90;
  assert.equal(screen(l, 180, { count: 300, from: 1e4 }).length, 150);
  l.maxFps = null;
  assert.equal(screen(l, 180, { count: 300, from: 2e4 }).length, 300);
  // Mudou de monitor: a taxa nova vale depois de a antiga sair da memoria.
  l.maxFps = 90;
  screen(l, 60, { count: 300, from: 3e4 });
  assert.equal(l.divisor, 1);
});

test('GameLoop limitado: 90 quadros e 60 passos de fisica por segundo, com o tempo desde o ultimo desenhado', async (t) => {
  const [{ GameLoop }] = await loadEngine(t, '/engine/core/GameLoop.ts');
  const old = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame, now: performance.now };
  t.after(() => { globalThis.requestAnimationFrame = old.raf; globalThis.cancelAnimationFrame = old.caf; performance.now = old.now; });
  let next = null;
  globalThis.requestAnimationFrame = (f) => { next = f; return 1; };
  globalThis.cancelAnimationFrame = () => { next = null; };
  performance.now = () => 0;
  let ticks = 0;
  const deltas = [];
  const loop = new GameLoop({ maxFps: 90, onFixedUpdate: () => ticks++, onRender: (_alpha, ms) => deltas.push(ms) });
  loop.start();
  const run = (from, to) => { for (let i = from; i < to; i++) next((i * 1000) / 180); };
  run(1, 181);
  ticks = deltas.length = 0;
  run(181, 181 + 1800);
  assert.equal(deltas.length, 900);
  assert.ok(deltas.every((d) => Math.abs(d - 1000 / 90) < 1e-6));
  assert.ok(Math.abs(ticks - 600) <= 1, `${ticks} passos em 10 s`);
  loop.stop();
});
