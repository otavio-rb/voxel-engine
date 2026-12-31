// Mundo gerado do tiny-voxels ligado direto ao automato, sem worker nem GPU.
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { loadEngine } from './helpers.mjs';

const S = 32, D = '/examples/tiny-voxels/src/content/';

export async function waterfalls(t) {
  const [{ TinyWorldGenerator }, { WorldShape }, { findSpawn }, { registerTerrainContent }, ids, { default: RNG }, { FluidVolume }, { blockRegistry }, falls] =
    await loadEngine(t, `${D}world/TinyWorldGenerator.ts`, `${D}world/shape.ts`, `${D}world/spawn.ts`, `${D}terrain.ts`, `${D}currents.ts`,
      '/engine/utils/rng.ts', '/engine/physics/FluidVolume.ts', '/engine/blocks/BlockRegistry.ts', `${D}world/falls.ts`);
  registerTerrainContent();

  const open = (seed, s) => {
    const simplex = new SimplexNoise(new RNG(seed)), shape = new WorldShape(simplex, seed), generator = new TinyWorldGenerator(), chunks = new Map();
    const chunk = (cx, cy, cz) => {
      const key = `${cx},${cy},${cz}`;
      let blocks = chunks.get(key);
      if (!blocks) {
        blocks = new Int16Array(S ** 3).fill(-1);
        generator.generate({ size: S, startX: cx * S, startY: cy * S, startZ: cz * S, blocks, waterLevels: new Uint8Array(S ** 3), voxelsPerBlock: s, worldParams: { seed }, simplex });
        chunks.set(key, blocks);
      }
      return blocks;
    };
    // Quase toda leitura cai no mesmo chunk da anterior.
    let lx = NaN, ly = 0, lz = 0, last = null;
    const near = (cx, cy, cz) => {
      if (cx !== lx || cy !== ly || cz !== lz) { last = chunk(cx, cy, cz); lx = cx; ly = cy; lz = cz; }
      return last;
    };
    const at = (x, y, z) => near(x >> 5, y >> 5, z >> 5)[((y & 31) * S + (z & 31)) * S + (x & 31)];
    /** Niveis que o automato entregou, por brick: o mundo os guarda, e os devolve a quem volta. */
    const levels = new Map();
    const put = (x, y, z, id) => { near(x >> 5, y >> 5, z >> 5)[((y & 31) * S + (z & 31)) * S + (x & 31)] = id; };
    return { seed, s, shape, chunk, at, put, levels };
  };

  /** O automato sobre o mundo `w`. Os bricks que ele pede chegam no passo seguinte; `limit` barra os de longe. */
  const simulate = (w) => {
    const sim = new FluidVolume();
    sim.enableMomentum(w.s);
    const held = new Set(), late = [], gate = { open: true }, stats = { sent: 0, steps: 0, ms: 0, worst: 0 };
    const load = (bx, by, bz, wake) => {
      const key = `${bx},${by},${bz}`;
      if (held.has(key)) return;
      held.add(key);
      const ids = new Int16Array(512);
      for (let i = 0; i < 512; i++) ids[i] = w.at(bx * 8 + (i & 7), by * 8 + (i >> 6), bz * 8 + ((i >> 3) & 7));
      sim.load(bx, by, bz, ids, w.levels.get(key) ?? new Uint8Array(512), wake);
    };
    const step = (n = 1) => {
      for (; n > 0; n--) {
        const start = performance.now();
        sim.step();
        const changes = sim.takeChanges(), ms = performance.now() - start;
        stats.steps++; stats.ms += ms; stats.worst = Math.max(stats.worst, ms);
        if (changes) {
          stats.sent += changes.at.length / 3;
          for (let k = 0; k < changes.at.length / 3; k++) w.levels.set(changes.at.slice(k * 3, k * 3 + 3).join(), changes.levels.slice(k * 512, k * 512 + 512));
          for (let k = 0; k < changes.at.length / 3; k++) for (let i = 0; i < 512; i++) {
            const x = changes.at[k * 3] * 8 + (i & 7), y = changes.at[k * 3 + 1] * 8 + (i >> 6), z = changes.at[k * 3 + 2] * 8 + ((i >> 3) & 7);
            const id = changes.ids[k * 512 + i];
            if (w.at(x, y, z) !== id) w.put(x, y, z, id);
          }
        }
        late.push(...sim.takeRequests());
        // `gate` fechado: os chunks em volta ainda nao carregaram.
        const need = gate.open ? late.splice(0) : [];
        for (let i = 0; i < need.length; i += 3) load(need[i], need[i + 1], need[i + 2], false);
        const gone = stats.steps % 4 ? [] : sim.dropSleeping(4);
        for (let i = 0; i < gone.length; i += 3) held.delete(`${gone[i]},${gone[i + 1]},${gone[i + 2]}`);
      }
    };
    /** Edita como o mundo faz: a celula, e os bricks molhados em volta dela acordam. */
    const edit = (x, y, z, id) => {
      w.put(x, y, z, id);
      const kept = w.levels.get(`${x >> 3},${y >> 3},${z >> 3}`);
      if (kept) kept[((y & 7) * 8 + (z & 7)) * 8 + (x & 7)] = id >= 0 && blockRegistry.isFluid(id) ? 255 : 0;
      sim.edit(x, y, z, id, id >= 0 && blockRegistry.isFluid(id) ? 255 : 0);
      for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) load((x + dx) >> 3, (y + dy) >> 3, (z + dz) >> 3, true);
    };
    return { sim, load, step, edit, stats, held, gate };
  };

  /** Caixa em voxels que contem a cachoeira inteira, do olho d'agua ao lago. */
  const boxOf = (w, f) => {
    const { s } = w, end = f.out[f.out.length - 1].u, corners = [[-11, -5], [-11, 5], [end, -5], [end, 5]].map(([u, v]) => falls.toWorld(f, u, v));
    const xs = corners.map(c => c[0] * s), zs = corners.map(c => c[1] * s);
    return { x0: Math.floor(Math.min(...xs)), x1: Math.ceil(Math.max(...xs)), z0: Math.floor(Math.min(...zs)), z1: Math.ceil(Math.max(...zs)), y0: Math.floor((f.end - 2.4) * s), y1: Math.ceil((f.high + 0.6) * s) };
  };
  const eachBrick = (b, visit) => {
    for (let y = b.y0 >> 3; y <= b.y1 >> 3; y++) for (let z = b.z0 >> 3; z <= b.z1 >> 3; z++) for (let x = b.x0 >> 3; x <= b.x1 >> 3; x++) visit(x, y, z);
  };
  /** Bricks com borda que solta agua. */
  const lips = (w, f) => {
    const found = [];
    eachBrick(boxOf(w, f), (x, y, z) => {
      for (let i = 0; i < 512; i++) if (w.at(x * 8 + (i & 7), y * 8 + (i >> 6), z * 8 + ((i >> 3) & 7)) === ids.LIP) { found.push([x, y, z]); return; }
    });
    return found;
  };
  return { open, simulate, boxOf, eachBrick, lips, findSpawn, ids, ...falls };
}
