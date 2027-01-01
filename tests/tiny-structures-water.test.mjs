// Construcoes que ficam dentro d'agua, como palafitas e naufragios: o lago passa por baixo delas e nao vaza.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine } from './helpers.mjs';
import { waterfalls } from './waterfall-helpers.mjs';

const s = 12, WATER = 30, SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

test('a agua embaixo das construcoes fica contida, parada ou acordada', async (t) => {
  const k = await waterfalls(t), [{ STRUCTURES }] = await loadEngine(t, '/examples/tiny-voxels/src/content/world/structures/index.ts');
  const wading = STRUCTURES.filter((d) => d.wades);
  assert.ok(wading.length > 0);
  for (const { id } of wading) {
    let wetSites = 0;
    for (const seed of [4242, 7]) {
      const w = k.open(seed, s), def = STRUCTURES.find((d) => d.id === id), { shape } = w;
      const site = shape.sitesNear(-900, -900, 900, 900, 0).find((q) => q.def.id === def.id && shape.pondsNear(q.x, q.z, q.x, q.z, 22).some((p) => Math.hypot(p.x - q.x, p.z - q.z) < p.r + q.r * 0.6));
      if (!site) continue;
      wetSites++;
      const r = Math.ceil((site.r + 1) * s), cx = Math.round(site.x * s), cz = Math.round(site.z * s), y1 = Math.ceil((site.level + 1.5) * s), y0 = y1 - 5 * s, m = site.r + 3;
      const { streams } = shape.nearby(site.x - m, site.z - m, site.x + m, site.z + m), leaks = [], bricks = new Set();
      const count = () => { let n = 0; for (let x = cx - r; x <= cx + r; x++) for (let z = cz - r; z <= cz + r; z++) for (let y = y0; y < y1; y++) if (k.ids.isWater(w.at(x, y, z))) n++; return n; };
      const before = count();
      for (let x = cx - r; x <= cx + r; x++) for (let z = cz - r; z <= cz + r; z++) for (let y = y0; y < y1; y++) {
        if (w.at(x, y, z) !== WATER) continue;
        // So a pele da agua: os bricks dela e que poderiam correr.
        if (w.at(x, y + 1, z) === -1) bricks.add(`${x >> 3},${y >> 3},${z >> 3}`);
        if (w.at(x, y - 1, z) !== -1 && SIDES.every(([dx, dz]) => w.at(x + dx, y, z + dz) !== -1)) continue;
        if (!streams.some((g) => Math.min(Math.hypot(g.ax - x / s, g.az - z / s), Math.hypot(g.bx - x / s, g.bz - z / s)) < 1.8)) leaks.push([x, y, z]);
      }
      assert.equal(leaks.length, 0, `${id}, semente ${seed}: ${leaks.length} vazamentos, ex. ${leaks.slice(0, 3).join(' | ')}`);
      const a = k.simulate(w);
      for (const b of bricks) a.load(...b.split(',').map(Number), true);
      a.step(200);
      const after = count();
      t.diagnostic(`${id}, semente ${seed}: ${before} voxels de agua, ${after} depois de 200 passos acordada`);
      assert.ok(Math.abs(after - before) <= before * 0.02 + 50, `${id}, semente ${seed}: de ${before} para ${after}`);
    }
    if (!wetSites) t.diagnostic(`${id}: nenhuma dentro de um lago nas duas sementes`);
  }
});
