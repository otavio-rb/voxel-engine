// Vento: a conta do shader, a folha e a planta que saem do brick, e a grama de cubos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeRenderer, gpuReader, loadEngine, random } from './helpers.mjs';

const S = 32, index = (x, y, z) => (y * S + z) * S + x;
const near = (a, b, e, name) => assert.ok(Math.abs(a - b) <= e, `${name}: ${a} e ${b}`);

/** Traduz \`WIND_GLSL\` para JavaScript, linha a linha, com inteiros de 32 bits e floats de 32 bits. */
function shaderWind(glsl, u, salts) {
  const f = Math.fround, mul = Math.imul;
  const hash = [...glsl.matchAll(/0x([0-9a-f]{8})u/g)].map((m) => parseInt(m[1], 16));
  assert.equal(hash.length, 5, 'o sorteio do shader mudou de forma');
  const corner = (x, z, salt) => {
    let h = mul(x, hash[0]) ^ mul(z, hash[1]) ^ mul(salt, hash[2]);
    h = mul(h ^ (h >>> 15), hash[3]);
    h = mul(h ^ (h >>> 13), hash[4]);
    return f(((h ^ (h >>> 16)) >>> 8) / 16777215);
  };
  const mix = (a, b, t) => f(a + f(f(b - a) * t));
  const noise = (cx, cz, px, pz, salt) => {
    const wx = Math.floor(px), wz = Math.floor(pz), sm = (v) => f(v * v * (3 - 2 * v)), fx = sm(f(px - wx)), fz = sm(f(pz - wz));
    const x = cx + wx, z = cz + wz;
    return mix(mix(corner(x, z, salt), corner(x + 1, z, salt), fx), mix(corner(x, z + 1, salt), corner(x + 1, z + 1, salt), fx), fz);
  };
  const [w, cell, frac, scale] = ['uWind', 'uWindCell', 'uWindFrac', 'uWindScale'].map((k) => u[k].value.toArray().map(f));
  return (px, pz) => {
    const gx = f(frac[0] + f(px * scale[0])), gz = f(frac[1] + f(pz * scale[0]));
    const gust = noise(cell[0], cell[1], gx, gz, salts[0]), turn = noise(cell[0], cell[1], gx, gz, salts[1]);
    const ripple = noise(cell[2], cell[3], f(frac[2] + f(px * scale[1])), f(frac[3] + f(pz * scale[1])), salts[2]);
    const along = w[2] * (1 + w[3] * (gust * gust * (3 - 2 * gust) * 1.6 - 0.65 + (ripple - 0.5) * 0.6)), across = w[2] * w[3] * (turn - 0.5) * 0.9;
    return { x: w[0] * along - w[1] * across, z: w[1] * along + w[0] * across };
  };
}

test('vento: o shader e o TypeScript dao o mesmo, longe da origem e depois de horas', async (t) => {
  const [{ Wind, WIND_GLSL }] = await loadEngine(t, '/engine/world/Wind.ts');
  const wind = new Wind({ strength: 4, gusts: 0.7 }), salts = [...WIND_GLSL.matchAll(/, (\d+)u\)/g)].map((m) => +m[1]), rnd = random(5);
  for (const [bx, bz, time] of [[0, 0, 0], [1200, -800, 12.5], [-250000, 90000, 14400]]) for (const m of [12, 25]) {
    wind.time = time;
    wind.prepare(bx, bz, m);
    const shader = shaderWind(WIND_GLSL, wind.uniforms, salts);
    for (let i = 0; i < 200; i++) {
      const px = (rnd() - 0.5) * 1500, pz = (rnd() - 0.5) * 1500, a = wind.at((bx + px) / m, (bz + pz) / m), b = shader(px, pz);
      near(a.x, b.x, 0.01, `x em ${bx},${bz} t ${time}`);
      near(a.z, b.z, 0.01, `z em ${bx},${bz} t ${time}`);
    }
  }
});

test('vento: desligado por padrao, sem salto no espaco, no tempo e ao mudar a forca', async (t) => {
  const [{ Wind }] = await loadEngine(t, '/engine/world/Wind.ts');
  const calm = new Wind();
  assert.equal(Math.hypot(calm.at(3, 9, 40).x, calm.at(3, 9, 40).z), 0);
  const wind = new Wind({ strength: 6, gusts: 0.8 });
  let low = Infinity, high = 0;
  for (let i = 0; i < 4000; i++) {
    const a = wind.at(i * 0.05, 7, 100), b = wind.at(i * 0.05 + 0.05, 7, 100), c = wind.at(4, 7, i * 0.02), d = wind.at(4, 7, i * 0.02 + 0.02);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.4, 'salto no espaco');
    assert.ok(Math.hypot(c.x - d.x, c.z - d.z) < 0.8, 'salto no tempo');
    low = Math.min(low, Math.hypot(c.x, c.z)); high = Math.max(high, Math.hypot(c.x, c.z));
  }
  assert.ok(high / low > 2, `sem rajadas: de ${low} a ${high}`);
  // Trocar a forca continua a mesma rajada de onde ela estava: o desenho dela nao pula de lugar.
  const before = wind.at(20, 30, 500);
  wind.set({ strength: 3 }, 500);
  const after = wind.at(20, 30, 500);
  near(after.x * 2, before.x, 1e-6, 'x'); near(after.z * 2, before.z, 1e-6, 'z');
});

const LEAF = 40, GRASS = 41, STONE = 42;
async function bricks(t) {
  const [{ blockRegistry }, { GlobalBrickMap }, format] = await loadEngine(t, '/engine/blocks/BlockRegistry.ts', '/engine/render/brickmap/GlobalBrickMap.ts', '/engine/render/brickmap/brickFormat.ts');
  const add = (id, more) => blockRegistry.register({ id, name: `v${id}`, color: 1, solid: false, opaque: false, transparent: true, lightOpacity: 0, ...more });
  add(LEAF, { sway: 'leaves', solid: true }); add(GRASS, { sway: 'grass', bend: 0.5 }); add(STONE, { solid: true });
  const map = new GlobalBrickMap({ chunkSize: S, windowBricks: { x: 24, y: 24, z: 24 }, atlasSlots: 4096 }), renderer = fakeRenderer();
  map.attach(renderer);
  const cell = (bx, by, bz) => { const d = renderer.properties.get(map.indirection.texture).__webglTexture, m = (a, n) => ((a % n) + n) % n; return d.data[((m(bz, map.nz) * d.h + m(by, map.ny)) * d.w + m(bx, map.nx)) * d.n]; };
  return { map, format, cell, read: gpuReader(renderer, map) };
}

test('folha: o ar em volta dela tem margem, tambem no chunk vizinho, e a perde quando ela some', async (t) => {
  const { map, cell, read, format: { TAG_SWAY, TAG_EMPTY } } = await bricks(t);
  const blocks = new Int8Array(S ** 3).fill(-1);
  // Encostada na borda do chunk: a margem cai no vizinho, que ja esta la vazio.
  blocks[index(0, 4, 4)] = LEAF;
  map.uploadChunk('viz', -S, 0, 0, new Int8Array(S ** 3).fill(-1));
  map.uploadChunk('a', 0, 0, 0, blocks);
  assert.equal(read(0, 4, 4), LEAF);
  for (const [bx, bz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) assert.equal(cell(bx, 0, bz) >>> 0, TAG_SWAY, `margem em ${bx},${bz}`);
  assert.equal(cell(0, 1, 0), TAG_EMPTY, 'o vento e horizontal');
  blocks[index(0, 4, 4)] = -1;
  map.uploadBrick('a', 0, 0, 0, blocks, 0);
  for (const [bx, bz] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) assert.equal(cell(bx, 0, bz), TAG_EMPTY, `sobrou margem em ${bx},${bz}`);
  blocks[index(9, 4, 4)] = LEAF;
  map.uploadBricks('a', 0, 0, 0, blocks, [1], new Set([1]));
  assert.equal(cell(2, 0, 0) >>> 0, TAG_SWAY);
  map.removeChunk('a', 0, 0, 0);
  for (let bx = -1; bx < 4; bx++) assert.equal(cell(bx, 0, 0), TAG_EMPTY);
});

test('planta que verga: marca o brick dela e os quatro lados, ate os que tem chao', async (t) => {
  const { map, cell, read, format: { TAG_LOOSE, TAG_LOOSE_EDGE, TAG_MIXED, TAG_EMPTY } } = await bricks(t);
  const blocks = new Int8Array(S ** 3).fill(-1), side = new Int8Array(S ** 3).fill(-1);
  blocks[index(0, 4, 4)] = GRASS;
  blocks[index(9, 0, 4)] = STONE;
  side[index(S - 1, 0, 4)] = STONE;
  map.uploadChunk('viz', -S, 0, 0, side);
  map.uploadChunk('a', 0, 0, 0, blocks);
  assert.equal(read(0, 4, 4), GRASS);
  const has = (bx, bz, tag) => (cell(bx, 0, bz) & tag) !== 0;
  assert.ok(has(0, 0, TAG_LOOSE) && has(0, 0, TAG_MIXED));
  for (const [bx, bz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) assert.ok(has(bx, bz, TAG_LOOSE_EDGE), `sem margem em ${bx},${bz}`);
  assert.ok(has(1, 0, TAG_MIXED) && has(-1, 0, TAG_MIXED), 'a margem apagou o chao do lado');
  assert.equal(read(9, 0, 4), STONE); assert.equal(read(-1, 0, 4), STONE);
  assert.equal(cell(0, 1, 0), TAG_EMPTY, 'o vento e horizontal');
  blocks[index(0, 4, 4)] = -1;
  map.uploadBrick('a', 0, 0, 0, blocks, 0);
  for (const [bx, bz] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) assert.ok(!has(bx, bz, TAG_LOOSE | TAG_LOOSE_EDGE), `sobrou margem em ${bx},${bz}`);
  assert.equal(read(9, 0, 4), STONE); assert.equal(read(-1, 0, 4), STONE);
});

test('grama nova: o pe fica preso e nenhum degrau parte a haste', async (t) => {
  const [{ blockRegistry }, { registerWorldPalette, TONE }] = await loadEngine(t, '/engine/blocks/BlockRegistry.ts', '/examples/tiny-voxels/src/content/world/palette.ts');
  registerWorldPalette();
  const bend = (name) => blockRegistry.getAll().find((b) => b.id === TONE[name]).bend ?? 0;
  assert.equal(bend('bladeDark'), 0, 'o pe se solta do chao');
  // 1.35 e o deslocamento maximo do shader (`uBend`). Uma haste de 8 cm tem meio voxel de largura.
  for (const [a, b] of [['bladeDark', 'bladeLow'], ['bladeLow', 'bladeMid'], ['bladeMid', 'bladeLight'], ['bladeLight', 'bladeTip'], ['bladeMid', 'bladeGold'], ['bladeGold', 'bladeStraw']]) {
    const step = (bend(b) - bend(a)) * 1.35;
    assert.ok(step > 0 && step < 0.5, `de ${a} para ${b} anda ${step} voxel`);
  }
});

test('folhas que caem: cubos retos do comeco ao fim, e o vento as leva', async (t) => {
  const [{ registerWorldPalette }, { leafRules }, { VoxelParticles }, { Object3D, Matrix4, Vector3, Quaternion }] = await loadEngine(t,
    '/examples/tiny-voxels/src/content/world/palette.ts', '/examples/tiny-voxels/src/content/leaves.ts', '/engine/effects/VoxelParticles.ts', 'three');
  registerWorldPalette();
  const matrix = new Matrix4(), at = new Vector3(), turn = new Quaternion(), scale = new Vector3();
  for (const m of [12, 25]) for (const rule of leafRules(m)) {
    const world = { voxelsPerBlock: m, isBlockSolid: (x, y) => y < 0 };
    const particles = new VoxelParticles(new Object3D(), world);
    particles.wind = (x, z, time, out) => { out.x = 1; out.z = 0; };
    const leaf = rule.emit(0, m * 2, 0, rule.blocks[0]);
    particles.emit(leaf);
    for (let i = 0; i < 480; i++) {
      particles.mesh.getMatrixAt(0, matrix);
      matrix.decompose(at, turn, scale);
      near(Math.abs(turn.w), 1, 1e-6, 'a folha girou');
      near(scale.x, scale.y, 1e-6, 'altura'); near(scale.x, scale.z, 1e-6, 'fundo');
      particles.update(1000 / 60);
    }
    assert.ok(at.x > m * 0.2, `o vento nao levou: ${at.x}`);
    near(at.y, leaf.size / 2, 1e-5, 'nao pousou rente ao chao');
    assert.ok(leaf.size * 2 % 0.5 === 0, 'fora da grade de meio voxel');
    particles.dispose();
  }
});
