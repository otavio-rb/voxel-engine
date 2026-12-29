// Dados que vem de fora: o caminho ate os geradores, a espera antes de gerar, e o volume pronto.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera } from 'three';
import { loadEngine } from './helpers.mjs';

const SIZE = 8;
const job = (worldType, x = 0, extra = {}) => ({
  chunkKey: `${x},0,0`, size: SIZE, height: SIZE, startX: x, endX: x + SIZE, startY: 0, endY: SIZE, startZ: 0, endZ: SIZE,
  worldParams: { seed: 1, worldType, terrain: { scale: 1, magnitude: 1, offset: 0, octaves: 1, persistence: 1 } },
  neighbourBorderBlocks: {}, buildMesh: false, ...extra
});
const at = (reply, x, y, z) => reply.chunkData.blocks[(y * SIZE + z) * SIZE + x];
const later = () => new Promise((resolve) => setTimeout(resolve, 5));

/** O chunk worker de verdade, nesta thread, e um pool que fala com ele. */
async function setup(t) {
  const [api, { default: WorkerPool }] = await loadEngine(t, '/engine/chunk-worker.ts', '/engine/world/WorkerPool.ts');
  const workers = [];
  const hadSelf = 'self' in globalThis, before = globalThis.self;
  t.after(() => { if (hadSelf) globalThis.self = before; else delete globalThis.self; });
  const createWorker = () => {
    const scope = { postMessage: (data) => worker.onmessage?.({ data }) };
    globalThis.self = scope;
    api.runChunkWorker();
    const worker = { posted: [], postMessage(data) {
      worker.posted.push(data);
      globalThis.self = scope;
      scope.onmessage({ data });
    }, terminate() {} };
    workers.push(worker);
    return worker;
  };
  const pool = new WorkerPool(1, createWorker);
  const run = (data) => new Promise((resolve, reject) => pool.dispatch(data, resolve, false, (m) => reject(new Error(m))));
  return { api, pool, run, workers };
}

test('dados: chegam aos geradores pelo nome, valem os ultimos, e um worker criado depois tambem recebe', async (t) => {
  const { api, pool, run, workers } = await setup(t);
  api.worldGeneratorRegistry.register({ id: 'dado', generate: (ctx) => ctx.setBlock(0, 0, 0, api.generatorData('id') ?? 1) });
  assert.equal(at(await run(job('dado')), 0, 0, 0), 1);
  pool.setData('id', 5);
  pool.setData('id', 7);
  assert.equal(at(await run(job('dado')), 0, 0, 0), 7);
  pool.addWorker();
  assert.deepEqual(workers[1].posted, [{ type: 'generator-data', name: 'id', data: 7 }]);
  assert.equal(pool.getStats().total, 2);
});

test('espera: o chunk so e gerado depois de `prepare`, e refazer a malha nao espera', async (t) => {
  const { api, pool, run } = await setup(t);
  let arrive, asked = [];
  api.worldGeneratorRegistry.register({
    id: 'rede',
    prepare: ({ startX }) => { asked.push(startX); return new Promise((resolve) => { arrive = resolve; }); },
    generate: (ctx) => ctx.setBlock(ctx.startX, 0, 0, 3)
  });
  let done = null;
  const reply = run(job('rede', 16)).then((r) => { done = r; });
  await later();
  assert.equal(done, null);
  assert.deepEqual([asked, pool.getStats().busy], [[16], 1]);
  arrive();
  await reply;
  assert.equal(at(done, 0, 0, 0), 3);

  await run(job('rede', 16, { existingBlocks: new Int16Array(SIZE ** 3).fill(2) }));
  assert.deepEqual(asked, [16]);
});

test('erro: em `prepare` ou em `generate` ele chega a quem pediu, e o worker segue trabalhando', async (t) => {
  const { api, pool, run } = await setup(t);
  api.worldGeneratorRegistry.register({ id: 'sem-rede', prepare: async () => { throw new Error('sem rede'); }, generate() {} });
  api.worldGeneratorRegistry.register({ id: 'quebrado', generate() { throw new Error('conta errada'); } });
  api.worldGeneratorRegistry.register({ id: 'bom', generate: (ctx) => ctx.setBlock(0, 0, 0, 4) });
  await assert.rejects(run(job('sem-rede')), /sem rede/);
  await assert.rejects(run(job('quebrado')), /conta errada/);
  assert.equal(at(await run(job('bom')), 0, 0, 0), 4);
  assert.deepEqual(pool.getStats(), { total: 1, idle: 1, busy: 0, queued: 0 });
});

test('desistencia: solta o worker na hora, avisa pelo sinal, e o resultado antigo nao volta', async (t) => {
  const { api, pool, run } = await setup(t);
  let signal;
  api.worldGeneratorRegistry.register({ id: 'lento', prepare: (_area, s) => { signal = s; return new Promise(() => {}); }, generate() {} });
  api.worldGeneratorRegistry.register({ id: 'bom', generate: (ctx) => ctx.setBlock(0, 0, 0, 4) });
  const heard = [];
  const ask = (x) => pool.dispatch(job('lento', x), () => heard.push('pronto'), false, () => heard.push('erro'));

  ask(0);
  pool.cancel('8,0,0');
  assert.equal(signal.aborted, false, 'outro chunk');
  pool.cancel('0,0,0');
  assert.equal(signal.aborted, true);
  assert.equal(at(await run(job('bom')), 0, 0, 0), 4);

  ask(0); ask(8);
  pool.clear();
  await later();
  assert.deepEqual([pool.getStats().idle, pool.getStats().queued, heard], [1, 0, []]);
});

test('volume: denso e esparso dao o mesmo mundo, em qualquer canto, com o que fica em volta', async (t) => {
  const { api, run } = await setup(t);
  const size = [11, 7, 5], origin = [-3, 1, 2], side = 4;
  const value = (x, y, z) => (x * 7 + y * 3 + z) % 4;
  const voxels = new Uint8Array(size[0] * size[1] * size[2]), pieces = new Map();
  for (let y = 0; y < size[1]; y++) for (let z = 0; z < size[2]; z++) for (let x = 0; x < size[0]; x++) {
    voxels[(y * size[2] + z) * size[0] + x] = value(x, y, z);
    if (value(x, y, z) === 0) continue;
    const key = api.pieceKey(side, x, y, z);
    if (!pieces.has(key)) pieces.set(key, new Uint8Array(side ** 3));
    pieces.get(key)[((y % side) * side + (z % side)) * side + (x % side)] = value(x, y, z);
  }

  let source = null;
  api.worldGeneratorRegistry.register(api.volumeGenerator({
    id: 'volume', volume: () => source, block: (v, _x, y) => v * 10 + y, outside: (_x, y) => (y === 0 ? 99 : api.AIR)
  }));
  for (source of [{ size, origin, voxels }, { size, origin, side, pieces }]) {
    for (const startX of [-SIZE, 0, SIZE]) {
      const reply = await run(job('volume', startX));
      for (let y = 0; y < SIZE; y++) for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
        const [vx, vy, vz] = [startX + x - origin[0], y - origin[1], z - origin[2]];
        const inside = vx >= 0 && vx < size[0] && vy >= 0 && vy < size[1] && vz >= 0 && vz < size[2];
        const v = inside ? value(vx, vy, vz) : 0;
        assert.equal(at(reply, x, y, z), v ? v * 10 + y : !inside && y === 0 ? 99 : -1, `${startX + x},${y},${z}`);
      }
    }
  }
  source = null;
  assert.equal(at(await run(job('volume')), 3, 0, 3), 99, 'sem volume, so o que fica em volta');
});

test('mira: o voxel no centro da imagem, e um ponto na frente quando nao ha nenhum', async (t) => {
  const [{ raycastFromCamera, pointAhead }, { blockRegistry }] = await loadEngine(t, '/engine/physics/VoxelRaycaster.ts', '/engine/blocks/BlockRegistry.ts');
  blockRegistry.register({ id: 1, name: 'pedra', color: 0xffffff });
  const camera = new PerspectiveCamera();
  camera.position.set(0.5, 0.5, 0.5);
  camera.rotation.y = Math.PI / 2; // olha para -x
  const world = { getBlock: (x, y, z) => (x === -5 && y === 0 && z === 0 ? 1 : -1) };
  const hit = raycastFromCamera(world, camera, 20);
  assert.deepEqual([hit.blockPos.toArray(), hit.faceNormal.toArray().map(Math.round), hit.distance], [[-5, 0, 0], [1, 0, 0], 4.5]);
  assert.equal(raycastFromCamera(world, camera, 2), null);
  assert.deepEqual(pointAhead(camera, 3).toArray().map((v) => Math.round(v * 100) / 100), [-2.5, 0.5, 0.5]);
});
