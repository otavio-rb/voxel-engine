import { TONE } from './palette';
import { TinyBlockType } from '../blocks';
import { hash3 } from './noise';

/** Janela de voxels de um chunk, escrita direto no array. */
export interface Canvas {
  blocks: Int16Array;
  size: number;
  x0: number; y0: number; z0: number;
  salt: number;
}

/**
 * Tons de uma casca, do escuro ao claro, e o tom unico do miolo.
 *
 * O miolo e uniforme de proposito: ninguem o ve, e brick de um bloco so nao ocupa o atlas.
 */
export interface Coat { tones: readonly number[]; core: number; /** Toma o lugar da agua parada, como a raiz de um mangue. */ wades?: boolean }

interface Capsule { kind: 0; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; r0: number; r1: number; coat: Coat }
interface Tuft { kind: 1; x: number; y: number; z: number; rx: number; ry: number; rz: number; coat: Coat; clump: number; loose: number }
type Part = Capsule | Tuft;

/**
 * Um objeto inteiro (arvore, arbusto, pedra), em voxels do mundo, montado uma vez.
 *
 * Cada chunk desenha so a fatia que cai nele, a partir das MESMAS pecas. E o que faz uma copa de
 * 7 m sair inteira atravessando dezenas de chunks de 1,28 m: escrever o objeto no chunk onde ele
 * nasce, como antes, cortava tudo na primeira borda.
 */
export class Plan {
  public readonly parts: Part[] = [];
  public minX = Infinity; public minY = Infinity; public minZ = Infinity;
  public maxX = -Infinity; public maxY = -Infinity; public maxZ = -Infinity;

  /** `s` = voxels por metro; as medidas entram em metros. */
  constructor(private readonly s: number) {}

  /** Um galho nunca e mais fino que `THIN`: abaixo disso ele sai em pedacos que nao se tocam, e um corte os deixaria no ar. */
  public capsule(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1: number, coat: Coat): this {
    const s = this.s, r = Math.max(r0, r1) * s + 1;
    this.parts.push({ kind: 0, x0: x0 * s, y0: y0 * s, z0: z0 * s, x1: x1 * s, y1: y1 * s, z1: z1 * s, r0: Math.max(THIN, r0 * s), r1: Math.max(THIN, r1 * s), coat });
    this.grow(Math.min(x0, x1) * s - r, Math.min(y0, y1) * s - r, Math.min(z0, z1) * s - r, Math.max(x0, x1) * s + r, Math.max(y0, y1) * s + r, Math.max(z0, z1) * s + r);
    return this;
  }

  /** Massa irregular feita de torroes. `loose` de 0 (pedra) a 1 (folhagem rala). */
  public tuft(x: number, y: number, z: number, rx: number, ry: number, rz: number, coat: Coat, clump = 0.15, loose = 1): this {
    const s = this.s, k = 1.12 * s;
    this.parts.push({ kind: 1, x: x * s, y: y * s, z: z * s, rx: rx * s, ry: ry * s, rz: rz * s, coat, clump: Math.max(2, Math.round(clump * s)), loose });
    this.grow(x * s - rx * k, y * s - ry * k, z * s - rz * k, x * s + rx * k, y * s + ry * k, z * s + rz * k);
    return this;
  }

  private grow(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    this.minX = Math.min(this.minX, ax); this.minY = Math.min(this.minY, ay); this.minZ = Math.min(this.minZ, az);
    this.maxX = Math.max(this.maxX, bx); this.maxY = Math.max(this.maxY, by); this.maxZ = Math.max(this.maxZ, bz);
  }

  public touches(c: Canvas): boolean {
    return this.maxX >= c.x0 && this.minX < c.x0 + c.size && this.maxZ >= c.z0 && this.minZ < c.z0 + c.size &&
      this.maxY >= c.y0 && this.minY < c.y0 + c.size;
  }

  /** Se o ponto, em voxels, esta a menos de `margin` de alguma peca. */
  public covers(x: number, y: number, z: number, margin: number): boolean {
    if (x < this.minX - margin || x > this.maxX + margin || y < this.minY - margin || y > this.maxY + margin || z < this.minZ - margin || z > this.maxZ + margin) return false;
    return this.parts.some(p => {
      if (p.kind === 1) return ((x - p.x) / (p.rx + margin)) ** 2 + ((y - p.y) / (p.ry + margin)) ** 2 + ((z - p.z) / (p.rz + margin)) ** 2 < 1;
      const dx = p.x1 - p.x0, dy = p.y1 - p.y0, dz = p.z1 - p.z0;
      const t = Math.max(0, Math.min(1, ((x - p.x0) * dx + (y - p.y0) * dy + (z - p.z0) * dz) / (dx * dx + dy * dy + dz * dz + 1e-6)));
      return Math.hypot(x - p.x0 - dx * t, y - p.y0 - dy * t, z - p.z0 - dz * t) < Math.max(p.r0, p.r1) + margin;
    });
  }

  public draw(c: Canvas): void {
    // Madeira antes de folha: o galho atravessa a copa.
    for (const p of this.parts) if (p.kind === 0) drawCapsule(c, p);
    for (const p of this.parts) if (p.kind === 1) drawTuft(c, p);
  }
}

const THIN = 0.87;

const span = (lo: number, hi: number, at: number, size: number): [number, number] =>
  [Math.max(0, Math.floor(lo) - at), Math.min(size - 1, Math.ceil(hi) - at)];

function drawCapsule(c: Canvas, p: Capsule): void {
  const r = Math.max(p.r0, p.r1) + 1, { size } = c;
  const [ax, bx] = span(Math.min(p.x0, p.x1) - r, Math.max(p.x0, p.x1) + r, c.x0, size);
  const [ay, by] = span(Math.min(p.y0, p.y1) - r, Math.max(p.y0, p.y1) + r, c.y0, size);
  const [az, bz] = span(Math.min(p.z0, p.z1) - r, Math.max(p.z0, p.z1) + r, c.z0, size);
  if (ax > bx || ay > by || az > bz) return;
  const dx = p.x1 - p.x0, dy = p.y1 - p.y0, dz = p.z1 - p.z0, inv = 1 / (dx * dx + dy * dy + dz * dz + 1e-6);
  const { tones, core, wades } = p.coat, n = tones.length;
  for (let y = ay; y <= by; y++) for (let z = az; z <= bz; z++) {
    let i = (y * size + z) * size + ax;
    for (let x = ax; x <= bx; x++, i++) {
      if (c.blocks[i] >= 0 && !(wades && c.blocks[i] === TinyBlockType.ClearWater)) continue;
      const wx = x + c.x0, wy = y + c.y0, wz = z + c.z0;
      const qx = wx + 0.5 - p.x0, qy = wy + 0.5 - p.y0, qz = wz + 0.5 - p.z0;
      let t = (qx * dx + qy * dy + qz * dz) * inv;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = qx - dx * t, ey = qy - dy * t, ez = qz - dz * t;
      const d = Math.sqrt(ex * ex + ey * ey + ez * ez), rad = p.r0 + (p.r1 - p.r0) * t;
      if (d > rad * 1.15) continue;
      // Sulcos da casca: compridos no sentido do tronco.
      const groove = hash3(wx >> 1, wy >> 3, wz >> 1, c.salt);
      if (d > rad * (0.85 + 0.3 * groove)) continue;
      c.blocks[i] = d < rad - 3 ? core : tones[Math.min(n - 1, Math.floor((groove * 0.7 + hash3(wx, wy, wz, c.salt) * 0.3) * n))];
    }
  }
}

function drawTuft(c: Canvas, p: Tuft): void {
  const k = 1.12, { size, salt } = c;
  const [ax, bx] = span(p.x - p.rx * k, p.x + p.rx * k, c.x0, size);
  const [ay, by] = span(p.y - p.ry * k, p.y + p.ry * k, c.y0, size);
  const [az, bz] = span(p.z - p.rz * k, p.z + p.rz * k, c.z0, size);
  if (ax > bx || ay > by || az > bz) return;
  const { tones, core } = p.coat, n = tones.length, q = p.clump, loose = p.loose;
  // Espessura da casca, em unidades do raio: dela para dentro o tom e um so.
  const skin = Math.min(0.5, 3.5 / Math.min(p.rx, p.ry, p.rz));
  const lowest = 1 - 0.3 * loose - 0.05 - skin;
  for (let y = ay; y <= by; y++) {
    const wy = y + c.y0, v = (wy + 0.5 - p.y) / p.ry, cy = Math.floor(wy / q);
    for (let z = az; z <= bz; z++) {
      const wz = z + c.z0, w = (wz + 0.5 - p.z) / p.rz, vw = v * v + w * w, cz = Math.floor(wz / q);
      if (vw > k * k) continue;
      let i = (y * size + z) * size + ax;
      for (let x = ax; x <= bx; x++, i++) {
        if (c.blocks[i] >= 0) continue;
        const wx = x + c.x0, u = (wx + 0.5 - p.x) / p.rx, d = Math.sqrt(u * u + vw);
        if (d > k) continue;
        if (d < lowest) { c.blocks[i] = core; continue; }
        const lump = hash3(Math.floor(wx / q), cy, cz, salt);
        const edge = 1.08 - (0.38 * loose + 0.08) * lump;
        if (d > edge) continue;
        if (d < edge - skin) { c.blocks[i] = core; continue; }
        const speck = hash3(wx, wy, wz, salt);
        // Folha solta na borda: tira o contorno liso.
        if (loose > 0.5 && d > edge - 0.1 && speck < 0.4) continue;
        const light = 0.42 + v * 0.3 + (lump - 0.5) * 0.5 + (speck - 0.5) * 0.35;
        c.blocks[i] = tones[light <= 0 ? 0 : light >= 1 ? n - 1 : Math.floor(light * n)];
      }
    }
  }
}

const coat = (core: number, ...tones: number[]): Coat => ({ tones, core });
const T = TONE;

export const COATS = {
  barkBrown: coat(T.barkMid, T.barkDark, T.barkMid, T.barkMid, T.barkLight),
  barkWarm: coat(T.barkMid, T.barkMid, T.barkLight, T.soilWarm),
  barkGrey: coat(T.barkGrey, T.stoneMid, T.barkGrey, T.barkGrey, T.barkPale),
  barkBirch: coat(T.barkPale, T.barkDark, T.barkPale, T.barkPale, T.barkPale, T.barkPale, T.barkGrey, T.barkPale),
  maple: coat(T.leafScarlet, T.leafRed, T.leafRed, T.leafScarlet, T.leafScarlet, T.leafOrange, T.leafOrange),
  orange: coat(T.leafOrange, T.leafRed, T.leafScarlet, T.leafOrange, T.leafOrange, T.leafAmber),
  green: coat(T.leafGreen, T.leafDark, T.leafGreen, T.leafGreen, T.leafLight, T.leafLime),
  lime: coat(T.leafLight, T.leafGreen, T.leafLight, T.leafLight, T.leafLime, T.leafLime),
  slate: coat(T.leafTeal, T.leafSlate, T.leafSlate, T.leafTeal, T.leafTeal, T.leafMist),
  pine: coat(T.pineMid, T.pineDark, T.pineDark, T.pineMid, T.pineMid, T.pineLight),
  gold: coat(T.leafGold, T.leafHoney, T.leafHoney, T.leafGold, T.leafGold),
  petal: coat(T.petalMid, T.petalDeep, T.petalMid, T.petalMid, T.petalLight, T.petalLight),
  stone: coat(T.stoneGrey, T.stoneDark, T.stoneMid, T.stoneGrey, T.stonePale, T.stoneMoss),
  boulder: coat(T.stoneGrey, T.stoneMid, T.stoneGrey, T.stoneGrey, T.stonePale),
  acacia: coat(T.leafAcacia, T.leafAcaciaDark, T.leafAcaciaDark, T.leafAcacia, T.leafAcacia, T.leafAcaciaLight),
  dryBush: coat(T.leafDry, T.leafAcaciaDark, T.leafDry, T.leafDry, T.leafAcaciaLight),
  palm: coat(T.leafPalm, T.leafDark, T.leafPalm, T.leafPalm, T.leafPalmLight),
  mangrove: coat(T.leafDark, T.pineDark, T.leafDark, T.leafDark, T.leafGreen, T.leafVine),
  vine: coat(T.leafVine, T.leafDark, T.leafVine, T.leafVine, T.leafGreen),
  snowPine: coat(T.pineMid, T.pineDark, T.pineMid, T.pineSnow, T.pineSnow),
  barkPalm: coat(T.barkPalm, T.barkPalmDark, T.barkPalm, T.barkPalm),
  barkDry: coat(T.barkDry, T.barkDryDark, T.barkDry, T.barkDry),
  barkSwamp: { ...coat(T.barkSwamp, T.barkDark, T.barkSwamp, T.barkSwamp, T.barkSwampPale), wades: true },
  cactus: coat(T.cactusMid, T.cactusDark, T.cactusMid, T.cactusMid, T.cactusLight),
  sandstone: coat(T.rockTan, T.rockRust, T.rockRust, T.rockTan, T.rockTan, T.sandDeep),
  termites: coat(T.rockRust, T.soilWarm, T.rockRust, T.rockRust, T.rockTan),
  cypress: coat(T.pineDark, T.pineDark, T.pineDark, T.pineMid, T.leafDark),
  clay: coat(T.clayRed, T.clayBrown, T.clayRed, T.clayRed, T.clayOrange),
  clayPale: coat(T.clayYellow, T.clayOrange, T.clayYellow, T.clayYellow, T.clayCream),
  clayDark: coat(T.clayPlum, T.clayBrown, T.clayPlum, T.clayPlum),
  snow: coat(T.snowMid, T.snowShade, T.snowMid, T.snowLight, T.snowLight),
  snowRock: coat(T.stoneGrey, T.stoneDark, T.stoneMid, T.stoneGrey, T.snowMid, T.snowLight),
  ice: coat(T.iceMid, T.iceDeep, T.iceMid, T.iceMid, T.iceLight),
  lamp: coat(T.lamp, T.lamp),
  glowMoss: coat(T.mossBright, T.mossDeep, T.mossBright, T.mossGlow, T.mossGlow),
  crystal: coat(T.crystalBlue, T.crystalDeep, T.crystalBlue, T.crystalGlow, T.crystalPale),
  drip: coat(T.caveWarm, T.caveMid, T.caveWarm, T.caveTan)
} satisfies Record<string, Coat>;

