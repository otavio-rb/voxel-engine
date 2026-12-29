// Onde o jogador nasce: chao solido e seco, corpo inteiro livre, e o mesmo lugar em toda carga.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera } from 'three';
import { loadEngine } from './helpers.mjs';

const AIR = -1, ROCK = 1, WATER = 2, SIZE = 16;
const key = (x, y, z) => [x, y, z].map((v) => Math.floor(v / SIZE)).join();

/** O mundo e o jogador de verdade, sem GPU nem workers. Os chunks chegam quando o teste manda. */
async function setup(t) {
  const [{ EngineContext }, { default: ProceduralWorld }, { default: Player }, { blockRegistry }] = await loadEngine(t,
    '/engine/runtime/EngineRuntime.ts', '/engine/world/ProceduralWorld.ts', '/engine/player/Player.ts', '/engine/blocks/BlockRegistry.ts');
  blockRegistry.register({ id: ROCK, name: 'rocha', color: 0 });
  blockRegistry.register({ id: WATER, name: 'agua', color: 0, solid: false, fluid: true });

  return (block, { scale = 1, spawn = { x: 0, y: 40, z: 0 }, arrived = () => true } = {}) => {
    const loaded = { has: (k) => arrived(...k.split(',').map(Number)) };
    const world = Object.create(ProceduralWorld.prototype);
    const mid = [spawn.x, spawn.y, spawn.z].map((v) => Math.floor(v / SIZE));
    for (const [name, value] of Object.entries({
      chunkSize: SIZE, failedChunks: new Set(), activeDimension: null, voxelsPerBlock: scale, setDebugMode() {}, setUnderwater() {},
      store: { loaded, keyForBlock: key, getBlock: (x, y, z) => loaded.has(key(x, y, z)) ? block(x, y, z) : AIR },
      isDesiredAt: (x, y, z) => Math.hypot(x - mid[0], z - mid[2]) <= 12 * scale && Math.abs(y - mid[1]) <= 12 * scale
    })) Object.defineProperty(world, name, { value, writable: true });

    const player = new Player({ camera: new PerspectiveCamera(), world, mode: 'debug', voxelsPerBlock: scale });
    const ctx = Object.create(EngineContext.prototype);
    Object.assign(ctx, { world, player, spawnPoint: spawn });
    ctx.teleportToSpawn();
    const settle = (ticks = 600) => {
      for (let i = 0; i < ticks; i++) ctx.settleSpawn();
      const { x, y, z } = player.body.position;
      return { x, z, feet: Math.round((y - player.body.eyeHeight) * 1000) / 1000 };
    };
    const free = () => !player.body.checkCollisionAt(player.body.position, world);
    return { settle, free };
  };
}

test('nascer: dentro de um morro, sobe ate a superficie', async (t) => {
  const place = await setup(t);
  const { settle, free } = place((x, y) => y <= 70 ? ROCK : AIR);
  assert.deepEqual(settle(), { x: 0.5, z: 0.5, feet: 71 });
  assert.ok(free(), 'corpo livre');
});

test('nascer: uma fresta menor que o corpo nao serve', async (t) => {
  const place = await setup(t);
  // Uma fresta de um bloco logo acima do inicio da busca, e outra na altura dele.
  for (const gap of [48, 52]) {
    const { settle, free } = place((x, y) => y <= 70 && y !== gap ? ROCK : AIR);
    assert.equal(settle().feet, 71, `fresta em ${gap}`);
    assert.ok(free(), 'corpo livre');
  }
});

test('nascer: numa caverna alta, fica no chao dela', async (t) => {
  const place = await setup(t);
  const { settle, free } = place((x, y) => y < 30 || y > 60 ? ROCK : AIR);
  assert.equal(settle().feet, 30);
  assert.ok(free());
});

test('nascer: desvia da agua', async (t) => {
  const place = await setup(t);
  const { settle, free } = place((x, y) => y <= 30 ? ROCK : y <= 36 && x < 5 ? WATER : AIR);
  const at = settle();
  assert.ok(at.x > 5 && at.feet === 31, JSON.stringify(at));
  assert.ok(free());
});

test('nascer: com voxels pequenos, o corpo inteiro cabe numa encosta', async (t) => {
  const place = await setup(t);
  const { settle, free } = place((x, y) => y <= 300 + x ? ROCK : AIR, { scale: 8, spawn: { x: 0, y: 320, z: 0 } });
  const at = settle();
  assert.equal(at.x, 0.5);
  assert.ok(at.feet > 300 && at.feet < 305, JSON.stringify(at));
  assert.ok(free(), 'corpo livre');
});

test('nascer: a ordem em que os chunks chegam nao muda o lugar', async (t) => {
  const place = await setup(t);
  const hill = (x, y) => y <= 52 + (x > 8 ? 4 : 0) ? ROCK : AIR;
  const expected = place(hill).settle();
  // Primeiro os vizinhos; depois a coluna do ponto de baixo para cima; por fim tudo.
  let step = 0;
  const late = place(hill, { arrived: (x, y, z) => step === 2 || (x !== 0 || z !== 0 ? true : step === 1 && y < 3) });
  late.settle(20); step = 1;
  late.settle(20); step = 2;
  assert.deepEqual(late.settle(), expected);
});

test('nascer: o ponto exato espera a propria coluna, e um chunk que nunca chega nao prende ninguem', async (t) => {
  const place = await setup(t);
  const flat = (x, y) => y <= 30 ? ROCK : AIR;
  let here = false;
  const exact = place(flat, { spawn: { x: 3, y: 40, z: 3, exact: true }, arrived: (x, y, z) => here || x !== 0 || z !== 0 });
  assert.deepEqual([exact.settle(2000).x, exact.settle(1).z], [3.5, 3.5]);
  here = true;
  assert.deepEqual(exact.settle(), { x: 3.5, z: 3.5, feet: 31 });
  const never = place(flat, { arrived: (x, y, z) => x !== 0 || z !== 0 });
  assert.equal(never.settle(2000).feet, 31);
});
