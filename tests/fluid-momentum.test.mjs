import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine, random } from './helpers.mjs';

const STONE = 1, WATER = 2, STEM = 3, V = 25, STEPS = 25;

/** Um mundo de mentira, com a resposta aos pedidos atrasada como a da thread do mundo. */
async function setup(t, solid, water, delay = 2) {
  const [{ FluidVolume }, { blockRegistry }] = await loadEngine(t, '/engine/physics/FluidVolume.ts', '/engine/blocks/BlockRegistry.ts');
  blockRegistry.register({ id: STONE, name: 'pedra', color: 1 });
  blockRegistry.register({ id: WATER, name: 'agua', color: 1, solid: false, opaque: false, fluid: true, fluidConfig: { viscosity: 1 } });
  blockRegistry.register({ id: STEM, name: 'haste', color: 1, solid: false, opaque: false, sway: 'plant' });
  const sim = new FluidVolume();
  sim.enableMomentum(V, STEPS);
  const load = (bx, by, bz, wake = false) => {
    const ids = new Int16Array(512), levels = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {
      const at = [bx * 8 + (i & 7), by * 8 + (i >> 6), bz * 8 + ((i >> 3) & 7)], wet = water(...at);
      const hard = solid(...at);
      ids[i] = wet ? WATER : typeof hard === 'number' ? hard : hard ? STONE : -1;
      levels[i] = wet ? 255 : 0;
    }
    sim.load(bx, by, bz, ids, levels, wake);
  };
  const late = [];
  let n = 0;
  const step = (span = 1) => {
    while (late.length && late[0][0] <= n) { const [, ...at] = late.shift(); if (!sim.has(...at)) load(...at); }
    sim.step(span);
    const need = sim.takeRequests();
    for (let i = 0; i < need.length; i += 3) late.push([n + delay, ...need.slice(i, i + 3)]);
    sim.takeChanges();
    n++;
  };
  const loadBox = (a, b, wake) => { for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) load(x, y, z, wake); };
  return { sim, step, loadBox };
}

/** Tanque de 2 x 1 x 1 m aberto para um canal seco. */
const channel = (x, y, z) => y < 0 || z < 0 || z > 24 || x < -50 || x > 120;
const tank = (x, y, z) => !channel(x, y, z) && x < 0 && y < 25;

test('um tanque aberto corre como agua: 4 m em menos de 2 s, sem perder volume', async (t) => {
  const { sim, step, loadBox } = await setup(t, channel, tank);
  loadBox([-7, 0, 0], [-1, 3, 3], true);
  const before = sim.volume;
  let reached = 0;
  for (let n = 1; n <= 2 * STEPS && !reached; n++) {
    step();
    for (let z = 0; z < 25; z++) for (let y = 0; y < 3; y++) if (sim.levelAt(4 * V, y, z) > 0) reached = n / STEPS;
  }
  assert.ok(reached > 0.7 && reached < 2, `chegou em ${reached} s`);
  assert.equal(sim.volume, before);
});

test('vasos comunicantes nivelam, e a agua dorme', async (t) => {
  const inside = (x, y, z) => z >= 0 && z < 13 && y >= 0 && ((x >= 0 && x < 13) || (x >= 20 && x < 33) || (x >= 13 && x < 20 && y < 8));
  const { sim, step, loadBox } = await setup(t, (...p) => !inside(...p), (x, y, z) => inside(x, y, z) && x < 13 && y < 50);
  loadBox([0, 0, 0], [4, 7, 1], true);
  const before = sim.volume;
  for (let n = 0; n < 60 * STEPS && sim.activeCount > 0; n++) step();
  assert.equal(sim.activeCount, 0, 'ainda se mexe depois de um minuto');
  assert.equal(sim.volume, before);
  const top = (x) => { let h = 0; for (let y = 0; y < 60; y++) if (sim.levelAt(x, y, 6) > 0) h = y + 1; return h; };
  assert.ok(Math.abs(top(5) - top(26)) <= 2, `${top(5)} e ${top(26)}`);
});

test('parede de um voxel segura a agua, e nenhuma porcao entra em pedra', async (t) => {
  const rnd = random(9), rocks = new Set(Array.from({ length: 300 }, () => `${1 + Math.floor(rnd() * 28)},${Math.floor(rnd() * 12)},${Math.floor(rnd() * 16)}`));
  const solid = (x, y, z) => y < 0 || z < 0 || z > 15 || x < 0 || x === 31 || rocks.has(`${x},${y},${z}`);
  const { sim, step, loadBox } = await setup(t, solid, (x, y, z) => !solid(x, y, z) && x < 10 && y < 30);
  loadBox([0, 0, 0], [4, 4, 1], true);
  const before = sim.volume;
  for (let n = 0; n < 10 * STEPS; n++) {
    step();
    if (n % 10) continue;
    for (let y = 0; y < 40; y++) for (let z = 0; z < 16; z++) {
      assert.equal(sim.idAt(31, y, z), STONE);
      if (y < 30) assert.ok(sim.levelAt(33, y, z) <= 0, 'atravessou a parede');
    }
  }
  for (const r of rocks) assert.equal(sim.idAt(...r.split(',').map(Number)), STONE);
  assert.equal(sim.volume, before);
});

test('um metro cubico cai com a gravidade certa', async (t) => {
  const { sim, step, loadBox } = await setup(t, (x, y) => y < 0, (x, y, z) => x >= 0 && x < 16 && z >= 0 && z < 16 && y >= 80 && y < 96);
  loadBox([0, 10, 0], [1, 11, 1], true);
  let first = 0;
  for (let n = 1; n < 60 && !first; n++) {
    step();
    for (let x = 0; x < 16 && !first; x++) for (let z = 0; z < 16; z++) if (sim.levelAt(x, 1, z) > 0) { first = n / STEPS; break; }
  }
  const right = Math.sqrt(2 * (79 / V) / 9.8);
  assert.ok(Math.abs(first - right) < 0.15, `${first} s, devia ser ${right.toFixed(2)}`);
});

test('agua demais de uma vez nao fica em pe nem pendurada', async (t) => {
  const hill = (x, z) => Math.floor(7.5 * Math.sin(x / 42) + 6 * Math.cos(z / 32));
  const { sim, step, loadBox } = await setup(t, (x, y, z) => y < hill(x, z), (x, y, z) => (x + 0.5) ** 2 + (y - 64.5) ** 2 + (z + 0.5) ** 2 < 625);
  loadBox([-4, 4, -4], [3, 11, 3], true);
  const before = sim.volume;
  for (let n = 0; n < 2.5 * STEPS; n++) step();
  let hanging = 0;
  for (const { bx, by, bz, levels } of sim.bricks.values()) for (let i = 0; i < 512; i++) {
    if (levels[i] === 0) continue;
    const x = bx * 8 + (i & 7), y = by * 8 + (i >> 6), z = bz * 8 + ((i >> 3) & 7);
    if ([1, 2, 3].every((d) => sim.idAt(x, y - d, z) < 0)) hanging++;
  }
  assert.ok(hanging < 50, `${hanging} voxels no ar`);
  assert.equal(sim.volume, before);
});

test('atrasada, a agua anda mais por passo: nem camera lenta, nem volume perdido', async (t) => {
  const reached = [];
  for (const span of [1, 2, 3]) {
    const { sim, step, loadBox } = await setup(t, channel, tank);
    loadBox([-7, 0, 0], [-1, 3, 3], true);
    const before = sim.volume;
    let at = 0;
    for (let n = span; n <= 3 * STEPS && !at; n += span) {
      step(span);
      for (let z = 0; z < 25; z++) for (let y = 0; y < 3; y++) if (sim.levelAt(4 * V, y, z) > 0) at = n / STEPS;
    }
    reached.push(at);
    assert.equal(sim.volume, before);
  }
  assert.ok(reached.every((s) => s > 0 && Math.abs(s - reached[0]) < 0.6), `chegou em ${reached} s`);
});

test('a agua que leva o pe de uma planta leva o resto dela', async (t) => {
  const flower = (x, y, z) => (x === 20 && z === 12 && y >= 0 && y < 9) || (y === 8 && Math.abs(x - 20) + Math.abs(z - 12) === 1);
  const { sim, step, loadBox } = await setup(t, (...p) => channel(...p) || (flower(...p) && STEM), tank);
  loadBox([-7, 0, 0], [-1, 3, 3], true);
  for (let n = 0; n < 2 * STEPS; n++) step();
  let left = 0;
  for (let x = 18; x < 23; x++) for (let z = 10; z < 15; z++) for (let y = 0; y < 10; y++) if (sim.idAt(x, y, z) === STEM) left++;
  assert.equal(left, 0);
});

test('poca rasa e mansa nao arranca o capim', async (t) => {
  const blade = (x, y, z) => x % 3 === 0 && z % 3 === 0 && y >= 0 && y < 5, wall = (x, y, z) => y < 0 || x < 0 || z < 0 || x > 23 || z > 23;
  const { sim, step, loadBox } = await setup(t, (...p) => wall(...p) || (blade(...p) && STEM), (x, y, z) => !wall(x, y, z) && !blade(x, y, z) && y < 2 && x < 12);
  loadBox([0, 0, 0], [2, 0, 2], true);
  for (let n = 0; n < 4 * STEPS; n++) step();
  let left = 0, wet = 0;
  for (let x = 0; x < 24; x++) for (let z = 0; z < 24; z++) { if (sim.idAt(x, 0, z) === STEM) left++; else if (x > 14 && sim.levelAt(x, 0, z) > 0) wet++; }
  assert.equal(left, 64);
  assert.ok(wet > 20, `so ${wet} voxels molhados do outro lado`);
});
