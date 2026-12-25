import type { ChunkContext } from '@voxel/engine/chunk-worker';
import { CellCache, Dice, eachCell, hash2, lerp, smoothstep, value2 } from './noise';

type Simplex = ChunkContext['simplex'];

/** Pesos dos quatro ambientes numa coluna. Somam 1 e mudam devagar: nao ha linha de fronteira. */
export interface Biome { garden: number; forest: number; meadow: number; rocky: number }

/** Um lago. `level` e a altura da agua, em metros. */
export interface Pond { x: number; z: number; r: number; level: number; salt: number }

/** Degrau redondo do terreno. */
interface Pad { x: number; z: number; r: number; top: number; salt: number }

/** Lugar construido: o terreno em volta e aplainado em `level`. */
export interface Site { kind: 'castle' | 'tower' | 'wall'; x: number; z: number; r: number; level: number; turn: number; salt: number }

export interface CavePoint { x: number; y: number; z: number; r: number }
export interface CaveSystem {
  chamber: CavePoint;
  /** Caminhos por pontos: o piso fica em `y`. */
  paths: CavePoint[][];
  entrance: { x: number; z: number; hill: { x: number; z: number; r: number } } | null;
}

export interface Column {
  /** Altura do chao, em metros. */
  ground: number;
  /** Altura da agua, ou -Infinity. */
  water: number;
  /** Distancia normalizada ao lago mais proximo: menor que 1 e dentro. */
  shore: number;
  /** 0 a 1. */
  path: number;
  rock: number;
  /** 1 dentro da area de uma construcao. */
  site: number;
  biome: Biome;
}

export const SEA = 64;

const PAD_CELL = 2.5;
const POND_CELL = 34;
const CASTLE_CELL = 130;
const RUIN_CELL = 46;
export const CAVE_CELL = 38;

/** O que pode alterar o chao numa area; juntado uma vez por chunk em vez de por coluna. */
export interface Nearby { ponds: Pond[]; pads: Pad[]; sites: Site[]; hills: { x: number; z: number; r: number }[] }

/**
 * A forma do mundo, em METROS: altura do chao, lagos, trilhas, degraus e onde fica cada coisa
 * grande. Tudo e funcao pura da semente e da posicao, entao chunks diferentes, em workers
 * diferentes, concordam sem trocar nada.
 */
export class WorldShape {
  private readonly ponds = new CellCache<Pond | null>((cx, cz) => this.makePond(cx, cz));
  private readonly pads = new CellCache<Pad | null>((cx, cz) => this.makePad(cx, cz), 16384);
  private readonly castles = new CellCache<Site | null>((cx, cz) => this.makeCastle(cx, cz));
  private readonly ruins = new CellCache<Site | null>((cx, cz) => this.makeRuin(cx, cz));
  private readonly caves = new CellCache<CaveSystem>((cx, cz) => this.makeCave(cx, cz));

  constructor(private readonly simplex: Simplex, public readonly seed: number) {}

  // ─── Campos continuos ──────────────────────────────────────────────────────

  public biome(x: number, z: number): Biome {
    const a = this.simplex.noise(x / 92 + 31, z / 92 - 12);
    const b = this.simplex.noise(x / 92 - 57, z / 92 + 44);
    const near = (p: number, q: number, bias: number) => Math.exp(-4.5 * ((a - p) ** 2 + (b - q) ** 2)) * bias;
    const garden = near(0.4, 0.3, 1.5), forest = near(-0.5, 0.35, 1), meadow = near(0.25, -0.55, 1), rocky = near(-0.6, -0.6, 0.8);
    const sum = garden + forest + meadow + rocky;
    return { garden: garden / sum, forest: forest / sum, meadow: meadow / sum, rocky: rocky / sum };
  }

  /** Colinas, sem nada em cima. */
  private hills(x: number, z: number): number {
    const n = this.simplex;
    const b = this.biome(x, z);
    const ridge = 1 - Math.abs(n.noise(x / 26 + 9, z / 26));
    return SEA +
      n.noise(x / 105, z / 105) * 5.5 +
      n.noise(x / 40 + 7, z / 40) * 2.1 +
      n.noise(x / 15, z / 15 + 3) * 0.35 +
      ridge * ridge * 4.5 * smoothstep(0.35, 0.85, b.rocky);
  }

  /** Quanto a coluna e trilha: a linha de zero de um ruido lento serpenteia sem nunca acabar. */
  private pathAt(x: number, z: number): number {
    const bend = (value2(x / 4, z / 4, this.seed + 5) - 0.5) * 0.02;
    return 1 - smoothstep(0.016, 0.036, Math.abs(this.simplex.noise(x / 64 - 20, z / 64 + 80) + bend));
  }

  // ─── Construcoes ───────────────────────────────────────────────────────────

  private makeCastle(cx: number, cz: number): Site | null {
    const d = new Dice(cx, cz, this.seed + 101);
    if (!d.chance(0.8)) return null;
    const x = (cx + d.range(0.3, 0.7)) * CASTLE_CELL, z = (cz + d.range(0.3, 0.7)) * CASTLE_CELL;
    return { kind: 'castle', x, z, r: 17, level: this.hills(x, z) + 0.6, turn: Math.floor(d.next() * 4), salt: this.seed + cx * 31 + cz * 17 };
  }

  private makeRuin(cx: number, cz: number): Site | null {
    const d = new Dice(cx, cz, this.seed + 202);
    if (!d.chance(0.7)) return null;
    const x = (cx + d.range(0.25, 0.75)) * RUIN_CELL, z = (cz + d.range(0.25, 0.75)) * RUIN_CELL;
    if (this.nearCastle(x, z, 10)) return null;
    if (this.pondsNear(x, z, x, z, 16).some(p => Math.hypot(p.x - x, p.z - z) < p.r * 1.9 + 5)) return null;
    const kind = d.chance(0.5) ? 'tower' : 'wall';
    return { kind, x, z, r: kind === 'tower' ? 4 : 6, level: this.hills(x, z) + 0.15, turn: Math.floor(d.next() * 4), salt: this.seed + cx * 13 + cz * 37 };
  }

  private nearCastle(x: number, z: number, margin: number): boolean {
    let near = false;
    eachCell(x, z, x, z, CASTLE_CELL, 40, (cx, cz) => {
      const c = this.castles.get(cx, cz);
      if (c && Math.hypot(c.x - x, c.z - z) < c.r + margin + 8) near = true;
    });
    return near;
  }

  public sitesNear(x0: number, z0: number, x1: number, z1: number, reach: number): Site[] {
    const found: Site[] = [];
    const add = (s: Site | null) => {
      if (s && s.x > x0 - reach - s.r && s.x < x1 + reach + s.r && s.z > z0 - reach - s.r && s.z < z1 + reach + s.r) found.push(s);
    };
    eachCell(x0, z0, x1, z1, CASTLE_CELL, reach + 20, (cx, cz) => add(this.castles.get(cx, cz)));
    eachCell(x0, z0, x1, z1, RUIN_CELL, reach + 8, (cx, cz) => add(this.ruins.get(cx, cz)));
    return found;
  }

  // ─── Lagos ─────────────────────────────────────────────────────────────────

  private makePond(cx: number, cz: number): Pond | null {
    const d = new Dice(cx, cz, this.seed + 303);
    const x = (cx + d.range(0.36, 0.64)) * POND_CELL, z = (cz + d.range(0.36, 0.64)) * POND_CELL;
    const b = this.biome(x, z);
    if (!d.chance(0.95 - b.rocky * 0.7 - b.meadow * 0.3)) return null;
    const r = d.range(3.8, 7.2);
    // Lagos mandam nas ruinas (que desviam deles), castelos mandam nos lagos.
    if (this.nearCastle(x, z, r * 2)) return null;
    // A agua fica logo abaixo do ponto mais baixo da margem: o lago nunca precisa de represa.
    let level = Infinity;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      level = Math.min(level, this.hills(x + Math.cos(a) * r * 1.2, z + Math.sin(a) * r * 1.2));
    }
    return { x, z, r, level: level - 0.12, salt: this.seed + cx * 7 + cz * 11 };
  }

  public pondsNear(x0: number, z0: number, x1: number, z1: number, reach: number): Pond[] {
    const found: Pond[] = [];
    eachCell(x0, z0, x1, z1, POND_CELL, reach, (cx, cz) => {
      const p = this.ponds.get(cx, cz);
      if (p && p.x > x0 - reach && p.x < x1 + reach && p.z > z0 - reach && p.z < z1 + reach) found.push(p);
    });
    return found;
  }

  private shoreOf(p: Pond, x: number, z: number): number {
    const d = Math.hypot(x - p.x, z - p.z) / p.r;
    return d + (value2(x / 2.6, z / 2.6, p.salt) - 0.5) * 0.55 * Math.min(1, d * 2);
  }

  // ─── Cavernas ──────────────────────────────────────────────────────────────

  private chamberOf(cx: number, cz: number): CavePoint {
    const d = new Dice(cx, cz, this.seed + 404);
    const x = (cx + d.range(0.3, 0.7)) * CAVE_CELL, z = (cz + d.range(0.3, 0.7)) * CAVE_CELL;
    return { x, y: this.hills(x, z) - d.range(8.5, 11), z, r: d.range(2.8, 4.2) };
  }

  private makeCave(cx: number, cz: number): CaveSystem {
    const d = new Dice(cx, cz, this.seed + 505);
    const chamber = this.chamberOf(cx, cz);
    const paths: CavePoint[][] = [];

    let entrance: CaveSystem['entrance'] = null;
    for (let i = 0; i < 8 && !entrance; i++) {
      const a = d.next() * Math.PI * 2, length = d.range(17, 21);
      const x = chamber.x + Math.cos(a) * length, z = chamber.z + Math.sin(a) * length;
      const hill = { x: chamber.x + Math.cos(a) * (length - 5), z: chamber.z + Math.sin(a) * (length - 5), r: d.range(4, 5) };
      const clear = this.pondsNear(x, z, x, z, 18).every(p =>
        this.shoreOf(p, x, z) > 1.9 && this.shoreOf(p, hill.x, hill.z) > 2.1);
      if (!clear || this.sitesNear(x, z, x, z, 9).length > 0) continue;
      entrance = { x, z, hill };
      const top = this.hills(x, z);
      paths.push(this.tunnel({ x, y: top, z, r: 1.15 }, chamber, 1.4, d));
    }
    for (const [ox, oz] of [[1, 0], [0, 1]]) {
      if (d.chance(0.8)) paths.push(this.tunnel(chamber, this.chamberOf(cx + ox, cz + oz), 3.2, d));
    }
    return { chamber, paths, entrance };
  }

  /** Tunel que serpenteia entre dois pontos, com largura de gente. */
  private tunnel(a: CavePoint, b: CavePoint, sway: number, d: Dice): CavePoint[] {
    const length = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(4, Math.round(length / 1.1));
    const px = -(b.z - a.z) / length, pz = (b.x - a.x) / length;
    const w1 = d.range(1, 2), w2 = d.range(2.2, 3.6), phase = d.next() * 6.28;
    const out: CavePoint[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, hold = Math.sin(t * Math.PI);
      const off = hold * sway * (Math.sin(t * Math.PI * 2 * w1 + phase) * 0.7 + Math.sin(t * Math.PI * 2 * w2) * 0.4);
      out.push({
        x: lerp(a.x, b.x, t) + px * off, z: lerp(a.z, b.z, t) + pz * off,
        y: lerp(a.y, b.y, t), r: 0.95 + 0.4 * hash2(i, Math.round(phase * 1000), this.seed + 6)
      });
    }
    return out;
  }

  public cavesNear(x0: number, z0: number, x1: number, z1: number): CaveSystem[] {
    const found: CaveSystem[] = [];
    // Um tunel vai ate a camara da celula seguinte e ainda balanca para os lados.
    eachCell(x0, z0, x1, z1, CAVE_CELL, CAVE_CELL + 4, (cx, cz) => found.push(this.caves.get(cx, cz)));
    return found;
  }

  // ─── Degraus ───────────────────────────────────────────────────────────────

  private makePad(cx: number, cz: number): Pad | null {
    const d = new Dice(cx, cz, this.seed + 606);
    const x = (cx + d.next()) * PAD_CELL, z = (cz + d.next()) * PAD_CELL;
    const b = this.biome(x, z);
    if (!d.chance(b.garden * 0.95 + b.forest * 0.5 + b.meadow * 0.12 + b.rocky * 0.55)) return null;
    const lift = d.range(0, 0.5), r = d.range(0.9, 2.1), salt = Math.floor(d.next() * 1e6);
    let top = this.hills(x, z) + lift;
    for (const p of this.pondsNear(x, z, x, z, 17)) {
      const e = this.shoreOf(p, x, z);
      if (e < 0.55 || (e < 0.85 && d.chance(0.7))) return null;
      if (e < 2) top = Math.min(top, p.level + 0.16 + lift * 0.5 + Math.max(0, e - 1) * p.r * 0.7);
      if (e < 1.25) top = Math.max(top, p.level + 0.12);
    }
    return { x, z, r, top: Math.round(top / 0.12) * 0.12, salt };
  }

  // ─── Coluna ────────────────────────────────────────────────────────────────

  /** Junta o que mexe no chao de uma area. Dar uma area maior nao muda o resultado. */
  public nearby(x0: number, z0: number, x1: number, z1: number): Nearby {
    const pads: Pad[] = [];
    eachCell(x0, z0, x1, z1, PAD_CELL, 2.4, (cx, cz) => {
      const p = this.pads.get(cx, cz);
      if (p) pads.push(p);
    });
    const hills = this.cavesNear(x0, z0, x1, z1).flatMap(c => c.entrance ? [c.entrance.hill] : [])
      .filter(h => h.x > x0 - 6 && h.x < x1 + 6 && h.z > z0 - 6 && h.z < z1 + 6);
    return { ponds: this.pondsNear(x0, z0, x1, z1, 17), pads, sites: this.sitesNear(x0, z0, x1, z1, 9), hills };
  }

  public column(x: number, z: number, near: Nearby = this.nearby(x, z, x, z)): Column {
    const biome = this.biome(x, z);
    const smooth = this.hills(x, z);
    let ground = smooth + (value2(x / 0.55, z / 0.55, this.seed + 1) - 0.5) * 0.09;
    let site = 0;
    for (const s of near.sites) {
      const t = 1 - smoothstep(s.r, s.r + 8, Math.hypot(x - s.x, z - s.z));
      if (t <= 0) continue;
      ground = lerp(ground, s.level, t);
      site = Math.max(site, t);
    }

    let rock = smoothstep(0.55, 0.8, biome.rocky + (value2(x / 1.7, z / 1.7, this.seed + 2) - 0.5) * 0.5);
    for (const h of near.hills) {
      const d = Math.hypot(x - h.x, z - h.z) / h.r + (value2(x / 1.1, z / 1.1, this.seed + 3) - 0.5) * 0.4;
      if (d >= 1.1) continue;
      ground += 3.6 * (1 - smoothstep(0.45, 1, d)) + 0.5 * (value2(x / 0.7, z / 0.7, this.seed + 4) - 0.5) * (1 - smoothstep(0.7, 1.1, d));
      rock = Math.max(rock, 1 - smoothstep(0.8, 1.08, d));
    }

    const path = this.pathAt(x, z) * (1 - rock);
    let shore = 9, pond: Pond | null = null;
    for (const p of near.ponds) {
      const e = this.shoreOf(p, x, z);
      if (e < shore) { shore = e; pond = p; }
      if (e >= 1 && e < 2) ground = Math.min(ground, p.level + 0.2 + (e - 1) * p.r * 0.75);
    }
    const inside = pond !== null && shore < 1;
    if (inside) ground = pond!.level - 0.14 - 1.05 * smoothstep(1, 0.5, shore) - 0.12 * value2(x / 0.8, z / 0.8, this.seed + 8);

    // Degraus: a uniao de discos planos da as bordas lobadas, uma por cima da outra.
    const keep = Math.max(path * (inside ? 0 : 1), site);
    if (keep < 0.6) {
      let best = -Infinity;
      for (const p of near.pads) {
        const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
        if (d > p.r * 1.2 || p.top <= best) continue;
        const r = p.r * (0.86 + 0.28 * value2(x / 0.5, z / 0.5, p.salt));
        if (d >= r) continue;
        // Os ultimos centimetros caem em curva: borda de grama, nao quina de caixa.
        const lip = Math.max(0, 1 - (r - d) / 0.14);
        best = Math.max(best, p.top - 0.11 * lip * lip);
      }
      if (best > ground) ground = best;
    }
    ground -= 0.07 * path;

    // Por ultimo, a margem: em volta da agua o chao fica sempre acima dela, senao o lago vaza.
    for (const p of near.ponds) {
      const e = this.shoreOf(p, x, z);
      if (e >= 1 && e < 1.9) ground = Math.max(ground, p.level + 0.1 - Math.max(0, e - 1.3) * p.r * 0.5);
    }
    const water = inside && ground < pond!.level ? pond!.level : -Infinity;
    return { ground, water, shore, path, rock, site, biome };
  }

  public ground(x: number, z: number): number { return this.column(x, z).ground; }

  /** Distancia a boca de caverna mais proxima, em metros, ate `reach`. */
  public mouthDistance(x: number, z: number, reach: number): number {
    let best = reach;
    for (const c of this.cavesNear(x, z, x, z)) {
      if (!c.entrance) continue;
      const path = c.paths[0];
      for (let i = 0; i < 7 && i < path.length; i++) best = Math.min(best, Math.hypot(path[i].x - x, path[i].z - z));
    }
    return best;
  }
}

