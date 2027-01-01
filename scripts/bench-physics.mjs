// Custo do Rapier com corpos de voxels: `node scripts/bench-physics.mjs`.
// Compara o collider de voxels com caixas mescladas, no terreno e nos corpos, com 10, 100 e 300 corpos.
// Sem argumento mede so a combinacao usada pela engine; `--tudo` mede as quatro.
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(import.meta.resolve('@dimforge/rapier3d-compat'));
console.log(`download: ${(gzipSync(readFileSync(file)).length / 1048576).toFixed(2)} MB em gzip`);
let t = performance.now();
const RAPIER = await import('@dimforge/rapier3d-compat');
const imported = performance.now() - t;
t = performance.now();
await RAPIER.init();
console.log(`carga: import ${imported.toFixed(0)} ms + init ${(performance.now() - t).toFixed(0)} ms`);

const S = 16, R = 4;
const height = (x, z) => Math.floor(6 + 2 * Math.sin(x / 9) + 2 * Math.cos(z / 7));
const solid = (x, y, z) => y >= 0 && y <= height(x, z);

/** Junta voxels em caixas, a maior em x, depois z, depois y. */
function boxes(points) {
  const left = new Set(points.map((p) => p.join())), out = [];
  for (const [x, y, z] of points) {
    if (!left.has(`${x},${y},${z}`)) continue;
    let w = 1, h = 1, d = 1;
    const free = (x0, y0, z0, x1, y1, z1) => {
      for (let i = x0; i < x1; i++) for (let j = y0; j < y1; j++) for (let k = z0; k < z1; k++) if (!left.has(`${i},${j},${k}`)) return false;
      return true;
    };
    while (free(x + w, y, z, x + w + 1, y + 1, z + 1)) w++;
    while (free(x, y, z + d, x + w, y + 1, z + d + 1)) d++;
    while (free(x, y + h, z, x + w, y + h + 1, z + d)) h++;
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) for (let k = 0; k < d; k++) left.delete(`${x + i},${y + j},${z + k}`);
    out.push([x, y, z, w, h, d]);
  }
  return out;
}

const box = ([x, y, z, w, h, d]) => RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x + w / 2, y + h / 2, z + d / 2);
const SHAPES = {
  bloco: [[0, 0, 0]],
  arvore: [...Array.from({ length: 6 }, (_, y) => [0, y, 0]), ...Array.from({ length: 75 }, (_, i) => [(i % 5) - 2, 4 + Math.floor(i / 25), (Math.floor(i / 5) % 5) - 2]).filter(([x, y, z]) => x || z || y > 5)]
};

function run(terrain, bodies, count) {
  const world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  world.timestep = 1 / 60;
  const chunks = [];
  const t0 = performance.now();
  for (let cx = -R; cx < R; cx++) for (let cz = -R; cz < R; cz++) {
    const points = [];
    for (let y = 0; y < S; y++) for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) if (solid(cx * S + x, y, cz * S + z)) points.push([x, y, z]);
    if (terrain === 'voxels') chunks.push([cx, cz, world.createCollider(RAPIER.ColliderDesc.voxels(Int32Array.from(points.flat()), { x: 1, y: 1, z: 1 }).setTranslation(cx * S, 0, cz * S))]);
    else for (const b of boxes(points)) world.createCollider(box(b).setTranslation(cx * S + b[0] + b[3] / 2, b[1] + b[4] / 2, cz * S + b[2] + b[5] / 2));
  }
  for (const [ax, az, a] of chunks) for (const [bx, bz, b] of chunks) if ((bx - ax) + (bz - az) === 1 && bx >= ax && bz >= az) a.combineVoxelStates(b, (bx - ax) * S, 0, (bz - az) * S);
  const built = (performance.now() - t0) / (4 * R * R);

  const list = [];
  for (let i = 0; i < count; i++) {
    const points = i % 5 === 0 ? SHAPES.arvore : SHAPES.bloco;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation((i % 10) * 6 - 27, 16 + Math.floor(i / 100) * 10 + (i % 3), (Math.floor(i / 10) % 10) * 6 - 27)
      .setAngvel({ x: (i % 7) / 7, y: 0, z: (i % 4) / 4 }));
    if (bodies === 'voxels') world.createCollider(RAPIER.ColliderDesc.voxels(Int32Array.from(points.flat()), { x: 1, y: 1, z: 1 }), body);
    else for (const b of boxes(points)) world.createCollider(box(b), body);
    list.push(body);
  }
  const times = [];
  for (let i = 0; i < 420; i++) { const a = performance.now(); world.step(); times.push(performance.now() - a); }
  const moving = times.slice(0, 180).sort((a, b) => a - b), q = (p) => moving[Math.floor(moving.length * p)].toFixed(2);
  const fell = list.filter((b) => b.translation().y < 0).length, awake = list.filter((b) => !b.isSleeping()).length;
  console.log(`${String(count).padStart(3)} corpos (${bodies}) no terreno (${terrain}): p50 ${q(0.5)} p95 ${q(0.95)} max ${q(0.999)} ms | parados ${(times.slice(-60).reduce((a, b) => a + b) / 60).toFixed(3)} ms | acordados aos 7 s ${awake} | cairam do mundo ${fell} | chunk ${built.toFixed(2)} ms`);
  world.free();
}

const pairs = process.argv.includes('--tudo') ? [['voxels', 'voxels'], ['voxels', 'caixas'], ['caixas', 'voxels'], ['caixas', 'caixas']] : [['voxels', 'caixas']];
for (const [terrain, bodies] of pairs) for (const count of [10, 100, 300]) run(terrain, bodies, count);
