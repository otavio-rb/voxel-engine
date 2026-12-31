import { blockRegistry } from '../blocks/BlockRegistry';
import type { Sliced } from './VoxelPiece';

export interface SupportWorld {
  readonly chunkSize: number;
  readonly chunkYMin: number;
  getBlock(x: number, y: number, z: number): number;
  isColumnLoaded(x: number, y: number, z: number): boolean;
}

export interface SupportOptions {
  /** Passou disto numa busca, a estrutura conta como apoiada. */
  maxVoxels: number;
  /** Ate onde um grupo solto leva o que se agarra nele (`clings`), em voxels. */
  clingReach: number;
  /** Folhas a ate estes voxels do grupo, sem encostar nele, tambem sao olhadas: sem isto elas ficariam no ar. */
  clingGap: number;
  /** Uma quina so liga blocos do mesmo tipo: em blocos grandes, o barranco nao segura o tronco que passa na diagonal dele. */
  cornersJoinSameOnly: boolean;
}

/** Voxels que perderam o apoio, `x, y, z`, e os que se agarravam a eles e ficaram. */
export interface LooseGroup {
  cells: number[];
  left: number[];
}

/** Faces e arestas: um galho em diagonal continua preso a arvore. */
const AROUND: Array<readonly [number, number, number]> = [];
for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) {
  const steps = Math.abs(x) + Math.abs(y) + Math.abs(z);
  if (steps === 1 || steps === 2) AROUND.push([x, y, z]);
}
const SIDES = AROUND.filter(([x, y, z]) => Math.abs(x) + Math.abs(y) + Math.abs(z) === 1);
/** Meia extensao de uma busca. Com 10 bits por eixo a chave cabe num inteiro pequeno, que o `Set` guarda sem alocar. */
const HALF = 512;
const SLICE = 512;

/**
 * Procura o que ficou solto depois de edicoes.
 *
 * De cada voxel vizinho a um que saiu, anda pelos solidos ligados a ele, sempre pelo mais baixo primeiro.
 * Chegar ao fundo do mundo, a um chunk que nao carregou ou ao limite de voxels quer dizer apoiado: em
 * terreno comum isso custa pouco mais que a altura ate la. So o que esta mesmo solto e visitado inteiro.
 *
 * Um bloco que so se agarra (`clings`, como folha) nao leva apoio de um lado para o outro: duas copas
 * encostadas nao seguram uma arvore cortada.
 */
export class SupportSearch {
  private readonly held = new Set<number>();
  /** Apoiados que so se alcanca passando por quem se agarra: valem para folhas, e nao para troncos. */
  private readonly heldWeak = new Set<number>();
  private readonly seen = new Set<number>();
  /** Passos do grupo solto ate cada folha dele; 0 no que nao e folha. */
  private readonly reached = new Map<number, number>();
  private readonly ox: number;
  private readonly oy: number;
  private readonly oz: number;
  /** Uma edicao mexeu no que ja foi visto: o resultado nao vale, e a busca tem que recomecar. */
  public stale = false;

  /** Uma busca vale para edicoes proximas de `(x, y, z)`. */
  constructor(private readonly world: SupportWorld, private readonly options: SupportOptions, x: number, y: number, z: number) {
    this.ox = x - HALF;
    this.oy = y - HALF;
    this.oz = z - HALF;
  }

  /** Se o ponto esta longe o bastante da borda para comecar aqui. */
  public covers(x: number, y: number, z: number): boolean {
    const m = HALF / 2;
    return Math.abs(x - this.ox - HALF) < m && Math.abs(y - this.oy - HALF) < m && Math.abs(z - this.oz - HALF) < m;
  }

  public voxelEdited(x: number, y: number, z: number): void {
    if (this.stale) return;
    const touched = (key: number) => this.held.has(key) || this.heldWeak.has(key) || this.seen.has(key) || this.reached.has(key);
    this.stale = touched(this.key(x, y, z)) || AROUND.some(([dx, dy, dz]) => touched(this.key(x + dx, y + dy, z + dz)));
  }

  /** O grupo solto que contem este voxel; `null` se ele nao e solido ou esta apoiado. */
  public *from(x: number, y: number, z: number): Sliced<LooseGroup | null> {
    const id = this.world.getBlock(x, y, z);
    if (!blockRegistry.isSolid(id) || this.held.has(this.key(x, y, z))) return null;
    const weak = blockRegistry.clings(id);
    if (weak && this.heldWeak.has(this.key(x, y, z))) return null;
    const cells = yield* this.connected(x, y, z, weak);
    if (!cells) return null;
    const group = weak ? { cells, left: [] } : yield* this.withClinging(cells);
    if (!this.stale) yield* this.lookAcrossGap(group);
    return group;
  }

  /** Uma copa de voxels finos tem folhas que nao encostam em nenhuma outra. */
  private *lookAcrossGap({ cells, left }: LooseGroup): Sliced<void> {
    const { world, options: { clingGap } } = this, found = new Set<number>();
    if (clingGap < 2) return;
    const own = new Set<number>();
    for (let i = 0; i < cells.length; i += 3) own.add(this.key(cells[i], cells[i + 1], cells[i + 2]));
    for (let i = 0; i < cells.length; i += 3) {
      if (i % (SLICE * 3) === 0) { yield; if (this.stale) return; }
      for (const [dx, dy, dz] of SIDES) for (let d = 1; d <= clingGap; d++) {
        const x = cells[i] + dx * d, y = cells[i + 1] + dy * d, z = cells[i + 2] + dz * d, key = this.key(x, y, z);
        if (own.has(key)) break;
        if (key < 0 || found.has(key) || !blockRegistry.clings(world.getBlock(x, y, z))) continue;
        found.add(key);
        left.push(x, y, z);
      }
    }
  }

  private key(x: number, y: number, z: number): number {
    const kx = x - this.ox, ky = y - this.oy, kz = z - this.oz;
    return (kx | ky | kz) & ~1023 ? -1 : (((ky << 10) | kz) << 10) | kx;
  }

  /** Tudo que esta ligado a este voxel, ou `null` se chega a um apoio. */
  private *connected(x: number, y: number, z: number, throughWeak: boolean): Sliced<number[] | null> {
    const { world, seen, held, heldWeak } = this, size = world.chunkSize, floor = world.chunkYMin * size;
    seen.clear();
    seen.add(this.key(x, y, z));
    const cells: number[] = [], levels = new Map<number, number[]>([[y, [x, z]]]);
    let level = y, supported = false, visits = 0;

    search: for (;;) {
      let open = levels.get(level);
      if (!open || open.length === 0) {
        levels.delete(level);
        if (levels.size === 0) break;
        level = Math.min(...levels.keys());
        continue;
      }
      const cz = open.pop()!, cx = open.pop()!, cy = level;
      cells.push(cx, cy, cz);
      if (cy <= floor || cells.length > this.options.maxVoxels * 3) { supported = true; break; }
      if (++visits % SLICE === 0) {
        yield;
        if (this.stale) return null;
      }
      const here = this.options.cornersJoinSameOnly ? world.getBlock(cx, cy, cz) : -1;
      const chunkX = Math.floor(cx / size), chunkY = Math.floor(cy / size), chunkZ = Math.floor(cz / size);
      for (const [dx, dy, dz] of AROUND) {
        const nx = cx + dx, ny = cy + dy, nz = cz + dz, key = this.key(nx, ny, nz);
        if (seen.has(key)) continue;
        const otherChunk = Math.floor(nx / size) !== chunkX || Math.floor(ny / size) !== chunkY || Math.floor(nz / size) !== chunkZ;
        if (key < 0 || (otherChunk && !world.isColumnLoaded(nx, ny, nz))) { supported = true; break search; }
        const id = world.getBlock(nx, ny, nz);
        if (!blockRegistry.isSolid(id) || (!throughWeak && blockRegistry.clings(id))) continue;
        if (here !== -1 && id !== here && Math.abs(dx) + Math.abs(dy) + Math.abs(dz) === 2) continue;
        if (held.has(key) || (throughWeak && heldWeak.has(key))) { supported = true; break search; }
        seen.add(key);
        open = levels.get(ny);
        if (open) open.push(nx, nz);
        else levels.set(ny, [nx, nz]);
        if (ny < level) level = ny;
      }
    }
    if (!supported) return cells;
    // Quem esta ligado a um apoiado tambem esta: a proxima busca para no primeiro destes que encontrar.
    for (const key of seen) (throughWeak ? heldWeak : held).add(key);
    return null;
  }

  /**
   * Junta ao grupo solto o que se agarra nele. Um galho sem ligacao com o tronco, preso so pelas folhas, vai
   * junto. Folha mais perto de outro tronco, de pe, fica com ele.
   */
  private *withClinging(cells: number[]): Sliced<LooseGroup> {
    const { world, options, reached } = this, reach = options.clingReach;
    reached.clear();
    const all: number[] = [], leaves: number[] = [], rivals: number[] = [], levels: number[][] = [];
    const adopt = (group: number[]) => {
      for (let i = 0; i < group.length; i += 3) {
        const [x, y, z] = [group[i], group[i + 1], group[i + 2]];
        reached.set(this.key(x, y, z), 0);
        all.push(x, y, z);
        (levels[0] ??= []).push(x, y, z);
      }
    };
    adopt(cells);

    let visits = 0;
    for (let step = 0; step < reach;) {
      const edge = levels[step];
      if (!edge || edge.length === 0) { step++; continue; }
      levels[step] = [];
      for (let i = 0; i < edge.length; i += 3) {
        const [cx, cy, cz] = [edge[i], edge[i + 1], edge[i + 2]];
        if (reached.get(this.key(cx, cy, cz))! < step) continue;
        for (const [dx, dy, dz] of AROUND) {
          if (++visits % (SLICE * 16) === 0) { yield; if (this.stale) return { cells, left: [] }; }
          const x = cx + dx, y = cy + dy, z = cz + dz, key = this.key(x, y, z), known = reached.get(key);
          if (key < 0 || (known !== undefined && known <= step + 1)) continue;
          const id = world.getBlock(x, y, z);
          if (!blockRegistry.isSolid(id)) continue;
          if (blockRegistry.clings(id)) {
            if (known === undefined) leaves.push(x, y, z);
            reached.set(key, step + 1);
            (levels[step + 1] ??= []).push(x, y, z);
            continue;
          }
          const other = this.held.has(key) ? null : yield* this.connected(x, y, z, false);
          if (this.stale) return { cells, left: [] };
          if (other && all.length + other.length <= options.maxVoxels * 3) adopt(other);
          else { reached.set(key, 0); rivals.push(x, y, z); }
        }
      }
      // Um galho adotado recomeca do zero, em volta dele.
      if (levels[0].length > 0) step = 0;
    }

    // O que passou do alcance e encostava no que vai embora precisa de uma nova olhada.
    const left: number[] = [], beyond = levels[reach] ?? [];
    for (let i = 0; i < beyond.length; i += 3) for (const [dx, dy, dz] of AROUND) {
      const x = beyond[i] + dx, y = beyond[i + 1] + dy, z = beyond[i + 2] + dz, key = this.key(x, y, z);
      if (key < 0 || reached.has(key) || !blockRegistry.isSolid(world.getBlock(x, y, z))) continue;
      reached.set(key, 0);
      left.push(x, y, z);
    }

    const taken = new Set<number>();
    let edge = rivals;
    for (let step = 1; edge.length > 0; step++) {
      const next: number[] = [];
      for (let i = 0; i < edge.length; i += 3) for (const [dx, dy, dz] of AROUND) {
        if (++visits % (SLICE * 16) === 0) { yield; if (this.stale) return { cells, left: [] }; }
        const x = edge[i] + dx, y = edge[i + 1] + dy, z = edge[i + 2] + dz, key = this.key(x, y, z), mine = reached.get(key);
        if (mine === undefined || mine <= step || taken.has(key)) continue;
        taken.add(key);
        next.push(x, y, z);
      }
      edge = next;
    }

    for (let i = 0; i < leaves.length; i += 3) {
      const [x, y, z] = [leaves[i], leaves[i + 1], leaves[i + 2]];
      (taken.has(this.key(x, y, z)) ? left : all).push(x, y, z);
    }
    return { cells: all, left };
  }
}

/** Os solidos em volta de um voxel que saiu: por onde a busca comeca. */
export function neighboursOf(world: SupportWorld, x: number, y: number, z: number, out: number[]): void {
  for (const [dx, dy, dz] of AROUND) {
    if (blockRegistry.isSolid(world.getBlock(x + dx, y + dy, z + dz))) out.push(x + dx, y + dy, z + dz);
  }
}
