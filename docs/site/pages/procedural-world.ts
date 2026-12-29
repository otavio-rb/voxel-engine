import type { ModulePage } from '../types';

export const proceduralWorld: ModulePage = {
  id: 'procedural-world',
  lead: {
    pt: 'O mundo carregado em volta da câmera. Ele pede os chunks que faltam, descarrega os que ficaram longe e permite ler e editar voxels.',
    en: 'The world loaded around the camera. It requests the chunks that are missing, unloads those left behind and lets you read and edit voxels.'
  },
  demo: {
    hint: { pt: 'Cada quadrado é um chunk. A câmera anda, chunks novos sobem na frente e os de trás somem.', en: 'Each square is a chunk. The camera moves, new chunks rise ahead and those behind disappear.' },
    code: {
      pt: `const velocidade = 14;   // voxels por segundo
const alcance = 4;       // renderDistance, em chunks

const demo = worldSandbox({
  generator: {
    id: 'piso',
    // Um piso liso, com uma cor por chunk.
    generate(ctx) {
      if (ctx.startY !== 0) return;
      const n = (ctx.startX + ctx.startZ) / ctx.size;
      const cor = n % 2 ? BLOCKS.snow : BLOCKS.stone;
      for (let x = ctx.startX; x < ctx.endX; x++)
        for (let z = ctx.startZ; z < ctx.endZ; z++)
          ctx.setBlock(x, 0, z, cor);
    }
  },
  world: {
    chunkSize: 16,
    renderDistance: alcance,
    verticalRenderDistance: 0,
    chunkYRange: [0, 0],   // uma camada só
    surfacePinRange: [0, 0],
    fluidSimulation: 'none'
  },
  shadows: false,
  shaders: false
});
const { world, camera, controls } = demo;

// A câmera olha de cima; o mundo carrega em volta dela.
camera.position.set(0, 115, 0);
controls.target.set(-8, 0, 0);
controls.autoRotate = false;

// Sem céu e sem efeitos: só os chunks.
world.getSky().visible = false;
world.setTime('noon');
world.toggleShaders(false);
demo.scene.background = new THREE.Color(0x000000);

let carregados = 0;
world.events.on('chunk:ready', () => carregados++);

demo.onFrame((ms) => {
  const passo = velocidade * ms / 1000;
  camera.position.x -= passo;
  controls.target.x -= passo;
  demo.hud(
    world.getLoadedChunkCount() + ' chunks agora, ' +
    carregados + ' desde o início'
  );
});`,
      en: `const speed = 14;        // voxels per second
const range = 4;         // renderDistance, in chunks

const demo = worldSandbox({
  generator: {
    id: 'floor',
    // A flat floor, one colour per chunk.
    generate(ctx) {
      if (ctx.startY !== 0) return;
      const n = (ctx.startX + ctx.startZ) / ctx.size;
      const colour = n % 2 ? BLOCKS.snow : BLOCKS.stone;
      for (let x = ctx.startX; x < ctx.endX; x++)
        for (let z = ctx.startZ; z < ctx.endZ; z++)
          ctx.setBlock(x, 0, z, colour);
    }
  },
  world: {
    chunkSize: 16,
    renderDistance: range,
    verticalRenderDistance: 0,
    chunkYRange: [0, 0],   // a single layer
    surfacePinRange: [0, 0],
    fluidSimulation: 'none'
  },
  shadows: false,
  shaders: false
});
const { world, camera, controls } = demo;

// The camera looks down; the world loads around it.
camera.position.set(0, 115, 0);
controls.target.set(-8, 0, 0);
controls.autoRotate = false;

// No sky and no effects: only the chunks.
world.getSky().visible = false;
world.setTime('noon');
world.toggleShaders(false);
demo.scene.background = new THREE.Color(0x000000);

let loaded = 0;
world.events.on('chunk:ready', () => loaded++);

demo.onFrame((ms) => {
  const step = speed * ms / 1000;
  camera.position.x -= step;
  controls.target.x -= step;
  demo.hud(
    world.getLoadedChunkCount() + ' chunks now, ' +
    loaded + ' since the start'
  );
});`
    }
  },
  when: {
    pt: 'A engine cria o mundo para você, e um plugin o recebe em `ctx.world`. Crie um à mão só se não for usar [runEngineWorker](run-engine-worker). Para um único volume pequeno e parado, [ChunkData](chunk-data) e [ChunkGeometry](chunk-geometry) bastam.',
    en: 'The engine creates the world for you, and a plugin gets it as `ctx.world`. Create one by hand only when not using [runEngineWorker](run-engine-worker). For a single small, still volume, [ChunkData](chunk-data) and [ChunkGeometry](chunk-geometry) are enough.'
  },
  runsIn: { pt: 'Engine worker. A geração acontece nos chunk workers.', en: 'Engine worker. Generation happens in the chunk workers.' },
  entry: "// em um plugin\nsetup(ctx) { ctx.world }\n\nimport { ProceduralWorld } from '@voxel/engine/worker';",
  sections: [
    {
      title: { pt: 'Carregamento', en: 'Loading' },
      intro: {
        pt: 'O alcance é um círculo em volta da câmera, do chunk mais perto para o mais longe. O tamanho, o alcance e a memória são configurados em [Opções do mundo](world-options).',
        en: 'The range is a circle around the camera, from the nearest chunk to the farthest. Size, range and memory are set in [World options](world-options).'
      },
      entries: [
        { name: 'setRenderDistance(distance)', type: 'void', desc: { pt: 'Muda o alcance horizontal, em chunks.', en: 'Changes the horizontal range, in chunks.' } },
        { name: 'reset(params?)', type: 'void', desc: { pt: 'Apaga tudo e gera de novo. Aceita `seed`, `worldType` e `terrain`.', en: 'Clears everything and generates again. Accepts `seed`, `worldType` and `terrain`.' } },
        { name: 'switchDimension(dimension, position?)', type: 'void', desc: { pt: 'Troca gerador, céu e neblina, e recarrega. Não mexe no jogador: em um plugin, use `ctx.switchDimension`. Ver [dimensionRegistry](dimension-registry).', en: 'Swaps generator, sky and fog, and reloads. It does not touch the player: in a plugin, use `ctx.switchDimension`. See [dimensionRegistry](dimension-registry).' } },
        { name: 'isColumnLoaded(x, y, z)', type: 'boolean', desc: { pt: 'Se o chunk daquele voxel já chegou.', en: 'Whether the chunk holding that voxel has arrived.' } },
        { name: 'tick(deltaMs)', type: 'void', desc: { pt: 'Um passo do mundo. A engine já chama. Chame você só em um mundo criado à mão.', en: 'One step of the world. The engine already calls it. Call it yourself only in a world created by hand.' } }
      ]
    },
    {
      title: { pt: 'Ler e editar', en: 'Reading and editing' },
      intro: { pt: 'As coordenadas são inteiras, em voxels do mundo. Os detalhes estão em [Leitura e edição](read-and-edit).', en: 'Coordinates are integers, in world voxels. Details are in [Reading and editing](read-and-edit).' },
      entries: [
        { name: 'getBlock(x, y, z)', type: 'number', desc: { pt: 'O id do bloco. Devolve -1 no vazio e também onde o chunk não está carregado.', en: 'The block id. Returns -1 for empty space and also where the chunk is not loaded.' } },
        { name: 'isBlockSolid(x, y, z)', type: 'boolean', desc: { pt: 'A consulta que a colisão usa.', en: 'The query collision uses.' } },
        { name: 'setBlockAt(x, y, z, id)', type: 'void', desc: { pt: 'Troca um voxel e refaz o chunk. Não faz nada onde o chunk não está carregado.', en: 'Changes one voxel and rebuilds the chunk. Does nothing where the chunk is not loaded.' } },
        { name: 'setBlockFast(x, y, z, id, dirty?, borders?)', type: 'boolean', desc: { pt: 'Troca um voxel sem refazer a malha. Para muitos de uma vez, seguido de `flushDirtyChunks`.', en: 'Changes one voxel without rebuilding the mesh. For many at once, followed by `flushDirtyChunks`.' } },
        { name: 'flushDirtyChunks(dirty, borders?)', type: 'void', desc: { pt: 'Refaz de uma vez os chunks anotados por `setBlockFast`.', en: 'Rebuilds in one go the chunks recorded by `setBlockFast`.' } },
        { name: 'editSphere(center, radius, mode?, id?)', type: '{ pos, blockType }[]', def: "'destroy'", desc: { pt: "`'destroy'` apaga os sólidos, `'fill'` ocupa só o vazio e `'paint'` troca só o que existe. Devolve o que mudou, com o bloco anterior.", en: "`'destroy'` removes solids, `'fill'` takes only empty space and `'paint'` changes only what exists. Returns what changed, with the previous block." } },
        { name: 'drySurfaceAt(x, z, topY, bottomY)', type: 'number | null', desc: { pt: 'A altura do chão seco naquela coluna. Se `topY` está dentro da rocha, procura para cima. Devolve `null` se ainda não carregou ou se está debaixo d’água.', en: 'The height of dry ground in that column. If `topY` is inside rock, it searches upwards. Returns `null` if it has not loaded yet or is under water.' } },
        { name: 'findGround(x, z, topY, bottomY, clearance?)', type: 'number | null | undefined', desc: { pt: 'O mesmo, exigindo `clearance` voxels de ar em cima do chão. Devolve `undefined` enquanto o chunk de que depende não chega.', en: 'The same, requiring `clearance` voxels of air above the ground. Returns `undefined` while the chunk it depends on has not arrived.' } },
        { name: 'isPending(x, y, z)', type: 'boolean', desc: { pt: 'Se o chunk daquele voxel está no alcance e ainda vai chegar.', en: 'Whether the chunk holding that voxel is in range and still to arrive.' } }
      ]
    },
    {
      title: { pt: 'Ambiente', en: 'Environment' },
      entries: [
        { name: 'setTime(phase)', type: 'void', desc: { pt: "Muda a hora do dia. `'stop'` pausa o mundo todo, com fluidos e entidades, e `'start'` retoma.", en: "Changes the time of day. `'stop'` pauses the whole world, fluids and entities included, and `'start'` resumes." } },
        { name: 'getSky()', type: 'Sky', desc: { pt: 'O céu em uso. Ver [Sky](sky).', en: 'The sky in use. See [Sky](sky).' } },
        { name: 'setEnvironment(environment)', type: 'void', desc: { pt: 'Nuvens, luz, neblina e agitação da água por cima da dimensão. `null` desfaz. Ver [Environment](environment).', en: 'Clouds, light, fog and water agitation on top of the dimension. `null` undoes it. See [Environment](environment).' } },
        { name: 'setWetness(amount)', type: 'void', desc: { pt: 'De 0, seco, a 1, encharcado. Escurece o chão e dá brilho.', en: 'From 0, dry, to 1, soaked. Darkens the ground and makes it shine.' } },
        { name: 'setShadows(enabled, options?)', type: 'void', desc: { pt: 'Liga a sombra do sol. Ver [ShadowMap](shadow-map).', en: 'Turns on sun shadows. See [ShadowMap](shadow-map).' } }
      ]
    },
    {
      title: { pt: 'Dados para os geradores', en: 'Data for the generators' },
      entries: [
        { name: 'setGeneratorData(name, data)', type: 'void', desc: { pt: 'Entrega uma cópia a cada chunk worker, onde o gerador a lê com `generatorData(name)`. Chame `reset()` para refazer os chunks prontos.', en: 'Delivers a copy to each chunk worker, where the generator reads it with `generatorData(name)`. Call `reset()` to rebuild the ready chunks.' } }
      ]
    },
    {
      title: { pt: 'Medir', en: 'Measuring' },
      entries: [
        { name: 'getLoadedChunkCount()', type: 'number', desc: { pt: 'Quantos chunks estão carregados.', en: 'How many chunks are loaded.' } },
        { name: 'getWorkerStats()', type: '{ total, idle, busy, queued }', desc: { pt: 'Os chunk workers e a fila de pedidos.', en: 'The chunk workers and the request queue.' } },
        { name: 'getVoxelRamBytes(), getEstimatedGpuMemoryBytes()', type: 'number', desc: { pt: 'Memória dos voxels e uma estimativa da memória de vídeo.', en: 'Memory taken by voxels and an estimate of video memory.' } }
      ]
    },
    {
      title: { pt: 'Eventos', en: 'Events' },
      entries: [
        { name: "events.on('chunk:ready', callback)", desc: { pt: 'Um chunk chegou e pode ser lido. O evento traz `key`, `data` e `chunkSize`. É a hora de reaplicar edições guardadas.', en: 'A chunk has arrived and can be read. The event carries `key`, `data` and `chunkSize`. This is the time to reapply saved edits.' } },
        { name: "events.on('chunk:error', callback)", desc: { pt: 'O gerador falhou em um chunk, que fica vazio. O evento traz o canto dele, em `x`, `y` e `z`, e `message`. Também chega à página.', en: 'The generator failed on a chunk, which stays empty. The event carries its corner, in `x`, `y` and `z`, and `message`. It also reaches the page.' } }
      ]
    }
  ],
  cautions: [
    {
      pt: '**As edições se perdem quando o chunk descarrega.** Guarde o que mudou e reaplique em `chunk:ready`.',
      en: '**Edits are lost when the chunk unloads.** Store what changed and reapply it on `chunk:ready`.'
    },
    {
      pt: '**Não use `setBlockAt` em um laço grande.** Cada chamada refaz a malha do chunk. Use `setBlockFast` ou `editSphere`.',
      en: '**Do not use `setBlockAt` in a large loop.** Each call rebuilds the chunk mesh. Use `setBlockFast` or `editSphere`.'
    },
    {
      pt: '**-1 pode significar “ainda não carregou”.** Se a diferença importa, confira com `isColumnLoaded`.',
      en: '**-1 may mean “not loaded yet”.** When the difference matters, check with `isColumnLoaded`.'
    }
  ],
  related: ['world-options', 'read-and-edit', 'async-voxels', 'dimension-registry'],
  source: 'engine/world/ProceduralWorld.ts'
};
