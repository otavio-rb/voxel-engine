import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type Player from '../player/Player';
import { LooseBodyView } from '../render/LooseBodyView';
import type ProceduralWorld from '../world/ProceduralWorld';
import { PhysicsWorld, type PhysicsOptions } from './PhysicsWorld';

/** O que o runtime entrega para montar a fisica. */
export interface PhysicsHost {
  world: ProceduralWorld;
  scene: Scene;
  camera: PerspectiveCamera;
  renderer: WebGLRenderer;
  player: Player | null;
}

export type PhysicsFactory = (host: PhysicsHost) => PhysicsWorld;

/**
 * Corpos rigidos de voxels, para a opcao `physics` de `runEngineWorker`: `physics: voxelPhysics({ gravity: 20 })`.
 *
 * E uma funcao, e nao um `true`, para o codigo da fisica so entrar no pacote de quem a chama.
 */
export function voxelPhysics(options: PhysicsOptions = {}): PhysicsFactory {
  return ({ world, scene, camera, renderer, player }) =>
    new PhysicsWorld(world, options, new LooseBodyView(world, scene, camera, renderer), player);
}
