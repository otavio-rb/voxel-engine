// O som do que o jogador faz e do que cai: material de cada bloco, cadencia dos passos, limite de sons e volumes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { loadEngine } from './helpers.mjs';
import { setupPhysics } from './physics-helpers.mjs';

const T = '/examples/tiny-voxels/src/', TICK = 1000 / 60;

test('todo bloco tem um material, e todo material soa ao quebrar, por e pisar', async (t) => {
  const [{ registerBlocks, TinyBlockType: B }, { MATERIALS, materialOf, touchOf }, { TONE }, { SOUNDS }, { blockRegistry }] = await loadEngine(t,
    `${T}content/blocks.ts`, `${T}content/materials.ts`, `${T}content/world/palette.ts`, `${T}sounds.ts`, '/engine/blocks/BlockRegistry.ts');
  registerBlocks();
  const blocks = blockRegistry.getAll(), used = new Map();
  assert.ok(blocks.length > 200, `${blocks.length}`);
  for (const { id, name } of blocks) {
    const material = materialOf(id);
    assert.ok(MATERIALS.includes(material), `${name}: ${material}`);
    used.set(material, (used.get(material) ?? 0) + 1);
  }
  t.diagnostic([...used].map(([m, n]) => `${m} ${n}`).join(', '));
  for (const material of MATERIALS) {
    assert.ok(used.has(material), `nenhum bloco de ${material}`);
    for (const how of ['break', 'place', 'step']) assert.ok(SOUNDS[touchOf(how, material)], `${how}:${material}`);
  }
  const expected = {
    grass: [TONE.grassMid, TONE.bladeTip, TONE.mossDeep, B.LushGrass], dirt: [TONE.soilMid, TONE.pathDark, B.RichSoil], sand: [TONE.sand, TONE.sandDeep],
    snow: [TONE.snowLight], stone: [TONE.stoneMid, TONE.wallLight, TONE.rockTan, TONE.clayRed, TONE.marbleMid, B.Marble], wood: [TONE.barkSwamp, TONE.plank, TONE.beamMid, B.DeepOak],
    leaves: [TONE.leafPalm, TONE.pineDark, TONE.thatchMid, TONE.fernDark], glass: [B.Glass, TONE.iceMid, TONE.crystalBlue], brick: [B.RedBrick, TONE.tileMid],
    metal: [B.Steel, TONE.copperMid], cloth: [TONE.clothRed], water: [B.ClearWater, B.LavaCore, 117, 126], gravel: [B.Gravel]
  };
  for (const [material, ids] of Object.entries(expected)) for (const id of ids) assert.equal(materialOf(id), material, blockRegistry.get(id)?.name);
  // Pedra e o padrao: um tom novo que caia nele sem ser pedra tem que aparecer aqui.
  const strange = Object.keys(TONE).filter((name) => materialOf(TONE[name]) === 'stone' && !/^(stone|cave|wall|mortar|rock|clay|slate|marble)/.test(name));
  assert.deepEqual(strange, []);
  // Um bloco que ninguem listou.
  blockRegistry.register({ id: 254, name: 'novo', color: 0 });
  assert.equal(materialOf(254), 'stone');
});

/** Um jogador de verdade, com o andar do Tiny Voxels, e o que o `Footwork` ouve dele. */
async function walker(t) {
  const [{ default: Player }, { playerBody }, { applyBody }, { Footwork }] = await loadEngine(t,
    '/engine/player/Player.ts', `${T}config.ts`, `${T}plugins/body.ts`, `${T}plugins/foley.ts`);
  return (s, height = () => 64) => {
    const top = (x, z) => Math.round(height(x / s, z / s) * s), solid = (x, y, z) => y < top(x, z);
    const world = { getBlock: (x, y, z) => solid(x, y, z) ? 1 : -1, isBlockSolid: solid, setUnderwater() {} };
    const player = new Player({ camera: new PerspectiveCamera(75, 1.78, 0.1, 1000), world, mode: 'normal', voxelsPerBlock: s });
    applyBody(player, 1.1);
    player.teleport(0.5, top(0, 0) + player.body.eyeHeight + 0.001, 0.5, 0, 0);
    player.setLock(true);
    const feet = new Footwork(), gait = playerBody(1.1).gait;
    const run = (seconds, ...keys) => {
      for (const k of ['w', 'shift', 'control', ' ']) keys.includes(k) ? player.onKeyDown(k) : player.onKeyUp(k);
      const heard = [], from = player.body.position.z;
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        player.update(TICK);
        player.render(0, TICK);
        const { body } = player, p = body.position;
        const stance = { x: p.x / s, z: p.z / s, feet: (p.y - body.eyeHeight) / s, strides: player.strides, grounded: body.isGrounded, wet: 0, walk: gait.walk };
        for (const move of feet.next(player.collides ? stance : null, 1 / 60)) heard.push({ ...move, at: i / 60 });
      }
      return { heard, metres: Math.abs(player.body.position.z - from) / s, of: (move) => heard.filter((h) => h.move === move) };
    };
    return { player, run, gait };
  };
}

test('passos: seguem a distancia, apertam e crescem ao correr, e calam parado, no ar e voando', async (t) => {
  const make = await walker(t);
  for (const s of [12, 25]) {
    const { player, run, gait } = make(s);
    run(1);
    assert.equal(run(2).heard.length, 0, 'parado');
    const pace = {};
    for (const [name, speed, ...keys] of [['walk', gait.walk, 'w'], ['run', gait.run, 'w', 'control'], ['crouch', gait.crouch, 'w', 'shift']]) {
      run(0.5, ...keys);
      const got = run(6, ...keys), steps = got.of('step'), length = gait.step + gait.stepPerSpeed * speed;
      assert.equal(got.heard.length, steps.length, `${name}: so passos`);
      assert.ok(Math.abs(steps.length - got.metres / length) <= 1.01, `${name}: ${steps.length} passos em ${got.metres} m`);
      const gaps = steps.slice(1).map((h, i) => h.at - steps[i].at);
      assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.04, `${name}: ritmo irregular ${gaps}`);
      pace[name] = { rate: steps.length / 6, force: steps.at(-1).force };
    }
    t.diagnostic(`${s} voxels/m: ${Object.entries(pace).map(([k, v]) => `${k} ${v.rate.toFixed(2)}/s forca ${v.force.toFixed(2)}`).join(', ')}`);
    assert.ok(pace.run.rate > pace.walk.rate && pace.walk.rate > pace.crouch.rate);
    assert.ok(pace.run.force > 1.3 * pace.walk.force && pace.crouch.force < 0.6 * pace.walk.force);
    run(1);
    player.setMode('debug');
    assert.equal(run(2, 'w').heard.length, 0, 'voando');
  }
});

test('pulo e queda: um de cada, mais forte de mais alto, e escada nao e queda', async (t) => {
  const make = await walker(t);
  const flat = make(12);
  flat.run(1);
  const hop = flat.run(0.2, ' ').heard.concat(flat.run(1).heard);
  assert.deepEqual(hop.map((h) => h.move), ['jump', 'land']);
  const fall = (metres) => {
    const { run } = make(12, (_x, z) => (z < -1 ? 64 - metres : 64));
    run(0.5);
    return run(3, 'w').of('land');
  };
  const [low, high] = [fall(2), fall(5)];
  assert.equal(low.length, 1);
  assert.equal(high.length, 1);
  assert.ok(hop[1].force < low[0].force && low[0].force < high[0].force, `${hop[1].force} ${low[0].force} ${high[0].force}`);
  const stairs = make(12, (_x, z) => 64 + Math.floor(z / 0.6) * 0.25);
  stairs.run(0.5);
  const down = stairs.run(3, 'w');
  assert.ok(down.of('step').length > 4 && down.of('land').length === 0 && down.of('jump').length === 0, JSON.stringify(down.heard));
});

test('agua: mergulho, bracadas e saida, uma vez cada, sem tremer na superficie', async (t) => {
  const [{ Footwork }] = await loadEngine(t, `${T}plugins/foley.ts`);
  const feet = new Footwork(), heard = [];
  let x = 0, y = 3;
  const tick = (wet, dx = 0, dy = 0) => {
    x += dx; y += dy;
    heard.push(...feet.next({ x, z: 0, feet: y, strides: 0, grounded: false, wet, walk: 2 }, 1 / 60).map((h) => h.move));
  };
  tick(0);
  for (let i = 0; i < 30; i++) tick(0, 0, -0.1);
  for (let i = 0; i < 180; i++) tick(1, 0.028);
  // Boiando no limite.
  for (let i = 0; i < 120; i++) tick(i % 20 < 10 ? 0.4 : 0.15);
  const calm = heard.filter((h) => h === 'splash' || h === 'emerge').length;
  assert.deepEqual(heard.slice(0, 4), ['splash', 'stroke', 'stroke', 'stroke']);
  assert.ok(calm <= 5, heard.join(' '));
  // Um teletransporte nao e uma queda.
  const jumped = new Footwork();
  jumped.next({ x: 0, z: 0, feet: 80, strides: 0, grounded: false, wet: 0, walk: 2 }, 1 / 60);
  assert.deepEqual(jumped.next({ x: 0, z: 0, feet: 10, strides: 0, grounded: true, wet: 0, walk: 2 }, 1 / 60), []);
});

test('limite: centenas de pedacos num quadro viram poucos sons, e o primeiro nao espera', async (t) => {
  const [{ SoundGroup }, { pickVariant }] = await loadEngine(t, `${T}plugins/foley.ts`, '/engine/audio/SpatialAudio.ts');
  const played = [], group = new SoundGroup((sound, at, options) => played.push({ sound, at, ...options }), 140, 2);
  const names = ['break:stone', 'break:wood', 'break:leaves', 'break:dirt'];
  for (let i = 0; i < 400; i++) group.add(names[i % 4], { x: i, y: 0, z: 0 }, 0.2 + (i % 4) * 0.1);
  group.update(TICK);
  assert.deepEqual(played.map((p) => p.sound), ['break:dirt', 'break:leaves']);
  for (const p of played) assert.ok(p.gain <= 0.5 * 1.5 + 1e-9, `${p.gain}`);
  // Um segundo inteiro de chuva de pedacos.
  played.length = 0;
  for (let i = 0; i < 60; i++) { for (const name of names) group.add(name, { x: 0, y: 0, z: 0 }, 0.3); group.update(TICK); }
  assert.ok(played.length >= 10 && played.length <= 16, `${played.length}`);
  // Sozinho, um som sai com o volume dele.
  played.length = 0;
  for (let i = 0; i < 20; i++) group.update(TICK);
  played.length = 0;
  group.add('break:wood', { x: 0, y: 0, z: 0 }, 0.3);
  group.update(TICK);
  assert.ok(played.length === 1 && Math.abs(played[0].gain - 0.3) < 1e-9);

  for (const count of [2, 3, 5]) {
    const seen = new Set();
    let last;
    for (let i = 0; i < 300; i++) {
      const pick = pickVariant(count, last, (i * 0.618) % 1);
      assert.ok(pick !== last && pick >= 0 && pick < count);
      seen.add(last = pick);
    }
    assert.equal(seen.size, count);
  }
  assert.equal(pickVariant(1, 0, 0.9), 0);
});

test('volumes: passo abaixo de por, por abaixo de quebrar, sem encostar no limitador', async (t) => {
  const [{ SOUNDS }, { FOLEY, loudest }, { MATERIALS }] = await loadEngine(t, `${T}sounds.ts`, `${T}foley.ts`, `${T}content/materials.ts`);
  const rate = 32000, db = (v) => 20 * Math.log10(v);
  const measure = (name) => {
    const { make, variants = 1, gain = 1 } = SOUNDS[name];
    let heard = 0, peak = 0;
    for (let v = 0; v < variants; v++) {
      const out = make(rate, v);
      heard = Math.max(heard, loudest(out, rate) * gain);
      for (const x of out) peak = Math.max(peak, Math.abs(x) * gain);
      if (name in FOLEY) assert.ok(Math.abs(out[0]) < 0.02 && Math.abs(out[out.length - 1]) < 0.001, `${name}: estalo na borda`);
    }
    return { heard: db(heard), peak: db(peak) };
  };
  const ambient = Object.fromEntries(['wind', 'leaves', 'brook', 'waterfall', 'bird:thrush'].map((n) => [n, measure(n)]));
  t.diagnostic(`ambiente: ${Object.entries(ambient).map(([n, m]) => `${n} ${m.heard.toFixed(1)} dB`).join(', ')}`);
  const got = Object.fromEntries(Object.keys(FOLEY).map((n) => [n, measure(n)]));
  for (const [name, { heard, peak }] of Object.entries(got)) t.diagnostic(`${name}: ${heard.toFixed(1)} dB, pico ${peak.toFixed(1)} dB`);
  for (const m of MATERIALS) {
    const [step, place, crack] = ['step', 'place', 'break'].map((how) => got[`${how}:${m}`]);
    assert.ok(step.heard < place.heard - 3 && place.heard < crack.heard - 2, `${m}: ${step.heard} ${place.heard} ${crack.heard}`);
    // Quebrar nunca passa da cachoeira, e o passo fica abaixo do vento cheio.
    assert.ok(crack.heard < ambient.waterfall.heard - 4 && step.heard < ambient.wind.heard - 3, m);
    assert.ok(crack.peak < -9 && place.peak < -9 && step.peak < -9, m);
  }
  assert.ok(got.treefall.heard < ambient.waterfall.heard && got.explosion.peak < 0);
});

test('fisica: a arvore range, tomba com um estrondo, e o resto nao vira metralhadora', async (t) => {
  const D = `${T}content/`, S = 12;
  const { make, mods: [{ registerTerrainContent }, { TONE }, { FoleyPlugin }, { EventEmitter }] } = await setupPhysics(t,
    [`${D}terrain.ts`, `${D}world/palette.ts`, `${T}plugins/foley.ts`, '/engine/core/EventEmitter.ts']);
  registerTerrainContent();
  const block = (x, y, z) => {
    if (y < 0) return TONE.soilMid;
    if (y < 40 && Math.hypot(x, z) < 3) return TONE.barkMid;
    return y >= 30 && Math.hypot(x, y - 40, z) < 12 ? TONE.leafGreen : -1;
  };
  const w = make(block, { size: 32, reach: 3, scale: S, options: { maxDistance: 40 } });
  await w.physics.ready;
  const bus = new EventEmitter(), heard = [], ear = { x: 0, y: 14, z: 40 };
  new FoleyPlugin().setup({
    player: null, world: w.world, physics: w.physics, voxelsPerBlock: S, on: (event, fn) => bus.on(event, fn),
    sound: { ear, play: (sound, at, options) => heard.push({ sound, at, ...options }) }
  });
  bus.emit('voxel:edit', { action: 'remove', material: TONE.barkMid, position: { x: 0, y: 6, z: 3 }, normal: { x: 0, y: 0, z: 1 }, radius: 2.4 });
  for (let y = 5; y < 8; y++) for (let z = -4; z <= 4; z++) for (let x = -4; x <= 4; x++) if (w.world.getBlock(x, y, z) !== -1) w.editor.setBlockAt(x, y, z, -1);
  const tick = () => bus.emit('fixedUpdate', { deltaMs: TICK });
  w.run(0.3, tick);
  const [tree] = w.physics.bodies;
  assert.ok(tree, 'a arvore nao se soltou');
  w.physics.nudge(tree, new Vector3(0.9 * S, 0, 0), new Vector3(tree.position.x, tree.bounds.maxY, tree.position.z));
  w.run(6, tick);
  const names = heard.map((h) => h.sound);
  t.diagnostic(names.join(' '));
  assert.equal(names[0], 'break:wood');
  assert.equal(names.filter((n) => n === 'creak').length, 1);
  assert.ok(names.indexOf('treefall') > names.indexOf('creak'), 'sem estrondo');
  assert.ok(names.length < 25, `${names.length} sons`);
  for (const h of heard) assert.ok(h.gain > 0 && h.gain < 2 && h.rate > 0.5 && h.rate < 1.5 && Number.isFinite(h.at.x + h.at.y + h.at.z), JSON.stringify(h));
  w.physics.dispose();
});
