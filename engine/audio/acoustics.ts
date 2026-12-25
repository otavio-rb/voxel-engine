import { AIR, blockRegistry } from '../blocks/BlockRegistry';

export interface Vec3Like { x: number; y: number; z: number }
export interface AcousticWorld {
  readonly voxelsPerBlock: number;
  getBlock(bx: number, by: number, bz: number): number;
}

/** Espessura de parede, em blocos, que ja abafa quase dois tercos do som. */
const WALL = 1.2;
const OCCLUSION_STEP = 0.2;
/** O fim do caminho nao conta: a fonte costuma encostar no chao de onde sai. */
const SOURCE_SKIN = 0.5;

/** Parede barra o som; folha e capim deixam passar. */
function blocks(world: AcousticWorld, x: number, y: number, z: number): boolean {
  const id = world.getBlock(Math.floor(x), Math.floor(y), Math.floor(z));
  return id !== AIR && blockRegistry.isSolid(id) && blockRegistry.get(id)?.surfaceType !== 'foliage';
}

/** Quanto a materia entre o ouvido e a fonte abafa o som: 0 livre, perto de 1 atras de rocha. */
export function occlusion(world: AcousticWorld, ear: Vec3Like, source: Vec3Like): number {
  const v = world.voxelsPerBlock, dx = source.x - ear.x, dy = source.y - ear.y, dz = source.z - ear.z;
  const length = Math.hypot(dx, dy, dz) / v;
  let wall = 0;
  for (let d = OCCLUSION_STEP; d < length - SOURCE_SKIN; d += OCCLUSION_STEP) {
    const t = d / length;
    if (blocks(world, ear.x + dx * t, ear.y + dy * t, ear.z + dz * t)) wall += OCCLUSION_STEP;
  }
  return 1 - Math.exp(-wall / WALL);
}

/** Para cima e para os lados, em circulo. */
const SKY_RAYS = [[0, 1, 0], ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
  const a = (i / 8) * Math.PI * 2, up = i % 2 ? 0.9 : 0.45, flat = Math.sqrt(1 - up * up);
  return [Math.cos(a) * flat, up, Math.sin(a) * flat];
})];

/** Fracao de ceu aberto em volta de um ponto: 1 no campo, 0 numa caverna. `reach` em blocos. */
export function openness(world: AcousticWorld, at: Vec3Like, reach = 12): number {
  let open = 0;
  for (const [x, y, z] of SKY_RAYS) {
    let d = 0.3;
    while (d < reach && !blocks(world, at.x + x * d * world.voxelsPerBlock, at.y + y * d * world.voxelsPerBlock, at.z + z * d * world.voxelsPerBlock)) d += 0.3;
    if (d >= reach) open++;
  }
  return open / SKY_RAYS.length;
}
