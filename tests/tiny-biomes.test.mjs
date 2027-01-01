// Os biomas do Tiny Voxels: todos existem, a mistura e continua, e cada um respeita as regras do mundo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { loadEngine } from './helpers.mjs';

const D = '/examples/tiny-voxels/src/content/world/', S = 32, s = 12, WATER = 30;

async function open(t, seed) {
  const [{ BIOMES }, { WorldShape }, { nearestBiome }, { TinyWorldGenerator }, { default: RNG }] =
    await loadEngine(t, `${D}biomes.ts`, `${D}shape.ts`, `${D}search.ts`, `${D}TinyWorldGenerator.ts`, '/engine/utils/rng.ts');
  const simplex = new SimplexNoise(new RNG(seed)), shape = new WorldShape(simplex, seed);
  const world = () => {
    const generator = new TinyWorldGenerator(), chunks = new Map();
    const chunk = (cx, cy, cz) => {
      const key = `${cx},${cy},${cz}`;
      if (!chunks.has(key)) {
        const blocks = new Int16Array(S ** 3).fill(-1);
        generator.generate({ size: S, startX: cx * S, startY: cy * S, startZ: cz * S, blocks, waterLevels: new Uint8Array(S ** 3), voxelsPerBlock: s, worldParams: { seed }, simplex });
        chunks.set(key, blocks);
      }
      return chunks.get(key);
    };
    return { chunk, at: (x, y, z) => chunk(x >> 5, y >> 5, z >> 5)[((y & 31) * S + (z & 31)) * S + (x & 31)] };
  };
  const places = BIOMES.map((biome) => ({ biome, spot: nearestBiome(shape, biome, s, 0, 0)[0] }));
  return { BIOMES, shape, world, places };
}

test('todo bioma existe perto do inicio, e a neve nao encosta no deserto', async (t) => {
  for (const seed of [7, 31337, 4242]) {
    const { BIOMES, shape, places } = await open(t, seed), k = (id) => BIOMES.findIndex((b) => b.id === id), w = new Float32Array(BIOMES.length);
    for (const { biome, spot } of places) {
      assert.ok(spot, `semente ${seed}: ${biome.id} nao encontrado`);
      assert.ok(Math.hypot(spot.x, spot.z) / s < 900, `semente ${seed}: ${biome.id} longe demais`);
    }
    for (let x = -900; x < 900; x += 15) for (let z = -900; z < 900; z += 15) {
      shape.biome(x, z, w);
      assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < 1e-4, 'os pesos nao somam 1');
      assert.ok(Math.min(w[k('snow')], w[k('desert')]) < 0.1, `neve com deserto em ${x},${z}`);
    }
  }
});

test('as divisas nao tem degrau: pesos e relevo mudam aos poucos', async (t) => {
  for (const seed of [7, 31337]) {
    const { BIOMES, shape } = await open(t, seed), a = new Float32Array(BIOMES.length), b = new Float32Array(BIOMES.length);
    let borders = 0, worst = 0;
    for (let i = 0; i < 40000; i++) {
      const x = ((i * 0.754877666) % 1) * 1800 - 900, z = ((i * 0.569840291) % 1) * 1800 - 900;
      shape.biome(x, z, a); shape.biome(x + 0.5, z, b);
      for (let k = 0; k < a.length; k++) assert.ok(Math.abs(a[k] - b[k]) < 0.12, `peso salta em ${x},${z}`);
      if (Math.max(...a) > 0.8) continue;
      borders++;
      // So o relevo: as plataformas de pedra e as margens tem parede de proposito.
      worst = Math.max(worst, Math.abs(shape.hills(x, z) - shape.hills(x + 0.01, z)));
    }
    assert.ok(borders > 2000);
    t.diagnostic(`semente ${seed}: o relevo sobe no maximo, em 1 cm, nas divisas: ${worst.toFixed(3)} m`);
    assert.ok(worst < 0.15, `degrau de ${worst} m`);
  }
});

test('mesma semente, mesmo mundo em qualquer ordem, em todos os biomas', async (t) => {
  const { world, places } = await open(t, 4242), first = world(), second = world(), list = [];
  for (const { spot } of places) for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) for (let y = -1; y <= 2; y++) list.push([(spot.x >> 5) + x, (Math.floor(spot.y) >> 5) + y, (spot.z >> 5) + z]);
  for (const c of list) first.chunk(...c);
  for (const c of list.reverse()) assert.deepEqual(second.chunk(...c), first.chunk(...c), `chunk ${c}`);
});

test('a agua parada nasce contida no pantano, na neve e nas cerejeiras', async (t) => {
  for (const seed of [7, 4242]) {
    const { shape, world, places } = await open(t, seed), { at } = world();
    for (const { biome, spot } of places) {
      if (!['swamp', 'snow', 'blossom'].includes(biome.id)) continue;
      let water = 0;
      const leaks = [], y0 = Math.floor(spot.y);
      for (let x = Math.floor(spot.x) - 160; x < spot.x + 160; x++) for (let z = Math.floor(spot.z) - 160; z < spot.z + 160; z++) for (let y = y0 - 30; y < y0 + 10; y++) {
        if (at(x, y, z) !== WATER) continue;
        water++;
        if (at(x, y - 1, z) === -1) leaks.push([x, y, z]);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (at(x + dx, y, z + dz) === -1) leaks.push([x, y, z]);
      }
      // Onde um riacho cai ha ar ao lado da agua, como no jardim.
      const lost = leaks.filter(([x, , z]) => {
        const mx = x / s, mz = z / s;
        return !shape.nearby(mx - 3, mz - 3, mx + 3, mz + 3).streams.some((g) => Math.min(Math.hypot(g.ax - mx, g.az - mz), Math.hypot(g.bx - mx, g.bz - mz)) < 1.8);
      });
      t.diagnostic(`semente ${seed}, ${biome.id}: ${water} voxels de agua, ${lost.length} vazando`);
      assert.equal(lost.length, 0, `semente ${seed}, ${biome.id}: ${lost.length} vazamentos, ex. ${lost.slice(0, 3).join(' | ')}`);
    }
  }
});

test('o lago do oasis nasce cheio e contido', async (t) => {
  for (const seed of [7, 4242, 31337]) {
    const { BIOMES, shape, world } = await open(t, seed), k = BIOMES.findIndex((b) => b.id === 'desert'), w = new Float32Array(BIOMES.length);
    // Os lagos do meio do deserto: na beira dele, o lago pode ser de outro bioma.
    const oases = shape.pondsNear(-700, -700, 700, 700, 0).filter((p) => { shape.biome(p.x, p.z, w); return w[k] > 0.8; }).slice(0, 3);
    assert.ok(oases.length > 0, `semente ${seed}: deserto sem oasis`);
    for (const p of oases) {
      const { at } = world(), y1 = Math.ceil(p.level * s) + 6, r = Math.ceil(p.r * 1.7 * s), cx = Math.round(p.x * s), cz = Math.round(p.z * s);
      const { streams } = shape.nearby(p.x - p.r * 2, p.z - p.r * 2, p.x + p.r * 2, p.z + p.r * 2);
      let water = 0;
      const leaks = [];
      for (let x = cx - r; x <= cx + r; x++) for (let z = cz - r; z <= cz + r; z++) for (let y = y1 - 36; y < y1; y++) {
        if (at(x, y, z) !== WATER) continue;
        water++;
        if (at(x, y - 1, z) !== -1 && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => at(x + dx, y, z + dz) !== -1)) continue;
        const mx = x / s, mz = z / s;
        if (!streams.some((g) => Math.min(Math.hypot(g.ax - mx, g.az - mz), Math.hypot(g.bx - mx, g.bz - mz)) < 1.8)) leaks.push([x, y, z]);
      }
      t.diagnostic(`semente ${seed}: oasis em ${Math.round(p.x)}, ${Math.round(p.z)} m, ${water} voxels de agua, ${leaks.length} vazando`);
      assert.ok(water > 1000, 'oasis seco');
      assert.equal(leaks.length, 0, `vaza em ${leaks.slice(0, 3).join(' | ')}`);
    }
  }
});
