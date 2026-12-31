// Os biomas do mundo padrao: mesma semente, mesmo mundo; chunks vizinhos concordam; a divisa de dois
// biomas nao vira degrau; e o clima, o comando e o nascimento leem a mesma superficie.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { loadEngine } from './helpers.mjs';

const S = 16, SEEDS = [4242, 31337, 7];
const terrain = { scale: 64, magnitude: 0.7, offset: 0.4, octaves: 4, persistence: 0.5 };
const closers = [];
let m;

before(async () => {
  const G = '/examples/shared/content/generators';
  const mods = await loadEngine({ after: (f) => closers.push(f) },
    '/engine/chunk/ChunkData.ts', '/engine/utils/rng.ts', 'three/examples/jsm/Addons.js', '/examples/shared/content/blocks.ts',
    `${G}/index.ts`, `${G}/overworldShape.ts`, `${G}/overworldBiomes.ts`, `${G}/overworldSearch.ts`, `${G}/overworldFlora.ts`,
    '/examples/shared/weather/localClimate.ts', '/examples/shared/plugins/biomes.ts', '/engine/runtime/CommandRegistry.ts',
    '/engine/blocks/BlockRegistry.ts');
  m = Object.assign({}, ...mods.slice(2), { ChunkData: mods[0].default, RNG: mods[1].default });
  m.registerBlocks();
  m.registerGenerators();
});
after(() => Promise.all(closers.map((f) => f())));

const noiseOf = (seed) => new m.SimplexNoise(new m.RNG(seed));
const surface = (seed) => new m.OverworldShape(seed, noiseOf(seed));

/** Os blocos de um cubo gerado de uma vez, como `(x, y, z) => id` em coordenadas do mundo. */
function generate(seed, x0, y0, z0, size = S) {
  const chunk = new m.ChunkData({
    size, height: size, startX: x0, endX: x0 + size, startY: y0, endY: y0 + size, startZ: z0, endZ: z0 + size,
    worldParams: { seed, worldType: 'standard', terrain }, simplex: noiseOf(seed)
  });
  return (x, y, z) => chunk.getBlock(x, y, z);
}

/** Um ponto de cada bioma, o mais perto da origem. */
function samples(shape) {
  return Object.values(m.BIOMES).map((info) => [info.id, m.nearestBiome(shape, info, 0, 0)[0]]);
}

test('a mesma semente da o mesmo mundo, em qualquer ordem', () => {
  const spots = [[0, 32, 0], [-368, 48, -16], [720, 80, 720]];
  const read = (order) => {
    const out = new Map();
    for (const [x0, y0, z0] of order) {
      const block = generate(4242, x0, y0, z0), ids = [];
      for (let x = x0; x < x0 + S; x++) for (let y = y0; y < y0 + S; y++) for (let z = z0; z < z0 + S; z++) ids.push(block(x, y, z));
      out.set(`${x0},${y0},${z0}`, ids.join());
    }
    return out;
  };
  const first = read(spots);
  generate(99, 0, 32, 0); // outro mundo no meio nao deixa resto
  const second = read([...spots].reverse());
  for (const [k, ids] of first) assert.ok(second.get(k) === ids, `chunk ${k} mudou`);
});

test('chunks vizinhos concordam: terreno, arvores e plantas de cada bioma', () => {
  const shape = surface(4242);
  for (const [id, spot] of samples(shape)) {
    assert.ok(spot, `${id} sem lugar`);
    // Um cubo de 3x3x3 chunks de uma vez, contra os mesmos chunks um a um.
    const [x0, y0, z0] = [spot.x, spot.y, spot.z].map((v) => (Math.floor(v / S) - 1) * S);
    const whole = generate(4242, x0, y0, z0, S * 3);
    let wrong = 0, where = '';
    for (let cx = 0; cx < 3; cx++) for (let cy = 0; cy < 3; cy++) for (let cz = 0; cz < 3; cz++) {
      const [ax, ay, az] = [x0 + cx * S, y0 + cy * S, z0 + cz * S], part = generate(4242, ax, ay, az);
      for (let x = ax; x < ax + S; x++) for (let y = ay; y < ay + S; y++) for (let z = az; z < az + S; z++) {
        if (part(x, y, z) === whole(x, y, z)) continue;
        wrong++;
        where ||= `${x},${y},${z} (chao ${shape.at(x, z).height}): ${part(x, y, z)} e ${whole(x, y, z)}`;
      }
    }
    assert.equal(wrong, 0, `${id}: ${wrong} blocos diferentes, o primeiro em ${where}`);
  }
});

test('o chao gerado e o que a superficie promete', () => {
  const shape = surface(4242);
  for (const [id, { x, y, z }] of samples(shape)) {
    const size = 32, x0 = x - 16, y0 = y - 16, z0 = z - 16, block = generate(4242, x0, y0, z0, size);
    let checked = 0, open = 0;
    for (let px = x0; px < x0 + size; px++) for (let pz = z0; pz < z0 + size; pz++) {
      const c = shape.at(px, pz);
      if (c.height <= y0 || c.height >= y0 + size - 1) continue;
      checked++;
      // Uma boca de caverna pode ter aberto o chao; fora disso, ele e solido.
      if (!m.blockRegistry.isSolid(block(px, c.height, pz))) open++;
    }
    assert.ok(checked > 500, `${id}: ${checked} colunas`);
    assert.ok(open / checked < 0.15, `${id}: ${open} de ${checked} colunas sem chao`);
  }
});

test('todo bioma aparece numa area razoavel', () => {
  for (const seed of SEEDS) {
    const shape = surface(seed), count = {};
    let land = 0;
    for (let x = -3200; x < 3200; x += 20) for (let z = -3200; z < 3200; z += 20) {
      const c = shape.at(x, z);
      if (c.height < c.water && c.biome !== 'swamp') continue;
      land++;
      count[c.biome] = (count[c.biome] ?? 0) + 1;
    }
    for (const id of Object.keys(m.BIOMES)) {
      const share = (count[id] ?? 0) / land;
      if (id === 'oasis') assert.ok(m.nearestBiome(shape, m.BIOMES.oasis, 0, 0, 3200).length, `semente ${seed}: sem oasis`);
      else assert.ok(share > 0.005, `semente ${seed}: ${id} com ${(share * 100).toFixed(2)}%`);
      assert.ok(share < 0.25, `semente ${seed}: ${id} toma ${(share * 100).toFixed(1)}%`);
    }
  }
});

test('os pesos somam 1 e mudam aos poucos', () => {
  const shape = surface(4242);
  let last = null;
  for (let x = -3000; x < 3000; x++) {
    const w = Array.from(shape.weightsAt(x, 137));
    assert.ok(Math.abs(w.reduce((a, b) => a + b) - 1) < 1e-9);
    if (last) assert.ok(Math.max(...w.map((v, i) => Math.abs(v - last[i]))) < 0.12, `peso salta em x=${x}`);
    last = w;
  }
});

test('a divisa de dois biomas nao e mais ingreme que o interior deles', () => {
  for (const seed of SEEDS) {
    const shape = surface(seed);
    let inside = 0, insideSteep = 0, border = 0, borderSteep = 0, worst = 0, worstInside = 0;
    for (let z = -1500; z < 1500; z += 5) for (let x = -1500; x < 1500; x++) {
      const a = shape.at(x, z), b = shape.at(x + 1, z);
      if (a.onCone || b.onCone) continue;
      const d = Math.abs(a.height - b.height);
      if (a.biome === b.biome) { inside++; if (d >= 4) insideSteep++; worstInside = Math.max(worstInside, d); }
      else { border++; if (d >= 4) borderSteep++; worst = Math.max(worst, d); }
    }
    assert.ok(border > 1000, `semente ${seed}: so ${border} divisas`);
    assert.ok(borderSteep / border < 0.03, `semente ${seed}: ${borderSteep} de ${border} divisas com degrau`);
    assert.ok(worst <= worstInside, `semente ${seed}: degrau de ${worst} na divisa, ${worstInside} no interior`);
  }
});

test('nascer: chao seco, aberto e longe de lugar hostil', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const shape = surface(seed), { x, y, z } = m.findSpawn(shape), c = shape.at(x, z);
    assert.equal(y, c.height);
    assert.ok(y >= c.water, `semente ${seed}: na agua`);
    assert.ok(['plains', 'flower_fields', 'forest', 'birch', 'autumn', 'cherry', 'savanna'].includes(c.biome), `semente ${seed}: ${c.biome}`);
    for (let d = -6; d <= 6; d += 3) assert.ok(Math.abs(shape.at(x + d, z).height - y) <= 2, `semente ${seed}: de cara para um barranco`);
    assert.ok(m.isClearing(shape, x, z, 3), `semente ${seed}: dentro de uma arvore`);
    if (seed > 8) continue;
    // Os blocos de verdade: nada solido onde o corpo fica, em um passo para cada lado.
    const block = generate(seed, x - 8, y - 2, z - 8);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let h = 3; h <= 5; h++) {
      assert.ok(!m.blockRegistry.isSolid(block(x + dx, y + h, z + dz)), `semente ${seed}: bloco sobre a cabeca`);
    }
  }
});

test('/bioma: acha cada tipo, pelo nome com ou sem acento', () => {
  assert.equal(m.findBiome('Pântano').id, 'swamp');
  assert.equal(m.findBiome('canion').id, 'canyon');
  assert.equal(m.findBiome('campos de flores').id, 'flower_fields');
  assert.equal(m.findBiome('nada disso'), undefined);
  for (const seed of SEEDS) {
    const shape = surface(seed);
    for (const [id, spot] of samples(shape)) {
      assert.ok(spot, `semente ${seed}: sem ${id}`);
      const c = shape.at(spot.x, spot.z);
      assert.equal(c.biome, id);
      assert.ok(c.height === spot.y && c.height >= c.water && c.lava === 'none', `semente ${seed}: ${id} sem chao seco`);
    }
  }
});

test('/bioma: espera o terreno, pula a boca de caverna e pousa no chao', () => {
  const commands = new m.CommandRegistry(), said = [], player = {
    camera: { position: { x: 0, y: 50, z: 0 } }, body: { eyeHeight: 1.6 }, at: null, teleport(...p) { this.at = p; }
  };
  let tick, answer;
  const asked = [], world = {
    params: { seed: 4242, worldType: 'standard' }, activeDimension: { generatorId: 'standard' },
    findGround: (x, z) => { asked.push([x, z]); return answer; }
  };
  const ctx = { player, world, commands, on: (_name, f) => { tick = f; }, emitToMain: (_type, { text }) => said.push(text) };
  m.biomesPlugin.setup(ctx);
  commands.execute('/bioma', [], ctx);
  assert.match(said.at(-1), /Você está em/);
  commands.execute('/bioma', ['xyz'], ctx);
  assert.match(said.at(-1), /Não conheço/);

  commands.execute('/bioma', ['deserto'], ctx);
  answer = undefined;
  for (let i = 0; i < 5; i++) tick();
  const held = [...player.at];
  answer = null;
  tick();
  answer = 44;
  tick();
  assert.notDeepEqual(asked.at(-1), asked[0], 'passa ao lugar seguinte');
  assert.notDeepEqual([held[0], held[2]], [player.at[0], player.at[2]]);
  assert.equal(player.at[1], 46.6);
  assert.match(said.at(-1), /Deserto/);

  world.params.worldType = 'flat';
  commands.execute('/bioma', ['selva'], ctx);
  assert.match(said.at(-1), /só funciona no mundo padrão/);
});

test('o tempo combina com o bioma', () => {
  const shape = surface(4242), here = {};
  for (const [id, { x, z }] of samples(shape)) here[id] = m.localClimate(shape.at(x, z));
  for (const id of ['desert', 'oasis', 'canyon']) assert.ok(here[id].arid && here[id].sandstorm && !here[id].cold, id);
  for (const id of ['glacier', 'snow_tundra']) assert.ok(here[id].cold && !here[id].arid, id);
  for (const id of ['jungle', 'swamp', 'savanna', 'autumn', 'flower_fields']) assert.ok(!here[id].cold && !here[id].arid && !here[id].sandstorm, id);

  for (const [id, climate] of Object.entries(here)) for (let i = 0; i < 100; i++) {
    const next = m.nextNaturalWeather(climate, (i % 10) / 10, i / 100);
    if (climate.arid) assert.ok(next === 'clear' || next === 'sandstorm', `${id}: ${next}`);
    else assert.notEqual(next, 'sandstorm', id);
  }
  assert.ok(here.jungle.wetness > here.savanna.wetness);
});
