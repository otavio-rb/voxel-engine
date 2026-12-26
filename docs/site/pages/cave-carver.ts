import type { ModulePage } from '../types';

export const caveCarver: ModulePage = {
  id: 'cave-carver',
  lead: {
    pt: 'Escava cavernas em um chunk já preenchido com rocha: túneis, câmaras, ravinas, poços e geodos. Você descreve cada tipo de caverna, e ele faz os buracos.',
    en: 'Digs caves into a chunk already filled with rock: tunnels, chambers, ravines, shafts and geodes. You describe each kind of cave, and it makes the holes.'
  },
  demo: {
    hint: { pt: 'Um bloco de pedra com um canto removido. Mude os números do começo e veja as galerias mudarem.', en: 'A block of stone with one corner removed. Change the numbers at the top and watch the galleries change.' },
    code: {
      pt: `const LADO = 64;
const tunelLargura = 0.26;  // maior, túneis mais largos
const tunelEscala = 30;     // maior, curvas mais longas
const camaraLimiar = 0.4;   // menor, mais câmaras
const seed = 3;

const pedra = voxelVolume(LADO, (ctx) => {
  // 1. Preencher com rocha.
  for (let x = 0; x < LADO; x++)
    for (let z = 0; z < LADO; z++)
      for (let y = 0; y < LADO; y++)
        ctx.setBlock(x, y, z, BLOCKS.stone);

  // 2. Escavar.
  new CaveCarver(ctx, {
    seaLevel: 0,
    waterBlockId: BLOCKS.water,
    lavaBlockId: BLOCKS.lava,
    rockBlockIds: [BLOCKS.stone],
    sampleSurfaceHeight: () => 90,  // acima deste recorte
    biomes: [{
      id: 'comum',
      test: () => true,
      profile: {
        tunnelScale: tunelEscala,
        tunnelWidth: tunelLargura,
        tunnelSquash: 0.8,
        chamberScale: 34,
        chamberThreshold: camaraLimiar,
        wall: BLOCKS.dirt,
        floor: BLOCKS.sand,
        lined: true
      }
    }]
  }).apply();

  // 3. Tirar um canto, só para enxergar por dentro.
  for (let x = LADO / 2; x < LADO; x++)
    for (let z = LADO / 2; z < LADO; z++)
      for (let y = 0; y < LADO; y++) ctx.clearBlock(x, y, z);
}, seed);

const malha = new ChunkGeometry(pedra.getData()).getData();
const cena = view3D({ target: [32, 28, 32], distance: 92, autoRotate: false });
cena.add(voxelMesh(malha.opaque));
cena.add(voxelMesh(malha.water, { transparent: true, opacity: 0.6 }));

const vazios = pedra.blocks.filter((id) => id === AIR).length - LADO * LADO * LADO / 4;
print('escavado:', (vazios / (LADO ** 3 * 0.75) * 100).toFixed(1) + '% do que está à vista');`,
      en: `const SIDE = 64;
const tunnelWidth = 0.26;     // higher, wider tunnels
const tunnelScale = 30;       // higher, longer curves
const chamberThreshold = 0.4; // lower, more chambers
const seed = 3;

const rock = voxelVolume(SIDE, (ctx) => {
  // 1. Fill with rock.
  for (let x = 0; x < SIDE; x++)
    for (let z = 0; z < SIDE; z++)
      for (let y = 0; y < SIDE; y++)
        ctx.setBlock(x, y, z, BLOCKS.stone);

  // 2. Dig.
  new CaveCarver(ctx, {
    seaLevel: 0,
    waterBlockId: BLOCKS.water,
    lavaBlockId: BLOCKS.lava,
    rockBlockIds: [BLOCKS.stone],
    sampleSurfaceHeight: () => 90,  // above this cutout
    biomes: [{
      id: 'plain',
      test: () => true,
      profile: {
        tunnelScale,
        tunnelWidth,
        tunnelSquash: 0.8,
        chamberScale: 34,
        chamberThreshold,
        wall: BLOCKS.dirt,
        floor: BLOCKS.sand,
        lined: true
      }
    }]
  }).apply();

  // 3. Remove one corner, only to see inside.
  for (let x = SIDE / 2; x < SIDE; x++)
    for (let z = SIDE / 2; z < SIDE; z++)
      for (let y = 0; y < SIDE; y++) ctx.clearBlock(x, y, z);
}, seed);

const mesh = new ChunkGeometry(rock.getData()).getData();
const scene = view3D({ target: [32, 28, 32], distance: 92, autoRotate: false });
scene.add(voxelMesh(mesh.opaque));
scene.add(voxelMesh(mesh.water, { transparent: true, opacity: 0.6 }));

const empty = rock.blocks.filter((id) => id === AIR).length - SIDE * SIDE * SIDE / 4;
print('dug out:', (empty / (SIDE ** 3 * 0.75) * 100).toFixed(1) + '% of what is in view');`
    }
  },
  when: {
    pt: 'Dentro de um gerador próprio, depois de preencher a rocha. Quem usa [createWorld](create-world) não precisa chamar esta classe: basta passar a opção `caves`. Para formas que não são cavernas, como ilhas flutuantes, use [customGenerator](custom-generator).',
    en: 'Inside a generator of your own, after filling in the rock. With [createWorld](create-world) there is no need to call this class: pass the `caves` option instead. For shapes that are not caves, such as floating islands, use [customGenerator](custom-generator).'
  },
  runsIn: { pt: 'Chunk worker, dentro de `generate`.', en: 'Chunk worker, inside `generate`.' },
  entry: "import { CaveCarver } from '@voxel/engine/chunk-worker';",
  sections: [
    {
      title: { pt: 'Construtor e métodos', en: 'Constructor and methods' },
      entries: [
        { name: 'new CaveCarver(ctx, options)', desc: { pt: '`ctx` é o contexto que o gerador recebe. Crie um por chunk.', en: '`ctx` is the context the generator receives. Create one per chunk.' } },
        { name: 'apply()', type: 'void', desc: { pt: 'Escava, reveste as paredes, coloca os geodos e decora. Chame uma vez por chunk.', en: 'Digs, lines the walls, places geodes and decorates. Call it once per chunk.' } },
        { name: 'biomeAt(x, y, z)', type: 'string', desc: { pt: 'O `id` do tipo de caverna naquele ponto.', en: 'The `id` of the kind of cave at that point.' } }
      ]
    },
    {
      title: { pt: 'Opções', en: 'Options' },
      entries: [
        { name: 'biomes', type: 'CaveBiomeConfig[]', required: true, desc: { pt: 'Os tipos de caverna, cada um com `id`, `test` e `profile`. Vale o primeiro em que `test` for verdadeiro, então deixe o mais geral por último.', en: 'The kinds of cave, each with `id`, `test` and `profile`. The first whose `test` is true wins, so keep the most general one last.' } },
        { name: 'rockBlockIds', type: 'number[]', required: true, desc: { pt: 'Os blocos que podem ser revestidos. Minérios fora da lista não são trocados por parede. A escavação remove qualquer bloco.', en: 'The blocks that can be lined. Ores left out of the list are not replaced by wall. Digging removes any block.' } },
        { name: 'sampleSurfaceHeight(ctx, x, z)', type: 'number', required: true, desc: { pt: 'A altura do terreno. Precisa ser a mesma conta que criou o relevo.', en: 'The terrain height. It has to be the same formula that made the terrain.' } },
        { name: 'seaLevel', type: 'number', required: true, desc: { pt: 'Nível do mar. Embaixo d’água, a caverna começa mais fundo, para o mar não vazar.', en: 'Sea level. Under water, caves start deeper, so the sea does not leak in.' } },
        { name: 'waterBlockId, lavaBlockId', type: 'number', required: true, desc: { pt: 'Os blocos dos lagos e da lava.', en: 'The blocks used for lakes and lava.' } },
        { name: 'entrance', type: 'CaveEntranceOptions', def: '{ threshold: 0.52 }', desc: { pt: 'Onde a caverna se abre para a superfície. Um `threshold` menor cria mais entradas.', en: 'Where caves open to the surface. A lower `threshold` makes more entrances.' } },
        { name: 'geodes', type: 'CaveGeodeOptions', desc: { pt: 'Esferas ocas de cristal, com casca, faixa e núcleo. Sem esta opção, não há geodos.', en: 'Hollow crystal spheres, with shell, band and core. Without this option there are no geodes.' } },
        { name: 'lavaSeaY(ctx, x, z, climate)', type: 'number', desc: { pt: 'Controla a altura da lava nos tipos com `floodsWithLava`. A lava começa 28 voxels abaixo do valor devolvido.', en: 'Controls the lava height in kinds with `floodsWithLava`. Lava starts 28 voxels below the returned value.' } },
        { name: 'isUnderSurfaceFeature(x, z)', type: 'boolean', desc: { pt: 'Marca colunas que nunca se abrem para o céu, como as de um vulcão.', en: 'Marks columns that never open to the sky, such as those of a volcano.' } },
        { name: 'chamberSize(ctx, x, z, base)', type: '{ rx, ry, rz }', desc: { pt: 'Muda o tamanho de cada câmara grande.', en: 'Changes the size of each large chamber.' } },
        { name: 'chamberLakeThreshold', type: 'number', def: '0.42', desc: { pt: 'Quanto menor, mais câmaras têm um lago no fundo.', en: 'The lower it is, the more chambers have a lake at the bottom.' } }
      ]
    },
    {
      title: { pt: 'Perfil de um tipo de caverna', en: 'Profile of a kind of cave' },
      intro: { pt: 'O campo `profile` de cada item de `biomes`.', en: 'The `profile` field of each item in `biomes`.' },
      entries: [
        { name: 'tunnelScale, tunnelWidth', type: 'number', required: true, desc: { pt: 'O comprimento das curvas, em voxels, e a largura dos túneis, em geral de 0,15 a 0,35.', en: 'The length of the curves, in voxels, and the width of the tunnels, usually from 0.15 to 0.35.' } },
        { name: 'tunnelSquash', type: 'number', required: true, desc: { pt: 'Proporção vertical. Abaixo de 1 os túneis ficam achatados, e acima ficam altos.', en: 'Vertical proportion. Below 1 tunnels are flat, above it they are tall.' } },
        { name: 'chamberScale, chamberThreshold', type: 'number', required: true, desc: { pt: 'O tamanho das câmaras arredondadas e o limiar delas. Um limiar menor cria mais câmaras.', en: 'The size of the rounded chambers and their threshold. A lower threshold makes more chambers.' } },
        { name: 'lined, wall, floor', desc: { pt: 'Com `lined: true`, as paredes e o chão recebem esses blocos. Com `false`, a rocha fica à mostra.', en: 'With `lined: true`, walls and floor take these blocks. With `false`, the rock stays exposed.' } },
        { name: 'blotchWallBlock, blotchFloorBlock', type: 'number', desc: { pt: 'Um segundo bloco, em manchas.', en: 'A second block, in patches.' } },
        { name: 'veinBlock, veinThreshold', type: 'number', def: '-0.6', desc: { pt: 'Veios na parede e no chão. O padrão é o do limiar: quanto menor, mais raros.', en: 'Veins in walls and floor. The default is the threshold: the lower it is, the rarer they are.' } },
        { name: 'looseFloorBlock, looseFloorThreshold', type: 'number', def: '0.7', desc: { pt: 'Entulho no chão, só quando `lined` é `false`. O padrão é o do limiar.', en: 'Rubble on the floor, only when `lined` is `false`. The default is the threshold.' } },
        { name: 'floodsWithLava, allowsGeodes', type: 'boolean', def: 'false', desc: { pt: 'Permitem lava e geodos neste tipo de caverna.', en: 'Allow lava and geodes in this kind of cave.' } },
        { name: 'decorate(h, x, y, z, info)', desc: { pt: 'Chamada em cada vazio encostado no chão, no teto ou na água. `info.roll` é um sorteio de 0 a 1 que não muda para o mesmo lugar.', en: 'Called for each empty cell touching floor, ceiling or water. `info.roll` is a 0 to 1 draw that never changes for the same place.' } },
        { name: 'decorateStructure(h, x, y, z, roll)', desc: { pt: 'Para peças grandes e raras, que podem cruzar a borda do chunk.', en: 'For large, rare pieces that may cross the chunk border.' } }
      ]
    }
  ],
  cautions: [
    {
      pt: '**Ravinas, câmaras grandes e poços têm altura fixa no código.** As ravinas têm o topo entre 54 e 83, e o centro das câmaras fica de -113 a 36. Em um mundo com outra faixa vertical, eles podem não aparecer.',
      en: '**Ravines, large chambers and shafts have heights fixed in the code.** Ravine tops lie between 54 and 83, and chamber centres from -113 to 36. In a world with another vertical range, they may not show up.'
    },
    {
      pt: '**As medidas são em voxels, não em blocos.** Com `voxelsPerBlock` maior que 1, aumente as escalas na mesma proporção.',
      en: '**Measures are in voxels, not blocks.** With `voxelsPerBlock` above 1, raise the scales in the same proportion.'
    },
    {
      pt: '**Use só coordenadas para decidir algo.** `Math.random` em `decorate` faz a decoração mudar toda vez que o chunk é gerado de novo.',
      en: '**Decide things from coordinates only.** `Math.random` inside `decorate` makes decoration change every time the chunk is generated again.'
    }
  ],
  related: ['create-world', 'world-generator', 'surface-and-ores', 'custom-generator'],
  source: 'engine/world/generation/caves.ts'
};
