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
  for (const s of [25, 12]) {
    /** Corredor com teto a `gap` metros do chao, que desce em degraus se `stairs`. */
    const go = (gap, { stairs = 0, scale = 1 } = {}) => {
      const floor = (z) => 64 * s + (z < 0 ? Math.round(stairs * s) * Math.floor(z / (0.6 * s)) : 0);
      const solid = (x, y, z) => y < floor(z) || (z < -s && y >= floor(z) + Math.ceil(gap * s) && y < floor(z) + 6 * s);
      const camera = new PerspectiveCamera(75, 1.78, 0.1, 1000);
      const p = new Player({ camera, world: { ...ground(() => 0), isBlockSolid: solid, getBlock: (x, y, z) => solid(x, y, z) ? 1 : -1 }, mode: 'normal', voxelsPerBlock: s });
      applyBody(p, scale);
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
    assert.ok(a < -1.5 && Math.abs(b - a) < 0.3 && c < b - 3, `${s}: preso sob o teto (${a}, ${b}, ${c})`);
    assert.ok(go(PLAYER_BODY.height - 0.2).run(3, 'w') > -1.1, 'passou por um vao menor que ele');
    assert.ok(go(PLAYER_BODY.height + 0.45, { stairs: 0.33 }).run(3, 'w') < -5, 'preso na escada');

    const grown = go(4, { scale: 1.1 });
    grown.run(1);
    assert.ok(Math.abs(grown.eyes() - PLAYER_BODY.eyes * 1.1) < 0.01);
  }
});
