import test from 'node:test';
import assert from 'node:assert/strict';
import { waterfalls } from './waterfall-helpers.mjs';

// VX: voxels por metro. Os testes que nao dependem do tamanho rodam no menor, que e o mais rapido.
const SMALL = 12, SEEDS = [31337, 7, 4242];
const FULL = 255;

const isRun = (k, id) => id >= k.ids.RUN && id < k.ids.RUN + 8 || id >= k.ids.CHURN && id < k.ids.CHURN + 8 || id === k.ids.SOURCE;

/** Mundo aberto na cachoeira de casa, com a queda acordada como o jogo faz. */
function awake(k, seed, s) {
  const w = k.open(seed, s), f = w.shape.homeFall(), a = k.simulate(w), lips = k.lips(w, f);
  for (const at of lips) a.load(...at, true);
  return { w, f, a, lips };
}

/** Quantas celulas de agua ha na caixa da cachoeira. */
function wet(k, w, f) {
  const b = k.boxOf(w, f);
  let n = 0;
  for (let y = b.y0; y <= b.y1; y++) for (let z = b.z0; z <= b.z1; z++) for (let x = b.x0; x <= b.x1; x++) if (k.ids.isWater(w.at(x, y, z))) n++;
  return n;
}

test('toda semente tem uma cachoeira perto de onde se nasce, e ela e sempre a mesma', async (t) => {
  const k = await waterfalls(t);
  for (const seed of SEEDS) {
    const w = k.open(seed, SMALL), f = w.shape.homeFall(), again = k.open(seed, SMALL).shape.homeFall();
    assert.ok(f, `semente ${seed}`);
    assert.deepEqual([f.x, f.z, f.low, f.high, f.steps], [again.x, again.z, again.low, again.high, again.steps]);
    assert.ok(f.high - f.low >= 5 && f.high - f.low <= 8, `altura ${f.high - f.low}`);
    const spawn = k.findSpawn(seed, SMALL);
    assert.ok(Math.hypot(spawn.x / SMALL - f.x, spawn.z / SMALL - f.z) < 35, 'longe demais do nascimento');
  }
});

test('os chunks da cachoeira saem iguais em qualquer ordem', async (t) => {
  const k = await waterfalls(t);
  const a = k.open(31337, SMALL), b = k.open(31337, SMALL), box = k.boxOf(a, a.shape.homeFall()), keys = [];
  for (let y = box.y0 >> 5; y <= box.y1 >> 5; y++) for (let z = box.z0 >> 5; z <= box.z1 >> 5; z++) for (let x = box.x0 >> 5; x <= box.x1 >> 5; x++) keys.push([x, y, z]);
  for (const c of keys) a.chunk(...c);
  for (const c of [...keys].reverse()) b.chunk(...c);
  for (const c of keys) assert.deepEqual(a.chunk(...c), b.chunk(...c), `chunk ${c}`);
});

test('a agua gerada nao tem buraco, nao fica suspensa e corre rio abaixo', async (t) => {
  const k = await waterfalls(t);
  for (const seed of SEEDS) {
    const w = k.open(seed, SMALL), f = w.shape.homeFall(), b = k.boxOf(w, f);
    let falling = 0, hanging = 0;
    for (let y = b.y0; y <= b.y1; y++) for (let z = b.z0; z <= b.z1; z++) for (let x = b.x0; x <= b.x1; x++) {
      if (!k.ids.isWater(w.at(x, y, z))) continue;
      if (w.at(x, y - 1, z) < 0) hanging++;
      if (w.at(x, y, z) === k.ids.FALL) falling++;
    }
    assert.equal(hanging, 0, `semente ${seed}: agua com ar embaixo`);
    assert.ok(falling > 500, `semente ${seed}: ${falling} celulas de queda`);

    // No meio da lamina, da borda ao poco, so ha agua.
    const [fx, fz] = k.toWorld(f, 0.5 / SMALL, 0), x = Math.floor(fx * SMALL), z = Math.floor(fz * SMALL);
    for (let y = Math.floor(f.low * SMALL); y < Math.floor(f.high * SMALL); y++) assert.ok(k.ids.isWater(w.at(x, y, z)), `semente ${seed}: falha na lamina em y=${y}`);

    // Rio abaixo: no riacho de cima, a media dos rumos aponta para a borda.
    let along = 0, cells = 0;
    for (let u = -5; u < -0.3; u += 1 / SMALL) for (let v = -1.5; v < 1.5; v += 1 / SMALL) {
      const [px, pz] = k.toWorld(f, u, v), id = w.at(Math.floor(px * SMALL), Math.ceil(f.high * SMALL) - 1, Math.floor(pz * SMALL));
      if (id < k.ids.RUN || id >= k.ids.RUN + 8) continue;
      const a = (id - k.ids.RUN) * Math.PI / 4;
      along += Math.cos(a) * f.fx + Math.sin(a) * f.fz;
      cells++;
    }
    assert.ok(cells > 50 && along / cells > 0.6, `semente ${seed}: rumo medio ${along / cells} em ${cells}`);
  }
});

test('correndo por muito tempo, o volume fica igual e nada transborda', async (t) => {
  const k = await waterfalls(t), { w, f, a } = awake(k, 31337, SMALL);
  a.step(150);
  const settled = wet(k, w, f), air = a.sim.airborne;
  assert.ok(air > 1000 * FULL, 'a queda precisa estar caindo');
  let most = 0, least = Infinity;
  for (let i = 0; i < 25; i++) { a.step(60); most = Math.max(most, a.sim.airborne); least = Math.min(least, a.sim.airborne); }
  assert.ok(most < air * 1.15 && least > air * 0.85, `no ar: ${least / FULL} a ${most / FULL}, era ${air / FULL}`);
  assert.equal(a.sim.pooled, 0, 'agua empocada fora do leito');
  assert.ok(Math.abs(wet(k, w, f) - settled) < settled * 0.02, 'a agua do lugar cresceu ou sumiu');
  assert.ok(a.sim.brickCount < 400, `${a.sim.brickCount} bricks acordados`);
});

test('dorme cheia, sai da memoria e acorda ja caindo', async (t) => {
  const k = await waterfalls(t), { w, f, a, lips } = awake(k, 7, SMALL);
  a.step(150);
  const before = wet(k, w, f);
  for (const at of lips) a.sim.pour(...at, false);
  a.step(300);
  assert.equal(a.sim.activeCount, 0, 'ainda ha brick acordado');
  assert.equal(a.sim.brickCount, 0, 'ainda ha brick na memoria');
  assert.ok(Math.abs(wet(k, w, f) - before) < before * 0.05, `dormindo: ${wet(k, w, f)}, era ${before}`);
  for (const at of lips) a.load(...at, true);
  a.step(1);
  assert.ok(wet(k, w, f) > before * 0.95, 'acordou vazia');
  a.step(100);
  assert.ok(a.sim.airborne > 1000 * FULL, 'nao voltou a cair');
  assert.equal(a.sim.pooled, 0);
});

test('a queda comeca mesmo que o chunk de baixo demore muito a carregar', async (t) => {
  const k = await waterfalls(t), { a, lips } = awake(k, 31337, SMALL);
  a.gate.open = false;
  a.step(300);
  for (const at of lips) assert.ok(a.sim.has(...at), 'a borda foi esquecida enquanto esperava');
  a.gate.open = true;
  a.step(120);
  assert.ok(a.sim.airborne > 1000 * FULL, 'nao comecou a cair');
  assert.equal(a.sim.pooled, 0);
});

for (const seed of [7, 4242, 1001, 90210, 31337, 55, 77, 12]) test(`semente ${seed}: tampar o riacho apaga a queda, e abrir traz ela de volta`, async (t) => {
  const k = await waterfalls(t), { w, f, a } = awake(k, seed, SMALL), top = Math.ceil(f.high * SMALL), saved = [];
  a.step(120);
  const flowing = a.sim.airborne, width = () => {
    let n = 0;
    for (let v = -2; v < 2; v += 1 / SMALL) {
      let pours = false;
      for (let u = -0.2; u < 0.4 && !pours; u += 0.5 / SMALL) { const [px, pz] = k.toWorld(f, u, v); pours = w.at(Math.floor(px * SMALL), top - 1, Math.floor(pz * SMALL)) === k.ids.LIP; }
      if (pours) n++;
    }
    return n;
  };
  const whole = width();
  // Um muro atravessado no riacho de cima, do leito ate acima da agua.
  for (let u = -1.6; u < -1.3; u += 0.5 / SMALL) for (let v = -2.2; v < 2.2; v += 0.5 / SMALL) {
    const [px, pz] = k.toWorld(f, u, v), x = Math.floor(px * SMALL), z = Math.floor(pz * SMALL);
    for (let y = top - 8; y < top + 3; y++) if (!saved.some(c => c[0] === x && c[1] === y && c[2] === z)) { saved.push([x, y, z, w.at(x, y, z)]); }
  }
  for (const [x, y, z, id] of saved) if (id < 0 || k.ids.isWater(id)) a.edit(x, y, z, 1);
  a.step(500);
  assert.ok(a.sim.airborne < flowing * 0.02, `ainda caem ${a.sim.airborne / FULL} de ${flowing / FULL}`);
  for (const [x, y, z, id] of saved) if (id < 0 || k.ids.isWater(id)) a.edit(x, y, z, -1);
  a.step(500);
  // A queda refeita pulsa, entao vale a media.
  let back = 0;
  for (let n = 0; n < 20; n++) { a.step(10); back += a.sim.airborne / 20; }
  // Volta na largura toda. A lamina refeita pela corrente tem um voxel de espessura; a gerada, dois.
  assert.ok(whole > 10 && width() >= whole * 0.9, `largura ${width()}, era ${whole}`);
  assert.ok(back > flowing * 0.3, `voltaram ${back / FULL} de ${flowing / FULL}`);
});

test('cavar a beira do poco e o leito nao inunda o vale', async (t) => {
  const k = await waterfalls(t), { w, f, a } = awake(k, 31337, SMALL);
  a.step(100);
  const before = wet(k, w, f), y0 = Math.floor(f.low * SMALL);
  // Um buraco de um metro na margem, abaixo do nivel da agua.
  for (let u = 1.5; u < 2.5; u += 0.5 / SMALL) for (let v = 2.2; v < 4.4; v += 0.5 / SMALL) {
    const [px, pz] = k.toWorld(f, u, v), x = Math.floor(px * SMALL), z = Math.floor(pz * SMALL);
    for (let y = y0 - 6; y < y0 + 8; y++) if (w.at(x, y, z) >= 0 && !k.ids.isWater(w.at(x, y, z))) a.edit(x, y, z, -1);
  }
  a.step(400);
  const mid = a.sim.volume, dug = wet(k, w, f);
  a.step(500);
  assert.ok(dug < before * 1.5, `de ${before} para ${dug} celulas`);
  assert.ok(wet(k, w, f) < dug * 1.05 + 200, `ainda cresce: ${dug} para ${wet(k, w, f)}`);
  assert.ok(a.sim.volume < mid * 1.1 + 200 * FULL, 'o volume simulado nao para de crescer');
  assert.ok(a.sim.brickCount < 900, `${a.sim.brickCount} bricks`);
});
