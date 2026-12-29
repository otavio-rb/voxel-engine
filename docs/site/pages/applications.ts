import type { ModulePage } from '../types';
import { code, t, table } from '../write';

export const APPLICATIONS: ModulePage[] = [
  {
    id: 'lidar',
    lead: t('Um laser mede o lugar milhões de vezes por minuto, e cada eco vira um ponto. Agrupados em mini voxels, os pontos viram um mundo em 3D.', 'A laser measures the place millions of times per minute, and each echo becomes a point. Grouped into mini voxels, the points become a 3D world.'),
    demo: {
      hint: t('O Palácio de Belas-Artes de São Francisco, escaneado por avião. Veja o laser montar o lugar, e clique para medir.', 'The Palace of Fine Arts in San Francisco, scanned from a plane. Watch the laser build the place, and click to measure.'),
      code: code(`
// «1. Um arquivo LAS de verdade. Os pontos vêm na ordem em que o laser os mediu.|1. A real LAS file. The points come in the order the laser measured them.»
const nuvem = parseLas(await download('/geo/palace-of-fine-arts.las.gz'));
const { count, positions, classes, intensities, angles, passes } = nuvem;
const LADO = 0.25;  // «metros por voxel|metres per voxel»

// «2. Os blocos: quatro tons por classe, do eco fraco ao forte, e uma escala de altura.|2. The blocks: four shades per class, from weak to strong echo, and a height scale.»
const CLASSES = { 2: 0x9a9384, 5: 0x64824f, 6: 0xc4ab90, 9: 0x4a86b8 };
Object.values(CLASSES).forEach((cor, c) => {
  for (let tom = 0; tom < 4; tom++) {
    const color = new THREE.Color(cor).multiplyScalar(0.6 + tom * 0.18).getHex();
    blockRegistry.register({ id: 1 + c * 4 + tom, name: 'c' + c + tom, color });
  }
});
for (let i = 0; i < 24; i++) {
  blockRegistry.register({ id: 30 + i, name: 'h' + i, color: new THREE.Color().setHSL(0.66 - i * 0.028, 0.7, 0.5).getHex() });
}

const [X, Y, Z] = [22, 168, 1.6];  // «o canto do levantamento, em metros|the corner of the survey, in metres»
const lugar = (i) => [
  Math.floor((positions[i * 3] - X) / LADO),       // «leste vira x|east becomes x»
  Math.floor((positions[i * 3 + 2] - Z) / LADO) + 24,  // «altitude vira y|altitude becomes y»
  Math.floor((Y - positions[i * 3 + 1]) / LADO)    // «norte vira -z|north becomes -z»
];
const tipos = Object.keys(CLASSES).map(Number);
let porAltura = false;
const bloco = (i) => porAltura
  ? 30 + Math.min(23, Math.floor(positions[i * 3 + 2] / 2.2))
  : 1 + tipos.indexOf(classes[i]) * 4 + (intensities[i] >> 14);

// «3. Um mundo vazio, em volta do lugar.|3. An empty world, around the place.»
const cena = worldSandbox({
  center: [256, 128, 332], lookAt: [250, 80, 320], distance: 470, shaders: 'low',
  world: {
    chunkRenderer: 'raymarch', voxelsPerBlock: 4, chunkSize: 64,
    renderDistance: 7, verticalRenderDistance: 4, chunkYRange: [0, 4],
    raymarchLook: { sunShadowBlocks: 25, softSky: true }
  },
  generator: { id: 'vazio', generate() {} }
});
const { world, controls } = cena;
controls.enablePan = false;
controls.maxDistance = 520;

// «4. Os raios do laser, no ângulo em que cada ponto foi medido.|4. The laser rays, at the angle each point was measured.»
const RAIOS = 60;
const lasers = new THREE.LineSegments(
  new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(RAIOS * 6), 3)),
  new THREE.LineBasicMaterial({ color: 0x7ee787, transparent: true, opacity: 0.35 })
);
lasers.frustumCulled = false;
cena.add(lasers);

// «5. A cada quadro, mais um trecho da varredura entra no mundo.|5. On every frame, another stretch of the scan enters the world.»
// «São 149 colunas de 5 chunks. Só dá para escrever em chunk carregado.|There are 149 columns of 5 chunks. You can only write to a loaded chunk.»
while (world.getLoadedChunkCount() < 745) {
  hud('«preparando o mundo|preparing the world»: ' + Math.round(world.getLoadedChunkCount() / 7.45) + '%');
  await sleep(50);
}

let feitos = 0;
const mudaram = new Set();
const escrever = (de, ate, apagar) => {
  for (let i = de; i < ate; i++) world.setBlockFast(...lugar(i), apagar ? AIR : bloco(i), mudaram);
  world.flushDirtyChunks(mudaram);
  mudaram.clear();
};
cena.onFrame((ms) => {
  lasers.visible = feitos < count;
  if (feitos === count) return;
  const ate = Math.min(count, feitos + Math.ceil(ms * 45));
  escrever(feitos, ate);
  for (let r = 0; r < RAIOS; r++) {
    const i = feitos + Math.floor(((ate - feitos) * r) / RAIOS), [x, y, z] = lugar(i);
    const rumo = passes[i] % 2 ? 1 : -1;  // «as passadas ímpares voam para o norte|odd passes fly north»
    const inclina = Math.tan((angles[i] * Math.PI) / 180) * -rumo;
    lasers.geometry.attributes.position.array.set([x, y, z, x + inclina * 400, y + 400, z], r * 6);
  }
  lasers.geometry.attributes.position.needsUpdate = true;
  feitos = ate;
  hud('«passada|pass» ' + passes[ate - 1] + ' · ' + ate.toLocaleString() + ' «voxels de|voxels of» ' + LADO * 100 + ' cm');
});

buttons({
  '«Altura ou classe|Height or class»': () => { porAltura = !porAltura; escrever(0, feitos); },
  '«Escanear de novo|Scan again»': () => { escrever(0, feitos, true); feitos = 0; }
});

// «6. O clique volta do voxel para a medida.|6. The click goes back from the voxel to the measurement.»
canvas.onclick = (evento) => {
  const area = canvas.getBoundingClientRect(), olho = cena.camera;
  const direcao = new THREE.Vector3(
    ((evento.clientX - area.left) / area.width) * 2 - 1, 1 - ((evento.clientY - area.top) / area.height) * 2, 0.5
  ).unproject(olho).sub(olho.position).normalize();
  const acerto = raycastVoxel(world, olho.position, direcao, 1200);
  if (acerto) hud('altitude: ' + (Z + (acerto.point.y - 24) * LADO).toFixed(2) + ' m');
};
onStop(() => { canvas.onclick = null; });`)
    },
    when: t('Para inspecionar terrenos, obras, patrimônio histórico, linhas de energia ou florestas. O visualizador completo abre um arquivo seu e deixa voar por dentro dele: [abrir o visualizador de lidar](/examples/lidar/).', 'To inspect land, construction sites, heritage buildings, power lines or forests. The full viewer opens a file of yours and lets you fly through it: [open the lidar viewer](/examples/lidar/).'),
    sections: [
      {
        title: t('O que você está vendo', 'What you are looking at'),
        list: [
          t('**Os pontos são reais.** São 590.309 pontos do levantamento público da USGS de 2023, um por mini voxel de 25 cm.', '**The points are real.** There are 590,309 points from the 2023 public USGS survey, one per 25 cm mini voxel.'),
          t('**A ordem também.** O avião passou quatro vezes. Os voxels aparecem na sequência em que o laser os mediu, com o ângulo de cada raio, só que mais devagar.', '**So is the order.** The plane made four passes. The voxels appear in the sequence the laser measured them, with the angle of each ray, only slower.'),
          t('**Os buracos fazem parte.** O laser vem de cima: ele quase não alcança o que está embaixo da cúpula, e a água do lago não devolve o eco.', '**The gaps are part of it.** The laser comes from above: it hardly reaches what is under the dome, and the lake water does not return the echo.'),
          t('**A separação entre construção e árvore é nossa.** O arquivo original só marca chão e água. O resto foi separado com as plantas do OpenStreetMap e o jeito como o laser se espalha nas folhas.', '**The split between building and tree is ours.** The original file only marks ground and water. The rest was split with the OpenStreetMap footprints and the way the laser scatters in leaves.')
        ]
      },
      {
        title: t('E com um drone?', 'And with a drone?'),
        intro: t('O arquivo é o mesmo: o drone também entrega LAS. Ele voa mais baixo, então mede mais pontos por metro e vê melhor as paredes, em uma área menor.', 'The file is the same: a drone also delivers LAS. It flies lower, so it measures more points per metre and sees walls better, over a smaller area.')
      },
      table('O visualizador completo', 'The full viewer', [t('Arquivo', 'File'), t('Papel', 'Role')], [
        [t('`pointCloud.ts`'), t('Lê LAS de 1.0 a 1.4 e texto XYZ ou CSV. Não conhece a engine', 'Reads LAS from 1.0 to 1.4 and XYZ or CSV text. It does not know the engine')],
        [t('`voxelVolume.ts`'), t('Agrupa pontos em voxels e volta do voxel para a coordenada', 'Groups points into voxels and goes back from voxel to coordinate')],
        [t('`content.ts`'), t('Os blocos de cada cor e o gerador', 'The blocks of each colour and the generator')],
        [t('`plugin.ts`'), t('Recebe o arquivo, distribui o volume aos workers e trata o clique', 'Receives the file, hands the volume to the workers and handles the click')]
      ], t('Todos em `examples/lidar`. Lá os voxels vão de 25 cm a 5 metros.', 'All in `examples/lidar`. There the voxels go from 25 cm to 5 metres.')),
      {
        title: t('Com um levantamento seu', 'With a survey of yours'),
        list: [
          t('**Coordenadas grandes.** UTM tem sete dígitos. Mantenha os pontos em 64 bits até subtrair a origem.', '**Large coordinates.** UTM has seven digits. Keep the points in 64 bits until you subtract the origin.'),
          t('**Densidade.** Com um voxel menor que a distância entre os pontos, o chão fica furado. Com 16 pontos por metro quadrado, 25 cm já é o limite.', '**Density.** With a voxel smaller than the distance between points, the ground gets holes. With 16 points per square metre, 25 cm is already the limit.'),
          t('**Eixos.** O levantamento usa Z para cima, e a engine usa Y. Leste vira X, altitude vira Y, e norte vira -Z.', '**Axes.** The survey uses Z up, and the engine uses Y. East becomes X, altitude becomes Y, and north becomes -Z.'),
          t('**LAZ.** O formato comprimido não é lido. Converta antes: `pdal translate entrada.laz saida.las`.', '**LAZ.** The compressed format is not read. Convert it first: `pdal translate input.laz output.las`.')
        ]
      },
      {
        title: t('Onde achar dados abertos', 'Where to find open data'),
        list: [
          t('[Prefeitura de São Paulo](https://registry.opendata.aws/pmsp-lidar/): a cidade inteira. É a base da página da [Avenida Paulista](real-places).', '[City of São Paulo](https://registry.opendata.aws/pmsp-lidar/): the whole city. It is the base of the [Avenida Paulista](real-places) page.'),
          t('[USGS 3DEP](https://registry.opendata.aws/usgs-lidar/): boa parte dos Estados Unidos, em domínio público.', '[USGS 3DEP](https://registry.opendata.aws/usgs-lidar/): much of the United States, in the public domain.')
        ]
      }
    ],
    cautions: [
      t('**A medida tem a precisão do voxel.** Para um laudo, meça na nuvem original.', '**The measurement has the precision of the voxel.** For a report, measure in the original cloud.'),
      t('**Um voxel por ponto cabe na memória até alguns milhões.** Acima disso, corte em pedaços e use o [carregamento assíncrono](async-voxels).', '**One voxel per point fits in memory up to a few million.** Beyond that, cut it into pieces and use [asynchronous loading](async-voxels).')
    ],
    related: ['real-places', 'mesh-or-raymarch', 'async-voxels', 'raycast-voxel'],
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
      { title: t('Em um mundo da engine', 'In an engine world'), intro: t('Com um volume grande, o corte e a geração ficam no chunk worker. Um [volumeGenerator](volume-generator) copia o exame e escolhe o bloco de cada valor:', 'With a large volume, the cut and the generation stay in the chunk worker. A [volumeGenerator](volume-generator) copies the scan and picks the block for each value:'), code: [{ label: 'scan.ts', file: 'tomography.ts' }] },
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
    related: ['volume-generator', 'async-voxels', 'read-and-edit', 'lidar']
  },
  {
    id: 'real-places',
    lead: t('Um trecho real da avenida, com o MASP e o Parque Trianon, em voxels de 50 cm. Tudo está salvo em um arquivo de 0,7 MB: nada é buscado no Google.', 'A real stretch of the avenue, with MASP and Parque Trianon, in 50 cm voxels. Everything is saved in a 0.7 MB file: nothing is fetched from Google.'),
    demo: {
      hint: t('São 400 × 400 metros. Arraste para girar, troque a vista e clique em um prédio para ver o nome e a altura.', 'It is 400 × 400 metres. Drag to rotate, switch the view and click a building to see its name and height.'),
      code: code(`
// «1. O arquivo salvo: um cabeçalho em JSON e uma tabela por camada, com um número por coluna.|1. The saved file: a JSON header and one table per layer, with one number per column.»
const arquivo = await download('/geo/paulista.voxels.gz');
const fim = 4 + new DataView(arquivo).getUint32(0, true);
const mapa = JSON.parse(new TextDecoder().decode(arquivo.slice(4, fim)));
const N = mapa.size[0], dados = { N };
let posicao = fim;
for (const camada of mapa.layers) {
  const [nome, tipo] = camada.split(':');
  dados[nome] = new (tipo === 'u16' ? Uint16Array : Uint8Array)(arquivo, posicao, N * N);
  posicao += dados[nome].byteLength;
}
mapa.blocks.forEach(([name, color], i) => blockRegistry.register({ id: i + 1, name, color }));

// «2. O gerador lê a coluna e empilha: chão, vão livre e o que está em cima.|2. The generator reads the column and stacks: ground, open span and what is above it.»
const { world, camera, controls } = worldSandbox({
  shaders: 'low',
  center: [N / 2, 160, N / 2],
  world: {
    chunkRenderer: 'raymarch', voxelsPerBlock: 2, chunkSize: 64,
    renderDistance: 9, verticalRenderDistance: 6, chunkYRange: [0, 6],
    raymarchLook: { sunShadowBlocks: 60, softSky: true }
  },
  generator: {
    id: 'paulista',
    data: dados,
    generate(ctx) {
      const { N, ground, base, top, floor, body, roof, building } = DATA;
      for (let z = Math.max(0, ctx.startZ); z < Math.min(N, ctx.endZ); z++)
        for (let x = Math.max(0, ctx.startX); x < Math.min(N, ctx.endX); x++) {
          const i = z * N + x;
          const poe = (de, ate, id) => {
            for (let y = Math.max(de, ctx.startY); y < Math.min(ate, ctx.endY); y++) ctx.setBlock(x, y, z, id);
          };
          poe(0, ground[i] - 1, 1);
          poe(ground[i] - 1, ground[i], floor[i]);
          if (!body[i]) continue;
          poe(base[i], top[i] - 1, body[i]);
          poe(top[i] - 1, top[i], roof[i]);

          // «As linhas dos andares, só na casca. São desenho: o laser não vê as janelas.|The floor lines, only on the shell. They are drawn: the laser does not see the windows.»
          if (!building[i] || roof[i] === body[i]) continue;
          const casca = Math.min(top[i - 1] ?? 0, top[i + 1] ?? 0, top[i - N] ?? 0, top[i + N] ?? 0);
          for (let y = Math.max(casca, base[i]); y < top[i] - 3; y++)
            if (y % 6 > 3) poe(y, y + 1, body[i] + 1);
        }
    }
  }
});

// «3. Vistas prontas, e o clique que devolve o nome e a altura.|3. Ready views, and the click that returns the name and the height.»
const ver = (de, para) => { camera.position.set(...de); controls.target.set(...para); };
const vistas = {
  'MASP': () => ver([300, 180, 508], [388, 108, 412]),
  '«A avenida|The avenue»': () => ver([610, 230, 700], [330, 80, 370]),
  '«Do alto|From above»': () => ver([730, 380, 740], [390, 60, 400])
};
buttons(vistas);
vistas.MASP();
controls.autoRotate = false;
controls.maxDistance = 560;
controls.enablePan = false;

const credito = '© OpenStreetMap, «Prefeitura de São Paulo|City of São Paulo»';
canvas.onclick = (evento) => {
  const area = canvas.getBoundingClientRect();
  const direcao = new THREE.Vector3(
    ((evento.clientX - area.left) / area.width) * 2 - 1, 1 - ((evento.clientY - area.top) / area.height) * 2, 0.5
  ).unproject(camera).sub(camera.position).normalize();
  const acerto = raycastVoxel(world, camera.position, direcao, 2000);
  if (!acerto) return;
  const i = acerto.blockPos.z * N + acerto.blockPos.x;
  const nome = mapa.names[dados.building[i]] || mapa.blocks[(dados.body[i] || dados.floor[i]) - 1][0];
  hud(nome + ' · ' + ((dados.top[i] - dados.ground[i]) * mapa.cell).toFixed(1) + ' m · ' + credito);
};
onStop(() => { canvas.onclick = null; });

// «O lugar inteiro são 253 colunas de 7 chunks.|The whole place is 253 columns of 7 chunks.»
while (world.getLoadedChunkCount() < 1771) {
  hud('«carregando|loading» ' + Math.round(world.getLoadedChunkCount() / 17.71) + '%');
  await sleep(100);
}
hud(credito);`)
    },
    when: t('Para mostrar um bairro, um projeto ou um lugar conhecido sem depender de um serviço de mapas a cada visita.', 'To show a neighbourhood, a project or a known place without depending on a map service on every visit.'),
    sections: [
      table('De onde vem cada coisa', 'Where each thing comes from', [t('O que', 'What'), t('Fonte', 'Source')], [
        [t('Altura dos prédios, árvores, carros, viaduto e relevo', 'Height of buildings, trees, cars, overpass and terrain'), t('[Lidar da Prefeitura de São Paulo](https://registry.opendata.aws/pmsp-lidar/), de 2017, com licença GPL-3.0', '[Lidar from the City of São Paulo](https://registry.opendata.aws/pmsp-lidar/), from 2017, under the GPL-3.0 licence')],
        [t('Nomes dos prédios, ruas, faixas e ciclovia', 'Building names, streets, crossings and cycleway'), t('[OpenStreetMap](https://www.openstreetmap.org/copyright), com licença ODbL', '[OpenStreetMap](https://www.openstreetmap.org/copyright), under the ODbL licence')],
        [t('Cores e linhas dos andares', 'Colours and floor lines'), t('Escolha nossa. O laser mede forma, não cor', 'Our choice. The laser measures shape, not colour')]
      ]),
      {
        title: t('Buscar uma vez e salvar', 'Fetch once and save'),
        steps: [
          t('Baixe a área das fontes abertas. Foram 3 milhões de pontos.', 'Download the area from the open sources. It was 3 million points.'),
          t('Reduza a uma tabela, com um número por coluna do mapa: a altura do chão, onde o objeto começa e onde termina. É o começo separado do chão que deixa o vão do MASP livre.', 'Reduce it to a table, with one number per map column: the ground height, where the object starts and where it ends. Keeping the start apart from the ground is what leaves the span under MASP open.'),
          t('Comprima e guarde com o projeto. Aqui, `public/geo/paulista.voxels.gz`.', 'Compress it and keep it with the project. Here, `public/geo/paulista.voxels.gz`.')
        ],
        note: t('Os scripts que fizeram isso estão em `scripts/geo`, e servem para outro trecho da cidade.', 'The scripts that did this are in `scripts/geo`, and work for another part of the city.')
      },
      { title: t('Só relevo', 'Terrain only'), intro: t('Com uma grade de altitudes comum, o gerador é ainda menor:', 'With a plain grid of altitudes, the generator is even smaller:'), code: [{ label: 'elevation.ts', file: 'heightmap.ts' }] },
      {
        title: t('E o Google?', 'And Google?'),
        intro: t('O exemplo [geo-voxels](/examples/geo-voxels/) busca as fotos em 3D do Google Photorealistic 3D Tiles e precisa de uma chave `VITE_GOOGLE_MAPS_API_KEY`. A [política do serviço](https://developers.google.com/maps/documentation/tile/policies) não deixa guardar esse conteúdo, salvo exceções limitadas. Por isso o mapa desta página usa dados abertos.', 'The [geo-voxels](/examples/geo-voxels/) example fetches the 3D photos of Google Photorealistic 3D Tiles and needs a `VITE_GOOGLE_MAPS_API_KEY` key. The [service policy](https://developers.google.com/maps/documentation/tile/policies) does not allow keeping that content, except in limited cases. That is why the map on this page uses open data.')
      }
    ],
    cautions: [
      t('**É a avenida de 2017.** O que mudou depois não aparece, e os carros são os que passavam no dia do voo.', '**It is the avenue of 2017.** What changed later does not show, and the cars are the ones driving by on the day of the flight.'),
      t('**Mantenha o crédito das fontes na tela.** As duas licenças pedem isso.', '**Keep the credit to the sources on screen.** Both licences ask for it.')
    ],
    related: ['lidar', 'async-voxels', 'world-generator', 'mesh-or-raymarch'],
    source: 'scripts/geo'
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
        [t('[Lidar](/examples/lidar/)'), t('`examples/lidar`'), t('Dados reais, medidas e volume enviado aos workers. Ver [Lidar](lidar)', 'Real data, measurements and a volume sent to the workers. See [Lidar](lidar)')],
        [t('[Laboratório de fluidos](/examples/fluid-lab/)', '[Fluid lab](/examples/fluid-lab/)'), t('`examples/fluid-lab`'), t('Simulação fora de um mundo. Ver [Simulação de fluidos](fluid-lab)', 'Simulation outside a world. See [Fluid simulation](fluid-lab)')],
        [t('[Geo-voxels](/examples/geo-voxels/)'), t('`examples/geo-voxels`'), t('Lugares reais, com carregamento assíncrono. Ver [Avenida Paulista](real-places)', 'Real places, with asynchronous loading. See [Avenida Paulista](real-places)')],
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
