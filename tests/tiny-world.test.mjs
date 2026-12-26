// O mundo do tiny-voxels: igual em qualquer ordem de carga, objetos inteiros entre chunks, agua contida.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { loadEngine } from './helpers.mjs';

const S = 32, WATER = 30;
const D = '/examples/tiny-voxels/src/content/world/';
const index = (x, y, z) => (y * S + z) * S + x;

async function world(t, seed, s) {
  const [{ TinyWorldGenerator, treeIn }, { WorldShape }, { findSpawn }, { default: RNG }] =
    await loadEngine(t, `${D}TinyWorldGenerator.ts`, `${D}shape.ts`, `${D}spawn.ts`, '/engine/utils/rng.ts');
  const simplex = new SimplexNoise(new RNG(seed));
  const open = () => {
    const generator = new TinyWorldGenerator(), chunks = new Map();
    const chunk = (cx, cy, cz) => {
      const key = `${cx},${cy},${cz}`;
      if (!chunks.has(key)) {
        const blocks = new Int16Array(S ** 3).fill(-1);
        generator.generate({ size: S, startX: cx * S, startY: cy * S, startZ: cz * S, blocks, waterLevels: new Uint8Array(S ** 3),
          voxelsPerBlock: s, worldParams: { seed }, simplex });
        chunks.set(key, blocks);
      }
      return chunks.get(key);
    };
    const at = (x, y, z) => chunk(x >> 5, y >> 5, z >> 5)[index(x & 31, y & 31, z & 31)];
    return { chunk, at };
  };
  return { open, shape: new WorldShape(simplex, seed), treeIn, findSpawn };
}

for (const s of [25, 12]) test(`${s} voxels por metro: a ordem de carga nao muda o mundo`, async (t) => {
  const { open, shape } = await world(t, 7, s);
  const pond = shape.pondsNear(-60, -60, 60, 60, 0)[0], cave = shape.cavesNear(0, 0, 1, 1)[0].chamber;
  const list = [];
  for (const [p, y, r] of [[pond, pond.level, 3], [cave, cave.y, 1]]) {
    const cx = Math.floor(p.x * s / S), cy = Math.floor(y * s / S), cz = Math.floor(p.z * s / S);
    for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) for (let k = -1; k <= 2; k++) list.push([cx + x, cy + k, cz + z]);
  }
  const first = open(), second = open();
  for (const c of list) first.chunk(...c);
  // De tras para a frente, e com o cache do gerador pisado por um lugar distante no meio do caminho.
  list.reverse().forEach((c, i) => { if (i % 7 === 0) second.chunk(c[0] + 400 + i, c[1], c[2]); second.chunk(...c); });
  let solid = 0;
  for (const c of list) {
    assert.deepEqual(second.chunk(...c), first.chunk(...c), `chunk ${c}`);
    solid += first.chunk(...c).some(b => b >= 0);
  }
  assert.ok(solid > list.length / 3);
});

test('uma arvore sai inteira atravessando varios chunks', async (t) => {
  const s = 25, { open, shape, treeIn } = await world(t, 7, s), w = open();
  let checked = 0;
  for (let cx = -4; cx < 4; cx++) for (let cz = -4; cz < 4 && checked < 6; cz++) {
    const tree = treeIn(shape, s, cx, cz);
    if (!tree) continue;
    checked++;
    assert.ok(tree.maxY - tree.minY > 1.5 * S, 'arvore menor que o esperado');
    // O centro de cada peca, acima do chao, tem que existir no mundo, qualquer que seja o chunk.
    for (const p of tree.parts) {
      const x = p.kind ? p.x : (p.x0 + p.x1) / 2, y = p.kind ? p.y : (p.y0 + p.y1) / 2, z = p.kind ? p.z : (p.z0 + p.z1) / 2;
      const found = [0, 1].some(d => w.at(Math.floor(x), Math.floor(y) - d, Math.floor(z)) >= 0);
      assert.ok(found, `peca faltando em ${[x, y, z].map(Math.round)}`);
    }
  }
  assert.equal(checked, 6);
});

test('os lagos nascem contidos: so ha ar ao lado da agua onde um riacho cai', async (t) => {
  const s = 25;
  for (const seed of [7, 31337]) {
    const { open, shape } = await world(t, seed, s), w = open();
    let water = 0, leaks = [];
    for (const p of shape.pondsNear(-45, -45, 45, 45, 0).slice(0, 4)) {
      const y = Math.floor(p.level * s), r = Math.ceil(p.r * 1.5 * s);
      const near = shape.nearby(p.x - p.r * 2, p.z - p.r * 2, p.x + p.r * 2, p.z + p.r * 2);
      for (let x = Math.round(p.x * s) - r; x <= Math.round(p.x * s) + r; x += 1) for (let z = Math.round(p.z * s) - r; z <= Math.round(p.z * s) + r; z += 1) {
        if (w.at(x, y, z) !== WATER) continue;
        water++;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (w.at(x + dx, y, z + dz) !== -1) continue;
          const mx = x / s, mz = z / s;
          if (!near.streams.some(g => Math.min(Math.hypot(g.ax - mx, g.az - mz), Math.hypot(g.bx - mx, g.bz - mz)) < 1.6)) leaks.push([x, y, z]);
        }
      }
    }
    assert.ok(water > 5000, `pouca agua: ${water}`);
    assert.equal(leaks.length, 0, `semente ${seed}: ${leaks.length} vazamentos, ex. ${leaks.slice(0, 3).join(' | ')}`);
  }
});

test('o nascimento e em chao firme, com espaco para o corpo e agua por perto', async (t) => {
  const s = 25;
  for (const seed of [7, 4242, 1001, 31337, 90210]) {
    const { open, shape, findSpawn } = await world(t, seed, s), w = open(), p = findSpawn(seed, s);
    let y = p.y;
    while (w.at(p.x, y, p.z) < 0) y--;
    assert.ok(Math.abs(y / s - shape.ground((p.x + .5) / s, (p.z + .5) / s)) < 0.15, 'nao caiu no chao');
    // Ate 13 m: a engine procura o chao descendo, e uma copa em cima viraria o chao.
    for (let k = 1; k <= 13 * s; k++) assert.equal(w.at(p.x, y + k, p.z), -1, `semente ${seed}: algo em cima do jogador`);
    assert.ok(shape.pondsNear(p.x / s, p.z / s, p.x / s, p.z / s, 12).length > 0);
  }
});

test('da para entrar em toda caverna andando, da boca ate perto da camara', async (t) => {
  const s = 25;
  for (const seed of [7, 31337, 4242]) {
    const { open, shape } = await world(t, seed, s), w = open();
    for (const cave of shape.cavesNear(-10, -10, 10, 10).filter(c => c.entrance).slice(0, 5)) {
      const path = cave.paths[0];
      for (let i = 1; i < path.length - 2; i++) {
        const { x, y, z } = path[i];
        // Um corpo de 0,5 x 1,8 m cabe em algum lugar da largura do tunel, depois de subir degraus de ate 0,4 m.
        const fits = (ox, oz) => {
          for (let h = 0.4; h < 1.85; h += 0.12) for (const [dx, dz] of [[0, 0], [.25, .25], [-.25, .25], [.25, -.25], [-.25, -.25]]) {
            if (w.at(Math.floor((x + ox + dx) * s), Math.floor((y + h) * s), Math.floor((z + oz + dz) * s)) >= 0) return false;
          }
          return true;
        };
        assert.ok([0, -.2, .2, -.4, .4].some(a => [0, -.2, .2, -.4, .4].some(b => fits(a, b))), `semente ${seed}, ponto ${i} de ${path.length}`);
      }
    }
  }
});

for (const s of [25, 12]) test(`${s} voxels por metro: todo voxel de capim esta preso ao chao`, async (t) => {
  const { open, shape } = await world(t, 7, s), { at } = open();
  const [{ TONE }] = await loadEngine(t, `${D}palette.ts`);
  const blades = new Set(Object.entries(TONE).filter(([name]) => name.startsWith('blade')).map(([, id]) => id));
  let seen = 0, tall = 0;
  for (let cx = -4; cx < 4; cx++) for (let cz = -4; cz < 4; cz++) {
    // Chunks espalhados pelo mundo: assim o teste passa por jardim, bosque e campo.
    const x0 = cx * 9 * S, z0 = cz * 9 * S, ground = Math.floor(shape.column((x0 + 16) / s, (z0 + 16) / s).ground * s);
    for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) for (let y = ground - 12, run = 0; y < ground + 30; y++) {
      if (!blades.has(at(x0 + x, y, z0 + z))) { run = 0; continue; }
      seen++; tall = Math.max(tall, ++run);
      const held = at(x0 + x, y - 1, z0 + z) >= 0 || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) =>
        blades.has(at(x0 + x + dx, y, z0 + z + dz)) && at(x0 + x + dx, y - 1, z0 + z + dz) >= 0);
      assert.ok(held, `voxel de capim solto em ${x0 + x},${y},${z0 + z}`);
    }
  }
  assert.ok(seen > 1000 && tall >= 3, `capim de menos: ${seen} voxels, o mais alto com ${tall}`);
});

test('os ids dos tons nao invadem os da agua corrente', async (t) => {
  const [{ TONE }, { RUN }, { isWater }] = await loadEngine(t, `${D}palette.ts`, '/examples/tiny-voxels/src/content/currents.ts', '/examples/tiny-voxels/src/content/currents.ts');
  for (const [name, id] of Object.entries(TONE)) assert.ok(id < RUN && !isWater(id), `${name} usa o id ${id}, da agua`);
});
