import type { Collider, RigidBody } from '@dimforge/rapier3d-compat';
import type { Quaternion, Vector3 } from 'three';
import type { PhysicsSolver, SolverBody, SolverOptions } from './PhysicsSolver';

/** Folga de cada lado de uma caixa, em voxels: sem ela um cubo nao entra num buraco do tamanho dele. */
const SLACK = 0.02;
const NO_TURN = { x: 0, y: 0, z: 0, w: 1 }, ONE = { x: 1, y: 1, z: 1 };

/** Os primeiros passos compilam o WASM e custam ate 50 ms: eles saem aqui, num mundo jogado fora. */
function warmUp(RAPIER: typeof import('@dimforge/rapier3d-compat').default): void {
  const world = new RAPIER.World({ x: 0, y: -10, z: 0 }), floor: number[] = [];
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) floor.push(x, 0, z);
  world.createCollider(RAPIER.ColliderDesc.voxels(Int32Array.from(floor), ONE));
  for (let i = 0; i < 6; i++) {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(4 + i * 1.5, 2 + i * 0.8, 8).setAngvel({ x: 1, y: 2, z: 1 }).setCcdEnabled(true));
    const shape = new RAPIER.Cuboid(0.5, 0.5, 0.5);
    world.createCollider(RAPIER.ColliderDesc.compound([shape, shape], [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }], [NO_TURN, NO_TURN]), body);
  }
  for (let i = 0; i < 90; i++) world.step();
  world.free();
}

/**
 * O Rapier por tras da interface da engine. A biblioteca (1,6 MB comprimida) so e baixada aqui, na
 * primeira chamada.
 *
 * O terreno usa o collider de voxels, que aceita mudar um voxel por vez. Os corpos usam caixas: medido em
 * `scripts/bench-physics.mjs`, 300 corpos custam 2 ms por passo com caixas e 14 ms com voxels.
 */
export async function createRapierSolver({ gravity, voxelsPerBlock }: SolverOptions): Promise<PhysicsSolver> {
  const { default: RAPIER } = await import('@dimforge/rapier3d-compat');
  await RAPIER.init();
  warmUp(RAPIER);
  const world = new RAPIER.World({ x: 0, y: -gravity, z: 0 });
  // Folga de contato e limiar de repouso em proporcao ao bloco, e nao ao voxel.
  world.lengthUnit = voxelsPerBlock;

  const bodies = new Map<number, RigidBody>(), terrain = new Map<number, Collider>();
  const pose = { x: 0, y: 0, z: 0 }, turn = { x: 0, y: 0, z: 0, w: 1 };
  let next = 1;
  let character: { body: RigidBody; half: Vector3 } | null = null;

  return {
    addBody({ position: p, rotation: r, velocity: v, spin, mass, boxes, friction, restitution }: SolverBody): number {
      const { center: c } = mass;
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z).setRotation(r).setLinvel(v.x, v.y, v.z).setAngvel(spin)
        .setAngularDamping(0.15).setCcdEnabled(true)
        .setAdditionalMassProperties(mass.mass, { x: 0, y: 0, z: 0 }, mass.inertia, mass.axes));
      const shapes = [], places = [];
      for (let i = 0; i < boxes.length; i += 6) {
        const [x, y, z, w, h, d] = [boxes[i], boxes[i + 1], boxes[i + 2], boxes[i + 3], boxes[i + 4], boxes[i + 5]];
        shapes.push(new RAPIER.Cuboid(w / 2 - SLACK, h / 2 - SLACK, d / 2 - SLACK));
        places.push({ x: x + w / 2 - c.x, y: y + h / 2 - c.y, z: z + d / 2 - c.z });
      }
      const desc = shapes.length === 1
        ? RAPIER.ColliderDesc.cuboid(shapes[0].halfExtents.x, shapes[0].halfExtents.y, shapes[0].halfExtents.z)
          .setTranslation(places[0].x, places[0].y, places[0].z)
        : RAPIER.ColliderDesc.compound(shapes, places, places.map(() => NO_TURN));
      world.createCollider(desc.setDensity(0).setFriction(friction).setRestitution(restitution), body);
      // Sem isto a massa so vale depois de um passo, e um empurrao antes dele se perde.
      body.recomputeMassPropertiesFromColliders();
      bodies.set(next, body);
      return next++;
    },
    removeBody(id) {
      const body = bodies.get(id);
      if (body) world.removeRigidBody(body);
      bodies.delete(id);
    },
    read(id, position: Vector3, rotation: Quaternion) {
      const body = bodies.get(id)!;
      position.copy(body.translation(pose) as Vector3);
      const r = body.rotation(turn);
      rotation.set(r.x, r.y, r.z, r.w);
    },
    velocity: (id, out) => out.copy(bodies.get(id)!.linvel(pose) as Vector3),
    isSleeping: (id) => bodies.get(id)!.isSleeping(),
    wake: (id) => bodies.get(id)!.wakeUp(),
    setEnabled(id, enabled) {
      const body = bodies.get(id)!;
      if (body.isEnabled() !== enabled) body.setEnabled(enabled);
    },
    setVelocity(id, velocity, spin) {
      const body = bodies.get(id)!;
      body.setLinvel(velocity, true);
      body.setAngvel(spin, true);
    },
    applyImpulse: (id, impulse, point) => bodies.get(id)!.applyImpulseAtPoint(impulse, point, true),

    addTerrain(x, y, z, voxels) {
      terrain.set(next, world.createCollider(RAPIER.ColliderDesc.voxels(voxels, ONE).setTranslation(x, y, z).setFriction(0.8)));
      return next++;
    },
    removeTerrain(id) {
      const collider = terrain.get(id);
      if (collider) world.removeCollider(collider, true);
      terrain.delete(id);
    },
    editTerrain: (id, x, y, z, solid) => terrain.get(id)!.setVoxel(x, y, z, solid),
    joinTerrain: (a, b, dx, dy, dz) => terrain.get(a)!.combineVoxelStates(terrain.get(b)!, dx, dy, dz),
    spreadTerrainEdit: (a, b, x, y, z, dx, dy, dz) => terrain.get(a)!.propagateVoxelChange(terrain.get(b)!, x, y, z, dx, dy, dz),

    setCharacter(center, half) {
      if (character && (!center || !character.half.equals(half))) {
        world.removeRigidBody(character.body);
        character = null;
      }
      if (!center) return;
      if (!character) {
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(center.x, center.y, center.z));
        world.createCollider(RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z).setFriction(0.2), body);
        character = { body, half: half.clone() };
        return;
      }
      const at = character.body.translation(pose);
      // Um salto destes e teletransporte: varrer o caminho lancaria tudo que esta nele.
      if (Math.hypot(at.x - center.x, at.y - center.y, at.z - center.z) > 3 * voxelsPerBlock) character.body.setTranslation(center, false);
      else character.body.setNextKinematicTranslation(center);
    },

    step(seconds) {
      world.timestep = seconds;
      world.step();
    },
    dispose() {
      bodies.clear();
      terrain.clear();
      world.free();
    }
  };
}
