// Toque e controle de videogame do tiny-voxels: gestos, zona morta, acoes e foco dos menus.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from './helpers.mjs';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} em vez de ${b}`);

test('controle: a zona morta engole a folga, nao da salto na borda e nao muda a direcao', async (t) => {
  const [{ shapeStick }] = await loadEngine(t, '/engine/input/GamepadInput.ts');
  const o = { deadzone: 0.15, curve: 1.8 };
  assert.deepEqual(shapeStick(0.1, -0.1, o), [0, 0]);
  assert.ok(Math.hypot(...shapeStick(0.151, 0, o)) < 0.001);
  near(shapeStick(0, -1, o)[1], -1);
  // Controles passam um pouco de 1 na diagonal.
  near(Math.hypot(...shapeStick(0.9, 0.9, o)), 1);
  const [x, y] = shapeStick(0.3, 0.6, o);
  near(y / x, 2);
  assert.deepEqual(shapeStick(NaN, 0, o), [0, 0]);
});

test('controle: avisa so o que mudou, solta tudo ao desconectar e recusa outro mapeamento', async (t) => {
  const [{ GamepadInput, padBrand }] = await loadEngine(t, '/engine/input/GamepadInput.ts');
  const pad = (over = {}, press = {}) => ({
    id: 'Xbox Wireless', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: (press[i] ?? 0) > 0.5, value: press[i] ?? 0 })), ...over
  });
  const log = [];
  let pads = [null];
  const input = new GamepadInput({
    read: () => pads, onButton: (b, on) => log.push(`${b}${on ? '+' : '-'}`),
    onDisconnect: () => log.push('sumiu'), onUnsupported: (id) => log.push(`recusado ${id}`)
  });
  const poll = (...next) => { pads = next; const f = input.poll(); return [f, log.splice(0)]; };

  assert.deepEqual(poll(null), [null, []]);
  assert.equal(poll(pad())[0].active, false);
  assert.deepEqual(poll(pad({}, { 0: 1, 7: 0.3 }))[1], ['a+']);
  assert.deepEqual(poll(pad({}, { 0: 1, 7: 0.4 }))[1], ['rt+']);
  // O gatilho no meio do curso nao fica piscando.
  assert.deepEqual(poll(pad({}, { 0: 1, 7: 0.3 }))[1], []);
  assert.deepEqual(poll(null)[1], ['a-', 'rt-', 'sumiu']);
  assert.deepEqual(poll(pad({ mapping: '', id: 'generico' }))[1], ['recusado generico']);
  assert.deepEqual(poll(pad({ mapping: '', id: 'generico' })), [null, []]);

  // Com dois controles, manda o que foi mexido.
  poll(pad());
  assert.deepEqual(poll(pad(), pad({ index: 1 }, { 1: 1 }))[1], ['b+']);
  assert.equal(padBrand('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'), 'playstation');
  assert.equal(padBrand('Xbox 360 Controller (XInput STANDARD GAMEPAD)'), 'xbox');
  assert.equal(padBrand('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)'), 'xbox');
});

test('acoes: toda tecla tem um botao na tela e no controle, ou um lugar na pausa', async (t) => {
  const [{ KEYS, PAD_ACTIONS, PAD_HELD, hintsFor }] = await loadEngine(t, '/examples/tiny-voxels/src/input/actions.ts');
  const { readFileSync } = await import('node:fs');
  const read = (path) => readFileSync(new URL(`../examples/tiny-voxels/${path}`, import.meta.url), 'utf8');
  const menu = [...read('index.html').matchAll(/data-action="(\w+)"/g)].map((m) => m[1]);
  const touch = [...read('src/input/touch.ts').matchAll(/\['(\w+)', '/g)].map((m) => m[1]);
  // Os tamanhos tem os botoes de - e + da propria barra, que respondem ao toque; `command` e o chat com a barra.
  const sizes = ['carveLess', 'carveMore', 'buildLess', 'buildMore'];
  for (const action of new Set(Object.values(KEYS))) {
    const same = action === 'command' ? 'chat' : action;
    assert.ok(touch.includes(same) || menu.includes(same) || sizes.includes(same), `toque: ${action}`);
    assert.ok(Object.values(PAD_ACTIONS).includes(same) || menu.includes(same), `controle: ${action}`);
  }
  for (const held of ['jump', 'crouch', 'run', 'carve', 'build']) {
    assert.ok(touch.includes(held), `toque: ${held}`);
    assert.ok(Object.values(PAD_HELD).includes(held), `controle: ${held}`);
  }
  assert.match(hintsFor('pad', 'playstation').tips.join(), /R2: Quebrar/);
  assert.match(hintsFor('pad', 'xbox').tips.join(), /RT: Quebrar/);
});

test('toque: arrastar olha, parado segura, rapido toca, e um nunca vira o outro', async (t) => {
  const [{ LookFinger, HOLD_MS, stickAt }] = await loadEngine(t, '/examples/tiny-voxels/src/input/gesture.ts');
  const look = new LookFinger(100, 100, 0);
  assert.deepEqual(look.move(106, 100), [0, 0]);
  assert.deepEqual(look.move(120, 100), [0, 0]);
  assert.deepEqual(look.move(125, 97), [5, -3]);
  // Parou depois de olhar: nao quebra nada, nem conta como toque.
  assert.equal(look.startsHolding(HOLD_MS * 5), false);
  assert.equal(look.isTap(50), false);

  const hold = new LookFinger(100, 100, 0);
  assert.equal(hold.startsHolding(HOLD_MS - 50), false);
  assert.equal(hold.startsHolding(HOLD_MS), true);
  assert.equal(hold.startsHolding(HOLD_MS + 1), false);
  assert.deepEqual(hold.move(103, 100), [3, 0]);
  assert.equal(hold.isTap(HOLD_MS + 10), false);

  assert.equal(new LookFinger(0, 0, 0).isTap(100), true);
  assert.equal(new LookFinger(0, 0, 0).isTap(300), false);

  assert.deepEqual(stickAt(3, 3, 50), { x: 0, z: 0, run: false });
  const up = stickAt(0, -70, 50);
  near(up.z, 1);
  assert.equal(up.run, true);
  assert.equal(stickAt(0, -50, 50).run, false);
  assert.equal(stickAt(70, 0, 50).run, false);
  near(Math.hypot(stickAt(80, 80, 50).x, stickAt(80, 80, 50).z), 1);
});

test('menus: o foco vai para o vizinho da mesma linha antes do mais perto em diagonal', async (t) => {
  const [{ nextInDirection }] = await loadEngine(t, '/examples/tiny-voxels/src/input/menuFocus.ts');
  const box = (x, y, w = 50, h = 40) => ({ x, y, w, h });
  const items = [box(0, 0), box(60, 0), box(200, 0), box(0, 50, 250), box(60, 100)];
  assert.equal(nextInDirection(items[0], items, 1, 0), 1);
  assert.equal(nextInDirection(items[1], items, 1, 0), 2);
  assert.equal(nextInDirection(items[2], items, 0, 1), 3);
  assert.equal(nextInDirection(items[3], items, 0, 1), 4);
  assert.equal(nextInDirection(items[0], items, 0, -1), -1);
  // De um botao largo, para o lado nao pula para outra linha.
  assert.equal(nextInDirection(items[3], items, 1, 0), -1);
});

test('escolhas: o celular nasce com voxel de 8 cm, e lixo guardado nao quebra nada', async (t) => {
  const [{ parseSettings, voxelsFromAddress, DESKTOP_VOXELS }] = await loadEngine(t, '/examples/tiny-voxels/src/settings.ts');
  assert.equal(parseSettings(null, true).voxels, 12);
  assert.equal(parseSettings('{"voxels":25}', true).voxels, 25);
  assert.equal(parseSettings('{"voxels":0}', true).voxels, 12);
  assert.equal(parseSettings(null, false).voxels, DESKTOP_VOXELS);
  assert.equal(parseSettings('{"voxels":25}', false).voxels, 25);
  assert.equal(voxelsFromAddress('?voxel=4'), 25);
  assert.equal(voxelsFromAddress('?voxel=8'), 12);
  for (const none of ['', '?voxel=', '?voxel=5']) assert.equal(voxelsFromAddress(none), null);
  for (const bad of ['', '{', 'null', '[]', '{"sensitivity":99,"distance":"lua"}']) {
    const s = parseSettings(bad, false);
    assert.equal(s.sensitivity, 3);
    assert.equal(s.distance, 'medium');
  }
});

test('limite de FPS: 90 no PC, some com "Sem limite", e o celular nunca tem', async (t) => {
  const [{ parseSettings, maxFpsOf }] = await loadEngine(t, '/examples/tiny-voxels/src/settings.ts');
  assert.equal(maxFpsOf(parseSettings(null, false)), 90);
  assert.equal(maxFpsOf(parseSettings('{"fpsLimit":0}', false)), null);
  assert.equal(maxFpsOf(parseSettings('{"fpsLimit":7}', false)), 90);
  assert.equal(maxFpsOf(parseSettings('{"fpsLimit":90}', true)), null);
});

test('resolucao pelo intervalo: desce no engasgo, sobe com calma e desiste de subir se nao der', async (t) => {
  const [{ DynamicResolution }] = await loadEngine(t, '/engine/render/DynamicResolution.ts');
  const d = new DynamicResolution({ minScale: 0.5, frameMs: 24 });
  const run = (frames, cost) => { for (let i = 0; i < frames; i++) d.updateFromInterval(cost(d.scale)); };
  // A tela segura em 16,7 ms; a placa so aguenta ate 70%.
  const gpu = (scale) => Math.max(16.7, 40 * scale * scale);
  run(600, gpu);
  assert.ok(d.scale <= 0.8 && d.scale >= 0.6, `${d.scale}`);
  const drops = [];
  let last = d.scale;
  for (let i = 0; i < 20000; i++) { d.updateFromInterval(gpu(d.scale)); if (d.scale < last) drops.push(i); last = d.scale; }
  assert.ok(drops.length < 12, `${drops.length} quedas`);
  assert.equal(new DynamicResolution().updateFromInterval(80), 1);
});

test('jogador: a alavanca anda na proporcao e nao passa da velocidade das teclas', async (t) => {
  const [{ default: Player }, { PerspectiveCamera, Vector3 }] = await loadEngine(t, '/engine/player/Player.ts', 'three');
  const speed = (act) => {
    const player = new Player({ camera: new PerspectiveCamera(), world: { getBlock: () => -1, isBlockSolid: () => false, setUnderwater() {}, voxelsPerBlock: 1 }, mode: 'debug' });
    player.setLock(true);
    act(player);
    const start = new Vector3().copy(player.body.position);
    for (let i = 0; i < 20; i++) player.update(50);
    return start.distanceTo(player.body.position);
  };
  const keys = speed((p) => p.onKeyDown('w'));
  near(speed((p) => p.setMove(0, 1)), keys, 1e-6);
  near(speed((p) => p.setMove(0, 0.5)), keys / 2, 1e-6);
  near(speed((p) => { p.setMove(1, 1); p.onKeyDown('w'); }), keys, 1e-6);
  assert.equal(speed((p) => { p.setMove(0, 1); p.setLock(false); p.setLock(true); }), 0);
});
