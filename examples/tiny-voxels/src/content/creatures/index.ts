import {
  entityRegistry, FlyBehavior, inAir, inWater, onGround, SwimBehavior, VoxelEntity, WalkBehavior,
  type EntityBehavior, type SpawnRule, type VoxelModel, type WalkOptions
} from '@voxel/engine/worker';
import { TinyBlockType } from '../blocks';
import { TONE } from '../world/palette';
import { bird, butterfly, duck, fish, hopGait, quadruped, rabbit } from './models';

/** Onde bicho de terra nasce: gramado e terra, nunca copa, telhado ou pedra de caverna. */
const MEADOW = new Set<number>([
  TONE.grassLight, TONE.grassMid, TONE.grassDeep, TONE.grassForest, TONE.grassOlive, TONE.soilDark, TONE.soilMid, TONE.soilWarm,
  TinyBlockType.LushGrass, TinyBlockType.RichSoil
]);

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

interface Species {
  models: () => VoxelModel[];
  behavior: () => EntityBehavior;
  /** Variacao de tamanho entre individuos. */
  size?: readonly [number, number];
}

const walker = (options: WalkOptions) => () => new WalkBehavior(options);
const songbird = (speed: number) => () => new FlyBehavior({
  speed, altitude: [1.8, 7], range: 15, agility: 2.4, fear: 3, perchAfter: [9, 26], perchFor: [5, 14],
  clips: { fly: 'fly', glide: 'glide', perch: ['perch', 'peck'] }
});

const SPECIES: Record<string, Species> = {
  passaro: {
    models: () => [
      bird('sanhaco', { body: 0x5b8fc9, belly: 0xa9c8e4, wing: 0x3a6cae, tip: 0x274c80, beak: 0x4a4a52 }),
      bird('tie-sangue', { body: 0xd42a24, belly: 0xe2483a, wing: 0x7a1712, tip: 0x2a1614, beak: 0xe8e2d6 }),
      bird('canario', { body: 0xf4c92e, belly: 0xfbe37c, wing: 0xb9992a, tip: 0x4d4a22, beak: 0xd9923a }),
      bird('sabia', { body: 0x8a6a4c, belly: 0xd9772f, wing: 0x6d5139, tip: 0x4a3626, beak: 0xd8b23e })
    ],
    behavior: songbird(3.4), size: [0.9, 1.1]
  },
  arara: {
    models: () => [
      bird('arara-vermelha', { body: 0xd92b1f, belly: 0xd92b1f, wing: 0xf0b62a, tip: 0x2459c4, beak: 0xeee6d2, tail: 0xc0261c }, { voxelSize: 0.03, tail: 11 }),
      bird('arara-caninde', { body: 0x2a86d8, belly: 0xf6b820, wing: 0x1f6fc0, tip: 0x174f94, beak: 0x2b2b2e, tail: 0x2477c8 }, { voxelSize: 0.03, tail: 11 })
    ],
    behavior: () => new FlyBehavior({
      speed: 4.2, altitude: [4, 10], range: 22, agility: 1.6, fear: 4, perchAfter: [16, 40], perchFor: [8, 18],
      clips: { fly: 'fly', glide: 'glide', perch: ['perch'] }
    })
  },
  borboleta: {
    models: () => [butterfly('borboleta-azul', 0x2f7ff0, 0x14265e), butterfly('borboleta-laranja', 0xf08a24, 0x3a1c0c), butterfly('borboleta-branca', 0xf7f1df, 0xc9b98a)],
    behavior: () => new FlyBehavior({
      speed: 0.8, altitude: [0.35, 1.7], range: 6, agility: 4, flutter: 0.55, fear: 0.8, perchAfter: [6, 16], perchFor: [3, 8],
      clips: { fly: 'fly', perch: ['perch'] }
    }), size: [0.85, 1.2]
  },
  coelho: {
    models: () => [rabbit('coelho-pardo', 0x94704c, 0xe0cdb2), rabbit('coelho-cinza', 0x8c8a86, 0xe6e2da), rabbit('coelho-branco', 0xf0ebe1, 0xffffff)],
    behavior: walker({
      speed: 0.9, fleeSpeed: 3.4, fear: 2.4, step: 0.3, stride: 0.5, fleeStride: 0.95, gait: hopGait, rest: [2, 8],
      clips: { idle: ['idle', 'graze', 'graze', 'alert'], walk: 'hop', flee: 'hop' }
    }), size: [0.8, 1.1]
  },
  cervo: {
    models: () => {
      const look = { belly: 0xe9d6b8, leg: 0x9a6b41, ears: 0xb98a5c, muzzle: 0x6b4a30, voxelSize: 0.032, tail: 'short', tailTip: 0xf7f2e6 } as const;
      return [
        quadruped('cervo', { ...look, coat: 0xa9713f, legs: 13, girth: 4, length: 20, neck: 8, antlers: 0xd8c39a }),
        quadruped('corca', { ...look, coat: 0xb98150, legs: 12, girth: 3.6, length: 18, neck: 7, spots: 0xf0dfc0 })
      ];
    },
    behavior: walker({
      speed: 0.7, fleeSpeed: 5, fear: 4.5, step: 0.45, stride: 0.75, fleeStride: 2.1, turnRate: 1.6, rest: [4, 12],
      clips: { idle: ['idle', 'graze', 'graze'], walk: 'walk', flee: 'run' }
    }), size: [0.9, 1.05]
  },
  raposa: {
    models: () => [quadruped('raposa', {
      coat: 0xdc6d24, belly: 0xf6ead6, leg: 0x3a2318, ears: 0xdc6d24, muzzle: 0xf6ead6, voxelSize: 0.027,
      legs: 7, girth: 3, length: 14, neck: 3, tail: 'brush', tailTip: 0xfbf5e8
    })],
    behavior: walker({
      speed: 0.9, fleeSpeed: 4, fear: 3.2, step: 0.35, stride: 0.5, fleeStride: 1.3, rest: [2, 6],
      clips: { idle: ['idle', 'idle', 'graze'], walk: 'walk', flee: 'run' }
    })
  },
  pato: {
    models: () => [
      duck('pato-real', { head: 0x1f7a4d, body: 0xa89a86, chest: 0x6b3f2a, wing: 0x8a7c6a }),
      duck('pata', { head: 0x8f6f4a, body: 0xa88660, chest: 0x9a7650, wing: 0x7a5c3d }),
      duck('pato-branco', { head: 0xf6f3ea, body: 0xf6f3ea, chest: 0xf6f3ea, wing: 0xe4dfd2 })
    ],
    behavior: () => new SwimBehavior({ speed: 0.35, surface: true, draft: 0.045, fear: 2, clips: { swim: 'swim', idle: 'idle' } }), size: [0.9, 1.05]
  },
  peixe: {
    models: () => [fish('carpa', 0xf07a2a, 0xf8efe0), fish('carpa-branca', 0xf4eee2, 0xe0402a), fish('carpa-dourada', 0xf0b232, 0xd98a1e)],
    behavior: () => new SwimBehavior({ speed: 0.45, fear: 1.6, draft: 0.04, clips: { swim: 'swim' } }), size: [0.8, 1.4]
  }
};

export const CREATURE_NAMES = Object.keys(SPECIES);

export function registerCreatures(): void {
  for (const [name, { models, behavior, size: [small, large] = [1, 1] }] of Object.entries(SPECIES)) {
    let built: VoxelModel[] | null = null;
    entityRegistry.register(name, (world, x, y, z) => {
      const entity = new VoxelEntity(world, {
        model: pick(built ??= models()), behavior: behavior(), scale: small + Math.random() * (large - small)
      });
      entity.position.set(x, y, z);
      return entity;
    });
  }
}

/** Quem vive em volta do jogador. `share` encolhe a populacao no celular. */
export function wildlife(share = 1): SpawnRule[] {
  const n = (count: number) => Math.max(1, Math.round(count * share));
  return [
    { type: 'passaro', max: n(14), group: [2, 5], habitat: inAir(2, 5) },
    { type: 'borboleta', max: n(12), group: [2, 3], habitat: onGround(MEADOW) },
    { type: 'coelho', max: n(6), group: [1, 3], habitat: onGround(MEADOW) },
    { type: 'cervo', max: n(4), group: [2, 3], habitat: onGround(MEADOW, 10, 1.6) },
    { type: 'pato', max: n(4), group: [2, 3], habitat: inWater(0.2, true) },
    { type: 'peixe', max: n(8), group: [3, 5], habitat: inWater(0.35) },
    { type: 'arara', max: n(3), group: [2, 2], habitat: inAir(5, 9) },
    { type: 'raposa', max: n(1), habitat: onGround(MEADOW) }
  ];
}
