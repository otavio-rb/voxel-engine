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
