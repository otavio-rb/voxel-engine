import type { EngineContext, FixedUpdateEvent } from '@voxel/engine/worker';

/** Ticks a espera do terreno de um destino antes de desistir de medir o chao. */
const PATIENCE = 600;

export interface Stop { x: number; y: number; z: number; yaw?: number; pitch?: number }

export interface Journey {
  /** Lugares bons para chegar, em ordem de preferencia, com a altura prevista do chao. */
  spots: Stop[];
  /** Quanto acima e abaixo da altura prevista o chao pode estar, e quanto ar ele precisa ter em cima. */
  search: { up: number; down: number; clearance: number };
  arrived(spot: Stop, ground: number): void;
}

/**
 * Viagens a lugares que ainda nao tem terreno: o jogador espera parado no destino ate o chao chegar, e
 * tenta o lugar seguinte se aquele nao servir. `active` diz se a viagem em curso ainda faz sentido.
 */
export function createTraveler(ctx: EngineContext, active: () => boolean = () => true): (journey: Journey) => void {
  const { player, world } = ctx;
  let trip: (Journey & { next: number; ticks: number }) | null = null;
  ctx.on<FixedUpdateEvent>('fixedUpdate', () => {
    if (!trip || !player) return;
    if (!active()) { trip = null; return; }
    const spot = trip.spots[trip.next], { up, down, clearance } = trip.search;
    const ground = world.findGround(spot.x, spot.z, spot.y + up, spot.y - down, clearance);
    if (ground === null && trip.next < trip.spots.length - 1) {
      trip.next++;
      return;
    }
    const y = ground ?? spot.y;
    player.teleport(spot.x + 0.5, y + 1 + player.body.eyeHeight, spot.z + 0.5, spot.yaw, spot.pitch);
    if (ground === undefined && ++trip.ticks < PATIENCE) return;
    const { arrived } = trip;
    trip = null;
    arrived(spot, y);
  });
  return (journey) => {
    ctx.started = true;
    trip = { ...journey, next: 0, ticks: 0 };
  };
}
