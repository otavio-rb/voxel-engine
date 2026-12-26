import type { ModulePage } from '../types';
import { api, code, e, t, table } from '../write';

const from = (names: string) => `import { ${names} } from '@voxel/engine/chunk-worker';`;

export const FLUIDS: ModulePage[] = [
  {
    id: 'choose-fluid',
    lead: t('A engine tem três formas de mover água, e cada uma serve para um caso. Esta página ajuda a escolher.', 'The engine has three ways to move water, and each suits one case. This page helps you choose.'),
    demo: {
      hint: t('A mesma água nos três simuladores. Troque de modelo e compare onde ela para.', 'The same water in the three simulators. Switch models and compare where it stops.'),
      code: code(`
const N = 24;
const cena = voxelScene({ size: N, sky: false, target: [12, 4, 12], distance: 36, fill: () => {} });
cena.controls.autoRotate = false;
cena.camera.position.set(34, 22, 32);
const { chunk, world } = cena;

const colocar = (x, y, z, id, nivel) => {
  const indice = (y * N + z) * N + x;
  chunk.blocks[indice] = id;
  chunk.waterLevels[indice] = nivel;
};

const modelos = {
  // «A água nasce no topo e perde força a cada voxel.|Water starts at the top and weakens at every voxel.»
  scalar: () => {
    const dentro = (x, y, z) => x >= 0 && x < N && y >= 0 && y < N && z >= 0 && z < N;
    const acesso = {
      getBlock: (x, y, z) => dentro(x, y, z) ? chunk.getBlock(x, y, z) : BLOCKS.stone,
      getWaterLevel: (x, y, z) => dentro(x, y, z) ? chunk.waterLevels[(y * N + z) * N + x] : 0,
      setBlockAndWater: (x, y, z, id, nivel) => dentro(x, y, z) && colocar(x, y, z, id, nivel)
    };
    return () => WaterSimulator.stepChunk(chunk.getData(), N, acesso);
  },

  // «Voxels inteiros de água, que caem e rolam.|Whole voxels of water, which fall and roll.»
  cellular_automata: () => {
    const automato = new FluidCellularAutomata(world);
    automato.wakeArea(0, 0, 0, N - 1, N - 1, N - 1);
    return () => automato.step();
  },

  // «Cada célula guarda de 0 a 255, e o total nunca muda.|Each cell stores 0 to 255, and the total never changes.»
  volume: () => {
    const fluido = new FluidVolume();
    const cadaCelula = (funcao) => {
      for (let y = 0; y < N; y++) for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) funcao(x, y, z);
    };
    const tijolos = new Map();
    cadaCelula((x, y, z) => {
      const chave = [x >> 3, y >> 3, z >> 3].join();
      if (!tijolos.has(chave)) tijolos.set(chave, [new Int16Array(512), new Uint8Array(512)]);
      const i = ((y & 7) * 8 + (z & 7)) * 8 + (x & 7), de = (y * N + z) * N + x;
      tijolos.get(chave)[0][i] = chunk.blocks[de];
      tijolos.get(chave)[1][i] = chunk.waterLevels[de];
    });
    tijolos.forEach((dados, chave) => fluido.load(...chave.split(',').map(Number), ...dados, true));
    return () => {
      fluido.step();
      fluido.takeRequests();
      cadaCelula((x, y, z) => colocar(x, y, z, fluido.idAt(x, y, z), fluido.levelAt(x, y, z)));
    };
  }
};

let passo = () => {};
const usar = (nome) => {
  for (let y = 0; y < N; y++) for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const dentro = z > 5 && z < 18;
    const beirada = z === 6 || z === 17 || x === 0 || x === N - 1;
    const chao = (x < 7 ? 8 : 0) + (beirada ? 2 : 0);
    const agua = x > 2 && x < 7 && z > 8 && z < 15 && y > 8 && y < (nome === 'scalar' ? 10 : 15);
    colocar(x, y, z, dentro && y <= chao ? BLOCKS.stone : agua ? BLOCKS.water : AIR, agua ? 255 : 0);
  }
  cena.rebuild();
  passo = modelos[nome]();
  hud(nome);
};
buttons({ scalar: () => usar('scalar'), cellular_automata: () => usar('cellular_automata'), volume: () => usar('volume') });
usar('cellular_automata');

let espera = 0;
cena.onFrame((ms) => {
  espera += ms;
  if (espera < 60) return;
  espera = 0;
  passo();
  cena.rebuild();
});`)
    },
    when: t('Antes de ligar água em um mundo. A escolha vai na opção `fluidSimulation` do [mundo](world-options).', 'Before turning on water in a world. The choice goes in the `fluidSimulation` option of the [world](world-options).'),
    sections: [
      table('Comparação', 'Comparison', [t('Modo', 'Mode'), t('Como a água se move', 'How the water moves'), t('Use quando', 'Use it when')], [
        [t("`'scalar'`"), t('Nasce em uma fonte e perde força a cada voxel, até 8 de distância', 'Starts at a source and weakens at every voxel, up to 8 away'), t('Os blocos são grandes e o visual é o clássico', 'Blocks are large and the look is the classic one')],
        [t("`'cellular_automata'`"), t('Em voxels inteiros, que caem, rolam e param', 'In whole voxels, which fall, roll and stop'), t('Os voxels são pequenos e o volume é moderado', 'Voxels are small and the volume is moderate')],
        [t("`'volume'`"), t('Cada célula guarda de 0 a 255, e o total se conserva', 'Each cell stores 0 to 255, and the total is conserved'), t('A quantidade de água importa, ou há muita', 'The amount of water matters, or there is a lot')],
        [t("`'none'`"), t('Parada', 'Still'), t('O mundo não precisa de água viva', 'The world does not need live water')]
      ]),
      table('O que cada um pede', 'What each one needs', [t('Modo', 'Mode'), t('Onde roda', 'Where it runs'), t('Precisa de', 'Needs')], [
        [t("`'scalar'`"), t('Engine worker'), t('Nada', 'Nothing')],
        [t("`'cellular_automata'`"), t('Engine worker'), t('Nada. Ver [FluidCellularAutomata](fluid-ca)', 'Nothing. See [FluidCellularAutomata](fluid-ca)')],
        [t("`'volume'`"), t('Um worker próprio', 'A worker of its own'), t('Raymarch e `createFluidWorker`. Ver [runFluidWorker](run-fluid-worker)', 'Raymarch and `createFluidWorker`. See [runFluidWorker](run-fluid-worker)')]
      ], t("Sem a opção, a engine usa `'cellular_automata'` quando `voxelsPerBlock` é maior que 1, e `'scalar'` nos outros casos.", "Without the option, the engine uses `'cellular_automata'` when `voxelsPerBlock` is above 1, and `'scalar'` otherwise.")),
      { title: t('Trocar em execução', 'Switching while running'), intro: t('O comando `/fluid` troca o modo, liga, desliga, apaga os fluidos ou acorda os que estão perto. Ver [Comandos prontos](built-in-commands).', 'The `/fluid` command switches the mode, turns it on or off, removes the fluids or wakes those nearby. See [Built-in commands](built-in-commands).') }
    ],
    cautions: [
      t("**`'volume'` sem raymarch ou sem o worker vira `'cellular_automata'`.** A engine avisa no console e continua.", "**`'volume'` without raymarch or without the worker becomes `'cellular_automata'`.** The engine warns in the console and goes on."),
      t('**Nenhum dos três calcula ondas, pressão ou tempo real.** Para estudos, leia os limites em [Simulação de fluidos](fluid-lab).', '**None of the three computes waves, pressure or real time.** For studies, read the limits in [Fluid simulation](fluid-lab).')
    ],
    related: ['register-fluid', 'fluid-ca', 'fluid-volume', 'world-options'],
    source: 'engine/world/ProceduralWorld.ts'
  },
  {
    id: 'register-fluid',
    lead: t('Um fluido é um bloco com `fluid: true`. Você define a cor, a pressa e o que acontece quando ele toca outro.', 'A fluid is a block with `fluid: true`. You define its colour, its speed and what happens when it touches another.'),
    demo: {
      hint: t('Duas nascentes se encontram. Onde o ácido toca a água, nasce gelo.', 'Two springs meet. Where the acid touches the water, ice is born.'),
      code: code(`
const acido = 40, nascenteDeAgua = 41, nascenteDeAcido = 42;

blockRegistry.register({
  id: acido, name: '«ácido|acid»', color: 0x9be22d,
  solid: false, opaque: false, transparent: true, fluid: true, flows: true,
  fluidConfig: {
    viscosity: 2,  // «anda um passo sim, um não|moves every other step»
    reactions: { [BLOCKS.water]: { selfBecomes: AIR, neighborBecomes: BLOCKS.ice } }
  }
});
blockRegistry.register({
  id: nascenteDeAgua, name: 'spring', color: 0x1c5fa8,
  fluidConfig: { isSpring: true, emitsFluidId: BLOCKS.water }
});
blockRegistry.register({
  id: nascenteDeAcido, name: 'acid spring', color: 0x5c8a10,
  fluidConfig: { isSpring: true, emitsFluidId: acido }
});

const N = 32;
const cena = voxelScene({
  size: N, sky: false, target: [16, 5, 16], distance: 28,
  fill(ctx) {
    for (let x = 10; x < 22; x++) for (let z = 11; z < 21; z++) {
      const beirada = x === 10 || x === 21 || z === 11 || z === 20;
      for (let y = 0; y < (beirada ? 5 : 1); y++) ctx.setBlock(x, y, z, BLOCKS.basalt);
    }
    ctx.setBlock(13, 11, 16, nascenteDeAgua);
    ctx.setBlock(18, 11, 16, nascenteDeAcido);
  }
});
cena.controls.autoRotate = false;
cena.camera.position.set(24, 17, 34);

const automato = new FluidCellularAutomata(cena.world, { maxUpdatesPerTick: 800 });
automato.addSpring(13, 11, 16);
automato.addSpring(18, 11, 16);

const contar = (id) => cena.chunk.blocks.reduce((soma, b) => soma + (b === id), 0);
cena.onTick((ms) => {
  automato.update(ms);
  const gelo = contar(BLOCKS.ice);
  if (gelo > 60) automato.enabled = false;  // «chega: sem saída, a poça cresce para sempre|enough: with no way out, the pool grows forever»
  hud('«gelo|ice»: ' + gelo);
});`)
    },
    when: t('Para água, lava, óleo, lama ou qualquer coisa que escorra. Registre nos mesmos lugares dos outros [blocos](block-registry).', 'For water, lava, oil, mud or anything that flows. Register it in the same places as the other [blocks](block-registry).'),
    runsIn: t('No chunk worker, no engine worker e, com o modo por volume, também no worker de fluido.', 'In the chunk worker, in the engine worker and, with the volume mode, in the fluid worker too.'),
    entry: from('blockRegistry, AIR'),
    sections: [
      { title: t('Exemplo', 'Example'), code: [{ label: 'fluid.blocks.ts', file: 'fluid.blocks.ts' }] },
      api('Campos do bloco', 'Block fields', [
        e('fluid', 'boolean', 'false', 'É um fluido.', 'It is a fluid.'),
        e('flows', 'boolean', 'false', "Anda no modo `'scalar'`.", "Moves in the `'scalar'` mode."),
        e('swimmable', 'boolean', 'false', 'O jogador nada nele.', 'The player swims in it.'),
        e('luminance', 'number', '0', 'Luz emitida. Ver [Luz dos voxels](voxel-light).', 'Emitted light. See [Voxel light](voxel-light).')
      ], t('Use também `solid: false`. Os demais campos estão em [blockRegistry](block-registry).', 'Also use `solid: false`. The other fields are in [blockRegistry](block-registry).')),
      api('fluidConfig', 'fluidConfig', [
        e('viscosity', 'number', '1', 'Passos entre dois movimentos. 1 é água, 3 é lava.', 'Steps between two moves. 1 is water, 3 is lava.'),
        e('isSpring', 'boolean', 'false', 'O bloco é uma nascente e solta fluido sem parar.', 'The block is a spring and releases fluid without stopping.'),
        e('emitsFluidId', 'number', '', 'O fluido que a nascente solta. Sem ele, não sai nada.', 'The fluid the spring releases. Without it, nothing comes out.'),
        e('reactions', '{ [id]: rule }', '', 'O que acontece ao tocar cada bloco. A chave é o id do outro.', 'What happens when touching each block. The key is the id of the other.')
      ]),
      api('Regra de reação', 'Reaction rule', [
        e('selfBecomes', 'number', 'AIR', 'No que este fluido se transforma.', 'What this fluid turns into.'),
        e('neighborBecomes', 'number', 'AIR', 'No que o outro se transforma.', 'What the other turns into.'),
        e('particleColor', 'number', '0xeef2f7', 'A cor do vapor.', 'The colour of the steam.')
      ])
    ],
    cautions: [
      t('**Dê uma saída à água de uma nascente.** Sem saída, a poça cresce sem parar, e o custo cresce com ela.', '**Give the water of a spring a way out.** Without one, the pool grows without stopping, and so does the cost.'),
      t('**Escreva a reação nos dois fluidos.** Só o que se move confere a tabela, e qualquer um pode chegar primeiro.', '**Write the reaction in both fluids.** Only the one that moves checks its table, and either can arrive first.'),
      t('**Água solta por nascentes some com o chunk.** Quando ele sai do alcance e volta, a nascente recomeça.', '**Water released by springs vanishes with the chunk.** When it leaves the range and comes back, the spring starts over.')
    ],
    related: ['choose-fluid', 'block-registry', 'fluid-ca', 'voxel-light'],
    source: 'engine/blocks/BlockRegistry.ts'
  },
  {
    id: 'fluid-ca',
    lead: t('O autômato celular: move a água voxel a voxel, e esquece o que ficou parado.', 'The cellular automaton: moves water voxel by voxel, and forgets what stays still.'),
    demo: {
      hint: t('A água cai de um degrau para o outro. Quando ela assenta, as células ativas chegam a zero e o custo some.', 'Water falls from one step to the next. When it settles, active cells reach zero and the cost disappears.'),
      code: code(`
const N = 32;
const cena = voxelScene({
  size: N, sky: false, target: [14, 5, 16], distance: 44,
  fill(ctx) {
    for (let x = 4; x < 26; x++) for (let z = 9; z < 23; z++) {
      const degrau = x < 10 ? 10 : x < 16 ? 5 : 0;
      const beirada = z === 9 || z === 22 || x === 4 || x === 25;
      for (let y = 0; y <= degrau + (beirada ? 3 : 0); y++) ctx.setBlock(x, y, z, beirada ? BLOCKS.basalt : BLOCKS.stone);
    }
  }
});
cena.controls.autoRotate = false;
cena.camera.position.set(36, 26, 42);

const automato = new FluidCellularAutomata(cena.world, { tickIntervalMs: 40 });

const despejar = () => {
  for (let x = 6; x < 10; x++) for (let y = 12; y < 24; y++) for (let z = 12; z < 20; z++) {
    cena.world.setBlockFast(x, y, z, BLOCKS.water);
    automato.wakeVoxel(x, y, z);  // «sem isto, a água ficaria parada no ar|without this, the water would hang in the air»
  }
};
despejar();
buttons({ '«Despejar mais|Pour more»': despejar });

cena.onTick((ms) => {
  automato.update(ms);
  hud('activeCount: ' + automato.activeCount);
});`)
    },
    when: t("Com `fluidSimulation: 'cellular_automata'`. A engine já cria e atualiza o dela, em `ctx.world.fluidCA`. Você só o chama para acordar água depois de uma edição em lote.", "With `fluidSimulation: 'cellular_automata'`. The engine already creates and updates its own, in `ctx.world.fluidCA`. You only call it to wake water after a batch edit."),
    runsIn: t('Engine worker. A classe é interna: chegue a ela por `ctx.world.fluidCA`.', 'Engine worker. The class is internal: reach it through `ctx.world.fluidCA`.'),
    entry: 'const automaton = ctx.world.fluidCA;',
    sections: [
      {
        title: t('O que cada célula tenta', 'What each cell tries'),
        steps: [
          t('Reagir com um vizinho, se houver uma [regra](register-fluid).', 'React with a neighbour, if there is a [rule](register-fluid).'),
          t('Cair um voxel.', 'Fall one voxel.'),
          t('Descer na diagonal.', 'Go down diagonally.'),
          t('Andar para o lado, só se houver um degrau perto ou água por cima.', 'Move sideways, only if there is a drop nearby or water on top.'),
          t('Sem nada a fazer, dormir.', 'With nothing to do, sleep.')
        ]
      },
      api('Métodos', 'Methods', [
        e('wakeVoxel(x, y, z)', 'void', '', 'Acorda uma célula de fluido.', 'Wakes one fluid cell.'),
        e('wakeNeighbors(x, y, z)', 'void', '', 'Acorda as 26 em volta. `setBlockAt` já chama.', 'Wakes the 26 around it. `setBlockAt` already calls it.'),
        e('wakeRadius(x, y, z, radius)', 'void', '', 'Acorda uma esfera.', 'Wakes a sphere.'),
        e('wakeArea(minX, minY, minZ, maxX, maxY, maxZ)', 'void', '', 'Acorda uma caixa.', 'Wakes a box.'),
        e('addSpring(x, y, z), removeSpring(x, y, z)', 'void', '', 'Marca ou desmarca uma nascente. Ao gerar um chunk e com `setBlockAt`, isso é automático.', 'Marks or unmarks a spring. When a chunk is generated and with `setBlockAt`, this is automatic.'),
        e('step()', 'void', '', 'Um passo, agora.', 'One step, now.'),
        e('clear()', 'void', '', 'Esquece células ativas e nascentes. Os voxels ficam.', 'Forgets active cells and springs. The voxels stay.')
      ]),
      api('Propriedades', 'Properties', [
        e('enabled', 'boolean', 'true', 'Pausa ou retoma.', 'Pauses or resumes.'),
        e('activeCount', 'number', '', 'Células que ainda se movem.', 'Cells still moving.'),
        e('springCount', 'number', '', 'Nascentes conhecidas.', 'Known springs.'),
        e('particles', 'VoxelParticles | null', '', 'Quem desenha o vapor das reações.', 'Who draws the steam of reactions.')
      ]),
      api('Opções', 'Options', [
        e('tickIntervalMs', 'number', '40', 'Tempo entre passos. No mundo, é `fluidTickIntervalMs`.', 'Time between steps. In the world, it is `fluidTickIntervalMs`.'),
        e('maxUpdatesPerTick', 'number', '3000', 'Células por passo. O resto fica para o seguinte. No mundo, é `fluidMaxUpdatesPerTick`.', 'Cells per step. The rest waits for the next one. In the world, it is `fluidMaxUpdatesPerTick`.')
      ])
    ],
    cautions: [
      t('**Um voxel de água não se divide.** Uma superfície grande pode parar com um degrau de um voxel, e um punhado de água em chão plano vira um montinho. Para um nível contínuo, use o [volume](fluid-volume).', '**A voxel of water does not split.** A large surface may stop with a one-voxel step, and a little water on flat ground becomes a small heap. For a continuous level, use the [volume](fluid-volume).')
    ],
    related: ['choose-fluid', 'register-fluid', 'read-and-edit', 'fluid-volume'],
    source: 'engine/physics/FluidCellularAutomata.ts'
  },
  {
    id: 'fluid-volume',
    lead: t('Água com quantidade: cada célula guarda de 0 a 255, e mover é tirar de uma e pôr em outra. Nada se cria nem se perde.', 'Water with a quantity: each cell stores 0 to 255, and moving means taking from one and putting in another. Nothing is created or lost.'),
    demo: {
      hint: t('Um tanque com um obstáculo. O volume embaixo não muda, por mais que a água se espalhe.', 'A tank with an obstacle. The volume below does not change, however far the water spreads.'),
      code: code(`
const N = 32, H = 16;
const cena = view3D({ target: [16, 3, 16], distance: 46, autoRotate: false });

const fluido = new FluidVolume();
const montar = () => {
  fluido.clear();
  // «O domínio chega em tijolos de 8 × 8 × 8 células.|The domain arrives in bricks of 8 × 8 × 8 cells.»
  for (let bx = 0; bx < N / 8; bx++) for (let by = 0; by < H / 8; by++) for (let bz = 0; bz < N / 8; bz++) {
    const ids = new Int16Array(512).fill(AIR), niveis = new Uint8Array(512);
    if (bx === 0 && bz === 1) { ids.fill(BLOCKS.water); niveis.fill(255); }
    if (bx === 2 && bz === 1 && by === 0) ids.fill(BLOCKS.stone);
    fluido.load(bx, by, bz, ids, niveis, true);
  }
};
montar();
const inicial = fluido.volume;
buttons({ '«Recomeçar|Restart»': montar });

const cubo = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5);
const agua = new THREE.InstancedMesh(cubo, new THREE.MeshLambertMaterial({ color: 0x3f9bf0 }), N * H * N);
agua.frustumCulled = false;
cena.add(agua);

const pedra = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8), new THREE.MeshLambertMaterial({ color: 0x8a8d93 }));
pedra.position.set(20, 4, 12);
cena.add(pedra);
const fundo = new THREE.Mesh(new THREE.BoxGeometry(N, 1, N), new THREE.MeshLambertMaterial({ color: 0x3a3a42 }));
fundo.position.set(N / 2, -0.55, N / 2);
cena.add(fundo);

const matriz = new THREE.Matrix4();
let espera = 0;
cena.onFrame((ms) => {
  espera += ms;
  if (espera < 40) return;
  espera = 0;

  fluido.step();
  fluido.takeRequests();  // «fora do tanque não há nada, e isso vale como parede|there is nothing outside the tank, and that counts as a wall»

  let total = 0;
  for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) for (let y = 0; y < H; y++) {
    const nivel = fluido.levelAt(x, y, z);
    if (nivel > 0) agua.setMatrixAt(total++, matriz.makeScale(1, nivel / 255, 1).setPosition(x, y, z));
  }
  agua.count = total;
  agua.instanceMatrix.needsUpdate = true;
  hud('volume: ' + fluido.volume + ' / ' + inicial + ' · activeCount: ' + fluido.activeCount);
});`)
    },
    when: t("Quando a quantidade importa: medir, ensinar, comparar terrenos. Dentro de um mundo, basta `fluidSimulation: 'volume'`. Sozinho, ele roda sem mundo nem jogador, como no [laboratório](fluid-lab).", "When the amount matters: measuring, teaching, comparing terrains. Inside a world, `fluidSimulation: 'volume'` is enough. On its own, it runs without a world or player, as in the [lab](fluid-lab)."),
    runsIn: t('Em qualquer thread. Em domínios grandes, prefira um worker.', 'In any thread. For large domains, prefer a worker.'),
    entry: "import { FluidVolume } from './engine/physics/FluidVolume';",
    sections: [
      { title: t('Exemplo: litros em um recipiente', 'Example: litres in a container'), code: [{ label: 'litres.ts', file: 'fluid.volume.ts' }] },
      api('Montar e editar', 'Building and editing', [
        e('load(bx, by, bz, ids, levels, wake?)', 'void', '', 'Entrega um tijolo de 8³ células, na ordem `(y * 8 + z) * 8 + x`. Ele chega dormindo, a não ser com `wake` ou com uma nascente dentro.', 'Delivers a brick of 8³ cells, in the order `(y * 8 + z) * 8 + x`. It arrives asleep, unless `wake` is set or it holds a spring.'),
        e('edit(x, y, z, id, level)', 'void', '', 'Muda uma célula e acorda a região.', 'Changes one cell and wakes the region.'),
        e('remove(bx, by, bz), clear()', 'void', '', 'Tira um tijolo, ou todos.', 'Removes one brick, or all.'),
        e('wakeBrick(bx, by, bz)', 'void', '', 'Acorda um tijolo.', 'Wakes a brick.')
      ]),
      api('Rodar e ler', 'Running and reading', [
        e('step()', 'void', '', 'Um passo.', 'One step.'),
        e('levelAt(x, y, z)', 'number', '', 'O nível, de 0 a 255, ou -1 onde não há tijolo.', 'The level, from 0 to 255, or -1 where there is no brick.'),
        e('idAt(x, y, z)', 'number', '', 'O bloco da célula.', 'The block of the cell.'),
        e('takeChanges()', 'FluidBricks | null', '', 'Os tijolos que mudaram desde a última chamada.', 'The bricks that changed since the last call.'),
        e('takeRequests()', 'number[]', '', 'Os tijolos que faltam e que a água alcançou, três números por tijolo. Responda com `load`.', 'The missing bricks the water has reached, three numbers per brick. Answer with `load`.'),
        e('takeReactions()', 'FluidReactionEvent[]', '', 'As reações do período, para desenhar vapor.', 'The reactions of the period, to draw steam.')
      ]),
      api('Contas', 'Accounting', [
        e('volume', 'number', '', 'A soma de todos os níveis. Divida por 255 para ter células cheias.', 'The sum of all levels. Divide by 255 to get full cells.'),
        e('emitted', 'number', '', 'O que as nascentes criaram.', 'What the springs created.'),
        e('consumed', 'number', '', 'O que reações e edições tiraram. Fica negativo quando uma edição põe água.', 'What reactions and edits removed. It is negative when an edit adds water.'),
        e('activeCount, brickCount', 'number', '', 'Tijolos acordados e tijolos na memória.', 'Awake bricks and bricks in memory.')
      ]),
      {
        title: t('O que acontece em um passo', 'What happens in one step'),
        list: [
          t('**Queda.** A água desce até 4 células.', '**Fall.** Water goes down up to 4 cells.'),
          t('**Nivelamento.** Entre vizinhas com água, passa metade da diferença.', '**Levelling.** Between neighbours with water, half the difference moves.'),
          t('**Espalhamento.** Em chão plano, uma célula só se divide com mais de 160. Sem isso, um balde viraria uma película sem fim.', '**Spreading.** On flat ground, a cell only splits above 160. Without this, a bucket would become an endless film.'),
          t('**Sono.** Um tijolo que passa 12 passos sem mudar dorme e deixa de custar.', '**Sleep.** A brick that goes 12 steps without changing sleeps and stops costing.')
        ]
      }
    ],
    cautions: [
      t('**A classe ainda não é exportada pelo pacote.** Dentro do repositório, importe pelo caminho do arquivo.', '**The class is not exported by the package yet.** Inside the repository, import it by its file path.'),
      t('**Um tijolo que falta vale como parede.** Isso segura a água na borda do que já carregou.', '**A missing brick counts as a wall.** This holds the water at the edge of what has loaded.')
    ],
    related: ['choose-fluid', 'run-fluid-worker', 'fluid-lab', 'register-fluid'],
    source: 'engine/physics/FluidVolume.ts'
  },
  {
    id: 'run-fluid-worker',
    lead: t('Roda a água por volume em uma thread própria, e devolve ao mundo só o que mudou.', 'Runs volume water in a thread of its own, and returns to the world only what changed.'),
    demo: {
      hint: t('Um worker de fluido de verdade. Atrase a resposta da página: ele espera, em vez de formar fila.', 'A real fluid worker. Delay the page answer: it waits, instead of building a queue.'),
      code: code(`
const N = 32;
const worker = fluidWorker();  // «o mesmo que new Worker(...) do seu arquivo|the same as new Worker(...) on your file»
const cena = view3D({ target: [16, 1, 16], distance: 42, autoRotate: false });

const cubo = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5);
const agua = new THREE.InstancedMesh(cubo, new THREE.MeshLambertMaterial({ color: 0x3f9bf0 }), 512 * 16);
agua.frustumCulled = false;
cena.add(agua);

const tanque = new Map();
const desenhar = () => {
  const matriz = new THREE.Matrix4();
  let total = 0;
  tanque.forEach(([bx, by, bz, valores]) => valores.forEach((nivel, i) => {
    if (nivel > 0) agua.setMatrixAt(total++, matriz.makeScale(1, nivel / 255, 1)
      .setPosition(bx * 8 + (i & 7), by * 8 + (i >> 6), bz * 8 + ((i >> 3) & 7)));
  }));
  agua.count = total;
  agua.instanceMatrix.needsUpdate = true;
};

let atraso = 0, recebidos = 0;
slider('«atraso (ms)|delay (ms)»', { min: 0, max: 400, value: 0, step: 20 }, (ms) => { atraso = ms; });

worker.onmessage = async ({ data }) => {
  const { changes, stepMs, activeBricks } = data;
  if (changes) for (let k = 0; k < changes.at.length / 3; k++) {
    const lugar = changes.at.slice(k * 3, k * 3 + 3);
    tanque.set(lugar.join(), [...lugar, changes.levels.slice(k * 512, (k + 1) * 512)]);
  }
  desenhar();
  hud('«passo|step» ' + ++recebidos + ' · ' + stepMs.toFixed(1) + ' ms · ' + activeBricks + ' «tijolos ativos|active bricks»');

  await sleep(atraso);
  worker.postMessage({ type: 'ack' });  // «só então o próximo passo pode vir|only then can the next step come»
};

// «Entrega 16 tijolos de 8³ células, um deles cheio de água.|Delivers 16 bricks of 8³ cells, one of them full of water.»
const at = [], ids = new Int16Array(16 * 512).fill(AIR), levels = new Uint8Array(16 * 512);
for (let i = 0; i < 16; i++) at.push(i % 4, 0, Math.floor(i / 4));
ids.fill(BLOCKS.water, 5 * 512, 6 * 512);
levels.fill(255, 5 * 512, 6 * 512);
worker.postMessage({ type: 'load', bricks: { at: new Int32Array(at), ids, levels }, wake: new Uint8Array(16).fill(1) });`)
    },
    when: t("Com `fluidSimulation: 'volume'`. Você escreve o arquivo do worker e passa a fábrica em `createFluidWorker`. As mensagens da demonstração são trocadas pela engine, não por você.", "With `fluidSimulation: 'volume'`. You write the worker file and pass the factory in `createFluidWorker`. The messages in the demo are exchanged by the engine, not by you."),
    runsIn: t('Um worker só dele.', 'A worker of its own.'),
    entry: from('runFluidWorker'),
    sections: [
      { title: t('Os dois arquivos', 'The two files'), code: [{ label: 'fluid.worker.ts', file: 'fluid.worker.ts' }, { label: 'engine.worker.ts', file: 'fluid.engine.worker.ts' }] },
      api('Opções', 'Options', [
        e('setup', '() => void', '', 'Registre os mesmos [fluidos](register-fluid) dos outros workers.', 'Register the same [fluids](register-fluid) as the other workers.'),
        e('stepsPerSecond', 'number', '25', 'Passos por segundo.', 'Steps per second.')
      ]),
      api('No mundo', 'In the world', [
        e('world.volumeFluids.stats', '{ activeBricks, bricks, stepMs }', '', 'Tijolos ativos, tijolos na memória e a duração do último passo.', 'Active bricks, bricks in memory and the length of the last step.'),
        e('world.volumeFluids.wakeRadius(x, y, z, radius)', 'void', '', 'Acorda a água de uma região.', 'Wakes the water of a region.')
      ], t('`volumeFluids` é `null` nos outros modos.', '`volumeFluids` is `null` in the other modes.')),
      {
        title: t('Quem manda em quê', 'Who owns what'),
        list: [
          t('O mundo continua dono dos voxels. O worker recebe só as regiões com água se mexendo.', 'The world still owns the voxels. The worker gets only the regions with moving water.'),
          t('Uma edição da pessoa vale mais que um passo da simulação que ainda não a viu.', 'An edit by the person wins over a simulation step that has not seen it yet.'),
          t('Há no máximo dois passos à espera do mundo. Se ele atrasa, a água anda mais devagar.', 'At most two steps wait for the world. If it falls behind, the water moves more slowly.')
        ]
      }
    ],
    cautions: [
      t("**Exige `chunkRenderer: 'raymarch'`.** Com a malha, a engine avisa no console e usa o [autômato](fluid-ca).", "**It requires `chunkRenderer: 'raymarch'`.** With the mesh, the engine warns in the console and uses the [automaton](fluid-ca)."),
      t('**Importe de `@voxel/engine/chunk-worker`**, a entrada leve, sem o resto da engine.', '**Import from `@voxel/engine/chunk-worker`**, the light entry, without the rest of the engine.')
    ],
    related: ['choose-fluid', 'fluid-volume', 'mesh-or-raymarch', 'how-it-works'],
    source: 'engine/runtime/FluidRuntime.ts'
  }
];
