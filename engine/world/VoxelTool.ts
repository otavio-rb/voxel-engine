import { type PerspectiveCamera, Vector3 } from 'three';
import { raycastVoxel, type VoxelRaycastHit } from '../physics/VoxelRaycaster';
import type { EngineContext, RenderEvent } from '../runtime/EngineRuntime';
import type { BlockPosition } from '../types';
import type ProceduralWorld from './ProceduralWorld';

export type VoxelAction = 'remove' | 'add';

/** Uma edicao prestes a acontecer. `before` pode mudar tudo menos `action` e `hit`. */
export interface VoxelEdit {
  readonly action: VoxelAction;
  readonly hit: VoxelRaycastHit;
  /** Zero edita um voxel; acima disso, uma esfera deste raio, em voxels, em volta de `center`. */
  radius: number;
  readonly center: Vector3;
  /** Bloco que entra, ao acrescentar. */
  material: number;
}

/** `voxel:edit`, no worker e na pagina, depois de cada edicao. */
export interface VoxelEditEvent {
  action: VoxelAction;
  /** O voxel que saiu, ou onde o novo entrou. Numa esfera, o da mira. */
  position: BlockPosition;
  normal: BlockPosition;
  /** O bloco que saiu ou que entrou. */
  material: number;
  radius: number;
}

export interface VoxelToolOptions {
  /** Alcance da mira, em voxels. Default: 8 blocos. */
  reach?: number;
  material?: number;
  /** Intervalo entre edicoes com o botao segurado, em ms. Default 70. */
  repeatMs?: number;
  /** Chamada antes de editar; devolver `false` cancela. */
  before?: (edit: VoxelEdit) => boolean | void;
  after?: (event: VoxelEditEvent) => void;
}

/** Quanto tempo o contorno fica forte depois de tirar um voxel, em ms. */
const FLASH_MS = 200;

/**
 * Edita o voxel na mira da camera: contorno, um clique, e repeticao enquanto segura.
 * Num plugin, `listen(ctx)` liga a entrada e os eventos; fora dele, chame os metodos direto.
 */
export class VoxelTool {
  public reach: number;
  public material: number;
  public repeatMs: number;
  public before?: VoxelToolOptions['before'];
  public after?: VoxelToolOptions['after'];

  private readonly direction = new Vector3();
  private readonly camera: PerspectiveCamera;
  private readonly world: ProceduralWorld;
  private active = false;
  private held: VoxelAction | null = null;
  private heldMs = 0;
  private flashUntil = 0;

  constructor({ camera, world }: { camera: PerspectiveCamera; world: ProceduralWorld }, options: VoxelToolOptions = {}) {
    this.camera = camera;
    this.world = world;
    this.reach = options.reach ?? 8 * world.voxelsPerBlock;
    this.material = options.material ?? 0;
    this.repeatMs = options.repeatMs ?? 70;
    this.before = options.before;
    this.after = options.after;
  }

  /** Botao esquerdo tira, direito poe. Emite `voxel:edit` aqui e na pagina. */
  public listen(ctx: EngineContext): this {
    const actions: Record<number, VoxelAction> = { 0: 'remove', 2: 'add' };
    ctx.on<number>('mousedown', (button) => { if (actions[button]) this.press(actions[button]); });
    ctx.on<number>('mouseup', (button) => { if (actions[button]) this.release(actions[button]); });
    ctx.on<boolean>('lock', (locked) => this.setActive(locked));
    ctx.on<RenderEvent>('render', ({ frameDeltaMs }) => this.update(frameDeltaMs));
    const after = this.after;
    this.after = (event) => {
      after?.(event);
      ctx.emit('voxel:edit', event);
      ctx.emitToMain('voxel:edit', event);
    };
    return this;
  }

  /** O que a camera esta mirando, dentro do alcance. */
  public aim(): VoxelRaycastHit | null {
    return raycastVoxel(this.world, this.camera.position, this.camera.getWorldDirection(this.direction), this.reach);
  }

  /** Edita uma vez, e de novo a cada `repeatMs` ate `release`. */
  public press(action: VoxelAction): void {
    this.held = action;
    this.heldMs = 0;
    this.apply(action);
  }

  public release(action: VoxelAction): void {
    if (this.held === action) this.held = null;
  }

  /** Inativa, ela nao mostra o contorno nem repete. */
  public setActive(active: boolean): void {
    this.active = active;
    if (active) return;
    this.held = null;
    this.flashUntil = 0;
    this.world.clearBlockOutline();
  }

  /** Uma vez por quadro. */
  public update(deltaMs: number): void {
    if (!this.active) return;
    if (this.held) {
      this.heldMs += deltaMs;
      if (this.heldMs >= this.repeatMs) {
        this.heldMs = 0;
        this.apply(this.held);
      }
    }
    const hit = this.aim();
    if (hit) {
      const { x, y, z } = hit.blockPos;
      this.world.setBlockOutline(x, y, z, performance.now() < this.flashUntil);
    } else {
      this.flashUntil = 0;
      this.world.clearBlockOutline();
    }
  }

  /** Edita o voxel na mira. `false` se nao ha nenhum, ou se `before` cancelou. */
  public apply(action: VoxelAction): boolean {
    const hit = this.aim();
    if (!hit) return false;
    const at = hit.blockPos.clone();
    if (action === 'add') at.add(hit.faceNormal);
    const edit: VoxelEdit = { action, hit, radius: 0, center: at.clone().addScalar(0.5), material: this.material };
    if (this.before?.(edit) === false) return false;

    const { radius, center, material } = edit, removing = action === 'remove';
    if (radius > 0) {
      this.world.editSphere(center, radius, removing ? 'destroy' : 'fill', material);
    } else if (removing) {
      this.flashUntil = performance.now() + FLASH_MS;
      this.world.destroyBlock(hit.point, hit.faceNormal);
    } else {
      this.world.addBlock(hit.point, hit.faceNormal, material);
    }
    const { x, y, z } = hit.faceNormal;
    this.after?.({
      action, radius, material: removing ? hit.blockType : material,
      position: { x: at.x, y: at.y, z: at.z }, normal: { x, y, z }
    });
    return true;
  }
}
