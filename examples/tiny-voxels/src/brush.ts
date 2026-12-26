import { Vector3, type Quaternion } from 'three';
import { VOXELS_PER_BLOCK } from './config';

export type BrushAction = 'carve' | 'build';
/** Raio de quebrar e raio de construir, em METROS. */
export type BrushSizes = Record<BrushAction, number>;

/**
 * Raios do pincel, em metros: o primeiro e um voxel so, os outros cobrem o mesmo volume em
 * qualquer tamanho de voxel. O ultimo e o limite do que se edita sem travar o quadro:
 * com voxel de 4 cm a esfera de 3 m tem oito vezes mais voxels que com 8 cm, e trava.
 */
export const BRUSH_RADII = [0.5 / VOXELS_PER_BLOCK, 0.1, 0.2, 0.35, 0.5, 0.75, 1, 1.25, ...(VOXELS_PER_BLOCK <= 12 ? [1.5] : [])];
export const DEFAULT_BRUSH = 2;

/** Largura da esfera, como aparece na tela. */
export const brushLabel = (index: number): string => `${Math.round(BRUSH_RADII[index] * 200)} cm`;

export interface BrushHit { point: Vector3; blockPos: Vector3; faceNormal: Vector3 }
/** A caixa do jogador, em voxels: pes no centro da base. */
export interface PlayerBox { x: number; feet: number; z: number; width: number; height: number }

/** Olhando reto para baixo nao ha "frente": vale para onde o corpo esta virado. */
export function keepForward(look: Vector3, camera: { quaternion: Quaternion }): void {
  if (Math.hypot(look.x, look.z) < 0.05) look.set(0, 1, 0).applyQuaternion(camera.quaternion);
}

export const playerBox = ({ position: p, eyeHeight, dimensions }: {
  position: Vector3; eyeHeight: number; dimensions: { width: number; height: number };
}): PlayerBox => ({ x: p.x, feet: p.y - eyeHeight, z: p.z, width: dimensions.width, height: dimensions.height });

/**
 * Centro da esfera, em voxels, para um clique em `hit`. Usado pelo clique e pelo contorno da mira.
 *
 * Quebrar centra no ponto atingido. Construir centra um pouco para fora da face, senao metade
 * nasce dentro da parede; e, se a esfera pegaria o jogador (`avoid`), ela desliza para a frente,
 * na direcao do olhar, ate encostar nele sem o cobrir.
 */
export function brushCenter(out: Vector3, hit: BrushHit, radius: number, action: BrushAction, look: Vector3, avoid?: PlayerBox): Vector3 {
  if (radius <= 0.5) {
    out.copy(hit.blockPos).addScalar(0.5);
    if (action === 'build') out.add(hit.faceNormal);
  } else {
    out.copy(hit.point);
    if (action === 'build') out.addScaledVector(hit.faceNormal, radius * 0.6);
  }
  if (action !== 'build' || !avoid) return out;

  const flat = Math.hypot(look.x, look.z) || 1, dx = look.x / flat, dz = look.z / flat;
  const half = avoid.width / 2, free = radius + 1;
  const gap = (v: number, a: number, b: number) => Math.max(a - v, 0, v - b);
  const inside = () => Math.hypot(
    gap(out.x, avoid.x - half, avoid.x + half),
    gap(out.y, avoid.feet, avoid.feet + avoid.height),
    gap(out.z, avoid.z - half, avoid.z + half)
  ) < free;
  for (let i = 0; i < 4 * (free + avoid.width) && inside(); i++) {
    out.x += dx * 0.5;
    out.z += dz * 0.5;
  }
  if (radius <= 0.5) out.floor().addScalar(0.5);
  return out;
}
