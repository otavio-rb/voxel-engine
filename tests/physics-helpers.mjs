// Um mundo de voxels de verdade (ChunkStore + WorldEditor), sem GPU, com a fisica de corpos soltos em cima.
import { Vector3 } from 'three';
import { loadEngine } from './helpers.mjs';

export const AIR = -1, ROCK = 1, WOOD = 2, LEAF = 3, WATER = 4, GRASS = 5, CORK = 6;
export const TICK = 1000 / 60;

/** `extra`: outros modulos do mesmo carregamento, devolvidos em `mods`. */
export async function setupPhysics(t, extra = []) {
  const [{ ChunkStore }, { WorldEditor }, { EventEmitter }, { blockRegistry }, { PhysicsWorld }, piece, { KinematicBody }, ...mods] = await loadEngine(t,
    '/engine/world/ChunkStore.ts', '/engine/world/WorldEditor.ts', '/engine/core/EventEmitter.ts', '/engine/blocks/BlockRegistry.ts',
    '/engine/physics/PhysicsWorld.ts', '/engine/physics/VoxelPiece.ts', '/engine/physics/AABBPhysics.ts', ...extra);
  for (const block of [
    { id: ROCK, name: 'rocha', color: 0, density: 2500 }, { id: WOOD, name: 'madeira', color: 0, density: 600 },
    { id: LEAF, name: 'folha', color: 0, density: 100, sway: 'leaves' }, { id: WATER, name: 'agua', color: 0, solid: false, fluid: true },
    { id: GRASS, name: 'capim', color: 0, solid: false, sway: 'grass' }, { id: CORK, name: 'cortica', color: 0, density: 100 }
  ]) blockRegistry.register(block);

  /** `block(x, y, z)` enche o mundo; `reach` chunks para cada lado do meio, com fundo em -2. */
  const make = (block, { size = 16, reach = 3, scale = 1, options = {}, walker = null } = {}) => {
    const store = new ChunkStore(size, true, true), low = -2, high = 4;
    for (let cy = low; cy <= high; cy++) for (let cz = -reach; cz < reach; cz++) for (let cx = -reach; cx < reach; cx++) {
      const blocks = new Int16Array(size ** 3);
      for (let y = 0, i = 0; y < size; y++) for (let z = 0; z < size; z++) for (let x = 0; x < size; x++, i++) blocks[i] = block(cx * size + x, cy * size + y, cz * size + z);
      store.adopt({ chunkKey: store.chunkKey(cx * size, cy * size, cz * size), borders: {}, chunkData: { blocks, waterLevels: new Uint8Array(size ** 3), startX: cx * size, startY: cy * size, startZ: cz * size } });
    }
    const world = {
      chunkSize: size, chunkYMin: low, voxelsPerBlock: scale, timePaused: false, viewpoint: new Vector3(), events: new EventEmitter(), onVoxelEdit: null, obstacles: null,
      getBlock: (x, y, z) => store.getBlock(x, y, z),
      isBlockSolid: (x, y, z) => blockRegistry.isSolid(store.getBlock(x, y, z)),
      isColumnLoaded: (x, y, z) => store.loaded.has(store.keyForBlock(x, y, z)),
      chunkBlocksAt: (x, y, z) => store.loaded.get(store.keyForBlock(x, y, z))?.data.blocks ?? null,
      clearVoxels: (cells) => editor.clearVoxels(cells)
    };
    const editor = new WorldEditor(store, { voxelChanged() {}, rebuild() {}, editsDone() {}, chunkRewritten() {} },
      { fluidCA: null, volumeFluids: null, fluidMode: 'none', chunkYMin: low, chunkYMax: high, get onVoxelEdit() { return world.onVoxelEdit; } });
    const count = (id) => { let n = 0; for (const c of store.loaded.values()) for (const b of c.data.blocks) if (b === id) n++; return n; };
    const countAll = () => { let n = 0; for (const c of store.loaded.values()) for (const b of c.data.blocks) if (blockRegistry.isSolid(b)) n++; return n; };
    const physics = new PhysicsWorld(world, { jobBudgetMs: 50, terrainBudgetMs: 50, ...options }, null, walker);
    const run = (seconds, each) => { for (let i = 0; i < seconds * 60; i++) { physics.update(TICK); if (each?.(i) === false) return i / 60; } return seconds; };
    /** Segundos ate todos dormirem, ou `limit`. */
    const settle = (limit) => run(limit, () => physics.bodies.size === 0 || [...physics.bodies].some((b) => !b.sleeping));
    return { store, world, editor, physics, run, settle, count, countAll };
  };
  return { make, piece, KinematicBody, blockRegistry, mods };
}
