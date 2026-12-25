import { BlockParticles, EntitySpawner, VoxelEntity, entityRegistry, raycastVoxel, type EngineContext, type EnginePlugin } from '@voxel/engine/worker';
import { Vector3 } from 'three';
import { breeze } from './ambience';
import { SPECIES, songOf, type Species } from '../species';
import { CREATURE_NAMES, registerCreatures, wildlife } from '../content/creatures';
import { leafRules } from '../content/leaves';
import { SETTINGS, type Animals } from '../settings';

/** O canto de cada passarinho, pelo modelo dele. Os que nao estao aqui ficam calados. */
const SONGS: Record<string, Species> = { sabia: 'thrush', canario: 'warbler', sanhaco: 'chickadee', 'tie-sangue': 'chickadee' };
const singing = new Map<unknown, Species>();
let birds: () => VoxelEntity[] = () => [];

/** Um passarinho de verdade para cantar: a propria posicao dele, que anda com ele. `null` se nao ha nenhum. */
export function songPerch(): Vector3 | null {
  const near = birds(), bird = near[Math.floor(Math.random() * near.length)];
  if (!bird) return null;
  singing.clear();
  for (const b of near) singing.set(b.position, SONGS[b.visual.model.id]);
  return bird.position;
}
export const songOfBird = (at: unknown): string => songOf(singing.get(at) ?? SPECIES[0]);

/** Os bichos em volta do jogador e as folhas que caem das copas. */
export class NaturePlugin implements EnginePlugin {
  public readonly name = 'tiny-nature';

  public setup(ctx: EngineContext): void {
    const { world, particles } = ctx, m = ctx.voxelsPerBlock, phone = SETTINGS.phone;
    registerCreatures();
    const spawner = new EntitySpawner(world, entityRegistry, ctx.camera, { distance: [5, phone ? 20 : 26] }).add(...wildlife());
    // No celular, metade: cada bicho pensa e e iluminado na CPU.
    const animals = (choice: Animals) => {
      const share = (choice === 'few' ? 0.4 : 1) * (phone ? 0.5 : 1);
      if (choice === 'off' || share < spawner.share) spawner.clear();
      spawner.share = share;
      spawner.enabled = choice !== 'off';
    };
    animals(SETTINGS.animals);
    ctx.onMessage<Animals>('tiny:animals', animals);
    birds = () => world.getEntityManager().getEntities().filter((e): e is VoxelEntity => e instanceof VoxelEntity && !e.expired && e.visual.model.id in SONGS);

    const leaves = new BlockParticles(world, particles, { radius: 13, height: [-1, 11], samplesPerSecond: (phone ? 700 : 2000) * m });
    for (const rule of leafRules(m)) leaves.add(rule);
    leaves.enabled = SETTINGS.leaves;
    ctx.onMessage<boolean>('tiny:leaves', (on) => { leaves.enabled = on === true; });
    // A brisa que se ouve e a que leva as folhas; elas pegam so uma parte dela.
    particles.wind = (x, z, time, out) => {
      const w = breeze(x / m, z / m, time);
      out.x = w.x * 0.25; out.z = w.z * 0.25;
    };

    ctx.on<{ deltaMs: number }>('fixedUpdate', ({ deltaMs }) => {
      spawner.update(deltaMs);
      leaves.update(deltaMs, world.viewpoint);
    });

    const say = (text: string) => ctx.emitToMain('chat:message', { text });
    const look = new Vector3();
    ctx.commands.register(['/animal', '/bicho'], ([type, count]) => {
      const name = type?.toLowerCase();
      if (!name || !CREATURE_NAMES.includes(name)) return say(`Uso: /animal <tipo> [quantos]. Tipos: ${CREATURE_NAMES.join(', ')}.`);
      ctx.camera.getWorldDirection(look);
      const hit = raycastVoxel(world, ctx.camera.position, look, 12 * m);
      const at = hit?.hit ? hit.point.addScaledVector(hit.faceNormal, 0.5) : ctx.camera.position.clone().addScaledVector(look, 4 * m);
      const total = Math.min(20, Math.max(1, Math.round(Number(count)) || 1));
      for (let i = 0; i < total; i++) {
        const entity = entityRegistry.create(name, world, at.x + (Math.random() - 0.5) * m * 0.4 * (total - 1), at.y, at.z + (Math.random() - 0.5) * m * 0.4 * (total - 1));
        if (entity) world.getEntityManager().add(entity);
      }
      say(`${total} ${name} na mira.`);
    }, { usage: '<tipo> [quantos]', description: 'Põe um bicho na mira.' });

    ctx.commands.register(['/animals', '/animais'], ([mode]) => {
      if (mode === 'off' || mode === 'on') {
        spawner.enabled = mode === 'on';
        if (mode === 'off') { spawner.clear(); world.getEntityManager().clear(); }
        return say(mode === 'on' ? 'Os animais voltam aos poucos.' : 'Animais desligados.');
      }
      const { instances, visible } = world.models.stats;
      say(`${instances} animais, ${visible} na tela: ${Object.entries(spawner.census()).map(([n, c]) => `${n} ${c}`).join(', ')}.`);
    }, { usage: '[on|off]', description: 'Conta os animais em volta, ou liga e desliga.' });

    ctx.commands.register(['/leaves', '/folhas'], ([mode]) => {
      leaves.enabled = mode ? mode !== 'off' : !leaves.enabled;
      say(leaves.enabled ? `Folhas caindo: ${particles.count} no ar e no chão.` : 'As folhas pararam de cair.');
    }, { usage: '[on|off]', description: 'Liga ou desliga as folhas que caem das árvores.' });
  }
}
