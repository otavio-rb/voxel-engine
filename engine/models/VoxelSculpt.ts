/**
 * Um punhado de voxels coloridos: a materia-prima de um `VoxelModel`.
 *
 * Coordenadas inteiras, sem limite de tamanho. Em X e Z o voxel e CENTRADO na coordenada (o voxel 0
 * vai de -0,5 a 0,5), para uma forma de largura impar ficar simetrica em volta do zero. Em Y ele vai
 * de `y` a `y + 1`, para o zero ser o chao. A frente do modelo e +Z.
 */
export class VoxelSculpt {
  private readonly cells = new Map<number, number>();

  public get size(): number {
    return this.cells.size;
  }

  /** `glow` de 0 a 1: quanto o voxel brilha sozinho. */
  public set(x: number, y: number, z: number, color: number, glow = 0): this {
    this.cells.set(keyOf(x, y, z), color + Math.round(Math.min(1, Math.max(0, glow)) * 255) * 0x1000000);
    return this;
  }

  public erase(x: number, y: number, z: number): this {
    this.cells.delete(keyOf(x, y, z));
    return this;
  }

  public has(x: number, y: number, z: number): boolean {
    return this.cells.has(keyOf(x, y, z));
  }

  /** Caixa cheia, com os dois cantos incluidos. */
  public box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number, glow = 0): this {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
        for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) this.set(x, y, z, color, glow);
    return this;
  }

  /** Elipsoide cheio. O centro em Y e a altura do meio dele, em voxels a partir do chao. */
  public ellipsoid(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, color: number): this {
    for (let x = Math.ceil(cx - rx); x <= cx + rx; x++)
      for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
        for (let z = Math.ceil(cz - rz); z <= cz + rz; z++) {
          if (((x - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 + ((z - cz) / rz) ** 2 <= 1) this.set(x, y, z, color);
        }
    return this;
  }

  /** Troca a cor de cada voxel; devolver `undefined` deixa como esta. */
  public paint(pick: (x: number, y: number, z: number, color: number) => number | undefined): this {
    for (const [key, value] of this.cells) {
      const [x, y, z] = coordsOf(key);
      const color = pick(x, y, z, value % 0x1000000);
      if (color !== undefined) this.cells.set(key, color + Math.floor(value / 0x1000000) * 0x1000000);
    }
    return this;
  }

  /** Copia espelhada em X: a asa direita a partir da esquerda. */
  public mirrored(): VoxelSculpt {
    const out = new VoxelSculpt();
    this.each((x, y, z, color, glow) => out.set(-x, y, z, color, glow));
    return out;
  }

  public each(visit: (x: number, y: number, z: number, color: number, glow: number) => void): void {
    for (const [key, value] of this.cells) {
      const [x, y, z] = coordsOf(key);
      visit(x, y, z, value % 0x1000000, Math.floor(value / 0x1000000) / 255);
    }
  }
}

const HALF = 512, SPAN = 1024;

function keyOf(x: number, y: number, z: number): number {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) throw new Error(`voxel de modelo em coordenada quebrada: ${x}, ${y}, ${z}`);
  if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) >= HALF) throw new Error(`voxel de modelo fora do limite: ${x}, ${y}, ${z}`);
  return ((x + HALF) * SPAN + (y + HALF)) * SPAN + (z + HALF);
}

function coordsOf(key: number): [number, number, number] {
  return [Math.floor(key / (SPAN * SPAN)) - HALF, Math.floor(key / SPAN) % SPAN - HALF, key % SPAN - HALF];
}
