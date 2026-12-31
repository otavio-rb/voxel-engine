import { blockRegistry } from '@voxel/engine/chunk-worker';
import { TinyBlockType } from './blocks';
import { isWater } from './currents';
import { TONE } from './world/palette';

/** Do que uma coisa e feita, para o ouvido. O som de cada um esta em `foley.ts`. */
export const MATERIALS = ['grass', 'dirt', 'sand', 'gravel', 'snow', 'stone', 'brick', 'wood', 'leaves', 'glass', 'metal', 'cloth', 'water'] as const;
export type Material = typeof MATERIALS[number];

/** Os tons do mundo, pelo nome: o primeiro que casa vale. O resto e pedra. */
const TONES: Array<[RegExp, Material]> = [
  [/^(grass|moss|blade)/, 'grass'],
  [/^(soil|path|adobe)/, 'dirt'],
  [/^sand/, 'sand'],
  [/^(snow|pineSnow)/, 'snow'],
  [/^(ice|crystal|lamp)/, 'glass'],
  [/^(bark|plank|beam|cactus|bone|ember)/, 'wood'],
  [/^(leaf|pine|petal|flower|stem|fern|lily|reed|litter|cap[A-Z]|twig|thatch|tulip|crop|flame)/, 'leaves'],
  [/^tile/, 'brick'],
  [/^copper/, 'metal'],
  [/^cloth/, 'cloth']
];

/** Os blocos da biblioteca que nao sao pedra. */
const BLOCKS: Partial<Record<TinyBlockType, Material>> = {
  [TinyBlockType.Terracotta]: 'brick', [TinyBlockType.RedBrick]: 'brick',
  [TinyBlockType.RichSoil]: 'dirt', [TinyBlockType.Clay]: 'dirt',
  [TinyBlockType.Gravel]: 'gravel',
  [TinyBlockType.LushGrass]: 'grass', [TinyBlockType.Moss]: 'grass',
  [TinyBlockType.PineEmerald]: 'leaves', [TinyBlockType.SakuraBlossom]: 'leaves', [TinyBlockType.AutumnAmber]: 'leaves', [TinyBlockType.LavenderFlower]: 'leaves',
  [TinyBlockType.DeepOak]: 'wood', [TinyBlockType.BirchBark]: 'wood', [TinyBlockType.PolishedWalnut]: 'wood',
  [TinyBlockType.Steel]: 'metal', [TinyBlockType.Brass]: 'metal',
  [TinyBlockType.Glass]: 'glass', [TinyBlockType.AmethystViolet]: 'glass', [TinyBlockType.EmeraldGem]: 'glass', [TinyBlockType.RubyRed]: 'glass',
  [TinyBlockType.NeonCyan]: 'glass', [TinyBlockType.WarmLantern]: 'glass',
  [TinyBlockType.LavaCore]: 'water', [TinyBlockType.ClearWater]: 'water', [TinyBlockType.WaterSpring]: 'water'
};

const known = new Map<number, Material>(Object.entries(BLOCKS).map(([id, material]) => [Number(id), material]));
for (const [name, id] of Object.entries(TONE)) known.set(id, TONES.find(([pattern]) => pattern.test(name))?.[1] ?? 'stone');

/** Um bloco que ninguem listou soa pelo que a engine sabe dele. */
export function materialOf(id: number): Material {
  let material = known.get(id);
  if (!material) {
    const surface = blockRegistry.get(id)?.surfaceType;
    material = isWater(id) || blockRegistry.isFluid(id) ? 'water' : surface === 'foliage' ? 'leaves' : 'stone';
    known.set(id, material);
  }
  return material;
}

/** Nome do som de mexer num material, para `ctx.sound.play`. */
export type Touch = 'break' | 'place' | 'step';
export const touchOf = (touch: Touch, material: Material) => `${touch}:${material}`;
