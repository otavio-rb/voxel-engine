// Som: lacos sem emenda, volume pela distancia, parede que abafa e a agua que cai achada no mundo gerado.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { loadEngine } from './helpers.mjs';

const STONE = 1, WATER = 5, LEAF = 6;
const blocksOf = (registry) => {
  registry.register({ id: STONE, name: 'stone', solid: true, opaque: true, surfaceType: 'stone' });
  registry.register({ id: LEAF, name: 'leaf', solid: true, opaque: true, surfaceType: 'foliage' });
  registry.register({ id: WATER, name: 'water', fluid: true, flows: true, surfaceType: 'water' });
};

test('distancia: o volume so cai, chega a zero no limite e os agudos somem antes', async (t) => {
  const [{ attenuation, cutoff }] = await loadEngine(t, '/engine/audio/SpatialAudio.ts');
  const at = [1, 3, 6, 12, 20, 30, 34, 60].map((d) => attenuation(d, 3, 34));
  assert.equal(at[1], 1);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] <= at[i - 1], `${at}`);
  assert.equal(at[6], 0);
  assert.ok(cutoff(30, 0) < cutoff(3, 0) / 3);
  assert.ok(cutoff(3, 0.95) < 1000);
});

test('direcao: a fonte gira com a cabeca, e em cima dela o som fica no centro', async (t) => {
  const [{ direction }] = await loadEngine(t, '/engine/audio/SpatialAudio.ts');
  const { PerspectiveCamera, Vector3 } = await import('three');
  const source = { x: 7, y: 2, z: -4 };
  for (const yaw of [0, 1, -2.4]) {
    const camera = new PerspectiveCamera();
    camera.rotation.set(0, yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    const seen = new Vector3(source.x, source.y, source.z).applyMatrix4(camera.matrixWorld.clone().invert()).normalize();
    const got = direction({ x: 0, y: 0, z: 0, yaw }, source, 1);
    seen.toArray().forEach((v, i) => assert.ok(Math.abs(v - got[i]) < 1e-6, `${yaw}: ${got}`));
  }
  const inside = direction({ x: 0, y: 0, z: 0, yaw: 0 }, { x: 0.1, y: 0, z: 0 }, 3);
  assert.ok(Math.abs(inside[0]) < 0.05 && inside[2] < -0.9);
});

test('parede abafa e caverna fecha o ceu; folha deixa passar', async (t) => {
  const [{ occlusion, openness }, { blockRegistry }] = await loadEngine(t, '/engine/audio/acoustics.ts', '/engine/blocks/BlockRegistry.ts');
  blocksOf(blockRegistry);
  const wall = (id, thick) => ({ voxelsPerBlock: 10, getBlock: (x) => (x >= 20 && x < 20 + thick * 10 ? id : -1) });
  const ear = { x: 0, y: 0, z: 0 }, source = { x: 100, y: 0, z: 0 };
  const [thin, thick] = [occlusion(wall(STONE, 0.5), ear, source), occlusion(wall(STONE, 4), ear, source)];
  assert.ok(thin > 0.2 && thin < 0.6 && thick > 0.9, `${thin} ${thick}`);
  assert.equal(occlusion(wall(LEAF, 4), ear, source), 0);
  assert.equal(openness({ voxelsPerBlock: 10, getBlock: () => -1 }, ear), 1);
  assert.equal(openness({ voxelsPerBlock: 10, getBlock: (x, y, z) => (Math.hypot(x, y, z) > 30 ? STONE : -1) }, ear), 0);
});

/** Um mundo de chunks de 32 a partir de uma funcao. */
function chunks(get, voxelsPerBlock, isWater = (id) => id === WATER) {
  const made = new Map(), S = 32;
  const chunkAt = (x, y, z) => {
    const [cx, cy, cz] = [x, y, z].map((a) => Math.floor(a / S)), key = `${cx},${cy},${cz}`;
    if (!made.has(key)) made.set(key, get(cx, cy, cz, S));
    return made.get(key);
  };
  return { made, voxelsPerBlock, chunkSize: S, fluidChunkAt: (x, y, z) => {
    const blocks = chunkAt(x, y, z);
    const c = (a) => Math.floor(a / S) * S;
    return blocks?.some(isWater) ? { blocks, startX: c(x), startY: c(y), startZ: c(z) } : null;
  } };
}

test('agua: a queda e achada onde esta, o lago fica quieto, e tampar cala', async (t) => {
  const [{ FallingWater }, { blockRegistry }] = await loadEngine(t, '/engine/audio/FallingWater.ts', '/engine/blocks/BlockRegistry.ts');
  blocksOf(blockRegistry);
  // Um lago cavado na pedra em y < 0, e uma coluna de agua de 2 x 4 m caindo nele em x = 5 m.
  let open = true;
  const block = (x, y, z) => {
    if (y < 0) return y >= -10 && Math.hypot(x, z) < 90 ? WATER : STONE;
    return open && y < 40 && x >= 50 && x < 53 && z >= 0 && z < 20 ? WATER : -1;
  };
  const world = chunks((cx, cy, cz, S) => {
    const out = new Int16Array(S ** 3);
    for (let y = 0, i = 0; y < S; y++) for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) out[i++] = block(cx * S + x, cy * S + y, cz * S + z);
    return out;
  }, 10);
  const finder = new FallingWater(world, { reach: 12 });
  const sweep = () => { while (!finder.update({ x: 0, y: 14, z: 0 }, Infinity)); };
  sweep();
  const found = finder.sources(), area = found.reduce((sum, s) => sum + s.area, 0);
  // Duas faces largas de 8 m2 e duas finas de 1,2 m2, menos o que cai na borda dos chunks.
  assert.ok(area > 15 && area < 18.5, `${area}`);
  for (const s of found) assert.ok(s.x > 48 && s.x < 55 && s.z > -1 && s.z < 21 && s.y >= 0 && s.y < 41, JSON.stringify(s));

  open = false;
  world.made.clear();
  for (let i = 0; i < 16; i++) sweep();
  assert.equal(finder.sources().length, 0);
});

test('tiny-voxels: os riachos gerados soam como riacho, e a cachoeira como cachoeira', async (t) => {
  const D = '/examples/tiny-voxels/src/content/world/', s = 12;
  const [{ FallingWater }, { TinyWorldGenerator }, { WorldShape }, { default: RNG }, { waterVoice }, { isWater }] = await loadEngine(t,
    '/engine/audio/FallingWater.ts', `${D}TinyWorldGenerator.ts`, `${D}shape.ts`, '/engine/utils/rng.ts', '/examples/tiny-voxels/src/plugins/ambience.ts', '/examples/tiny-voxels/src/content/currents.ts');
  const seed = 7, simplex = new SimplexNoise(new RNG(seed)), shape = new WorldShape(simplex, seed), generator = new TinyWorldGenerator();
  const world = chunks((cx, cy, cz, S) => {
    const blocks = new Int16Array(S ** 3).fill(-1);
    generator.generate({ size: S, startX: cx * S, startY: cy * S, startZ: cz * S, blocks, waterLevels: new Uint8Array(S ** 3), voxelsPerBlock: s, worldParams: { seed }, simplex });
    return blocks;
  }, s, isWater);
  // Um degrau de dois voxels ou mais: um menor pode sumir no arredondamento, e nao soa.
  const { streams } = shape.nearby(-60, -60, 60, 60);
  const reach = streams.find((r) => r.drops && streams.some((q) => Math.hypot(q.ax - r.bx, q.az - r.bz) < 0.01 && Math.floor(r.level * s) - Math.floor(q.level * s) >= 2));
  const at = { x: reach.bx * s, y: (reach.level + 1.4) * s, z: reach.bz * s };
  const finder = new FallingWater(world, { reach: 14, isWater });
  while (!finder.update(at, Infinity));
  const found = finder.sources();
  t.diagnostic(found.map((f) => f.area.toFixed(3)).join(' '));
  assert.ok(found.some((f) => Math.hypot(f.x - at.x, f.z - at.z) / s < 3), 'o degrau ao lado nao foi ouvido');
  for (const f of found) assert.equal(waterVoice(f.area).sound, 'brook', `${f.area}`);
  assert.equal(waterVoice(12).sound, 'waterfall');
  // Na faixa do meio, cada um continua como estava.
  assert.equal(waterVoice(0.9, 'waterfall').sound, 'waterfall');
  assert.equal(waterVoice(0.9, 'brook').sound, 'brook');
});

test('sons: sem estalo na emenda, sem estourar, e cada faixa no seu lugar', async (t) => {
  const [{ SOUNDS }] = await loadEngine(t, '/examples/tiny-voxels/src/sounds.ts');
  const rate = 32000;
  for (const [name, { make, variants = 1 }] of Object.entries(SOUNDS)) for (let v = 0; v < variants; v++) {
    const start = performance.now(), out = make(rate, v), took = performance.now() - start;
    let peak = 0, step = 0, sum = 0;
    for (let i = 0; i < out.length; i++) {
      assert.ok(Number.isFinite(out[i]), name);
      peak = Math.max(peak, Math.abs(out[i]));
      sum += out[i] ** 2;
      if (i) step = Math.max(step, Math.abs(out[i] - out[i - 1]));
    }
    if (v === 0) t.diagnostic(`${name}: ${(out.length / rate).toFixed(0)} s em ${took.toFixed(0)} ms, rms ${Math.sqrt(sum / out.length).toFixed(3)}, pico ${peak.toFixed(2)}`);
    assert.ok(peak > 0.1 && peak < 1, `${name}: pico ${peak}`);
    assert.ok(Math.abs(out[0] - out[out.length - 1]) <= step, `${name}: estalo na emenda`);
  }
});

test('SoundStage: junta o estado, mede a parede e fica mudo sem uso', async (t) => {
  const [{ SoundStage }, { blockRegistry }] = await loadEngine(t, '/engine/audio/SoundStage.ts', '/engine/blocks/BlockRegistry.ts');
  blocksOf(blockRegistry);
  const sent = [], ear = { x: 0, y: 0, z: 0 };
  const stage = new SoundStage({ voxelsPerBlock: 1, getBlock: (x) => (x > 3 && x < 8 ? STONE : -1) }, ear, (event, payload) => sent.push([event, payload]));
  stage.update(500);
  assert.equal(sent.length, 0);
  stage.set('a', { sound: 'fall', x: 12, y: 0, z: 0 });
  stage.set('b', { sound: 'fall', x: -12, y: 0, z: 0, gain: 0.5 });
  stage.setBed('wind', { level: 0.4 });
  stage.update(100);
  const [event, frame] = sent.pop();
  assert.equal(event, 'audio:frame');
  assert.ok(frame.emitters[0].occlusion > 0.9 && frame.emitters[1].occlusion === 0);
  assert.deepEqual([frame.emitters[1].gain, frame.beds.wind.level], [0.5, 0.4]);
  stage.stop('a');
  stage.update(100);
  assert.deepEqual(sent.pop()[1].emitters.map((e) => e.id), ['b']);
});

test('volume da agua: dividir a queda em pedacos nao a deixa mais alta, e uma sozinha nao muda', async (t) => {
  const [{ balanceWater }] = await loadEngine(t, '/examples/tiny-voxels/src/plugins/ambience.ts');
  const loud = (voices) => Math.hypot(...balanceWater(voices).map((w) => w.gain));
  const part = (sound, gain, distance = 1) => ({ sound, gain, distance });
  assert.equal(balanceWater([part('waterfall', 0.7)])[0].gain, 0.7);
  for (const [sound, cap] of [['waterfall', 1], ['brook', 0.75]]) {
    for (const n of [3, 7]) assert.ok(Math.abs(loud(Array(n).fill(part(sound, 1))) - cap) < 1e-9, `${sound} ${n}`);
  }
  // A queda distante quase nao gasta o teto da que esta perto.
  assert.ok(balanceWater([part('waterfall', 0.9), part('waterfall', 0.9, 30)])[0].gain > 0.89);
  assert.deepEqual(balanceWater([]), []);
});
