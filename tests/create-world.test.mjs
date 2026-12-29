// O gerador pronto: o que vem sem pedir, e o que cada parte descrita muda.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from './helpers.mjs';

const STONE = 1, GRASS = 2, WATER = 3, SAND = 4, AIR = -1, SIZE = 32;
const layers = { top: { blockId: GRASS, depth: 1 }, stoneBlockId: STONE };
const water = { blockId: WATER, level: 40 };

/** Gera uma coluna de chunks de y = -64 a 160 e devolve um leitor de blocos. */
async function setup(t) {
  const [api] = await loadEngine(t, '/engine/chunk-worker.ts');
  let n = 0;
  const column = (options, startX = 0) => {
    const id = `mundo-${n++}`, chunks = new Map(), scope = { postMessage: ({ chunkData }) => chunks.set(startY, chunkData.blocks) };
    let startY = -64;
    api.worldGeneratorRegistry.register(api.createWorld({ ...options, id }));
    const before = Object.getOwnPropertyDescriptor(globalThis, 'self');
    globalThis.self = scope;
    api.runChunkWorker();
    return (async () => {
      for (; startY < 160; startY += SIZE) {
        await scope.onmessage({ data: {
          chunkKey: `${startX},${startY},0`, size: SIZE, height: SIZE, startX, endX: startX + SIZE, startY, endY: startY + SIZE, startZ: 0, endZ: SIZE,
          worldParams: { seed: 7, worldType: id, terrain: { scale: 1, magnitude: 1, offset: 0, octaves: 1, persistence: 1 } },
          neighbourBorderBlocks: {}, buildMesh: false
        } });
      }
      if (before) Object.defineProperty(globalThis, 'self', before); else delete globalThis.self;
      return (x, y, z) => {
        const base = Math.floor(y / SIZE) * SIZE;
        return chunks.get(base)[((y - base) * SIZE + z) * SIZE + (x - startX)];
      };
    })();
  };
  return { api, column };
}

function count(at, id, startX = 0) {
  let total = 0;
  for (let y = -64; y < 160; y++) for (let z = 0; z < SIZE; z++) for (let x = startX; x < startX + SIZE; x++) if (at(x, y, z) === id) total++;
  return total;
}

test('createWorld: a agua enche do chao ate o nivel, e so onde o chao esta abaixo dele', async (t) => {
  const { api, column } = await setup(t);
  const low = await column({ terrain: [api.flatTerrain({ height: 30 })], layers, water });
  assert.deepEqual([29, 30, 31, 40, 41].map((y) => low(5, y, 5)), [STONE, GRASS, WATER, WATER, AIR]);
  const high = await column({ terrain: [api.flatTerrain({ height: 50 })], layers, water });
  assert.equal(count(high, WATER), 0);
});

test('createWorld: so com layers ja ha relevo, sem agua nem buracos', async (t) => {
  const { column } = await setup(t);
  const at = await column({ layers });
  const heights = new Set();
  for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
    let y = 159;
    while (at(x, y, z) === AIR) y--;
    assert.equal(at(x, y, z), GRASS);
    heights.add(y);
    for (; y >= -64; y--) assert.notEqual(at(x, y, z), AIR);
  }
  assert.ok(heights.size > 1, 'relevo');
  assert.equal(count(at, WATER), 0);
});

test('createWorld: caves true escava a rocha, nao fura o fundo da agua e, sem water, nao cria lagos', async (t) => {
  const { api, column } = await setup(t);
  const flat = [api.flatTerrain({ height: 30 })];
  let dug = 0;
  for (const startX of [0, 64, 128, 192]) {
    const wet = await column({ terrain: flat, layers, water, caves: true }, startX);
    for (let y = -64; y < 25; y++) for (let z = 0; z < SIZE; z++) for (let x = startX; x < startX + SIZE; x++) if (wet(x, y, z) === AIR) dug++;
    for (let z = 0; z < SIZE; z++) for (let x = startX; x < startX + SIZE; x++) {
      assert.equal(wet(x, 30, z), GRASS);
      assert.equal(wet(x, 40, z), WATER);
    }
    assert.equal(count(await column({ terrain: flat, layers, caves: true }, startX), WATER, startX), 0);
  }
  assert.ok(dug > 500, `escavados: ${dug}`);
});

test('createWorld: layers por bioma segue as regras, e sem regras avisa', async (t) => {
  const { api, column } = await setup(t);
  const byBiome = { praia: { top: { blockId: SAND, depth: 2 }, stoneBlockId: STONE }, campo: layers };
  const biomes = { rules: [{ id: 'praia', test: ({ elevation }) => elevation < 35 }, { id: 'campo', test: () => true }] };
  assert.equal((await column({ terrain: [api.flatTerrain({ height: 30 })], biomes, layers: byBiome }))(1, 30, 1), SAND);
  assert.equal((await column({ terrain: [api.flatTerrain({ height: 60 })], biomes, layers: byBiome }))(1, 60, 1), GRASS);
  assert.throws(() => api.createWorld({ id: 'x', layers: byBiome }), /biomes\.rules/);
});
