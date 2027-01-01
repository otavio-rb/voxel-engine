// O que ha dentro de um voxel: o desenho miudo, a chama, e as lavouras que usam os dois.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine } from './helpers.mjs';

const B = '/engine/render/brickmap/', W = '/examples/tiny-voxels/src/content/world/';

test('desenho miudo: a caixa de cada tom contem todos os voxels dele, em qualquer giro', async (t) => {
  const [{ createDetailTiles }, { registerWorldPalette, TONE }, { FINE, FIXED }, { blockRegistry }] = await loadEngine(t, B + 'fineVoxels.ts', W + 'palette.ts', W + 'plants.ts', '/engine/blocks/BlockRegistry.ts');
  registerWorldPalette();
  const { texture, first, box } = createDetailTiles();
  for (const name of [...Object.keys(FINE), ...FIXED]) assert.ok(name in TONE && FINE[name], `${name} nao esta na paleta ou nao tem desenho`);
  for (const name of Object.keys(FINE)) {
    const id = TONE[name], packed = box.get(id), wide = (packed >> 6) + 1, low = (packed >> 3) & 7, high = packed & 7;
    let count = 0;
    blockRegistry.get(id).detail.forEach((sculpt, k) => sculpt.each((x, y, z) => {
      count++;
      for (const [a, b] of [[x, z], [z, 7 - x], [7 - x, 7 - z], [7 - z, x]]) for (const u of [a, b]) assert.ok(u >= 4 - wide && u <= 3 + wide, `${name}: ${u} fora de ${wide}`);
      assert.ok(y >= low && y <= high, `${name}: altura ${y} fora de ${low} a ${high}`);
      assert.equal(texture.image.data[((((first.get(id) + k) * 8 + z) * 8 + y) * 8 + x) * 4 + 3], 255);
    }));
    assert.ok(count > 0, `${name} esta vazio`);
  }
});

test('chama: o ruido se repete sem emenda, e a luz treme em volta de 1', async (t) => {
  const [{ createFlameNoise, flicker }] = await loadEngine(t, B + 'fineVoxels.ts');
  const { data } = createFlameNoise().image, n = 32, at = (x, y, z) => data[(z * n + y) * n + x];
  let inside = 0, seam = 0;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { inside += Math.abs(at(a, 15, b) - at(a, 16, b)); seam += Math.abs(at(a, 31, b) - at(a, 0, b)); }
  assert.ok(seam < inside * 1.6, `emenda ${seam}, dentro ${inside}`);
  let low = 9, high = 0;
  for (let i = 0; i < 2000; i++) { const f = flicker(12, 40, i / 60); low = Math.min(low, f); high = Math.max(high, f); }
  assert.ok(low > 0.7 && low < 0.9 && high > 1.1 && high < 1.3, `${low} a ${high}`);
});

test('lavoura: toda cultura tem pe, e a haste nunca fica solta no ar', async (t) => {
  const [{ CROPS }, { TONE }] = await loadEngine(t, W + 'structures/crops.ts', W + 'palette.ts');
  const stems = new Set([TONE.cropStalk, TONE.cropCob, TONE.cropTassel, TONE.cropWheatStalk, TONE.cropWheatHigh, TONE.cropWheatEar]);
  for (const [i, crop] of CROPS.entries()) {
    let planted = 0;
    for (let x = -30; x < 30; x++) for (let z = -30; z < 30; z++) {
      const v = { wx: x, wy: 0, wz: z, x: x / 12, y: 0, z: z / 12, salt: 77 }, ids = Array.from({ length: 40 }, (_, k) => crop(v, k));
      if (ids[0] >= 0) planted++;
      ids.forEach((id, k) => { if (k && stems.has(id)) assert.ok(ids[k - 1] >= 0, `cultura ${i}: haste solta em ${x}, ${k}, ${z}`); });
    }
    assert.ok(planted > 60, `cultura ${i}: ${planted} pes`);
  }
});

test('particulas: a cor por instancia existe antes da primeira compilacao', async (t) => {
  const [{ VoxelParticles }, { Group }] = await loadEngine(t, '/engine/effects/VoxelParticles.ts', 'three');
  assert.ok(new VoxelParticles(new Group(), {}).mesh.instanceColor, 'sem ela o shader nao tem vColor e a placa recusa');
});
