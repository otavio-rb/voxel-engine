import type { ModulePage } from '../types';
import { api, code, e, t, table } from '../write';

export const PAGE: ModulePage[] = [
  {
    id: 'voxel-engine',
    lead: t('O controle da engine no lado da página. Entrega o canvas ao worker, repassa teclado e mouse e avisa o que acontece no mundo.', 'The engine control on the page side. It hands the canvas to the worker, forwards keyboard and mouse and reports what happens in the world.'),
    demo: {
      visual: 'webgl',
      hint: t('Cada botão chama um método do `VoxelEngine`.', 'Each button calls a `VoxelEngine` method.'),
      code: code(`
const { engine } = engineSandbox();

buttons({
  '«Ir para o canto|Go to the corner»': () => engine.teleport(20, 8, 20),
  '«Andar|Walk»': () => engine.setFlightMode(false),
  '«Voar|Fly»': () => engine.setFlightMode(true),
  '«Para a frente|Forward»': () => {
    engine.setInputBlocked(false);
    engine.setMobileMode(true);
    engine.sendKeyDown('w');
    setTimeout(() => engine.sendKeyUp('w'), 600);
  },
  '«Voltar ao início|Back to the start»': () => engine.sendCommand('/spawn')
});

engine.on('stats', (s) => {
  hud(
    'x ' + s.x.toFixed(1) + ', y ' + s.y.toFixed(1) + ', z ' + s.z.toFixed(1) +
    ' · ' + s.fps + ' FPS · ' + s.loadedChunks + ' chunks'
  );
});`)
    },
    when: t('Em toda página que abre um mundo completo, com jogador. Para mostrar um objeto ou um volume dentro da sua própria cena Three.js, use [ChunkGeometry](chunk-geometry) ou [createOrbitCameraRig](orbit-camera-rig).', 'On every page that opens a full world, with a player. To show an object or a volume inside your own Three.js scene, use [ChunkGeometry](chunk-geometry) or [createOrbitCameraRig](orbit-camera-rig).'),
    runsIn: t('Na página.', 'On the page.'),
    entry: "import { VoxelEngine, type EngineStats } from '@voxel/engine';",
    sections: [
      api('Criar e encerrar', 'Create and close', [
        e('new VoxelEngine({ canvas, worker })', '', '', 'Crie o worker na chamada, com `new Worker(new URL(...))`, para o empacotador encontrá-lo.', 'Create the worker in the call, with `new Worker(new URL(...))`, so the bundler finds it.'),
        e('start(config?)', 'void', '', 'Liga a simulação, leva o jogador ao ponto inicial e tenta prender o ponteiro.', 'Turns the simulation on, takes the player to the starting point and tries to lock the pointer.'),
        e('hasStarted()', 'boolean', '', 'Se `start` já foi chamado.', 'Whether `start` has been called.'),
        e('destroy()', 'void', '', 'Solta o ponteiro, remove os ouvintes e encerra o worker.', 'Releases the pointer, removes the listeners and ends the worker.')
      ]),
      api('Opções de start', 'Options of start', [
        e('worldType', 'string', '', 'Id de um gerador ou de uma dimensão, para abrir no lugar do mundo inicial.', 'Id of a generator or a dimension, to open instead of the initial world.'),
        e('flight', 'boolean', '', '`true` começa voando e `false` começa andando. Sem a opção, vale `initialPlayerMode` do [runEngineWorker](run-engine-worker).', '`true` starts flying and `false` starts walking. Without it, `initialPlayerMode` of [runEngineWorker](run-engine-worker) applies.'),
        e('shaders', 'boolean', '', 'Liga ou desliga os efeitos de imagem. Sem a opção, eles começam ligados.', 'Turns the image effects on or off. Without it, they start on.')
      ]),
      api('Mundo e jogador', 'World and player', [
        e('teleport(x, y, z)', 'void', '', 'Move o jogador. As posições são em voxels.', 'Moves the player. Positions are in voxels.'),
        e('setFlightMode(enabled)', 'void', '', 'Alterna entre voar sem colisão e andar.', 'Switches between flying without collision and walking.'),
        e('regenerateWorld(worldType)', 'void', '', 'Troca de mundo.', 'Changes world.'),
        e('toggleShaders(enabled)', 'void', '', 'Liga e desliga os efeitos de imagem.', 'Turns the image effects on and off.'),
        e('sendCommand(command, args?)', 'void', '[]', 'Executa um [comando](built-in-commands), como `sendCommand(\'/time\', [\'noon\'])`.', 'Runs a [command](built-in-commands), such as `sendCommand(\'/time\', [\'noon\'])`.'),
        e('setGeneratorData(name, data)', 'void', '', 'Entrega um dado aos [geradores](async-voxels#arquivo-aberto-pela-pessoa), nos chunk workers. Refaça o mundo em seguida.', 'Delivers data to the [generators](async-voxels#arquivo-aberto-pela-pessoa), in the chunk workers. Rebuild the world afterwards.'),
        e('send(name, data?)', 'void', '', 'Manda uma mensagem para os plugins. Ver [Eventos e mensagens](events).', 'Sends a message to the plugins. See [Events and messages](events).')
      ]),
      api('Entrada', 'Input', [
        e('lockPointer(), unlockPointer()', '', '', 'Prendem e soltam o ponteiro do mouse. O navegador só deixa prender depois de um clique.', 'Lock and release the mouse pointer. The browser only allows locking after a click.'),
        e('isLockedPointer()', 'boolean', '', 'Se o ponteiro está preso.', 'Whether the pointer is locked.'),
        e('setInputBlocked(blocked)', 'void', '', 'Ignora teclado e mouse enquanto um menu está aberto.', 'Ignores keyboard and mouse while a menu is open.'),
        e('setMobileMode(enabled)', 'void', '', 'Para telas de toque: dispensa o ponteiro preso.', 'For touch screens: no pointer lock needed.'),
        e('getMobileMode()', 'boolean', '', 'Se o modo de toque está ligado.', 'Whether touch mode is on.'),
        e('setMobileLocked(locked)', 'void', '', 'No modo de toque, faz o papel de prender e soltar o ponteiro.', 'In touch mode, plays the part of locking and releasing the pointer.'),
        e('sendKeyDown(key), sendKeyUp(key)', 'void', '', 'Simulam teclas, por exemplo a partir de botões na tela.', 'Simulate keys, for example from on-screen buttons.'),
        e('sendMouseMove(dx, dy)', 'void', '', 'Gira a câmera. Só funciona com o ponteiro preso.', 'Turns the camera. It only works with the pointer locked.'),
        e('sendMouseDown(button), sendMouseUp(button)', 'void', '', 'Simulam o clique, que um plugin recebe em `mousedown` e `mouseup`. O botão 0 é o esquerdo e o 2, o direito.', 'Simulate a click, which a plugin gets as `mousedown` and `mouseup`. Button 0 is left and 2 is right.')
      ])
    ],
    cautions: [
      t('**Um canvas só serve uma vez.** Ele é entregue ao worker e não volta. Para criar outra engine, crie outro elemento.', '**A canvas only works once.** It is handed to the worker and does not come back. To create another engine, create another element.'),
      t('**O tamanho é o da janela.** Não há opção para desenhar em um painel menor.', '**The size is the window size.** There is no option to draw in a smaller panel.'),
      t('**As teclas são ignoradas com o foco em um `<input>`**, mas não em um `<textarea>`. Nesse caso, use `setInputBlocked(true)`.', '**Keys are ignored while an `<input>` has focus**, but not a `<textarea>`. In that case, use `setInputBlocked(true)`.')
    ],
    related: ['events', 'run-engine-worker', 'built-in-commands', 'first-world'],
    source: 'engine/core/VoxelEngine.ts'
  },
  {
    id: 'events',
    lead: t('Como a página e o worker conversam. A página manda com `send` e o plugin responde com `emitToMain`.', 'How the page and the worker talk. The page sends with `send` and the plugin answers with `emitToMain`.'),
    demo: {
      hint: t('Clique em um botão. A mensagem vai até o plugin no worker e a resposta volta.', 'Click a button. The message goes to the plugin in the worker and the answer comes back.'),
      code: code(`
const { engine, plugin } = engineSandbox();

// «No worker: um plugin que lê o mundo e responde.|In the worker: a plugin that reads the world and answers.»
plugin(\`
  ctx.onMessage('«contar|count»', ({ raio }) => {
    let total = 0;
    for (let x = -raio; x < raio; x++)
      for (let z = -raio; z < raio; z++)
        if (ctx.world.getBlock(x, 0, z) === BLOCKS.snow) total++;

    ctx.emitToMain('«contado|counted»', { raio, total });
  });
\`);

// «Na página: mandar e receber.|On the page: send and receive.»
engine.on('«contado|counted»', ({ raio, total }) => {
  print('«página recebeu|page received»:', total, '«blocos claros em|light blocks in»', 2 * raio, '×', 2 * raio);
});

const pedir = (raio) => {
  print('«página enviou|page sent»: «contar|count»', raio);
  engine.send('«contar|count»', { raio });
};

buttons({
  '«Contar em 8 × 8|Count in 8 × 8»': () => pedir(4),
  '«Contar em 32 × 32|Count in 32 × 32»': () => pedir(16)
});

await sleep(1500);  // «o piso precisa carregar|the floor has to load»
pedir(4);`)
    },
    when: t('Sempre que a interface precisa de algo do mundo, ou o contrário. A página não tem acesso a `world`, e por isso não há atalho.', 'Whenever the interface needs something from the world, or the other way round. The page has no access to `world`, so there is no shortcut.'),
    runsIn: t('`VoxelEngine` e `EngineContext` são ambos um `EventEmitter`. A classe também serve para eventos seus.', '`VoxelEngine` and `EngineContext` are both an `EventEmitter`. The class also works for events of your own.'),
    entry: "import { EventEmitter } from '@voxel/engine';",
    sections: [
      table('Eventos que chegam à página', 'Events that reach the page', [t('Nome', 'Name'), t('Conteúdo', 'Content'), t('Quando', 'When')], [
        [t('`stats`'), t('`EngineStats`'), t('A cada quadro, depois do início', 'Every frame, after the start')],
        [t('`engine:profile`'), t('Tempo de cada fase. Ver [Medir](measure)', 'Time of each phase. See [Measuring](measure)'), t('Uma vez por segundo', 'Once per second')],
        [t('`lock_change`'), t('`isLocked`, `wasLocked`'), t('O ponteiro foi preso ou solto', 'The pointer was locked or released')],
        [t('`voxel:edit`'), t('`action`, `position`, `normal`, `material`, `radius`'), t('Uma [VoxelTool](voxel-tool) editou o mundo', 'A [VoxelTool](voxel-tool) edited the world')],
        [t('`command:output`'), t('`text`'), t('Um comando respondeu', 'A command answered')],
        [t('`chunk:error`'), t('`x`, `y`, `z`, `message`'), t('O gerador falhou em um chunk', 'The generator failed on a chunk')],
        [t('`worker_error`'), t('O texto do erro', 'The error text'), t('Um worker teve um erro que ninguém tratou, ou não carregou', 'A worker had an error nobody handled, or did not load')],
        [t('`fatal_error`'), t('O texto do erro', 'The error text'), t('A engine não conseguiu começar', 'The engine could not start')],
        [t('`keydown`, `keyup`'), t('O `KeyboardEvent`', 'The `KeyboardEvent`'), t('Tecla apertada ou solta na página', 'Key pressed or released on the page')],
        [t('Qualquer outro', 'Any other'), t('O que o plugin enviou', 'Whatever the plugin sent'), t('Um plugin chamou `ctx.emitToMain`', 'A plugin called `ctx.emitToMain`')]
      ]),
      api('Dentro de stats', 'Inside stats', [
        e('x, y, z', 'number', '', 'Posição da câmera, em voxels.', 'Camera position, in voxels.'),
        e('chunkX, chunkY, chunkZ', 'number', '', 'O chunk em que ela está.', 'The chunk it is in.'),
        e('yaw, pitch, facing', '', '', 'Direção em radianos, e o ponto cardeal em português.', 'Direction in radians, and the compass point in Portuguese.'),
        e('fps, frameTimeMs, renderTimeMs, worstFrameMs', 'number', '', 'Desempenho. `worstFrameMs` é o pior quadro do último segundo.', 'Performance. `worstFrameMs` is the worst frame of the last second.'),
        e('triangles, calls, geometries, textures', 'number', '', 'Contadores do Three.js.', 'Three.js counters.'),
        e('loadedChunks, workers', '', '', 'Chunks carregados, e quantos workers estão livres, ocupados e com fila.', 'Loaded chunks, and how many workers are idle, busy and queued.'),
        e('gpuMemoryMB, voxelRamMB, workerMemory', '', '', 'Memória. O valor da GPU é uma estimativa.', 'Memory. The GPU value is an estimate.'),
        e('gpuRenderer, gpuTotalVram, cores', '', '', 'A máquina. `gpuTotalVram` é deduzido do nome da placa.', 'The machine. `gpuTotalVram` is guessed from the card name.'),
        e('dimension, isUnderwater', '', '', 'O mundo atual, e se a câmera está dentro d’água.', 'The current world, and whether the camera is under water.')
      ]),
      api('EventEmitter', 'EventEmitter', [
        e('on(event, callback)', '() => void', '', 'Escuta um evento. Devolve a função que para de escutar.', 'Listens to an event. Returns the function that stops listening.'),
        e('off(event, callback)', 'void', '', 'Para de escutar.', 'Stops listening.'),
        e('emit(event, payload?)', 'void', '', 'Dispara o evento. Um erro em um ouvinte vai para o console e não impede os outros.', 'Fires the event. An error in one listener goes to the console and does not stop the others.'),
        e('clear()', 'void', '', 'Remove todos os ouvintes.', 'Removes every listener.')
      ]),
      { title: t('Em TypeScript', 'In TypeScript'), code: [{ label: 'main.ts', file: 'messages.main.ts' }, { label: 'plugin.ts', file: 'messages.plugin.ts' }] }
    ],
    cautions: [
      t('**`stats` chega a cada quadro.** Limite a atualização da sua interface.', '**`stats` arrives every frame.** Limit how often you update your interface.'),
      t('**Os dados são copiados.** Um arquivo grande custa a cópia, na ida e na volta.', '**Data is copied.** A large file costs the copy, both ways.')
    ],
    related: ['voxel-engine', 'engine-context', 'command-registry', 'measure'],
    source: 'engine/core/EventEmitter.ts'
  },
  {
    id: 'orbit-camera-rig',
    lead: t('Uma câmera pronta que gira em volta de um ponto, para mostrar voxels na sua própria cena Three.js.', 'A ready-made camera that orbits a point, to show voxels in your own Three.js scene.'),
    demo: {
      visual: 'webgl',
      hint: t('Arraste para girar, use a roda para aproximar. A câmera não passa por baixo do chão.', 'Drag to turn, use the wheel to zoom. The camera does not go under the ground.'),
      code: code(`
const rig = createOrbitCameraRig(canvas, {
  target: [0, 4, 0],
  distance: 34,
  minDistance: 15,
  maxDistance: 70,
  autoRotate: true,
  autoRotateSpeed: 1.5
});

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
const cena = new THREE.Scene();
cena.add(new THREE.HemisphereLight(0xffffff, 0x222222, 2));

const torre = voxelObject(16, (ctx) => {
  for (let x = 0; x < 16; x++)
    for (let z = 0; z < 16; z++) {
      ctx.setBlock(x, 0, z, BLOCKS.stone);
      const borda = Math.max(Math.abs(x - 7.5), Math.abs(z - 7.5));
      if (borda < 5 && borda > 3) for (let y = 1; y < 10; y++) ctx.setBlock(x, y, z, BLOCKS.wood);
    }
});
torre.position.y = 8;
cena.add(torre);

renderer.setAnimationLoop(() => {
  rig.update();
  renderer.render(cena, rig.camera);
});

onStop(() => {
  renderer.setAnimationLoop(null);
  rig.dispose();
  renderer.dispose();
});`)
    },
    when: t('Em visualizadores e editores com uma cena Three.js sua, sem engine worker. Com o [VoxelEngine](voxel-engine), a câmera vive no worker, e quem a move é o [jogador](player) ou um [plugin](engine-context).', 'In viewers and editors with a Three.js scene of your own, without the engine worker. With [VoxelEngine](voxel-engine), the camera lives in the worker, and it is moved by the [player](player) or by a [plugin](engine-context).'),
    runsIn: t('Na página. Ela precisa ouvir o mouse do canvas, o que um worker não consegue.', 'On the page. It has to listen to the mouse on the canvas, which a worker cannot do.'),
    entry: "import { createOrbitCameraRig } from '@voxel/engine';",
    sections: [
      api('Opções', 'Options', [
        e('target', '[number, number, number]', '[0, 0, 0]', 'O ponto que a câmera olha.', 'The point the camera looks at.'),
        e('distance', 'number', '40', 'Distância inicial até o alvo.', 'Initial distance to the target.'),
        e('minDistance, maxDistance', 'number', '', 'Limites do zoom. Sem eles, o zoom é livre.', 'Zoom limits. Without them, zoom is free.'),
        e('maxPolarAngle', 'number', 'Math.PI * 0.495', 'Até onde a câmera desce, em radianos. O padrão para pouco antes do chão.', 'How low the camera goes, in radians. The default stops just above the ground.'),
        e('enableDamping', 'boolean', 'true', 'Deixa o movimento parar aos poucos.', 'Lets the movement come to rest gradually.'),
        e('autoRotate, autoRotateSpeed', '', 'false, 0.5', 'Giro automático e a velocidade dele.', 'Automatic turning and its speed.'),
        e('fov, near, far', 'number', '55, 0.1, 4000', 'Os valores da `PerspectiveCamera`.', 'The `PerspectiveCamera` values.')
      ]),
      api('O que ela devolve', 'What it returns', [
        e('camera', 'PerspectiveCamera', '', 'A câmera, para passar ao `render`.', 'The camera, to pass to `render`.'),
        e('controls', 'OrbitControls', '', 'Os controles do Three.js, para mudar o alvo ou ouvir eventos.', 'The Three.js controls, to change the target or listen to events.'),
        e('update()', 'void', '', 'Chame uma vez por quadro, antes de desenhar.', 'Call it once per frame, before drawing.'),
        e('setAspect(width, height)', 'void', '', 'Chame quando o canvas mudar de tamanho.', 'Call it when the canvas changes size.'),
        e('dispose()', 'void', '', 'Remove os ouvintes do mouse.', 'Removes the mouse listeners.')
      ])
    ],
    cautions: [
      t('**O canvas já precisa ter tamanho na criação.** A proporção da câmera sai dele. Se ele nascer escondido, chame `setAspect` depois.', '**The canvas needs a size when you create it.** The camera ratio comes from it. If it starts hidden, call `setAspect` later.')
    ],
    related: ['voxel-engine', 'chunk-geometry', 'fluid-lab', 'three-objects'],
    source: 'engine/camera/OrbitCameraRig.ts'
  }
];
