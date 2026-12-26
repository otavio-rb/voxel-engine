import type { ModulePage } from '../types';
import { code, t, table } from '../write';

export const APPLICATIONS: ModulePage[] = [
  {
    id: 'lidar',
    lead: t('Um drone mede milhões de pontos no terreno. Agrupados em voxels, eles viram um mapa que se percorre e se mede.', 'A drone measures millions of points on the ground. Grouped into voxels, they become a map you can explore and measure.'),
    demo: {
      hint: t('Um levantamento fictício. Mude o tamanho do voxel, troque a cor e clique para ler a altitude.', 'A fictitious survey. Change the voxel size, switch the colour and click to read the altitude.'),
      code: code(`
// «1. Os pontos: x, y, altitude e classe, em metros.|1. The points: x, y, altitude and class, in metres.»
const CLASSES = { 2: ['«chão|ground»', 0xa58a62], 5: ['«árvore|tree»', 0x3f8f3a], 6: ['«prédio|building»', 0xc9553d] };
const pontos = [];
const chaoEm = (x, y) => 4 + Math.sin(x * 0.09) * 2.5 + Math.cos(y * 0.07) * 2.5;
for (let i = 0; i < 90000; i++) {
  const x = Math.random() * 46, y = Math.random() * 46;
  const predio = x > 8 && x < 19 && y > 10 && y < 22;
  const arvore = !predio && Math.hypot((x % 12) - 6, (y % 14) - 7) < 2.6 && y > 24;
  if (predio) pontos.push([x, y, 15 + Math.random() * 0.2, 6]);
  else if (arvore) pontos.push([x, y, chaoEm(x, y) + 3 + Math.random() * 3.5, 5]);
  else pontos.push([x, y, chaoEm(x, y), 2]);
}

// «2. Um bloco por classe e um por faixa de altitude.|2. One block per class and one per altitude band.»
for (const [classe, [name, color]] of Object.entries(CLASSES)) blockRegistry.register({ id: 50 + Number(classe), name, color });
for (let i = 0; i < 12; i++) {
  blockRegistry.register({ id: 60 + i, name: 'band ' + i, color: new THREE.Color().setHSL(0.62 - i * 0.052, 0.75, 0.52).getHex() });
}

const N = 48;
const cena = voxelScene({ size: N, sky: false, target: [23, 5, 23], distance: 66, fill: () => {} });

// «3. Agrupa: divide pelo tamanho do voxel e arredonda para baixo.|3. Group: divide by the voxel size and round down.»
let tamanho = 1, porAltura = true;
const agrupar = () => {
  cena.chunk.blocks.fill(AIR);
  let voxels = 0;
  for (const [x, y, altitude, classe] of pontos) {
    const vx = Math.floor(x / tamanho), vy = Math.floor(altitude / tamanho), vz = Math.floor((46 - y) / tamanho);
    if (cena.chunk.getBlock(vx, vy, vz) === AIR) voxels++;
    cena.chunk.setBlock(vx, vy, vz, porAltura ? 60 + Math.min(11, Math.floor(altitude / 1.5)) : 50 + classe);
  }
  cena.rebuild();
  cena.controls.target.set(23 / tamanho, 5 / tamanho, 23 / tamanho);
  hud(pontos.length + ' «pontos|points» · ' + voxels + ' voxels');
};
slider('«voxel (m)|voxel (m)»', { min: 1, max: 4, value: 1, step: 0.5 }, (valor) => { tamanho = valor; agrupar(); });
buttons({ '«Altitude ou classe|Altitude or class»': () => { porAltura = !porAltura; agrupar(); } });

// «4. O clique volta do voxel para a medida.|4. The click goes back from the voxel to the measurement.»
const clicar = (evento) => {
  const area = canvas.getBoundingClientRect();
  const direcao = new THREE.Vector3(
    ((evento.clientX - area.left) / area.width) * 2 - 1, 1 - ((evento.clientY - area.top) / area.height) * 2, 0.5
  ).unproject(cena.camera).sub(cena.camera.position).normalize();
  const acerto = raycastVoxel(cena.world, cena.camera.position, direcao, 300);
  if (acerto) hud('altitude ' + (acerto.point.y * tamanho).toFixed(1) + ' m · x ' + (acerto.point.x * tamanho).toFixed(1) + ' m');
};
canvas.addEventListener('click', clicar);
onStop(() => canvas.removeEventListener('click', clicar));`)
    },
    when: t('Para inspecionar terrenos, obras, linhas de energia ou florestas. O exemplo completo abre um arquivo seu: [abrir o visualizador de lidar](/examples/lidar/).', 'To inspect land, construction sites, power lines or forests. The full example opens a file of yours: [open the lidar viewer](/examples/lidar/).'),
    sections: [
      {
        title: t('O exemplo completo', 'The full example'),
        list: [
          t('Abre **LAS** de 1.0 a 1.4 sem compressão, e texto **XYZ** ou **CSV** com `x y z classe`.', 'Opens uncompressed **LAS** from 1.0 to 1.4, and **XYZ** or **CSV** text with `x y z class`.'),
          t('Sem arquivo, usa um levantamento fictício de 220 × 220 metros, com 345.819 pontos.', 'Without a file, it uses a fictitious survey of 220 × 220 metres, with 345,819 points.'),
          t('O voxel vai de 50 cm a 5 metros. A cor mostra altitude ou classe.', 'The voxel goes from 50 cm to 5 metres. The colour shows altitude or class.'),
          t('Um clique mostra a coordenada e a distância até o clique anterior.', 'A click shows the coordinate and the distance to the previous click.')
        ]
      },
      table('Os arquivos dele', 'Its files', [t('Arquivo', 'File'), t('Papel', 'Role')], [
        [t('`pointCloud.ts`'), t('Lê LAS e texto. Não conhece a engine', 'Reads LAS and text. It does not know the engine')],
        [t('`voxelVolume.ts`'), t('Agrupa pontos em voxels e volta do voxel para a coordenada', 'Groups points into voxels and goes back from voxel to coordinate')],
        [t('`content.ts`'), t('Os blocos de cada cor e o gerador', 'The blocks of each colour and the generator')],
        [t('`plugin.ts`'), t('Recebe o arquivo, distribui o volume aos workers e trata o clique', 'Receives the file, hands the volume to the workers and handles the click')]
      ], t('Todos em `examples/lidar`.', 'All in `examples/lidar`.')),
      {
        title: t('Com um levantamento real', 'With a real survey'),
        list: [
          t('**Coordenadas grandes.** UTM tem sete dígitos. Mantenha os pontos em 64 bits até subtrair a origem.', '**Large coordinates.** UTM has seven digits. Keep the points in 64 bits until you subtract the origin.'),
          t('**Densidade.** Com um voxel menor que a distância entre os pontos, o chão fica furado. Comece com o dobro dela.', '**Density.** With a voxel smaller than the distance between points, the ground gets holes. Start with twice that distance.'),
          t('**Eixos.** O levantamento usa Z para cima, e a engine usa Y. Leste vira X, altitude vira Y, e norte vira -Z.', '**Axes.** The survey uses Z up, and the engine uses Y. East becomes X, altitude becomes Y, and north becomes -Z.'),
          t('**LAZ.** O formato comprimido não é lido. Converta antes: `pdal translate entrada.laz saida.las`.', '**LAZ.** The compressed format is not read. Convert it first: `pdal translate input.laz output.las`.')
        ]
      }
    ],
    cautions: [
      t('**A medida tem a precisão do voxel.** Para um laudo, meça na nuvem original.', '**The measurement has the precision of the voxel.** For a report, measure in the original cloud.'),
      t('**O exemplo guarda tudo na memória do navegador.** Para bilhões de pontos, corte em pedaços e use o [carregamento assíncrono](async-voxels).', '**The example keeps everything in browser memory.** For billions of points, cut it into pieces and use [asynchronous loading](async-voxels).')
    ],
    related: ['async-voxels', 'raycast-voxel', 'real-places', 'repository-examples'],
    source: 'examples/lidar'
  },
  {
    id: 'tomography',
    lead: t('Um exame é uma pilha de fatias com um valor por ponto. Cada intervalo de valores vira um material.', 'A scan is a stack of slices with one value per point. Each range of values becomes a material.'),
    demo: {
      hint: t('Um volume fictício, com osso por dentro. Mova o corte e mude o limite do osso.', 'A fictitious volume, with bone inside. Move the cut and change the bone threshold.'),
      code: code(`
const N = 48;
blockRegistry.register({ id: 80, name: '«tecido|tissue»', color: 0xc97a6b });
blockRegistry.register({ id: 81, name: '«osso|bone»', color: 0xf1e8d2 });

// «O exame: um valor por voxel, como os de uma tomografia.|The scan: one value per voxel, like those of a CT.»
const exame = new Int16Array(N ** 3).fill(-1000);
for (let y = 0; y < N; y++) for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
  const r = Math.hypot((x - 23.5) / 17, (y - 26) / 21, (z - 23.5) / 20);
  const olho = Math.min(Math.hypot(x - 16, y - 28, z - 42), Math.hypot(x - 31, y - 28, z - 42));
  if (r > 1) continue;
  let valor = 40;
  if (r > 0.74 && r < 0.9 && olho > 5) valor = 700;   // «crânio|skull»
  if (Math.hypot(x - 23.5, z - 16) < 4 && y < 14) valor = 500;  // «coluna|spine»
  exame[(y * N + z) * N + x] = valor;
}

const cena = voxelScene({ size: N, sky: false, target: [24, 23, 24], distance: 72, fill: () => {} });
cena.controls.autoRotate = false;
cena.camera.position.set(72, 40, 58);

let corte = 26, limite = 300;
const desenhar = () => {
  let ossos = 0;
  for (let i = 0; i < exame.length; i++) {
    const visivel = i % N <= corte && exame[i] > -200;
    const osso = exame[i] > limite;
    cena.chunk.blocks[i] = visivel ? (osso ? 81 : 80) : AIR;
    if (visivel && osso) ossos++;
  }
  cena.rebuild();
  hud('«osso visível|visible bone»: ' + ossos + ' voxels');
};
slider('«corte|cut»', { min: 4, max: 47, value: 26, step: 1 }, (valor) => { corte = valor; desenhar(); });
slider('«limite|threshold»', { min: 0, max: 800, value: 300, step: 20 }, (valor) => { limite = valor; desenhar(); });`)
    },
    when: t('Para ensinar anatomia, inspecionar peças ou solo, e ver qualquer dado que venha em fatias.', 'To teach anatomy, inspect parts or soil, and view any data that comes in slices.'),
    sections: [
      { title: t('Em um mundo da engine', 'In an engine world'), intro: t('Com um volume grande, o corte e a geração ficam no chunk worker. Um [customGenerator](custom-generator) lê o exame ponto a ponto:', 'With a large volume, the cut and the generation stay in the chunk worker. A [customGenerator](custom-generator) reads the scan point by point:'), code: [{ label: 'scan.ts', file: 'tomography.ts' }] },
      {
        title: t('Os passos', 'The steps'),
        steps: [
          t('Extraia as fatias do arquivo original com uma biblioteca própria. A engine não lê DICOM.', 'Extract the slices from the original file with a dedicated library. The engine does not read DICOM.'),
          t('Junte-as em um `Int16Array` só.', 'Join them into a single `Int16Array`.'),
          t('Envie-o aos chunk workers. Ver [arquivo aberto pela pessoa](async-voxels#arquivo-aberto-pela-pessoa).', 'Send it to the chunk workers. See [file opened by the person](async-voxels#arquivo-aberto-pela-pessoa).'),
          t('Escolha os intervalos. Na escala Hounsfield, ar fica perto de -1000, água em 0, e osso acima de 300.', 'Choose the ranges. On the Hounsfield scale, air is near -1000, water at 0, and bone above 300.')
        ]
      }
    ],
    cautions: [
      t('**É uma visualização, não um exame.** A engine não foi validada para diagnóstico, e o volume desta página é inventado.', '**It is a visualization, not an exam.** The engine has not been validated for diagnosis, and the volume on this page is made up.')
    ],
    related: ['custom-generator', 'async-voxels', 'read-and-edit', 'lidar']
  },
  {
    id: 'real-places',
    lead: t('Uma grade de altitudes vira relevo, e uma cota vira água. Também dá para trazer cidades inteiras em 3D.', 'A grid of altitudes becomes terrain, and a level becomes water. You can also bring in whole cities in 3D.'),
    demo: {
      hint: t('Uma grade fictícia, com uma altitude por coluna. Suba o nível da água.', 'A fictitious grid, with one altitude per column. Raise the water level.'),
      code: code(`
const N = 48;

// «A grade: uma altitude, em metros, por coluna. Aqui ela é inventada; a sua vem de um arquivo.|The grid: one altitude, in metres, per column. Here it is made up; yours comes from a file.»
const metros = new Float32Array(N * N);
for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
  const vale = Math.abs(x - 24 - Math.sin(z * 0.16) * 7);
  const morro = 16 * Math.exp(-((x - 38) ** 2 + (z - 14) ** 2) / 70);
  metros[z * N + x] = 2 + vale * 0.42 + morro + Math.sin(x * 0.5) * Math.cos(z * 0.45);
}

const cena = voxelScene({ size: N, sky: false, target: [24, 6, 24], distance: 74, fill: () => {} });

const desenhar = (cota) => {
  let alagadas = 0;
  cena.chunk.blocks.fill(AIR);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const topo = Math.floor(metros[z * N + x]);
    const cor = topo > 15 ? BLOCKS.snow : topo > 10 ? BLOCKS.stone : topo > 4 ? BLOCKS.grass : BLOCKS.sand;
    for (let y = 0; y <= Math.max(topo, cota); y++) cena.chunk.setBlock(x, y, z, y <= topo ? cor : BLOCKS.water);
    if (cota > topo) alagadas++;
  }
  cena.rebuild();
  hud('«área alagada|flooded area»: ' + alagadas + ' m²');
};
slider('«nível da água (m)|water level (m)»', { min: 0, max: 18, value: 5, step: 1 }, desenhar);`)
    },
    when: t('Para mostrar um terreno conhecido, estudar uma área alagada ou visitar um lugar real.', 'To show a known terrain, study a flooded area or visit a real place.'),
    sections: [
      { title: t('Relevo em um mundo da engine', 'Terrain in an engine world'), code: [{ label: 'elevation.ts', file: 'heightmap.ts' }], note: t('Mude `seaLevel` e chame `ctx.world.reset()` para refazer o mundo com outra cota.', 'Change `seaLevel` and call `ctx.world.reset()` to rebuild the world with another level.') },
      {
        title: t('Cidades: o geo-voxels', 'Cities: geo-voxels'),
        intro: t('O exemplo `examples/geo-voxels` busca prédios e ruas no Google Photorealistic 3D Tiles e os converte em voxels de 1 metro. Ele traz a Avenida Paulista, o Parque Trianon, o Cristo Redentor e o Congresso Nacional.', 'The `examples/geo-voxels` example fetches buildings and streets from Google Photorealistic 3D Tiles and converts them into 1 metre voxels. It brings Avenida Paulista, Parque Trianon, Cristo Redentor and the National Congress of Brazil.'),
        steps: [
          t('Crie uma chave no Google Cloud com a Map Tiles API ativa.', 'Create a key in Google Cloud with the Map Tiles API enabled.'),
          t('Escreva-a em um arquivo `.env`, que não vai para o repositório: `VITE_GOOGLE_MAPS_API_KEY=sua-chave`.', 'Write it in an `.env` file, which does not go to the repository: `VITE_GOOGLE_MAPS_API_KEY=your-key`.'),
          t('Rode `npm run dev` e abra `/examples/geo-voxels/`.', 'Run `npm run dev` and open `/examples/geo-voxels/`.')
        ],
        note: t('Sem chave, ele mostra um volume simples de reserva. O caminho dos dados está em [Carregamento assíncrono](async-voxels#area-inteira).', 'Without a key, it shows a simple fallback volume. The path of the data is in [Asynchronous loading](async-voxels#area-inteira).')
      }
    ],
    cautions: [
      t('**A cota é um corte por altura.** A água aparece também em baixadas sem ligação com o rio. Para ela correr, use a [simulação de fluidos](fluid-lab).', '**The level is a cut by height.** Water also shows in hollows with no link to the river. For it to flow, use the [fluid simulation](fluid-lab).'),
      t('**A chave fica visível no navegador.** Restrinja-a aos seus domínios, defina um limite de uso e confira os termos do Google sobre guardar os dados.', '**The key is visible in the browser.** Restrict it to your domains, set a usage limit and check the Google terms on storing the data.')
    ],
    related: ['async-voxels', 'world-generator', 'fluid-lab', 'lidar'],
    source: 'examples/geo-voxels'
  },
  {
    id: 'digital-twin',
    lead: t('Um prédio, uma fábrica ou um armazém em voxels, que muda de cor conforme os sensores.', 'A building, a factory or a warehouse in voxels, which changes colour as the sensors report.'),
    demo: {
      hint: t('As leituras são simuladas. Desligue o ar de uma sala e veja a temperatura subir.', 'The readings are simulated. Turn off the air in a room and watch the temperature rise.'),
      code: code(`
// «Uma cor por faixa de temperatura, do azul ao vermelho.|One colour per temperature band, from blue to red.»
const CORES = 8;
for (let i = 0; i < CORES; i++) {
  blockRegistry.register({ id: 90 + i, name: 't' + i, color: new THREE.Color().setHSL(0.6 - i * 0.085, 0.8, 0.55).getHex() });
}

// «Cada sala é uma caixa de voxels no chão.|Each room is a box of voxels on the floor.»
const salas = {
  '«Escritório|Office»': { caixa: [3, 3, 18, 14], graus: 22, ar: true },
  '«Laboratório|Lab»': { caixa: [21, 3, 36, 14], graus: 20, ar: true },
  '«Servidores|Servers»': { caixa: [3, 17, 18, 28], graus: 24, ar: true },
  '«Estoque|Storage»': { caixa: [21, 17, 36, 28], graus: 26, ar: true }
};

const cena = voxelScene({
  size: 40, sky: false, target: [19.5, 0, 16], distance: 52,
  fill(ctx) {
    for (let x = 1; x < 39; x++) for (let z = 1; z < 31; z++) {
      ctx.setBlock(x, 0, z, BLOCKS.basalt);
      const parede = x < 3 || x > 36 || z < 3 || z > 28 || x === 19 || x === 20 || z === 15 || z === 16;
      const porta = (z > 7 && z < 11) || (x > 9 && x < 13) || (x > 27 && x < 31);
      const interna = x > 2 && x < 37 && z > 2 && z < 29;
      if (parede && !(porta && interna)) for (let y = 1; y < 5; y++) ctx.setBlock(x, y, z, BLOCKS.snow);
    }
  }
});
cena.controls.autoRotate = false;
cena.camera.position.set(28, 40, 48);

// «A leitura chega e o piso da sala muda de cor.|The reading arrives and the floor of the room changes colour.»
const receber = (sala, graus) => {
  const faixa = Math.max(0, Math.min(CORES - 1, Math.floor((graus - 16) / 3)));
  const [x0, z0, x1, z1] = sala.caixa;
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) cena.world.setBlockFast(x, 0, z, 90 + faixa);
};

buttons(Object.fromEntries(Object.entries(salas).map(([nome, sala]) => [nome, () => { sala.ar = !sala.ar; }])));

const timer = setInterval(() => {
  for (const sala of Object.values(salas)) {
    sala.graus += ((sala.ar ? 20 : 40) - sala.graus) * 0.05 + (Math.random() - 0.5) * 0.4;
    receber(sala, sala.graus);
  }
  hud(Object.entries(salas).map(([nome, { graus }]) => nome + ' ' + graus.toFixed(0) + '°').join(' · '));
}, 200);
onStop(() => clearInterval(timer));`)
    },
    when: t('Quando a geometria é fixa e o estado muda: temperatura, ocupação, máquinas ligadas, consumo por andar.', 'When the geometry is fixed and the state changes: temperature, occupancy, running machines, consumption per floor.'),
    sections: [
      { title: t('Em um mundo da engine', 'In an engine world'), intro: t("A página recebe a leitura do seu servidor e a repassa com `engine.send('sensor', reading)`. O plugin repinta a sala:", "The page gets the reading from your server and passes it on with `engine.send('sensor', reading)`. The plugin repaints the room:"), code: [{ label: 'twin.plugin.ts', file: 'twin.plugin.ts' }] },
      {
        title: t('Outros usos do mesmo desenho', 'Other uses of the same design'),
        list: [
          t('**Escavação.** `editSphere` devolve os voxels removidos. A contagem vezes o volume do voxel dá os metros cúbicos.', '**Excavation.** `editSphere` returns the removed voxels. The count times the voxel volume gives the cubic metres.'),
          t('**Linha de visada.** Um [raio](raycast-voxel) entre dois pontos diz se há algo no caminho, para antenas ou câmeras.', '**Line of sight.** A [ray](raycast-voxel) between two points tells whether something is in the way, for antennas or cameras.'),
          t('**Obra por etapas.** Um bloco por fase e um gerador que recebe a data mostram o andamento.', '**Construction in stages.** One block per phase and a generator that takes the date show the progress.')
        ]
      }
    ],
    cautions: [
      t('**A cor precisa de uma legenda.** Ponha-a na página, e desligue os [efeitos de cor](cinematic-pass) para que ela continue verdadeira.', '**The colour needs a legend.** Put it on the page, and turn off the [colour effects](cinematic-pass) so it stays true.')
    ],
    related: ['events', 'read-and-edit', 'async-voxels', 'raycast-voxel']
  },
  {
    id: 'fluid-lab',
    lead: t('Água como simulação, com medidas: área alagada, profundidade e a conta do que entrou e saiu.', 'Water as a simulation, with measurements: flooded area, depth and the balance of what came in and went out.'),
    demo: {
      hint: t('Uma barragem em um vale, com células de 2 metros. Rompa e acompanhe as medidas.', 'A dam in a valley, with 2 metre cells. Break it and follow the measurements.'),
      code: code(`
const X = 64, Y = 24, Z = 32, celula = 2;  // «2 metros por célula|2 metres per cell»
const barragem = 20;
const soloEm = (x, z) => Math.round(3 + Math.abs(z - 15.5 - Math.sin(x * 0.13) * 4) * 0.75 + (X - x) * 0.05);

// «Monta o vale em tijolos de 8³ células.|Builds the valley in bricks of 8³ cells.»
const fluido = new FluidVolume();
const montar = () => {
  fluido.clear();
  fluido.consumed = 0;
  for (let bx = 0; bx < X / 8; bx++) for (let by = 0; by < Y / 8; by++) for (let bz = 0; bz < Z / 8; bz++) {
    const ids = new Int16Array(512).fill(AIR), niveis = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {
      const x = bx * 8 + (i & 7), y = by * 8 + (i >> 6), z = bz * 8 + ((i >> 3) & 7);
      if (y < soloEm(x, z)) ids[i] = BLOCKS.stone;
      else if (x === barragem && y < 15) ids[i] = BLOCKS.basalt;
      else if (x < barragem && y < 13) { ids[i] = BLOCKS.water; niveis[i] = 255; }
    }
    fluido.load(bx, by, bz, ids, niveis);
  }
};
montar();
const inicial = fluido.volume;

const romper = () => {
  for (let y = 0; y < 15; y++) for (let z = 10; z < 23; z++)
    if (fluido.idAt(barragem, y, z) === BLOCKS.basalt) fluido.edit(barragem, y, z, AIR, 0);
};
buttons({ '«Romper|Break»': romper, '«Recomeçar|Restart»': montar });

// «Desenha o terreno, a barragem e a água.|Draws the ground, the dam and the water.»
const cena = view3D({ target: [32, 4, 16], distance: 62, autoRotate: false });
cena.camera.position.set(52, 40, 58);
const cubo = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5);
const criar = (color, total) => {
  const malha = new THREE.InstancedMesh(cubo, new THREE.MeshLambertMaterial({ color }), total);
  malha.frustumCulled = false;
  cena.add(malha);
  return malha;
};
const matriz = new THREE.Matrix4();
const solo = criar(0x7d8a5c, X * Z), dique = criar(0xb9b9c4, Z), agua = criar(0x3f9bf0, X * Z);
for (let x = 0; x < X; x++) for (let z = 0; z < Z; z++) solo.setMatrixAt(x * Z + z, matriz.makeScale(1, soloEm(x, z), 1).setPosition(x, 0, z));

let espera = 0;
cena.onFrame((ms) => {
  espera += ms;
  if (espera < 40) return;
  espera = 0;

  fluido.step();
  fluido.takeRequests();
  // «A foz: o que chega à última coluna sai do modelo.|The outlet: what reaches the last column leaves the model.»
  for (let y = 0; y < Y; y++) for (let z = 0; z < Z; z++) if (fluido.levelAt(X - 1, y, z) > 0) fluido.edit(X - 1, y, z, AIR, 0);

  let area = 0, fundura = 0;
  for (let x = 0; x < X; x++) for (let z = 0; z < Z; z++) {
    let lamina = 0;
    for (let y = soloEm(x, z); y < 15; y++) lamina += Math.max(0, fluido.levelAt(x, y, z)) / 255;
    agua.setMatrixAt(x * Z + z, matriz.makeScale(1, lamina || 1e-6, 1).setPosition(x, soloEm(x, z), z));
    if (x > barragem && lamina > 0) { area += celula ** 2; fundura = Math.max(fundura, lamina * celula); }
  }
  for (let z = 0; z < Z; z++) {
    const inteiro = fluido.idAt(barragem, 14, z) === BLOCKS.basalt;
    dique.setMatrixAt(z, matriz.makeScale(1, inteiro ? 15 - soloEm(barragem, z) : 1e-6, 1).setPosition(barragem, soloEm(barragem, z), z));
  }
  agua.instanceMatrix.needsUpdate = dique.instanceMatrix.needsUpdate = true;

  const erro = inicial - fluido.volume - fluido.consumed;
  hud('«área alagada|flooded area»: ' + area + ' m² · «fundura|depth»: ' + fundura.toFixed(1) + ' m · «diferença|difference»: ' + erro);
});`)
    },
    when: t('Para ensinar, comparar formas de terreno ou estimar onde a água se acumula. A versão completa tem 256 × 192 metros: [abrir o laboratório](/examples/fluid-lab/).', 'To teach, compare terrain shapes or estimate where water gathers. The full version is 256 × 192 metres: [open the lab](/examples/fluid-lab/).'),
    sections: [
      table('Das unidades para medidas', 'From units to measurements', [t('Medida', 'Measurement'), t('Como calcular', 'How to compute it')], [
        [t('Volume'), t('`volume / 255`, vezes o volume da célula. Com 2 metros, uma célula cheia tem 8 m³', '`volume / 255`, times the cell volume. With 2 metres, a full cell holds 8 m³')],
        [t('Profundidade', 'Depth'), t('A soma dos níveis da coluna, dividida por 255, vezes a altura da célula', 'The sum of the levels in the column, divided by 255, times the cell height')],
        [t('Área alagada', 'Flooded area'), t('As colunas com água, vezes a área da célula', 'The columns with water, times the cell area')],
        [t('Vazão de saída', 'Outflow'), t('Esvazie a borda com `edit`. O que sai se soma em `consumed`', 'Empty the edge with `edit`. What leaves adds up in `consumed`')],
        [t('Conferência', 'Check'), t('O inicial, mais `emitted`, menos `consumed`, menos `volume`. Precisa dar zero', 'The initial, plus `emitted`, minus `consumed`, minus `volume`. It must be zero')]
      ]),
      {
        title: t('Montar o seu caso', 'Building your case'),
        steps: [
          t('Escolha a célula e o domínio. Metade da célula são oito vezes mais células.', 'Choose the cell and the domain. Half the cell is eight times more cells.'),
          t('Converta o terreno em blocos sólidos, por exemplo a partir de uma [grade de altitudes](real-places).', 'Convert the terrain into solid blocks, for example from a [grid of altitudes](real-places).'),
          t('Ponha a água: células cheias para um reservatório, [nascentes](register-fluid) para um rio.', 'Add the water: full cells for a reservoir, [springs](register-fluid) for a river.'),
          t('Defina por onde ela sai.', 'Define where it leaves.'),
          t('Rode os passos e anote as medidas. Pare quando `activeCount` chegar a zero.', 'Run the steps and note the measurements. Stop when `activeCount` reaches zero.')
        ],
        note: t('O simulador está em [FluidVolume](fluid-volume). Em um domínio grande, rode-o em um worker.', 'The simulator is in [FluidVolume](fluid-volume). For a large domain, run it in a worker.')
      },
      {
        title: t('O que este modelo não calcula', 'What this model does not compute'),
        list: [
          t('**Tempo real.** Um passo não corresponde a segundos. A frente da água perde velocidade em chão plano mais do que na natureza.', '**Real time.** A step does not correspond to seconds. The water front slows down on flat ground more than in nature.'),
          t('**Inércia.** A água não ganha velocidade, não faz ondas e não ressalta.', '**Inertia.** Water does not gain speed, make waves or splash back.'),
          t('**Pressão.** Ela não sobe pelo outro lado de um tubo em U.', '**Pressure.** It does not rise on the other side of a U-shaped tube.'),
          t('**Atrito do leito e turbulência.**', '**Bed friction and turbulence.**')
        ]
      }
    ],
    cautions: [
      t('**Não use para mapa de risco, projeto de barragem ou plano de evacuação.** Para isso existem modelos hidráulicos validados, como o HEC-RAS.', '**Do not use it for risk maps, dam design or evacuation plans.** Validated hydraulic models exist for that, such as HEC-RAS.')
    ],
    related: ['fluid-volume', 'choose-fluid', 'real-places', 'run-fluid-worker'],
    source: 'examples/fluid-lab'
  },
  {
    id: 'repository-examples',
    lead: t('Cinco aplicações completas, que você pode abrir, ler e copiar.', 'Five complete applications that you can open, read and copy.'),
    sections: [
      table('Os exemplos', 'The examples', [t('Exemplo', 'Example'), t('Pasta', 'Folder'), t('O que ensina', 'What it teaches')], [
        [t('[Lidar](/examples/lidar/)'), t('`examples/lidar`'), t('Dados reais, medidas e volume enviado aos workers. Ver [Lidar de drone](lidar)', 'Real data, measurements and a volume sent to the workers. See [Drone lidar](lidar)')],
        [t('[Laboratório de fluidos](/examples/fluid-lab/)', '[Fluid lab](/examples/fluid-lab/)'), t('`examples/fluid-lab`'), t('Simulação fora de um mundo. Ver [Simulação de fluidos](fluid-lab)', 'Simulation outside a world. See [Fluid simulation](fluid-lab)')],
        [t('[Geo-voxels](/examples/geo-voxels/)'), t('`examples/geo-voxels`'), t('Lugares reais, com carregamento assíncrono. Ver [Relevo e lugares reais](real-places)', 'Real places, with asynchronous loading. See [Real terrain and places](real-places)')],
        [t('[Tiny-voxels](/examples/tiny-voxels/)'), t('`examples/tiny-voxels`'), t('Voxels de 4 cm, raymarch, escultura e fluidos', '4 cm voxels, raymarch, sculpting and fluids')],
        [t('[Jogo](/)', '[Game](/)'), t('`examples/game`'), t('Dimensões, clima, criaturas, interface e várias pessoas no mesmo mundo', 'Dimensions, weather, creatures, interface and several people in the same world')]
      ]),
      { title: t('Rodar no seu computador', 'Running on your computer'), code: [{ text: `git clone https://github.com/otavio-rb/voxel-engine.git
cd voxel-engine
npm install
npm run dev`, plain: true }], note: t('Os endereços ficam em `http://localhost:5173`.', 'The addresses are at `http://localhost:5173`.') },
      {
        title: t('Por onde começar', 'Where to start'),
        list: [
          t('**Para mostrar dados seus,** o lidar. É pequeno, com um arquivo por responsabilidade.', '**To show data of yours,** the lidar. It is small, with one file per responsibility.'),
          t('**Para uma simulação,** o laboratório de fluidos. Ele usa o simulador e o Three.js, sem engine worker.', '**For a simulation,** the fluid lab. It uses the simulator and Three.js, without an engine worker.'),
          t('**Para voxels pequenos,** o tiny-voxels. As decisões de memória e alcance estão no `README.md` dele, e `VITE_VOXELS_PER_METER` muda a resolução.', '**For small voxels,** tiny-voxels. The memory and range decisions are in its `README.md`, and `VITE_VOXELS_PER_METER` changes the resolution.'),
          t('**Para um jogo,** o jogo. Ele usa quase tudo da engine.', '**For a game,** the game. It uses almost everything in the engine.')
        ]
      }
    ],
    cautions: [
      t('**O geo-voxels precisa de uma chave do Google Maps.** Sem ela, mostra um volume de reserva.', '**Geo-voxels needs a Google Maps key.** Without it, it shows a fallback volume.'),
      t('**O modo com várias pessoas precisa de um servidor à parte:** `npm run server`. Ele faz parte do jogo, não da engine.', '**Playing with other people needs a separate server:** `npm run server`. It is part of the game, not of the engine.')
    ],
    related: ['first-world', 'lidar', 'fluid-lab', 'real-places']
  }
];
