import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { loadEngine } from './helpers.mjs';

test('/water, /lava e /spring poem o que dizem, avisam quando nao cabe e nao prendem o jogador', async (t) => {
  const [{ FluidPlugin }, { registerBlocks, TinyBlockType: B }, { VOXELS_PER_BLOCK: s, PLAYER_BODY }, { ChunkStore }, { WorldEditor }, { CommandRegistry }, { BRUSH_RADII }] =
    await loadEngine(t, '/examples/tiny-voxels/src/plugins/fluid.ts', '/examples/tiny-voxels/src/content/blocks.ts', '/examples/tiny-voxels/src/config.ts',
      '/engine/world/ChunkStore.ts', '/engine/world/WorldEditor.ts', '/engine/runtime/CommandRegistry.ts', '/examples/tiny-voxels/src/brush.ts');
  registerBlocks();

  const S = 32, FLOOR = 0;
  const setup = () => {
    const store = new ChunkStore(S, true, true);
    for (let cy = -4; cy < 8; cy++) for (let cz = -6; cz < 6; cz++) for (let cx = -6; cx < 6; cx++) {
      store.adopt({ chunkKey: store.chunkKey(cx * S, cy * S, cz * S), borders: {}, chunkData: {
        blocks: new Int16Array(S ** 3).fill(cy < 0 ? B.Marble : -1), waterLevels: new Uint8Array(S ** 3), startX: cx * S, startY: cy * S, startZ: cz * S } });
    }
    const renderer = { voxelChanged() {}, rebuild() {}, editsDone() {}, chunkRewritten() {} };
    const editor = new WorldEditor(store, renderer, { fluidCA: null, volumeFluids: null, fluidMode: 'none', chunkYMin: -4, chunkYMax: 7 });
    const count = (id) => { let n = 0; for (const c of store.loaded.values()) for (const b of c.data.blocks) if (b === id) n++; return n; };

    const commands = new CommandRegistry(), said = [], camera = new PerspectiveCamera();
    const eyes = PLAYER_BODY.eyes * s, dimensions = { width: PLAYER_BODY.width * s, height: PLAYER_BODY.height * s };
    camera.position.set(0.5, FLOOR + eyes, 0.5);
    const world = { getBlock: (x, y, z) => store.getBlock(x, y, z), editSphere: (...a) => editor.editSphere(...a) };
    const ctx = { world, camera, commands, voxelsPerBlock: s, interaction: { reach: 8 * s }, emitToMain: (_type, { text }) => said.push(text),
      player: { body: { position: camera.position, eyeHeight: eyes, dimensions } } };
    new FluidPlugin().setup(ctx);
    const run = (line) => { const [name, ...args] = line.split(' '); commands.execute(name, args, ctx); return said.at(-1); };
    const inside = (id) => {
      const w = dimensions.width / 2;
      for (let y = FLOOR; y < FLOOR + dimensions.height; y++) for (let x = Math.floor(0.5 - w); x < 0.5 + w; x++) for (let z = Math.floor(0.5 - w); z < 0.5 + w; z++) if (store.getBlock(x, y, z) === id) return true;
      return false;
    };
    return { camera, count, run, inside };
  };

  const max = BRUSH_RADII.at(-1), number = (text) => Number(/([\d.]+) voxels/.exec(text)?.[1].replaceAll('.', '') ?? 0);
  for (const [name, id] of [['/water', B.ClearWater], ['/lava', B.LavaCore], ['/spring', B.WaterSpring]]) {
    for (const radius of [0.1, max]) {
      const w = setup();
      w.camera.lookAt(new Vector3(0.5, FLOOR, 3 * s));
      const text = w.run(`${name} ${radius}`), n = w.count(id);
      assert.ok(n > 0, `${name} ${radius} nao pos nada`);
      assert.equal(number(text), n, 'o chat diz quantos voxels entraram');
      assert.ok(!w.inside(B.WaterSpring));
    }
    const w = setup();
    w.camera.lookAt(new Vector3(0.5, FLOOR, 0.5));
    w.run(`${name} ${max}`);
    assert.ok(!w.inside(B.WaterSpring), 'nascente em cima do jogador');
    const flooded = setup();
    flooded.camera.lookAt(new Vector3(0.5, FLOOR, 3 * s));
    flooded.run(`/water ${max}`);
    assert.match(flooded.run(`${name} 0.1`), /Nada foi colocado/, 'cheio de agua');
    const before = w.count(id);
    for (const bad of ['abc', '-1', '0']) assert.match(w.run(`${name} ${bad}`), /^Uso: /);
    assert.equal(w.count(id), before);

    const huge = setup(), limit = setup();
    for (const [x, r] of [[huge, 50], [limit, max]]) { x.camera.lookAt(new Vector3(0.5, FLOOR, 3 * s)); x.run(`${name} ${r}`); }
    assert.equal(huge.count(id), limit.count(id), 'raio enorme fica no maximo');
  }
});
