// Modelos de mini voxels, bichos e particulas de ambiente, num mundo de mentira sem GPU.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { loadEngine } from './helpers.mjs';

const near = (a, b, tolerance = 1e-4) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);

/** Chao plano: solido abaixo de `floor`. `solid` e `fluid` acrescentam o que o teste quiser. */
function fakeWorld(VoxelModelInstance, { m = 10, floor = 0, solid = () => false, fluid = () => false } = {}) {
  const entities = new Set();
  const world = {
    voxelsPerBlock: m, viewpoint: new Vector3(1e5, 0, 1e5), loaded: true,
    isBlockSolid: (x, y, z) => (y < floor && !fluid(x, y, z)) || solid(x, y, z),
    isBlockFluid: fluid,
    getBlock: (x, y, z) => (world.isBlockSolid(x, y, z) ? 1 : -1),
    isColumnLoaded: () => world.loaded,
    models: { live: 0, spawn(model) { this.live++; return new VoxelModelInstance(model); }, release() { this.live--; } },
    getEntityManager: () => ({
      add: (e) => entities.add(e),
      remove: (e) => { if (entities.delete(e)) e.dispose(); }
    }),
    entities
  };
  return world;
}

const PATHS = {
  sculpt: '/engine/models/VoxelSculpt.ts', model: '/engine/models/VoxelModel.ts', instance: '/engine/models/VoxelModelInstance.ts',
  entity: '/engine/entities/VoxelEntity.ts', behaviors: '/engine/entities/behaviors.ts', spawner: '/engine/entities/EntitySpawner.ts',
  registry: '/engine/entities/EntityRegistry.ts', particles: '/engine/effects/VoxelParticles.ts', blocks: '/engine/effects/BlockParticles.ts',
  creatures: '/examples/tiny-voxels/src/content/creatures/models.ts'
};

test('modelos, bichos e folhas', async (t) => {
  const e = Object.assign({}, ...await loadEngine(t, ...Object.values(PATHS)));
  const { VoxelSculpt, VoxelModel, VoxelModelInstance } = e;
  const cube = () => new VoxelSculpt().set(0, 0, 0, 0xffffff);
  const clips = { idle: { seconds: 1, pose() {} }, walk: { seconds: 1, pose() {} } };
  const simple = () => new VoxelModel({ id: 'cubo', voxelSize: 0.1, parts: { corpo: { voxels: new VoxelSculpt().box(-1, 0, -1, 1, 2, 1, 0xffffff) } }, clips });

  await t.test('VoxelSculpt guarda cor e brilho, espelha e recusa voxel longe demais', () => {
    const s = new VoxelSculpt().set(2, 1, 0, 0xffeedd, 1).set(0, 0, 0, 0x000001);
    const seen = [];
    s.mirrored().each((...v) => seen.push(v));
    assert.deepEqual(seen, [[-2, 1, 0, 0xffeedd, 1], [0, 0, 0, 1, 0]].map((v) => v.map((n) => n + 0)));
    s.paint((x) => (x === 2 ? 0x112233 : undefined));
    s.each((x, _y, _z, color, glow) => { if (x === 2) assert.deepEqual([color, glow], [0x112233, 1]); });
    assert.throws(() => s.set(600, 0, 0, 0));
    assert.throws(() => s.set(0, 1.5, 0, 0), /quebrada/);
  });

  await t.test('a malha so tem as faces expostas, viradas para fora', () => {
    const one = new VoxelModel({ id: 'um', voxelSize: 1, parts: { a: { voxels: cube() } } });
    const two = new VoxelModel({ id: 'dois', voxelSize: 1, parts: { a: { voxels: cube().set(1, 0, 0, 0) } } });
    assert.equal(one.buildGeometry().getAttribute('position').count, 6 * 4);
    const g = two.buildGeometry(), p = g.getAttribute('position'), n = g.getAttribute('aNormal'), index = g.getIndex();
    assert.equal(p.count, 10 * 4);
    const at = (a, i) => new Vector3(a.getX(i), a.getY(i), a.getZ(i));
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => at(p, index.getX(i + k)));
      const facing = b.sub(a).cross(c.sub(a)).dot(at(n, index.getX(i)));
      assert.ok(facing > 0, `triangulo ${i / 3} virado para dentro`);
    }
  });

  await t.test('erros de montagem dizem qual e a peca', () => {
    const parts = { filho: { voxels: cube(), parent: 'pai' }, pai: { voxels: cube() } };
    assert.throws(() => new VoxelModel({ id: 'x', voxelSize: 1, parts }), /'filho'.*'pai'/);
    assert.throws(() => new VoxelModel({ id: 'x', voxelSize: 1, parts: { a: { voxels: new VoxelSculpt() } } }), /nenhum voxel/);
    assert.throws(() => new VoxelModelInstance(simple()).play('nada'), /'nada'/);
  });

  await t.test('peca gira no proprio pivo e leva a filha junto', () => {
    const model = new VoxelModel({
      id: 'braco', voxelSize: 0.5,
      parts: { braco: { voxels: cube(), pivot: [0, 2, 0] }, mao: { voxels: cube(), parent: 'braco' } },
      clips: { gira: { seconds: 1, pose: (_t, pose) => pose.rotate('braco', Math.PI / 2) } }
    });
    const instance = new VoxelModelInstance(model), out = new Float32Array(24);
    instance.position.set(100, 0, 0);
    instance.yaw = 0;
    instance.play('gira');
    instance.advance(0.1);
    instance.writeMatrices(out, 0, 2); // 0,5 bloco x 2 unidades: um voxel do modelo vale 1 unidade
    const apply = (o, [x, y, z]) => [0, 4, 8].map((r) => out[o + r] * x + out[o + r + 1] * y + out[o + r + 2] * z + out[o + r + 3]);
    for (const o of [0, 12]) {
      apply(o, [0, 2, 0]).forEach((v, i) => near(v, [100, 2, 0][i]));
      apply(o, [0, 2, 1]).forEach((v, i) => near(v, [100, 1, 0][i])); // +X abaixa a frente
    }
  });

  await t.test('animacao sem loop para no fim, com loop da a volta', () => {
    const model = new VoxelModel({ id: 'porta', voxelSize: 1, parts: { a: { voxels: cube() } }, clips: { abre: { seconds: 1, loop: false, pose() {} }, roda: { seconds: 1, pose() {} } } });
    const instance = new VoxelModelInstance(model);
    instance.play('abre'); instance.advance(5);
    assert.equal(instance.phase, 1);
    instance.play('roda'); instance.advance(1.25);
    near(instance.phase, 0.25);
  });

  await t.test('bicho de medidas quebradas continua inteiro', () => {
    const doe = e.quadruped('corca', { coat: 1, belly: 2, leg: 3, ears: 4, muzzle: 5, voxelSize: 0.032, legs: 12, girth: 3.6, length: 18, neck: 7, tail: 'short', tailTip: 6, spots: 7 });
    assert.ok(doe.max[2] - doe.min[2] < 1, `${doe.max[2] - doe.min[2]} m de comprimento`);
  });

  await t.test('todos os bichos tem as animacoes e ficam com os pes no chao', () => {
    const colors = { body: 1, belly: 2, wing: 3, tip: 4, beak: 5 };
    const wild = { coat: 1, belly: 2, leg: 3, ears: 4, muzzle: 5, voxelSize: 0.03, legs: 8, girth: 3, length: 14, neck: 4, tail: 'short', tailTip: 6 };
    for (const model of [e.bird('a', colors), e.butterfly('b', 1, 2), e.rabbit('c', 1, 2), e.quadruped('d', wild), e.duck('e', { head: 1, body: 2, chest: 3, wing: 4 }), e.fish('f', 1, 2)]) {
      assert.ok(model.min[1] >= -0.001, `${model.id} comeca em ${model.min[1]}`);
      const instance = new VoxelModelInstance(model), out = new Float32Array(model.partCount * 12);
      for (const name of model.clips.keys()) {
        instance.play(name);
        for (let i = 0; i < 20; i++) instance.advance(0.07);
        instance.writeMatrices(out, 0, 25);
        assert.ok(out.every(Number.isFinite), `${model.id}/${name}`);
      }
    }
  });

  const walk = (options = {}) => new e.WalkBehavior({ speed: 2, rest: [0, 0.1], clips: { idle: ['idle'], walk: 'walk' }, ...options });
  const run = (entity, seconds, each = () => {}) => { for (let i = 0; i < seconds * 60; i++) { entity.update(1000 / 60); each(); } };

  await t.test('quem anda fica no chao e nao atravessa parede nem entra na agua', () => {
    const world = fakeWorld(VoxelModelInstance, {
      solid: (x, y) => x > 30 && y < 40, fluid: (x, y) => x < -30 && y < 0 && y > -20
    });
    for (let n = 0; n < 6; n++) {
      const entity = new e.VoxelEntity(world, { model: simple(), behavior: walk() });
      entity.position.set(0, 0, 0);
      let moved = 0;
      run(entity, 40, () => {
        moved = Math.max(moved, entity.position.length());
        near(entity.position.y, 0, 0.01);
        assert.ok(entity.position.x < 31.01 && entity.position.x > -30.01, `saiu em ${entity.position.x}`);
      });
      assert.ok(moved > 10, 'nao saiu do lugar');
    }
  });

  await t.test('quem anda cai, sobe degrau e foge de quem chega perto', () => {
    const world = fakeWorld(VoxelModelInstance);
    const entity = new e.VoxelEntity(world, { model: simple(), behavior: walk({ fear: 4, fleeSpeed: 5 }) });
    entity.position.set(0, 50, 0);
    run(entity, 3);
    near(entity.position.y, 0, 0.01);
    world.viewpoint = entity.position.clone().add(new Vector3(10, 0, 0));
    run(entity, 3);
    assert.ok(entity.position.distanceTo(world.viewpoint) > 40, 'nao fugiu');

    const stairs = fakeWorld(VoxelModelInstance, { solid: (x, y, z) => y < Math.floor(Math.hypot(x, z) / 10) });
    const climber = new e.VoxelEntity(stairs, { model: simple(), behavior: walk() });
    climber.position.set(0, 0, 0);
    let top = 0;
    run(climber, 60, () => { top = Math.max(top, climber.position.y); });
    assert.ok(top > 1.5, `so subiu ${top}`);
  });

  await t.test('fora da area carregada, espera em vez de cair', () => {
    const world = fakeWorld(VoxelModelInstance);
    world.loaded = false;
    const entity = new e.VoxelEntity(world, { model: simple(), behavior: walk() });
    entity.position.set(0, 50, 0);
    run(entity, 2);
    assert.equal(entity.position.y, 50);
  });

  await t.test('quem voa nao entra em solido, pousa e levanta voo', () => {
    const world = fakeWorld(VoxelModelInstance, { solid: (x, y, z) => Math.hypot(x - 40, z) < 8 && y < 60 });
    const entity = new e.VoxelEntity(world, {
      model: simple(), behavior: new e.FlyBehavior({ speed: 3, altitude: [1, 4], range: 8, perchAfter: [2, 4], perchFor: [1, 2], clips: { fly: 'walk', perch: ['idle'] } })
    });
    entity.position.set(0, 20, 0);
    let perched = 0, took = 0, was = false;
    run(entity, 90, () => {
      const { x, y, z } = entity.position, now = entity.visual.playing === 'idle';
      assert.ok(!world.isBlockSolid(Math.floor(x), Math.floor(y), Math.floor(z)), `dentro de um solido em ${[x, y, z]}`);
      if (now && !was) perched++;
      if (!now && was) took++;
      was = now;
    });
    assert.ok(perched > 1 && took > 0, `pousou ${perched}, levantou ${took}`);
  });

  await t.test('peixe fica na agua, pato na superficie, e fora dela somem', () => {
    const fluid = (x, y, z) => y < 0 && y >= -20 && Math.hypot(x, z) < 40;
    const world = fakeWorld(VoxelModelInstance, { fluid });
    const swim = (surface) => new e.VoxelEntity(world, { model: simple(), behavior: new e.SwimBehavior({ speed: 0.8, surface, draft: 0.05, clips: { swim: 'walk' } }) });
    const fish = swim(false), duck = swim(true);
    fish.position.set(0, -10, 0);
    duck.position.set(0, -1, 0);
    run(fish, 60, () => assert.ok(fluid(...fish.position.toArray().map(Math.floor)), `peixe fora da agua em ${fish.position.toArray()}`));
    run(duck, 60, () => { near(duck.position.y, -0.5, 0.7); assert.ok(fluid(Math.floor(duck.position.x), -1, Math.floor(duck.position.z)), 'pato em terra'); });
    const lost = swim(false);
    lost.position.set(200, 3, 0);
    run(lost, 6);
    assert.ok(lost.expired);
  });

  await t.test('EntitySpawner enche ate o maximo e tira quem ficou longe', () => {
    const world = fakeWorld(VoxelModelInstance), registry = new e.EntityRegistry();
    registry.register('bicho', (w) => new e.VoxelEntity(w, { model: simple(), behavior: walk() }));
    world.viewpoint = new Vector3(0, 5, 0);
    const spawner = new e.EntitySpawner(world, registry, new PerspectiveCamera(), { distance: [3, 12] })
      .add({ type: 'bicho', max: 7, group: [2, 3], habitat: e.onGround() });
    const spin = (n) => { for (let i = 0; i < n; i++) spawner.update(200); };
    spin(30);
    assert.equal(spawner.census().bicho, 7);
    for (const entity of world.entities) assert.equal(entity.position.y, 0);
    const before = [...world.entities];
    world.viewpoint = new Vector3(900, 5, 0);
    spin(30);
    assert.equal(spawner.census().bicho, 7);
    assert.ok(before.every((old) => !world.entities.has(old)));
    spawner.clear();
    spawner.share = 0.4;
    spin(30);
    assert.equal(spawner.census().bicho, 3, 'share encolhe a populacao');
    spawner.enabled = false;
    spawner.clear();
    spin(5);
    assert.equal(world.entities.size, 0);
    assert.equal(world.models.live, 0, 'sobrou modelo sem dono');
  });

  await t.test('folha cai devagar, segue o vento e pousa deitada', () => {
    const world = fakeWorld(VoxelModelInstance);
    const particles = new e.VoxelParticles(new Object3D(), world);
    particles.wind = (_x, _z, _time, out) => { out.x = 1; out.z = 0; };
    particles.emit({ position: { x: 0, y: 30, z: 0 }, color: 1, size: 1, shape: [1, 0.2, 1], gravity: 0.05, drag: 0.9, drift: 1, spin: 0.1, lifetime: 1e4 });
    const [leaf] = particles.particles;
    for (let i = 0; i < 60; i++) particles.update(1000 / 60);
    assert.ok(leaf.position.y > 15, 'caiu como pedra');
    for (let i = 0; i < 1200; i++) particles.update(1000 / 60);
    near(leaf.position.y, 0.1, 1e-3);
    assert.ok(leaf.position.x > 5, 'nao seguiu o vento');
    near(new Vector3(0, 1, 0).applyQuaternion(leaf.rotation).y, 1);
  });

  await t.test('BlockParticles so solta de bloco com regra e vao livre', () => {
    // Uma laje de folhas em y = 20 e outra em y = 10, com so um voxel de vao abaixo dela.
    const block = (_x, y) => (y === 20 ? 5 : y === 10 ? 5 : y === 8 ? 7 : -1);
    const world = { voxelsPerBlock: 10, getBlock: block }, out = [];
    const make = (clearance) => new e.BlockParticles(world, { emit: (p) => out.push(p.position) }, { radius: 2, height: [-3, 3], samplesPerSecond: 6000 })
      .add({ blocks: [5], clearance, emit: (x, y, z) => ({ position: { x, y, z }, color: 1 }) });
    make(0.5).update(1000, { x: 0, y: 15, z: 0 });
    assert.ok(out.length > 20 && out.every((p) => p.y === 19.5), `${out.length} folhas`);
    out.length = 0;
    make(0).update(1000, { x: 0, y: 15, z: 0 });
    assert.ok(out.some((p) => p.y === 9.5) && out.some((p) => p.y === 19.5));
    out.length = 0;
    const off = make(0);
    off.enabled = false;
    off.update(1000, { x: 0, y: 15, z: 0 });
    assert.equal(out.length, 0);
  });
});
