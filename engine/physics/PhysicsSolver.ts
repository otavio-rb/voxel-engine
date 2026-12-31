import type { Quaternion, Vector3 } from 'three';
import type { MassProperties } from './VoxelPiece';

/** Um corpo novo. A origem dele e o centro de massa. */
export interface SolverBody {
  position: Vector3;
  rotation: Quaternion;
  velocity: Vector3;
  spin: Vector3;
  mass: MassProperties;
  /** `x, y, z, largura, altura, fundo` a partir do canto da peca. */
  boxes: ArrayLike<number>;
  friction: number;
  restitution: number;
}

/**
 * O que a engine pede de quem resolve contato e movimento. Distancias em voxels, tempo em segundos.
 * E a unica porta para a biblioteca de fisica: trocar de resolvedor e escrever outro destes.
 */
export interface PhysicsSolver {
  addBody(body: SolverBody): number;
  removeBody(id: number): void;
  /** Le a pose de um corpo. */
  read(id: number, position: Vector3, rotation: Quaternion): void;
  velocity(id: number, out: Vector3): Vector3;
  isSleeping(id: number): boolean;
  wake(id: number): void;
  /** Fora da simulacao, o corpo fica parado onde esta e guarda a velocidade. */
  setEnabled(id: number, enabled: boolean): void;
  setVelocity(id: number, velocity: Vector3, spin: Vector3): void;
  /** Empurrao em kg * voxel / s, num ponto do mundo. Acorda o corpo. */
  applyImpulse(id: number, impulse: Vector3, point: Vector3): void;

  /** Um cubo de terreno com canto em `(x, y, z)`; `voxels` sao os solidos, `x, y, z` a partir do canto. */
  addTerrain(x: number, y: number, z: number, voxels: Int32Array): number;
  removeTerrain(id: number): void;
  /** Muda um voxel de um cubo, em coordenadas dele. */
  editTerrain(id: number, x: number, y: number, z: number, solid: boolean): void;
  /** Dois cubos vizinhos, com `b` a `(dx, dy, dz)` voxels de `a`: um corpo desliza pela emenda sem tropecar. */
  joinTerrain(a: number, b: number, dx: number, dy: number, dz: number): void;
  /** Repete na borda de `b` a mudanca de um voxel de `a`. */
  spreadTerrainEdit(a: number, b: number, x: number, y: number, z: number, dx: number, dy: number, dz: number): void;

  /** Uma caixa que empurra e nao e empurrada, como um personagem. `null` a tira de cena. */
  setCharacter(center: Vector3 | null, half: Vector3): void;

  step(seconds: number): void;
  dispose(): void;
}

export interface SolverOptions {
  /** Em voxels por segundo ao quadrado, para baixo. */
  gravity: number;
  voxelsPerBlock: number;
}

export type SolverFactory = (options: SolverOptions) => Promise<PhysicsSolver>;
