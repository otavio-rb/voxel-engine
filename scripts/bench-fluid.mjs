// node scripts/bench-fluid.mjs   -- quanto custa abrir um tanque de 2 m3 e a margem de um lago, a 4 cm.
import { loadEngine } from '../tests/helpers.mjs';

const V = 25, STONE = 1, WATER = 2, done = [];
const [{ FluidVolume }, { blockRegistry }] = await loadEngine({ after: (f) => done.push(f) }, '/engine/physics/FluidVolume.ts', '/engine/blocks/BlockRegistry.ts');
blockRegistry.register({ id: STONE, name: 'pedra', color: 1 });
blockRegistry.register({ id: WATER, name: 'agua', color: 1, solid: false, opaque: false, fluid: true, fluidConfig: { viscosity: 1 } });

function run(name, seconds, solid, water, boxes) {
  const sim = new FluidVolume(), late = [], ms = [];
  sim.enableMomentum(V);
  const load = (bx, by, bz, wake = false) => {
    const ids = new Int16Array(512), levels = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {
      const at = [bx * 8 + (i & 7), by * 8 + (i >> 6), bz * 8 + ((i >> 3) & 7)], wet = water(...at);
      ids[i] = wet ? WATER : solid(...at) ? STONE : -1;
      levels[i] = wet ? 255 : 0;
    }
    sim.load(bx, by, bz, ids, levels, wake);
  };
  const [a, b] = boxes;
  for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) load(x, y, z, true);
  let most = 0;
  for (let n = 0; n < seconds * 25; n++) {
    while (late.length && late[0][0] <= n) { const [, ...at] = late.shift(); if (!sim.has(...at)) load(...at); }
    const start = performance.now();
    sim.step();
    sim.takeChanges();
    ms.push(performance.now() - start);
    most = Math.max(most, sim.rushingCells);
    const need = sim.takeRequests();
    for (let i = 0; i < need.length; i += 3) late.push([n + 2, ...need.slice(i, i + 3)]);
  }
  ms.sort((x, y) => x - y);
  const at = (p) => ms[Math.floor((ms.length - 1) * p)].toFixed(1);
  console.log(`${name}: passo mediana ${at(0.5)} ms, p95 ${at(0.95)} ms, pior ${at(1)} ms, ate ${most} voxels correndo`);
}

const channel = (x, y, z) => y < 0 || z < 0 || z > 24 || x < -50 || x > 200;
run('tanque de 2 m3', 6, channel, (x, y, z) => !channel(x, y, z) && x < 0 && y < 25, [[-7, 0, 0], [-1, 3, 3]]);
const gap = (y, z) => y >= 10 && Math.abs(z) < 8;
const shore = (x, y, z) => Math.abs(z) > 150 || x < -300 || x > 200 || y < (x < 6 ? 0 : -50) || (x >= 0 && x < 6 && y < 25 && !gap(y, z));
run('margem de um lago', 6, shore, (x, y, z) => x < 0 && x >= -300 && Math.abs(z) <= 150 && y >= 0 && y < 23, [[-1, 1, -1], [0, 2, 0]]);
for (const f of done) await f();
process.exit(0);
