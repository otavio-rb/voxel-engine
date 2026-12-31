import type { ChunkContext } from '@voxel/engine/chunk-worker';
import { BlockType } from '../blocks';
import { columnHash } from './overworldShape';

const B = BlockType;

/** Sorteios em sequencia, sempre os mesmos para o mesmo lugar e semente. */
export class Dice {
  private state: number;

  constructor(seed: number, x: number, z: number, salt: number) {
    this.state = Math.floor(columnHash(seed, x, z, salt) * 4294967296) | 0;
  }

  /** De 0 a 1, sem chegar a 1. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Inteiro de `from` a `to`, com os dois. */
  int(from: number, to: number): number {
    return from + Math.floor(this.next() * (to - from + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  side(): [number, number] {
    return SIDES[Math.floor(this.next() * 4)];
  }
}

export const SIDES: Array<[number, number]> = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Ate onde uma estrutura passa da coluna em que nasce. Quem planta olha esta margem em volta do chunk. */
export const MAX_REACH = 10;

/**
 * Escreve estruturas que atravessam chunks. Cada chunk refaz a estrutura inteira e fica com a parte
 * dele, entao nada aqui pode depender do que ha nos vizinhos: so do lugar e dos dados.
 */
export class Planter {
  constructor(private readonly ctx: ChunkContext, private readonly seed: number, private readonly groundAt: (x: number, z: number) => number) {}

  dice(x: number, z: number, salt: number): Dice {
    return new Dice(this.seed, x, z, salt);
  }

  ground(x: number, z: number): number {
    return this.groundAt(x, z);
  }

  /** Tronco, pedra, gelo: toma o lugar do que houver. */
  put(x: number, y: number, z: number, id: number): void {
    this.ctx.setBlock(x, y, z, id);
  }

  /** Folha: so onde esta vazio. */
  leaf(x: number, y: number, z: number, id: number): void {
    if (this.inside(x, y, z) && this.ctx.getBlock(x, y, z) === -1) this.ctx.setBlock(x, y, z, id);
  }

  private inside(x: number, y: number, z: number): boolean {
    const c = this.ctx;
    return x >= c.startX && x < c.endX && y >= c.startY && y < c.endY && z >= c.startZ && z < c.endZ;
  }

  column(x: number, y0: number, y1: number, z: number, id: number): void {
    for (let y = y0; y <= y1; y++) this.put(x, y, z, id);
  }

  /** Copa arredondada, com a borda falhada. */
  blob(cx: number, cy: number, cz: number, rx: number, ry: number, id: number, second = id): void {
    const { ctx } = this, h = Math.ceil(rx), v = Math.ceil(ry);
    if (cx + h < ctx.startX || cx - h >= ctx.endX || cz + h < ctx.startZ || cz - h >= ctx.endZ || cy + v < ctx.startY || cy - v >= ctx.endY) return;
    for (let y = -v; y <= v; y++) {
      for (let z = -h; z <= h; z++) {
        for (let x = -h; x <= h; x++) {
          const d = (x * x + z * z) / (rx * rx) + (y * y) / (ry * ry);
          if (d > 1.08) continue;
          const roll = columnHash(this.seed + y + cy, cx + x, cz + z, 301);
          if (d > 0.72 && roll > 0.68) continue;
          this.leaf(cx + x, cy + y, cz + z, second !== id && roll < 0.3 ? second : id);
        }
      }
    }
  }

  /** Disco de folhas de uma camada, para copas chatas. */
  disc(cx: number, y: number, cz: number, r: number, id: number): void {
    const h = Math.ceil(r);
    for (let z = -h; z <= h; z++) {
      for (let x = -h; x <= h; x++) {
        const d = x * x + z * z;
        if (d > r * r + 0.6 || (d > r * r * 0.75 && columnHash(this.seed + y, cx + x, cz + z, 302) > 0.75)) continue;
        this.leaf(cx + x, y, cz + z, id);
      }
    }
  }

  // ── Folhosas ───────────────────────────────────────────────────────────────

  oak(x: number, y: number, z: number, d: Dice, log: number, leaves: number, second = leaves): void {
    const h = d.int(5, 7);
    this.blob(x, y + h, z, 2.9, 2.4, leaves, second);
    this.column(x, y + 1, y + h, z, log);
  }

  /** Carvalho velho: tronco mais alto, com galhos que levam cada um a sua copa. */
  greatOak(x: number, y: number, z: number, d: Dice, log: number, leaves: number, second = leaves): void {
    const h = d.int(8, 11);
    for (const [dx, dz] of SIDES) {
      if (d.chance(0.55)) this.put(x + dx, y + 1, z + dz, log);
      if (!d.chance(0.75)) continue;
      const from = y + h - d.int(2, 5), reach = d.int(2, 4);
      for (let i = 1; i <= reach; i++) this.put(x + dx * i, from + (i >> 1), z + dz * i, log);
      this.blob(x + dx * reach, from + (reach >> 1) + 1, z + dz * reach, 2.6, 1.9, leaves, second);
    }
    this.blob(x, y + h + 1, z, 3.6, 2.7, leaves, second);
    this.column(x, y + 1, y + h, z, log);
  }

  birch(x: number, y: number, z: number, d: Dice, leaves: number = B.BirchLeaves): void {
    const h = d.int(7, 10);
    this.blob(x, y + h - 1, z, 2.2, 3.1, leaves);
    this.column(x, y + 1, y + h, z, B.BirchLog);
  }

  /** Alta e fina, com a copa em andares; serve tambem para o choupo do outono. */
  slender(x: number, y: number, z: number, d: Dice, log: number, leaves: number): void {
    const h = d.int(11, 15);
    for (let i = 4; i <= h + 1; i++) {
      const r = i > h ? 0 : i === h || i === 4 ? 1 : (i & 1) ? 1.5 : 2;
      this.disc(x, y + i, z, r, leaves);
    }
    this.column(x, y + 1, y + h, z, log);
  }

  cherry(x: number, y: number, z: number, d: Dice): void {
    const h = d.int(5, 7), [dx, dz] = d.side(), leaves = B.CherryLeaves;
    let tx = x, tz = z;
    for (let i = 1; i <= h; i++) {
      if (i === 3 || i === h - 1) { this.put(tx, y + i, tz, B.Wood); tx += dx; tz += dz; }
      this.put(tx, y + i, tz, B.Wood);
    }
    const reach = d.int(2, 3), by = y + h - 2;
    for (let i = 1; i <= reach; i++) this.put(tx - dx * i, by + (i > 1 ? 1 : 0), tz - dz * i, B.Wood);
    this.blob(tx - dx * reach, by + 2, tz - dz * reach, 2.8, 1.5, leaves);
    this.blob(tx, y + h + 1, tz, 4.1, 1.9, leaves);
  }

  /** Cerejeira chorona: a borda da copa cai em cortinas. */
  weepingCherry(x: number, y: number, z: number, d: Dice): void {
    const h = d.int(6, 8), leaves = B.CherryLeaves;
    this.blob(x, y + h, z, 3.9, 2, leaves);
    for (let a = 0; a < 14; a++) {
      const t = a / 14 * Math.PI * 2, lx = x + Math.round(Math.cos(t) * 3.5), lz = z + Math.round(Math.sin(t) * 3.5);
      const drop = d.int(2, 5);
      for (let i = 0; i < drop; i++) this.leaf(lx, y + h - i, lz, leaves);
    }
    this.column(x, y + 1, y + h, z, B.Wood);
  }

  // ── Coniferas ──────────────────────────────────────────────────────────────

  /** Pinheiro em saias: `wide` abre a base, e `snow` deixa neve em cima das folhas. */
  pine(x: number, y: number, z: number, d: Dice, wide: boolean, snow: boolean): void {
    const h = wide ? d.int(10, 14) : d.int(12, 18);
    const low = wide ? 2 : d.int(4, 6), most = wide ? 4 : 2.4;
    for (let i = low; i <= h + 1; i++) {
      const fall = (h + 1 - i) / (h + 1 - low);
      // Uma saia a cada tres camadas, que encolhe ate a seguinte.
      const r = i > h ? 0 : Math.max(1, fall * most + 0.8 - ((i - low) % 3) * 0.8);
      this.disc(x, y + i, z, r, B.PineLeaves);
      if (snow && ((i - low) % 3 === 0 || i > h)) this.disc(x, y + i + 1, z, i > h ? 0 : r * 0.8, B.Snow);
    }
    this.column(x, y + 1, y + h, z, B.PineLog);
  }

  /** Tronco morto em pe, com tocos de galho. */
  snag(x: number, y: number, z: number, d: Dice, log: number): void {
    const h = d.int(4, 8);
    this.column(x, y + 1, y + h, z, log);
    for (let i = d.int(1, 3); i > 0; i--) {
      const [dx, dz] = d.side(), by = y + d.int(2, h);
      this.put(x + dx, by, z + dz, log);
      if (d.chance(0.4)) this.put(x + dx * 2, by + 1, z + dz * 2, log);
    }
  }

  // ── Quentes ────────────────────────────────────────────────────────────────

  /** Acacia: o tronco dobra e a copa e chata, em dois andares. */
  acacia(x: number, y: number, z: number, d: Dice): void {
    const straight = d.int(3, 4), lean = d.int(2, 3), [dx, dz] = d.side();
    this.column(x, y + 1, y + straight, z, B.AcaciaLog);
    let tx = x, tz = z, ty = y + straight;
    for (let i = 0; i < lean; i++) { tx += dx; tz += dz; this.put(tx, ty, tz, B.AcaciaLog); ty++; this.put(tx, ty, tz, B.AcaciaLog); }
    this.disc(tx, ty + 1, tz, 4.2, B.AcaciaLeaves);
    this.disc(tx, ty + 2, tz, 2.4, B.AcaciaLeaves);

    if (!d.chance(0.65)) return;
    // O segundo galho sai para o outro lado, mais baixo.
    const arm = d.int(2, 3), by = y + straight - 1;
    for (let i = 1; i <= arm; i++) this.put(x - dx * i, by + i, z - dz * i, B.AcaciaLog);
    this.disc(x - dx * arm, by + arm + 1, z - dz * arm, 3, B.AcaciaLeaves);
    this.disc(x - dx * arm, by + arm + 2, z - dz * arm, 1.4, B.AcaciaLeaves);
  }

  /** Gigante da selva: tronco de 2x2, raizes em tabua, copa larga e cipos. */
  jungleGiant(x: number, y: number, z: number, d: Dice): void {
    const h = d.int(17, 24);
    for (const [ox, oz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) this.column(x + ox, y - 1, y + h, z + oz, B.JungleLog);
    for (const [rx, rz] of [[-1, 0], [2, 1], [1, -1], [0, 2]]) {
      this.column(x + rx, y - 1, y + d.int(1, 4), z + rz, B.JungleLog);
    }
    for (const [dx, dz] of SIDES) {
      if (!d.chance(0.7)) continue;
      const by = y + h - d.int(4, 8), sx = dx > 0 ? x + 1 : x, sz = dz > 0 ? z + 1 : z;
      for (let i = 1; i <= 3; i++) this.put(sx + dx * i, by + (i >> 1), sz + dz * i, B.JungleLog);
      this.blob(sx + dx * 4, by + 2, sz + dz * 4, 2.7, 1.5, B.JungleLeaves);
    }
    this.blob(x, y + h + 1, z, 5.6, 2.4, B.JungleLeaves);
    this.vines(x, y + h - 1, z, 5, 10, d.int(3, 9), d);
  }

  jungleTree(x: number, y: number, z: number, d: Dice): void {
    const h = d.int(8, 13);
    this.blob(x, y + h, z, 3.4, 1.9, B.JungleLeaves);
    if (d.chance(0.5)) this.blob(x + d.int(-1, 1), y + h - 4, z + d.int(-1, 1), 2.1, 1.1, B.JungleLeaves);
    this.column(x, y + 1, y + h, z, B.JungleLog);
    this.vines(x, y + h - 2, z, 3, 4, 6, d);
  }

  /** Cipos pendurados em volta de uma copa. */
  private vines(x: number, y: number, z: number, radius: number, count: number, longest: number, d: Dice): void {
    for (let i = 0; i < count; i++) {
      const a = d.next() * Math.PI * 2, r = radius * (0.55 + d.next() * 0.4), length = d.int(2, Math.max(2, longest));
      const vx = x + Math.round(Math.cos(a) * r), vz = z + Math.round(Math.sin(a) * r);
      for (let k = 0; k < length; k++) this.leaf(vx, y - k, vz, B.CaveVine);
    }
  }

  /** Palmeira: tronco curvo e folhas que arqueiam. */
  palm(x: number, y: number, z: number, d: Dice): void {
    const h = d.int(6, 9), [dx, dz] = d.side();
    let tx = x, tz = z;
    for (let i = 0; i <= h; i++) {
      if (i === (h >> 1) || i === h - 1) { tx += dx; tz += dz; }
      this.put(tx, y + i, tz, B.PalmLog);
    }
    const top = y + h + 1;
    this.leaf(tx, top, tz, B.PalmLeaves);
    for (let sx = -1; sx <= 1; sx++) {
      for (let sz = -1; sz <= 1; sz++) {
        if (sx === 0 && sz === 0) continue;
        const reach = sx !== 0 && sz !== 0 ? 2 : 4;
        for (let i = 1; i <= reach; i++) this.leaf(tx + sx * i, top - (i > 2 ? i - 2 : 0), tz + sz * i, B.PalmLeaves);
        if (reach === 4) this.leaf(tx + sx * 4, top - 3, tz + sz * 4, B.PalmLeaves);
      }
    }
  }

  /** Mangue: raizes em arco que descem ate a lama, copa baixa e larga, cipos. */
  mangrove(x: number, y: number, z: number, d: Dice): void {
    const lift = Math.max(y, 32) + d.int(2, 3), h = d.int(4, 7);
    for (const [dx, dz] of SIDES) {
      const reach = d.int(1, 2);
      for (let i = 1; i <= reach; i++) this.put(x + dx * i, lift - i + 1, z + dz * i, B.MangroveLog);
      const fx = x + dx * reach, fz = z + dz * reach;
      this.column(fx, Math.min(this.ground(fx, fz), lift), lift - reach + 1, fz, B.MangroveLog);
    }
    this.column(x, lift, lift + h, z, B.MangroveLog);
    const [bx, bz] = d.side();
    for (let i = 1; i <= 3; i++) this.put(x + bx * i, lift + h - 2 + (i >> 1), z + bz * i, B.MangroveLog);
    this.blob(x + bx * 3, lift + h, z + bz * 3, 2.8, 1.4, B.MangroveLeaves);
    this.blob(x, lift + h + 1, z, 4.2, 1.8, B.MangroveLeaves);
    this.vines(x, lift + h - 1, z, 4, 9, h, d);
  }

  saguaro(x: number, y: number, z: number, d: Dice): void {
    const h = d.int(3, 7);
    this.column(x, y + 1, y + h, z, B.Cactus);
    if (h < 4) return;
    const [dx, dz] = d.side();
    for (const s of d.chance(0.5) ? [1, -1] : [1]) {
      const from = y + d.int(2, h - 2);
      this.put(x + dx * s, from, z + dz * s, B.Cactus);
      this.column(x + dx * 2 * s, from, from + d.int(1, 3), z + dz * 2 * s, B.Cactus);
    }
  }

  // ── Rente ao chao ──────────────────────────────────────────────────────────

  bush(x: number, y: number, z: number, d: Dice, leaves: number, log: number = B.Wood): void {
    this.blob(x, y + 1, z, 1.3 + d.next() * 0.9, 1.4, leaves);
    this.put(x, y + 1, z, log);
  }

  /** Tronco caido, acompanhando o chao. `cover` cresce em cima dele. */
  fallenLog(x: number, y: number, z: number, d: Dice, log: number, cover = -1): void {
    const [dx, dz] = d.side(), length = d.int(3, 6);
    // Numa ladeira ele ficaria no ar: so deita onde o chao e plano.
    for (let i = 0; i < length; i++) if (this.ground(x + dx * i, z + dz * i) !== y) return;
    for (let i = 0; i < length; i++) {
      this.put(x + dx * i, y + 1, z + dz * i, log);
      if (cover >= 0 && d.chance(0.45)) this.leaf(x + dx * i, y + 2, z + dz * i, cover);
    }
  }

  stump(x: number, y: number, z: number, d: Dice, log: number): void {
    this.column(x, y + 1, y + d.int(1, 2), z, log);
  }

  /** Pedra meio enterrada. `patch` mancha uma parte dela. */
  boulder(x: number, y: number, z: number, d: Dice, rock: number, patch = rock): void {
    const r = 1.1 + d.next() * 1.5, h = Math.ceil(r), sink = d.int(0, 1);
    for (let oy = -h; oy <= h; oy++) {
      for (let oz = -h; oz <= h; oz++) {
        for (let ox = -h; ox <= h; ox++) {
          const roll = columnHash(this.seed + oy, x + ox, z + oz, 303);
          if (ox * ox + oy * oy * 1.4 + oz * oz > r * r + (roll - 0.5) * 1.2) continue;
          this.put(x + ox, y + 1 - sink + oy, z + oz, oy >= 0 && roll > 0.6 ? patch : rock);
        }
      }
    }
  }

  /** Pilar de rocha listrada que a erosao deixou. */
  hoodoo(x: number, y: number, z: number, d: Dice, band: (y: number) => number): void {
    const h = d.int(5, 11);
    for (let i = 0; i <= h; i++) {
      // Base larga, pescoco fino e um chapeu.
      const r = i === 0 ? 1.5 : i >= h - 1 ? 1.5 : i < h * 0.4 ? 1 : 0;
      for (let oz = -1; oz <= 1; oz++) {
        for (let ox = -1; ox <= 1; ox++) if (ox * ox + oz * oz <= r * r) this.put(x + ox, y + i, z + oz, band(y + i));
      }
    }
  }

  /** Agulha de gelo, com o miolo azul. */
  iceSpike(x: number, y: number, z: number, d: Dice, tall: boolean): void {
    const h = tall ? d.int(13, 24) : d.int(4, 9), r0 = tall ? 2.3 + d.next() * 1.3 : 1.2 + d.next() * 0.7;
    const lx = (d.next() - 0.5) * 0.16, lz = (d.next() - 0.5) * 0.16;
    for (let i = -2; i <= h; i++) {
      const r = r0 * Math.pow(1 - Math.max(i, 0) / (h + 1), 0.8), n = Math.ceil(r);
      const cx = x + Math.round(lx * i), cz = z + Math.round(lz * i);
      for (let oz = -n; oz <= n; oz++) {
        for (let ox = -n; ox <= n; ox++) {
          const q = ox * ox + oz * oz;
          if (q <= r * r + 0.2) this.put(cx + ox, y + i, cz + oz, q <= r * r * 0.2 || i < 2 && q < 2 ? B.BlueIce : B.PackedIce);
        }
      }
    }
  }
}
