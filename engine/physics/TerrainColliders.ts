import { blockRegistry } from '../blocks/BlockRegistry';
import type { PhysicsSolver } from './PhysicsSolver';

export interface ColliderTerrain {
  readonly chunkSize: number;
  isColumnLoaded(x: number, y: number, z: number): boolean;
  /** Os blocos do chunk que contem esta celula, `(y * lado + z) * lado + x`; `null` se ele nao carregou. */
  chunkBlocksAt(x: number, y: number, z: number): ArrayLike<number> | null;
}

interface Cell {
  cx: number; cy: number; cz: number;
  /** `null`: so ar. */
  id: number | null;
  solids: number;
  /** Voxels que mudaram desde o ultimo passo: `x, y, z, solido`, em coordenadas da celula. */
  edits: number[];
  usedAt: number;
}

/** Acima disto, refazer a celula sai mais barato que mudar voxel por voxel. */
const MAX_EDITS = 400;
/** Passos sem nenhum corpo por perto ate a celula sair da memoria. */
const KEEP_STEPS = 300;
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
const keyOf = (cx: number, cy: number, cz: number) => ((cx + 65536) * 131072 + cy + 65536) * 131072 + cz + 65536;

/** Se um bloco do mundo para um corpo. O que so se agarra nao sustenta: uma arvore que cai atravessa a copa da vizinha. */
export const stopsBodies = (id: number): boolean => blockRegistry.isSolid(id) && !blockRegistry.clings(id);

/** O terreno que o resolvedor conhece: so os cubos em volta de corpos, feitos sob demanda e editados junto com o mundo. */
export class TerrainColliders {
  /** Lado do cubo, em voxels. Cada um cabe inteiro num chunk. */
  public readonly side: number;
  private readonly cells = new Map<number, Cell>();
  private readonly edited = new Set<Cell>();

  constructor(private readonly world: ColliderTerrain, private readonly solver: PhysicsSolver) {
    this.side = world.chunkSize % 16 === 0 ? 16 : world.chunkSize;
  }

  public get count(): number {
    return this.cells.size;
  }

  /**
   * Garante o terreno de uma caixa do mundo. `false`: falta chunk, ou acabou o tempo, e um corpo que
   * andasse ali cairia por um buraco que nao existe.
   */
  public require(min: ArrayLike<number>, max: ArrayLike<number>, step: number, deadline: number): boolean {
    const s = this.side;
    let whole = true;
    for (let cx = Math.floor(min[0] / s); cx * s < max[0]; cx++) for (let cy = Math.floor(min[1] / s); cy * s < max[1]; cy++) for (let cz = Math.floor(min[2] / s); cz * s < max[2]; cz++) {
      let cell = this.cells.get(keyOf(cx, cy, cz));
      if (!cell) {
        if (performance.now() > deadline || !this.world.isColumnLoaded(cx * s, cy * s, cz * s)) { whole = false; continue; }
        cell = { cx, cy, cz, id: null, solids: 0, edits: [], usedAt: step };
        this.cells.set(keyOf(cx, cy, cz), cell);
        this.build(cell);
      }
      cell.usedAt = step;
    }
    return whole;
  }

  public voxelEdited(x: number, y: number, z: number, solid: boolean): void {
    const s = this.side, cx = Math.floor(x / s), cy = Math.floor(y / s), cz = Math.floor(z / s);
    const cell = this.cells.get(keyOf(cx, cy, cz));
    if (!cell) return;
    cell.edits.push(x - cx * s, y - cy * s, z - cz * s, solid ? 1 : 0);
    this.edited.add(cell);
  }

  /** Leva as edicoes ao resolvedor. */
  public applyEdits(): void {
    for (const cell of this.edited) {
      const { edits } = cell;
      if (cell.id === null || edits.length > MAX_EDITS * 4) this.build(cell);
      else {
        for (let i = 0; i < edits.length; i += 4) this.edit(cell, cell.id, edits[i], edits[i + 1], edits[i + 2], edits[i + 3] === 1);
        if (cell.solids <= 0) this.build(cell);
      }
      cell.edits = [];
    }
    this.edited.clear();
  }

  /** Solta as celulas que nenhum corpo usa ha um tempo. */
  public forget(step: number): void {
    for (const [key, cell] of this.cells) {
      if (step - cell.usedAt < KEEP_STEPS) continue;
      if (cell.id !== null) this.solver.removeTerrain(cell.id);
      this.edited.delete(cell);
      this.cells.delete(key);
    }
  }

  public clear(): void {
    for (const cell of this.cells.values()) if (cell.id !== null) this.solver.removeTerrain(cell.id);
    this.cells.clear();
    this.edited.clear();
  }

  private edit(cell: Cell, id: number, x: number, y: number, z: number, solid: boolean): void {
    const s = this.side;
    this.solver.editTerrain(id, x, y, z, solid);
    cell.solids += solid ? 1 : -1;
    for (const [dx, dy, dz] of SIDES) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (nx >= 0 && nx < s && ny >= 0 && ny < s && nz >= 0 && nz < s) continue;
      const other = this.cells.get(keyOf(cell.cx + dx, cell.cy + dy, cell.cz + dz));
      if (other && other.id !== null) this.solver.spreadTerrainEdit(id, other.id, x, y, z, dx * s, dy * s, dz * s);
    }
  }

  private build(cell: Cell): void {
    const s = this.side, x0 = cell.cx * s, y0 = cell.cy * s, z0 = cell.cz * s, voxels: number[] = [];
    if (cell.id !== null) this.solver.removeTerrain(cell.id);
    cell.id = null;
    // A celula cabe inteira num chunk: uma consulta so, e nao uma por voxel.
    const blocks = this.world.chunkBlocksAt(x0, y0, z0), n = this.world.chunkSize, at = (v: number) => ((v % n) + n) % n;
    if (blocks) {
      for (let y = 0; y < s; y++) for (let z = 0; z < s; z++) {
        const row = ((at(y0) + y) * n + at(z0) + z) * n + at(x0);
        for (let x = 0; x < s; x++) if (stopsBodies(blocks[row + x])) voxels.push(x, y, z);
      }
    }
    cell.solids = voxels.length / 3;
    if (voxels.length === 0) return;
    cell.id = this.solver.addTerrain(x0, y0, z0, Int32Array.from(voxels));
    for (const [dx, dy, dz] of SIDES) {
      const other = this.cells.get(keyOf(cell.cx + dx, cell.cy + dy, cell.cz + dz));
      if (other && other.id !== null) this.solver.joinTerrain(cell.id, other.id, dx * s, dy * s, dz * s);
    }
  }
}
