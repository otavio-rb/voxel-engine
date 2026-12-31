// As construcoes do tiny-voxels: cada bioma com as suas, inteiras dentro da caixa que declaram, de pe e com entrada.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { loadEngine } from './helpers.mjs';

const D = '/examples/tiny-voxels/src/content/world/', S = 8, SEEDS = [7, 4242, 31337];
const closers = [];
let m;
before(async () => {
  m = Object.assign({}, ...await loadEngine({ after: (f) => closers.push(f) }, `${D}structures/index.ts`, `${D}shape.ts`, `${D}biomes.ts`, `${D}search.ts`, `${D}TinyWorldGenerator.ts`, `${D}palette.ts`));
  m.RNG = (await loadEngine({ after: (f) => closers.push(f) }, '/engine/utils/rng.ts'))[0].default;
});
after(() => Promise.all(closers.map((f) => f())));
const shapeOf = (seed) => new m.WorldShape(new SimplexNoise(new m.RNG(seed)), seed);

/** A construcao em voxels, com `pad` metros de folga em volta da caixa. */
function build(def, salt, pad = 0) {
  const high = def.yard ? Math.max(def.high, 3.9) : def.high, h = Math.ceil((def.half + pad) * S), lo = Math.floor((Math.min(def.low, def.yard ? -1 : 0) - pad) * S), hi = Math.ceil((high + pad) * S), n = h * 2, ny = hi - lo, ids = new Int16Array(n * n * ny).fill(-2);
  const v = { salt };
  for (let y = 0, i = 0; y < ny; y++) for (let z = 0; z < n; z++) for (let x = 0; x < n; x++, i++) {
    v.x = (x - h + 0.5) / S; v.y = (y + lo + 0.5) / S; v.z = (z - h + 0.5) / S; v.wx = x; v.wy = y + 500; v.wz = z;
    ids[i] = def.at(v);
    // O terreiro acompanha o chao; aqui o chao e plano.
    if (ids[i] === -2 && def.yard && v.y > -1 && v.y < 3.9) ids[i] = def.yard(v);
  }
  return { ids, n, ny, h, lo };
}

test('todo bioma tem um marco e pelo menos tres construcoes menores, e nomes nao se repetem', () => {
  for (const b of m.BIOMES) {
    const { large, small } = m.architectureOf(b.id);
    assert.ok(large.length >= 1 && small.length >= 3, b.id);
  }
  const names = m.STRUCTURES.flatMap((d) => [d.id, ...d.aliases]);
  for (const d of m.STRUCTURES) for (const name of [d.id, d.name, ...d.aliases]) assert.equal(m.findStructure(name), d, name);
  assert.ok(new Set(names).size >= m.STRUCTURES.length * 2 - 4);
  assert.ok(m.STRUCTURES.length >= 35);
});

test('nenhuma construcao passa da caixa que declara, e nada flutua', () => {
  for (const def of m.STRUCTURES) {
    const salt = 4242, { ids, n, ny, h, lo } = build(def, salt, 0.5), tones = new Set(Object.values(m.TONE)), seen = new Uint8Array(ids.length), queue = [];
    let solid = 0, loose = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      assert.ok(id === -2 || id === -1 || id === 30 || tones.has(id), `${def.id}: id ${id}`);
      if (id < 0) continue;
      const y = Math.floor(i / (n * n)), z = Math.floor(i / n) % n, x = i % n, Y = (y + lo + 0.5) / S;
      assert.ok(Y < (def.yard ? Math.max(def.high, 3.9) : def.high) + 1 / S && Math.abs(x - h + 0.5) / S < def.half + 1 / S && Math.abs(z - h + 0.5) / S < def.half + 1 / S,
        `${def.id} passa da caixa em ${[(x - h) / S, Y, (z - h) / S]}`);
      solid++;
      if (Y < 0.2) { seen[i] = 1; if (Y > 0) queue.push(i); }
    }
    // Por faces, arestas e quinas: escoras inclinadas so se tocam na diagonal.
    while (queue.length) {
      const i = queue.pop();
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const j = i + a * n * n + b * n + c;
        if (ids[j] >= 0 && !seen[j]) { seen[j] = 1; queue.push(j); }
      }
    }
    for (let i = 0; i < ids.length; i++) if (ids[i] >= 0 && !seen[i]) loose++;
    assert.ok(solid > 100, `${def.id} vazia`);
    // Uma ou outra folha pode sobrar solta; uma lampada ou um telhado, nao.
    assert.ok(loose / solid < 0.003, `${def.id}: ${loose} de ${solid} voxels soltos no ar`);
    if (process.env.SOLTOS) console.log(def.id, loose, solid);
  }
});

test('no mundo, cada construcao nasce no seu bioma, seca, e as vizinhas sao diferentes', () => {
  const kinds = new Set();
  for (const seed of SEEDS) {
    const shape = shapeOf(seed), sites = shape.sitesNear(-420, -420, 420, 420, 0);
    let twins = 0, pairs = 0;
    for (const site of sites) {
      if (site.def.half <= 1) continue;
      kinds.add(site.def.id);
      const w = shape.biome(site.x, site.z);
      assert.ok(m.BIOMES.some((b, i) => w[i] > 0 && [...m.architectureOf(b.id).large, ...m.architectureOf(b.id).small].includes(site.def)), `${site.def.id} fora do bioma`);
      if (!site.def.wades && site.def.id !== 'longship' && site.r < 8) assert.ok(shape.column(site.x, site.z).water === -Infinity, `${site.def.id} na agua`);
      for (const o of sites) if (o !== site && o.place !== site.place && Math.hypot(o.x - site.x, o.z - site.z) < 45) { pairs++; if (o.def === site.def) twins++; }
      for (const o of sites) if (o !== site && o.def.half > 1 && site.def.half > 1) assert.ok(Math.hypot(o.x - site.x, o.z - site.z) > o.r + site.r - 1, `${site.def.id} em cima de ${o.def.id}`);
    }
    assert.ok(twins / pairs < 0.12, `semente ${seed}: ${twins} pares iguais de ${pairs}`);
  }
  assert.ok(kinds.size > 28, `so ${kinds.size} tipos: ${[...kinds]}`);
});

test('/estrutura acha cada tipo e um lugar seco de onde ve-lo', () => {
  const shape = shapeOf(4242), missing = [];
  for (const def of m.STRUCTURES) {
    const site = shape.nearestSite(def, 0, 0, 3000);
    if (!site) { missing.push(def.id); continue; }
    const views = m.viewsOf(shape, site, S);
    assert.ok(views.length > 0, `sem lugar para ver ${def.id}`);
    const c = shape.column((views[0].x + 0.5) / S, (views[0].z + 0.5) / S);
    assert.equal(c.water, -Infinity, def.id);
  }
  assert.deepEqual(missing, []);
});

test('o chao em volta nao e aplainado: so o piso e cortado, e nunca se ergue terra', () => {
  for (const seed of SEEDS) {
    const shape = shapeOf(seed);
    for (const site of shape.sitesNear(-300, -300, 300, 300, 0).filter((q) => q.def.foot)) for (let i = 0; i < 24; i++) {
      const a = i * 0.262, r = site.r + 2, x = site.x + Math.cos(a) * r, z = site.z + Math.sin(a) * r, near = shape.nearby(x, z, x, z);
      const mine = shape.column(x, z, near).ground, wild = shape.column(x, z, { ...near, sites: near.sites.filter((q) => q !== site) }).ground;
      assert.ok(mine <= wild + 0.6, `${site.def.id} ergueu o chao em ${mine - wild}`);
    }
  }
});
