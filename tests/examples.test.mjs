import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEngine } from './helpers.mjs';

/** Um LAS minimo: cabecalho e tres pontos. */
function lasFile({ minor = 2, format = 1, compressed = false, points = [[0, 0, 0, 2], [1000, 0, 500, 5], [0, 2000, 0, 6]] } = {}) {
  const headerSize = minor >= 4 ? 375 : 227, record = format >= 6 ? 30 : 28;
  const view = new DataView(new ArrayBuffer(headerSize + points.length * record));
  [...'LASF'].forEach((c, i) => view.setUint8(i, c.charCodeAt(0)));
  view.setUint8(24, 1);
  view.setUint8(25, minor);
  view.setUint32(96, headerSize, true);
  view.setUint8(104, format | (compressed ? 0x80 : 0));
  view.setUint16(105, record, true);
  if (minor >= 4) view.setBigUint64(247, BigInt(points.length), true);
  else view.setUint32(107, points.length, true);
  [131, 139, 147].forEach((at) => view.setFloat64(at, 0.01, true));
  [333000, 7395000, 700].forEach((v, i) => view.setFloat64(155 + i * 8, v, true));
  points.forEach(([x, y, z, kind], i) => {
    const at = headerSize + i * record;
    view.setInt32(at, x, true); view.setInt32(at + 4, y, true); view.setInt32(at + 8, z, true);
    // Bits de marcacao acima da classe: o leitor tem que ignora-los nos formatos antigos.
    view.setUint8(at + (format >= 6 ? 16 : 15), format >= 6 ? kind : kind | 0x20);
  });
  return view.buffer;
}

test('lidar: LAS antigo e LAS 1.4 dao as mesmas coordenadas e classes', async (t) => {
  const [{ parsePointCloud }] = await loadEngine(t, '/examples/lidar/pointCloud.ts');
  for (const options of [{}, { minor: 4, format: 6 }]) {
    const cloud = parsePointCloud(lasFile(options));
    assert.equal(cloud.count, 3);
    assert.deepEqual([...cloud.positions.slice(3, 6)], [333010, 7395000, 705]);
    assert.deepEqual([...cloud.classes], [2, 5, 6]);
  }
  assert.throws(() => parsePointCloud(lasFile({ compressed: true })), /LAZ/);
  assert.throws(() => parsePointCloud(lasFile().slice(0, 240)), /truncado/);
});

test('lidar: texto com cabecalho, virgula ou espaco', async (t) => {
  const [{ parsePointCloud }] = await loadEngine(t, '/examples/lidar/pointCloud.ts');
  const cloud = parsePointCloud(new TextEncoder().encode('x,y,z,classe\n1,2,3,6\n4 5 6\n\n').buffer);
  assert.deepEqual([...cloud.positions], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...cloud.classes], [6, 0]);
});

test('lidar: o voxel fica com a classe da maioria e volta para a coordenada medida', async (t) => {
  const [{ voxelize, toWorld }, { pieceKey }] = await loadEngine(t, '/examples/lidar/voxelVolume.ts', '/engine/world/generation/volume.ts');
  const points = [[10, 20, 5, 2], [10.2, 20.1, 5.1, 6], [10.4, 20.3, 5.2, 6], [13.5, 24.5, 8.5, 5]];
  const cloud = {
    count: points.length,
    positions: Float64Array.from(points.flatMap((p) => p.slice(0, 3))),
    classes: Uint8Array.from(points.map((p) => p[3]))
  };
  const { volume, stats } = voxelize(cloud, 1);
  assert.deepEqual([...volume.geo.size], [4, 4, 5]);
  assert.deepEqual(stats, { points: 4, voxels: 2, dropped: 0 });

  // Norte cresce para -z: o ponto mais ao sul fica na ultima fatia.
  const block = volume.pieces.get(pieceKey(volume.side, 0, 0, 4));
  assert.equal(block[(0 * 32 + 4) * 32 + 0] - 1, 6);
  assert.deepEqual(toWorld(volume.geo, 3, 3, 0), { east: 13.5, north: 24.5, altitude: 8.5 });
  assert.equal(voxelize(cloud, 1, 2).stats.dropped, 1);
});

test('fluidos: a barragem segura a agua, e o rompimento conserva o volume', async (t) => {
  const [{ FloodModel, WIDTH, DEPTH }] = await loadEngine(t, '/examples/fluid-lab/floodModel.ts');
  const model = new FloodModel(), depth = new Float32Array(WIDTH * DEPTH);
  const run = (steps) => {
    for (let i = 0; i < steps; i++) model.step();
    model.depths(depth);
    return model.measure(depth);
  };

  assert.equal(run(40).floodedArea, 0);
  model.breakDam();
  const broken = run(300);
  assert.ok(broken.floodedArea > 0);
  assert.equal(broken.balance, 0);

  model.setInflow(true);
  const flood = run(1500);
  assert.ok(flood.emitted > 0 && flood.drained > 0, 'a agua entra pela cabeceira e sai pela foz');
  assert.ok(Math.abs(flood.balance) < 1e-6);
});
