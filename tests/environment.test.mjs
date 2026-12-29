// O ar por cima da dimensao, e a troca de dimensao com o jogador junto.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Color, Vector3 } from 'three';
import { loadEngine } from './helpers.mjs';

test('ambiente: mistura sem mexer nos estados, e null deixa o valor da dimensao', async (t) => {
  const [{ blendEnvironment, clearEnvironment }] = await loadEngine(t, '/engine/world/Environment.ts');
  const from = { ...clearEnvironment(), skyColor: new Color(0, 0, 0), fogNear: 100, daylight: 1 };
  const to = { ...clearEnvironment(), skyColor: new Color(1, 0.5, 0), fogNear: 20, fogFar: 80, daylight: 0.5, waterRoughness: 1 };
  const half = blendEnvironment(from, to, 0.5);
  assert.deepEqual([half.fogNear, half.fogFar, half.daylight, half.waterRoughness], [60, 80, 0.75, 0.5]);
  assert.deepEqual(half.skyColor.toArray(), [0.5, 0.25, 0]);
  assert.equal(half.cloudColor, null);

  const end = blendEnvironment(to, to, 1);
  assert.deepEqual(end, to);
  end.skyColor.set(0);
  assert.equal(to.skyColor.r, 1, 'o estado original fica como estava');
});

test('trocar de dimensao leva o jogador e a gravidade; sem jogador, so o mundo', async (t) => {
  const [{ EngineContext }] = await loadEngine(t, '/engine/runtime/EngineRuntime.ts');
  const calls = [], moon = { id: 'moon', physics: { gravity: 0.002 } };
  const ctx = {
    world: { switchDimension: (d, at) => calls.push(['world', d.id, at.x]) },
    player: { setGravity: (g) => calls.push(['gravity', g]), teleport: (...at) => calls.push(['teleport', ...at]) }
  };
  EngineContext.prototype.switchDimension.call(ctx, moon, new Vector3(1, 2, 3));
  assert.deepEqual(calls.splice(0), [['world', 'moon', 1], ['gravity', 0.002], ['teleport', 1, 2, 3]]);
  ctx.player = null;
  EngineContext.prototype.switchDimension.call(ctx, moon, new Vector3());
  assert.equal(calls.length, 1);
});
