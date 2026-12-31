// Corpos rigidos de voxels: massa, queda, repouso, apoio, bordas de chunk e quem anda em cima.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { loadEngine } from './helpers.mjs';
import { AIR, CORK, GRASS, LEAF, ROCK, TICK, WATER, WOOD, setupPhysics } from './physics-helpers.mjs';

const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, esperado ${b} +- ${by}`);
const floor = (x, y) => y < 0 ? ROCK : AIR;
const only = (physics) => { assert.equal(physics.bodies.size, 1); return [...physics.bodies][0]; };

test('fisica', async (t) => {
  const { make, piece: P, KinematicBody } = await setupPhysics(t);

  await t.test('massa, centro e inercia saem dos voxels e da densidade', () => {
    const cube = P.massOf(P.solidPiece(ROCK, 4), 2);
    near(cube.mass, 2500 * 8, 1e-3, 'massa em kg');
    assert.deepEqual(cube.center.toArray(), [2, 2, 2]);
    for (const i of cube.inertia.toArray()) near(i, cube.mass * 16 / 6, cube.mass * 1e-6, 'inercia de um cubo');

    // Metade pedra, metade madeira: o centro puxa para a pedra.
    const mixed = { size: [2, 1, 1], ids: Int16Array.from([ROCK, WOOD]), count: 2 }, m = P.massOf(mixed, 1);
    near(m.center.x, (2500 * 0.5 + 600 * 1.5) / 3100, 1e-6, 'centro');

    // Uma peca torta: girar os momentos principais de volta tem que dar o tensor somado a mao.
    const bent = { size: [5, 3, 2], ids: new Int16Array(30).fill(AIR), count: 0 };
    for (const [x, y, z] of [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0], [4, 0, 0], [4, 1, 0], [4, 2, 0], [4, 2, 1]]) { bent.ids[(y * 2 + z) * 5 + x] = WOOD; bent.count++; }
    const b = P.massOf(bent, 1), axis = [0, 1, 2].map((i) => new Vector3().setComponent(i, 1).applyQuaternion(b.axes));
    const want = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let y = 0, i = 0; y < 3; y++) for (let z = 0; z < 2; z++) for (let x = 0; x < 5; x++, i++) {
      if (bent.ids[i] === AIR) continue;
      const r = [x + 0.5 - b.center.x, y + 0.5 - b.center.y, z + 0.5 - b.center.z], rr = r[0] ** 2 + r[1] ** 2 + r[2] ** 2;
      for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) want[j][k] += 600 * ((j === k ? rr + 1 / 6 : 0) - r[j] * r[k]);
    }
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) {
      const got = axis.reduce((sum, a, i) => sum + b.inertia.getComponent(i) * a.getComponent(j) * a.getComponent(k), 0);
      near(got, want[j][k], 0.01, `tensor ${j}${k}`);
    }
  });

  await t.test('as caixas cobrem a peca exata, e cabem no limite quando ela e um esfarelado', () => {
    const l = { size: [3, 3, 1], ids: Int16Array.from([1, 1, 1, 1, AIR, AIR, 1, AIR, AIR]), count: 5 };
    const boxes = P.finish(P.coverWithBoxes(l, 96));
    let volume = 0;
    for (let i = 0; i < boxes.length; i += 6) volume += boxes[i + 3] * boxes[i + 4] * boxes[i + 5];
    assert.equal(volume, 5);
    const dust = P.solidPiece(LEAF, 24);
    for (let i = 0; i < dust.ids.length; i++) if ((i * 2654435761 >>> 0) % 5 < 2) dust.ids[i] = AIR;
    const rough = P.finish(P.coverWithBoxes(dust, 96));
    assert.ok(rough.length > 0 && rough.length <= 96 * 6, `${rough.length / 6} caixas`);
  });

  await t.test('cai, encosta no chao e dorme; em alta velocidade tambem nao atravessa', async () => {
    for (const speed of [0, 40, 150, 400]) {
      const w = make(floor);
      await w.physics.ready;
      const body = w.physics.spawn(P.solidPiece(ROCK, 1), new Vector3(0.5, 30, 0.5), { velocity: new Vector3(0, -speed, 0) });
      let lowest = Infinity;
      w.run(6, () => { lowest = Math.min(lowest, body.position.y); });
      assert.ok(lowest > 0.3, `a ${speed}/s desceu ate ${lowest}`);
      near(body.position.y, 0.5, 0.08, `altura a ${speed}/s`);
      assert.ok(body.sleeping, `dormiu a ${speed}/s`);
      w.physics.dispose();
    }
  });

  await t.test('uma pilha fica de pe e dorme', async () => {
    const w = make(floor);
    await w.physics.ready;
    const pile = Array.from({ length: 10 }, (_, i) => w.physics.spawn(P.solidPiece(WOOD, 1), new Vector3(0.5, 0.5 + i, 0.5)));
    const seconds = w.settle(10);
    assert.ok(seconds < 10, 'nao dormiu em 10 s');
    pile.forEach((b, i) => { near(b.position.y, 0.5 + i, 0.8, `bloco ${i}`); near(Math.hypot(b.position.x - 0.5, b.position.z - 0.5), 0, 0.15, `desvio ${i}`); });
    w.physics.dispose();
  });

  await t.test('bater no chao avisa uma vez, com a velocidade da queda; empurrar e descansar nao', async () => {
    const w = make((x, y) => y < 0 ? ROCK : AIR), hits = [];
    await w.physics.ready;
    w.physics.events.on('body:impact', (hit) => hits.push(hit));
    const body = w.physics.spawn(P.solidPiece(ROCK, 1), new Vector3(0.5, 5.5, 0.5));
    w.settle(10);
    // Cinco blocos de queda: raiz de 2gh, perto de 9,9 blocos por segundo.
    near(hits[0].speed, 9.9, 0.8, 'velocidade');
    assert.equal(hits[0].body, body);
    near(hits[0].at.y, 0, 0.3, 'embaixo do corpo');
    assert.ok(hits.length <= 2, `${hits.length} avisos`);
    hits.length = 0;
    w.run(1);
    w.physics.nudge(body, new Vector3(0, 3, 0));
    w.run(0.1);
    assert.equal(hits.length, 0, 'empurrao nao e batida');
    w.physics.dispose();
  });

  await t.test('cortar a base solta so a parte de cima, sem perder nem repetir voxel', async () => {
    // Uma torre de madeira ao lado de um muro que nao encosta nela, com capim no topo.
    const tower = (x, y, z) => y < 0 ? ROCK : x >= 0 && x < 2 && z >= 0 && z < 2 ? (y < 12 ? WOOD : y === 12 ? GRASS : AIR) : x === 5 && y < 8 ? ROCK : AIR;
    const w = make(tower), before = w.countAll(), wall = w.count(ROCK);
    await w.physics.ready;
    const detached = [];
    w.physics.events.on('body:detached', (b) => detached.push(b));
    for (const [x, z] of [[0, 0], [1, 0], [0, 1]]) { w.editor.setBlockAt(x, 3, z, AIR); w.run(0.2); }
    assert.equal(detached.length, 0, 'ainda presa por um canto');
    w.editor.setBlockAt(1, 3, 1, AIR);
    w.run(0.2);
    assert.equal(detached.length, 1);
    assert.deepEqual(detached[0].piece.size, [2, 8, 2]);
    assert.equal(detached[0].piece.count, 32);
    assert.equal(w.count(WOOD), 12, 'o toco fica');
    assert.equal(w.count(ROCK), wall);
    assert.equal(w.count(GRASS), 0, 'o capim do topo cai');
    assert.equal(w.countAll() + 32 + 4, before, 'cada voxel esta no mundo, no corpo ou foi cortado');
    w.settle(20);
    near(only(w.physics).bounds.minY, 0, 4.2, 'parou no chao ou no toco');
    w.physics.dispose();
  });

  await t.test('o que ainda se apoia nao cai: ponte pelo outro lado, arco, chunk ausente e limite', async () => {
    const bridge = (x, y, z) => y < 0 ? ROCK : z === 0 && ((x === 0 || x === 9) && y < 6 || y === 6 && x >= 0 && x <= 9) ? WOOD : AIR;
    const w = make(bridge);
    await w.physics.ready;
    w.editor.setBlockAt(0, 2, 0, AIR);
    w.run(0.5);
    assert.equal(w.physics.bodies.size, 0, 'a outra perna segura');
    w.editor.setBlockAt(9, 2, 0, AIR);
    w.run(0.5);
    assert.equal(w.physics.bodies.size, 1, 'sem as duas, cai');
    w.physics.dispose();

    // Uma viga no ar que sai do que esta carregado: nao da para saber, entao fica.
    const beam = make((x, y, z) => y < 0 ? ROCK : z === 0 && y === 6 && x >= 0 ? WOOD : AIR);
    await beam.physics.ready;
    beam.editor.setBlockAt(4, 6, 0, AIR);
    beam.run(0.5);
    assert.deepEqual([...beam.physics.bodies].map((b) => b.piece.count), [4], 'so o lado que nao alcanca a borda');
    beam.physics.dispose();

    const big = make((x, y, z) => y < 0 ? ROCK : y >= 4 && y < 14 && Math.abs(x) < 10 && Math.abs(z) < 10 ? ROCK : x === 0 && z === 0 && y < 4 ? WOOD : AIR, { options: { maxSupportVoxels: 1000 } });
    await big.physics.ready;
    big.editor.setBlockAt(0, 2, 0, AIR);
    big.run(1);
    assert.deepEqual([...big.physics.bodies].map((b) => b.piece.count), [], 'maior que o limite conta como apoiado');
    big.physics.dispose();
  });

  await t.test('agua e capim nao seguram nada', async () => {
    const w = make((x, y, z) => y < 0 ? ROCK : x === 0 && z === 0 ? (y === 0 ? WATER : y === 1 ? WOOD : y === 2 ? ROCK : AIR) : x === 1 && z === 0 && y < 3 ? GRASS : AIR);
    await w.physics.ready;
    w.editor.setBlockAt(0, 1, 0, AIR);
    w.run(0.3);
    assert.equal(only(w.physics).piece.count, 1);
    w.physics.dispose();
  });

  await t.test('arvore cortada leva a copa, mesmo encostada na copa da vizinha', async () => {
    const at = (x, y, z, tx) => x === tx && z === 0 && y < 8 ? WOOD : y >= 5 && y < 10 && Math.abs(x - tx) <= 2 && Math.abs(z) <= 2 ? LEAF : AIR;
    const w = make((x, y, z) => y < 0 ? ROCK : at(x, y, z, 0) !== AIR && x < 3 ? at(x, y, z, 0) : at(x, y, z, 5));
    const before = w.countAll();
    await w.physics.ready;
    w.editor.setBlockAt(0, 1, 0, AIR);
    w.run(0.5);
    const body = only(w.physics), ids = [...body.piece.ids];
    assert.equal(ids.filter((id) => id === WOOD).length, 6, 'o tronco inteiro acima do corte');
    assert.ok(ids.filter((id) => id === LEAF).length > 90, `${ids.filter((id) => id === LEAF).length} folhas`);
    assert.equal(w.count(WOOD), 1 + 8, 'toco e a vizinha de pe');
    assert.equal(w.countAll() + body.piece.count + 1, before);
    w.physics.dispose();
  });

  await t.test('galho preso so pelas folhas vai junto com a copa', async () => {
    const w = make((x, y, z) => y < 0 ? ROCK : x === 0 && z === 0 && y < 6 ? WOOD : x === 3 && z === 0 && y === 8 ? WOOD : y >= 5 && y < 11 && Math.abs(x) < 5 && Math.abs(z) < 5 ? LEAF : AIR, { options: { clingReach: 9 } });
    const before = w.countAll();
    await w.physics.ready;
    w.editor.setBlockAt(0, 1, 0, AIR);
    w.run(0.5);
    assert.equal([...only(w.physics).piece.ids].filter((id) => id === WOOD).length, 5);
    assert.equal(w.countAll() + only(w.physics).piece.count + 1, before);
    w.physics.dispose();
  });

  await t.test('num barranco, o chao na diagonal nao segura o tronco, mas segura encostado', async () => {
    const w = make((x, y, z) => x === 0 && z === 0 && y >= 0 && y < 7 ? WOOD : y < 0 || (x === 1 && z === 0 && y < 2) || (x > 1 && y < 5) ? ROCK : AIR);
    await w.physics.ready;
    w.editor.setBlockAt(0, 0, 0, AIR);
    w.run(0.3);
    assert.equal(w.physics.bodies.size, 0, 'encostado de lado');
    w.editor.setBlockAt(0, 1, 0, AIR);
    w.run(0.3);
    assert.equal(only(w.physics).piece.count, 5);
    w.physics.dispose();
  });

  await t.test('cavar embaixo de um corpo que dorme o acorda, e um bloco posto o segura', async () => {
    const w = make(floor);
    await w.physics.ready;
    const body = w.physics.spawn(P.solidPiece(ROCK, 1), new Vector3(0.5, 0.5, 0.5));
    assert.ok(w.settle(5) < 5);
    for (let y = -1; y >= -3; y--) w.editor.setBlockAt(0, y, 0, AIR);
    w.run(3);
    near(body.position.y, -2.5, 0.08, 'caiu no buraco');
    w.physics.dispose();
  });

  await t.test('borda de chunk: cai em cima dela, desliza por ela e nao entra no que nao carregou', async () => {
    const w = make(floor);
    await w.physics.ready;
    const edge = w.physics.spawn(P.solidPiece(ROCK, 2), new Vector3(16, 5, 0));
    const slide = w.physics.spawn(P.solidPiece(CORK, 1), new Vector3(10.5, 0.5, 8.5), { velocity: new Vector3(14, 0, 0), friction: 0 });
    let top = 0;
    w.run(1, () => { top = Math.max(top, slide.position.y); });
    assert.ok(slide.position.x > 17, `passou da emenda: ${slide.position.x}`);
    assert.ok(top < 0.7, `tropecou na emenda: ${top}`);
    w.settle(5);
    near(edge.position.y, 1, 0.1, 'na borda');

    // O chao acaba em x = 48: dali em diante nao ha chunk. O corpo espera, e depois sai do mundo.
    const lost = w.physics.spawn(P.solidPiece(ROCK, 1), new Vector3(60.5, 20, 0.5));
    w.run(5);
    near(lost.position.y, 20, 1e-6, 'parado onde nao ha chunk');
    w.run(20);
    assert.ok(!w.physics.bodies.has(lost), 'e removido depois de um tempo');
    w.physics.dispose();
  });

  await t.test('empurrao de explosao lanca, inclusive o que ainda vai se soltar', async () => {
    const w = make((x, y, z) => y < 0 ? ROCK : x === 0 && z === 0 && y < 6 ? WOOD : AIR);
    await w.physics.ready;
    const loose = w.physics.spawn(P.solidPiece(WOOD, 1), new Vector3(3.5, 0.5, 0.5));
    w.run(1);
    w.editor.setBlockAt(0, 1, 0, AIR);
    w.physics.push(new Vector3(-1, 2, 0.5), 8, 12);
    w.run(0.3);
    assert.ok(loose.velocity.x > 1, `vx ${loose.velocity.x}`);
    const thrown = [...w.physics.bodies].find((b) => b !== loose);
    assert.ok(thrown.velocity.x > 1, `solto depois: vx ${thrown.velocity.x}`);
    w.physics.dispose();
  });

  await t.test('um raio acha o corpo mais perto e passa ao lado do que nao toca', async () => {
    const w = make(floor);
    const far = w.physics.spawn(P.solidPiece(WOOD, 1), new Vector3(9.5, 0.5, 0.5)), close = w.physics.spawn(P.solidPiece(WOOD, 1), new Vector3(5.5, 0.5, 0.5));
    const eye = new Vector3(0.5, 0.5, 0.5), hit = w.physics.raycast(eye, new Vector3(1, 0, 0), 20);
    assert.equal(hit.body, close);
    near(hit.distance, 4.5, 0.11, 'distancia');
    assert.equal(w.physics.raycast(eye, new Vector3(1, 0, 0), 3), null);
    assert.equal(w.physics.raycast(new Vector3(0.5, 2.5, 0.5), new Vector3(1, 0, 0), 20), null);
    w.physics.remove(close);
    assert.equal(w.physics.raycast(eye, new Vector3(1, 0, 0), 20).body, far);
    await w.physics.ready;
    w.physics.dispose();
  });

  await t.test('limite de corpos, mundo parado e troca de mundo', async () => {
    const w = make(floor, { options: { maxBodies: 5 } });
    await w.physics.ready;
    for (let i = 0; i < 9; i++) w.physics.spawn(P.solidPiece(WOOD, 1), new Vector3(i * 2 - 8.5, 3, 0.5));
    assert.equal(w.physics.bodies.size, 5);
    w.world.timePaused = true;
    w.run(1);
    for (const b of w.physics.bodies) assert.equal(b.position.y, 3);
    w.world.events.emit('world:clear');
    assert.equal(w.physics.bodies.size, 0);
    assert.equal(w.world.obstacles, null);
    w.physics.dispose();
    assert.equal(w.world.onVoxelEdit, null);
  });

  await t.test('quem anda pisa num corpo e e barrado por ele', async () => {
    const w = make(floor);
    await w.physics.ready;
    w.physics.spawn(P.solidPiece(ROCK, 2), new Vector3(1, 1, 1));
    w.settle(5);
    const at = (x, y, z) => { const b = new KinematicBody({ dimensions: { width: 0.6, height: 1.8 }, eyeHeight: 1.6 }); b.position.set(x, y + 1.6, z); return b; };
    const down = at(1, 3, 1).moveAndCollide(w.world, 0, -3, 0);
    near(down.y, -1, 0.26, 'para em cima');
    assert.ok(down.onGround);
    near(at(-2, 0.1, 1).moveAndCollide(w.world, 4, 0, 0).x, 1.7, 0.26, 'para na lateral');
    assert.ok(at(1, 1, 1).checkCollisionAt(new Vector3(1, 2.6, 1), w.world));
    w.physics.dispose();
  });
});

test('o jogador empurra o leve e nao move o pesado', async (t) => {
  const { make, piece: P } = await setupPhysics(t);
  const [{ default: Player }] = await loadEngine(t, '/engine/player/Player.ts');
  for (const [id, moves] of [[CORK, true], [ROCK, false]]) {
    const w = make(floor);
    Object.assign(w.world, { setDebugMode() {}, setUnderwater() {}, isPointUnderwater: () => false, getWaterLevel: () => 0, isDesiredAt: () => true });
    const player = new Player({ camera: new PerspectiveCamera(), world: w.world, mode: 'normal' });
    w.physics.dispose();
    const physics = new w.physics.constructor(w.world, { jobBudgetMs: 50, terrainBudgetMs: 50 }, null, player);
    await physics.ready;
    player.body.position.set(0.5, player.body.eyeHeight, 0.5);
    const body = physics.spawn(P.solidPiece(id, 1), new Vector3(3.5, 0.5, 0.5));
    for (let i = 0; i < 60; i++) physics.update(TICK);
    const from = body.position.x;
    for (let i = 0; i < 180; i++) {
      player.body.velocity.x = 0.07;
      player.move();
      physics.update(TICK);
    }
    const moved = body.position.x - from;
    assert.ok(moves ? moved > 0.8 : moved < 0.05, `${id === CORK ? 'leve' : 'pesado'} andou ${moved}`);
    physics.dispose();
  }
});

test('sem a opcao, o runtime nao carrega nada da fisica', () => {
  const runtime = readFileSync(new URL('../engine/runtime/EngineRuntime.ts', import.meta.url), 'utf8');
  for (const [line] of runtime.matchAll(/^import .*physics\/(PhysicsWorld|voxelPhysics).*$/gm)) assert.match(line, /^import type/);
});
