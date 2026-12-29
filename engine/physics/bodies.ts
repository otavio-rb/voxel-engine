import { Vector3 } from 'three';
import type { Entity } from '../entities/Entity';
import type Player from '../player/Player';
import type ProceduralWorld from '../world/ProceduralWorld';

/** Um corpo ao alcance de um ponto. */
export interface BodyInReach {
  /** `null` para o jogador. */
  readonly entity: Entity | null;
  /** Direcao de tamanho 1, do ponto para o corpo. Para cima, se os dois coincidem. */
  readonly away: Vector3;
  readonly distance: number;
  /** 1 no ponto, 0 no limite do alcance. */
  readonly proximity: number;
  /** Soma a velocidade do corpo, em voxels por tick. */
  push(velocity: Vector3): void;
}

/**
 * O jogador e as entidades a menos de `radius` voxels de `center`, para empurrar, puxar ou girar.
 * O jogador conta a partir dos olhos, e as entidades, da base.
 */
export function bodiesWithin(world: ProceduralWorld, player: Player | null, center: Vector3, radius: number): BodyInReach[] {
  const found: BodyInReach[] = [];
  const consider = (entity: Entity | null, position: Vector3, push: BodyInReach['push']) => {
    const away = new Vector3().subVectors(position, center), distance = away.length();
    if (!(distance < radius)) return;
    if (distance > 0.001) away.divideScalar(distance);
    else away.set(0, 1, 0);
    found.push({ entity, away, distance, proximity: 1 - distance / radius, push });
  };
  if (player) consider(null, player.camera.position, (velocity) => player.applyForce(velocity));
  for (const entity of world.getEntityManager().getEntities()) {
    consider(entity, entity.position, (velocity) => { entity.velocity.add(velocity); });
  }
  return found;
}
