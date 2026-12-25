import { BufferAttribute, Color, InstancedBufferGeometry } from 'three';
import type { VoxelSculpt } from './VoxelSculpt';

export type Vec3 = readonly [x: number, y: number, z: number];

/** Uma peca que se mexe inteira. Os voxels ficam no lugar em que aparecem no modelo montado. */
export interface VoxelPart {
  voxels: VoxelSculpt;
  /** Ponto em volta do qual a peca gira, em voxels do modelo. Default: a origem. */
  pivot?: Vec3;
  /** Peca que leva esta junto. Tem que vir antes na lista. */
  parent?: string;
}

/** Uma animacao: a pose do modelo em cada fase do ciclo. */
export interface VoxelClip {
  /** Duracao de um ciclo, em segundos. */
  seconds: number;
  /** Volta ao comeco no fim (default). Senao, para na ultima pose. */
  loop?: boolean;
  /** `phase` vai de 0 a 1. O que nao for escrito fica na posicao de repouso. */
  pose(phase: number, pose: VoxelPose): void;
}

export interface VoxelModelDefinition {
  /** Nome do modelo: aparece nas medicoes e nas mensagens de erro. */
  id: string;
  /** Lado de um voxel do modelo, em blocos (metros). Nao precisa ser o do mundo. */
  voxelSize: number;
  parts: Record<string, VoxelPart>;
  clips?: Record<string, VoxelClip>;
}

/** Numeros por peca numa pose: rotacao em radianos (X, Y, Z) e deslocamento em voxels. */
export const POSE_STRIDE = 6;

/** Onde um `VoxelClip` escreve. Escrever duas vezes na mesma peca soma. */
export class VoxelPose {
  public readonly values: Float32Array;

  constructor(private readonly model: VoxelModel) {
    this.values = new Float32Array(model.partCount * POSE_STRIDE);
  }

  /** Gira a peca em volta do pivo. Ordem YXZ: rolar, inclinar, virar. */
  public rotate(part: string, x: number, y = 0, z = 0): this {
    return this.add(part, 0, x, y, z);
  }

  public move(part: string, x: number, y = 0, z = 0): this {
    return this.add(part, 3, x, y, z);
  }

  public reset(): this {
    this.values.fill(0);
    return this;
  }

  private add(part: string, at: number, x: number, y: number, z: number): this {
    const o = this.model.partIndex(part) * POSE_STRIDE + at;
    this.values[o] += x;
    this.values[o + 1] += y;
    this.values[o + 2] += z;
    return this;
  }
}

/**
 * Um objeto feito de mini voxels, dividido em pecas articuladas e com animacoes.
 *
 * E so a forma: nao sabe se e um bicho, uma porta ou um moinho. Para aparecer no mundo ele ganha
 * instancias em `world.models`, e todas as instancias de um modelo saem num unico draw call.
 */
export class VoxelModel {
  public readonly id: string;
  public readonly voxelSize: number;
  public readonly partNames: readonly string[];
  /** Indice da peca que leva cada uma, ou -1. */
  public readonly parents: Int16Array;
  public readonly pivots: Float32Array;
  public readonly clips: ReadonlyMap<string, VoxelClip>;
  /** Caixa do modelo em repouso, em blocos. */
  public readonly min: Vec3;
  public readonly max: Vec3;
  /** Esfera em volta da origem que contem o modelo em qualquer pose razoavel, em blocos. */
  public readonly reach: number;

  private readonly indices = new Map<string, number>();
  private readonly voxels: VoxelSculpt[];

  constructor(definition: VoxelModelDefinition) {
    this.id = definition.id;
    this.voxelSize = definition.voxelSize;
    this.partNames = Object.keys(definition.parts);
    const n = this.partNames.length;
    this.parents = new Int16Array(n).fill(-1);
    this.pivots = new Float32Array(n * 3);
    this.voxels = [];

    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    let far = 0;
    this.partNames.forEach((name, i) => {
      const { voxels, pivot, parent } = definition.parts[name];
      if (parent !== undefined) {
        const at = this.indices.get(parent);
        if (at === undefined) throw new Error(`modelo ${this.id}: a peca '${name}' precisa vir depois de '${parent}'`);
        this.parents[i] = at;
      }
      this.indices.set(name, i);
      if (pivot) this.pivots.set(pivot, i * 3);
      this.voxels.push(voxels);
      voxels.each((x, y, z) => {
        far = Math.max(far, Math.hypot(Math.abs(x) + 0.5, Math.abs(y) + 1, Math.abs(z) + 0.5));
        [x - 0.5, y, z - 0.5].forEach((v, axis) => {
          lo[axis] = Math.min(lo[axis], v);
          hi[axis] = Math.max(hi[axis], v + 1);
        });
      });
    });
    if (!Number.isFinite(lo[0])) throw new Error(`modelo ${this.id}: nenhum voxel`);

    const s = this.voxelSize;
    this.min = [lo[0] * s, lo[1] * s, lo[2] * s];
    this.max = [hi[0] * s, hi[1] * s, hi[2] * s];
    this.reach = far * s * 1.3;
    this.clips = new Map(Object.entries(definition.clips ?? {}));
  }

  public get partCount(): number {
    return this.partNames.length;
  }

  public partIndex(name: string): number {
    const index = this.indices.get(name);
    if (index === undefined) throw new Error(`modelo ${this.id}: nao existe a peca '${name}'`);
    return index;
  }

  /**
   * So as faces expostas dentro de cada peca, com a oclusao de canto ja calculada.
   *
   * Atributos: `aColor` (cor linear, oclusao), `aNormal` (normal, brilho) e `aFace` (peca, canto da
   * face). A cor varia um pouco por voxel, como no terreno.
   */
  public buildGeometry(): InstancedBufferGeometry {
    const position: number[] = [], color: number[] = [], normal: number[] = [], face: number[] = [], index: number[] = [];
    const tint = new Color();
    this.voxels.forEach((voxels, part) => voxels.each((x, y, z, hex, glow) => {
      tint.setHex(hex);
      const grain = 0.93 + 0.14 * noise(x, y, z);
      for (const { n, u, v } of FACES) {
        if (voxels.has(x + n[0], y + n[1], z + n[2])) continue;
        const first = position.length / 3, ao: number[] = [];
        for (const [a, b] of CORNERS) {
          position.push(
            x + (n[0] + a * u[0] + b * v[0]) * 0.5,
            y + 0.5 + (n[1] + a * u[1] + b * v[1]) * 0.5,
            z + (n[2] + a * u[2] + b * v[2]) * 0.5);
          const side = (p: number, q: number) => +voxels.has(
            x + n[0] + p * u[0] + q * v[0], y + n[1] + p * u[1] + q * v[1], z + n[2] + p * u[2] + q * v[2]);
          const s1 = side(a, 0), s2 = side(0, b);
          const open = 1 - 0.17 * (s1 && s2 ? 3 : s1 + s2 + side(a, b));
          ao.push(open);
          for (const c of [tint.r * grain, tint.g * grain, tint.b * grain, open]) color.push(Math.round(Math.min(1, c) * 65535));
          normal.push(n[0] * 127, n[1] * 127, n[2] * 127, Math.round(glow * 127));
          face.push(part, (a + 1) / 2, (b + 1) / 2, 0);
        }
        // A diagonal vai pelos cantos mais claros, senao a oclusao faz um vinco.
        const quad = ao[0] + ao[2] >= ao[1] + ao[3] ? [0, 1, 2, 0, 2, 3] : [1, 2, 3, 1, 3, 0];
        index.push(...quad.map((i) => first + i));
      }
    }));

    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute('aColor', new BufferAttribute(new Uint16Array(color), 4, true));
    geometry.setAttribute('aNormal', new BufferAttribute(new Int8Array(normal), 4, true));
    geometry.setAttribute('aFace', new BufferAttribute(new Uint8Array(face), 4));
    geometry.setIndex(index);
    geometry.instanceCount = 0;
    return geometry;
  }
}

/** Cantos no sentido anti-horario visto de fora: `u` x `v` da a normal. */
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
const FACES: ReadonlyArray<{ n: Vec3; u: Vec3; v: Vec3 }> = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0] }
];

function noise(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
