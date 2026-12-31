// Toda arvore dos biomas, cortada no tronco, sai inteira da grade: nem copa, nem galho, nem cipo no ar.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setupPhysics } from './physics-helpers.mjs';

const GROUND = 34, SOIL = 1, SEEDS = 6;

test('as arvores dos biomas tombam inteiras', async (t) => {
  const { make, blockRegistry, mods: [{ BlockType: B, registerBlocks, isLog }, { Planter }, { physicsPlugin }] } = await setupPhysics(t,
    ['/examples/shared/content/blocks.ts', '/examples/shared/content/generators/overworldTrees.ts', '/examples/shared/plugins/physics.ts']);
  registerBlocks();
  const trees = {
    oak: (p, d) => p.oak(0, GROUND, 0, d, B.Wood, B.OrangeLeaves, B.RedLeaves), greatOak: (p, d) => p.greatOak(0, GROUND, 0, d, B.Wood, B.YellowLeaves),
    birch: (p, d) => p.birch(0, GROUND, 0, d), slender: (p, d) => p.slender(0, GROUND, 0, d, B.BirchLog, B.YellowLeaves),
    cherry: (p, d) => p.cherry(0, GROUND, 0, d), weepingCherry: (p, d) => p.weepingCherry(0, GROUND, 0, d),
    widePine: (p, d) => p.pine(0, GROUND, 0, d, true, true), pine: (p, d) => p.pine(0, GROUND, 0, d, false, false),
    acacia: (p, d) => p.acacia(0, GROUND, 0, d), jungleGiant: (p, d) => p.jungleGiant(0, GROUND, 0, d), jungleTree: (p, d) => p.jungleTree(0, GROUND, 0, d),
    palm: (p, d) => p.palm(0, GROUND, 0, d), mangrove: (p, d) => p.mangrove(0, GROUND, 0, d)
  };
  for (const [name, plant] of Object.entries(trees)) await t.test(name, async () => {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const cells = new Map(), key = (x, y, z) => `${x},${y},${z}`, ground = () => GROUND;
      const get = (x, y, z) => cells.get(key(x, y, z)) ?? (y <= GROUND ? SOIL : -1);
      const chunk = { startX: -40, endX: 40, startY: 0, endY: 80, startZ: -40, endZ: 40, getBlock: get, setBlock: (x, y, z, id) => cells.set(key(x, y, z), id) };
      const planter = new Planter(chunk, seed, ground);
      plant(planter, planter.dice(0, 0, 7));
      // O corte: a camada logo acima das raizes, onde so resta o tronco.
      const cut = name === 'jungleGiant' ? GROUND + 5 : name === 'mangrove' ? GROUND + 4 : GROUND + 2;
      const w = make(get, { options: { maxDistance: 200 } });
      await w.physics.ready;
      physicsPlugin({ material: B.Wood, isTrunk: isLog, hangs: (id) => id === B.CaveVine }).setup({
        physics: w.physics, world: w.world, voxelsPerBlock: 1, camera: { position: { x: 5, y: GROUND + 2, z: 5 } }, commands: { register() {} }
      });
      for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) if (isLog(w.world.getBlock(x, cut, z))) w.editor.setBlockAt(x, cut, z, -1);
      for (let i = 0; i < 20; i++) w.physics.update(1000 / 60);
      const left = [...cells.keys()].map((k) => k.split(',').map(Number)).filter(([x, y, z]) => y > cut && w.world.getBlock(x, y, z) !== -1)
        .map(([x, y, z]) => `${blockRegistry.get(w.world.getBlock(x, y, z)).name} ${x},${y - GROUND},${z}`);
      assert.deepEqual(left, [], `semente ${seed}: ficou no ar`);
      assert.ok(w.physics.bodies.size >= 1, 'virou corpo');
      w.physics.dispose();
    }
  });
});
