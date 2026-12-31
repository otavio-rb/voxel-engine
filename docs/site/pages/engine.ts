import type { ModulePage } from '../types';
import { api, code, e, t, table } from '../write';

const COMMAND = [t('Comando', 'Command'), t('Argumentos', 'Arguments'), t('O que faz', 'What it does')];

export const ENGINE: ModulePage[] = [
  {
    id: 'run-engine-worker',
    lead: t('Liga a engine dentro do worker. Uma chamada, com as opções do mundo, do jogador e os seus plugins.', 'Starts the engine inside the worker. One call, with the options for the world and the player, and your plugins.'),
    demo: {
      hint: t('Mude uma opção e o mundo recomeça com ela.', 'Change an option and the world restarts with it.'),
      code: code(`
// «As mesmas opções que runEngineWorker recebe no worker.|The same options runEngineWorker takes in the worker.»
const { engine } = engineSandbox({
  world: {
    chunkSize: 16,
    renderDistance: 3   // «em chunks; experimente 1 ou 6|in chunks; try 1 or 6»
  },
  materials: [BLOCKS.grass, BLOCKS.stone],  // «só desta página: as teclas 1 e 2|only on this page: keys 1 and 2»
  playerScale: 1,       // «0.3 deixa o jogador pequeno|0.3 makes the player small»
  targetTps: 60
});

engine.on('stats', (s) => {
  hud(s.loadedChunks + ' chunks · «olhos a|eyes at» ' + (s.y - 1).toFixed(2) + ' «m do chão|m above the floor»');
});

buttons({
  '«Voar para cima|Fly up»': () => engine.teleport(0, 22, 30),
  '«Voltar ao chão|Back to the floor»': () => engine.sendCommand('/spawn')
});`)
    },
    when: t('No arquivo do engine worker, uma única vez. É aqui que entram as regras do seu projeto, pelos [plugins](engine-context).', 'In the engine worker file, exactly once. This is where the rules of your project come in, through [plugins](engine-context).'),
    runsIn: t('Engine worker.', 'Engine worker.'),
    entry: "import { runEngineWorker } from '@voxel/engine/worker';",
    sections: [
      { title: t('Exemplo de arquivo', 'Example file'), code: [{ label: 'engine.worker.ts', file: 'start/engine.worker.ts' }] },
      api('Opções', 'Options', [
        e('createChunkWorker', '() => Worker', '!', 'Cria um chunk worker. A engine chama uma vez para cada um que quiser.', 'Creates a chunk worker. The engine calls it once for each one it wants.'),
        e('createFluidWorker', '() => Worker', '', 'Cria o worker do fluido por volume. Ver [runFluidWorker](run-fluid-worker).', 'Creates the worker of the volume fluid. See [runFluidWorker](run-fluid-worker).'),
        e('setup', '() => void', '', 'Roda antes de o mundo existir. Registre aqui blocos, dimensões e entidades.', 'Runs before the world exists. Register blocks, dimensions and entities here.'),
        e('plugins', 'EnginePlugin[]', '[]', 'O seu código, na ordem em que deve ser iniciado.', 'Your code, in the order it should start.'),
        e('world', 'object', '', 'Tamanho, alcance e desenho do mundo. Ver [Opções do mundo](world-options).', 'Size, range and drawing of the world. See [World options](world-options).'),
        e('spawnPoint', '{ x, y, z }', '{ x: 0, y: 40, z: 0 }', 'Onde o jogador nasce. A engine procura o chão seco mais próximo em que o corpo inteiro cabe, e o põe em cima. Ela espera o terreno em volta carregar por até 8 segundos. Com `exact: true` no ponto, espera aquela coluna sem prazo e só procura em volta se não houver lugar nela.', 'Where the player starts. The engine looks for the nearest dry ground where the whole body fits and places the player on it. It waits up to 8 seconds for the surrounding terrain to load. With `exact: true` in the point, it waits for that column with no limit and only looks around if there is no room in it.'),
        e('initialPlayerMode', "'debug' | 'normal'", "'debug'", '`debug` voa sem colisão e `normal` anda.', '`debug` flies without collision and `normal` walks.'),
        e('player', 'object | false', '', 'Medidas e velocidades do [jogador](player). `false` cria um mundo sem jogador, em que a câmera é sua.', 'Measures and speeds of the [player](player). `false` creates a world without a player, where the camera is yours.'),
        e('playerScale', 'number', '1', 'Tamanho do jogador em relação ao normal.', 'Player size relative to normal.'),
        e('targetTps', 'number', '60', 'Passos de simulação por segundo.', 'Simulation steps per second.'),
        e('maxFps', 'number | null', 'null', 'Máximo de quadros por segundo: a taxa da tela dividida por um inteiro que não passe dele. Muda durante o uso por `ctx.maxFps`.', 'Maximum frames per second: the screen rate divided by an integer that does not exceed it. Change it while running through `ctx.maxFps`.'),
        e('physics', 'PhysicsFactory', '', 'Corpos rígidos feitos de voxels: `physics: voxelPhysics({ gravity: 9.81 })`. O que perde o apoio depois de uma edição cai, e `ctx.physics.spawn` solta uma peça. Sem a opção, nada da física é baixado.', 'Rigid bodies made of voxels: `physics: voxelPhysics({ gravity: 9.81 })`. Whatever loses its support after an edit falls, and `ctx.physics.spawn` drops a piece. Without the option, none of the physics is downloaded.'),
        e('dynamicResolution', 'boolean | object', 'false', 'Baixa a resolução quando a GPU passa do tempo. Ver [DynamicResolution](dynamic-resolution).', 'Lowers the resolution when the GPU runs over time. See [DynamicResolution](dynamic-resolution).')
      ])
    ],
    cautions: [
      t('**Nada roda até `start`.** O mundo já é desenhado antes disso, mas a simulação espera a página chamar `engine.start()`.', '**Nothing runs until `start`.** The world is already drawn before that, but the simulation waits for the page to call `engine.start()`.'),
      t('**O `spawnPoint` da dimensão vem primeiro.** Se a [dimensão](dimension-registry) ativa tiver um, esta opção é ignorada.', '**The dimension `spawnPoint` comes first.** If the active [dimension](dimension-registry) has one, this option is ignored.')
    ],
    related: ['voxel-engine', 'engine-context', 'world-options', 'run-chunk-worker'],
    source: 'engine/runtime/EngineRuntime.ts'
  },
  {
    id: 'engine-context',
    lead: t('Um plugin é o seu código rodando ao lado do mundo. Ele recebe o contexto, que dá acesso a tudo: mundo, cena, jogador, comandos e efeitos.', 'A plugin is your code running next to the world. It receives the context, which gives access to everything: world, scene, player, commands and effects.'),
    demo: {
      hint: t('O plugin põe um cubo na cena e o move a cada quadro. Mude o raio ou a velocidade.', 'The plugin puts a cube in the scene and moves it every frame. Change the radius or the speed.'),
      code: code(`
const { plugin } = engineSandbox();

// «Este texto é o corpo de setup(ctx), e roda no engine worker.|This text is the body of setup(ctx), and runs in the engine worker.»
plugin(\`
  const raio = 5;
  const velocidade = 1.5;

  const cubo = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.MeshBasicMaterial({ color: 0x7be38a })
  );
  ctx.scene.add(cubo);

  let tempo = 0;
  on('render', ({ frameDeltaMs }) => {
    tempo += frameDeltaMs / 1000 * velocidade;
    cubo.position.set(Math.cos(tempo) * raio, 4, 4 + Math.sin(tempo) * raio);
    cubo.rotation.y = tempo;
  });
\`);`)
    },
    when: t('Para toda regra que depende do mundo: pontuação, sensores, criaturas, edição programada. Botões e textos ficam na [página](voxel-engine), e os dois lados conversam por [mensagens](events).', 'For every rule that depends on the world: scoring, sensors, creatures, scripted editing. Buttons and text stay on the [page](voxel-engine), and both sides talk through [messages](events).'),
    runsIn: t('Engine worker. O contexto chega em `setup`, que é chamado uma vez, com o mundo e o jogador já criados.', 'Engine worker. The context arrives in `setup`, called once, with the world and the player already created.'),
    entry: "import type { EngineContext, EnginePlugin } from '@voxel/engine/worker';",
    sections: [
      { title: t('Um plugin completo', 'A complete plugin'), intro: t('Conta o tempo simulado e cria o comando `/clock`.', 'Counts the simulated time and creates the `/clock` command.'), code: [{ label: 'plugin.ts', file: 'plugin.ts' }] },
      api('Campos do contexto', 'Context fields', [
        e('world', 'ProceduralWorld', '', 'O [mundo](procedural-world): leitura, edição, dimensão e hora.', 'The [world](procedural-world): reading, editing, dimension and time of day.'),
        e('scene, camera, renderer', '', '', 'Os objetos do Three.js. Ver [Objetos Three.js](three-objects).', 'The Three.js objects. See [Three.js objects](three-objects).'),
        e('player', 'Player | null', '', 'O [jogador](player), ou `null` com `player: false`.', 'The [player](player), or `null` with `player: false`.'),
        e('commands', 'CommandRegistry', '', 'Os [comandos](command-registry).', 'The [commands](command-registry).'),
        e('particles', 'VoxelParticles', '', 'As [partículas](voxel-particles) já ligadas à cena.', 'The [particles](voxel-particles), already attached to the scene.'),
        e('shaders, cinematicPass', '', '', 'Os [efeitos de imagem](shader-pipeline) e o ajuste de cor.', 'The [image effects](shader-pipeline) and the colour grading.'),
        e('postProcessor', 'PostProcessor', '', 'Para acrescentar um [passe seu](post-processor).', 'To add a [pass of your own](post-processor).'),
        e('voxelsPerBlock, spawnPoint, started, shadersEnabled', '', '', 'A escala do mundo, o ponto inicial, se a simulação já começou e se os efeitos estão ligados.', 'The world scale, the starting point, whether the simulation has begun and whether the effects are on.')
      ]),
      api('Métodos do contexto', 'Context methods', [
        e('on(event, callback)', '() => void', '', 'Escuta um dos eventos abaixo. Devolve a função que para de escutar.', 'Listens to one of the events below. Returns the function that stops listening.'),
        e('onMessage(name, handler)', '() => void', '', 'Recebe o que a página enviou com `engine.send(name, data)`.', 'Receives what the page sent with `engine.send(name, data)`.'),
        e('emitToMain(event, payload?)', 'void', '', 'Envia à página, que recebe em `engine.on(event)`.', 'Sends to the page, which receives it in `engine.on(event)`.'),
        e('executeCommand(command, args?)', 'boolean', '', 'Executa um comando. `false` quando ele não existe.', 'Runs a command. `false` when it does not exist.'),
        e('switchDimension(dimension, position)', 'void', '', 'Troca de [dimensão](dimension-registry) e leva o jogador, com a gravidade dela.', 'Switches [dimension](dimension-registry) and takes the player along, with its gravity.'),
        e('setFlight(flying)', 'void', '', 'Alterna entre voar e andar.', 'Switches between flying and walking.'),
        e('teleportToSpawn()', 'void', '', 'Leva o jogador ao ponto inicial da dimensão.', 'Takes the player to the starting point of the dimension.'),
        e('setShaderQuality(quality)', 'void', '', 'Escolhe o nível dos efeitos e das sombras.', 'Chooses the level of effects and shadows.'),
        e('setShadersEnabled(enabled)', 'void', '', 'Liga e desliga os efeitos.', 'Turns the effects on and off.')
      ]),
      table('Eventos do contexto', 'Context events', [t('Evento', 'Event'), t('Conteúdo', 'Content'), t('Quando', 'When')], [
        [t('`start`'), t('Nenhum', 'None'), t('A página chamou `start`', 'The page called `start`')],
        [t('`fixedUpdate`'), t('`deltaMs`, `dtScale`'), t('A cada passo da simulação. Lógica e física entram aqui', 'Every simulation step. Logic and physics go here')],
        [t('`render`'), t('`alpha`, `frameDeltaMs`'), t('Uma vez por quadro. Animação entra aqui', 'Once per frame. Animation goes here')],
        [t('`predraw`, `postdraw`'), t('Nenhum', 'None'), t('Logo antes e logo depois do desenho', 'Right before and right after drawing')],
        [t('`mousedown`, `mouseup`'), t('O botão: 0 é o esquerdo e 2 o direito', 'The button: 0 is left and 2 is right'), t('Clique, com o ponteiro preso', 'Click, with the pointer locked')],
        [t('`wheel`'), t('`1` ou `-1`', '`1` or `-1`'), t('Roda do mouse', 'Mouse wheel')],
        [t('`lock`'), t('`true` ou `false`', '`true` or `false`'), t('O ponteiro foi preso ou solto', 'The pointer was locked or released')],
        [t('`voxel:edit`'), t('`action`, `position`, `normal`, `material`, `radius`'), t('Uma [VoxelTool](voxel-tool) editou o mundo', 'A [VoxelTool](voxel-tool) edited the world')],
        [t('`keydown`, `keyup`'), t('A tecla', 'The key'), t('Teclado', 'Keyboard')],
        [t('`shaders`, `shaders:quality`'), t('Ligado ou não, e o nível', 'On or off, and the level'), t('Os efeitos mudaram', 'The effects changed')]
      ])
    ],
    cautions: [
      t('**Desfaça em `postdraw` o que mudar na câmera em `predraw`.** O jogador usa a mesma câmera no quadro seguinte.', '**Undo in `postdraw` what you change on the camera in `predraw`.** The player uses the same camera in the next frame.'),
      t('**Não há `document` nem `window` aqui.** É um worker.', '**There is no `document` or `window` here.** It is a worker.')
    ],
    related: ['run-engine-worker', 'events', 'game-loop', 'command-registry'],
    source: 'engine/runtime/EngineRuntime.ts'
  },
  {
    id: 'command-registry',
    lead: t('Comandos de texto, como `/tp 0 40 0`. Servem para um chat, um botão ou um console de testes.', 'Text commands, such as `/tp 0 40 0`. They work for a chat, a button or a test console.'),
    demo: {
      hint: t('Três comandos e a resposta de cada um. Crie o seu.', 'Three commands and the answer of each one. Create your own.'),
      code: code(`
const commands = new CommandRegistry();
const ctx = { «pontos|points»: 0 };  // «na engine, é o EngineContext|in the engine, this is the EngineContext»

commands.register('/«somar|add»', (args, ctx) => {
  ctx.«pontos|points» += Number(args[0] ?? 1);
  print('  «pontos|points»:', ctx.«pontos|points»);
}, { usage: '[n]', description: '«Soma pontos|Adds points»' });

commands.register(['/«zerar|reset»', '/z'], (args, ctx) => {
  ctx.«pontos|points» = 0;
  print('  «zerado|reset»');
}, { description: '«Volta a zero|Goes back to zero»' });

commands.register('/«ajuda|help»', () => {
  for (const c of commands.entries())
    print('  ' + c.name, c.usage ?? '', '-', c.description ?? '');
});

// «Do texto digitado para a chamada.|From typed text to the call.»
const run = (text) => {
  print('> ' + text);
  const [name, ...args] = text.split(' ');
  if (!commands.execute(name, args, ctx)) print('  «comando desconhecido|unknown command»');
};

run('/«ajuda|help»');
run('/«somar|add» 5');
run('/«somar|add»');
run('/z');
run('/«voar|jump»');`)
    },
    when: t('Quando o usuário digita, ou quando a página precisa disparar uma ação simples. Para dados estruturados, use [mensagens](events).', 'When the user types, or when the page needs to trigger a simple action. For structured data, use [messages](events).'),
    runsIn: t('Engine worker, em `ctx.commands`. A página executa com `engine.sendCommand(nome, args)`.', 'Engine worker, in `ctx.commands`. The page runs them with `engine.sendCommand(name, args)`.'),
    entry: "import { CommandRegistry, type CommandHandler } from '@voxel/engine/worker';",
    sections: [
      api('Métodos', 'Methods', [
        e('register(names, handler, meta?)', 'void', '', '`names` é um nome ou uma lista. Os seguintes viram apelidos. Um nome repetido troca o comando antigo, mesmo os da engine.', '`names` is one name or a list. The later ones become aliases. A repeated name replaces the old command, even the engine ones.'),
        e('execute(name, args, ctx)', 'boolean', '', 'Executa. Devolve `false` se o comando não existe.', 'Runs it. Returns `false` if the command does not exist.'),
        e('has(name)', 'boolean', '', 'Se o comando existe.', 'Whether the command exists.'),
        e('entries()', 'CommandEntry[]', '', 'Todos, com nome, apelidos, uso e descrição. Bom para completar enquanto se digita.', 'All of them, with name, aliases, usage and description. Good for completion while typing.'),
        e('getEntry(name)', 'CommandEntry | undefined', '', 'Os dados de um, pelo nome ou apelido.', 'The data of one, by name or alias.'),
        e('list()', 'string[]', '', 'Só os nomes, com os apelidos.', 'Only the names, aliases included.')
      ]),
      api('Terceiro argumento de register', 'Third argument of register', [
        e('usage', 'string', '', 'Os argumentos, como `<x> <y> <z>`. Aparece no `/help`.', 'The arguments, such as `<x> <y> <z>`. Shown by `/help`.'),
        e('description', 'string', '', 'Uma frase para o `/help`.', 'One sentence for `/help`.'),
        e('hidden', 'boolean', 'false', 'Esconde o comando do `/help`.', 'Hides the command from `/help`.')
      ])
    ],
    cautions: [
      t('**Os argumentos chegam como texto.** Converta com `Number` e confira o resultado.', '**Arguments arrive as text.** Convert them with `Number` and check the result.'),
      t('**Para responder, use `ctx.emitToMain(\'command:output\', { text })`.** O retorno da função é ignorado.', '**To answer, use `ctx.emitToMain(\'command:output\', { text })`.** The return value of the function is ignored.')
    ],
    related: ['built-in-commands', 'engine-context', 'events'],
    source: 'engine/runtime/CommandRegistry.ts'
  },
  {
    id: 'built-in-commands',
    lead: t('Os comandos que toda engine já entende. Execute da página com `engine.sendCommand(\'/time\', [\'noon\'])`. A resposta chega em `command:output`.', 'The commands every engine already understands. Run them from the page with `engine.sendCommand(\'/time\', [\'noon\'])`. The answer arrives in `command:output`.'),
    sections: [
      table('Mundo e jogador', 'World and player', COMMAND, [
        [t('`/help`, `/ajuda`'), t('`[comando]`', '`[command]`'), t('Lista os comandos, ou explica um', 'Lists the commands, or explains one')],
        [t('`/time`'), t('`day`, `noon`, `sunset`, `night`, `midnight`, `stop`, `start`, ou um ângulo em radianos', '`day`, `noon`, `sunset`, `night`, `midnight`, `stop`, `start`, or an angle in radians'), t('Muda a hora, ou para e retoma a simulação do mundo', 'Changes the time of day, or stops and resumes the world simulation')],
        [t('`/fly`'), t('Nenhum', 'None'), t('Voa, sem colisão', 'Flies, without collision')],
        [t('`/walk`'), t('Nenhum', 'None'), t('Anda, com gravidade e colisão', 'Walks, with gravity and collision')],
        [t('`/tp`'), t('`<x> <y> <z> [yaw] [pitch]`'), t('Teleporta. Os ângulos são em radianos', 'Teleports. Angles are in radians')],
        [t('`/spawn`'), t('Nenhum', 'None'), t('Volta ao ponto inicial', 'Goes back to the starting point')],
        [t('`/regen`'), t('`[gerador ou dimensão]`', '`[generator or dimension]`'), t('Refaz o mundo, ou abre outro', 'Rebuilds the world, or opens another')],
        [t('`/set render distance`'), t('`<chunks>`'), t('Muda o alcance horizontal', 'Changes the horizontal range')],
        [t('`/set player gravity`'), t('`<número>`', '`<number>`'), t('Muda a gravidade do jogador. 0,008 é o normal', 'Changes the player gravity. 0.008 is normal')],
        [t('`/set chunk height`'), t('`<voxels>`'), t('Opção antiga. Não muda o tamanho do chunk', 'Old option. It does not change the chunk size')],
        [t('`/fluid`'), t('`on`, `off`, `ca`, `scalar`, `volume`, `clear`, `wake [raio]`', '`on`, `off`, `ca`, `scalar`, `volume`, `clear`, `wake [radius]`'), t('Troca o [simulador](choose-fluid), apaga os fluidos ou acorda os que estão perto', 'Switches the [simulator](choose-fluid), removes fluids or wakes those nearby')]
      ]),
      table('Imagem', 'Rendering', COMMAND, [
        [t('`/shaders`'), t('`on`, `off`, `low`, `medium`, `high`, `ultra`'), t('Nível dos efeitos. Sem argumento, desliga', 'Level of the effects. Without an argument, turns them off')],
        [t('`/resolution`, `/resolucao`'), t('`auto [mínimo]`, `off`, ou de `0.25` a `1`', '`auto [minimum]`, `off`, or from `0.25` to `1`'), t('Resolução interna', 'Internal resolution')],
        [t('`/tonemap`'), t('`aces`, `agx`, `hable`, `reinhard`'), t('Curva de contraste', 'Contrast curve')],
        [t('`/exposure`'), t('`<dia> [noite]`', '`<day> [night]`'), t('Claridade da imagem', 'Image brightness')],
        [t('`/temperature`, `/temp`'), t('De `-1` a `1`', 'From `-1` to `1`'), t('Cor mais fria ou mais quente', 'Cooler or warmer colour')],
        [t('`/grain`'), t('`on`, `off`, ou a força', '`on`, `off`, or the strength'), t('Granulado de filme', 'Film grain')],
        [t('`/vignette`'), t('`on`, `off`, ou a força', '`on`, `off`, or the strength'), t('Bordas escuras', 'Dark borders')],
        [t('`/bloom`'), t('`on`, `off`, ou a força', '`on`, `off`, or the strength'), t('[Brilho](bloom-pass) em volta das luzes', '[Glow](bloom-pass) around lights')],
        [t('`/ssao`'), t('`on`, `off`, ou a força', '`on`, `off`, or the strength'), t('[Sombra nos cantos](ssao-pass)', '[Shade in corners](ssao-pass)')],
        [t('`/godrays`, `/volumetric`'), t('`on`, `off`, ou a força', '`on`, `off`, or the strength'), t('[Raios de luz](volumetric-pass) no ar', '[Light shafts](volumetric-pass) in the air')],
        [t('`/postfx`, `/cinematic`'), t('`on`, `off`'), t('O [ajuste de cor](cinematic-pass) inteiro', 'The whole [colour grading](cinematic-pass)')],
        [t('`/shadows`'), t('`on`, `off`, ou a resolução', '`on`, `off`, or the resolution'), t('[Sombras](shadow-map) do sol', 'Sun [shadows](shadow-map)')],
        [t('`/shadowsoft`'), t('Um número', 'A number'), t('Maciez da borda da sombra', 'Softness of the shadow edge')],
        [t('`/shadowstep`'), t('Graus', 'Degrees'), t('De quanto em quanto a sombra acompanha o sol', 'How often the shadow follows the sun')],
        [t('`/shadowsnap`'), t('`on`, `off`'), t('Evita que a borda da sombra trema', 'Keeps the shadow edge from shimmering')],
        [t('`/bobbing`'), t('`on`, `off`'), t('Balanço da câmera ao andar', 'Camera sway while walking')]
      ]),
      table('Diagnóstico', 'Diagnostics', COMMAND, [
        [t('`/wireframe`'), t('`on`, `off`'), t('Mostra os triângulos dos chunks', 'Shows the triangles of the chunks')],
        [t('`/brickmap`'), t('Nenhum', 'None'), t('Escreve no console o uso de memória do raymarch', 'Writes the memory use of raymarch to the console')]
      ])
    ],
    cautions: [
      t('**As respostas são em português.** Para outro idioma, registre um comando com o mesmo nome por cima.', '**The answers are in Portuguese.** For another language, register a command with the same name over it.'),
      t('**`--silent` como último argumento cala a resposta** de `/fly`, `/walk`, `/shaders`, `/resolution` e `/spawn`.', '**`--silent` as the last argument mutes the answer** of `/fly`, `/walk`, `/shaders`, `/resolution` and `/spawn`.')
    ],
    related: ['command-registry', 'voxel-engine', 'shader-pipeline'],
    source: 'engine/runtime/coreCommands.ts'
  },
  {
    id: 'game-loop',
    lead: t('Separa a simulação do desenho. A lógica anda em passos sempre iguais, e o desenho acompanha a tela.', 'Separates simulation from drawing. Logic advances in equal steps, and drawing follows the screen.'),
    demo: {
      hint: t('São 5 passos por segundo. O cubo de cima salta a cada passo, e o de baixo usa `alpha` para deslizar.', 'There are 5 steps per second. The top cube jumps at every step, and the bottom one uses `alpha` to glide.'),
      code: code(`
const passosPorSegundo = 5;
const cena = view3D({ distance: 17, autoRotate: false });
cena.camera.position.set(0, 2, 15);

const novo = (id, y) => {
  const cubo = voxelObject(4, (ctx) => {
    for (let x = 1; x < 3; x++) for (let i = 1; i < 3; i++) for (let z = 1; z < 3; z++) ctx.setBlock(x, i, z, id);
  });
  cubo.position.y = y;
  cena.add(cubo);
  return cubo;
};
const saltando = novo(BLOCKS.sand, 2.5);
const deslizando = novo(BLOCKS.grass, -1.5);

let antes = 0, agora = 0, tempo = 0;

const loop = new GameLoop({
  targetTps: passosPorSegundo,

  // «A simulação: sempre o mesmo intervalo.|The simulation: always the same interval.»
  onFixedUpdate: (ms) => {
    tempo += ms / 1000;
    antes = agora;
    agora = Math.sin(tempo * 1.6) * 6;
  },

  // «O desenho: uma vez por quadro.|The drawing: once per frame.»
  onRender: (alpha) => {
    saltando.position.x = agora;
    deslizando.position.x = antes + (agora - antes) * alpha;
  }
});

loop.start();
onStop(() => loop.stop());`)
    },
    when: t('A engine já tem o dela, e um [plugin](engine-context) usa os eventos `fixedUpdate` e `render`. Crie um só em uma cena sua, sem o engine worker.', 'The engine already has its own, and a [plugin](engine-context) uses the `fixedUpdate` and `render` events. Create one only in a scene of yours, without the engine worker.'),
    runsIn: t('Página ou worker. Precisa de `requestAnimationFrame`.', 'Page or worker. It needs `requestAnimationFrame`.'),
    entry: "import { GameLoop } from '@voxel/engine/worker';",
    sections: [
      api('Opções', 'Options', [
        e('onFixedUpdate(deltaMs, dtScale)', 'function', '!', 'Um passo da simulação. `deltaMs` é sempre `1000 / targetTps`, e `dtScale` é sempre 1.', 'One simulation step. `deltaMs` is always `1000 / targetTps`, and `dtScale` is always 1.'),
        e('onRender(alpha, frameDeltaMs)', 'function', '!', 'Um quadro. `alpha` vai de 0 a 1 e diz quanto falta do próximo passo.', 'One frame. `alpha` goes from 0 to 1 and tells how far along the next step is.'),
        e('targetTps', 'number', '60', 'Passos por segundo.', 'Steps per second.'),
        e('maxAccumulatedTime', 'number', '250', 'O maior quadro aceito, em milissegundos. Protege a volta de uma aba parada.', 'The longest frame accepted, in milliseconds. It protects the return from a paused tab.')
      ]),
      api('Métodos', 'Methods', [
        e('start()', 'void', '', 'Começa.', 'Starts.'),
        e('stop()', 'void', '', 'Para.', 'Stops.'),
        e('getFixedStepMs()', 'number', '', 'O tamanho do passo, em milissegundos.', 'The step length, in milliseconds.')
      ])
    ],
    cautions: [
      t('**No máximo dois passos por quadro.** Se um quadro demorar mais que isso, o atraso é descartado e o mundo anda mais devagar por um instante, em vez de travar.', '**At most two steps per frame.** If a frame takes longer than that, the delay is dropped and the world slows down for an instant, instead of freezing.')
    ],
    related: ['engine-context', 'measure', 'kinematic-body'],
    source: 'engine/core/GameLoop.ts'
  }
];
