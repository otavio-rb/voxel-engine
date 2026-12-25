import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine, random } from './helpers.mjs';

const STONE = 1, WATER = 2, LAVA = 3, SPRING = 4, BASALT = 5;

/** Um mundo de mentira: responde aos pedidos da simulacao como a thread do mundo responde. */
async function setup(t, solid, { waterAt = () => 0 } = {}) {
  const [{ FluidVolume, brickKey }, { blockRegistry }] = await loadEngine(t,
    '/engine/physics/FluidVolume.ts', '/engine/blocks/BlockRegistry.ts');
  blockRegistry.register({ id: STONE, name: 'pedra', color: 0x888888 });
  blockRegistry.register({ id: BASALT, name: 'basalto', color: 0x222222 });
  blockRegistry.register({
    id: WATER, name: 'agua', color: 0x3388cc, solid: false, opaque: false, fluid: true,
    fluidConfig: { viscosity: 1, reactions: { [LAVA]: { resultBlockId: BASALT, otherResultBlockId: -1 } } }
  });
  blockRegistry.register({
    id: LAVA, name: 'lava', color: 0xff4400, solid: false, fluid: true,
    fluidConfig: { viscosity: 3, reactions: { [WATER]: { resultBlockId: BASALT, otherResultBlockId: -1 } } }
  });
  blockRegistry.register({
    id: SPRING, name: 'nascente', color: 0x4ba3e3, fluidConfig: { isSpring: true, emitsFluidId: WATER }
  });

  const sim = new FluidVolume();
  const load = (bx, by, bz, wake = false) => {
    const ids = new Int16Array(512), levels = new Uint8Array(512);
    for (let y = 0; y < 8; y++) for (let z = 0; z < 8; z++) for (let x = 0; x < 8; x++) {
      const at = [bx * 8 + x, by * 8 + y, bz * 8 + z];
      const i = (y * 8 + z) * 8 + x;
      const level = waterAt(...at);
      const block = solid(...at);
      ids[i] = level > 0 ? WATER : block === true ? STONE : block || -1;
      levels[i] = level;
    }
    sim.load(bx, by, bz, ids, levels, wake);
  };
  const run = (steps, { serve = () => true } = {}) => {
    for (let n = 0; n < steps; n++) {
      sim.step();
      const need = sim.takeRequests();
      for (let i = 0; i < need.length; i += 3) {
        const at = need.slice(i, i + 3);
        if (serve(...at)) load(...at);
      }
      if (sim.activeCount === 0) return n;
    }
    return steps;
  };
  return { sim, load, run, brickKey };
}

const box = (r) => (x, y, z) => y < 0 || Math.abs(x) > r || Math.abs(z) > r;

test('volume: um bloco de agua que cai e se espalha nao ganha nem perde nada', async (t) => {
  const { sim, load, run } = await setup(t, box(12));
  load(0, 2, 0);
  for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) for (let y = 16; y < 24; y++) sim.edit(x, y, z, WATER, 255);
  assert.equal(sim.volume, 512 * 255);
  for (let n = 0; n < 40; n++) {
    run(10);
    assert.equal(sim.volume, 512 * 255, `passo ${n * 10}`);
  }
  const steps = run(4000);
  assert.ok(steps < 4000, 'a agua parada dorme');
  assert.equal(sim.volume, 512 * 255);
  // Nivelou: 512 celulas cheias numa caixa de 25 x 25 nao passam da primeira camada.
  for (let x = -12; x <= 12; x++) for (let z = -12; z <= 12; z++) assert.ok(sim.levelAt(x, 1, z) <= 0);
});

test('volume: terreno aleatorio, com agua entrando em varios pontos', async (t) => {
  const rnd = random(5);
  const holes = new Set(Array.from({ length: 4000 }, () =>
    [Math.floor(rnd() * 40) - 20, Math.floor(rnd() * 24), Math.floor(rnd() * 40) - 20].join()));
  const { sim, load, run } = await setup(t, (x, y, z) => box(20)(x, y, z) || holes.has([x, y, z].join()));
  let put = 0;
  for (let n = 0; n < 60; n++) {
    const [x, y, z] = [Math.floor(rnd() * 30) - 15, 24 + Math.floor(rnd() * 8), Math.floor(rnd() * 30) - 15];
    if (!sim.has(x >> 3, y >> 3, z >> 3)) load(x >> 3, y >> 3, z >> 3);
    put += 200 - sim.levelAt(x, y, z);
    sim.edit(x, y, z, WATER, 200);
    run(5);
    assert.equal(sim.volume, put);
  }
  run(3000);
  assert.equal(sim.volume, put);
});

test('lago parado dorme, e mexer na beira nao acorda o lago inteiro', async (t) => {
  const { sim, load, run } = await setup(t, (x, y, z) => y < 0, { waterAt: (x, y) => y >= 0 && y < 6 ? 255 : 0 });
  load(0, 0, 0, true);
  assert.ok(run(200) < 200, 'dorme');
  assert.ok(sim.brickCount < 30, `${sim.brickCount} bricks carregados por um que acordou`);
});

test('tirar a parede acorda a agua que dormia, no brick do lado', async (t) => {
  const { sim, load, run } = await setup(t,
    (x, y, z) => y < 0 || x === 8 || x < 0 || z < 0 || z > 7 || x > 30,
    { waterAt: (x, y, z) => y >= 0 && y < 6 && x >= 0 && x < 8 && z >= 0 && z <= 7 ? 255 : 0 });
  load(0, 0, 0, true);
  load(1, 0, 0);
  assert.ok(run(300) < 300);
  const before = sim.volume;
  assert.equal(sim.levelAt(9, 0, 3), 0);
  for (let y = 0; y < 6; y++) sim.edit(8, y, 3, -1, 0);
  run(2000);
  assert.ok(sim.levelAt(20, 0, 3) > 0, 'a agua atravessou');
  assert.equal(sim.volume, before);
  assert.equal(sim.activeCount, 0);
});

test('brick que falta segura a agua, e ela segue quando ele chega', async (t) => {
  const { sim, load, run } = await setup(t, (x, y, z) => y < 0 || x < 0 || z < 0 || z > 7 || x > 15);
  load(0, 0, 0);
  for (let i = 0; i < 64; i++) for (let y = 0; y < 4; y++) sim.edit(i & 7, y, i >> 3, WATER, 255);
  const serve = (bx) => bx !== 1;
  assert.ok(run(300, { serve }) < 300);
  assert.equal(sim.volume, 256 * 255);
  assert.equal(sim.levelAt(8, 0, 0), -1);
  load(1, 0, 0);
  run(1000);
  assert.ok(sim.levelAt(12, 0, 4) > 0);
  assert.equal(sim.volume, 256 * 255);
});

test('soltar um brick e recebe-lo de volta do mundo nao duplica agua', async (t) => {
  const { sim, load, run } = await setup(t, box(6));
  load(0, 0, 0);
  sim.edit(3, 5, 3, WATER, 255);
  run(400);
  assert.ok(sim.takeChanges());
  let dropped = [];
  for (let n = 0; n < 200 && sim.brickCount > 0; n++) dropped = dropped.concat(sim.dropSleeping());
  assert.equal(sim.brickCount, 0);
  assert.ok(dropped.length > 0);
});

test('nascente enche a bacia, conta o que criou, e para quando enche', async (t) => {
  const { sim, load, run } = await setup(t, (x, y, z) =>
    x === 3 && y === 6 && z === 3 ? SPRING : y < 0 || y > 6 || x < 0 || x > 7 || z < 0 || z > 7);
  load(0, 0, 0);
  const steps = run(20000);
  assert.ok(steps < 20000, 'dorme cheia');
  assert.equal(sim.volume, sim.emitted);
  assert.equal(sim.levelAt(0, 0, 0), 255);
});

test('agua e lava viram basalto, e o que sumiu esta contado', async (t) => {
  const { sim, load, run } = await setup(t, box(5));
  load(0, 0, 0);
  for (let x = 0; x < 3; x++) sim.edit(x, 0, 0, LAVA, 255);
  for (let x = 0; x < 3; x++) sim.edit(x, 4, 0, WATER, 255);
  const start = sim.volume;
  const consumed = sim.consumed;
  run(500);
  let basalt = 0;
  for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) if (sim.idAt(x, 0, z) === BASALT) basalt++;
  assert.ok(basalt > 0);
  assert.ok(sim.takeReactions().length > 0);
  assert.equal(sim.volume, start - (sim.consumed - consumed));
});

test('lava anda mais devagar que agua', async (t) => {
  const reach = async (id) => {
    const { sim, load, run } = await setup(t, (x, y, z) => y < 0 || z !== 0);
    load(0, 0, 0);
    for (let y = 0; y < 8; y++) sim.edit(0, y, 0, id, 255);
    run(6);
    let far = 0;
    for (let x = 0; x < 40; x++) if (sim.levelAt(x, 0, 0) > 0) far = x;
    return far;
  };
  assert.ok(await reach(WATER) > await reach(LAVA));
});

test('takeChanges devolve o estado inteiro de cada brick mudado', async (t) => {
  const { sim, load } = await setup(t, box(6));
  load(0, 0, 0);
  sim.edit(3, 5, 3, WATER, 255);
  assert.equal(sim.takeChanges(), null, 'edicao o mundo ja conhece');
  sim.step();
  const { at, ids, levels } = sim.takeChanges();
  assert.deepEqual([...at], [0, 0, 0]);
  let sum = 0;
  for (let i = 0; i < 512; i++) if (ids[i] === WATER) sum += levels[i];
  assert.equal(sum, 255);
});
