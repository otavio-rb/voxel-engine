// A engine oferece mecanismo; modos de jogo, barra de blocos e chat vivem nos exemplos.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { PerspectiveCamera } from 'three';
import { loadEngine } from './helpers.mjs';

/** Um contexto com os comandos da engine, sem mundo nem placa de video. */
async function setup(t, ...paths) {
  const [{ EngineContext }, { registerCoreCommands }, { CommandRegistry }, { EventEmitter }, ...rest] = await loadEngine(t,
    '/engine/runtime/EngineRuntime.ts', '/engine/runtime/coreCommands.ts', '/engine/runtime/CommandRegistry.ts', '/engine/core/EventEmitter.ts', ...paths);
  const sent = [];
  let mode = 'debug';
  const ctx = Object.assign(new EventEmitter(), {
    commands: new CommandRegistry(), camera: new PerspectiveCamera(),
    player: { setMode: (m) => { mode = m; }, getMode: () => mode },
    emitToMain: (event, payload) => sent.push([event, payload]),
    setFlight: EngineContext.prototype.setFlight, onMessage: EngineContext.prototype.onMessage
  });
  registerCoreCommands(ctx);
  /** Executa e devolve o que chegou a pagina. */
  const run = (line) => {
    sent.length = 0;
    const [name, ...args] = line.split(' ');
    assert.ok(ctx.commands.execute(name, args, ctx), line);
    return [...sent];
  };
  return { ctx, run, sent, mode: () => mode, rest };
}

test('engine: voa e anda sem saber de modos de jogo, e responde por um evento neutro', async (t) => {
  const { ctx, run, mode } = await setup(t);
  for (const name of ['/creative', '/survival', '/gamemode', '/gm', '/criativo', '/sobrevivencia']) assert.ok(!ctx.commands.has(name), name);

  assert.deepEqual(run('/walk --silent'), [['player:mode', { mode: 'normal' }]]);
  assert.equal(mode(), 'normal');
  const [announced, reply] = run('/fly');
  assert.deepEqual(announced, ['player:mode', { mode: 'debug' }]);
  assert.equal(reply[0], 'command:output');
  assert.equal(run('/help')[0][0], 'command:output');

  ctx.player = null;
  assert.deepEqual(run('/fly'), [], 'sem jogador, nada muda');
});

test('exemplos: criativo e sobrevivencia trocam o modo e respondem no chat; o atalho da pagina segue calado', async (t) => {
  const { ctx, run, mode, rest: [{ gameModesPlugin }] } = await setup(t, '/examples/shared/gameModes.ts');
  gameModesPlugin.setup(ctx);
  const CREATIVE = [['player:mode', { mode: 'debug' }], ['chat:message', { text: 'Modo criativo (voo) ativado.' }]];
  const SURVIVAL = [['player:mode', { mode: 'normal' }], ['chat:message', { text: 'Modo sobrevivencia ativado.' }]];
  for (const line of ['/walk', '/survival', '/sobrevivencia', '/gamemode 0', '/gm survival']) assert.deepEqual(run(line), SURVIVAL, line);
  assert.match(run('/gamemode')[0][1].text, /Modo atual: survival/);
  for (const line of ['/fly', '/creative', '/criativo', '/gamemode 1', '/gm c']) assert.deepEqual(run(line), CREATIVE, line);
  assert.match(run('/gamemode xyz')[0][1].text, /Modo invalido/);

  // O que `VoxelEngine.setFlightMode` e `start` mandam.
  assert.deepEqual(run('/walk --silent'), [['player:mode', { mode: 'normal' }]]);
  assert.equal(mode(), 'normal');
  assert.equal(ctx.commands.entries().filter((e) => [e.name, ...e.aliases].includes('/fly')).length, 1);
});

test('ferramenta de voxel: sem barra, edita um voxel ou uma esfera, repete, e pode ser cancelada; a barra dos exemplos escolhe o material', async (t) => {
  const { ctx, sent, rest: [{ HotbarPlugin }, { VoxelTool }, { blockRegistry }] } =
    await setup(t, '/examples/shared/hotbar.ts', '/engine/world/VoxelTool.ts', '/engine/blocks/BlockRegistry.ts');
  for (const id of [1, 2, 3]) blockRegistry.register({ id, name: `b${id}`, color: 0xffffff });
  const blocks = new Map([['0,0,-3', 1]]), edits = [];
  ctx.world = {
    voxelsPerBlock: 1, getBlock: (x, y, z) => blocks.get(`${x},${y},${z}`) ?? -1,
    destroyBlock: () => edits.push('destroy'), addBlock: (_p, _n, type) => edits.push(type),
    editSphere: (c, radius, mode, type) => edits.push([c.x, c.y, c.z, radius, mode, type].join()),
    setBlockOutline: (...at) => edits.push(at.slice(0, 3).join()), clearBlockOutline() {}
  };
  ctx.camera.position.set(0.5, 0.5, 0.5);
  ctx.camera.updateMatrixWorld();
  const click = (button) => { sent.length = 0; ctx.emit('mousedown', button); ctx.emit('mouseup', button); return sent.map(([event, p]) => [event, p.action, p.position, p.material]); };

  assert.deepEqual(click(0), [], 'sem o plugin, o clique nao edita nada');
  assert.deepEqual(edits, []);

  const plugin = new HotbarPlugin([1, 2]), heard = [];
  plugin.setup(ctx);
  assert.deepEqual(sent, [], 'a barra inicial nao avisa ninguem');
  ctx.on('voxel:edit', (e) => heard.push(e.material));

  assert.deepEqual(click(0), [['voxel:edit', 'remove', { x: 0, y: 0, z: -3 }, 1]]);
  assert.deepEqual(heard, [1]);
  const selected = (act) => { sent.length = 0; act(); return sent.map(([event, p]) => [event, p.type, p.slot]); };
  assert.deepEqual(selected(() => ctx.emit('keydown', '2')), [['selection_change', 2, 1]]);
  assert.deepEqual(click(2), [['voxel:edit', 'add', { x: 0, y: 0, z: -2 }, 2]]);
  assert.deepEqual(selected(() => ctx.emit('wheel', 1)), [['selection_change', 1, 0]]);
  assert.deepEqual(selected(() => ctx.emit('message:hotbar:set', [3, 2])), [['selection_change', 3, 0]]);
  assert.deepEqual(selected(() => ctx.emit('message:hotbar:slot', 1)), [['selection_change', 2, 1]]);
  assert.deepEqual(selected(() => ctx.emit('message:hotbar:block', 3)), [['selection_change', 3, 0]]);
  assert.deepEqual(edits, ['destroy', 2]);

  ctx.emit('lock', true);
  ctx.emit('render', { alpha: 0, frameDeltaMs: 16 });
  assert.equal(edits.at(-1), '0,0,-3', 'contorno no bloco da mira');

  const { tool } = plugin;
  edits.length = 0;
  tool.setActive(false);
  tool.before = ({ action }) => action !== 'remove';
  assert.deepEqual([click(0), edits], [[], []], 'cancelada');

  const free = new VoxelTool(ctx, { material: 7, before: (edit) => { edit.radius = 2; edit.center.set(1, 2, 3); } });
  free.press('add');
  assert.deepEqual(edits, ['1,2,3,2,fill,7']);
  free.setActive(true);
  free.update(69);
  assert.equal(edits.filter((e) => e.endsWith?.('7')).length, 1);
  free.update(1);
  free.release('add');
  free.update(500);
  assert.equal(edits.filter((e) => e.endsWith?.('7')).length, 2, 'repete a cada 70 ms, ate soltar');
});

test('fronteira: vocabulario de jogo e nome de exemplo em engine/ reprovam, tambem dentro de nomes e comentarios', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fronteira-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const check = (code) => {
    writeFileSync(join(dir, 'a.ts'), code);
    return spawnSync(process.execPath, [resolve(import.meta.dirname, '../scripts/check-engine-boundary.mjs'), dir], { encoding: 'utf8' });
  };
  for (const code of ['setHotbar();', "register('/survival')", '// como no tiny-voxels', 'allowBlackHoles: true', "emit('chat:message')", '// ver examples/game', 'setWeather();', '// tornado', "text: 'como no Minecraft'"]) {
    const { status, stderr } = check(code);
    assert.equal(status, 1, code);
    assert.match(stderr, /a\.ts:1 "/);
  }
  for (const clean of ["import { Pass } from 'three/examples/jsm/Pass.js'; // validar e consolidar; creationTime", '/** Formula do\n * Minecraft 1.8. */\nstep(); // Minecraft']) {
    assert.equal(check(clean).status, 0, check(clean).stderr);
  }
});
