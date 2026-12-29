// A camera em primeira pessoa num mundo de voxel pequeno: mesma medida, em metros, do mundo de blocos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Euler, PerspectiveCamera } from 'three';
import { loadEngine } from './helpers.mjs';

const euler = new Euler();
const ground = (height) => ({
  getBlock: (x, y, z) => y < height(x, z) ? 1 : -1, isBlockSolid: (x, y, z) => y < height(x, z), setUnderwater() {}, setDebugMode() {}
});

/** Anda por `seconds`, a 60 Hz de fisica e `hz` de tela. Alturas em metros, angulos em graus. */
function walk(Player, s, height, { keys = ['w'], seconds = 4, hz = 180, followGround = s > 1 } = {}) {
  const camera = new PerspectiveCamera(75, 1.78, 0.1, 1000);
  const p = new Player({ camera, world: ground(height), mode: 'normal', voxelsPerBlock: s, followGround, stepHeight: Math.round(0.4 * s) });
  p.teleport(0.5, height(0, 0) + p.body.eyeHeight + 0.001, 0.5, 0, 0);
  p.setLock(true);
  for (const k of keys) p.onKeyDown(k);
  const frames = [], per = hz / 60;
  for (let i = 0; i < seconds * hz; i++) {
    if (i % per === 0) p.update(1000 / 60);
    p.render((i % per) * 1000 / hz, 1000 / hz);
    const aim = camera.position.y / s;
    p.applyViewEffects();
    euler.setFromQuaternion(camera.quaternion, 'YXZ');
    if (i > hz / 2) frames.push({ aim, y: camera.position.y / s, roll: euler.z * 180 / Math.PI, pitch: euler.x * 180 / Math.PI, grounded: p.isGrounded, body: p.body.position.y / s, z: p.body.position.z / s });
    p.clearViewEffects();
  }
  return { frames, player: p };
}
const biggest = (frames, k) => Math.max(...frames.slice(1).map((f, i) => Math.abs(f[k] - frames[i][k])));
const peak = (frames, k) => Math.max(...frames.map(f => Math.abs(f[k])));

test('o balanco de passo e igual com qualquer tamanho de voxel', async (t) => {
  const [{ default: Player }] = await loadEngine(t, '/engine/player/Player.ts');
  const blocks = walk(Player, 1, () => 64).frames;
  assert.ok(peak(blocks, 'roll') > 0.2 && peak(blocks, 'roll') < 0.4);
  for (const s of [25, 12]) {
    const small = walk(Player, s, () => 64 * s).frames;
    small.forEach((f, i) => { for (const k of ['y', 'roll', 'pitch', 'z']) assert.ok(Math.abs(f[k] - (blocks[i][k] - (k === 'z' ? 0.5 - 0.5 / s : 0))) < 0.01, `${s}: ${k} no quadro ${i}`); });
  }
});

test('subir e descer degraus nao sacode a camera nem solta o jogador do chao', async (t) => {
  const [{ default: Player }] = await loadEngine(t, '/engine/player/Player.ts');
  for (const s of [25, 12]) for (const way of [1, -1]) for (const keys of [['w'], ['w', 'shift']]) {
    const rise = Math.round(0.33 * s);
    const { frames } = walk(Player, s, (x, z) => 64 * s + way * rise * Math.floor(-z / (1.2 * s)), { keys });
    const name = `${s} voxels, ${way > 0 ? 'subindo' : 'descendo'}, ${keys}`;
    assert.ok(frames.every(f => f.grounded), `${name}: saiu do chao`);
    assert.ok(biggest(frames, 'aim') < 0.02, `${name}: salto de ${biggest(frames, 'aim')} m num quadro`);
    assert.ok(Math.abs(frames.at(-1).body - frames[0].body) > 0.6, `${name}: nao andou`);
  }
  // Barranco: um degrau por tick, mais rapido do que os olhos podem ficar para tras.
  const cliff = walk(Player, 25, (x, z) => 1600 + 10 * Math.floor(-z / 5)).frames;
  assert.ok(biggest(cliff, 'aim') < 0.08, `barranco: ${biggest(cliff, 'aim')}`);
});

test('beirada funda ainda derruba, e agachado ainda segura', async (t) => {
  const [{ default: Player }] = await loadEngine(t, '/engine/player/Player.ts');
  const ledge = (x, z) => z > -50 ? 1600 : 1550;
  assert.ok(walk(Player, 25, ledge).frames.some(f => !f.grounded));
  const held = walk(Player, 25, ledge, { keys: ['w', 'shift'] }).frames;
  assert.ok(held.every(f => f.grounded) && held.at(-1).body === held[0].body);
});

test('a suavizacao nao depende do FPS e nao sobrevive a um teleporte', async (t) => {
  const [{ default: Player }] = await loadEngine(t, '/engine/player/Player.ts');
  const step = (x, z) => z > -50 ? 1600 : 1608;
  const slow = walk(Player, 25, step, { hz: 60, seconds: 1 }), fast = walk(Player, 25, step, { hz: 240, seconds: 1 });
  assert.ok(Math.abs(slow.frames.at(-1).aim - fast.frames.at(-1).aim) < 0.03);
  const { player } = walk(Player, 25, (x, z) => 1600 + 4 * Math.floor(-z / 10), { seconds: 2 });
  player.onKeyUp('w');
  player.teleport(0, 3000, 0);
  player.render(0, 4);
  assert.equal(player.camera.position.y, 3000);
});

test('o corpo do tiny-voxels tem as mesmas medidas com 4 e 8 cm, e passa por teto baixo', async (t) => {
  const [{ default: Player }, { applyBody }, { PLAYER_BODY }] = await loadEngine(t, '/engine/player/Player.ts', '/examples/tiny-voxels/src/plugins/body.ts', '/examples/tiny-voxels/src/config.ts');
  const B = PLAYER_BODY, half = 0.2;
  for (const s of [25, 12]) {
    /** Corredor com teto a `gap` metros do chao, que desce em degraus se `stairs`. */
    const go = (gap, { stairs = 0, height = B.height } = {}) => {
      const floor = (z) => 64 * s + (z < 0 ? Math.round(stairs * s) * Math.floor(z / (0.6 * s)) : 0);
      const solid = (x, y, z) => y < floor(z) || (z < -s && y >= floor(z) + Math.ceil(gap * s) && y < floor(z) + 6 * s);
      const camera = new PerspectiveCamera(75, 1.78, 0.1, 1000);
      const p = new Player({ camera, world: { ...ground(() => 0), isBlockSolid: solid, getBlock: (x, y, z) => solid(x, y, z) ? 1 : -1 }, mode: 'normal', voxelsPerBlock: s });
      p.teleport(0.5, 64 * s + p.body.eyeHeight + 0.001, 0.5, 0, 0);
      assert.ok(applyBody(p, height));
      p.teleport(0.5, 64 * s + p.body.eyeHeight + 0.001, 0.5, 0, 0);
      p.setLock(true);
      const run = (seconds, ...keys) => {
        for (const k of ['w', 'shift']) keys.includes(k) ? p.onKeyDown(k) : p.onKeyUp(k);
        for (let i = 0; i < seconds * 180; i++) {
          if (i % 3 === 0) p.update(1000 / 60);
          p.render((i % 3) * 1000 / 180, 1000 / 180);
          const e = camera.position;
          assert.ok(!solid(Math.floor(e.x), Math.floor(e.y), Math.floor(e.z)), `${s}: olho dentro do teto`);
        }
        return p.body.position.z / s;
      };
      return { p, run, eyes: () => (camera.position.y - floor(p.body.position.z)) / s };
    };
    const open = go(4);
    open.run(1);
    assert.ok(Math.abs(open.eyes() - PLAYER_BODY.eyes) < 0.01);
    open.run(1, 'shift');
    assert.ok(Math.abs(open.eyes() - PLAYER_BODY.eyes + PLAYER_BODY.crouch) < 0.01);

    const low = go(PLAYER_BODY.height + 0.05);
    const a = low.run(2, 'w', 'shift'), b = low.run(1), c = low.run(1, 'w');
    assert.ok(a < -1.2 && Math.abs(b - a) < 0.3 && c < b - 1.8, `${s}: preso sob o teto (${a}, ${b}, ${c})`);
    assert.ok(go(B.height - half).run(3, 'w') > -1.1, 'passou por um vao menor que ele');
    assert.ok(go(PLAYER_BODY.height + 0.45, { stairs: 0.33 }).run(4, 'w') < -4, 'preso na escada');

    const grown = go(4, { height: 1.4 });
    grown.run(1);
    assert.ok(Math.abs(grown.eyes() - 1.4 * 0.9) < 0.01);

    // Debaixo de um teto baixo nao da para crescer, e nada muda.
    const under = go(B.height + 0.1);
    under.run(2, 'w');
    assert.equal(applyBody(under.p, 1.55), false);
    under.run(1);
    assert.ok(Math.abs(under.eyes() - B.eyes) < 0.01);
  }
});

/** Um personagem com o andar do tiny-voxels, medido em metros a cada quadro de 180 Hz. */
function gaitWalker({ Player, playerBody }, s, height, ground, hz = 180) {
  const camera = new PerspectiveCamera(75, 1.78, 0.1, 1000), body = playerBody(height), p = new Player({ camera, world: ground, mode: 'normal', voxelsPerBlock: s, followGround: true });
  p.setDimensions({ width: body.width * s, height: body.height * s, eyeHeight: body.eyes * s });
  p.stepHeight = Math.round(body.step * s);
  p.setGait(body.gait);
  p.teleport(0.5, 64 * s + body.eyes * s + 0.001, 0.5, 0, 0);
  p.setLock(true);
  const run = (seconds) => {
    const out = [], per = hz / 60;
    for (let i = 0; i < seconds * hz; i++) {
      if (i % per === 0) p.update(1000 / 60);
      p.render((i % per) * 1000 / hz, 1000 / hz);
      const aim = camera.position.y / s;
      p.applyViewEffects();
      out.push({ z: -camera.position.z / s, y: camera.position.y / s, aim, feet: (p.body.position.y - p.body.eyeHeight) / s, grounded: p.isGrounded });
      p.clearViewEffects();
    }
    return out;
  };
  return { p, run, body };
}
const loadGait = async (t) => {
  const [{ default: Player }, { playerBody }] = await loadEngine(t, '/engine/player/Player.ts', '/examples/tiny-voxels/src/config.ts');
  return { Player, playerBody };
};

test('andar em metros: velocidade, partida e pulo iguais em qualquer voxel, e proporcionais a altura', async (t) => {
  const kit = await loadGait(t);
  for (const height of [0.8, 1.1, 1.55]) for (const s of [25, 12]) {
    const w = gaitWalker(kit, s, height, ground(() => 64 * s)), g = w.body.gait, name = `${height} m, ${s} voxels`;
    w.run(0.5);
    w.p.onKeyDown('w');
    const start = w.run(0.25), steady = w.run(1);
    const speed = (f) => (f.at(-1).z - f[0].z) / ((f.length - 1) / 180);
    assert.ok(Math.abs(speed(steady) - g.walk) < 0.02 * g.walk, `${name}: andou a ${speed(steady)}`);
    // Sem atraso: em 50 ms ja se moveu, e em 0,25 s esta a mais de metade do caminho cheio.
    assert.ok(start[9].z - start[0].z > 0.002 && start.at(-1).z - start[0].z > 0.5 * g.walk * 0.25, `${name}: demorou a sair`);
    w.p.onKeyDown('Control');
    w.run(0.5);
    assert.ok(Math.abs(speed(w.run(1)) - g.run) < 0.02 * g.run, `${name}: corrida`);
    w.p.onKeyUp('Control'); w.p.onKeyUp('w');
    const stop = w.run(1);
    assert.ok(stop.at(-1).z - stop[0].z < 0.5 * height, `${name}: escorregou ${stop.at(-1).z - stop[0].z}`);
    w.p.onKeyDown(' ');
    const jump = w.run(0.2);
    w.p.onKeyUp(' ');
    const top = Math.max(...[...jump, ...w.run(1)].map((f) => f.feet)) - 64;
    assert.ok(Math.abs(top - g.jump) < 0.03, `${name}: pulou ${top}, pedido ${g.jump}`);
  }
});

test('andar em metros: ladeira, escada e toque leve nao dao tranco nem prendem', async (t) => {
  const kit = await loadGait(t);
  for (const s of [25, 12]) for (const way of [1, -1]) {
    const rise = Math.round(0.33 * s);
    const shapes = {
      ladeira: (x, z) => 64 * s + way * Math.floor(-z * 0.5),
      escada: (x, z) => 64 * s + way * rise * Math.floor(-z / (0.6 * s)),
      barranco: (x, z) => 64 * s + way * rise * Math.floor(-z / (0.2 * s))
    };
    for (const [shape, height] of Object.entries(shapes)) {
      const w = gaitWalker(kit, s, 1.1, ground(height)), name = `${shape} ${way > 0 ? 'subindo' : 'descendo'}, ${s} voxels`;
      w.run(0.5); // assenta
      w.p.onKeyDown('w');
      const f = w.run(3), jolt = Math.max(...f.slice(1).map((q, i) => Math.abs(q.y - f[i].y)));
      assert.ok(f.every((q) => q.grounded), `${name}: saiu do chao`);
      assert.ok(jolt < 0.025, `${name}: ${jolt} m num quadro`);
      assert.ok(f.at(-1).z > 1.2, `${name}: preso em ${f.at(-1).z}`);
    }
    // Analogico quase solto ainda sobe um degrau.
    const w = gaitWalker(kit, s, 1.1, ground((x, z) => 64 * s + (z < -0.3 * s ? rise : 0)));
    w.p.setMove(0, 0.2);
    assert.ok(w.run(3).at(-1).z > 0.8, 'preso no degrau');
  }
});
