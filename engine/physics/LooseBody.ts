import { Matrix4, Quaternion, Vector3 } from 'three';
import { AIR } from '../blocks/BlockRegistry';
import type { AABB } from './AABBPhysics';
import type { MassProperties, VoxelPiece } from './VoxelPiece';

/** Um pedaco de voxels solto no mundo, com posicao e rotacao livres. Criado por `PhysicsWorld`. */
export class LooseBody {
  /** Centro de massa e rotacao no ultimo passo. */
  public readonly position = new Vector3();
  public readonly rotation = new Quaternion();
  /** Onde desenhar neste quadro, entre os dois ultimos passos. */
  public readonly viewPosition = new Vector3();
  public readonly viewRotation = new Quaternion();
  /** Velocidade no ultimo passo, em voxels por segundo. */
  public readonly velocity = new Vector3();
  public readonly spin = new Vector3();
  public sleeping = false;
  /** Parado porque falta terreno em volta: o chunk nao carregou, ou o colisor ainda esta na fila. */
  public held = true;
  /** Segundos de vida, e ha quanto esta parado ou preso. */
  public age = 0;
  public restedFor = 0;
  /** Dado livre de quem criou o corpo. */
  public userData: unknown = null;

  /** Numero do corpo no resolvedor; 0 enquanto ele nao carregou. */
  public id = 0;
  public readonly bounds: AABB = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  private readonly lastPosition = new Vector3();
  private readonly lastRotation = new Quaternion();
  private readonly toLocal = new Matrix4();

  constructor(
    public readonly piece: VoxelPiece,
    public readonly mass: MassProperties,
    public readonly boxes: readonly number[],
    public readonly friction: number,
    public readonly restitution: number
  ) {}

  /** O passo de agora vira o anterior; chame antes de ler a pose nova. */
  public keepPose(): void {
    this.lastPosition.copy(this.position);
    this.lastRotation.copy(this.rotation);
  }

  /** Atualiza o que depende da pose. */
  public poseChanged(): void {
    const { position: p, rotation, mass: { center: c }, piece: { size } } = this;
    const e = this.toLocal.makeRotationFromQuaternion(rotation).elements, b = this.bounds;
    const half = [size[0] / 2, size[1] / 2, size[2] / 2], mid = [half[0] - c.x, half[1] - c.y, half[2] - c.z];
    const reach = (row: number) => Math.abs(e[row]) * half[0] + Math.abs(e[row + 4]) * half[1] + Math.abs(e[row + 8]) * half[2];
    const at = (row: number) => e[row] * mid[0] + e[row + 4] * mid[1] + e[row + 8] * mid[2];
    const x = p.x + at(0), y = p.y + at(1), z = p.z + at(2), rx = reach(0), ry = reach(1), rz = reach(2);
    b.minX = x - rx; b.maxX = x + rx;
    b.minY = y - ry; b.maxY = y + ry;
    b.minZ = z - rz; b.maxZ = z + rz;
    // Girar, por, tirar o centro: o inverso leva o mundo as celulas da peca.
    this.toLocal.setPosition(p).invert();
  }

  public place(alpha: number): void {
    this.viewPosition.lerpVectors(this.lastPosition, this.position, alpha);
    this.viewRotation.slerpQuaternions(this.lastRotation, this.rotation, alpha);
  }

  /** O bloco que ocupa um ponto do mundo, ou -1. */
  public blockAt(x: number, y: number, z: number): number {
    const e = this.toLocal.elements, c = this.mass.center, [sx, sy, sz] = this.piece.size;
    const lx = Math.floor(e[0] * x + e[4] * y + e[8] * z + e[12] + c.x);
    const ly = Math.floor(e[1] * x + e[5] * y + e[9] * z + e[13] + c.y);
    const lz = Math.floor(e[2] * x + e[6] * y + e[10] * z + e[14] + c.z);
    if (lx < 0 || lx >= sx || ly < 0 || ly >= sy || lz < 0 || lz >= sz) return AIR;
    return this.piece.ids[(ly * sz + lz) * sx + lx];
  }
}
