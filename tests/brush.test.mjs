import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { loadEngine } from './helpers.mjs';

test('o pincel cobre o que promete e nunca constroi em cima do jogador', async (t) => {
  const [{ BRUSH_RADII, brushCenter }, { VOXELS_PER_BLOCK: s, PLAYER_BODY }] = await loadEngine(t, '/examples/tiny-voxels/src/brush.ts', '/examples/tiny-voxels/src/config.ts');
  const covered = (c, r) => {
    const out = [];
    const n = Math.ceil(r) + 1, ox = Math.floor(c.x), oy = Math.floor(c.y), oz = Math.floor(c.z);
    for (let x = -n; x <= n; x++) for (let y = -n; y <= n; y++) for (let z = -n; z <= n; z++) {
      if (Math.hypot(ox + x + 0.5 - c.x, oy + y + 0.5 - c.y, oz + z + 0.5 - c.z) <= r) out.push([ox + x, oy + y, oz + z]);
    }
    return out;
  };
  const hit = { point: new Vector3(10.3, 64, 7.8), blockPos: new Vector3(10, 63, 7), faceNormal: new Vector3(0, 1, 0) };
  const down = new Vector3(0, -1, 0), one = BRUSH_RADII[0] * s;
  assert.deepEqual(covered(brushCenter(new Vector3(), hit, one, 'carve', down), one), [[10, 63, 7]]);
  assert.deepEqual(covered(brushCenter(new Vector3(), hit, one, 'build', down), one), [[10, 64, 7]]);

  // Mirando o chao em volta dos pes, ou uma parede colada, em todos os tamanhos.
  const w = PLAYER_BODY.width * s, h = PLAYER_BODY.height * s, box = { x: 0, feet: 64, z: 0, width: w, height: h };
  for (const radius of BRUSH_RADII) for (let turn = 0; turn < 8; turn++) for (const far of [0, 0.3, 0.8, 2]) for (const wall of [false, true]) {
    const a = turn * Math.PI / 4, dx = Math.cos(a), dz = Math.sin(a), d = far * s + (wall ? w : 0);
    const point = new Vector3(dx * d, wall ? 64 + h * 0.6 : 64, dz * d), r = radius * s;
    const normal = wall ? new Vector3(-Math.round(dx), 0, Math.round(dx) ? 0 : -Math.round(dz)) : new Vector3(0, 1, 0);
    const aim = { point, blockPos: point.clone().sub(normal).floor(), faceNormal: normal };
    const c = brushCenter(new Vector3(), aim, r, 'build', new Vector3(dx, -0.5, dz), box);
    const over = covered(c, r).filter(([x, y, z]) => x + 1 > -w / 2 && x < w / 2 && z + 1 > -w / 2 && z < w / 2 && y + 1 > 64 && y < 64 + h);
    assert.equal(over.length, 0, `raio ${radius}, giro ${turn}, distancia ${far}, parede ${wall}`);
  }
});
