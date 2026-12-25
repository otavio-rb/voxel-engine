/** Ruidos e sorteios sem estado: o mesmo ponto da o mesmo valor em qualquer worker e ordem. */

export function hash2(x: number, z: number, salt: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 1274126177) ^ Math.imul(salt | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function hash3(x: number, y: number, z: number, salt: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 3266489917) ^
    Math.imul(z | 0, 1274126177) ^ Math.imul(salt | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Ruido de valor suave, periodo 1, de 0 a 1. */
export function value2(x: number, z: number, salt: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, salt), b = hash2(ix + 1, iz, salt);
  const c = hash2(ix, iz + 1, salt), d = hash2(ix + 1, iz + 1, salt);
  const top = a + (b - a) * fx;
  return top + (c + (d - c) * fx - top) * fz;
}

export function value3(x: number, y: number, z: number, salt: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const edge = (dy: number, dz: number) => {
    const a = hash3(ix, iy + dy, iz + dz, salt);
    return a + (hash3(ix + 1, iy + dy, iz + dz, salt) - a) * fx;
  };
  const near = edge(0, 0) + (edge(1, 0) - edge(0, 0)) * fy;
  const far = edge(0, 1) + (edge(1, 1) - edge(0, 1)) * fy;
  return near + (far - near) * fz;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/** Sorteio em sequencia para montar um objeto: a semente e a celula dele. */
export class Dice {
  private state: number;
  constructor(cx: number, cz: number, salt: number) {
    this.state = (hash2(cx, cz, salt) * 4294967296) | 0;
  }
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(list: readonly T[]): T { return list[Math.floor(this.next() * list.length)]; }
}

/**
 * Valor por celula de uma grade, calculado uma vez. E so memoria: o valor depende da celula e da
 * semente, entao esvaziar nao muda o mundo.
 */
export class CellCache<T> {
  private readonly cells = new Map<number, T>();
  constructor(private readonly make: (cx: number, cz: number) => T, private readonly limit = 4096) {}
  get(cx: number, cz: number): T {
    const key = (cx + 1048576) * 2097152 + (cz + 1048576);
    let value = this.cells.get(key);
    if (value === undefined) {
      value = this.make(cx, cz);
      if (this.cells.size >= this.limit) this.cells.clear();
      this.cells.set(key, value);
    }
    return value;
  }
}

/** Visita as celulas de lado `size` a ate `reach` do retangulo, sempre na mesma ordem. */
export function eachCell(
  x0: number, z0: number, x1: number, z1: number, size: number, reach: number,
  visit: (cx: number, cz: number) => void
): void {
  const ax = Math.floor((x0 - reach) / size), bx = Math.floor((x1 + reach) / size);
  const az = Math.floor((z0 - reach) / size), bz = Math.floor((z1 + reach) / size);
  for (let cz = az; cz <= bz; cz++) for (let cx = ax; cx <= bx; cx++) visit(cx, cz);
}
