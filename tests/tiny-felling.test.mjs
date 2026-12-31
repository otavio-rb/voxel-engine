// Toda arvore do Tiny Voxels cai com poucos golpes parados no tronco, no pincel de fabrica, e cai inteira.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { setupPhysics } from './physics-helpers.mjs';

const D = '/examples/tiny-voxels/src/', S = 12, SIZE = 32, GROUND = 0;

test('as arvores do Tiny Voxels tombam', async (t) => {
  const { make, blockRegistry, mods: [{ registerTerrainContent }, { SPECIES }, { Plan }, { Dice }, { Felling }, { physicsPlugin }, { isTrunk }, { BRUSH_RADII, DEFAULT_BRUSH }, { TONE }] } = await setupPhysics(t, [
    `${D}content/terrain.ts`, `${D}content/world/trees.ts`, `${D}content/world/plan.ts`, `${D}content/world/noise.ts`, `${D}plugins/felling.ts`,
    '/examples/shared/plugins/physics.ts', `${D}content/world/palette.ts`, `${D}brush.ts`, `${D}content/world/palette.ts`]);
  registerTerrainContent();
  const names = Object.keys(SPECIES).filter((n) => n !== 'spire');
  for (const name of names) await t.test(name, async () => {
    for (const seed of [1, 2]) {
      const plan = new Plan(S), chunks = new Map();
      SPECIES[name](plan, new Dice(seed, 5, 99), 0.04, 0, 0.04, 1);
      const block = (x, y, z) => {
        if (y < GROUND) return TONE.soilMid;
        const cx = x >> 5, cy = y >> 5, cz = z >> 5, key = `${cx},${cy},${cz}`;
        let c = chunks.get(key);
        if (!c) { chunks.set(key, c = { blocks: new Int16Array(SIZE ** 3).fill(-1), size: SIZE, x0: cx * SIZE, y0: cy * SIZE, z0: cz * SIZE, salt: 7 }); plan.draw(c); }
        return c.blocks[((y & 31) * SIZE + (z & 31)) * SIZE + (x & 31)];
      };
      const w = make(block, { size: SIZE, reach: 3, scale: S, options: { maxDistance: 40 } });
      await w.physics.ready;
      physicsPlugin({ material: 1, isTrunk }).setup({ physics: w.physics, world: w.world, voxelsPerBlock: S, camera: { position: new Vector3(0, 14, 30) }, commands: { register() {} } });
      const solid = () => { let n = 0; for (let y = 34; y < 150; y++) for (let z = -80; z < 80; z++) for (let x = -80; x < 80; x++) if (blockRegistry.isSolid(w.world.getBlock(x, y, z))) n++; return n; };
      const before = solid();
      const felling = new Felling((x, y, z) => w.world.getBlock(x, y, z), S), r = BRUSH_RADII[DEFAULT_BRUSH] * S;
      // A altura do peito; no mangue, acima das raizes.
      const y = Math.round((name === 'mangrove' ? 2 : 0.95) * S);
      // Mira o meio do primeiro tronco inteiro que ve; ha arvores com dois ou tres.
      const aim = () => {
        const cells = [];
        for (let z = -20; z <= 20; z++) for (let x = -20; x <= 20; x++) if (isTrunk(w.world.getBlock(x, y, z))) cells.push([x, z]);
        if (!cells.length) return null;
        const near = cells.filter(([a, b]) => Math.hypot(a - cells[0][0], b - cells[0][1]) < 7), x = Math.round(near.reduce((q, [a]) => q + a, 0) / near.length);
        const front = near.filter(([a]) => a === x).map(([, b]) => b);
        return front.length ? { x, z: Math.max(...front) } : { x: near[0][0], z: near[0][1] };
      };
      let blows = 0;
      while (blows < 12) {
        const hit = aim();
        if (!hit) break;
        const { x, z } = hit;
        const edit = { center: new Vector3(x + 0.5, y + 0.5, z + 1), radius: r };
        felling.chop(edit, { x, y, z });
        {
          const { center: c, radius: q } = edit;
          for (let a = Math.floor(c.y - q); a <= c.y + q; a++) for (let b = Math.floor(c.z - q); b <= c.z + q; b++) for (let d = Math.floor(c.x - q); d <= c.x + q; d++)
            if ((d + 0.5 - c.x) ** 2 + (a + 0.5 - c.y) ** 2 + (b + 0.5 - c.z) ** 2 < q * q && w.world.getBlock(d, a, b) !== -1) w.editor.setBlockAt(d, a, b, -1);
        }
        blows++;
        w.run(0.6);
      }
      w.run(+(process.env.MAIS ?? 1));
      const left = solid();
      assert.ok(w.physics.bodies.size >= 1, `semente ${seed}: nao caiu em ${blows} golpes`);
      assert.ok(blows <= (name === 'slate' ? 9 : 5), `semente ${seed}: ${blows} golpes`);
      assert.ok(left <= Math.max(6, before * 0.01), `semente ${seed}: ${left} de ${before} voxels ficaram no ar`);
      if (process.env.VER) console.log(name, seed, 'golpes', blows, 'corpos', w.physics.bodies.size, 'no ar', left, 'de', before);
      w.physics.dispose();
    }
  });
});
