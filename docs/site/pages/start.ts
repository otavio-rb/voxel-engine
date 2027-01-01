import type { ModulePage } from '../types';
import { code, t, table } from '../write';

const TERM = [t('Palavra', 'Word'), t('O que é', 'What it is')];

const box = (x: number, y: number, w: number, title: string, lines: string[], colour: string) => `
  <rect x="${x}" y="${y}" width="${w}" height="${54 + lines.length * 21}" fill="#0d0d0d"/>
  <rect x="${x}" y="${y}" width="${w}" height="4" fill="${colour}"/>
  <text x="${x + 16}" y="${y + 33}" fill="#fff" font-size="17" font-weight="500">${title}</text>
  ${lines.map((line, i) => `<text x="${x + 16}" y="${y + 58 + i * 21}" fill="#b5b5b5" font-size="14">${line}</text>`).join('')}`;

const arrow = (x1: number, x2: number, y: number, label: string) => {
  const tip = x2 > x1 ? -9 : 9;
  return `<path d="M${x1} ${y}H${x2}M${x2 + tip} ${y - 5}L${x2} ${y}L${x2 + tip} ${y + 5}" fill="none" stroke="#7be38a" stroke-width="2"/>
  <text x="${(x1 + x2) / 2}" y="${y - 10}" fill="#dedede" font-size="13" text-anchor="middle">${label}</text>`;
};

const threads = (en: boolean) => {
  const l = (pt: string, english: string) => (en ? english : pt);
  return `<svg viewBox="0 0 1000 214" role="img" aria-label="${l('A página, o engine worker e os chunk workers', 'The page, the engine worker and the chunk workers')}" font-family="Rubik, sans-serif">
  ${box(0, 20, 230, l('A página', 'The page'), [l('Canvas, teclado e mouse', 'Canvas, keyboard, mouse'), l('Botões, menus e textos', 'Buttons, menus and text'), l('A sua interface', 'Your interface')], '#8fd8ff')}
  ${box(380, 20, 240, 'Engine worker', [l('Mundo e jogador', 'World and player'), l('Plugins e comandos', 'Plugins and commands'), l('Desenho da imagem', 'Drawing the image')], '#7be38a')}
  ${box(770, 20, 230, 'Chunk workers', [l('O seu gerador', 'Your generator'), l('Luz de cada chunk', 'Light of each chunk'), l('Malha de cada chunk', 'Mesh of each chunk')], '#ffc97a')}
  ${arrow(240, 370, 74, l('canvas e teclas', 'canvas and keys'))}
  ${arrow(370, 240, 118, l('eventos', 'events'))}
  ${arrow(630, 760, 74, l('faz o chunk X', 'make chunk X'))}
  ${arrow(760, 630, 118, l('chunk pronto', 'chunk ready'))}
  <text x="0" y="190" fill="#b5b5b5" font-size="14">${l('Cada caixa é uma thread. Uma não trava a outra, e elas só conversam por mensagens.', 'Each box is a thread. None blocks another, and they only talk through messages.')}</text>
</svg>`;
};

export const START: ModulePage[] = [
  {
    id: 'what-is',
    lead: t(
      'Uma engine de voxels para o navegador, em TypeScript e Three.js. Ela cuida do mundo, da geração, da imagem, da colisão, dos fluidos e da edição. Você decide o que cada voxel significa.',
      'A voxel engine for the browser, in TypeScript and Three.js. It handles the world, generation, rendering, collision, fluids and editing. You decide what each voxel means.'
    ),
    demo: {
      hint: t('Uma ilha feita de voxels. Arraste para girar e mude o código.', 'An island made of voxels. Drag to turn it and change the code.'),
      code: code(`
const LADO = 32;
const cena = view3D({ distance: 46 });

const ilha = voxelObject(LADO, (ctx) => {
  for (let x = 0; x < LADO; x++) {
    for (let z = 0; z < LADO; z++) {
      const borda = 14 - Math.hypot(x - 16, z - 16);
      if (borda < 0) continue;

      const topo = 16 + ctx.octaveBaseNoise(x, z, 0.4, 3) * 4;
      const fundo = topo - borda * 0.9;
      for (let y = Math.floor(fundo); y <= topo; y++) {
        const id = y > topo - 1 ? BLOCKS.grass
          : y > topo - 3 ? BLOCKS.dirt
          : BLOCKS.stone;
        ctx.setBlock(x, y, z, id);
      }
    }
  }

  // «Uma árvore.|A tree.»
  for (let y = 16; y < 24; y++) ctx.setBlock(16, y, 16, BLOCKS.wood);
  for (let x = 12; x <= 20; x++)
    for (let y = 22; y <= 28; y++)
      for (let z = 12; z <= 20; z++)
        if (Math.hypot(x - 16, y - 25, z - 16) < 4)
          ctx.setBlock(x, y, z, BLOCKS.leaves);
});

cena.add(ilha);`)
    },
    sections: [
      {
        title: t('Para que serve', 'What it is for'),
        list: [
          t('**Jogos** com terreno que se constrói e se quebra.', '**Games** with terrain you can build and break.'),
          t('**Dados reais** em 3D: uma nuvem de pontos de [lidar](lidar), uma [tomografia](tomography), o [relevo](real-places) de uma região.', '**Real data** in 3D: a [lidar](lidar) point cloud, a [CT scan](tomography), the [terrain](real-places) of a region.'),
          t('**Simulações**: água, lava e outros [fluidos](choose-fluid) célula por célula.', '**Simulations**: water, lava and other [fluids](choose-fluid) cell by cell.'),
          t('**Painéis vivos**, como um [gêmeo digital](digital-twin) que muda de cor com os sensores.', '**Live panels**, such as a [digital twin](digital-twin) that changes colour with its sensors.')
        ]
      },
      {
        title: t('Por onde começar', 'Where to start'),
        steps: [
          t('Copie os cinco arquivos de [Primeiro mundo](first-world) e veja algo na tela.', 'Copy the five files in [First world](first-world) and see something on screen.'),
          t('Leia [Como a engine funciona](how-it-works), para saber o que vai em cada arquivo.', 'Read [How the engine works](how-it-works), to know what goes in each file.'),
          t('Confira os [Limites atuais](current-limits) antes de levar um projeto adiante.', 'Check the [Current limits](current-limits) before taking a project further.')
        ]
      },
      {
        title: t('Como ler esta documentação', 'How to read this documentation'),
        list: [
          t('Cada página trata de um módulo. O resultado fica à esquerda e o código, à direita. Mude o código e ele roda de novo.', 'Each page covers one module. The result is on the left and the code on the right. Change the code and it runs again.'),
          t('Os exemplos já recebem os módulos prontos, e por isso não têm `import`. A linha de importação aparece logo abaixo.', 'The examples receive the modules ready to use, so they have no `import`. The import line appears right below.'),
          t('`BLOCKS`, `view3D`, `voxelObject`, `voxelScene`, `buttons`, `slider`, `hud` e `print` existem só nestas páginas, para encurtar o exemplo.', '`BLOCKS`, `view3D`, `voxelObject`, `voxelScene`, `buttons`, `slider`, `hud` and `print` exist only on these pages, to keep the example short.')
        ]
      }
    ],
    related: ['first-world', 'how-it-works', 'glossary', 'repository-examples']
  },
  {
    id: 'first-world',
    lead: t('Cinco arquivos pequenos que, juntos, abrem um mundo no navegador.', 'Five small files that together open a world in the browser.'),
    demo: {
      visual: 'webgl',
      hint: t('Um mundo pronto. Clique em um botão para mover a câmera.', 'A running world. Click a button to move the camera.'),
      code: code(`
// «O mesmo VoxelEngine do main.ts abaixo. Aqui os workers já existem.|The same VoxelEngine as main.ts below. Here the workers already exist.»
const { engine } = engineSandbox();

engine.on('stats', ({ fps, loadedChunks }) => {
  hud(fps + ' FPS, ' + loadedChunks + ' chunks');
});

buttons({
  '«Perto|Near»': () => engine.teleport(0, 5, 14),
  '«Longe|Far»': () => engine.teleport(0, 24, 34),
  '«Voltar ao início|Back to the start»': () => engine.sendCommand('/spawn')
});`)
    },
    sections: [
      {
        title: t('Instalar', 'Install'),
        intro: t('A engine ainda não está no npm. Baixe o repositório e aponte o seu projeto para a pasta `engine/`. É preciso Node.js 18 ou mais novo e um navegador com WebGL 2 e `OffscreenCanvas`.', 'The engine is not on npm yet. Download the repository and point your project to the `engine/` folder. You need Node.js 18 or newer and a browser with WebGL 2 and `OffscreenCanvas`.'),
        code: [
          { plain: true, text: 'git clone https://github.com/otavio-rb/voxel-engine.git\ncd voxel-engine\nnpm install\nnpm run dev' },
          { label: 'package.json', text: '"dependencies": { "@voxel/engine": "file:../voxel-engine/engine" }' }
        ],
        note: t('O pacote é TypeScript puro, sem etapa de build. No Vite, inclua `@voxel/engine` em `optimizeDeps.exclude` e libere a pasta em `server.fs.allow`.', 'The package is plain TypeScript, with no build step. In Vite, add `@voxel/engine` to `optimizeDeps.exclude` and allow the folder in `server.fs.allow`.')
      },
      {
        title: t('1. A página', '1. The page'),
        intro: t('O canvas ocupa a janela inteira. A engine o redimensiona.', 'The canvas fills the whole window. The engine resizes it.'),
        code: [{ label: 'index.html', file: 'start/index.html' }]
      },
      {
        title: t('2. O lado da página', '2. The page side'),
        intro: t('`start` liga a simulação e tenta prender o ponteiro. O navegador só permite isso depois de um clique, e por isso o clique chama `lockPointer` de novo.', '`start` turns the simulation on and tries to lock the pointer. The browser only allows that after a click, which is why the click calls `lockPointer` again.'),
        code: [{ label: 'main.ts', file: 'start/main.ts' }]
      },
      { title: t('3. O engine worker', '3. The engine worker'), intro: t('Onde o mundo vive e é desenhado.', 'Where the world lives and is drawn.'), code: [{ label: 'engine.worker.ts', file: 'start/engine.worker.ts' }] },
      { title: t('4. O chunk worker', '4. The chunk worker'), intro: t('Onde cada pedaço do mundo é gerado. A engine cria vários.', 'Where each piece of the world is generated. The engine creates several.'), code: [{ label: 'chunk.worker.ts', file: 'start/chunk.worker.ts' }] },
      {
        title: t('5. O conteúdo', '5. The content'),
        intro: t('Os blocos e o gerador. Os dois workers importam este arquivo.', 'The blocks and the generator. Both workers import this file.'),
        code: [{ label: 'content.ts', file: 'start/content.ts' }],
        note: t('O gerador se chama `default` porque é o nome que a dimensão padrão procura. Para usar outro nome, registre uma [dimensão](dimension-registry).', 'The generator is called `default` because that is the name the default dimension looks for. To use another name, register a [dimension](dimension-registry).')
      },
      table('Controles', 'Controls', [t('Entrada', 'Input'), t('O que faz', 'What it does')], [
        [t('W, A, S, D'), t('Andar ou voar', 'Walk or fly')],
        [t('Espaço', 'Space'), t('Pular, ou subir em voo', 'Jump, or rise in flight')],
        [t('Shift'), t('Agachar, ou descer em voo', 'Sneak, or sink in flight')],
        [t('Ctrl, ou W duas vezes', 'Ctrl, or W twice'), t('Correr', 'Run')]
      ])
    ],
    cautions: [
      t('**Registre o conteúdo nos dois workers.** Se o engine worker não conhecer os blocos, o mundo aparece, mas colisão, mira e fluidos não funcionam.', '**Register the content in both workers.** If the engine worker does not know the blocks, the world shows up, but collision, aiming and fluids do not work.'),
      t('**O clique ainda não faz nada.** A engine o entrega a um plugin, e você decide. Para quebrar e colocar blocos, use a [VoxelTool](voxel-tool).', '**A click does nothing yet.** The engine hands it to a plugin, and you decide. To break and place blocks, use [VoxelTool](voxel-tool).'),
      t('**A engine não traz interface.** Menu, chat, inventário e barra de blocos são da sua página.', '**The engine brings no interface.** Menu, chat, inventory and block bar belong to your page.')
    ],
    related: ['how-it-works', 'voxel-engine', 'run-engine-worker', 'block-registry', 'world-generator'],
    source: 'engine/index.ts'
  },
  {
    id: 'how-it-works',
    lead: t('A engine divide o trabalho em threads: a página cuida do usuário, um worker cuida do mundo e outros geram os pedaços dele.', 'The engine splits the work into threads: the page handles the user, one worker handles the world and others generate its pieces.'),
    figure: { pt: threads(false), en: threads(true) },
    sections: [
      table('O que vai em cada thread', 'What goes in each thread', [t('Thread'), t('Importe de', 'Import from'), t('O que você escreve nela', 'What you write in it')], [
        [t('Página', 'Page'), t('`@voxel/engine`'), t('A interface, com [VoxelEngine](voxel-engine)', 'The interface, with [VoxelEngine](voxel-engine)')],
        [t('Engine worker'), t('`@voxel/engine/worker`'), t('Regras, em [plugins](engine-context), com [runEngineWorker](run-engine-worker)', 'Rules, in [plugins](engine-context), with [runEngineWorker](run-engine-worker)')],
        [t('Chunk workers'), t('`@voxel/engine/chunk-worker`'), t('[Geradores](world-generator), com [runChunkWorker](run-chunk-worker)', '[Generators](world-generator), with [runChunkWorker](run-chunk-worker)')],
        [t('Fluid worker, opcional', 'Fluid worker, optional'), t('`@voxel/engine/chunk-worker`'), t('Só a chamada a [runFluidWorker](run-fluid-worker)', 'Only the call to [runFluidWorker](run-fluid-worker)')]
      ]),
      {
        title: t('A vida de um chunk', 'The life of a chunk'),
        intro: t('Um chunk é um cubo de voxels, em geral de 16 ou 32 por lado. O mundo é uma grade deles.', 'A chunk is a cube of voxels, usually 16 or 32 per side. The world is a grid of them.'),
        steps: [
          t('A câmera chega perto de uma região vazia, e o engine worker pede o chunk.', 'The camera comes near an empty region, and the engine worker asks for the chunk.'),
          t('Um chunk worker livre chama o seu gerador, que preenche os voxels.', 'A free chunk worker calls your generator, which fills in the voxels.'),
          t('O mesmo worker calcula a luz e a malha. No modo raymarch, em vez da malha, ele organiza os voxels em cubos de 8.', 'The same worker computes light and mesh. In raymarch mode, instead of a mesh, it sorts the voxels into cubes of 8.'),
          t('O chunk volta para o engine worker sem ser copiado, aparece na tela e dispara `chunk:ready`.', 'The chunk returns to the engine worker without being copied, appears on screen and fires `chunk:ready`.'),
          t('Quando a câmera se afasta, ele é descarregado. Se ela voltar, o gerador roda de novo.', 'When the camera moves away, it is unloaded. If the camera returns, the generator runs again.')
        ]
      },
      {
        title: t('O que isso exige do seu código', 'What this asks of your code'),
        list: [
          t('**Registre em cada worker.** Blocos, geradores e dimensões existem uma vez por thread. Use a mesma função `setup` nos dois workers.', '**Register in each worker.** Blocks, generators and dimensions exist once per thread. Use the same `setup` function in both workers.'),
          t('**O gerador responde sempre igual.** Os chunks nascem em qualquer ordem, em workers diferentes. Decida tudo pela posição e pela seed.', '**The generator always gives the same answer.** Chunks are born in any order, in different workers. Decide everything from position and seed.'),
          t('**Um objeto grande é desenhado em partes.** Uma árvore que cruza dois chunks precisa ser calculada pelos dois.', '**A large object is drawn in parts.** A tree crossing two chunks has to be computed by both.'),
          t('**A página não toca no mundo.** Ela manda [mensagens](events) e um plugin age.', '**The page does not touch the world.** It sends [messages](events) and a plugin acts.'),
          t('**Edições somem com o chunk.** Guarde as suas e reaplique em `chunk:ready`. Ver [Leitura e edição](read-and-edit).', '**Edits disappear with the chunk.** Keep yours and apply them again on `chunk:ready`. See [Reading and editing](read-and-edit).')
        ]
      },
      table('Pastas do repositório', 'Repository folders', [t('Pasta', 'Folder'), t('Conteúdo', 'Content')], [
        [t('`engine/`'), t('A engine. Nunca importa nada de `examples/`', 'The engine. It never imports from `examples/`')],
        [t('`examples/`'), t('Aplicações que usam a engine pelas três entradas públicas', 'Applications that use the engine through its three public entries')],
        [t('`docs/`'), t('Esta documentação', 'This documentation')],
        [t('`tests/`'), t('Testes, com `npm test`', 'Tests, with `npm test`')]
      ])
    ],
    related: ['first-world', 'voxel-engine', 'run-engine-worker', 'run-chunk-worker', 'glossary']
  },
  {
    id: 'units',
    lead: t('A unidade da cena é um voxel. A opção `voxelsPerBlock` diz quantos voxels formam um bloco, que é a medida de um metro usada pelo jogador e pela física.', 'The unit of the scene is one voxel. The `voxelsPerBlock` option says how many voxels make a block, the one-metre measure used by the player and by physics.'),
    demo: {
      hint: t('A mesma esfera de um metro em três escalas. Quanto mais voxels por bloco, mais detalhe e mais memória.', 'The same one-metre sphere at three scales. The more voxels per block, the more detail and the more memory.'),
      code: code(`
const escalas = [4, 8, 24];  // «voxels por bloco|voxels per block»
const cena = view3D({ distance: 3.4, autoRotate: false });

escalas.forEach((n, i) => {
  const esfera = voxelObject(n, (ctx) => {
    for (let x = 0; x < n; x++)
      for (let y = 0; y < n; y++)
        for (let z = 0; z < n; z++) {
          const raio = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2, z + 0.5 - n / 2);
          if (raio < n / 2) ctx.setBlock(x, y, z, BLOCKS.grass);
        }
  });

  // «Na engine a cena fica em voxels; aqui dividimos por n para comparar.|In the engine the scene stays in voxels; here we divide by n to compare.»
  esfera.scale.setScalar(1 / n);
  esfera.position.set((i - 1) * 1.2, 0, (1 - i) * 1.2);
  cena.add(esfera);

  print(n + ' «voxels por bloco|voxels per block»:', (100 / n).toFixed(1) + ' cm «por voxel|per voxel»,', n ** 3, '«voxels em 1 m³|voxels in 1 m³»');
});`)
    },
    sections: [
      table('De bloco para voxel', 'From block to voxel', [t('`voxelsPerBlock`'), t('Tamanho do voxel', 'Voxel size'), t('Uso comum', 'Common use')], [
        [t('1'), t('1 m'), t('Mundo de blocos grandes', 'World of large blocks')],
        [t('8'), t('12,5 cm', '12.5 cm'), t('Móveis e casas com detalhe', 'Furniture and detailed houses')],
        [t('25'), t('4 cm'), t('Mundo de voxels minúsculos, com [raymarch](mesh-or-raymarch)', 'World of tiny voxels, with [raymarch](mesh-or-raymarch)')]
      ]),
      {
        title: t('Coordenadas', 'Coordinates'),
        list: [
          t('Y aponta para cima. X e Z são o chão, e o norte é -Z.', 'Y points up. X and Z are the ground, and north is -Z.'),
          t('O voxel `(x, y, z)` ocupa o cubo entre `(x, y, z)` e `(x + 1, y + 1, z + 1)`. O centro dele é a posição mais 0,5.', 'Voxel `(x, y, z)` fills the cube between `(x, y, z)` and `(x + 1, y + 1, z + 1)`. Its centre is the position plus 0.5.'),
          t('O voxel de um ponto é `Math.floor` de cada eixo. `Math.round` e `| 0` erram em posições negativas.', 'The voxel of a point is `Math.floor` of each axis. `Math.round` and `| 0` are wrong at negative positions.'),
          t('O chunk de um voxel é `Math.floor(x / chunkSize)`.', 'The chunk of a voxel is `Math.floor(x / chunkSize)`.')
        ]
      },
      table('Unidade de cada grandeza', 'Unit of each quantity', [t('Grandeza', 'Quantity'), t('Unidade', 'Unit')], [
        [t('Posições, geradores, edição e raio do `editSphere`', 'Positions, generators, editing and the `editSphere` radius'), t('Voxels')],
        [t('`renderDistance`, `chunkYRange`'), t('Chunks')],
        [t('`MOVEMENT` do [jogador](player)', 'The [player](player) `MOVEMENT` table'), t('Blocos por tick de 50 ms. `scaleMovement` converte para voxels', 'Blocks per 50 ms tick. `scaleMovement` converts to voxels')],
        [t('Gravidade de uma [dimensão](dimension-registry)', 'Gravity of a [dimension](dimension-registry)'), t('0,008 é 1 G', '0.008 is 1 G')],
        [t('Velocidade das [partículas](voxel-particles)', '[Particle](voxel-particles) speed'), t('Voxels por tick de 50 ms', 'Voxels per 50 ms tick')],
        [t('Ângulos', 'Angles'), t('Radianos', 'Radians')],
        [t('Luz', 'Light'), t('De 0 a 15', 'From 0 to 15')]
      ])
    ],
    cautions: [
      t('**O gerador trabalha em voxels.** Com `voxelsPerBlock` maior que 1, divida a posição por `ctx.voxelsPerBlock` antes do ruído, para o relevo manter o tamanho.', '**The generator works in voxels.** With `voxelsPerBlock` above 1, divide the position by `ctx.voxelsPerBlock` before the noise, so the terrain keeps its size.'),
      t('**O custo cresce ao cubo.** Dobrar os voxels por bloco multiplica por oito os voxels do mesmo lugar.', '**The cost grows with the cube.** Doubling the voxels per block means eight times the voxels in the same place.')
    ],
    related: ['world-options', 'world-generator', 'player', 'tune']
  },
  {
    id: 'glossary',
    lead: t('As palavras que aparecem em toda a documentação, em uma frase cada.', 'The words used throughout the documentation, one sentence each.'),
    sections: [
      table('Mundo', 'World', TERM, [
        [t('**Voxel**'), t('Um cubo da grade. É o menor pedaço do mundo e guarda um número: o id do bloco.', 'One cube of the grid. It is the smallest piece of the world and holds a number: the block id.')],
        [t('**Bloco**', '**Block**'), t('Duas coisas, conforme a frase: um tipo registrado, como pedra, ou a medida de um metro.', 'Two things, depending on the sentence: a registered type, such as stone, or the one-metre measure.')],
        [t('**Chunk**'), t('Um cubo de voxels, em geral de 16 ou 32 por lado. O mundo carrega e descarrega chunks inteiros.', 'A cube of voxels, usually 16 or 32 per side. The world loads and unloads whole chunks.')],
        [t('**Seed**'), t('O número que decide o sorteio do mundo. A mesma seed dá sempre o mesmo mundo.', 'The number that decides how the world is drawn. The same seed always gives the same world.')],
        [t('**Gerador**', '**Generator**'), t('A função que preenche os voxels de um chunk. Ver [WorldGenerator](world-generator).', 'The function that fills in the voxels of a chunk. See [WorldGenerator](world-generator).')],
        [t('**Ruído**', '**Noise**'), t('Uma função que devolve valores aleatórios, mas parecidos em lugares vizinhos. É o que faz morros em vez de chuvisco.', 'A function that returns random values that stay similar in nearby places. It is what makes hills instead of static.')],
        [t('**Bioma**', '**Biome**'), t('A região em que valem os mesmos blocos de superfície, como deserto.', 'A region where the same surface blocks apply, such as desert.')],
        [t('**Dimensão**', '**Dimension**'), t('Um mundo com gerador, gravidade e céu próprios.', 'A world with its own generator, gravity and sky.')]
      ]),
      table('Execução', 'Running', TERM, [
        [t('**Thread**'), t('Uma linha de execução. O que trava uma não trava a outra.', 'A line of execution. What blocks one does not block another.')],
        [t('**Worker**'), t('Uma thread do navegador sem acesso à página. A engine roda dentro deles.', 'A browser thread with no access to the page. The engine runs inside them.')],
        [t('**Tick**'), t('Um passo da simulação, sempre do mesmo tamanho. O padrão são 60 por segundo.', 'One step of the simulation, always the same length. The default is 60 per second.')],
        [t('**Quadro**', '**Frame**'), t('Uma imagem desenhada. A quantidade por segundo varia com a máquina.', 'One drawn image. How many per second depends on the machine.')],
        [t('**Plugin**'), t('Um pedaço de código seu que roda no engine worker. Ver [EngineContext e plugins](engine-context).', 'A piece of your code that runs in the engine worker. See [EngineContext and plugins](engine-context).')],
        [t('**Registro**', '**Registry**'), t('Uma lista global de uma thread, como a de blocos ou a de geradores.', 'A global list of one thread, such as the one for blocks or generators.')]
      ]),
      table('Imagem', 'Rendering', TERM, [
        [t('**Malha**', '**Mesh**'), t('Os triângulos de um chunk. Só as faces à vista viram triângulos.', 'The triangles of a chunk. Only visible faces become triangles.')],
        [t('**Greedy meshing**'), t('Juntar faces vizinhas iguais em um retângulo só, para desenhar menos.', 'Merging equal neighbouring faces into a single rectangle, to draw less.')],
        [t('**Raymarch**'), t('Desenhar sem triângulos: cada pixel anda pela grade até achar um voxel.', 'Drawing without triangles: each pixel walks the grid until it finds a voxel.')],
        [t('**Brick**'), t('Um cubo de 8 × 8 × 8 voxels, a unidade de memória do raymarch e do fluido por volume.', 'A cube of 8 × 8 × 8 voxels, the memory unit of raymarch and of the volume fluid.')],
        [t('**Passe**', '**Pass**'), t('Um efeito aplicado sobre a imagem pronta, como brilho ou ajuste de cor.', 'An effect applied over the finished image, such as glow or colour grading.')],
        [t('**Oclusão de ambiente**', '**Ambient occlusion**'), t('O escurecimento dos cantos, onde chega menos luz.', 'The darkening of corners, where less light arrives.')],
        [t('**LOD**'), t('Menos detalhe para o que está longe. Ver `lodRings` em [Opções do mundo](world-options).', 'Less detail for what is far away. See `lodRings` in [World options](world-options).')]
      ])
    ],
    related: ['units', 'how-it-works', 'current-limits']
  },
  {
    id: 'current-limits',
    lead: t('O que a versão 0.1.0 não faz. Leia antes de escolher a engine para um projeto.', 'What version 0.1.0 does not do. Read it before choosing the engine for a project.'),
    sections: [
      {
        title: t('Dados', 'Data'),
        list: [
          t('**Não salva o mundo.** Edições e água somem quando o chunk descarrega. É preciso [guardar e reaplicar](read-and-edit).', '**It does not save the world.** Edits and water disappear when the chunk unloads. You have to [keep and reapply them](read-and-edit).'),
          t('**Não abre arquivos.** LAS, DICOM, GeoTIFF e modelos 3D precisam de um leitor. O exemplo de [lidar](lidar) traz um leitor de LAS simples.', '**It does not open files.** LAS, DICOM, GeoTIFF and 3D models need a reader. The [lidar](lidar) example includes a simple LAS reader.'),
          t('**Um número por voxel.** Cada posição guarda o id do bloco e o nível de fluido. Outros dados ficam em uma estrutura sua.', '**One number per voxel.** Each position holds the block id and the fluid level. Other data goes in a structure of yours.'),
          t('**Até 1024 tipos de bloco**, e 255 no raymarch.', '**Up to 1024 block types**, and 255 in raymarch.'),
          t('**Não conhece latitude e longitude.** A conversão de coordenadas é da aplicação.', '**It does not know latitude and longitude.** Converting coordinates is up to the application.')
        ]
      },
      {
        title: t('Imagem', 'Rendering'),
        list: [
          t('**Só WebGL 2.** Não há WebGPU.', '**WebGL 2 only.** There is no WebGPU.'),
          t('**Sem texturas.** Cada voxel tem uma cor. O campo `roughness` do bloco ainda não muda a imagem.', '**No textures.** Each voxel has a colour. The block `roughness` field does not change the image yet.'),
          t('**Só líquidos são transparentes.** Um bloco sólido com `transparent: true` é desenhado opaco no modo de malha.', '**Only liquids are transparent.** A solid block with `transparent: true` is drawn opaque in mesh mode.'),
          t('**Tela inteira.** O `VoxelEngine` usa o tamanho da janela. Um mundo dentro de um painel exige trabalho próprio.', '**Full screen.** `VoxelEngine` uses the window size. A world inside a panel takes extra work.'),
          t('**Raymarch sem detalhe por distância.** O alcance é limitado pela memória de vídeo.', '**No distance detail in raymarch.** Its range is limited by video memory.')
        ]
      },
      {
        title: t('Simulação', 'Simulation'),
        list: [
          t('**Física simples.** Caixas retas contra a grade. Não há objetos que giram e tombam, juntas nem veículos.', '**Simple physics.** Upright boxes against the grid. No objects that spin and topple, no joints, no vehicles.'),
          t('**Água sem pressão nem inércia.** Ver o que cada modelo calcula em [Escolher o simulador](choose-fluid).', '**Water without pressure or inertia.** See what each model computes in [Choosing a simulator](choose-fluid).'),
          t('**Autômato com área limitada.** O [FluidCellularAutomata](fluid-ca) aceita posições de -20.000 a 20.000 voxels em X e Z.', '**Automaton with a limited area.** [FluidCellularAutomata](fluid-ca) accepts positions from -20,000 to 20,000 voxels in X and Z.')
        ]
      },
      {
        title: t('Uso', 'Use'),
        list: [
          t('**Fora do npm.** A engine é usada a partir do repositório.', '**Not on npm.** The engine is used from the repository.'),
          t('**Nomes ainda podem mudar** até a versão 1.0.', '**Names may still change** until version 1.0.'),
          t('**Sem multiplayer.** O jogo de exemplo tem um servidor próprio.', '**No multiplayer.** The example game has its own server.'),
          t('**Sem interface.** Menus, chat e controles de toque são da aplicação.', '**No interface.** Menus, chat and touch controls belong to the application.')
        ]
      }
    ],
    related: ['units', 'voxel-light', 'block-surface', 'tune']
  }
];
