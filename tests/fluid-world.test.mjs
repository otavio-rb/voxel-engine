import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine, random } from './helpers.mjs';

const S = 32, STONE = 1, WATER = 2;

/**
 * O lado do mundo e o worker de verdade, ligados por um canal com atraso aleatorio. O worker e a
 * mesma funcao que roda no navegador; so o relogio e o canal sao de mentira.
 */
async function setup(t, seed, block, scale = 1) {
  const [{ ChunkStore }, { VolumeFluids }, { runFluidWorker }, { blockRegistry }] = await loadEngine(t,
    '/engine/world/ChunkStore.ts', '/engine/world/VolumeFluids.ts', '/engine/runtime/FluidRuntime.ts',
    '/engine/blocks/BlockRegistry.ts');
  blockRegistry.register({ id: STONE, name: 'pedra', color: 0x888888 });
  blockRegistry.register({
    id: WATER, name: 'agua', color: 0x3388cc, solid: false, opaque: false, fluid: true, fluidConfig: { viscosity: 1 }
  });

  const rnd = random(seed);
  let now = 0;
  const toWorker = [], toWorld = [];
  const send = (queue, data) => {
    const after = queue.length ? queue[queue.length - 1].at : 0;
    queue.push({ at: Math.max(after, now + Math.floor(rnd() * 5)), data: structuredClone(data) });
  };
  const oldInterval = globalThis.setInterval;
  let workerTick;
  const scope = { postMessage: (m) => send(toWorld, m) };
  // Fica: o worker chama `self.postMessage` a cada passo.
  globalThis.self = scope;
  globalThis.setInterval = (fn) => { workerTick = fn; return 0; };
  try { runFluidWorker(); } finally { globalThis.setInterval = oldInterval; }
  const worker = { postMessage: (m) => send(toWorker, m) };

  const store = new ChunkStore(S, true, true);
  const seen = [];
  const renderer = { voxelChanged: (...a) => seen.push(a), rebuild() {}, editsDone() {} };
  const fluids = new VolumeFluids(store, renderer, () => worker, scale);

  const addChunk = (cx, cy, cz) => {
    const [startX, startY, startZ] = [cx * S, cy * S, cz * S];
    const blocks = new Int16Array(S ** 3);
    let i = 0;
    for (let y = 0; y < S; y++) for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) {
      blocks[i++] = block(startX + x, startY + y, startZ + z);
    }
    const chunk = store.adopt({
      chunkKey: store.chunkKey(startX, startY, startZ),
      chunkData: { blocks, waterLevels: new Uint8Array(S ** 3), startX, startY, startZ },
      borders: {}
    });
    fluids.chunkArrived(chunk);
    return chunk;
  };
  const removeChunk = (cx, cy, cz) => {
    const chunk = store.loaded.get(store.chunkKey(cx * S, cy * S, cz * S));
    fluids.chunkRemoved(chunk);
    store.remove(chunk);
    return chunk;
  };
  const edit = (x, y, z, id) => {
    const chunk = store.loaded.get(store.keyForBlock(x, y, z));
    const { startX, startY, startZ } = chunk.data;
    store.write(chunk, x - startX, y - startY, z - startZ, id, id === WATER ? 255 : 0);
    fluids.voxelEdited(x, y, z);
  };
  const tick = () => {
    now++;
    while (toWorker.length && toWorker[0].at <= now) scope.onmessage({ data: toWorker.shift().data });
    if (now % 3 === 0) workerTick();
    while (toWorld.length && toWorld[0].at <= now) worker.onmessage({ data: toWorld.shift().data });
    fluids.update();
  };
  const levels = () => {
    let sum = 0;
    for (const { data } of store.loaded.values()) for (let i = 0; i < data.blocks.length; i++) {
      assert.equal(data.blocks[i] === WATER, data.waterLevels[i] > 0, 'id e nivel concordam');
      sum += data.waterLevels[i];
    }
    return sum;
  };
  // Com velocidade, a agua que quase parou so vai aos voxels uma vez por segundo.
  const calm = scale > 1 ? 240 : 60;
  const settle = (limit = 6000) => {
    let quiet = 0;
    for (let n = 0; n < limit && quiet < calm; n++) {
      const before = seen.length;
      tick();
      quiet = toWorker.length + toWorld.length === 0 && seen.length === before ? quiet + 1 : 0;
    }
    assert.ok(quiet >= calm, 'a agua parou');
  };
  return { store, fluids, addChunk, removeChunk, edit, tick, levels, settle, rnd };
}

const bowl = (x, y, z) => y < 4 || x < 2 || z < 2 || x > 61 || z > 29 ? STONE : -1;

for (const scale of [1, 12, 25]) test(`o mundo e a simulacao, com atraso entre eles, conservam o volume, a ${scale} voxels por metro`, async (t) => {
  const { addChunk, edit, levels, settle, tick } = await setup(t, 1, bowl, scale);
  addChunk(0, 0, 0);
  addChunk(1, 0, 0);
  for (let x = 25; x < 37; x++) for (let z = 10; z < 20; z++) for (let y = 15; y < 22; y++) edit(x, y, z, WATER);
  const total = levels();
  assert.equal(total, 12 * 10 * 7 * 255);
  for (let n = 0; n < 30; n++) { tick(); }
  settle();
  assert.equal(levels(), total);
});

for (const scale of [1, 25]) test(`editar solidos no meio da agua em movimento: o que foi posto fica, e ninguem inventa agua, a ${scale}`, async (t) => {
  const { store, addChunk, edit, levels, settle, tick, rnd } = await setup(t, 2, bowl, scale);
  addChunk(0, 0, 0);
  addChunk(1, 0, 0);
  let expected = 0;
  const placed = new Map();
  for (let n = 0; n < 400; n++) {
    const [x, y, z] = [3 + Math.floor(rnd() * 56), 4 + Math.floor(rnd() * 10), 3 + Math.floor(rnd() * 24)];
    const key = [x, y, z].join();
    const id = rnd() < 0.4 ? WATER : rnd() < 0.7 ? STONE : -1;
    const before = store.getWaterLevel(x, y, z);
    edit(x, y, z, id);
    placed.set(key, id);
    expected += (id === WATER ? 255 : 0) - before;
    if (n % 2) tick();
  }
  settle();
  for (const [key, id] of placed) {
    const got = store.getBlock(...key.split(',').map(Number));
    if (id === STONE) assert.equal(got, STONE, `pedra em ${key}`);
    else assert.notEqual(got, STONE);
  }
  // Editar uma celula que o worker tinha acabado de mexer troca o que ela guardava: a diferenca
  // cabe no que as celulas editadas podiam conter, e nao cresce com o tempo.
  const after = levels();
  assert.ok(Math.abs(after - expected) < 400 * 255 * 0.1, `esperado ${expected}, ficou ${after}`);
  settle();
  assert.equal(levels(), after);
});

test('chunk que sai segura a agua na borda; quando volta, ela segue', async (t) => {
  const { store, addChunk, removeChunk, edit, levels, settle, tick } = await setup(t, 3, bowl);
  addChunk(0, 0, 0);
  addChunk(1, 0, 0);
  for (let x = 20; x < 32; x++) for (let z = 10; z < 20; z++) for (let y = 4; y < 14; y++) edit(x, y, z, WATER);
  for (let n = 0; n < 10; n++) tick();
  removeChunk(1, 0, 0);
  // Um passo que ja vinha a caminho pode ter levado agua para o chunk que saiu: ela vai com ele.
  const before = levels();
  settle();
  const kept = levels();
  assert.ok(kept <= before && kept > before * 0.95, `${before} -> ${kept}`);
  settle();
  assert.equal(levels(), kept);
  addChunk(1, 0, 0);
  // Mexer na beira acorda a agua que ja dormia encostada no vazio.
  edit(31, 20, 12, WATER);
  settle();
  assert.equal(levels(), kept + 255);
  let crossed = 0;
  for (let z = 2; z < 30; z++) if (store.getWaterLevel(33, 4, z) > 0) crossed++;
  assert.ok(crossed > 0, 'atravessou para o chunk que voltou');
});

test('trocar de mundo com passos no caminho nao planta agua velha', async (t) => {
  const { store, fluids, addChunk, edit, levels, tick } = await setup(t, 4, bowl);
  addChunk(0, 0, 0);
  for (let y = 5; y < 20; y++) edit(10, y, 10, WATER);
  for (let n = 0; n < 9; n++) tick();
  fluids.clear();
  store.clear();
  addChunk(0, 0, 0);
  for (let n = 0; n < 100; n++) tick();
  assert.equal(levels(), 0);
});

test('duas bolas de agua que caem num morro: nada fica no ar nem de pe, e o volume e o mesmo', async (t) => {
  const height = (x, z) => 40 + Math.floor(4 * Math.sin(x / 20) + 3 * Math.cos(z / 15));
  const { store, addChunk, edit, tick, levels } = await setup(t, 6, (x, y, z) => y < height(x, z) ? STONE : -1, 12);
  for (let x = -3; x < 3; x++) for (let y = 0; y < 3; y++) for (let z = -3; z < 3; z++) addChunk(x, y, z);
  let put = 0;
  for (const [cx, cz] of [[0, 0], [3, 2]]) {
    for (let x = -12; x <= 12; x++) for (let y = -12; y <= 12; y++) for (let z = -12; z <= 12; z++) {
      if (x * x + y * y + z * z >= 144 || store.getBlock(cx + x, 70 + y, cz + z) >= 0) continue;
      edit(cx + x, 70 + y, cz + z, WATER);
      put += 255;
    }
    for (let n = 0; n < 700; n++) tick();
  }
  for (let n = 0; n < 700; n++) tick();
  for (let x = -96; x < 96; x++) for (let z = -96; z < 96; z++) for (let y = 30; y < 96; y++) {
    if (store.getBlock(x, y, z) !== WATER) continue;
    assert.ok(store.getBlock(x, y - 1, z) >= 0, `agua solta em ${x},${y},${z}`);
    assert.ok(y - height(x, z) < 6, `torre de agua em ${x},${y},${z}`);
  }
  assert.ok(Math.abs(levels() - put) < put * 0.01, `${levels() / 255} de ${put / 255}`);
});
