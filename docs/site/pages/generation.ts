import type { ModulePage } from '../types';
import { api, code, e, t, table } from '../write';

const CHUNK_WORKER = t('Chunk worker.', 'Chunk worker.');
const from = (names: string) => `import { ${names} } from '@voxel/engine/chunk-worker';`;

export const GENERATION: ModulePage[] = [
  {
    id: 'run-chunk-worker',
    lead: t('Transforma um worker em uma fábrica de chunks: recebe um pedido, chama o seu gerador e devolve os voxels, a luz e a malha.', 'Turns a worker into a chunk factory: it takes a request, calls your generator and returns the voxels, the light and the mesh.'),
    demo: {
      hint: t('Um pedido a um chunk worker de verdade. O chunk volta pronto para desenhar.', 'One request to a real chunk worker. The chunk comes back ready to draw.'),
      code: code(`
const lado = 32;
const worker = chunkWorker();  // «o mesmo que new Worker(...) do seu arquivo|the same as new Worker(...) on your file»
const cena = view3D({ target: [16, 16, 16], distance: 52 });

worker.onmessage = ({ data }) => {
  cena.add(voxelMesh(data.opaque));

  const solidos = data.chunkData.blocks.filter((id) => id !== AIR).length;
  print('«tempo|time»:', (performance.now() - inicio).toFixed(1), 'ms');
  print('«voxels sólidos|solid voxels»:', solidos);
  print('«triângulos|triangles»:', data.opaque.vertices.length / 3);
};

const inicio = performance.now();
worker.postMessage({
  chunkKey: '0,0,0',
  size: lado, height: lado,
  startX: 0, endX: lado,
  startY: 0, endY: lado,
  startZ: 0, endZ: lado,
  worldParams: {
    seed: 7,
    worldType: 'docs-arcos',  // «id do gerador|generator id»
    terrain: { scale: 46, magnitude: 8, offset: 6, octaves: 4, persistence: 0.5 }
  },
  neighbourBorderBlocks: {},
  buildMesh: true
});`)
    },
    when: t('No arquivo do chunk worker, uma única vez. Você não envia pedidos à mão: o [mundo](procedural-world) faz isso. A demonstração mostra o que passa entre os dois.', 'In the chunk worker file, exactly once. You do not send requests by hand: the [world](procedural-world) does that. The demo shows what goes between the two.'),
    runsIn: CHUNK_WORKER,
    entry: from('runChunkWorker'),
    sections: [
      { title: t('Exemplo de arquivo', 'Example file'), code: [{ label: 'chunk.worker.ts', file: 'start/chunk.worker.ts' }] },
      api('Opção', 'Option', [
        e('setup', '() => void', '', 'Roda uma vez, antes do primeiro pedido. Registre aqui os blocos e os geradores.', 'Runs once, before the first request. Register the blocks and generators here.')
      ]),
      api('O que volta de cada pedido', 'What comes back from each request', [
        e('chunkData', 'ChunkDataResult', '', 'Os voxels e o nível de fluido de cada um.', 'The voxels and the fluid level of each.'),
        e('opaque, water', 'GeometryData', '', 'As malhas do terreno e dos líquidos, em listas prontas para o Three.js.', 'The meshes of the terrain and of the liquids, in lists ready for Three.js.'),
        e('light', 'Uint8Array', '', 'A luz do chunk, com a do céu nos 4 bits altos e a das lâmpadas nos 4 baixos.', 'The chunk light, with sky light in the high 4 bits and lamp light in the low 4.'),
        e('borders', 'ChunkBorders', '', 'As seis faces, para esconder o que encosta no chunk vizinho.', 'The six faces, to hide what touches the neighbouring chunk.'),
        e('bricks, lights, compactBlocks', '', '', 'Só no [raymarch](mesh-or-raymarch), no lugar da malha.', 'Only in [raymarch](mesh-or-raymarch), instead of the mesh.')
      ])
    ],
    cautions: [
      t('**Há vários workers, e cada um tem o seu registro.** Uma variável global do seu gerador existe uma vez em cada um, com valores próprios.', '**There are several workers, each with its own registry.** A global variable in your generator exists once in each, with its own value.'),
      t('**Para esperar algo antes de gerar**, como um arquivo da rede, escreva `prepare` no [gerador](world-generator). Ver [Carregamento assíncrono](async-voxels).', '**To wait for something before generating**, such as a file from the network, write `prepare` on the [generator](world-generator). See [Asynchronous loading](async-voxels).')
    ],
    related: ['world-generator', 'chunk-data', 'chunk-geometry', 'procedural-world'],
    source: 'engine/runtime/ChunkRuntime.ts'
  },
  {
    id: 'chunk-data',
    lead: t('Um chunk em memória: os números dos blocos em uma lista só, e os métodos para ler e escrever neles.', 'A chunk in memory: the block numbers in a single list, and the methods to read and write them.'),
    demo: {
      hint: t('O chunk é escavado camada por camada, de cima para baixo.', 'The chunk is dug layer by layer, from the top down.'),
      code: code(`
const lado = 16;
const cores = [BLOCKS.stone, BLOCKS.basalt, BLOCKS.dirt, BLOCKS.sand, BLOCKS.grass];

const chunk = voxelVolume(lado, (ctx) => {
  for (let x = 0; x < lado; x++)
    for (let y = 0; y < lado; y++)
      for (let z = 0; z < lado; z++) ctx.setBlock(x, y, z, cores[Math.floor(y / lado * 5)]);
});

const cena = view3D({ target: [8, 8, 8], distance: 27 });
const desenhar = () => {
  cena.clear();
  cena.add(voxelMesh(new ChunkGeometry(chunk.getData()).getData().opaque));
};

for (let y = lado - 1; y > 0; y--) {
  desenhar();
  const cheios = chunk.blocks.filter((id) => id !== AIR).length;
  hud('«camada|layer» ' + y + ' · ' + cheios + ' / ' + chunk.blocks.length + ' voxels');
  await sleep(350);

  for (let x = 2; x < lado - 2; x++)
    for (let z = 2; z < lado - 2; z++) chunk.clearBlock(x, y, z);
}
desenhar();`)
    },
    when: t('Todo gerador recebe um: é o `ctx` de `generate(ctx)`. Para mexer no mundo já gerado, use os métodos de [Leitura e edição](read-and-edit).', 'Every generator receives one: it is the `ctx` of `generate(ctx)`. To change the generated world, use the methods in [Reading and editing](read-and-edit).'),
    runsIn: t('Chunk worker. A classe é interna: ela chega ao seu código como `ChunkContext`, o tipo público.', 'Chunk worker. The class is internal: it reaches your code as `ChunkContext`, the public type.'),
    entry: "import type { ChunkContext } from '@voxel/engine/chunk-worker';",
    sections: [
      api('Métodos', 'Methods', [
        e('setBlock(x, y, z, id)', 'void', '', 'Escreve um voxel. A posição é a do mundo. Fora do chunk, não faz nada.', 'Writes a voxel. The position is in the world. Outside the chunk, it does nothing.'),
        e('getBlock(x, y, z)', 'number', '', 'Lê um voxel. Fora do chunk, devolve -1.', 'Reads a voxel. Outside the chunk, returns -1.'),
        e('clearBlock(x, y, z)', 'void', '', 'Esvazia um voxel.', 'Empties a voxel.'),
        e('octaveBaseNoise(x, z, scale, octaves)', 'number', '', 'Ruído de -1 a 1 para o relevo. Ver [RNG e ruído](rng).', 'Noise from -1 to 1 for terrain. See [RNG and noise](rng).')
      ]),
      api('Propriedades', 'Properties', [
        e('startX, endX, startY, endY, startZ, endZ', 'number', '', 'Os limites do chunk no mundo. O fim não entra.', 'The chunk limits in the world. The end is not included.'),
        e('size', 'number', '', 'Voxels por lado.', 'Voxels per side.'),
        e('voxelsPerBlock', 'number', '1', 'A [escala](units) do mundo.', 'The world [scale](units).'),
        e('blocks', 'Int16Array', '', 'Os voxels, na ordem Y, Z, X. O índice é `(y * size + z) * size + x`, com posições a partir do início do chunk.', 'The voxels, in Y, Z, X order. The index is `(y * size + z) * size + x`, with positions counted from the chunk start.'),
        e('waterLevels', 'Uint8Array', '', 'O nível de fluido de cada voxel, de 0 a 255.', 'The fluid level of each voxel, from 0 to 255.'),
        e('worldParams', 'WorldParams', '', 'A seed e os parâmetros do relevo.', 'The seed and the terrain parameters.'),
        e('simplex', 'SimplexNoise', '', 'O ruído do Three.js, já com a seed do mundo.', 'The Three.js noise, already seeded with the world seed.')
      ])
    ],
    cautions: [
      t('**Escrever direto em `blocks` não ajusta a água.** `setBlock` também preenche `waterLevels`. Se usar a lista, preencha as duas.', '**Writing straight to `blocks` does not set the water.** `setBlock` also fills `waterLevels`. If you use the list, fill both.')
    ],
    related: ['world-generator', 'chunk-geometry', 'run-chunk-worker', 'read-and-edit'],
    source: 'engine/chunk/ChunkData.ts'
  },
  {
    id: 'chunk-geometry',
    lead: t('Transforma os voxels de um chunk em triângulos. Desenha só as faces à vista e junta as vizinhas iguais.', 'Turns the voxels of a chunk into triangles. It draws only visible faces and merges equal neighbours.'),
    demo: {
      hint: t('O mesmo chunk, com as faces juntadas e com uma face por voxel.', 'The same chunk, with merged faces and with one face per voxel.'),
      code: code(`
const lado = 24;
const chunk = voxelVolume(lado, (ctx) => {
  for (let x = 0; x < lado; x++)
    for (let z = 0; z < lado; z++) {
      const altura = 5 + (ctx.octaveBaseNoise(x, z, 0.8, 2) + 1) * 5;
      for (let y = 0; y < altura; y++) ctx.setBlock(x, y, z, y > 9 ? BLOCKS.snow : BLOCKS.grass);
    }
});

const cena = view3D({ target: [12, 5, 12], distance: 36 });

const mostrar = (juntar) => {
  //                               «voxels, vizinhos, luz, luz e água dos vizinhos, juntar|voxels, neighbours, light, neighbour light and water, merge»
  const { opaque } = new ChunkGeometry(chunk.getData(), {}, undefined, {}, {}, juntar).getData();
  cena.clear();
  cena.add(voxelMesh(opaque));
  cena.add(voxelMesh({ ...opaque, colors: new Float32Array(opaque.colors.length) }, { wireframe: true }));
  hud((juntar ? '«juntando|merging»: ' : '«sem juntar|not merging»: ') + opaque.vertices.length / 3 + ' «triângulos|triangles»');
};

mostrar(true);
buttons({
  '«Juntar faces|Merge faces»': () => mostrar(true),
  '«Uma por voxel|One per voxel»': () => mostrar(false)
});`)
    },
    when: t('No mundo, isto já acontece sozinho, e a opção `greedyMeshing` das [opções do mundo](world-options) desliga a junção. Use a classe direto para mostrar um volume em uma cena sua.', 'In the world this already happens by itself, and the `greedyMeshing` option in [world options](world-options) turns merging off. Use the class directly to show a volume in a scene of yours.'),
    runsIn: t('Página ou worker. É um módulo interno, sem exportação pública: importe pelo arquivo.', 'Page or worker. It is an internal module, with no public export: import it by file.'),
    entry: "import ChunkGeometry from '../engine/chunk/ChunkGeometry';",
    sections: [
      api('new ChunkGeometry(…)', 'new ChunkGeometry(…)', [
        e('chunkData', 'ChunkDataResult', '!', 'O resultado de `getData()` de um [ChunkData](chunk-data).', 'The result of `getData()` of a [ChunkData](chunk-data).'),
        e('neighbourBorderBlocks', 'ChunkBorders', '{}', 'As bordas dos chunks vizinhos. Sem elas, as faces da borda são desenhadas.', 'The borders of the neighbouring chunks. Without them, faces on the border are drawn.'),
        e('light', 'Uint8Array', '', 'A [luz](voxel-light) de cada voxel. Sem ela, tudo fica como a céu aberto.', 'The [light](voxel-light) of each voxel. Without it, everything looks as if under open sky.'),
        e('neighbourBorderLight, neighbourBorderWaterLevels', '', '{}', 'Luz e água das bordas vizinhas.', 'Light and water of the neighbouring borders.'),
        e('greedyMeshing', 'boolean', 'true', 'Junta faces iguais.', 'Merges equal faces.')
      ]),
      api('O que getData() devolve', 'What getData() returns', [
        e('opaque, water', 'GeometryData', '', 'Duas malhas. A segunda tem todos os fluidos.', 'Two meshes. The second has every fluid.'),
        e('positions, normals, colors', 'Float32Array', '', '3 valores por vértice. As posições são as do mundo.', '3 values per vertex. Positions are in the world.'),
        e('ao', 'Float32Array', '', 'O escurecimento dos cantos, de 0 a 1.', 'The darkening of corners, from 0 to 1.'),
        e('light', 'Float32Array', '', 'Luz do céu e das lâmpadas, 2 valores por vértice.', 'Sky and lamp light, 2 values per vertex.'),
        e('uvs', 'Float32Array', '', 'Não é textura: guarda a luz própria e o tipo de superfície.', 'Not a texture: it holds the emitted light and the surface type.'),
        e('vertices', 'Uint32Array', '', 'Os índices dos triângulos.', 'The triangle indices.')
      ])
    ],
    cautions: [
      t('**A luz também impede a junção.** Duas faces iguais com luz diferente ficam separadas. Um lugar cheio de lâmpadas tem mais triângulos.', '**Light also prevents merging.** Two equal faces with different light stay apart. A place full of lamps has more triangles.')
    ],
    related: ['chunk-data', 'mesh-or-raymarch', 'voxel-light', 'tune'],
    source: 'engine/chunk/ChunkGeometry.ts'
  },
  {
    id: 'choose-generator',
    lead: t('Há quatro formas de criar terreno, da mais pronta à mais livre. Esta página ajuda a escolher.', 'There are four ways to create terrain, from the most ready-made to the freest. This page helps you choose.'),
    demo: {
      hint: t('Uma amostra de cada forma. Da esquerda para a direita: `createWorld`, camadas à mão, `customGenerator` e `generate` puro.', 'A sample of each way. From left to right: `createWorld`, layers by hand, `customGenerator` and plain `generate`.'),
      code: code(`
const lado = 24;
const cena = view3D({ distance: 62, autoRotate: false });
cena.camera.position.set(0, 44, 92);

// «1. createWorld: descreva o relevo e os blocos.|1. createWorld: describe the terrain and the blocks.»
const pronto = createWorld({
  id: '1',
  terrain: [baseTerrain({ height: 26 }), hills({ height: 9, scale: 0.5 })],
  biomes: { rules: [{ id: 'campo', test: () => true }] },
  layers: { campo: { top: { blockId: BLOCKS.grass, depth: 1 }, stoneBlockId: BLOCKS.stone } }
});

// «2. As mesmas peças, na ordem que você quiser.|2. The same pieces, in the order you want.»
const montado = {
  id: '2',
  generate(ctx) {
    for (let x = ctx.startX; x < ctx.endX; x++)
      for (let z = ctx.startZ; z < ctx.endZ; z++) {
        const altura = Math.floor(sampleHeight(ctx, x, z, { height: 30, mountains: false }) / 3) * 3;
        applySurfaceLayers(ctx, x, z, altura, { top: { blockId: BLOCKS.sand, depth: 1 }, stoneBlockId: BLOCKS.dirt });
      }
  }
};

// «3. customGenerator: um ponto por vez, com vãos e ilhas.|3. customGenerator: one point at a time, with gaps and islands.»
const livre = customGenerator({
  id: '3',
  sample: ({ x, y, z, ctx }) => ({
    density: ctx.simplex.noise3d(x / 9, y / 7, z / 9) - 0.15,
    material: BLOCKS.snow
  })
});

// «4. generate puro: qualquer coisa.|4. Plain generate: anything.»
const puro = {
  id: '4',
  generate(ctx) {
    for (let x = 0; x < lado; x += 6)
      for (let z = 0; z < lado; z += 6)
        for (let y = 0; y < 4 + ((x * 7 + z * 3) % 16); y++)
          for (let i = 0; i < 16; i++) ctx.setBlock(x + i % 4, y, z + (i >> 2), BLOCKS.stone);
  }
};

[pronto, montado, livre, puro].forEach((gerador, i) => {
  const amostra = voxelObject(lado, (ctx) => gerador.generate(ctx));
  amostra.position.x = (i - 1.5) * 29;
  cena.add(amostra);
});`)
    },
    sections: [
      table('Qual usar', 'Which one to use', [t('Você quer', 'You want'), t('Use'), t('Custo', 'Cost')], [
        [t('Terreno com montanhas, biomas, minérios e cavernas', 'Terrain with mountains, biomes, ores and caves'), t('[createWorld](create-world)'), t('Baixo: uma altura por coluna', 'Low: one height per column')],
        [t('O mesmo, com uma regra que as opções não cobrem', 'The same, with a rule the options do not cover'), t('As peças soltas: `sampleHeight`, [classifyBiome](biomes), [applySurfaceLayers](surface-and-ores)', 'The separate pieces: `sampleHeight`, [classifyBiome](biomes), [applySurfaceLayers](surface-and-ores)'), t('Baixo', 'Low')],
        [t('Ilhas no ar, arcos, planetas, formas matemáticas', 'Floating islands, arches, planets, mathematical shapes'), t('[customGenerator](custom-generator)'), t('Alto: uma conta por voxel', 'High: one computation per voxel')],
        [t('Dados seus, como um [relevo real](real-places) ou um [lidar](lidar)', 'Your own data, such as [real terrain](real-places) or [lidar](lidar)'), t('[volumeGenerator](volume-generator)'), t('Baixo: copia os voxels prontos', 'Low: copies ready voxels')],
        [t('Voxels que vêm da rede', 'Voxels that come from the network'), t('[Carregamento assíncrono](async-voxels)', '[Asynchronous loading](async-voxels)'), t('Depende da rede', 'Depends on the network')]
      ]),
      { title: t('Onde ligar', 'Where to connect it'), intro: t('Todas devolvem ou são um gerador. Registre com `worldGeneratorRegistry.register(gerador)`, no `setup` dos dois workers, e aponte para o `id` dele em uma [dimensão](dimension-registry). O id `default` já é usado pela dimensão padrão.', 'All of them return or are a generator. Register it with `worldGeneratorRegistry.register(generator)`, in the `setup` of both workers, and point to its `id` in a [dimension](dimension-registry). The id `default` is already used by the default dimension.'), code: [{ label: 'world.ts', file: 'world.ts' }] }
    ],
    related: ['create-world', 'custom-generator', 'world-generator', 'async-voxels']
  },
  {
    id: 'world-generator',
    lead: t('O gerador: um objeto com um `id` e uma função `generate`, que preenche os voxels de um chunk.', 'The generator: an object with an `id` and a `generate` function, which fills in the voxels of a chunk.'),
    demo: {
      hint: t('Uma função curta e o chunk que ela cria. Mude a fórmula da altura.', 'A short function and the chunk it creates. Change the height formula.'),
      code: code(`
const gerador = {
  id: '«ondas|waves»',
  generate(ctx) {
    for (let x = ctx.startX; x < ctx.endX; x++) {
      for (let z = ctx.startZ; z < ctx.endZ; z++) {

        const altura = 14 + Math.sin(x / 5) * 5 + Math.cos(z / 6) * 5;

        for (let y = ctx.startY; y < ctx.endY; y++) {
          if (y < altura - 1) ctx.setBlock(x, y, z, BLOCKS.stone);
          else if (y < altura) ctx.setBlock(x, y, z, BLOCKS.grass);
          else if (y < 13) ctx.setBlock(x, y, z, BLOCKS.water);
        }
      }
    }
  }
};

const cena = view3D({ distance: 62 });
cena.add(voxelObject(40, (ctx) => gerador.generate(ctx)));`)
    },
    when: t('Para dados seus e para regras simples. Para terreno natural, [createWorld](create-world) já faz quase tudo. Ver [Escolher um gerador](choose-generator).', 'For data of your own and for simple rules. For natural terrain, [createWorld](create-world) already does almost everything. See [Choosing a generator](choose-generator).'),
    runsIn: t('`generate` roda no chunk worker. Registre o gerador no `setup` dos dois workers.', '`generate` runs in the chunk worker. Register the generator in the `setup` of both workers.'),
    entry: from('worldGeneratorRegistry, type WorldGenerator, type ChunkContext'),
    sections: [
      api('WorldGenerator', 'WorldGenerator', [
        e('id', 'string', '!', 'O nome. É ele que a [dimensão](dimension-registry) usa em `generatorId`. Maiúsculas não importam.', 'The name. It is what the [dimension](dimension-registry) uses in `generatorId`. Case does not matter.'),
        e('generate(ctx)', 'void', '!', 'Chamada uma vez por chunk. `ctx` é descrito em [ChunkData](chunk-data).', 'Called once per chunk. `ctx` is described in [ChunkData](chunk-data).'),
        e('prepare(area, signal)', 'void | Promise', '', 'Busca o que falta antes de `generate`, que espera a promessa. `area` traz os limites do chunk. `signal` avisa que ninguém mais o quer. Um erro deixa o chunk vazio e vira o evento `chunk:error`.', 'Fetches what is missing before `generate`, which waits for the promise. `area` carries the chunk limits. `signal` tells you nobody wants it any more. An error leaves the chunk empty and becomes the `chunk:error` event.')
      ]),
      api('Dados de fora', 'Outside data', [
        e('generatorData(name)', 'T | undefined', '', 'O último dado entregue com este nome por `world.setGeneratorData` ou `engine.setGeneratorData`.', 'The last data delivered under this name by `world.setGeneratorData` or `engine.setGeneratorData`.')
      ]),
      api('worldGeneratorRegistry', 'worldGeneratorRegistry', [
        e('register(generator)', 'void', '', 'Registra. Um `id` repetido troca o anterior.', 'Registers it. A repeated `id` replaces the previous one.'),
        e('get(id)', 'WorldGenerator | undefined', '', 'Procura pelo id.', 'Looks it up by id.'),
        e('has(id)', 'boolean', '', 'Se existe.', 'Whether it exists.'),
        e('getAll()', 'WorldGenerator[]', '', 'Todos os desta thread.', 'All of them on this thread.')
      ])
    ],
    cautions: [
      t('**A mesma posição tem que dar sempre o mesmo voxel.** Um chunk é gerado de novo quando a câmera volta. Troque `Math.random` por [cellHash2](rng).', '**The same position must always give the same voxel.** A chunk is generated again when the camera returns. Replace `Math.random` with [cellHash2](rng).'),
      t('**Um chunk não enxerga o vizinho.** `getBlock` fora dos limites devolve -1. Para uma árvore que passa da borda, cada chunk calcula as árvores em volta e desenha a parte que lhe cabe.', '**A chunk cannot see its neighbour.** `getBlock` outside the limits returns -1. For a tree that crosses the border, each chunk computes the trees around it and draws its own part.'),
      t('**Um `id` que ninguém registrou usa o primeiro gerador registrado.** Se não houver nenhum, o chunk fica vazio.', '**An `id` nobody registered uses the first registered generator.** If there is none, the chunk stays empty.')
    ],
    related: ['choose-generator', 'chunk-data', 'rng', 'run-chunk-worker'],
    source: 'engine/world/WorldGenerator.ts'
  },
  {
    id: 'create-world',
    lead: t('Junta relevo, água, biomas, camadas de solo, minérios e cavernas em um gerador pronto. Você só descreve.', 'Combines terrain, water, biomes, soil layers, ores and caves into a ready generator. You only describe it.'),
    demo: {
      hint: t('Um recorte de 64 voxels. Mude a altura das montanhas ou a seed.', 'A 64-voxel cutout. Change the height of the mountains or the seed.'),
      code: code(`
const seed = 4;

const gerador = createWorld({
  id: '«meu-mundo|my-world»',

  terrain: [
    baseTerrain({ height: 60, continent: { scale: 1.6 } }),
    mountains({ height: 36, threshold: 0, ridge: { scales: [60, 30] } }),
    hills({ height: 3, scale: 0.4 })
  ],

  // «A primeira regra verdadeira vale.|The first true rule wins.»
  biomes: { rules: [
    { id: '«neve|snow»', test: ({ elevation }) => elevation > 32 },
    { id: '«campo|plains»', test: () => true }
  ] },

  layers: {
    '«neve|snow»': { top: { blockId: BLOCKS.snow, depth: 2 }, stoneBlockId: BLOCKS.stone },
    '«campo|plains»': {
      top: { blockId: BLOCKS.grass, depth: 1 },
      fill: { blockId: BLOCKS.dirt, depth: 4 },
      stoneBlockId: BLOCKS.stone
    }
  },

  ores: [{ blockId: BLOCKS.glowstone, threshold: 0.75 }]
});

const cena = view3D({ distance: 98 });
cena.add(voxelObject(64, (ctx) => gerador.generate(ctx), { seed }));`)
    },
    when: t('Para um mundo natural, em que cada coluna tem uma altura. Para vãos, arcos e ilhas, use [customGenerator](custom-generator).', 'For a natural world, where each column has one height. For gaps, arches and islands, use [customGenerator](custom-generator).'),
    runsIn: t('Chunk worker. O resultado é um [WorldGenerator](world-generator), que precisa ser registrado.', 'Chunk worker. The result is a [WorldGenerator](world-generator), which has to be registered.'),
    entry: from('createWorld, baseTerrain, mountains, hills, worldGeneratorRegistry'),
    sections: [
      {
        title: t('O mínimo', 'The minimum'),
        intro: t('Só `id` e `layers` são obrigatórios. Este é o mundo do [guia inicial](first-world), com relevo, água e cavernas.', 'Only `id` and `layers` are required. This is the world of the [starting guide](first-world), with terrain, water and caves.'),
        code: [{ label: 'content.ts', file: 'start/content.ts' }]
      },
      api('Opções', 'Options', [
        e('id', 'string', '!', 'O nome do gerador.', 'The generator name.'),
        e('terrain', 'TerrainLayer[]', '', 'O relevo, em [camadas](terrain-layers) aplicadas na ordem. Sem ele, há planícies, morros e montanhas em torno de y = 40.', 'The terrain, in [layers](terrain-layers) applied in order. Without it, there are plains, hills and mountains around y = 40.'),
        e('overrides', 'TerrainOverride[]', '[]', '[Regiões](regions) com outro relevo.', '[Regions](regions) with another terrain.'),
        e('biomes', '{ rules, temperature?, moisture? }', '', 'As regras dos [biomas](biomes). Obrigatório quando `layers` é por bioma.', 'The [biome](biomes) rules. Required when `layers` is per biome.'),
        e('layers', 'SurfaceLayerConfig | Record<string, SurfaceLayerConfig>', '!', 'Os blocos da [superfície](surface-and-ores): um conjunto para o mundo todo, ou um por bioma, com o `id` do bioma como chave.', 'The [surface](surface-and-ores) blocks: one set for the whole world, or one per biome, with the biome `id` as the key.'),
        e('water', '{ blockId, level }', '', 'Enche de água as colunas mais baixas que `level`, até essa altura.', 'Fills the columns lower than `level` with water, up to that height.'),
        e('ores', 'OreRule[]', '[]', 'Os [minérios](surface-and-ores).', 'The [ores](surface-and-ores).'),
        e('oreMinDepth', 'number', '8', 'A partir de quantos voxels abaixo do chão eles aparecem.', 'How many voxels below the ground they start.'),
        e('caves', 'true | Partial<CaveCarverOptions>', '', '`true` escava túneis, salões e entradas na rocha nua. Com um objeto, o que faltar nas opções do [CaveCarver](cave-carver) vem de `water`, `layers` e do relevo.', '`true` digs tunnels, chambers and entrances in bare rock. With an object, whatever is missing from the [CaveCarver](cave-carver) options comes from `water`, `layers` and the terrain.')
      ])
    ],
    cautions: [
      t('**Um bioma sem entrada em `layers` fica vazio.** Não há rocha padrão, e o mundo ganha um buraco ali.', '**A biome with no entry in `layers` stays empty.** There is no default rock, and the world gets a hole there.'),
      t('**As medidas são em voxels.** Com `voxelsPerBlock` maior que 1, multiplique as alturas e as escalas.', '**Measures are in voxels.** With `voxelsPerBlock` above 1, multiply heights and scales.')
    ],
    related: ['terrain-layers', 'biomes', 'surface-and-ores', 'regions', 'cave-carver'],
    source: 'engine/world/generation/terrain.ts'
  },
  {
    id: 'terrain-layers',
    lead: t('O relevo em partes. Cada camada recebe a altura calculada até ali e a modifica.', 'The terrain in parts. Each layer receives the height computed so far and changes it.'),
    demo: {
      hint: t('O mesmo recorte com uma, duas e três camadas. Escolha com os botões.', 'The same cutout with one, two and three layers. Choose with the buttons.'),
      code: code(`
const camadas = [
  baseTerrain({ height: 60, continent: { scale: 1.6 } }),
  mountains({ height: 34, threshold: 0, ridge: { scales: [50, 22] } }),
  hills({ height: 5, scale: 0.25 })
];
const cores = [BLOCKS.stone, BLOCKS.sand, BLOCKS.grass];

const cena = view3D({ distance: 96 });

const mostrar = (quantas) => {
  cena.clear();
  cena.add(voxelObject(64, (ctx) => {
    for (let x = 0; x < 64; x++)
      for (let z = 0; z < 64; z++)
        // «A cor mostra qual camada levantou aquele voxel.|The colour shows which layer raised that voxel.»
        for (let n = quantas; n >= 1; n--) {
          const { height } = composeTerrain(ctx, x, z, camadas.slice(0, n));
          for (let y = 0; y <= height; y++) ctx.setBlock(x, y, z, cores[n - 1]);
        }
  }, { seed: 4 }));
};

mostrar(3);
buttons({
  'baseTerrain': () => mostrar(1),
  '+ mountains': () => mostrar(2),
  '+ hills': () => mostrar(3)
});`)
    },
    when: t('Na opção `terrain` de [createWorld](create-world), ou em um gerador seu, com `composeTerrain`.', 'In the `terrain` option of [createWorld](create-world), or in a generator of yours, with `composeTerrain`.'),
    runsIn: CHUNK_WORKER,
    entry: from('baseTerrain, mountains, hills, flatTerrain, composeTerrain'),
    sections: [
      api('baseTerrain', 'baseTerrain', [
        e('height', 'number', '!', 'A altura útil do mundo. A camada devolve cerca de um terço dela, para mais ou para menos.', 'The usable world height. The layer returns about a third of it, more or less.'),
        e('base, spread', 'number', '0.32, 0.48', 'A altura média e a variação, como fração de `height`.', 'The average height and the variation, as a fraction of `height`.'),
        e('continent', '{ scale, octaves }', '{ 5, 4 }', 'A forma larga. Uma escala maior dá continentes maiores.', 'The broad shape. A higher scale gives larger continents.'),
        e('detail', '{ scale, octaves, offset, weight }', '{ 0.6, 3, 500, 0.2 }', 'A variação menor, por cima.', 'The smaller variation on top.')
      ], t('A primeira camada: terras altas e baixas.', 'The first layer: high and low land.')),
      api('mountains', 'mountains', [
        e('height', 'number', '56', 'Quanto a montanha sobe quando a base é bem alta.', 'How much the mountain rises when the base is quite high.'),
        e('threshold', 'number', '0.18', 'Só levanta onde a base passa deste valor, de -1 a 1. Menor, mais montanhas.', 'Only raises where the base is above this value, from -1 to 1. Lower, more mountains.'),
        e('minHeight', 'number', '', 'Só levanta acima desta altura, para manter as praias planas.', 'Only raises above this height, to keep beaches flat.'),
        e('ridge', 'RidgeNoiseOptions', '', 'O desenho das cristas. Ver `ridgeNoise2D` em [RNG e ruído](rng).', 'The shape of the ridges. See `ridgeNoise2D` in [RNG and noise](rng).'),
        e('elevationRange, elevationCap, liftExponent', 'number', '0.5, 1.5, 1.3', 'Ajuste fino da subida: em quanto espaço ela acontece, até onde vai e o quanto é íngreme.', 'Fine tuning of the rise: how much room it takes, how far it goes and how steep it is.')
      ], t('Cristas afiadas nas partes altas. Precisa de uma `baseTerrain` antes.', 'Sharp ridges in the high parts. It needs a `baseTerrain` before it.')),
      api('hills e flatTerrain', 'hills and flatTerrain', [
        e('hills({ height, scale, octaves, offset })', '', '{ 12, 1.2, 3, 9000 }', 'Morros suaves em toda parte. `height` é quanto sobem e descem.', 'Gentle hills everywhere. `height` is how far they go up and down.'),
        e('flatTerrain({ height })', '', '', 'Troca tudo por uma altura fixa. Útil dentro de uma [região](regions).', 'Replaces everything with a fixed height. Useful inside a [region](regions).')
      ]),
      api('Fazer uma camada sua', 'Making your own layer', [
        e('apply(ctx, x, z, sample)', 'void', '!', 'Chamada em cada coluna. Mude `sample.height`, a altura até ali. `sample.raw` é o valor da base, de -1 a 1.', 'Called for each column. Change `sample.height`, the height so far. `sample.raw` is the base value, from -1 to 1.'),
        e('composeTerrain(ctx, x, z, layers)', '{ height, raw }', '', 'Roda as camadas em uma coluna.', 'Runs the layers on one column.'),
        e('sampleHeight(ctx, x, z, options)', 'number', '', 'Base e montanhas em uma função só, sem camadas.', 'Base and mountains in a single function, without layers.')
      ], t('Um objeto com o método `apply`. Um degrau de 4 em 4, por exemplo, é `{ apply: (c, x, z, s) => { s.height -= s.height % 4; } }`.', 'An object with the `apply` method. Steps of 4, for example, are `{ apply: (c, x, z, s) => { s.height -= s.height % 4; } }`.'))
    ],
    cautions: [
      t('**As escalas de `baseTerrain` e `hills` multiplicam a escala do mundo**, que é de 64 voxels. Uma escala 5 dá ondas de uns 320 voxels.', '**The scales of `baseTerrain` and `hills` multiply the world scale**, which is 64 voxels. A scale of 5 gives waves of about 320 voxels.')
    ],
    related: ['create-world', 'regions', 'rng', 'surface-and-ores'],
    source: 'engine/world/generation/terrainLayers.ts'
  },
  {
    id: 'regions',
    lead: t('Um retângulo do mapa com relevo próprio, como um platô para uma cidade no meio das montanhas.', 'A rectangle of the map with its own terrain, such as a plateau for a town among the mountains.'),
    demo: {
      hint: t('Um platô entre morros. Mude os cantos ou a altura.', 'A plateau among hills. Change the corners or the height.'),
      code: code(`
const relevo = [
  baseTerrain({ height: 50, continent: { scale: 1.2 } }),
  hills({ height: 9, scale: 0.4 })
];

const plato = region({
  from: [18, 0, 18],   // «um canto; o Y não conta|one corner; Y does not count»
  to: [46, 0, 46],     // «o canto oposto|the opposite corner»
  terrain: flatTerrain({ height: 20 })
});

const gerador = createWorld({
  id: '«com-plato|with-plateau»',
  terrain: relevo,
  overrides: [plato],
  biomes: { rules: [
    { id: '«cidade|town»', test: (c, ctx, x, z) => plato.contains(x, z) },
    { id: '«campo|plains»', test: () => true }
  ] },
  layers: {
    '«cidade|town»': { top: { blockId: BLOCKS.sand, depth: 1 }, stoneBlockId: BLOCKS.stone },
    '«campo|plains»': { top: { blockId: BLOCKS.grass, depth: 1 }, stoneBlockId: BLOCKS.stone }
  }
});

const cena = view3D({ target: [0, -8, 0], distance: 88 });
cena.add(voxelObject(64, (ctx) => gerador.generate(ctx), { seed: 8 }));`)
    },
    when: t('Para lugares marcados: uma área de construção, uma arena, o ponto inicial. Se a mudança depende de clima ou altitude, use um [bioma](biomes).', 'For marked places: a building area, an arena, the starting point. If the change depends on climate or altitude, use a [biome](biomes).'),
    runsIn: CHUNK_WORKER,
    entry: from('region, flatTerrain'),
    sections: [
      api('Opções de region', 'Options of region', [
        e('from, to', '[number, number, number]', '!', 'Dois cantos opostos. Só X e Z contam, e os dois limites entram.', 'Two opposite corners. Only X and Z count, and both limits are included.'),
        e('terrain', 'TerrainLayer | TerrainLayer[]', '!', 'As [camadas](terrain-layers) que valem ali dentro, no lugar das do mundo.', 'The [layers](terrain-layers) that apply inside, instead of those of the world.')
      ]),
      api('Outras formas', 'Other shapes', [
        e('contains(x, z)', 'boolean', '!', 'Uma região é só um objeto com `contains` e `terrain`. Escreva o seu para um círculo: `Math.hypot(x, z) < 40`.', 'A region is just an object with `contains` and `terrain`. Write your own for a circle: `Math.hypot(x, z) < 40`.')
      ])
    ],
    cautions: [
      t('**A borda é um corte reto.** Não há transição entre a região e o resto. Para suavizar, faça uma [camada sua](terrain-layers) que misture as duas alturas perto do limite.', '**The edge is a straight cut.** There is no transition between the region and the rest. To soften it, write a [layer of your own](terrain-layers) that blends both heights near the limit.'),
      t('**Se duas regiões se cruzam, vale a primeira da lista.**', '**If two regions overlap, the first in the list wins.**')
    ],
    related: ['create-world', 'terrain-layers', 'biomes'],
    source: 'engine/world/generation/overrides.ts'
  },
  {
    id: 'biomes',
    lead: t('Decide que tipo de lugar é cada coluna, a partir de temperatura, umidade e altitude. As regras são suas.', 'Decides what kind of place each column is, from temperature, moisture and altitude. The rules are yours.'),
    demo: {
      visual: '2d',
      hint: t('Um mapa visto de cima. Mude as regras ou as escalas.', 'A map seen from above. Change the rules or the scales.'),
      code: code(`
const regras = [
  { id: '«neve|snow»',     test: (c) => c.temp < -0.45 },
  { id: '«deserto|desert»', test: (c) => c.temp > 0.3 && c.moisture < 0.1 },
  { id: '«floresta|forest»', test: (c) => c.moisture > 0.2 },
  { id: '«campo|plains»',   test: () => true }   // «o resto|the rest»
];
const cores = { '«neve|snow»': '#eaf2ff', '«deserto|desert»': '#d9c89a', '«floresta|forest»': '#2f6b2a', '«campo|plains»': '#7fb35a' };

const { width, height } = canvas;
const g = canvas.getContext('2d');
const ponto = 4;                  // «pixels por amostra|pixels per sample»
const porAmostra = 12;            // «voxels por amostra|voxels per sample»
const conta = {};

voxelVolume(1, (ctx) => {
  for (let px = 0; px < width; px += ponto)
    for (let py = 0; py < height; py += ponto) {
      const x = px / ponto * porAmostra, z = py / ponto * porAmostra;
      const bioma = classifyBiome(ctx, x, z, 40, {
        rules: regras,
        temperature: { scale: 950 },
        moisture: { scale: 600, offset: [5000, 5000] }
      });
      conta[bioma.id] = (conta[bioma.id] ?? 0) + 1;
      g.fillStyle = cores[bioma.id];
      g.fillRect(px, py, ponto, ponto);
    }
}, 21);

const total = Object.values(conta).reduce((a, b) => a + b);
hud(Object.entries(conta).map(([id, n]) => id + ' ' + Math.round(n / total * 100) + '%').join(' · '));`)
    },
    when: t('Na opção `biomes` de [createWorld](create-world), ou em um gerador seu, com `classifyBiome`.', 'In the `biomes` option of [createWorld](create-world), or in a generator of yours, with `classifyBiome`.'),
    runsIn: CHUNK_WORKER,
    entry: from('classifyBiome, type BiomeRule'),
    sections: [
      api('Uma regra', 'A rule', [
        e('id', 'string', '!', 'O nome do bioma. É a chave usada em `layers`.', 'The biome name. It is the key used in `layers`.'),
        e('test(climate, ctx, x, z)', 'boolean', '!', '`climate` tem `temp`, `moisture` e `elevation`. A primeira regra verdadeira vale. Deixe uma que aceite tudo no fim.', '`climate` has `temp`, `moisture` and `elevation`. The first true rule wins. Leave one that accepts everything at the end.')
      ]),
      api('Temperatura e umidade', 'Temperature and moisture', [
        e('scale', 'number', '950', 'O tamanho das manchas, em voxels.', 'The size of the patches, in voxels.'),
        e('offset', '[number, number]', '[0, 0]', 'Desloca o mapa. Use um valor diferente em cada um.', 'Shifts the map. Use a different value in each.'),
        e('detailScale, detailWeight', 'number', 'scale × 0.48, 0.2', 'A variação menor nas bordas e o peso dela.', 'The smaller variation at the edges and its weight.')
      ], t('As duas opções, `temperature` e `moisture`, têm os mesmos campos. O valor vai de cerca de -1,2 a 1,2.', 'Both options, `temperature` and `moisture`, have the same fields. The value goes from about -1.2 to 1.2.')),
      api('Função', 'Function', [
        e('classifyBiome(ctx, x, z, elevation, options)', '{ id, temp, moisture, elevation }', '', 'O bioma de uma coluna.', 'The biome of a column.')
      ])
    ],
    cautions: [
      t('**Sem `offset`, temperatura e umidade são o mesmo mapa.** Um lugar quente será sempre úmido. Desloque um dos dois, como no exemplo.', '**Without `offset`, temperature and moisture are the same map.** A hot place will always be wet. Shift one of them, as in the example.'),
      t('**O bioma não muda o relevo**, só os blocos. Para montanhas só no gelo, use uma [camada](terrain-layers) que consulte o clima.', '**The biome does not change the terrain**, only the blocks. For mountains only in the ice, use a [layer](terrain-layers) that checks the climate.')
    ],
    related: ['create-world', 'surface-and-ores', 'regions', 'rng'],
    source: 'engine/world/generation/biomes.ts'
  },
  {
    id: 'surface-and-ores',
    lead: t('Do que é feito o chão: o bloco de cima, o que vem embaixo, a rocha, e os minérios espalhados nela.', 'What the ground is made of: the top block, what lies beneath, the rock, and the ores scattered in it.'),
    demo: {
      hint: t('Um bloco de solo cortado ao meio. Mude as profundidades e os limiares.', 'A block of soil cut in half. Change the depths and the thresholds.'),
      code: code(`
const camadas = {
  top:  { blockId: BLOCKS.grass, depth: 1 },
  fill: { blockId: BLOCKS.dirt,  depth: 5 },
  stoneBlockId: BLOCKS.stone
};
const minerios = [
  { blockId: BLOCKS.glowstone, threshold: 0.72 },   // «acima deste valor|above this value»
  { blockId: BLOCKS.basalt,    threshold: -0.6 },   // «abaixo deste valor|below this value»
  { blockId: BLOCKS.sand,      threshold: 0.6, noiseScale: 9 }  // «veios maiores|larger veins»
];

const lado = 40;
const cena = view3D({ distance: 58, autoRotate: false });

cena.add(voxelObject(lado, (ctx) => {
  for (let x = 0; x < lado; x++)
    for (let z = 0; z < lado; z++) {
      if (x + z > lado) continue;     // «o corte|the cut»
      const altura = 33 + Math.floor(ctx.octaveBaseNoise(x, z, 0.6, 2) * 4);
      applySurfaceLayers(ctx, x, z, altura, camadas);

      for (let y = 0; y < altura - 8; y++) {
        const minerio = scatterOres(ctx, x, y, z, minerios);
        if (minerio !== null) ctx.setBlock(x, y, z, minerio);
      }
    }
}, { seed: 5 }));`)
    },
    when: t('Nas opções `layers` e `ores` de [createWorld](create-world). As duas funções também funcionam soltas, em um gerador seu.', 'In the `layers` and `ores` options of [createWorld](create-world). Both functions also work on their own, in a generator of yours.'),
    runsIn: CHUNK_WORKER,
    entry: from('applySurfaceLayers, scatterOres'),
    sections: [
      api('Camadas de solo', 'Soil layers', [
        e('top', '{ blockId, depth }', '', 'O que fica à vista, como grama. Sem ele, a rocha aparece.', 'What is visible, such as grass. Without it, the rock shows.'),
        e('fill', '{ blockId, depth }', '', 'O que vem embaixo, como terra.', 'What lies beneath, such as dirt.'),
        e('stoneBlockId', 'number', '!', 'Todo o resto, até o fundo.', 'Everything else, down to the bottom.'),
        e('applySurfaceLayers(ctx, x, z, height, layers)', 'void', '', 'Preenche uma coluna, de `height` para baixo.', 'Fills a column, from `height` down.')
      ]),
      api('Minérios', 'Ores', [
        e('blockId', 'number', '!', 'O bloco do minério.', 'The ore block.'),
        e('threshold', 'number', '!', 'De -1 a 1. Positivo, aparece onde o ruído passa do valor. Negativo, onde fica abaixo. Quanto mais longe de 0, mais raro.', 'From -1 to 1. Positive, it appears where the noise is above the value. Negative, where it is below. The further from 0, the rarer.'),
        e('noiseScale', 'number', '3.5', 'O tamanho dos veios, em voxels. Com um valor próprio, o minério ganha um ruído só dele.', 'The size of the veins, in voxels. With its own value, the ore gets a noise of its own.'),
        e('scatterOres(ctx, x, y, z, ores, scale?)', 'number | null', '', 'O minério daquele ponto, ou `null`. Vale a primeira regra da lista que servir.', 'The ore at that point, or `null`. The first rule in the list that fits wins.')
      ])
    ],
    cautions: [
      t('**Cada `noiseScale` diferente custa um cálculo a mais por voxel.** Os minérios sem ele dividem um só.', '**Each different `noiseScale` costs one more computation per voxel.** Ores without it share a single one.')
    ],
    related: ['create-world', 'biomes', 'cave-carver', 'block-registry'],
    source: 'engine/world/generation/surfaceLayers.ts'
  },
  {
    id: 'custom-generator',
    lead: t('Cria formas por uma função que olha um ponto de cada vez e diz se ali é sólido. Sem mapa de altura, tudo é possível.', 'Creates shapes from a function that looks at one point at a time and says whether it is solid. With no height map, anything is possible.'),
    demo: {
      hint: t('Uma esfera cheia de furos. Troque a fórmula de `density`.', 'A sphere full of holes. Change the `density` formula.'),
      code: code(`
const centro = 24, raio = 21, furos = 0.05;

const gerador = customGenerator({
  id: '«asteroide|asteroid»',
  materials: { '«casca|shell»': BLOCKS.stone, '«miolo|core»': BLOCKS.glowstone },

  sample({ x, y, z, ctx }) {
    const distancia = Math.hypot(x - centro, y - centro, z - centro);
    if (distancia > raio) return null;               // «fora: vazio|outside: empty»

    const ruido = ctx.simplex.noise3d(x / 12, y / 12, z / 12);
    return {
      density: ruido - furos,                        // «sólido se for maior que 0|solid when above 0»
      material: distancia < 9 ? '«miolo|core»' : '«casca|shell»'
    };
  }
});

const cena = view3D({ distance: 60 });
cena.add(voxelObject(48, (ctx) => gerador.generate(ctx)));`)
    },
    when: t('Ilhas flutuantes, arcos, planetas, formas que saem de uma conta. Para voxels já prontos, use [volumeGenerator](volume-generator). Para terreno comum, [createWorld](create-world) é bem mais rápido, porque faz uma conta por coluna.', 'Floating islands, arches, planets, shapes that come from a calculation. For voxels that already exist, use [volumeGenerator](volume-generator). For ordinary terrain, [createWorld](create-world) is much faster, because it computes once per column.'),
    runsIn: t('Chunk worker. O resultado é um [WorldGenerator](world-generator), que precisa ser registrado.', 'Chunk worker. The result is a [WorldGenerator](world-generator), which has to be registered.'),
    entry: from('customGenerator, worldGeneratorRegistry'),
    sections: [
      api('Opções', 'Options', [
        e('id', 'string', '!', 'O nome do gerador.', 'The generator name.'),
        e('sample({ x, y, z, ctx })', 'function', '!', 'Chamada em cada voxel. Devolve `{ density, material }`, ou `null` para deixar vazio.', 'Called for each voxel. Returns `{ density, material }`, or `null` to leave it empty.'),
        e('materials', 'Record<string, number>', '', 'Nomes para os ids de bloco, para `material` poder ser um texto.', 'Names for block ids, so `material` can be a string.')
      ]),
      api('O que sample devolve', 'What sample returns', [
        e('density', 'number', '!', 'Acima de 0 é sólido. De 0 para baixo é vazio.', 'Above 0 is solid. 0 and below is empty.'),
        e('material', 'number | string', '!', 'O id do bloco, ou um nome de `materials`. Um nome desconhecido deixa o voxel vazio.', 'The block id, or a name from `materials`. An unknown name leaves the voxel empty.')
      ])
    ],
    cautions: [
      t('**São 32.768 chamadas em um chunk de 32.** Responda `null` o mais cedo possível, antes de calcular ruído.', '**That is 32,768 calls in a chunk of 32.** Return `null` as early as possible, before computing noise.'),
      t('**Não crie objetos grandes dentro de `sample`.** Prepare fora o que não muda.', '**Do not create large objects inside `sample`.** Prepare what does not change outside it.')
    ],
    related: ['choose-generator', 'create-world', 'rng', 'volume-generator'],
    source: 'engine/world/generation/customGenerator.ts'
  },
  {
    id: 'volume-generator',
    lead: t('Copia para o mundo um volume de voxels que já existe: um levantamento, um exame, um modelo ou o resultado de uma simulação.', 'Copies an existing voxel volume into the world: a survey, a scan, a model or the result of a simulation.'),
    demo: {
      hint: t('Uma lista de números vira voxels. Troque os cortes em `block`.', 'A list of numbers becomes voxels. Change the thresholds in `block`.'),
      code: code(`
const lado = 32;
const voxels = new Uint8Array(lado ** 3);  // «na ordem y, z, x; 0 é vazio|in y, z, x order; 0 is empty»
for (let y = 0, i = 0; y < lado; y++)
  for (let z = 0; z < lado; z++)
    for (let x = 0; x < lado; x++, i++) {
      const distancia = Math.hypot(x - 16, y - 16, z - 16);
      if (distancia < 15 && !(x > 16 && z > 16)) voxels[i] = 255 - distancia * 16;
    }

const gerador = volumeGenerator({
  id: '«volume|volume»',
  volume: () => ({ size: [lado, lado, lado], voxels }),
  block: (valor) => valor > 170 ? BLOCKS.glowstone : valor > 90 ? BLOCKS.sand : BLOCKS.stone
});

const cena = view3D({ distance: 46 });
cena.add(voxelObject(lado, (ctx) => gerador.generate(ctx)));`)
    },
    when: t('Quando os voxels já estão em uma lista. Se cada um sai de uma conta, use [customGenerator](custom-generator).', 'When the voxels are already in a list. If each one comes from a calculation, use [customGenerator](custom-generator).'),
    runsIn: t('Chunk worker. O resultado é um [WorldGenerator](world-generator), que precisa ser registrado.', 'Chunk worker. The result is a [WorldGenerator](world-generator), which has to be registered.'),
    entry: from('volumeGenerator, generatorData, pieceKey, type VoxelVolume'),
    sections: [
      { title: t('Um volume que chega depois', 'A volume that arrives later'), intro: t('O gerador lê o dado pelo nome. A página o entrega e refaz o mundo:', 'The generator reads the data by name. The page delivers it and rebuilds the world:'), code: [{ label: 'scan.ts', file: 'tomography.ts' }, { label: 'main.ts', file: 'volume.main.ts' }] },
      api('Opções', 'Options', [
        e('id', 'string', '!', 'O nome do gerador.', 'The generator name.'),
        e('volume()', 'VoxelVolume | null', '!', 'O volume, lido a cada chunk. Sem ele, o chunk sai vazio.', 'The volume, read for each chunk. Without it, the chunk comes out empty.'),
        e('block(value, x, y, z)', 'number', '', 'O bloco de cada valor. Por padrão, o próprio valor.', 'The block for each value. By default, the value itself.'),
        e('outside(x, y, z)', 'number', 'AIR', 'O bloco fora da caixa do volume.', 'The block outside the volume box.'),
        e('prepare(area, signal)', 'Promise', '', 'A espera do [gerador](world-generator), para baixar o volume.', 'The [generator](world-generator) wait, to download the volume.')
      ]),
      api('VoxelVolume', 'VoxelVolume', [
        e('size', '[x, y, z]', '!', 'O tamanho, em voxels.', 'The size, in voxels.'),
        e('origin', '[x, y, z]', '[0, 0, 0]', 'O canto dele no mundo.', 'Its corner in the world.'),
        e('empty', 'number', '0', 'O valor que quer dizer vazio.', 'The value that means empty.'),
        e('voxels', 'TypedArray', '', 'Volume denso: todos os valores, na ordem y, z, x.', 'Dense volume: every value, in y, z, x order.'),
        e('side, pieces', 'number, Map', '', 'Volume esparso, no lugar de `voxels`: só os cubos de `side` voxels que têm algo. A chave de cada um é `pieceKey(side, x, y, z)`.', 'Sparse volume, instead of `voxels`: only the cubes of `side` voxels that hold something. The key of each one is `pieceKey(side, x, y, z)`.')
      ])
    ],
    cautions: [
      t('**Cada chunk worker guarda uma cópia do volume.** Se ele for grande, use o formato esparso e diminua `workerCount`.', '**Each chunk worker keeps a copy of the volume.** If it is large, use the sparse form and lower `workerCount`.')
    ],
    related: ['async-voxels', 'custom-generator', 'lidar', 'tomography'],
    source: 'engine/world/generation/volume.ts'
  },
  {
    id: 'rng',
    lead: t('Números aleatórios que se repetem: com a mesma seed, saem sempre os mesmos. São a base de todo gerador.', 'Random numbers that repeat: with the same seed, they always come out the same. They are the basis of every generator.'),
    demo: {
      visual: '2d',
      hint: t('Quatro funções no mesmo lugar do mapa. Mude a seed e a escala.', 'Four functions at the same place on the map. Change the seed and the scale.'),
      code: code(`
const seed = 3;
const escala = 1;

const { width, height } = canvas;
const g = canvas.getContext('2d');
const p = Math.ceil(width / 220);   // «pixels por amostra|pixels per sample»
const w = width / 2, h = height / 2;

voxelVolume(1, (ctx) => {
  const funcoes = [
    ['cellHash2',       (x, z) => cellHash2(x >> 2, z >> 2, seed)],
    ['octaveBaseNoise', (x, z) => ctx.octaveBaseNoise(x, z, escala, 4) * 0.5 + 0.5],
    ['ridgeNoise2D',    (x, z) => ridgeNoise2D(ctx, x, z, { scales: [60 * escala, 28 * escala] })],
    ['simplex.noise3d', (x, z) => ctx.simplex.noise3d(x / 14, 0, z / 14) > 0.2 ? 1 : 0.08]
  ];

  funcoes.forEach(([nome, valor], i) => {
    const ox = (i % 2) * w, oy = (i >> 1) * h;
    for (let px = 0; px < w; px += p)
      for (let py = 0; py < h; py += p) {
        const v = valor(Math.round(px / p), Math.round(py / p)) * 235;
        g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
        g.fillRect(ox + px, oy + py, p, p);
      }
    const fonte = width / 34;
    g.font = '500 ' + fonte + 'px monospace';
    g.fillStyle = '#000';
    g.fillRect(ox, oy, g.measureText(nome).width + fonte, fonte * 1.7);
    g.fillStyle = '#7be38a';
    g.fillText(nome, ox + fonte / 2, oy + fonte * 1.2);
  });
}, seed);

const rng = new RNG(seed);
print('new RNG(' + seed + '):', [1, 2, 3].map(() => rng.random().toFixed(3)).join(', '));`)
    },
    sections: [
      table('Qual usar', 'Which one to use', [t('Para', 'For'), t('Use')], [
        [t('A altura do terreno', 'The height of the terrain'), t('`ctx.octaveBaseNoise(x, z, scale, octaves)`')],
        [t('Cavernas e minérios, que mudam em três direções', 'Caves and ores, which change in three directions'), t('`ctx.simplex.noise3d(x, y, z)`')],
        [t('Cristas de montanha', 'Mountain ridges'), t('`ridgeNoise2D(ctx, x, z, options)`')],
        [t('Decidir se há uma árvore em uma posição', 'Deciding whether there is a tree at a position'), t('`cellHash2(x, z, salt)`')],
        [t('Uma sequência fora do terreno, como cartas ou nomes', 'A sequence outside terrain, such as cards or names'), t('`new RNG(seed)`')]
      ]),
      api('Ruído', 'Noise', [
        e('ctx.octaveBaseNoise(x, z, scale, octaves)', '-1…1', '', 'Soma camadas de ruído cada vez menores. `scale` multiplica a escala do mundo, de 64 voxels.', 'Adds ever smaller layers of noise. `scale` multiplies the world scale, 64 voxels.'),
        e('ctx.simplex.noise(x, y), noise3d(x, y, z)', '-1…1', '', 'O ruído puro do Three.js. Divida a posição pelo tamanho desejado da mancha.', 'The plain Three.js noise. Divide the position by the patch size you want.'),
        e('ridgeNoise2D(ctx, x, z, { scales, blend, exponent, offset })', '0…1', '{ [240, 110], 0.7, 1.8, 12000 }', 'Cristas finas. Um `exponent` maior afina os picos.', 'Thin ridges. A higher `exponent` sharpens the peaks.')
      ]),
      api('Sorteio por posição', 'Draw by position', [
        e('cellHash2(a, b, salt), cellHash3(a, b, c, salt)', '0…1', '', 'Um valor fixo para cada posição, igual em qualquer worker. Troque o `salt` para um segundo sorteio no mesmo lugar.', 'A fixed value for each position, the same in any worker. Change `salt` for a second draw at the same place.')
      ]),
      api('Sorteio em sequência', 'Draw in sequence', [
        e('new RNG(seed)', '', '', 'Um gerador de números com seed.', 'A seeded number generator.'),
        e('random()', '0…1', '', 'O próximo número. Use como `Math.random`.', 'The next number. Use it like `Math.random`.')
      ])
    ],
    runsIn: t('`RNG` é exportado pelo engine worker, e as funções de ruído, pelo chunk worker.', '`RNG` is exported by the engine worker entry, and the noise functions by the chunk worker entry.'),
    entry: "import { cellHash2, cellHash3, ridgeNoise2D } from '@voxel/engine/chunk-worker';\nimport { RNG } from '@voxel/engine/worker';",
    cautions: [
      t('**Não use `RNG` para o terreno.** A sequência depende da ordem das chamadas, e os chunks nascem em qualquer ordem. Use `cellHash2` ou ruído.', '**Do not use `RNG` for terrain.** The sequence depends on the order of calls, and chunks are born in any order. Use `cellHash2` or noise.'),
      t('**`cellHash2` e `cellHash3` não usam a seed do mundo.** Some `ctx.worldParams.seed` ao `salt` para mundos diferentes.', '**`cellHash2` and `cellHash3` do not use the world seed.** Add `ctx.worldParams.seed` to `salt` for different worlds.')
    ],
    related: ['world-generator', 'terrain-layers', 'biomes', 'custom-generator'],
    source: 'engine/world/generation/noise.ts'
  }
];
