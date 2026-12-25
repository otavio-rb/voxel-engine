import { AIR, blockRegistry } from '../blocks/BlockRegistry';
import type { Vec3Like } from './acoustics';

/** Os voxels de um chunk carregado, na ordem y, z, x. */
export interface FluidChunkView { blocks: ArrayLike<number>; startX: number; startY: number; startZ: number }
export interface FluidWorld {
  readonly voxelsPerBlock: number;
  readonly chunkSize: number;
  /** O chunk que contem o voxel, ou `null` se nao carregou ou nao tem fluido. */
  fluidChunkAt(bx: number, by: number, bz: number): FluidChunkView | null;
}

/** Agua em queda perto de um ponto (em voxels). */
export interface WaterSource extends Vec3Like {
  id: string;
  /** Agua exposta de lado, em blocos quadrados: um degrau de riacho tem centesimos, uma cachoeira, dezenas. */
  area: number;
}

export interface FallingWaterOptions {
  /** Ate onde procurar, em blocos. */
  reach?: number;
  /** Lado da regiao que vira uma fonte so, em blocos. Uma queda larga soa larga. */
  cell?: number;
  isWater?: (id: number) => boolean;
}

/** Quanto de cada visita nova entra na media. */
const SETTLE = 0.5;

interface Found extends Vec3Like { cell: string; faces: number; pass: number }

/**
 * Acha a agua que cai, para o som sair dela.
 *
 * Agua parada so tem ar em cima; a que cai tem ar do lado. Contar essas faces nos chunks em volta
 * serve para qualquer agua do mundo: gerada, derramada pelo jogador ou movida pelo simulador. Quem
 * tampa uma queda tambem a silencia. A varredura e continua e em fatias, para nao pesar no quadro.
 */
export class FallingWater {
  private readonly reach: number;
  private readonly cell: number;
  private readonly water: Uint8Array;
  /** Vizinhos a visitar, do mais proximo ao mais distante, em chunks. */
  private readonly offsets: Array<[number, number, number]> = [];
  private readonly found = new Map<string, Found>();
  private cursor = 0;
  private pass = 0;
  private center: [number, number, number] = [0, 0, 0];

  constructor(private readonly world: FluidWorld, options: FallingWaterOptions = {}) {
    this.reach = options.reach ?? 28;
    this.cell = options.cell ?? 3;
    const isWater = options.isWater ?? ((id: number) => blockRegistry.isFluid(id) && blockRegistry.get(id)?.surfaceType !== 'lava');
    this.water = Uint8Array.from({ length: 1024 }, (_, id) => (isWater(id) ? 1 : 0));

    const side = world.chunkSize / world.voxelsPerBlock, n = Math.ceil(this.reach / side), up = Math.ceil(n / 2);
    for (let x = -n; x <= n; x++) for (let y = -up; y <= up; y++) for (let z = -n; z <= n; z++) {
      if (Math.hypot(x, y, z) * side <= this.reach) this.offsets.push([x, y, z]);
    }
    this.offsets.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  }

  /** Continua a varredura em volta de `at` por ate `budgetMs`. Devolve se completou uma volta. */
  public update(at: Vec3Like, budgetMs = 0.15): boolean {
    const end = performance.now() + budgetMs, s = this.world.chunkSize;
    if (this.cursor === 0) this.center = [Math.floor(at.x / s), Math.floor(at.y / s), Math.floor(at.z / s)];
    const [cx, cy, cz] = this.center;
    for (let n = 1; this.cursor < this.offsets.length; n++) {
      const [ox, oy, oz] = this.offsets[this.cursor++];
      const scanned = this.visit((cx + ox) * s, (cy + oy) * s, (cz + oz) * s);
      if ((scanned || n % 16 === 0) && performance.now() >= end) return false;
    }
    // O que nao foi visto nesta volta ficou para tras.
    for (const [key, f] of this.found) if (f.pass !== this.pass) this.found.delete(key);
    this.cursor = 0;
    this.pass++;
    return true;
  }

  /** As quedas achadas, uma por regiao. */
  public sources(): WaterSource[] {
    const cells = new Map<string, WaterSource>(), v = this.world.voxelsPerBlock;
    for (const { cell, faces, x, y, z } of this.found.values()) {
      const c = cells.get(cell);
      if (!c) { cells.set(cell, { id: cell, x, y, z, area: faces }); continue; }
      const t = faces / (c.area += faces);
      c.x += (x - c.x) * t; c.y += (y - c.y) * t; c.z += (z - c.z) * t;
    }
    for (const c of cells.values()) c.area /= v * v;
    return [...cells.values()];
  }

  private visit(x0: number, y0: number, z0: number): boolean {
    const chunk = this.world.fluidChunkAt(x0, y0, z0), key = `${x0},${y0},${z0}`;
    if (!chunk) {
      this.found.delete(key);
      return false;
    }
    const s = this.world.chunkSize, { blocks } = chunk, { water } = this;
    let faces = 0, sx = 0, sy = 0, sz = 0;
    for (let y = 0, i = 0; y < s; y++) for (let z = 0; z < s; z++) for (let x = 0; x < s; x++, i++) {
      const id = blocks[i];
      if (id < 0 || !water[id]) continue;
      // As faces na borda do chunk ficam de fora: poucas, e ler o vizinho custaria mais que elas valem.
      const n = +(x > 0 && blocks[i - 1] === AIR) + +(x < s - 1 && blocks[i + 1] === AIR) +
        +(z > 0 && blocks[i - s] === AIR) + +(z < s - 1 && blocks[i + s] === AIR);
      if (n === 0) continue;
      faces += n; sx += x * n; sy += y * n; sz += z * n;
    }
    // Porcoes caindo mudam de lugar o tempo todo: a media entre visitas segura o volume.
    const before = this.found.get(key);
    if (faces === 0) {
      if (before && (before.faces *= 1 - SETTLE) >= 1) before.pass = this.pass;
      else this.found.delete(key);
    } else {
      const side = this.cell * this.world.voxelsPerBlock, of = (a: number) => Math.floor((a + s / 2) / side);
      this.found.set(key, {
        cell: `${of(x0)},${of(y0)},${of(z0)}`, faces: before ? before.faces + (faces - before.faces) * SETTLE : faces, pass: this.pass,
        x: x0 + sx / faces + 0.5, y: y0 + sy / faces + 0.5, z: z0 + sz / faces + 0.5
      });
    }
    return true;
  }
}
