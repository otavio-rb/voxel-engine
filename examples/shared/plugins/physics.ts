import { Vector3 } from 'three';
import { blockRegistry, pointAhead, raycastFromCamera, solidPiece, type EngineContext, type EnginePlugin, type LooseBody, type PhysicsWorld } from '@voxel/engine/worker';
import { chat } from './chat';

const NAMES = ['/physics', '/fisica', '/física'];
const USAGE = '[bloco [nome ou id] | pilha [quantos] | limpar | on | off]';
const HELP = `Uso: ${NAMES[1]} ${USAGE}`;
const MAX_STACK = 40;
/** Quanto abaixo do corpo ainda se procura o que pendia dele, em voxels. */
const HANG_REACH = 12;

export interface PhysicsCommandOptions {
  /** Material de `bloco` e `pilha` quando nada e pedido. */
  material: number;
  /** Lado do bloco solto, em blocos. Default 1. */
  size?: number;
  /** Se um bloco e tronco: uma arvore cortada tomba para longe de quem a cortou. */
  isTrunk(id: number): boolean;
  /** Se um bloco sem colisao pende do que esta acima, como cipo: some quando perde onde se prender. */
  hangs?(id: number): boolean;
}

/** `/fisica`: solta blocos e pilhas para testar, limpa os corpos e liga ou desliga a queda do que perde apoio. */
export function physicsPlugin({ material, size = 1, isTrunk, hangs }: PhysicsCommandOptions): EnginePlugin {
  return {
    name: 'physics',
    setup(ctx) {
      const { physics } = ctx;
      if (!physics) return;
      physics.events.on<LooseBody>('body:detached', (body) => {
        topple(ctx, physics, body, isTrunk);
        if (hangs) dropHanging(ctx, body, hangs);
      });

      const side = Math.max(1, Math.round(size * ctx.voxelsPerBlock));
      ctx.commands.register(NAMES, ([action, value]) => {
        switch (action?.toLowerCase()) {
          case 'bloco': case 'block': {
            const id = value === undefined ? material : findBlock(value);
            if (id === null) return chat(ctx, `🧱 Não conheço o bloco "${value}".`);
            const at = target(ctx);
            at.y += side * 3;
            physics.spawn(solidPiece(id, side), at);
            return chat(ctx, `🧱 ${blockRegistry.get(id)?.name}: solto na mira.`);
          }
          case 'pilha': case 'stack': {
            const count = value === undefined ? 8 : Number(value);
            if (!Number.isInteger(count) || count < 1) return chat(ctx, HELP);
            const at = target(ctx), total = Math.min(count, MAX_STACK);
            for (let i = 0; i < total; i++) physics.spawn(solidPiece(material, side), at.clone().setY(at.y + side * (i + 0.5)));
            return chat(ctx, `🧱 Pilha de ${total} blocos.`);
          }
          case 'limpar': case 'clear': {
            const { bodies } = physics.stats;
            physics.clear();
            return chat(ctx, `🧹 ${bodies} corpos removidos.`);
          }
          case 'on': case 'off':
            physics.support = action.toLowerCase() === 'on';
            return chat(ctx, physics.support ? '🧱 O que perder o apoio cai.' : '🧱 O que perder o apoio fica no ar.');
          case undefined: case 'info': {
            const { bodies, awake } = physics.stats;
            return chat(ctx, `🧱 ${bodies} corpos, ${awake} em movimento. Queda por falta de apoio: ${physics.support ? 'ligada' : 'desligada'}. ${HELP}`);
          }
          default: return chat(ctx, HELP);
        }
      }, { usage: USAGE, description: 'Solta blocos e pilhas com física, limpa os corpos e liga ou desliga a queda.' });
    }
  };
}

/** O ponto na mira, no terreno ou num corpo solto; `fallback` a frente se nao ha nada. Distancias em voxels. */
export function aimedPoint(ctx: EngineContext, maxDistance: number, fallback: number): Vector3 {
  const ground = raycastFromCamera(ctx.world, ctx.camera, maxDistance)?.point ?? null;
  const reach = ground ? ground.distanceTo(ctx.camera.position) : maxDistance;
  const look = ctx.camera.getWorldDirection(new Vector3()), hit = ctx.physics?.raycast(ctx.camera.position, look, reach);
  return hit ? ctx.camera.position.clone().addScaledVector(look, hit.distance) : ground?.clone() ?? pointAhead(ctx.camera, fallback);
}

/** Em cima do que esta na mira, ou alguns blocos a frente. */
function target(ctx: EngineContext): Vector3 {
  const s = ctx.voxelsPerBlock, hit = raycastFromCamera(ctx.world, ctx.camera, 24 * s);
  const at = hit?.point.clone() ?? pointAhead(ctx.camera, 6 * s);
  // No meio da celula, e um voxel acima para nao nascer dentro do chao.
  return at.set(Math.floor(at.x) + 0.5, Math.ceil(at.y - 0.01) + 0.05, Math.floor(at.z) + 0.5);
}

function findBlock(text: string): number | null {
  const id = /^\d+$/.test(text) ? Number(text) : blockRegistry.getAll().find((b) => b.name.toLowerCase().replaceAll(' ', '_') === text.toLowerCase())?.id;
  return id !== undefined && blockRegistry.get(id) && blockRegistry.isSolid(id) ? id : null;
}

/** Um tronco cortado reto ficaria equilibrado no toco: um toque no alto decide o lado, para longe de quem olha. */
function topple(ctx: EngineContext, physics: PhysicsWorld, body: LooseBody, isTrunk: (id: number) => boolean): void {
  const s = ctx.voxelsPerBlock, [sx, sy, sz] = body.piece.size;
  if (sy < 1.5 * s || sy < 0.4 * Math.max(sx, sz) || !body.piece.ids.some(isTrunk)) return;
  const away = new Vector3().subVectors(body.position, ctx.camera.position).setY(0);
  if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
  physics.nudge(body, away.normalize().multiplyScalar(0.9 * s), new Vector3(body.position.x, body.bounds.maxY, body.position.z));
}

/** Tira o que pendia do corpo que se soltou e nao tem mais nada solido em volta da ponta de cima. */
function dropHanging({ world }: EngineContext, { bounds }: LooseBody, hangs: (id: number) => boolean): void {
  const gone: number[] = [], solid = (x: number, y: number, z: number) => world.isBlockSolid(x, y, z);
  const top = Math.ceil(bounds.maxY);
  for (let z = Math.floor(bounds.minZ) - 1; z <= bounds.maxZ + 1; z++) for (let x = Math.floor(bounds.minX) - 1; x <= bounds.maxX + 1; x++) {
    for (let y = top; y >= bounds.minY - HANG_REACH; y--) {
      if (!hangs(world.getBlock(x, y, z)) || hangs(world.getBlock(x, y + 1, z))) continue;
      if (solid(x, y + 1, z) || solid(x + 1, y, z) || solid(x - 1, y, z) || solid(x, y, z + 1) || solid(x, y, z - 1)) continue;
      for (let v = y; hangs(world.getBlock(x, v, z)); v--) gone.push(x, v, z);
    }
  }
  if (gone.length > 0) world.clearVoxels(gone);
}
