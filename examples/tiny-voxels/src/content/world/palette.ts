import { blockRegistry } from '@voxel/engine/chunk-worker';
import { SETTINGS } from '../../settings';
import { FINE, FIXED } from './plants';

/**
 * Tons do mundo gerado. Um voxel de 4 cm nao tem textura: o que faz grama parecer grama e haver
 * varios verdes lado a lado. Cada material daqui e uma familia de tons, sorteada por mancha e por
 * voxel; os blocos que o jogador escolhe na biblioteca continuam em `blocks.ts`.
 *
 * Os primeiros ids vao de 32 a 116: ate 127 o chunk cabe em 8 bits por voxel. Dali em diante vem a agua
 * corrente (`currents.ts`), e depois dela os tons de `MORE`: um chunk com um deles ocupa 16 bits por
 * voxel na memoria, entao aqui em cima fica o que aparece em todo lugar.
 */
const FIRST_ID = 32, MORE_ID = 145;

type Look = [hex: number, luminance?: number];

const SOLID = {
  // Topo do chao
  grassLight: [0x93c02f], grassMid: [0x72aa2b], grassDeep: [0x4f8c28], grassForest: [0x3f7627], grassOlive: [0x8f9a34],
  // Terra
  soilDark: [0x57381f], soilMid: [0x78502c], soilWarm: [0x976632], soilLight: [0xb38044], pathLight: [0xb9966a], pathDark: [0x9c7a50],
  // Pedra
  stonePale: [0xc9c3b7], stoneGrey: [0xa5a19a], stoneMid: [0x868480], stoneDark: [0x605f61], stoneMoss: [0x7f8f52], sand: [0xdcc58f],
  // Madeira
  barkDark: [0x4b2f1c], barkMid: [0x6a4526], barkLight: [0x885d34], barkPale: [0xd4cbb9], barkGrey: [0x908a84],
  // Copas
  leafRed: [0xc43420], leafScarlet: [0xe04f28], leafOrange: [0xf0812f], leafAmber: [0xf6ab3c],
  leafDark: [0x2f6a22], leafGreen: [0x4a9128], leafLight: [0x79b833], leafLime: [0xa6cf40],
  leafSlate: [0x43565e], leafTeal: [0x5b727a], leafMist: [0x82989e],
  pineDark: [0x1f4a2b], pineMid: [0x306738], pineLight: [0x4c8545],
  leafHoney: [0xd39b2b], leafGold: [0xebc43c],
  petalDeep: [0xe07f9f], petalMid: [0xf2a5bb], petalLight: [0xfacdd8],
  // Caverna
  caveDark: [0x3a291d], caveMid: [0x59412d], caveWarm: [0x7a5b3d], caveTan: [0x9d7c56],
  mossBright: [0x62aa2c], mossDeep: [0x376f20], mossGlow: [0x93f04c, 7],
  crystalDeep: [0x1c3c8a], crystalBlue: [0x2d68d4], crystalGlow: [0x4b9cff, 7], crystalPale: [0x8fd0ff, 11],
  lamp: [0xfff0cc, 15],
  // Alvenaria
  wallLight: [0xcdb991], wallMid: [0xbba680], wallDark: [0xa79270], mortar: [0x8c7a5d], plank: [0x91643a], plankDark: [0x6b4829]
} satisfies Record<string, Look>;

/** Nao colidem: o jogador atravessa capim em vez de subir nele. */
const SOFT = {
  bladeDark: [0x3f7a24], bladeLow: [0x528f29], bladeMid: [0x69a52d], bladeLight: [0x84b935], bladeGold: [0xa9ad3c], bladeTip: [0x9bca42], bladeStraw: [0xc6b94c],
  flowerRed: [0xe2322f], flowerBlue: [0x5072ea], flowerYellow: [0xf8d53e], flowerWhite: [0xf7f4ec],
  flowerPink: [0xf190c1], flowerPurple: [0x9c60da], stem: [0x4f8f2c],
  fernDark: [0x3a8436], fernLight: [0x6fb24b], lilyDark: [0x4a953c], lilyLight: [0x7fbb50],
  reed: [0x93ac4a], reedTip: [0x6b4426], litterRed: [0xcf4a26], litterOrange: [0xe98a34], litterGold: [0xe0b440],
  capRed: [0xc43a2a], capBrown: [0xa8744a], capStem: [0xeee3cd]
} satisfies Record<string, Look>;

/** Os tons dos biomas que nao existem em todo mundo. */
const MORE_SOLID = {
  // Deserto e savana
  sandLight: [0xecd8a4], sandMid: [0xdfc286], sandDeep: [0xc9a565], rockTan: [0xc79d6c], rockRust: [0xa8744a],
  grassStraw: [0xcdb553], grassDry: [0xb59a41], grassDust: [0x978039],
  leafAcaciaDark: [0x57692a], leafAcacia: [0x778a32], leafAcaciaLight: [0x9dab45], leafDry: [0xa99b50],
  leafPalm: [0x5b9a34], leafPalmLight: [0x8cc24a],
  cactusDark: [0x2f6b3c], cactusMid: [0x45894c], cactusLight: [0x6bab5e],
  barkPalm: [0xa58860], barkPalmDark: [0x7c6242], barkDry: [0xb3a083], barkDryDark: [0x8b7759],
  // Pantano
  soilPeat: [0x33291c], soilMud: [0x4c3f2b], soilSilt: [0x6d5b3e], grassBog: [0x40592a], grassMurk: [0x5b7431],
  barkSwamp: [0x584638], barkSwampPale: [0x7a6551], leafVine: [0x6b8a3a],
  // Neve
  snowLight: [0xf5f9fd], snowMid: [0xe3edf6], snowShade: [0xc6d7e8], pineSnow: [0xeef4fa],
  // Canion
  clayRed: [0xb4522f], clayOrange: [0xcf7741], clayYellow: [0xdba55e], clayCream: [0xe9d2ab], clayBrown: [0x7e4430], clayPlum: [0x995449],
  iceLight: [0xc6e8f5], iceMid: [0x97cfe8], iceDeep: [0x68abd4]
} satisfies Record<string, Look>;

/** Os tons das construcoes. */
const BUILT = {
  beamDark: [0x4a3320], beamMid: [0x6b4a2c], beamPale: [0x9c8867],
  thatchDark: [0x97793a], thatchMid: [0xb9984d], thatchLight: [0xd4b86c],
  tileDark: [0x853522], tileMid: [0xab4a2d], tileLight: [0xc7663f], slateDark: [0x39424c], slateMid: [0x515e6a],
  adobeDark: [0xae7d50], adobeMid: [0xc79866], adobeLight: [0xdbb282],
  clothRed: [0xb8322c], clothBlue: [0x2f6199], clothWhite: [0xeae2d0], clothGold: [0xdba52f],
  marbleShade: [0xb9b4a6], marbleMid: [0xdad5c6], marbleLight: [0xf0ece0],
  copperMid: [0x4f9080], copperLight: [0x6bb09c], boneShade: [0xc6baa0], boneLight: [0xe9e1cd],
  ember: [0xff8a2e, 11]
} satisfies Record<string, Look>;

const MORE_SOFT = {
  bladeDryDark: [0x8a7230], bladeDryLow: [0xa68a3a], bladeDryMid: [0xc0a246], bladeDryLight: [0xd6ba5a], bladeDryTip: [0xe8d27c],
  flowerLavender: [0xa78bec], flowerViolet: [0x7a5bc7], litterPetal: [0xf3aac0], litterBlush: [0xfbd5de],
  twig: [0x8d7350], twigPale: [0xb59c72]
} satisfies Record<string, Look>;

/** Lavoura, tulipa e fogo. O desenho miudo de cada planta esta em `plants.ts`; aqui, a cor de quem a ve sem ele. */
const PLANTED = {
  tulipRed: [0xd8262c], tulipYellow: [0xf6c62e], tulipPink: [0xee7fae], tulipWhite: [0xf5efe2],
  cropWheatFoot: [0x9a8c36], cropWheatStalk: [0xb89433], cropWheatHigh: [0xc8a03a], cropWheatEar: [0xdba93a],
  cropFoot: [0x5f8f35], cropStalk: [0x6a9c3a], cropLeafUpX: [0x5b9a34], cropLeafDownX: [0x5b9a34], cropLeafUpZ: [0x5b9a34], cropLeafDownZ: [0x5b9a34], cropCob: [0xe8c640], cropTassel: [0xd9bd72],
  cropSunA: [0xf4b81e], cropSunB: [0xf4b81e], cropSunC: [0xf4b81e], cropSunD: [0xf4b81e],
  cropVine: [0x4f8a30], cropLettuce: [0x8cc24a], cropGreens: [0x4f9a35], cropTomato: [0x4d8a34],
  flameCore: [0xffb84a, 14], flameMid: [0xff8a2e, 13], flameTip: [0xf2581a, 11]
} satisfies Record<string, Look>;

/** O calor no pe e no topo de cada voxel de chama. */
const FLAME: Partial<Record<Tone, readonly [number, number]>> = { flameCore: [0.92, 0.84], flameMid: [0.72, 0.6], flameTip: [0.48, 0.32] };

export type Tone = keyof typeof PLANTED | keyof typeof SOLID | keyof typeof SOFT | keyof typeof MORE_SOLID | keyof typeof MORE_SOFT | keyof typeof BUILT;

/** Id de bloco de cada tom. */
export const TONE = Object.fromEntries([
  ...[...Object.keys(SOLID), ...Object.keys(SOFT)].map((name, i) => [name, FIRST_ID + i]),
  ...[...Object.keys(MORE_SOLID), ...Object.keys(MORE_SOFT), ...Object.keys(BUILT), ...Object.keys(PLANTED)].map((name, i) => [name, MORE_ID + i])
]) as Record<Tone, number>;

const FOLIAGE = /^(grass|leaf|pine|petal|moss|blade|flower|stem|fern|lily|reed|litter|cap|cactus|twig|tulip|crop)/;
const LEAF = /^(leaf|pine|petal)/;
const PLANT = /^(flower|stem|fern|reed|litter|cap[A-Z]|twig|tulip|crop|flame)/;
const EARTH = /^(soil|path|bark|plank|sand|snow|beam|thatch|cloth|adobe)/;
const WOOD = /^(bark|plank|cactus|beam)/;
const LIGHT = /^(thatch|cloth)/;
const FROZEN = /^(snow|ice)/;

/** Em kg por metro cubico: a copa pesa pouco, e a arvore tomba pelo tronco. */
const densityOf = (name: string) => LEAF.test(name) ? 60 : LIGHT.test(name) ? 200 : FROZEN.test(name) ? 900 : WOOD.test(name) ? 600 : FOLIAGE.test(name) ? 300 : EARTH.test(name) ? 1600 : 2500;

/**
 * Quanto cada tom de planta cede ao vento. O pe fica preso e a ponta anda quase um voxel; entre um
 * degrau e o seguinte a diferenca e menor que um voxel, para a haste nunca se partir. Quem tem desenho miudo se inclina
 * do primeiro numero ao segundo, e o de cima comeca onde o de baixo acaba.
 */
const BEND: Partial<Record<Tone, number | readonly [number, number]>> = {
  bladeLow: 0.25, bladeMid: 0.5, bladeLight: 0.8, bladeGold: 0.8, bladeTip: 1, bladeStraw: 1,
  stem: [0, 0.12], flowerRed: [0.12, 0.6], flowerBlue: [0.12, 0.6], flowerYellow: [0.12, 0.6], flowerWhite: [0.12, 0.6], flowerPink: [0.12, 0.6], flowerPurple: [0.12, 0.6],
  tulipRed: [0.12, 0.5], tulipYellow: [0.12, 0.5], tulipPink: [0.12, 0.5], tulipWhite: [0.12, 0.5],
  cropWheatFoot: [0, 0.15], cropWheatStalk: 0.15, cropWheatHigh: [0.15, 0.5], cropWheatEar: [0.5, 1],
  cropFoot: [0, 0.2], cropStalk: 0.2, cropLeafUpX: 0.2, cropLeafDownX: 0.2, cropLeafUpZ: 0.2, cropLeafDownZ: 0.2, cropCob: 0.2, cropTassel: [0.2, 0.55],
  cropSunA: 0.2, cropSunB: 0.2, cropSunC: 0.2, cropSunD: 0.2, cropVine: [0, 0.2], cropLettuce: [0, 0.08], cropGreens: [0, 0.4], cropTomato: [0, 0.08],
  bladeDryLow: 0.25, bladeDryMid: 0.5, bladeDryLight: 0.8, bladeDryTip: 1,
  flowerLavender: 0.25, flowerViolet: 0.2,
  fernDark: 0.12, fernLight: 0.3, reed: 0.2, reedTip: [0.2, 0.5]
};
export const MOVES = SETTINGS.grass === 'voxels';

export function registerWorldPalette(): void {
  const add = (looks: Record<string, Look>, solid: boolean) => {
    for (const [name, [color, luminance = 0]] of Object.entries(looks)) {
      const id = TONE[name as Tone];
      if (id > 254) throw new Error(`paleta do mundo passou dos ids que o atlas guarda em ${name}`);
      blockRegistry.register({
        id, name: `world:${name}`, color, luminance, solid, opaque: solid,
        sway: name.startsWith('blade') ? 'grass' : LEAF.test(name) ? 'leaves' : PLANT.test(name) ? 'plant' : undefined,
        bend: MOVES ? BEND[name as Tone] : undefined,
        detail: MOVES ? FINE[name] : undefined, detailFixed: FIXED.has(name),
        flame: FLAME[name as Tone],
        // Um voxel de 8 cm e grosso demais para uma haste.
        stalk: MOVES && SETTINGS.voxels < 20 && name.startsWith('blade'),
        density: densityOf(name),
        surfaceType: FOLIAGE.test(name) ? 'foliage' : EARTH.test(name) ? 'default' : 'stone'
      });
    }
  };
  add(SOLID, true);
  add(SOFT, false);
  add(MORE_SOLID, true);
  add(MORE_SOFT, false);
  add(BUILT, true);
  add(PLANTED, false);
}

const TRUNKS = new Set(Object.entries(TONE).filter(([name]) => /^(bark|cactus)/.test(name)).map(([, id]) => id as number));

export function isTrunk(id: number): boolean {
  return TRUNKS.has(id);
}
