import type { ModulePage } from '../types';
import { api, code, e, t, table } from '../write';

const ENGINE_WORKER = t('Engine worker.', 'Engine worker.');
const from = (names: string) => `import { ${names} } from '@voxel/engine/worker';`;

export const WORLD: ModulePage[] = [
  {
    id: 'world-options',
    lead: t('Tudo o que se decide ao criar o mundo: o alcance, o tamanho do chunk, o modo de desenhar e os fluidos.', 'Everything you decide when creating the world: the range, the chunk size, the drawing mode and the fluids.'),
    demo: {
      hint: t('Cada cubo é um chunk carregado em volta da câmera. Mude o alcance e veja quantos passam a existir.', 'Each cube is a chunk loaded around the camera. Change the range and see how many come to exist.'),
      code: code(`
const cena = view3D({ distance: 36 });
const opcoes = { chunkSize: 16, renderDistance: 6, verticalRenderDistance: 2 };

const caixa = new THREE.BoxGeometry(0.86, 0.86, 0.86);
const material = new THREE.MeshLambertMaterial({ color: 0x4f8cff });

const desenhar = () => {
  const { chunkSize, renderDistance, verticalRenderDistance } = opcoes;
  const lugares = [];

  // «A região carregada é um cilindro com a câmera no meio.|The loaded region is a cylinder with the camera in the middle.»
  for (let y = -verticalRenderDistance; y <= verticalRenderDistance; y++)
    for (let x = -renderDistance; x <= renderDistance; x++)
      for (let z = -renderDistance; z <= renderDistance; z++)
        if (x * x + z * z <= renderDistance ** 2) lugares.push([x, y, z]);

  cena.clear();
  const cubos = new THREE.InstancedMesh(caixa.clone(), material.clone(), lugares.length);
  const matriz = new THREE.Matrix4();
  lugares.forEach((lugar, i) => cubos.setMatrixAt(i, matriz.makeTranslation(...lugar)));
  cena.add(cubos);

  // «Bloco: 2 bytes. Fluido e luz: 1 byte cada.|Block: 2 bytes. Fluid and light: 1 byte each.»
  const bytes = lugares.length * chunkSize ** 3 * 4;
  hud(lugares.length + ' chunks · «até|up to» ' + (bytes / 1048576).toFixed(0) + ' MB');
};

const ajustar = (nome) => (valor) => { opcoes[nome] = valor; desenhar(); };
slider('renderDistance', { min: 1, max: 14, value: 6, step: 1 }, ajustar('renderDistance'));
slider('verticalRenderDistance', { min: 0, max: 6, value: 2, step: 1 }, ajustar('verticalRenderDistance'));
slider('chunkSize', { min: 8, max: 32, value: 16, step: 8 }, ajustar('chunkSize'));`)
    },
    when: t('No campo `world` de [runEngineWorker](run-engine-worker). Decida nesta ordem: tamanho do voxel, alcance em metros, faixa vertical.', 'In the `world` field of [runEngineWorker](run-engine-worker). Decide in this order: voxel size, range in metres, vertical range.'),
    runsIn: ENGINE_WORKER,
    entry: "import type { ProceduralWorldOptions } from '@voxel/engine/worker';",
    sections: [
      { title: t('Exemplo', 'Example'), code: [{ label: 'engine.worker.ts', text: `runEngineWorker({
  createChunkWorker,
  world: {
    seed: 7,
    chunkSize: 16,
    renderDistance: 10,
    verticalRenderDistance: 3,
    chunkYRange: [0, 5],
    fluidSimulation: 'none'
  }
});` }] },
      api('Tamanho e alcance', 'Size and range', [
        e('seed', 'number', '', 'Semente do relevo. Sem ela, cada abertura sorteia um mundo novo.', 'Terrain seed. Without it, each opening draws a new world.'),
        e('chunkSize', 'number', '16', 'Voxels por lado do chunk. No raymarch, use um múltiplo de 8.', 'Voxels per side of the chunk. In raymarch, use a multiple of 8.'),
        e('voxelsPerBlock', 'number', '1', 'Voxels em um bloco de 1 metro. Ver [Medidas](units).', 'Voxels in a 1 metre block. See [Units](units).'),
        e('renderDistance', 'number', '8', 'Raio horizontal, em chunks.', 'Horizontal radius, in chunks.'),
        e('verticalRenderDistance', 'number', '6', 'Alcance para cima e para baixo, em chunks.', 'Range up and down, in chunks.'),
        e('verticalRenderDistanceDown', 'number', '', 'Alcance só para baixo. Sem ele, vale o de cima.', 'Range downwards only. Without it, the upward one applies.'),
        e('chunkYRange', '[number, number]', '[-32, 8]', 'O primeiro e o último andar de chunks do mundo. Fora daí, nada é pedido.', 'The first and last chunk floors of the world. Outside it, nothing is requested.'),
        e('surfacePinRange', '[number, number] | null', '[0, 7]', 'Andares sempre carregados, para a superfície não sumir quando se desce. Use `null` com voxels pequenos.', 'Floors that are always loaded, so the surface does not vanish when you go down. Use `null` with small voxels.'),
        e('initialDimension', 'string', '', 'A [dimensão](dimension-registry) de abertura. Sem ela, a primeira registrada.', 'The opening [dimension](dimension-registry). Without it, the first registered one.'),
        e('workerCount', 'number', '', 'Quantos chunk workers. Sem ele, os núcleos do processador menos 1, e no mínimo 2.', 'How many chunk workers. Without it, the processor cores minus 1, and at least 2.')
      ]),
      api('Imagem', 'Rendering', [
        e('chunkRenderer', "'mesh' | 'raymarch'", "'mesh'", 'Como o terreno é desenhado. Ver [Malha ou raymarch](mesh-or-raymarch).', 'How the terrain is drawn. See [Mesh or raymarch](mesh-or-raymarch).'),
        e('greedyMeshing', 'boolean', 'true', 'Junta faces vizinhas iguais. Só na malha.', 'Merges equal neighbouring faces. Mesh only.'),
        e('lodRings', 'number[]', '[]', 'Distâncias, em chunks, em que a malha passa à metade, a um quarto e a um oitavo da resolução. Só na malha.', 'Distances, in chunks, where the mesh drops to a half, a quarter and an eighth of the resolution. Mesh only.'),
        e('voxelGrain', 'number', '0.06', 'Variação de tom entre voxels. Com voxels pequenos, experimente 0,3.', 'Tone variation between voxels. With small voxels, try 0.3.'),
        e('voxelEdge', 'number', '0', 'Força do contorno escuro de cada voxel.', 'Strength of the dark outline of each voxel.'),
        e('voxelEdgeFadeBlocks', 'number', '20', 'Distância, em blocos, em que o contorno some.', 'Distance, in blocks, where the outline disappears.'),
        e('chunkRiseAnimation', 'boolean', 'true', 'Chunks novos sobem do chão ao aparecer.', 'New chunks rise from the ground as they appear.'),
        e('brickAtlasSlots', 'number', '98304', 'Raymarch: espaço na placa de vídeo, em blocos de 8³ voxels com 512 bytes cada.', 'Raymarch: space on the graphics card, in bricks of 8³ voxels with 512 bytes each.'),
        e('lightShadowBudget', 'number', '3', 'Raymarch: quantas lâmpadas próximas fazem sombra em cada pixel.', 'Raymarch: how many nearby lamps cast shadows on each pixel.'),
        e('raymarchLook', 'RaymarchLook', '', 'Raymarch: alcance da sombra, céu e água. Ver [os campos](mesh-or-raymarch).', 'Raymarch: shadow range, sky and water. See [the fields](mesh-or-raymarch).')
      ]),
      api('Simulação e memória', 'Simulation and memory', [
        e('fluidSimulation', 'FluidMode', '', "`'scalar'`, `'cellular_automata'`, `'volume'` ou `'none'`. Sem ele, `'cellular_automata'` com voxels pequenos e `'scalar'` nos demais. Ver [Escolher o simulador](choose-fluid).", "`'scalar'`, `'cellular_automata'`, `'volume'` or `'none'`. Without it, `'cellular_automata'` with small voxels and `'scalar'` otherwise. See [Choosing a simulator](choose-fluid)."),
        e('fluidTickIntervalMs', 'number', '40', 'Tempo entre dois passos do autômato celular.', 'Time between two steps of the cellular automaton.'),
        e('fluidMaxUpdatesPerTick', 'number', '3000', 'Células que o autômato processa em cada passo.', 'Cells the automaton processes in each step.'),
        e('createFluidWorker', '() => Worker', '', "Obrigatório com `fluidSimulation: 'volume'`. Ver [runFluidWorker](run-fluid-worker).", "Required with `fluidSimulation: 'volume'`. See [runFluidWorker](run-fluid-worker)."),
        e('shareUniformChunks', 'boolean', 'true', 'Chunks de um material só dividem a mesma memória.', 'Chunks made of one material share the same memory.'),
        e('openSkyMinY', 'number', '0', 'Acima desta altura, um chunk sem vizinho em cima conta como céu aberto.', 'Above this height, a chunk with no neighbour on top counts as open sky.')
      ]),
      table('Quanto custa o alcance', 'What range costs', [t('Alcance', 'Range'), t('Chunks'), t('Memória de vídeo', 'Video memory')], [
        [t('20 m'), t('18.000', '18,000'), t('173 MB')],
        [t('30 m'), t('38.000', '38,000'), t('402 MB')],
        [t('40 m'), t('69.000', '69,000'), t('687 MB')]
      ], t('Medido no exemplo tiny-voxels, com voxels de 4 cm, chunks de 32 e raymarch.', 'Measured in the tiny-voxels example, with 4 cm voxels, chunks of 32 and raymarch.'))
    ],
    cautions: [
      t('**No raymarch, `verticalRenderDistance` tem um teto**: a diferença entre os dois valores de `chunkYRange`. Com `[0, 5]`, o máximo é 5. Acima disso, a engine não inicia.', '**In raymarch, `verticalRenderDistance` has a ceiling**: the difference between the two values of `chunkYRange`. With `[0, 5]`, the maximum is 5. Above that, the engine does not start.'),
      t('**A memória real costuma ser bem menor que a da conta acima.** Céu e subsolo são chunks de um material só, e eles dividem a mesma memória.', '**Real memory is usually far below the sum above.** Sky and underground are chunks of a single material, and they share the same memory.')
    ],
    related: ['procedural-world', 'units', 'mesh-or-raymarch', 'tune'],
    source: 'engine/world/ProceduralWorld.ts'
  },
  {
    id: 'read-and-edit',
    lead: t('Ler e mudar voxels no mundo já gerado: um por um, em lote ou com um pincel esférico.', 'Read and change voxels in the generated world: one by one, in a batch or with a spherical brush.'),
    demo: {
      hint: t('Escolha o que o clique faz e clique no terreno.', 'Choose what a click does and click the terrain.'),
      code: code(`
const { world, camera, ready, onFrame } = worldSandbox({
  world: { renderDistance: 2, chunkYRange: [0, 0] },
  lookAt: [0, 9, 0], distance: 34,
  generator: {
    id: 'bloco',
    generate(ctx) {
      for (let x = ctx.startX; x < ctx.endX; x++)
        for (let z = ctx.startZ; z < ctx.endZ; z++) {
          if (Math.max(Math.abs(x), Math.abs(z)) > 11) continue;
          for (let y = 0; y < 12; y++) ctx.setBlock(x, y, z, y > 10 ? BLOCKS.grass : y > 7 ? BLOCKS.dirt : BLOCKS.stone);
        }
    }
  }
});

let modo = 'destroy';
buttons({
  '«Cavar|Dig»': () => { modo = 'destroy'; },
  '«Preencher|Fill»': () => { modo = 'fill'; },
  '«Pintar|Paint»': () => { modo = 'paint'; }
});

const editar = (alvo) => {
  const mudou = world.editSphere(alvo, 3.5, modo, modo === 'fill' ? BLOCKS.sand : BLOCKS.glowstone);
  hud(modo + ': ' + mudou.length + ' voxels');
};

// «O raio sai da câmera e acha o voxel sob o ponteiro.|The ray leaves the camera and finds the voxel under the pointer.»
const clicar = (evento) => {
  const area = canvas.getBoundingClientRect();
  const direcao = new THREE.Vector3(
    ((evento.clientX - area.left) / area.width) * 2 - 1,
    1 - ((evento.clientY - area.top) / area.height) * 2, 0.5
  ).unproject(camera).sub(camera.position).normalize();
  const acerto = raycastVoxel(world, camera.position, direcao, 120);
  if (acerto) editar(acerto.point);
};
canvas.addEventListener('click', clicar);
onStop(() => canvas.removeEventListener('click', clicar));

await ready();
await sleep(600);
editar({ x: 6, y: 12, z: 6 });`)
    },
    when: t('Para ferramentas, explosões, simulações e dados que mudam depois da geração. O que já nasce pronto fica no [gerador](world-generator).', 'For tools, explosions, simulations and data that changes after generation. What is born ready belongs in the [generator](world-generator).'),
    runsIn: t('Engine worker, por `ctx.world`.', 'Engine worker, through `ctx.world`.'),
    entry: from('raycastVoxel, AIR'),
    sections: [
      { title: t('Exemplo de plugin', 'Plugin example'), code: [{ label: 'editing.ts', file: 'editing.ts' }] },
      table('Qual método usar', 'Which method to use', [t('Situação', 'Situation'), t('Método', 'Method')], [
        [t('Mudar um voxel', 'Change one voxel'), t('`setBlockAt(x, y, z, id)`')],
        [t('Cavar, preencher ou repintar uma esfera', 'Dig, fill or repaint a sphere'), t('`editSphere(center, radius, mode, id)`')],
        [t('Mudar centenas de voxels', 'Change hundreds of voxels'), t('`setBlockFast` em cada um e `flushDirtyChunks` no fim', '`setBlockFast` on each one and `flushDirtyChunks` at the end')],
        [t('Pôr ou tirar um bloco a partir de um clique', 'Place or remove a block from a click'), t('`addBlock(point, normal, id)` e `destroyBlock(point, normal)`', '`addBlock(point, normal, id)` and `destroyBlock(point, normal)`')],
        [t('Saber o que há em uma posição', 'Know what is at a position'), t('`getBlock(x, y, z)`')],
        [t('Achar o voxel para onde se aponta', 'Find the voxel being pointed at'), t('[raycastVoxel](raycast-voxel)')],
        [t('Achar o chão seco de uma coluna', 'Find the dry ground of a column'), t('`drySurfaceAt(x, z, topY, bottomY)`')]
      ]),
      api('Modos de editSphere', 'editSphere modes', [
        e("'destroy'", '', '', 'Apaga os sólidos. A água fica.', 'Removes solids. Water stays.'),
        e("'fill'", '', '', 'Ocupa só o que está vazio.', 'Takes only what is empty.'),
        e("'paint'", '', '', 'Troca o material do que já existe.', 'Changes the material of what already exists.')
      ], t('Os três devolvem a lista do que mudou, com o bloco que estava ali. Ela serve para desfazer, contar volume ou enviar a outra pessoa.', 'All three return the list of what changed, with the block that was there. Use it to undo, count volume or send to someone else.')),
      {
        title: t('Guardar as edições', 'Keeping the edits'),
        intro: t('Quando um chunk sai do alcance, as edições dele se perdem, e o gerador recria o original na volta. A engine não tem salvamento. Para mantê-las:', 'When a chunk leaves the range, its edits are lost, and the generator recreates the original on return. The engine has no saving. To keep them:'),
        steps: [
          t('Guarde cada mudança em um mapa por chunk. O [evento](events) `voxel:edit` e o retorno de `editSphere` trazem o que é preciso.', 'Store each change in a map per chunk. The `voxel:edit` [event](events) and the return of `editSphere` bring what is needed.'),
          t('No evento `chunk:ready`, reaplique as mudanças daquele chunk com `setBlockFast`.', 'On the `chunk:ready` event, reapply the changes of that chunk with `setBlockFast`.'),
          t('Grave o mapa no IndexedDB ou em um servidor.', 'Save the map in IndexedDB or on a server.')
        ],
        note: t('O plugin de [dados ao vivo](async-voxels#dados-ao-vivo) já faz os dois primeiros passos.', 'The [live data](async-voxels#dados-ao-vivo) plugin already does the first two steps.')
      }
    ],
    cautions: [
      t('**Não chame `setBlockAt` em um laço grande.** Cada chamada refaz o chunk.', '**Do not call `setBlockAt` in a large loop.** Each call rebuilds the chunk.'),
      t('**`setBlockFast` não acorda a água em volta.** Se o lote abrir passagem, chame `world.fluidCA.wakeRadius(x, y, z, radius)`.', '**`setBlockFast` does not wake the water around it.** If the batch opens a passage, call `world.fluidCA.wakeRadius(x, y, z, radius)`.'),
      t('**Escrever em um chunk que não carregou não faz nada.** `isColumnLoaded` diz se ele já está lá.', '**Writing to a chunk that has not loaded does nothing.** `isColumnLoaded` tells whether it is there.')
    ],
    related: ['procedural-world', 'raycast-voxel', 'voxel-tool', 'async-voxels'],
    source: 'engine/world/WorldEditor.ts'
  },
  {
    id: 'async-voxels',
    lead: t('Mostrar voxels que vêm da rede, de um arquivo ou de um sensor, sem travar a página enquanto eles chegam.', 'Show voxels that come from the network, a file or a sensor, without freezing the page while they arrive.'),
    demo: {
      hint: t('Cada pedaço demora um tempo diferente, como em um servidor. O número de pedidos ao mesmo tempo é limitado.', 'Each piece takes a different time, as on a server. The number of requests at the same time is limited.'),
      code: code(`
const lado = 48, pedaco = 8;
const cena = voxelScene({ size: lado, fill: () => {}, sky: false, target: [24, 4, 24], distance: 74 });

// «Finge um servidor: devolve as alturas de um pedaço depois de um tempo.|Pretends to be a server: returns the heights of a piece after a while.»
const baixar = async (px, pz) => {
  await sleep(150 + Math.random() * 900);
  return (x, z) => 5 + Math.sin((px + x) * 0.19) * 2.4 + Math.cos((pz + z) * 0.23) * 2.4;
};

const fila = [];
for (let x = 0; x < lado; x += pedaco) for (let z = 0; z < lado; z += pedaco) fila.push([x, z]);
const total = fila.length;
let prontos = 0;

const buscar = async () => {
  while (fila.length > 0) {
    const [px, pz] = fila.shift();
    const alturaEm = await baixar(px, pz);  // «a cena continua livre aqui|the scene stays free here»

    for (let x = 0; x < pedaco; x++)
      for (let z = 0; z < pedaco; z++) {
        const topo = Math.round(alturaEm(x, z));
        for (let y = 0; y <= topo; y++) cena.setBlock(px + x, y, pz + z, topo < 5 ? BLOCKS.sand : BLOCKS.grass);
      }
    hud(++prontos + ' / ' + total);
  }
};

const pedidosJuntos = 4;
for (let i = 0; i < pedidosJuntos; i++) buscar();`)
    },
    when: t('Quando os voxels não saem de uma fórmula. `generate` é síncrono: o que ele lê precisa ter chegado antes, por `prepare` ou por `setGeneratorData`.', 'When the voxels do not come from a formula. `generate` is synchronous: what it reads must have arrived before, through `prepare` or through `setGeneratorData`.'),
    runsIn: t('A espera acontece no chunk worker. Dados ao vivo entram pelo engine worker.', 'Waiting happens in the chunk worker. Live data enters through the engine worker.'),
    sections: [
      table('Escolher a forma', 'Choosing the way', [t('Situação', 'Situation'), t('Forma', 'Way')], [
        [t('Uma área grande, em pedaços', 'A large area, in pieces'), t('[Um pedaço por região](async-voxels#por-pedacos)', '[One piece per region](async-voxels#por-pedacos)')],
        [t('Uma área fixa, baixada uma vez', 'A fixed area, downloaded once'), t('[Esperar a área inteira](async-voxels#area-inteira)', '[Waiting for the whole area](async-voxels#area-inteira)')],
        [t('Um arquivo que a pessoa abriu', 'A file the person opened'), t('[Enviar o volume aos workers](async-voxels#arquivo-aberto-pela-pessoa)', '[Sending the volume to the workers](async-voxels#arquivo-aberto-pela-pessoa)')],
        [t('Dados que chegam o tempo todo', 'Data that arrives all the time'), t('[Escrever nos chunks carregados](async-voxels#dados-ao-vivo)', '[Writing to loaded chunks](async-voxels#dados-ao-vivo)')]
      ]),
      {
        title: t('Por pedaços', 'In pieces'),
        intro: t('Cada chunk espera só o pedaço de que precisa. A câmera anda, a engine pede chunks novos, e os pedaços chegam pela rede.', 'Each chunk waits only for the piece it needs. The camera moves, the engine requests new chunks, and the pieces arrive over the network.'),
        code: [{ label: 'chunk.worker.ts', file: 'async.chunk.worker.ts' }],
        list: [
          t('**Guarde o que chegou.** `prepare` roda a cada chunk, e vários precisam do mesmo pedaço. Assim ele é baixado uma vez por worker.', '**Keep what arrived.** `prepare` runs for every chunk, and several need the same piece. This way it is downloaded once per worker.'),
          t('**Passe o `signal` ao `fetch`.** Se a câmera se afasta, a engine cancela a espera, e o download para.', '**Pass `signal` to `fetch`.** If the camera moves away, the engine cancels the wait, and the download stops.'),
          t('**Um erro vira o evento `chunk:error`**, na página e em `ctx.world.events`. O chunk fica vazio, e a engine tenta de novo quando ele sai do alcance e retorna.', '**An error becomes the `chunk:error` event**, on the page and in `ctx.world.events`. The chunk stays empty, and the engine tries again when it leaves the range and returns.'),
          t('**`workerCount` limita os downloads.** Cada worker espera um pedaço por vez. Aumente se a rede for o gargalo, diminua se for a memória.', '**`workerCount` limits the downloads.** Each worker waits for one piece at a time. Raise it if the network is the bottleneck, lower it if memory is.')
        ]
      },
      {
        title: t('Área inteira', 'Whole area'),
        intro: t('O exemplo `examples/geo-voxels` mostra lugares reais a partir do Google Photorealistic 3D Tiles. São 300 × 300 metros, com voxels de 1 metro.', 'The `examples/geo-voxels` example shows real places from Google Photorealistic 3D Tiles. It is 300 × 300 metres, with 1 metre voxels.'),
        steps: [
          t('O `prepare` do gerador espera a área ficar pronta.', 'The `prepare` of the generator waits for the area to be ready.'),
          t('Na primeira vez, ele escolhe os arquivos com detalhe suficiente e baixa até 16 ao mesmo tempo.', 'The first time, it picks the files with enough detail and downloads up to 16 at once.'),
          t('Os triângulos são marcados na grade de voxels, com a cor da foto.', 'The triangles are marked on the voxel grid, with the colour of the photo.'),
          t('O volume fica guardado no IndexedDB. Na visita seguinte, ele abre sem rede.', 'The volume is kept in IndexedDB. On the next visit, it opens without the network.'),
          t('A página recebe o progresso por um `BroadcastChannel` e mostra uma barra.', 'The page receives the progress through a `BroadcastChannel` and shows a bar.')
        ],
        note: t('Ele baixa a área toda antes de gerar, com `workerCount: 1`, porque cada worker guardaria a sua cópia. Mais sobre ele em [Relevo e lugares reais](real-places).', 'It downloads the whole area before generating, with `workerCount: 1`, because each worker would keep its own copy. More about it in [Real terrain and places](real-places).')
      },
      {
        title: t('Arquivo aberto pela pessoa', 'File opened by the person'),
        steps: [
          t('Converta o arquivo em um [volume](volume-generator).', 'Convert the file into a [volume](volume-generator).'),
          t('Entregue-o com `ctx.world.setGeneratorData(name, volume)` em um plugin, ou com `engine.setGeneratorData` na página. Todos os chunk workers o recebem.', 'Deliver it with `ctx.world.setGeneratorData(name, volume)` in a plugin, or with `engine.setGeneratorData` on the page. Every chunk worker gets it.'),
          t('No gerador, leia com `generatorData(name)`.', 'In the generator, read it with `generatorData(name)`.'),
          t('Chame `ctx.world.reset()`, ou `engine.regenerateWorld(id)` na página. Os chunks novos já leem o volume novo.', 'Call `ctx.world.reset()`, or `engine.regenerateWorld(id)` on the page. New chunks already read the new volume.')
        ],
        code: [{ label: 'scan.ts', file: 'tomography.ts' }, { label: 'main.ts', file: 'volume.main.ts' }],
        note: t('O [lidar](lidar) funciona assim.', 'The [lidar](lidar) works this way.')
      },
      {
        title: t('Dados ao vivo', 'Live data'),
        intro: t('Para um sensor ou uma simulação que não para, escreva nos chunks carregados com um tempo máximo por passo.', 'For a sensor or a simulation that never stops, write to the loaded chunks with a maximum time per step.'),
        code: [{ label: 'live.plugin.ts', file: 'live.plugin.ts' }],
        note: t('O plugin guarda os voxels por chunk e os aplica de novo em `chunk:ready`. Assim eles voltam quando o chunk sai do alcance e retorna.', 'The plugin keeps the voxels per chunk and applies them again on `chunk:ready`. This way they come back when the chunk leaves the range and returns.')
      }
    ],
    cautions: [
      t('**Toda variável `VITE_` fica visível no navegador.** Se a chave de um serviço passar por ela, restrinja a chave aos seus domínios e defina um limite de uso.', '**Every `VITE_` variable is visible in the browser.** If a service key goes through one, restrict the key to your domains and set a usage limit.'),
      t('**Em uso longo, limite o mapa de pedaços**, apagando os mais antigos.', '**In long use, limit the map of pieces** by deleting the oldest.')
    ],
    related: ['volume-generator', 'world-generator', 'read-and-edit', 'lidar'],
    source: 'engine/runtime/ChunkRuntime.ts'
  },
  {
    id: 'voxel-light',
    lead: t('A luz que cada voxel recebe do céu e das lâmpadas, de 0 a 15. Ela se espalha pelos espaços vazios e perde força a cada passo.', 'The light each voxel gets from the sky and from lamps, from 0 to 15. It spreads through empty space and weakens at every step.'),
    demo: {
      hint: t('Uma sala fechada, vista por cima. Mova a lâmpada e abra a porta.', 'A closed room, seen from above. Move the lamp and open the door.'),
      code: code(`
const cena = voxelScene({
  size: 32, sky: false, target: [16, 0, 16], distance: 40,
  terrain: { openSky: false },  // «sem céu: só as lâmpadas iluminam|no sky: only lamps light it»
  fill(ctx) {
    for (let x = 2; x < 30; x++)
      for (let z = 6; z < 26; z++) {
        ctx.setBlock(x, 0, z, BLOCKS.stone);
        const parede = x === 2 || x === 29 || z === 6 || z === 25 || x === 16;
        if (parede) for (let y = 1; y < 6; y++) ctx.setBlock(x, y, z, BLOCKS.snow);
      }
  }
});
cena.controls.autoRotate = false;
cena.camera.position.set(16, 27, 29);
cena.terrain.uMinLight.value = 0.1;

let lampada = null;
slider('«lâmpada|lamp»', { min: 4, max: 14, value: 11, step: 1 }, (x) => {
  if (lampada) cena.setBlock(lampada, 1, 16, AIR);
  cena.setBlock(x, 1, 16, BLOCKS.glowstone);
  lampada = x;
});

let aberta = false;
const porta = () => {
  aberta = !aberta;
  for (let y = 1; y < 5; y++) for (let z = 13; z < 19; z++) cena.setBlock(16, y, z, aberta ? AIR : BLOCKS.snow);
};
buttons({ '«Abrir ou fechar a porta|Open or close the door»': porta });
porta();`)
    },
    when: t('A engine calcula tudo sozinha, na geração e a cada edição. Você só define quanto cada bloco emite e quanto ele bloqueia.', 'The engine computes everything by itself, at generation and on each edit. You only define how much each block emits and how much it blocks.'),
    runsIn: t('Cada chunk é calculado no chunk worker. As bordas e as edições são resolvidas no engine worker.', 'Each chunk is computed in the chunk worker. Borders and edits are resolved in the engine worker.'),
    entry: "import { blockRegistry } from '@voxel/engine/chunk-worker';",
    sections: [
      { title: t('Exemplo', 'Example'), code: [{ label: 'blocks.ts', text: `blockRegistry.register({
  id: 20, name: 'lamp', color: 0xffcc66, solid: true, opaque: true,
  luminance: 14
});

blockRegistry.register({
  id: 6, name: 'glass', color: 0xbfe6ff, solid: true, transparent: true,
  lightOpacity: 1
});` }] },
      api('Campos do bloco', 'Block fields', [
        e('luminance', 'number', '0', 'Luz emitida, de 0 a 15. Um valor até 1 conta como fração de 15.', 'Emitted light, from 0 to 15. A value up to 1 counts as a fraction of 15.'),
        e('lightOpacity', 'number', '', 'Luz perdida ao entrar no bloco, de 0 a 15. Sem ele, depende de o bloco ser opaco, transparente ou fluido.', 'Light lost when entering the block, from 0 to 15. Without it, it depends on the block being opaque, transparent or fluid.')
      ]),
      table('Como a luz anda', 'How light travels', [t('Luz', 'Light'), t('De onde vem', 'Where it comes from'), t('Como perde força', 'How it weakens')], [
        [t('Do céu', 'Sky'), t('Do topo aberto do mundo', 'From the open top of the world'), t('Desce sem perder nada no vazio. Para os lados, perde 1 por voxel', 'Goes down through empty space without loss. Sideways, it loses 1 per voxel')],
        [t('Das lâmpadas', 'Lamps'), t('De blocos com `luminance`', 'From blocks with `luminance`'), t('Perde 1 por voxel em todas as direções', 'Loses 1 per voxel in every direction')]
      ], t('A luz do céu acompanha a hora do dia. Ela é guardada uma vez, e só o brilho muda, então o pôr do sol não recalcula nada.', 'Sky light follows the time of day. It is stored once, and only the brightness changes, so a sunset recomputes nothing.')),
      table('Na dimensão', 'In the dimension', [t('Campo', 'Field'), t('Efeito', 'Effect')], [
        [t('`hasSkyLight: false`'), t('Mundo fechado: o céu não ilumina', 'Closed world: the sky gives no light')],
        [t('`minLight`'), t('Claridade mínima no escuro total. O padrão é 0,03', 'Minimum brightness in total darkness. The default is 0.03')],
        [t('`alwaysLit`'), t('Mantém a iluminação mesmo com os efeitos desligados', 'Keeps the lighting even with the effects off')]
      ])
    ],
    cautions: [
      t('**O alcance é de 15 voxels, não de 15 metros.** Com voxels pequenos, a lâmpada ilumina menos espaço. No [raymarch](mesh-or-raymarch), as lâmpadas usam outro cálculo.', '**The reach is 15 voxels, not 15 metres.** With small voxels, a lamp lights less space. In [raymarch](mesh-or-raymarch), lamps use another calculation.'),
      t('**Blocos com `id` acima de 127 não emitem nem filtram luz direito.** Use os números menores para lâmpadas e vidros. Ver [Limites atuais](current-limits).', '**Blocks with an `id` above 127 do not emit or filter light properly.** Use smaller numbers for lamps and glass. See [Current limits](current-limits).')
    ],
    related: ['block-surface', 'dimension-registry', 'sky', 'shadow-map'],
    source: 'engine/world/LightEngine.ts'
  },
  {
    id: 'dimension-registry',
    lead: t('Uma dimensão junta um gerador, um céu e uma gravidade. Uma aplicação pode ter várias e trocar entre elas.', 'A dimension joins a generator, a sky and a gravity. An application can have several and switch between them.'),
    demo: {
      hint: t('A mesma pedra em duas dimensões. O salto usa a gravidade de cada uma.', 'The same rock in two dimensions. The jump uses the gravity of each.'),
      code: code(`
dimensionRegistry.register({
  ...DEFAULT_DIMENSION,
  id: 'terra', name: '«Terra|Earth»',
  physics: { gravity: 0.008 },
  atmosphere: { ...DEFAULT_DIMENSION.atmosphere, hasDayNightCycle: false }
});
dimensionRegistry.register({
  ...DEFAULT_DIMENSION,
  id: 'lua', name: '«Lua|Moon»',
  physics: { gravity: 0.0013 },
  atmosphere: {
    ...DEFAULT_DIMENSION.atmosphere,
    daySkyColor: 0x05060a, horizonColor: 0x0b0d14, ambientDayColor: 0x8890a0,
    hasClouds: false, hasDayNightCycle: false, starsVisible: 1
  }
});

const cena = voxelScene({
  size: 32, dimension: 'terra', target: [16, 6, 16], distance: 34,
  fill(ctx) {
    for (let x = 0; x < 32; x++) for (let z = 0; z < 32; z++)
      if (Math.hypot(x - 15.5, z - 15.5) < 12) for (let y = 0; y < 3; y++) ctx.setBlock(x, y, z, BLOCKS.stone);
  }
});

const pedra = voxelObject(4, (ctx) => {
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) for (let z = 0; z < 4; z++) ctx.setBlock(x, y, z, BLOCKS.sand);
});
cena.add(pedra);

let dimensao, y = 0, vy = 0;
const viajar = (id) => {
  dimensao = dimensionRegistry.get(id);
  cena.sky.setDimension(dimensao);
  y = 0; vy = 0.16;
};
viajar('terra');
buttons({ '«Terra|Earth»': () => viajar('terra'), '«Lua|Moon»': () => viajar('lua') });

cena.onFrame((ms) => {
  vy -= dimensao.physics.gravity * ms / 16.7;
  y += vy * ms / 16.7;
  if (y < 0) { y = 0; vy = 0.16; }
  pedra.position.set(16, 5 + y, 16);
  hud(dimensao.name + ' · gravity ' + dimensao.physics.gravity);
});`)
    },
    when: t('Sempre que quiser escolher o gerador, a cor do céu ou a gravidade. Sem registrar nenhuma, a engine usa `DEFAULT_DIMENSION`, com céu de dia e o gerador `default`.', 'Whenever you want to choose the generator, the sky colour or the gravity. Without registering any, the engine uses `DEFAULT_DIMENSION`, with a day sky and the `default` generator.'),
    runsIn: t('Engine worker. Registre dentro de `setup`.', 'Engine worker. Register inside `setup`.'),
    entry: from('dimensionRegistry, DEFAULT_DIMENSION'),
    sections: [
      { title: t('Registrar', 'Registering'), code: [{ label: 'dimensions.ts', file: 'dimension.ts' }] },
      { title: t('Trocar', 'Switching'), intro: t('A troca descarta os chunks atuais e gera os novos.', 'Switching discards the current chunks and generates the new ones.'), code: [{ label: 'travel.plugin.ts', file: 'dimension.plugin.ts' }], list: [
        t('Na abertura, use a opção `initialDimension` do [mundo](world-options).', 'At opening, use the `initialDimension` option of the [world](world-options).'),
        t("Da página, chame `engine.regenerateWorld('moon')`.", "From the page, call `engine.regenerateWorld('moon')`.")
      ] },
      api('Métodos', 'Methods', [
        e('register(dimension)', 'void', '', 'Registra, ou substitui a que tem o mesmo `id`.', 'Registers, or replaces the one with the same `id`.'),
        e('get(id)', 'DimensionDefinition | undefined', '', 'Busca uma. Maiúsculas não importam.', 'Finds one. Case does not matter.'),
        e('has(id)', 'boolean', '', 'Diz se ela existe.', 'Tells whether it exists.'),
        e('getAll()', 'DimensionDefinition[]', '', 'Todas, na ordem do registro.', 'All of them, in registration order.')
      ]),
      api('Campos da dimensão', 'Dimension fields', [
        e('id', 'string', '!', 'Identificador.', 'Identifier.'),
        e('name', 'string', '!', 'Nome para mostrar.', 'Name to show.'),
        e('generatorId', 'string', '!', 'O `id` de um [gerador](world-generator) registrado no chunk worker.', 'The `id` of a [generator](world-generator) registered in the chunk worker.'),
        e('physics', 'DimensionPhysics', '!', '`gravity` por passo, e 0,008 é a normal. Também guarda `friction` e `jumpForce`.', '`gravity` per step, and 0.008 is normal. It also stores `friction` and `jumpForce`.'),
        e('atmosphere', 'DimensionAtmosphere', '!', 'As cores e a luz, na tabela abaixo.', 'The colours and the light, in the table below.'),
        e('spawnPoint', '{ x, y, z, yaw?, pitch? }', '', 'Onde o jogador começa.', 'Where the player starts.')
      ]),
      api('Campos da atmosfera', 'Atmosphere fields', [
        e('daySkyColor, nightSkyColor, horizonColor', 'number', '!', 'Cores do céu.', 'Sky colours.'),
        e('ambientDayColor, ambientNightColor', 'number', '!', 'Cor da luz ambiente.', 'Ambient light colour.'),
        e('ambientIntensity', 'number', '', 'Força da luz ambiente.', 'Ambient light strength.'),
        e('hasDayNightCycle, hasClouds, hasSun, hasMoon', 'boolean', '!', 'O que existe no céu.', 'What exists in the sky.'),
        e('starsVisible', 'number', '', 'Estrelas, de 0 a 1. Sem ele, elas aparecem à noite.', 'Stars, from 0 to 1. Without it, they show at night.'),
        e('sunColor, sunHorizonColor, sunScale', 'number', '0xfff0cf, 0xffa64a, 1.5', 'Sol a pino, sol no horizonte e tamanho.', 'Sun overhead, sun at the horizon and size.'),
        e('fogNear, fogFar, fogColor', 'number', '128, 256', 'A neblina, em blocos. Feche-a antes do fim da região carregada. Sem cor, vale a do horizonte.', 'The fog, in blocks. Close it before the end of the loaded region. Without a colour, the horizon one applies.'),
        e('underwaterFogColor', 'number', '0x001133', 'A cor de dentro da água.', 'The colour inside water.'),
        e('hasSkyLight, minLight, alwaysLit', '', '', 'Ver [Luz dos voxels](voxel-light).', 'See [Voxel light](voxel-light).')
      ])
    ],
    cautions: [
      t('**`world.switchDimension` troca só o mundo.** Use `ctx.switchDimension`, como no exemplo, para levar também o jogador e a gravidade. `friction` e `jumpForce` ficam guardados para a sua aplicação ler.', '**`world.switchDimension` switches only the world.** Use `ctx.switchDimension`, as in the example, to take the player and the gravity along. `friction` and `jumpForce` are stored for your application to read.'),
      t('**Para mostrar dados, use luz neutra:** sem ciclo de dia e com luz ambiente branca. A cor de um voxel não deve mudar com a hora.', '**To show data, use neutral light:** no day cycle and white ambient light. The colour of a voxel should not change with the hour.')
    ],
    related: ['sky', 'voxel-light', 'world-generator', 'procedural-world'],
    source: 'engine/dimension/DimensionRegistry.ts'
  },
  {
    id: 'sky',
    lead: t('O céu, o sol, a lua, as nuvens e a hora do dia. A luz do mundo sai daqui.', 'The sky, the sun, the moon, the clouds and the time of day. The light of the world comes from here.'),
    demo: {
      hint: t('Arraste a hora. A cor e a direção da luz no cubo vêm do céu.', 'Drag the hour. The colour and direction of the light on the cube come from the sky.'),
      code: code(`
const cena = voxelScene({
  size: 16, target: [8, 8, 8], distance: 20,
  fill(ctx) {
    for (let x = 4; x < 12; x++) for (let y = 4; y < 12; y++) for (let z = 4; z < 12; z++) ctx.setBlock(x, y, z, BLOCKS.snow);
  }
});
cena.controls.autoRotate = false;
cena.camera.position.set(26, 5, 16);
cena.camera.fov = 75;
cena.camera.updateProjectionMatrix();

let hora = 8.5;
slider('«hora|hour»', { min: 0, max: 24, value: 8.5, step: 0.25 }, (nova) => { hora = nova; });

cena.onFrame(() => {
  // «dayTime é um ângulo: 0 é o nascer do sol, e meio π é o meio-dia.|dayTime is an angle: 0 is sunrise, and half π is noon.»
  cena.sky.dayTime = (hora - 6) / 24 * Math.PI * 2;
  hud('daylight ' + cena.sky.daylight.toFixed(2));
});`)
    },
    when: t('O mundo cria o dele. Você usa `world.getSky()` para mudar a hora, o [Environment](environment) para nuvens e neblina, e a [dimensão](dimension-registry) para mudar as cores.', 'The world creates its own. You use `world.getSky()` to change the hour, [Environment](environment) for clouds and fog, and the [dimension](dimension-registry) to change the colours.'),
    runsIn: ENGINE_WORKER,
    entry: from('Sky'),
    sections: [
      { title: t('Exemplo', 'Example'), code: [{ label: 'plugin.ts', text: `ctx.world.setTime('sunrise');

const sky = ctx.world.getSky();
ctx.on('render', () => { lamp.visible = sky.daylight < 0.4; });` }] },
      api('Hora', 'Time', [
        e('setTime(phase)', 'void', '', "`'dawn'`, `'noon'`, `'dusk'`, `'midnight'`, os nomes em português, ou um ângulo em texto, como `'1.5'`.", "`'dawn'`, `'noon'`, `'dusk'`, `'midnight'`, the Portuguese names, or an angle as text, such as `'1.5'`."),
        e('dayTime', 'number', 'Math.PI / 2', 'A hora, em radianos. 0 é o nascer do sol, π é o pôr do sol.', 'The hour, in radians. 0 is sunrise, π is sunset.'),
        e('daylight', 'number', '', 'Só leitura: a claridade, de 0,2 à noite a 1 de dia.', 'Read only: the brightness, from 0.2 at night to 1 by day.')
      ], t('Um dia completo dura cerca de 17 minutos, e essa velocidade não tem opção.', 'A full day lasts about 17 minutes, and there is no option for that speed.')),
      api('Objetos', 'Objects', [
        e('directional', 'DirectionalLight', '', 'A luz do sol. Ela ilumina os seus [objetos Three.js](three-objects).', 'The sunlight. It lights your [Three.js objects](three-objects).'),
        e('ambient', 'AmbientLight', '', 'A luz ambiente.', 'The ambient light.'),
        e('sunMesh', 'Mesh', '', 'O disco do sol.', 'The sun disc.'),
        e('domeUniforms', 'uniforms', '', 'Os valores do shader do céu.', 'The values of the sky shader.'),
        e('setDimension(dimension)', 'void', '', 'Aplica as cores de uma dimensão. O mundo já chama na troca.', 'Applies the colours of a dimension. The world already calls it when switching.')
      ])
    ],
    cautions: [
      t("**`world.setTime('stop')` para o mundo todo**, com fluidos e entidades. Para fixar só a hora, use uma dimensão com `hasDayNightCycle: false`, ou escreva `dayTime` a cada quadro.", "**`world.setTime('stop')` stops the whole world**, fluids and entities included. To fix only the hour, use a dimension with `hasDayNightCycle: false`, or write `dayTime` on every frame."),
      t('**Neblina e chão molhado ficam no mundo**, em `setEnvironment` e `setWetness`.', '**Fog and wet ground live in the world**, in `setEnvironment` and `setWetness`.')
    ],
    related: ['environment', 'dimension-registry', 'voxel-light', 'shadow-map'],
    source: 'engine/world/Sky.ts'
  },
  {
    id: 'environment',
    lead: t('O que muda no ar por cima da dimensão: nuvens, luz, neblina e agitação da água.', 'What changes in the air on top of the dimension: clouds, light, fog and water agitation.'),
    demo: {
      hint: t('Arraste de céu limpo para encoberto.', 'Drag from clear sky to overcast.'),
      code: code(`
const cena = voxelScene({
  size: 16, target: [8, 8, 8], distance: 20,
  fill(ctx) {
    for (let x = 4; x < 12; x++) for (let y = 4; y < 12; y++) for (let z = 4; z < 12; z++) ctx.setBlock(x, y, z, BLOCKS.snow);
  }
});
cena.controls.autoRotate = false;
cena.camera.position.set(26, 5, 16);

const «limpo|clear» = clearEnvironment();
const «encoberto|overcast» = { ...«limpo|clear», cloudCover: 0.9, cloudColor: new THREE.Color(0x7c8594), daylight: 0.5 };

slider('«encoberto|overcast»', { min: 0, max: 1, value: 0.5, step: 0.05 }, (valor) => {
  // «Em um mundo completo: ctx.world.setEnvironment(...).|In a full world: ctx.world.setEnvironment(...).»
  cena.sky.environment = blendEnvironment(«limpo|clear», «encoberto|overcast», valor);
});`)
    },
    when: t('Para clima, fumaça, poeira ou qualquer mudança passageira. O que é permanente vai na [dimensão](dimension-registry).', 'For weather, smoke, dust or any passing change. What is permanent goes in the [dimension](dimension-registry).'),
    runsIn: ENGINE_WORKER,
    entry: from('blendEnvironment, clearEnvironment, type Environment'),
    sections: [
      { title: t('Exemplo', 'Example'), intro: t('O comando `/overcast` fecha e abre o céu em cinco segundos.', 'The `/overcast` command closes and opens the sky over five seconds.'), code: [{ label: 'environment.plugin.ts', file: 'environment.plugin.ts' }] },
      api('Funções', 'Functions', [
        e('world.setEnvironment(environment)', 'void', '', 'Aplica e mantém até a próxima chamada. `null` volta à dimensão.', 'Applies it and keeps it until the next call. `null` goes back to the dimension.'),
        e('blendEnvironment(from, to, t)', 'Environment', '', 'Um ponto da passagem entre dois estados: 0 é o primeiro e 1, o segundo.', 'A point of the transition between two states: 0 is the first and 1 the second.'),
        e('clearEnvironment()', 'Environment', '', 'Um estado que não muda nada.', 'A state that changes nothing.')
      ]),
      api('Campos', 'Fields', [
        e('cloudCover', 'number', '0', 'Nuvens, de 0 a 1. Acima de 0,85, escondem o sol e a lua.', 'Clouds, from 0 to 1. Above 0.85, they hide the sun and the moon.'),
        e('cloudColor, skyColor', 'Color | null', 'null', 'Cor que se mistura às nuvens e ao céu.', 'Colour mixed into the clouds and the sky.'),
        e('fogNear, fogFar', 'number | null', 'null', 'Começo e fim da neblina, em blocos.', 'Start and end of the fog, in blocks.'),
        e('fogColor', 'Color | null', 'null', 'A cor da neblina.', 'The colour of the fog.'),
        e('daylight', 'number', '1', 'Multiplica a luz do sol e a ambiente.', 'Multiplies the sunlight and the ambient light.'),
        e('flash', 'number', '0', 'Clarão no céu inteiro, de 0 a 1.', 'Flash across the whole sky, from 0 to 1.'),
        e('waterRoughness', 'number', '0', 'Agitação da superfície da água, de 0 a 1.', 'Agitation of the water surface, from 0 to 1.')
      ], t('Com `null`, vale o valor da dimensão.', 'With `null`, the value of the dimension applies.'))
    ],
    cautions: [
      t('**Um campo `null` de um dos lados não se mistura:** vale o do destino desde o começo. Dê valor aos dois para uma passagem suave.', '**A field that is `null` on one side does not blend:** the destination applies from the start. Give both a value for a smooth transition.')
    ],
    related: ['sky', 'dimension-registry', 'procedural-world', 'engine-context'],
    source: 'engine/world/Environment.ts'
  },
  {
    id: 'thread-types',
    lead: t('O formato das mensagens que a engine troca com os workers. Útil para quem embrulha um worker ou lê um chunk por dentro.', 'The format of the messages the engine exchanges with the workers. Useful if you wrap a worker or read a chunk from the inside.'),
    when: t('Em [Carregamento assíncrono](async-voxels), no evento `chunk:ready` e em ferramentas suas. Em um gerador ou plugin comum, você não precisa destes tipos.', 'In [Asynchronous loading](async-voxels), in the `chunk:ready` event and in tools of your own. In an ordinary generator or plugin, you do not need these types.'),
    runsIn: t('São só tipos: somem ao compilar.', 'They are only types: they vanish when compiled.'),
    entry: "import type { ChunkJobData, WorkerResponse, ChunkReadyEvent } from '@voxel/engine/worker';",
    sections: [
      {
        title: t('O caminho de um chunk', 'The path of a chunk'),
        steps: [
          t('O engine worker envia um `ChunkJobData` a um chunk worker livre.', 'The engine worker sends a `ChunkJobData` to a free chunk worker.'),
          t('O chunk worker responde com um `WorkerResponse`. As listas mudam de dono, sem cópia.', 'The chunk worker answers with a `WorkerResponse`. The lists change owner, without a copy.'),
          t('O mundo guarda os voxels e emite `chunk:ready` com um `ChunkReadyEvent`.', 'The world stores the voxels and emits `chunk:ready` with a `ChunkReadyEvent`.')
        ]
      },
      api('ChunkJobData, o pedido', 'ChunkJobData, the request', [
        e('chunkKey', 'string', '', 'Identifica o chunk. Volta igual na resposta.', 'Identifies the chunk. It comes back unchanged in the answer.'),
        e('startX, endX, startY, endY, startZ, endZ', 'number', '', 'Os limites no mundo.', 'The limits in the world.'),
        e('size, height', 'number', '', 'O lado, em voxels. Os dois são iguais.', 'The side, in voxels. Both are the same.'),
        e('worldParams', 'WorldParams', '', '`seed`, `worldType` (o gerador) e `terrain`.', '`seed`, `worldType` (the generator) and `terrain`.'),
        e('voxelsPerBlock', 'number', '1', 'A escala do mundo.', 'The world scale.'),
        e('existingBlocks', 'Int16Array', '', 'Presente quando é só para refazer a malha de um chunk que já existe.', 'Present when the request only rebuilds the mesh of an existing chunk.'),
        e('buildMesh, voxelsOnly', 'boolean', '', 'Se a resposta precisa de malha, ou só de voxels para o raymarch.', 'Whether the answer needs a mesh, or only voxels for raymarch.'),
        e('neighbourBorderBlocks', 'ChunkBorders', '', 'As faces dos vizinhos que encostam neste chunk.', 'The faces of the neighbours that touch this chunk.')
      ]),
      { title: t('Outras mensagens', 'Other messages'), intro: t('`ChunkWorkerRequest` também pode ser um dado para os geradores (`generator-data`) ou uma desistência (`cancel`). Quando o gerador falha, a resposta é só `{ chunkKey, error }`.', '`ChunkWorkerRequest` can also be data for the generators (`generator-data`) or a cancellation (`cancel`). When the generator fails, the answer is just `{ chunkKey, error }`.') },
      api('WorkerResponse, a resposta', 'WorkerResponse, the answer', [
        e('chunkKey', 'string', '', 'O mesmo do pedido.', 'The same as in the request.'),
        e('chunkData', 'ChunkDataResult', '', 'Os limites, `blocks` e `waterLevels`.', 'The limits, `blocks` and `waterLevels`.'),
        e('borders', 'ChunkBorders', '', 'As seis faces deste chunk.', 'The six faces of this chunk.'),
        e('opaque, water', 'GeometryData', '', 'As malhas do terreno e dos fluidos.', 'The meshes of the terrain and of the fluids.'),
        e('light', 'Uint8Array', '', 'A luz: céu nos 4 bits altos, lâmpadas nos 4 baixos.', 'The light: sky in the high 4 bits, lamps in the low 4.'),
        e('uniform', 'number', '', 'O bloco, quando o chunk inteiro é de um só. A engine então divide a memória dele.', 'The block, when the whole chunk is made of one. The engine then shares its memory.')
      ]),
      api('GeometryData, a malha', 'GeometryData, the mesh', [
        e('positions, normals, colors', 'Float32Array', '', '3 valores por vértice.', '3 values per vertex.'),
        e('uvs, light', 'Float32Array', '', '2 valores por vértice. Em `light`, céu e lâmpadas, de 0 a 1.', '2 values per vertex. In `light`, sky and lamps, from 0 to 1.'),
        e('ao, isWater, creationTime', 'Float32Array', '', '1 valor por vértice.', '1 value per vertex.'),
        e('vertices', 'Uint32Array', '', 'Os índices dos triângulos, 3 por triângulo.', 'The triangle indices, 3 per triangle.')
      ]),
      api('ChunkReadyEvent, o aviso', 'ChunkReadyEvent, the notice', [
        e('key', 'string', '', 'A chave do chunk.', 'The chunk key.'),
        e('data', 'ChunkDataResult', '', 'Os voxels dele. Leia, mas escreva por [métodos do mundo](read-and-edit).', 'Its voxels. Read them, but write through [world methods](read-and-edit).'),
        e('chunkSize', 'number', '', 'Voxels por lado.', 'Voxels per side.')
      ])
    ],
    cautions: [
      t('**`blocks` está na ordem Y, Z, X.** O índice é `(y * size + z) * size + x`, a partir do início do chunk.', '**`blocks` is in Y, Z, X order.** The index is `(y * size + z) * size + x`, counted from the chunk start.'),
      t('**As mensagens de fluido não são públicas.** Ver [runFluidWorker](run-fluid-worker).', '**The fluid messages are not public.** See [runFluidWorker](run-fluid-worker).')
    ],
    related: ['run-chunk-worker', 'async-voxels', 'chunk-data', 'events'],
    source: 'engine/types.ts'
  }
];
