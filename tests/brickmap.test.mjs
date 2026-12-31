import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeRenderer, gpuReader, loadEngine, random } from './helpers.mjs';

const S = 32;
const index = (x, y, z) => (y * S + z) * S + x;

async function setup(t, { slots = 4096, window = 24, attach = true } = {}) {
  const [{ GlobalBrickMap }] = await loadEngine(t, '/engine/render/brickmap/GlobalBrickMap.ts');
  const map = new GlobalBrickMap({
    chunkSize: S, windowBricks: { x: window, y: window, z: window }, atlasSlots: slots
  });
  const renderer = fakeRenderer();
  if (attach) map.attach(renderer);
  return { map, renderer, read: attach ? gpuReader(renderer, map) : null };
}

/** Chunk com ar, solido uniforme e bricks mistos. */
function terrain(seed) {
  const rnd = random(seed);
  const blocks = new Int8Array(S ** 3).fill(-1);
  for (let y = 0; y < S; y++) for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) {
    if (y < 8) blocks[index(x, y, z)] = 3;
    else if (y < 24) blocks[index(x, y, z)] = rnd() < 0.4 ? Math.floor(rnd() * 100) : -1;
  }
  return blocks;
}

function assertChunk(read, blocks, sx, sy, sz) {
  for (let y = 0; y < S; y++) for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) {
    const got = read(sx + x, sy + y, sz + z), want = blocks[index(x, y, z)];
    if (got !== want) assert.fail(`voxel ${sx + x},${sy + y},${sz + z}: GPU ${got}, mundo ${want}`);
  }
}

test('carga: a GPU ve o mesmo que o mundo, inclusive em coordenada negativa', async (t) => {
  const { map, read } = await setup(t);
  const a = terrain(1), b = terrain(2);
  map.uploadChunk('a', 0, 0, 0, a);
  map.uploadChunk('b', -32, -64, 32, b);
  assertChunk(read, a, 0, 0, 0);
  assertChunk(read, b, -32, -64, 32);
  assert.equal(map.allocFailures, 0);
});

test('chunk uniforme nao gasta slot', async (t) => {
  const { map, read } = await setup(t);
  map.uploadUniformChunk('u', 0, 0, 0, 7);
  assert.equal(map.slotsUsed, 0);
  assertChunk(read, new Int8Array(S ** 3).fill(7), 0, 0, 0);
});

test('remocao: a area volta a ser ar e os slots voltam', async (t) => {
  const { map, read } = await setup(t);
  const kept = terrain(4);
  map.uploadChunk('kept', 32, 0, 0, kept);
  const before = map.slotsUsed;
  map.uploadChunk('gone', 0, 0, 0, terrain(3));
  map.removeChunk('gone', 0, 0, 0);
  assert.equal(map.slotsUsed, before);
  assertChunk(read, new Int8Array(S ** 3).fill(-1), 0, 0, 0);
  assertChunk(read, kept, 32, 0, 0);
});

test('volta do toro: o chunk novo ocupa o lugar do que saiu, uma janela adiante', async (t) => {
  const { map, read } = await setup(t);
  const span = map.nx * 8;
  map.uploadChunk('old', 0, 0, 0, terrain(5));
  map.removeChunk('old', 0, 0, 0);
  const fresh = terrain(6);
  map.uploadChunk('new', span, -span, span, fresh);
  assertChunk(read, fresh, span, -span, span);
});

test('volta do toro: remover o chunk velho depois de o novo chegar nao apaga o novo', async (t) => {
  // Um salto longo: a fila de descarga anda por partes, e os workers respondem antes de ela acabar.
  const { map, read } = await setup(t);
  const span = map.nx * 8, before = map.slotsUsed, fresh = terrain(6);
  map.uploadChunk('old', 0, 0, 0, terrain(5));
  map.uploadChunk('new', span, 0, 0, fresh);
  map.removeChunk('old', 0, 0, 0);
  assertChunk(read, fresh, span, 0, 0);
  map.removeChunk('new', span, 0, 0);
  assertChunk(read, new Int8Array(S ** 3).fill(-1), span, 0, 0);
  assert.equal(map.slotsUsed, before);
});

test('edicao: enviar so os bricks tocados da no mesmo que enviar o chunk inteiro', async (t) => {
  const { map, renderer, read } = await setup(t);
  const rnd = random(7);
  const blocks = terrain(8);
  map.uploadChunk('c', 0, 0, 0, blocks);
  for (let round = 0; round < 30; round++) {
    const touched = new Set();
    const n = 1 + Math.floor(rnd() * 200);
    // Esvazia, enche ou salpica uma caixa: passa por misto -> ar, misto -> uniforme e volta.
    const [x0, y0, z0] = [0, 0, 0].map(() => Math.floor(rnd() * 4) * 8);
    const fill = round % 3 === 0 ? -1 : round % 3 === 1 ? 9 : null;
    for (let i = 0; i < (fill === null ? n : 512); i++) {
      const [x, y, z] = fill === null
        ? [0, 0, 0].map(() => Math.floor(rnd() * S))
        : [x0 + (i & 7), y0 + ((i >> 3) & 7), z0 + (i >> 6)];
      blocks[index(x, y, z)] = fill ?? (rnd() < 0.5 ? -1 : Math.floor(rnd() * 120));
      touched.add(((z >> 3) * 4 + (y >> 3)) * 4 + (x >> 3));
    }
    for (const brick of touched) map.uploadBrick('c', 0, 0, 0, blocks, brick);
  }
  assertChunk(read, blocks, 0, 0, 0);

  // Mesmos slots que uma carga do zero pediria: a edicao nao vaza.
  const other = await setup(t);
  other.map.uploadChunk('c', 0, 0, 0, blocks);
  assert.equal(map.slotsUsed, other.map.slotsUsed);

  renderer.gl.writes.length = 0;
  blocks[index(1, 10, 1)] = 50;
  map.uploadBrick('c', 0, 0, 0, blocks, 4);
  assert.ok(renderer.gl.writes.length <= 4, 'um voxel e um brick: no maximo um envio por textura');
  assert.equal(read(1, 10, 1), 50);
});

test('editar um chunk uniforme abre so o brick mexido', async (t) => {
  const { map, read } = await setup(t);
  const blocks = new Int8Array(S ** 3).fill(7);
  map.uploadUniformChunk('u', 0, 0, 0, 7);
  blocks[index(31, 31, 31)] = -1;
  map.uploadBrick('u', 0, 0, 0, blocks, 63);
  assert.equal(map.slotsUsed, 1);
  assertChunk(read, blocks, 0, 0, 0);
});

test('atlas cheio vira solido, nunca buraco, e fica registrado', async (t) => {
  const { map, read } = await setup(t, { slots: 8 });
  const blocks = terrain(9);
  map.uploadChunk('c', 0, 0, 0, blocks);
  assert.ok(map.allocFailures > 0);
  for (let y = 0; y < S; y++) for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) {
    if (blocks[index(x, y, z)] >= 0) assert.notEqual(read(x, y, z), -1);
  }
});

test('ids fora da faixa de 8 bits nao viram ar', async (t) => {
  const { map, read } = await setup(t);
  const blocks = new Int16Array(S ** 3).fill(-1);
  blocks[0] = 254;
  blocks[1] = 700;
  map.uploadChunk('c', 0, 0, 0, blocks);
  assert.equal(read(0, 0, 0), 254);
  assert.equal(read(1, 0, 0), 254);
});

test('agua: fica no atlas e fora da mascara, com a marca no brick; lava conta como solido', async (t) => {
  const [{ GlobalBrickMap }, { blockRegistry }] = await loadEngine(t,
    '/engine/render/brickmap/GlobalBrickMap.ts', '/engine/blocks/BlockRegistry.ts');
  blockRegistry.register({ id: 60, name: 'agua', color: 0x3388cc, solid: false, opaque: false, fluid: true });
  blockRegistry.register({ id: 61, name: 'lava', color: 0xff4400, solid: false, opaque: true, fluid: true });
  const map = new GlobalBrickMap({ chunkSize: S, windowBricks: { x: 24, y: 24, z: 24 }, atlasSlots: 4096 });
  const renderer = fakeRenderer();
  map.attach(renderer);
  const read = gpuReader(renderer, map, (id) => id === 60);
  const blocks = terrain(12);
  for (let i = 0; i < blocks.length; i++) if (blocks[i] === 60 || blocks[i] === 61) blocks[i] = 3;
  for (let y = 24; y < 32; y++) for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) {
    blocks[index(x, y, z)] = x < 8 ? 60 : x < 16 ? 61 : x < 24 ? (y < 28 ? 60 : -1) : -1;
  }
  map.uploadChunk('c', 0, 0, 0, blocks);
  assertChunk(read, blocks, 0, 0, 0);
  // Secar um voxel, e molhar um brick que nao tinha agua.
  blocks[index(20, 25, 3)] = -1;
  blocks[index(28, 25, 3)] = 60;
  for (const x of [20, 28]) map.uploadBrick('c', 0, 0, 0, blocks, (0 * 4 + 3) * 4 + (x >> 3));
  assertChunk(read, blocks, 0, 0, 0);

  // Agua andando no meio do ar: um lote de bricks so dela, sem dizer que ha solido novo.
  for (let step = 0; step < 6; step++) {
    for (let y = 24; y < 32; y++) for (let z = 0; z < S; z++) for (let x = 16; x < S; x++) blocks[index(x, y, z)] = (x + y + z + step) % 5 < 2 ? 60 : -1;
    const locals = [];
    for (let z = 0; z < 4; z++) for (const x of [2, 3]) locals.push((z * 4 + 3) * 4 + x);
    renderer.gl.writes.length = 0;
    map.uploadBricks('c', 0, 0, 0, blocks, locals);
    assertChunk(read, blocks, 0, 0, 0);
    if (step > 0) assert.equal(renderer.gl.writes.length, locals.length, 'so o atlas, uma vez por brick');
  }
});

test('luzes: refazer os bricks editados da no mesmo que varrer o chunk', async (t) => {
  const [{ EmissiveLightField }, { blockRegistry }] = await loadEngine(t,
    '/engine/render/brickmap/EmissiveLightField.ts', '/engine/blocks/BlockRegistry.ts');
  blockRegistry.register({ id: 1, name: 'pedra', color: 0x888888 });
  blockRegistry.register({ id: 2, name: 'lampada', color: 0xffaa00, luminance: 15 });
  const rnd = random(11);
  const blocks = new Int8Array(S ** 3).fill(1);
  const partial = new EmissiveLightField(8), full = new EmissiveLightField(8);
  partial.scanChunk('c', 0, 0, 0, blocks, S);
  for (let round = 0; round < 60; round++) {
    const touched = new Set();
    for (let i = 0; i < 40; i++) {
      const [x, y, z] = [0, 0, 0].map(() => Math.floor(rnd() * S));
      blocks[index(x, y, z)] = [-1, 1, 2][Math.floor(rnd() * 3)];
      touched.add(((z >> 3) * 4 + (y >> 3)) * 4 + (x >> 3));
    }
    partial.updateBricks('c', 0, 0, 0, blocks, S, touched);
  }
  full.scanChunk('c', 0, 0, 0, blocks, S);
  const camera = { x: 16, y: 16, z: 16 };
  partial.refresh(camera);
  full.refresh(camera);
  assert.ok(full.activeCount > 0);
  assert.equal(partial.activeCount, full.activeCount);
  const rows = (field) => {
    const { data } = field.texture.image, out = [];
    for (let i = 0; i < field.activeCount; i++) out.push([...data.slice(i * 8, i * 8 + 8)].join());
    return out.sort();
  };
  assert.deepEqual(rows(partial), rows(full));
});
