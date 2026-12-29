import blockSides from '../blocks/blockSides';
import {
  ChunkBorders, ChunkDataResult, ChunkLightBorders, ChunkWaterBorders, FaceDefinition, FaceLabel, PackedGeometry
} from '../types';
import { AIR, blockRegistry } from '../blocks/BlockRegistry';

/** O que o mesher pergunta de cada voxel, ja resolvido por celula. */
const SOLID = 1, BLOCKS_LIGHT = 2, EMPTY = 4;
const FULL_SKY = 0xf0;

/** Vertices em construcao. Um por worker, reaproveitado: so cresce. */
class Scratch {
  count = 0;
  quads = 0;
  positions = new Float32Array(0);
  colors = new Float32Array(0);
  uvs = new Float32Array(0);
  light = new Float32Array(0);
  ao = new Float32Array(0);
  /** Indice em `blockSides`. */
  faces = new Uint8Array(0);
  indices = new Uint32Array(0);

  constructor() { this.grow(4096); }

  /** Garante lugar para mais `vertices`, com 6 indices a cada 4. */
  reserve(vertices: number): void {
    if (this.count + vertices > this.ao.length) this.grow(Math.max(this.ao.length * 2, this.count + vertices));
  }

  private grow(n: number): void {
    const wider = <T extends Float32Array | Uint8Array | Uint32Array>(old: T, fresh: T): T => { fresh.set(old); return fresh; };
    this.positions = wider(this.positions, new Float32Array(n * 3));
    this.colors = wider(this.colors, new Float32Array(n * 3));
    this.uvs = wider(this.uvs, new Float32Array(n * 2));
    this.light = wider(this.light, new Float32Array(n * 2));
    this.ao = wider(this.ao, new Float32Array(n));
    this.faces = wider(this.faces, new Uint8Array(n));
    this.indices = wider(this.indices, new Uint32Array(Math.ceil(n / 4) * 6));
  }

  /** Copia do tamanho exato, e o rascunho volta a ficar vazio. */
  take(): Vertices {
    const n = this.count;
    const out = {
      count: n,
      positions: this.positions.slice(0, n * 3),
      colors: this.colors.slice(0, n * 3),
      uvs: this.uvs.slice(0, n * 2),
      light: this.light.slice(0, n * 2),
      ao: this.ao.slice(0, n),
      faces: this.faces.slice(0, n),
      indices: this.indices.slice(0, this.quads * 6)
    };
    this.count = this.quads = 0;
    return out;
  }
}

type Vertices = Pick<Scratch, 'count' | 'positions' | 'colors' | 'uvs' | 'light' | 'ao' | 'faces' | 'indices'>;

const opaqueScratch = new Scratch();
const waterScratch = new Scratch();

/** Uma direcao de face, com os passos no volume com margem ja calculados. */
interface Side {
  index: number;
  label: FaceLabel;
  corners: FaceDefinition['corners'];
  axis: number;
  u: number;
  v: number;
  /** Passo ate a celula da frente. */
  front: number;
  /** Por canto: passos, a partir da frente, ate os dois vizinhos do canto. */
  side1: number[];
  side2: number[];
}

export default class ChunkGeometry {
  private readonly size: number;
  /** Lado do volume com uma celula de margem de cada lado, onde ficam as bordas dos vizinhos. */
  private readonly pad: number;
  private readonly blocks: Int16Array;
  /** Luz empacotada (ceu << 4 | bloco); -1 onde ninguem sabe. */
  private readonly light: Int16Array;
  private readonly water: Uint8Array;
  private readonly flags: Uint8Array;
  private readonly start: [number, number, number];

  private readonly opaque: Vertices;
  private readonly fluid: Vertices;

  constructor(
    chunkData: ChunkDataResult,
    neighbourBorderBlocks: ChunkBorders = {},
    light?: Uint8Array,
    neighbourBorderLight: ChunkLightBorders = {},
    neighbourBorderWaterLevels: ChunkWaterBorders = {},
    greedyMeshing: boolean = true
  ) {
    const size = this.size = chunkData.endX - chunkData.startX;
    this.pad = size + 2;
    this.start = [chunkData.startX, chunkData.startY, chunkData.startZ];

    const cells = this.pad ** 3;
    this.blocks = new Int16Array(cells).fill(AIR);
    this.fill(this.blocks, chunkData.blocks, neighbourBorderBlocks);
    this.water = new Uint8Array(cells).fill(255);
    this.fill(this.water, chunkData.waterLevels, neighbourBorderWaterLevels);
    this.light = new Int16Array(cells).fill(light ? -1 : FULL_SKY);
    if (light) this.fill(this.light, light, neighbourBorderLight);

    this.flags = new Uint8Array(cells);
    for (let i = 0; i < cells; i++) {
      const id = this.blocks[i];
      if (id === AIR) { this.flags[i] = EMPTY; continue; }
      this.flags[i] = (blockRegistry.isSolid(id) ? SOLID : 0)
        | (blockRegistry.getLightOpacity(id) >= 15 ? BLOCKS_LIGHT : 0)
        | (blockRegistry.isAir(id) ? EMPTY : 0);
    }

    opaqueScratch.count = opaqueScratch.quads = waterScratch.count = waterScratch.quads = 0;
    this.buildFaces(greedyMeshing);
    this.buildMicrovoxelMeshes();
    this.opaque = opaqueScratch.take();
    this.fluid = waterScratch.take();
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────

  /** Indice no volume com margem; aceita coordenadas locais de -1 a `size`. */
  private at(lx: number, ly: number, lz: number): number {
    return ((ly + 1) * this.pad + lz + 1) * this.pad + lx + 1;
  }

  /** Copia o miolo e as seis fatias de borda. Arestas e quinas da margem ficam desconhecidas. */
  private fill(
    out: Int16Array | Uint8Array, inner: ArrayLike<number> | undefined, borders: ChunkBorders | ChunkLightBorders
  ): void {
    const S = this.size;
    if (inner) {
      let i = 0;
      for (let y = 0; y < S; y++) for (let z = 0; z < S; z++) {
        let to = this.at(0, y, z);
        for (let x = 0; x < S; x++) out[to++] = inner[i++];
      }
    }
    const { negX, posX, negY, posY, negZ, posZ } = borders;
    for (let a = 0, i = 0; a < S; a++) for (let b = 0; b < S; b++, i++) {
      if (negX) out[this.at(-1, a, b)] = negX[i];
      if (posX) out[this.at(S, a, b)] = posX[i];
      if (negY) out[this.at(b, -1, a)] = negY[i];
      if (posY) out[this.at(b, S, a)] = posY[i];
      if (negZ) out[this.at(b, a, -1)] = negZ[i];
      if (posZ) out[this.at(b, a, S)] = posZ[i];
    }
  }

  /** Altura da agua num canto: a media das celulas de fluido que se encontram ali. */
  private cornerWaterHeight(cx: number, ly: number, cz: number): number {
    let sum = 0;
    let count = 0;
    for (let c = 0; c < 4; c++) {
      const i = this.at(cx - 1 + (c & 1), ly, cz - 1 + (c >> 1));
      if (blockRegistry.isFluid(this.blocks[i + this.pad * this.pad])) return 1.0;
      if (blockRegistry.isFluid(this.blocks[i])) {
        sum += Math.max(0.12, this.water[i] / 255.0 * 0.90);
        count++;
      }
    }
    return count > 0 ? (sum / count) : 0.88;
  }

  // ─── Meshing (Greedy & Naive) ──────────────────────────────────────────

  private sideOf(index: number): Side {
    const { dir, corners, label } = blockSides[index];
    const axis = dir.findIndex(d => d !== 0);
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    const step = [1, this.pad * this.pad, this.pad];
    return {
      index, label, corners, axis, u, v,
      front: dir[axis] * step[axis],
      side1: corners.map(c => c.pos[u] === 0 ? -step[u] : step[u]),
      side2: corners.map(c => c.pos[v] === 0 ? -step[v] : step[v])
    };
  }

  private isFaceVisible(type: number, cell: number, front: number, label: FaceLabel): boolean {
    const nType = this.blocks[front];
    const nEmpty = (this.flags[front] & EMPTY) !== 0;
    if (blockRegistry.isFluid(type)) {
      if (label === 'top') return nType !== type;
      if (nEmpty) return true;
      if (label === 'bottom') return false;
      if (nType === type) return this.water[cell] > this.water[front] + 20;
      return blockRegistry.isFluid(nType);
    }
    return nEmpty || (blockRegistry.isTransparent(nType) && (nType !== type || blockRegistry.isFluid(nType)));
  }

  /** Oclusao dos quatro cantos, 2 bits cada: 3 e aberto, 0 e o canto fechado. */
  private cornerAo(front: number, side: Side): number {
    const { flags } = this;
    let ao = 0;
    for (let c = 0; c < 4; c++) {
      const a = side.side1[c], b = side.side2[c];
      const s1 = flags[front + a] & SOLID, s2 = flags[front + b] & SOLID;
      if (!(s1 && s2)) ao |= (3 - s1 - s2 - (flags[front + a + b] & SOLID)) << (c * 2);
    }
    return ao;
  }

  /**
   * Smooth lighting: average of the cell in front of the face and the (up to three) cells
   * around the corner, skipping opaque or unknown cells. Values are in quarter-levels
   * (0-60) packed as sky << 8 | block, so equal corners can be greedy-merged.
   */
  private cornerLight(front: number, a: number, b: number): number {
    const { light, flags } = this;
    let l = light[front];
    if (l < 0) l = FULL_SKY; // vizinho nao carregado: assume ceu aberto para nao escurecer bordas
    let sky = l >> 4, blk = l & 0x0f, count = 1;

    const open1 = !(flags[front + a] & BLOCKS_LIGHT);
    const open2 = !(flags[front + b] & BLOCKS_LIGHT);
    if (open1 && (l = light[front + a]) >= 0) { sky += l >> 4; blk += l & 0x0f; count++; }
    if (open2 && (l = light[front + b]) >= 0) { sky += l >> 4; blk += l & 0x0f; count++; }
    if ((open1 || open2) && !(flags[front + a + b] & BLOCKS_LIGHT) && (l = light[front + a + b]) >= 0) {
      sky += l >> 4; blk += l & 0x0f; count++;
    }
    return (Math.round(sky * 4 / count) << 8) | Math.round(blk * 4 / count);
  }

  private buildFaces(greedy: boolean): void {
    const S = this.size;
    // Uma camada por vez: tipo + 1 e AO de cada face visivel, e a luz dos quatro cantos.
    const mask = new Int32Array(S * S);
    const lightA = new Int32Array(S * S);
    const lightB = new Int32Array(S * S);
    const local = [0, 0, 0];

    for (let f = 0; f < blockSides.length; f++) {
      const side = this.sideOf(f);
      const { axis, u, v, front, side1, side2 } = side;

      for (let i = 0; i < S; i++) {
        let any = false;
        for (let j = 0, m = 0; j < S; j++) {
          for (let k = 0; k < S; k++, m++) {
            mask[m] = 0;
            local[axis] = i; local[u] = j; local[v] = k;
            const cell = this.at(local[0], local[1], local[2]);
            if (this.flags[cell] & EMPTY) continue;
            const type = this.blocks[cell];
            const ahead = cell + front;
            if (blockRegistry.isMicrovoxel(type) || !this.isFaceVisible(type, cell, ahead, side.label)) continue;

            any = true;
            mask[m] = (type + 1) | (this.cornerAo(ahead, side) << 16);
            lightA[m] = this.cornerLight(ahead, side1[0], side2[0]) | (this.cornerLight(ahead, side1[1], side2[1]) << 16);
            lightB[m] = this.cornerLight(ahead, side1[2], side2[2]) | (this.cornerLight(ahead, side1[3], side2[3]) << 16);
          }
        }
        if (!any) continue;

        for (let j = 0; j < S; j++) {
          for (let k = 0; k < S; k++) {
            const m = j * S + k;
            const face = mask[m];
            if (face === 0) continue;

            const type = (face & 0xffff) - 1;
            const la = lightA[m], lb = lightB[m];
            let w = 1, h = 1;
            // Cada celula de fluido tem a sua altura, entao as faces dele nao se juntam.
            if (greedy && !blockRegistry.isFluid(type)) {
              while (k + w < S && mask[m + w] === face && lightA[m + w] === la && lightB[m + w] === lb) w++;
              grow: while (j + h < S) {
                for (let n = m + h * S, end = n + w; n < end; n++) {
                  if (mask[n] !== face || lightA[n] !== la || lightB[n] !== lb) break grow;
                }
                h++;
              }
            }
            this.emitQuad(side, i, j, k, w, h, type, face >>> 16, la, lb);
            for (let dh = 0; dh < h; dh++) mask.fill(0, m + dh * S, m + dh * S + w);
          }
        }
      }
    }
  }

  private emitQuad(
    side: Side, i: number, j: number, k: number, w: number, h: number,
    type: number, ao: number, lightA: number, lightB: number
  ): void {
    const { axis, u, v, corners } = side;
    const { start } = this;
    const isWater = blockRegistry.isFluid(type);
    const out = isWater ? waterScratch : opaqueScratch;
    out.reserve(4);

    const base = out.count;
    const color = blockRegistry.getColor(type);
    const emissive = isWater ? 0 : blockRegistry.getLightEmission(type) / 15;
    const surface = blockRegistry.getSurfaceTypeId(type);

    for (let c = 0; c < 4; c++) {
      const cp = corners[c].pos;
      const n = base + c;
      const p = n * 3;
      out.positions[p + axis] = start[axis] + i + cp[axis];
      out.positions[p + u] = start[u] + j + cp[u] * h;
      out.positions[p + v] = start[v] + k + cp[v] * w;
      if (isWater && cp[1] === 1) {
        const lx = axis === 0 ? i : u === 0 ? j : k;
        const ly = axis === 1 ? i : u === 1 ? j : k;
        const lz = axis === 2 ? i : u === 2 ? j : k;
        out.positions[p + 1] = start[1] + ly + this.cornerWaterHeight(lx + cp[0], ly, lz + cp[2]);
      }
      out.colors[p] = ((color >> 16) & 0xff) / 255;
      out.colors[p + 1] = ((color >> 8) & 0xff) / 255;
      out.colors[p + 2] = (color & 0xff) / 255;
      out.uvs[n * 2] = emissive;
      out.uvs[n * 2 + 1] = surface;
      out.ao[n] = ((ao >> (c * 2)) & 3) / 3;
      const packed = (c < 2 ? lightA : lightB) >>> ((c & 1) * 16);
      out.light[n * 2] = ((packed >> 8) & 0xff) / 60;
      out.light[n * 2 + 1] = (packed & 0xff) / 60;
      out.faces[n] = side.index;
    }
    out.count += 4;

    // A diagonal liga os cantos mais claros, senao o AO deixa uma listra.
    const flip = (ao & 3) + (ao >> 6) > ((ao >> 2) & 3) + ((ao >> 4) & 3);
    const o = out.quads++ * 6;
    out.indices[o] = base;
    out.indices[o + 1] = base + 1;
    out.indices[o + 2] = flip ? base + 2 : base + 3;
    out.indices[o + 3] = flip ? base + 2 : base;
    out.indices[o + 4] = flip ? base + 1 : base + 3;
    out.indices[o + 5] = flip ? base + 3 : base + 2;
  }

  private addMicroBox(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    r: number, g: number, b: number,
    skyLight: number,
    blkLight: number = 0,
    emissive: number = 0,
    surfaceTypeId: number = 0
  ): void {
    const out = opaqueScratch;
    out.reserve(24);
    const base = out.count;

    // 6 faces: Top (+Y), Bottom (-Y), Front (+Z), Back (-Z), Right (+X), Left (-X)
    const pos = [
      // Top (+Y)
      x0, y1, z1,  x1, y1, z1,  x0, y1, z0,  x1, y1, z0,
      // Bottom (-Y)
      x0, y0, z0,  x1, y0, z0,  x0, y0, z1,  x1, y0, z1,
      // Front (+Z)
      x0, y0, z1,  x1, y0, z1,  x0, y1, z1,  x1, y1, z1,
      // Back (-Z)
      x1, y0, z0,  x0, y0, z0,  x1, y1, z0,  x0, y1, z0,
      // Right (+X)
      x1, y0, z1,  x1, y0, z0,  x1, y1, z1,  x1, y1, z0,
      // Left (-X)
      x0, y0, z0,  x0, y0, z1,  x0, y1, z0,  x0, y1, z1,
    ];

    out.positions.set(pos, base * 3);
    for (let i = 0; i < 24; i++) {
      const n = base + i;
      out.faces[n] = BOX_FACES[i >> 2];
      out.uvs[n * 2] = emissive;
      out.uvs[n * 2 + 1] = surfaceTypeId;
      out.colors[n * 3] = r;
      out.colors[n * 3 + 1] = g;
      out.colors[n * 3 + 2] = b;
      out.ao[n] = 1.0;
      out.light[n * 2] = skyLight;
      out.light[n * 2 + 1] = blkLight;
    }
    out.count += 24;

    for (let f = 0; f < 6; f++) {
      const fi = base + f * 4;
      out.indices.set([fi, fi + 1, fi + 2, fi + 1, fi + 3, fi + 2], out.quads++ * 6);
    }
  }

  private buildMicrovoxelMeshes(): void {
    const { size, blocks } = this;
    const [startX, startY, startZ] = this.start;
    const layer = this.pad * this.pad;

    for (let ly = 0; ly < size; ly++) {
      const wy = startY + ly;
      for (let lz = 0; lz < size; lz++) {
        const wz = startZ + lz;
        for (let lx = 0; lx < size; lx++) {
          const cell = this.at(lx, ly, lz);
          const type = blocks[cell];
          if (!blockRegistry.isMicrovoxel(type)) continue;

          const wx = startX + lx;
          const lSelf = this.light[cell];
          const lUp   = this.light[cell + layer];
          const lDown = this.light[cell - layer];

          let rawSky = 0;
          let rawBlk = 0;
          if (lSelf >= 0) {
            rawSky = Math.max(rawSky, lSelf >> 4);
            rawBlk = Math.max(rawBlk, lSelf & 0x0f);
          }
          if (lUp >= 0) {
            rawSky = Math.max(rawSky, lUp >> 4);
            rawBlk = Math.max(rawBlk, lUp & 0x0f);
          }
          if (lDown >= 0) {
            rawSky = Math.max(rawSky, lDown >> 4);
            rawBlk = Math.max(rawBlk, lDown & 0x0f);
          }
          if (lSelf < 0 && lUp < 0 && lDown < 0) {
            rawSky = 15;
          }

          const lum = blockRegistry.getLightEmission(type);
          if (lum > 0) {
            rawBlk = Math.max(rawBlk, lum);
          }

          const skyLight = Math.min(1.0, Math.max(0.0, rawSky / 15.0));
          const blkLight = Math.min(1.0, Math.max(0.0, rawBlk / 15.0));
          const emissive = lum > 0 ? Math.min(1.0, lum / 15.0) : 0.0;
          const surfaceTypeId = blockRegistry.getSurfaceTypeId(type);

          const builder = blockRegistry.getMeshBuilder(type);
          if (builder) {
            builder({
              wx,
              wy,
              wz,
              skyLight,
              blkLight,
              emissive,
              getNeighbourBlock: (nx, ny, nz) => {
                const x = nx - startX, y = ny - startY, z = nz - startZ;
                const inside = Math.min(x, y, z) >= -1 && Math.max(x, y, z) <= size;
                return inside ? blocks[this.at(x, y, z)] : AIR;
              },
              addBox: (x0, y0, z0, x1, y1, z1, r, g, b, boxEmissive = emissive) =>
                this.addMicroBox(
                  wx + x0, wy + y0, wz + z0,
                  wx + x1, wy + y1, wz + z1,
                  r, g, b,
                  skyLight, blkLight, boxEmissive, surfaceTypeId
                )
            });
          } else {
            // Generic fallback sub-voxel box when no custom meshBuilder is registered
            const color = blockRegistry.getColor(type);
            const cr = ((color >> 16) & 0xff) / 255;
            const cg = ((color >>  8) & 0xff) / 255;
            const cb = ( color        & 0xff) / 255;
            this.addMicroBox(
              wx + 0.28, wy, wz + 0.28,
              wx + 0.72, wy + 0.52, wz + 0.72,
              cr, cg, cb,
              skyLight, blkLight, emissive, surfaceTypeId
            );
          }
        }
      }
    }
  }

  // ─── Output ───────────────────────────────────────────────────────────────

  /** A malha em coordenadas do mundo e valores soltos, facil de ler e de por em qualquer material. */
  getData() {
    return { opaque: expand(this.opaque, 0), water: expand(this.fluid, 1) };
  }

  /**
   * A malha como o mundo a desenha: 16 bytes por vertice, em coordenadas do chunk. `scale` estica
   * a malha de LOD, cujas celulas valem mais de um voxel.
   */
  getPacked(scale = 1): { opaque: PackedGeometry; water: PackedGeometry } {
    return { opaque: pack(this.opaque, this.start, this.size, scale), water: pack(this.fluid, this.start, this.size, scale) };
  }
}

/** As faces de `addMicroBox`, na ordem em que ele as escreve. */
const BOX_FACES = (['top', 'bottom', 'front', 'back', 'right', 'left'] as FaceLabel[])
  .map(label => blockSides.findIndex(s => s.label === label));

function expand(g: Vertices, isWater: number) {
  const normals = new Float32Array(g.count * 3);
  for (let i = 0; i < g.count; i++) normals.set(blockSides[g.faces[i]].dir, i * 3);
  return {
    positions: g.positions,
    normals,
    uvs: g.uvs,
    colors: g.colors,
    ao: g.ao,
    light: g.light,
    isWater: new Float32Array(g.count).fill(isWater),
    creationTime: new Float32Array(g.count),
    vertices: g.indices
  };
}

function pack(g: Vertices, start: number[], size: number, scale: number): PackedGeometry {
  const n = g.count;
  // Um modelo pode passar da borda do chunk, dai a folga de um chunk inteiro para cada lado.
  const unit = Math.min(256, 2 ** Math.floor(Math.log2(32767 / (size * scale * 2))));
  const positions = new Int16Array(n * 4);
  const tint = new Uint8Array(n * 4);
  const shade = new Uint8Array(n * 4);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  let skyLit = false;

  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      const p = (g.positions[i * 3 + a] - start[a]) * scale;
      positions[i * 4 + a] = Math.round(p * unit);
      if (p < min[a]) min[a] = p;
      if (p > max[a]) max[a] = p;
      tint[i * 4 + a] = byte(g.colors[i * 3 + a]);
    }
    tint[i * 4 + 3] = byte(g.ao[i]);
    shade[i * 4] = byte(g.light[i * 2]);
    shade[i * 4 + 1] = byte(g.light[i * 2 + 1]);
    shade[i * 4 + 2] = byte(g.uvs[i * 2]);
    shade[i * 4 + 3] = g.faces[i] + 6 * g.uvs[i * 2 + 1];
    if (shade[i * 4] > 0) skyLit = true;
  }
  return {
    positions, tint, shade,
    indices: n <= 65536 ? new Uint16Array(g.indices) : g.indices,
    unit, min, max, skyLit
  };
}
