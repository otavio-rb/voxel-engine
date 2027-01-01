import type { ModulePage } from '../types';
import { api, code, e, t, table } from '../write';

const ENGINE_WORKER = t('Engine worker.', 'Engine worker.');
const viaShaders = (name: string) => t(
  `Engine worker. A classe não é exportada: use a que a engine criou, em \`ctx.shaders.${name}\`.`,
  `Engine worker. The class is not exported: use the one the engine created, in \`ctx.shaders.${name}\`.`
);
const level = (pt: string, en: string) => t(
  `Já ligado a partir do nível ${pt} do [ShaderPipeline](shader-pipeline). Mexa nele só para ajustar o visual.`,
  `Already on from the ${en} level of the [ShaderPipeline](shader-pipeline). Touch it only to adjust the look.`
);

export const RENDERING: ModulePage[] = [
  {
    id: 'mesh-or-raymarch',
    lead: t('Há duas formas de desenhar os voxels: com triângulos, ou com um raio por pixel. O resto do seu código não muda.', 'There are two ways to draw the voxels: with triangles, or with one ray per pixel. The rest of your code does not change.'),
    demo: {
      hint: t("O mesmo terreno, com voxels de 12 cm. Troque `'mesh'` por `'raymarch'` na primeira linha e compare os números.", "The same terrain, with 12 cm voxels. Change `'mesh'` to `'raymarch'` in the first line and compare the numbers."),
      code: code(`
const modo = 'mesh';

const { world, renderer, onFrame } = worldSandbox({
  world: { chunkRenderer: modo, chunkSize: 32, voxelsPerBlock: 8, renderDistance: 6, chunkYRange: [0, 1] },
  lookAt: [0, 12, 0], distance: 120,
  generator: {
    id: 'morro',
    generate(ctx) {
      for (let x = ctx.startX; x < ctx.endX; x++)
        for (let z = ctx.startZ; z < ctx.endZ; z++) {
          if (Math.hypot(x, z) > 44) continue;
          const altura = 16 + ctx.octaveBaseNoise(x / 8, z / 8, 0.12, 3) * 12;
          for (let y = ctx.startY; y < Math.min(ctx.endY, altura); y++)
            ctx.setBlock(x, y, z, y > altura - 2 ? BLOCKS.grass : BLOCKS.stone);
        }
    }
  }
});

onFrame(() => {
  const { triangles, calls } = renderer.info.render;
  hud(world.getLoadedChunkCount() + ' chunks · ' + triangles + ' «triângulos|triangles» · ' + calls + ' «desenhos|draw calls»');
});`)
    },
    when: t('Comece pela malha. Mude para o raymarch quando o voxel ficar menor que uns 10 cm: nesse tamanho, a malha fica maior que os próprios dados.', 'Start with the mesh. Switch to raymarch when the voxel gets smaller than about 10 cm: at that size, the mesh becomes larger than the data itself.'),
    runsIn: t('A opção `chunkRenderer` do [mundo](world-options), no engine worker.', 'The `chunkRenderer` option of the [world](world-options), in the engine worker.'),
    sections: [
      { title: t('Exemplo', 'Example'), code: [{ label: 'engine.worker.ts', text: `runEngineWorker({
  createChunkWorker,
  world: {
    chunkRenderer: 'raymarch',
    voxelsPerBlock: 25,
    chunkSize: 32,
    chunkYRange: [0, 5],
    verticalRenderDistance: 3,
    surfacePinRange: null
  }
});` }] },
      table('Comparação', 'Comparison', [t(''), t("`'mesh'`"), t("`'raymarch'`")], [
        [t('Como desenha', 'How it draws'), t('Uma malha por chunk', 'One mesh per chunk'), t('Um raio por pixel, em um só desenho', 'One ray per pixel, in a single draw')],
        [t('Melhor para', 'Best for'), t('Voxels grandes e superfícies planas', 'Large voxels and flat surfaces'), t('Voxels de poucos centímetros', 'Voxels of a few centimetres')],
        [t('O custo cresce com', 'The cost grows with'), t('A quantidade de triângulos', 'The number of triangles'), t('A quantidade de pixels', 'The number of pixels')],
        [t('Luz das lâmpadas', 'Lamp light'), t('Em 15 níveis, por voxel', 'In 15 levels, per voxel'), t('Por pixel e colorida', 'Per pixel and coloured')],
        [t('[Formas próprias](custom-shapes)', '[Custom shapes](custom-shapes)'), t('Sim', 'Yes'), t('Não', 'No')],
        [t('`lodRings`'), t('Sim', 'Yes'), t('Não', 'No')],
        [t('[Mapa de sombra](shadow-map)', '[Shadow map](shadow-map)'), t('Sim', 'Yes'), t('Não precisa: a sombra é um raio', 'Not needed: the shadow is a ray')],
        [t('[Fluido por volume](fluid-volume)', '[Volume fluid](fluid-volume)'), t('Não', 'No'), t('Sim', 'Yes')]
      ]),
      api('raymarchLook', 'raymarchLook', [
        e('sunShadowBlocks', 'number', '6', 'Alcance da sombra do sol, em blocos.', 'Range of the sun shadow, in blocks.'),
        e('softSky', 'boolean', 'false', 'Luz do céu mais suave, e mais cara.', 'Softer sky light, and more expensive.'),
        e('waterReflectionBlocks', 'number', '0', 'Alcance do reflexo na água. Com 0, ela reflete só o céu.', 'Range of the reflection on water. With 0, it reflects only the sky.'),
        e('waterDensity', 'number', '1', 'Quanto a água escurece o que está atrás. Menor é mais transparente.', 'How much water darkens what is behind it. Lower is more transparent.'),
        e('lightGain', 'number', '1', 'Força das lâmpadas.', 'Lamp strength.')
      ], t('Ajustes de imagem do raymarch, na opção de mesmo nome.', 'Image settings for raymarch, in the option of the same name.')),
      api('Diagnóstico do raymarch', 'Raymarch diagnostics', [
        e('world.brickMapStats()', 'object | null', '', 'O uso da placa de vídeo. Se `allocFailures` passar de zero, aumente `brickAtlasSlots`.', 'The graphics card usage. If `allocFailures` goes above zero, raise `brickAtlasSlots`.'),
        e('world.raymarchDebugSteps', 'boolean', 'false', 'Pinta cada pixel pelo custo: verde é barato, vermelho é caro.', 'Paints each pixel by cost: green is cheap, red is expensive.')
      ])
    ],
    cautions: [
      t('**`chunkSize` precisa ser múltiplo de 8 no raymarch**, e `verticalRenderDistance` não pode passar da faixa de `chunkYRange`.', '**`chunkSize` must be a multiple of 8 in raymarch**, and `verticalRenderDistance` cannot exceed the `chunkYRange` span.'),
      t('**Manchas de um material só** são sinal de falta de espaço em `brickAtlasSlots`.', '**Patches of a single material** are a sign of missing space in `brickAtlasSlots`.')
    ],
    related: ['world-options', 'chunk-geometry', 'units', 'tune'],
    source: 'engine/render/brickmap/GlobalRaymarchPass.ts'
  },
  {
    id: 'shader-pipeline',
    lead: t('Junta os cinco efeitos de tela na ordem certa e oferece níveis prontos, de `off` a `ultra`.', 'Joins the five screen effects in the right order and offers ready levels, from `off` to `ultra`.'),
    demo: {
      hint: t('Troque o nível e veja o que cada um acrescenta.', 'Switch the level and see what each one adds.'),
      code: code(`
const cena = voxelScene({
  size: 24, sky: false, target: [12, 4, 12], distance: 30,
  shaders: 'ultra', terrain: { openSky: false },
  fill(ctx) {
    for (let x = 0; x < 24; x++) for (let z = 0; z < 24; z++) {
      ctx.setBlock(x, 0, z, BLOCKS.stone);
      const altura = x < 2 || z < 2 ? 9 : (x % 7 === 4 && z % 7 === 4) ? 6 : 0;
      for (let y = 1; y <= altura; y++) ctx.setBlock(x, y, z, altura === 9 ? BLOCKS.snow : BLOCKS.wood);
      if (altura === 6) ctx.setBlock(x, 7, z, BLOCKS.glowstone);
    }
  }
});

const niveis = ['off', 'low', 'medium', 'high', 'ultra'];
const usar = (nivel) => {
  cena.shaders.setQuality(nivel);
  const { cinematic, bloom, fxaa, volumetric, ssao } = cena.shaders;
  const ligados = Object.entries({ cinematic, bloom, fxaa, volumetric, ssao }).filter(([, passe]) => passe.enabled);
  hud(nivel + ': ' + (ligados.map(([nome]) => nome).join(', ') || '-'));
};
buttons(Object.fromEntries(niveis.map((nivel) => [nivel, () => usar(nivel)])));
usar('ultra');`)
    },
    when: t('A engine já cria um e começa em `high`. Mude o nível com `ctx.setShaderQuality`, ou com o comando `/shaders`.', 'The engine already creates one and starts at `high`. Change the level with `ctx.setShaderQuality`, or with the `/shaders` command.'),
    runsIn: t('Engine worker, em `ctx.shaders`.', 'Engine worker, in `ctx.shaders`.'),
    entry: 'const { ssao, volumetric, bloom, cinematic, fxaa } = ctx.shaders;',
    sections: [
      { title: t('Exemplo', 'Example'), code: [{ label: 'plugin.ts', text: `ctx.setShaderQuality('medium');
ctx.shaders.bloom.setStrength(0.2);
ctx.shaders.cinematic.setTemperature(0.15);` }] },
      table('Níveis', 'Levels', [t('Nível', 'Level'), t('O que acrescenta', 'What it adds')], [
        [t('`off`'), t('Nenhum efeito', 'No effects')],
        [t('`low`'), t('[Tom e cor](cinematic-pass)', '[Tone and colour](cinematic-pass)')],
        [t('`medium`'), t('[Brilho](bloom-pass) e [bordas suaves](fxaa-pass)', '[Glow](bloom-pass) and [smooth edges](fxaa-pass)')],
        [t('`high`'), t('[Raios de luz](volumetric-pass) e [sombra do sol](shadow-map)', '[Light shafts](volumetric-pass) and [sun shadow](shadow-map)')],
        [t('`ultra`'), t('[Sombra nos cantos](ssao-pass) e sombra do sol mais nítida', '[Shade in corners](ssao-pass) and a sharper sun shadow')]
      ]),
      api('Métodos', 'Methods', [
        e('setQuality(quality)', 'void', '', 'Muda o nível, sem as sombras. `ctx.setShaderQuality` cuida também delas.', 'Changes the level, without the shadows. `ctx.setShaderQuality` handles them too.'),
        e('setEnabled(enabled)', 'void', '', 'Liga ou desliga tudo, e lembra o nível.', 'Turns everything on or off, and remembers the level.'),
        e('quality', 'ShaderQuality', "'high'", 'O nível atual.', 'The current level.')
      ]),
      api('Efeitos, na ordem em que rodam', 'Effects, in running order', [
        e('ssao', 'SsaoPass', '', '[Sombra nos cantos](ssao-pass).', '[Shade in corners](ssao-pass).'),
        e('volumetric', 'VolumetricPass', '', '[Raios de luz e bruma](volumetric-pass).', '[Light shafts and haze](volumetric-pass).'),
        e('bloom', 'BloomPass', '', '[Brilho](bloom-pass).', '[Glow](bloom-pass).'),
        e('cinematic', 'CinematicPass', '', '[Tom e cor](cinematic-pass).', '[Tone and colour](cinematic-pass).'),
        e('fxaa', 'FxaaPass', '', '[Bordas suaves](fxaa-pass).', '[Smooth edges](fxaa-pass).')
      ], t('Cada um tem `enabled`, para ligar ou desligar em separado.', 'Each one has `enabled`, to turn it on or off separately.'))
    ],
    cautions: [
      t('**Mudar o nível refaz as escolhas.** `setQuality` liga e desliga cada efeito de novo, então ajuste-os depois.', '**Changing the level resets the choices.** `setQuality` turns each effect on or off again, so adjust them afterwards.')
    ],
    related: ['post-processor', 'cinematic-pass', 'shadow-map', 'dynamic-resolution'],
    source: 'engine/render/ShaderPipeline.ts'
  },
  {
    id: 'ssao-pass',
    lead: t('Escurece cantos e frestas, onde a luz do ambiente chega menos.', 'Darkens corners and gaps, where ambient light reaches less.'),
    demo: {
      hint: t('Ligue e desligue. A diferença está onde as paredes se encontram.', 'Turn it on and off. The difference is where the walls meet.'),
      code: code(`
const cena = voxelScene({
  size: 24, sky: false, target: [12, 5, 12], distance: 26,
  fill(ctx) {
    for (let x = 0; x < 24; x++) for (let z = 0; z < 24; z++) {
      const degrau = Math.max(0, 6 - Math.min(x, z)) * 2;
      const pilar = x % 8 > 5 && z % 8 > 5 ? 7 : 0;
      for (let y = 0; y <= Math.max(degrau, pilar); y++) ctx.setBlock(x, y, z, BLOCKS.snow);
    }
  }
});

const ssao = new SsaoPass({ radiusBlocks: 2, intensity: 1 });
cena.postProcessor.enabled = true;
cena.postProcessor.add(ssao);

buttons({ '«Ligar ou desligar|Turn on or off»': () => { ssao.enabled = !ssao.enabled; } });
slider('radius', { min: 0.3, max: 5, value: 2 }, (valor) => ssao.setRadius(valor));
slider('intensity', { min: 0, max: 1, value: 1 }, (valor) => ssao.setIntensity(valor));
cena.onFrame(() => hud('enabled: ' + ssao.enabled));`)
    },
    when: level('`ultra`', '`ultra`'),
    runsIn: viaShaders('ssao'),
    entry: 'const { ssao } = ctx.shaders;',
    sections: [
      api('Métodos', 'Methods', [
        e('setIntensity(value)', 'void', '', 'A força, de 0 a 1.', 'The strength, from 0 to 1.'),
        e('setRadius(blocks)', 'void', '', 'Até onde procurar o que faz sombra, em blocos.', 'How far to look for what casts shade, in blocks.'),
        e('enabled', 'boolean', '', 'Liga ou desliga.', 'Turns it on or off.')
      ]),
      api('Opções de criação', 'Creation options', [
        e('radiusBlocks', 'number', '0.9', 'O raio inicial.', 'The initial radius.'),
        e('intensity', 'number', '0.85', 'A força inicial.', 'The initial strength.'),
        e('samples', 'number', '12', 'Pontos por pixel, de 4 a 32. Mais pontos, menos ruído e mais custo.', 'Points per pixel, from 4 to 32. More points, less noise and more cost.'),
        e('scale', 'number', '0.5', 'Resolução do cálculo, de 0,25 a 1.', 'Resolution of the calculation, from 0.25 to 1.')
      ])
    ],
    cautions: [
      t('**Só enxerga o que está na tela.** Uma parede fora do quadro não escurece nada.', '**It only sees what is on screen.** A wall outside the frame darkens nothing.'),
      t('**A malha já escurece os cantos por voxel.** Este efeito alcança mais longe, e é o mais caro dos cinco.', '**The mesh already darkens the corners per voxel.** This effect reaches further, and it is the most expensive of the five.')
    ],
    related: ['shader-pipeline', 'chunk-geometry', 'shadow-map'],
    source: 'engine/render/post/SsaoPass.ts'
  },
  {
    id: 'volumetric-pass',
    lead: t('Desenha os raios de luz que saem de trás dos objetos, e uma bruma que cresce com a distância.', 'Draws the light shafts that come from behind objects, and a haze that grows with distance.'),
    demo: {
      hint: t('O sol atrás de uma parede com janelas. Mude a força dos raios.', 'The sun behind a wall with windows. Change the strength of the shafts.'),
      code: code(`
const cena = voxelScene({
  size: 24, dimension: 'docs-overworld', target: [12, 9, 12], distance: 20,
  fill(ctx) {
    for (let y = 0; y < 20; y++) for (let z = 0; z < 24; z++) {
      const janela = y % 6 > 2 && z % 6 > 2;
      if (!janela) ctx.setBlock(12, y, z, BLOCKS.basalt);
    }
  }
});
cena.controls.autoRotate = false;
cena.camera.position.set(-10, 7, 10.5);

const raios = new VolumetricPass({ shaftStrength: 0.9 });
cena.postProcessor.enabled = true;
cena.postProcessor.add(raios);

cena.onFrame(() => {
  cena.sky.dayTime = 0.16;  // «o sol logo acima do horizonte, atrás da parede|the sun just above the horizon, behind the wall»
  hud('enabled: ' + raios.enabled);
});

buttons({ '«Ligar ou desligar|Turn on or off»': () => { raios.enabled = !raios.enabled; } });
slider('shaftStrength', { min: 0, max: 1.5, value: 0.9 }, (valor) => raios.setShaftStrength(valor));`)
    },
    when: level('`high`', '`high`'),
    runsIn: viaShaders('volumetric'),
    entry: 'const { volumetric } = ctx.shaders;',
    sections: [
      api('Métodos', 'Methods', [
        e('setShaftStrength(value)', 'void', '', 'A força dos raios. 0 desliga.', 'The strength of the shafts. 0 turns them off.'),
        e('setFog(density, heightFalloff?, baseHeight?)', 'void', '', 'A bruma: densidade por bloco, a altura em que ela afina e a altura em que começa.', 'The haze: density per block, the height over which it thins and the height where it starts.'),
        e('enabled', 'boolean', '', 'Liga ou desliga.', 'Turns it on or off.')
      ]),
      api('Opções de criação', 'Creation options', [
        e('shaftStrength', 'number', '0.55', 'A força inicial.', 'The initial strength.'),
        e('shaftSamples', 'number', '24', 'Pontos por raio, de 6 a 64. Abaixo de 12, aparece um granulado.', 'Points per shaft, from 6 to 64. Below 12, grain shows.'),
        e('fogDensity, fogHeightFalloff, fogBaseHeight', 'number', '', 'A bruma inicial.', 'The initial haze.')
      ])
    ],
    cautions: [
      t('**Os raios só aparecem com o sol na tela**, ou perto da borda. Eles são feitos a partir da imagem, e não da sombra.', '**The shafts only show with the sun on screen**, or near the edge. They are made from the image, not from the shadow.')
    ],
    related: ['shader-pipeline', 'sky', 'bloom-pass'],
    source: 'engine/render/post/VolumetricPass.ts'
  },
  {
    id: 'bloom-pass',
    lead: t('Espalha um brilho em volta do que é mais claro que o branco: lâmpadas, lava e sol.', 'Spreads a glow around whatever is brighter than white: lamps, lava and the sun.'),
    demo: {
      hint: t('Baixe o `threshold` e mais coisas passam a brilhar.', 'Lower the `threshold` and more things start to glow.'),
      code: code(`
const cena = voxelScene({
  size: 24, sky: false, target: [12, 5, 12], distance: 27,
  terrain: { openSky: false },
  fill(ctx) {
    for (let x = 0; x < 24; x++) for (let z = 0; z < 24; z++) ctx.setBlock(x, 0, z, BLOCKS.basalt);
    for (const [x, z, altura] of [[5, 6, 9], [17, 8, 6], [10, 17, 4], [19, 19, 11]])
      for (let y = 1; y <= altura; y++) ctx.setBlock(x, y, z, y > altura - 2 ? BLOCKS.glowstone : BLOCKS.stone);
  }
});

const bloom = new BloomPass({ strength: 0.5, threshold: 0.8 });
cena.postProcessor.enabled = true;
cena.postProcessor.add(bloom);

buttons({ '«Ligar ou desligar|Turn on or off»': () => { bloom.enabled = !bloom.enabled; } });
slider('strength', { min: 0, max: 1.5, value: 0.5 }, (valor) => bloom.setStrength(valor));
slider('threshold', { min: 0, max: 1.5, value: 0.8 }, (valor) => bloom.setThreshold(valor));
slider('scatter', { min: 0, max: 1, value: 0.7 }, (valor) => bloom.setScatter(valor));
cena.onFrame(() => hud('enabled: ' + bloom.enabled));`)
    },
    when: level('`medium`', '`medium`'),
    runsIn: viaShaders('bloom'),
    entry: 'const { bloom } = ctx.shaders;',
    sections: [
      api('Métodos', 'Methods', [
        e('setStrength(value)', 'void', '', 'Quanto do brilho entra na imagem. 0,05 é discreto, 0,2 é forte.', 'How much glow enters the image. 0.05 is subtle, 0.2 is strong.'),
        e('setThreshold(value)', 'void', '', 'A claridade a partir da qual algo brilha.', 'The brightness from which something glows.'),
        e('setScatter(value)', 'void', '', '0 deixa o brilho junto da fonte, 1 o espalha.', '0 keeps the glow close to the source, 1 spreads it.'),
        e('enabled', 'boolean', '', 'Liga ou desliga.', 'Turns it on or off.')
      ]),
      api('Opções de criação', 'Creation options', [
        e('strength, scatter', 'number', '', 'Os valores iniciais.', 'The initial values.'),
        e('threshold', 'number', '1.1', 'O padrão fica logo acima do terreno em pleno sol.', 'The default sits just above terrain in full sun.'),
        e('softKnee', 'number', '0.55', 'Suaviza a passagem em volta do `threshold`.', 'Softens the transition around the `threshold`.'),
        e('levels', 'number', '6', 'Tamanhos de borrão somados, de 2 a 8. Mais níveis, halo mais largo.', 'Blur sizes added up, from 2 to 8. More levels, wider halo.')
      ])
    ],
    cautions: [
      t('**Um véu leitoso na cena inteira** quer dizer que o `threshold` está baixo demais.', '**A milky veil over the whole scene** means the `threshold` is too low.')
    ],
    related: ['shader-pipeline', 'voxel-light', 'cinematic-pass'],
    source: 'engine/render/post/BloomPass.ts'
  },
  {
    id: 'cinematic-pass',
    lead: t('O acabamento da imagem: claridade, contraste, cor, granulado e bordas escuras.', 'The finish of the image: brightness, contrast, colour, grain and dark borders.'),
    demo: {
      hint: t('Troque a curva e mexa nos controles.', 'Switch the curve and move the controls.'),
      code: code(`
const cena = voxelScene({
  size: 24, sky: false, target: [12, 5, 12], distance: 27, background: 0x20242c,
  fill(ctx) {
    const cores = [BLOCKS.grass, BLOCKS.sand, BLOCKS.wood, BLOCKS.glowstone, BLOCKS.ice, BLOCKS.basalt, BLOCKS.snow, BLOCKS.lava, BLOCKS.stone];
    for (let x = 0; x < 24; x++) for (let z = 0; z < 24; z++) {
      const i = Math.floor(x / 8) * 3 + Math.floor(z / 8);
      const dentro = x % 8 > 0 && x % 8 < 7 && z % 8 > 0 && z % 8 < 7;
      if (dentro) for (let y = 0; y < 4 + (i * 5) % 7; y++) ctx.setBlock(x, y, z, cores[i]);
    }
  }
});

const cinema = new CinematicPass();
cena.postProcessor.enabled = true;
cena.postProcessor.add(cinema);

buttons(Object.fromEntries(['aces', 'agx', 'hable', 'reinhard'].map((curva) => [curva, () => {
  cinema.setTonemap(curva);
  hud(curva);
}])));
slider('exposure', { min: 0.2, max: 3, value: 1.05 }, (valor) => cinema.setExposure(valor));
slider('temperature', { min: -1, max: 1, value: 0 }, (valor) => cinema.setTemperature(valor));
slider('saturation', { min: 0, max: 2, value: 1.04 }, (valor) => cinema.setSaturation(valor));
slider('contrast', { min: 0.5, max: 2, value: 1.06 }, (valor) => cinema.setContrast(valor));
slider('vignette', { min: 0, max: 1, value: 0.2 }, (valor) => cinema.setVignette(valor));
slider('grain', { min: 0, max: 0.3, value: 0 }, (valor) => cinema.setGrain(valor));`)
    },
    when: level('`low`', '`low`'),
    runsIn: t('Engine worker. A classe não é exportada: use a da engine, em `ctx.cinematicPass` ou `ctx.shaders.cinematic`.', 'Engine worker. The class is not exported: use the one from the engine, in `ctx.cinematicPass` or `ctx.shaders.cinematic`.'),
    entry: 'const { cinematicPass } = ctx;',
    sections: [
      api('Métodos', 'Methods', [
        e('setTonemap(curve)', 'void', "'aces'", "Como os claros são comprimidos: `'aces'`, `'agx'`, `'hable'` ou `'reinhard'`.", "How bright parts are compressed: `'aces'`, `'agx'`, `'hable'` or `'reinhard'`."),
        e('setExposure(day, night?)', 'void', '1.05, 1.75', 'A claridade de dia e de noite.', 'The brightness by day and by night.'),
        e('setTemperature(value)', 'void', '0', 'De -1, frio, a 1, quente.', 'From -1, cool, to 1, warm.'),
        e('setContrast(value)', 'void', '1.06', '1 não muda nada.', '1 changes nothing.'),
        e('setSaturation(value)', 'void', '1.04', '0 é preto e branco.', '0 is black and white.'),
        e('setVibrance(value)', 'void', '0.18', 'Aviva só as cores mais apagadas.', 'Enlivens only the duller colours.'),
        e('setVignette(value)', 'void', '0.2', 'Bordas escuras.', 'Dark borders.'),
        e('setGrain(value)', 'void', '0', 'Granulado de filme.', 'Film grain.'),
        e('setChromaticAberration(value)', 'void', '0.0022', 'Separação das cores perto das bordas.', 'Colour separation near the borders.'),
        e('setBloom(value)', 'void', '', 'Atalho para a força do [brilho](bloom-pass).', 'Shortcut to the strength of the [glow](bloom-pass).')
      ])
    ],
    cautions: [
      t('**Para mostrar dados, desligue os efeitos.** O ajuste de cor muda o que o leitor compara com a legenda. Use `ctx.setShaderQuality(\'off\')`.', '**To show data, turn the effects off.** Colour grading changes what the reader compares with the legend. Use `ctx.setShaderQuality(\'off\')`.')
    ],
    related: ['shader-pipeline', 'bloom-pass', 'built-in-commands'],
    source: 'engine/render/CinematicPass.ts'
  },
  {
    id: 'fxaa-pass',
    lead: t('Suaviza o serrilhado das bordas, olhando só para a imagem pronta.', 'Smooths jagged edges, looking only at the finished image.'),
    demo: {
      hint: t('A imagem está ampliada para mostrar os pixels. Compare as bordas.', 'The image is enlarged to show the pixels. Compare the edges.'),
      code: code(`
const cena = voxelScene({
  size: 16, sky: false, target: [8, 7, 8], distance: 22,
  fill(ctx) {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++)
      if (Math.hypot(x - 7.5, y - 7.5, z - 7.5) < 7) ctx.setBlock(x, y, z, (x + y + z) % 2 ? BLOCKS.snow : BLOCKS.basalt);
  }
});
cena.controls.autoRotateSpeed = 0.2;

// «Poucos pixels, ampliados sem suavizar.|Few pixels, enlarged without smoothing.»
cena.renderer.setPixelRatio(0.35);
canvas.style.imageRendering = 'pixelated';
onStop(() => { canvas.style.imageRendering = ''; });

const fxaa = new FxaaPass();
const cru = new CinematicPass();  // «sem nenhum passe, a tela já suaviza sozinha|with no pass at all, the screen already smooths by itself»
cena.postProcessor.enabled = true;
cena.postProcessor.add(cru);
cena.postProcessor.add(fxaa);

buttons({ '«Ligar ou desligar|Turn on or off»': () => { fxaa.enabled = !fxaa.enabled; } });
cena.onFrame(() => hud('enabled: ' + fxaa.enabled));`)
    },
    when: level('`medium`', '`medium`'),
    runsIn: viaShaders('fxaa'),
    entry: 'const { fxaa } = ctx.shaders;',
    sections: [
      api('Propriedades', 'Properties', [
        e('enabled', 'boolean', '', 'Liga ou desliga. É o único ajuste.', 'Turns it on or off. It is the only setting.')
      ])
    ],
    cautions: [
      t('**Ele roda por último**, sobre a imagem já ajustada. Um [passe seu](post-processor) com `order` acima de 95 fica sem suavização.', '**It runs last**, on the already graded image. A [pass of yours](post-processor) with an `order` above 95 gets no smoothing.')
    ],
    related: ['shader-pipeline', 'post-processor', 'dynamic-resolution'],
    source: 'engine/render/post/FxaaPass.ts'
  },
  {
    id: 'shadow-map',
    lead: t('A sombra do sol: a cena é desenhada também do ponto de vista dele, e o que fica escondido escurece.', 'The sun shadow: the scene is also drawn from its point of view, and what stays hidden gets dark.'),
    demo: {
      hint: t('Mova o sol. A sombra da torre gira e se alonga.', 'Move the sun. The shadow of the tower turns and stretches.'),
      code: code(`
const { world, onFrame } = worldSandbox({
  shadows: true,
  world: { renderDistance: 4, chunkYRange: [0, 1] },
  lookAt: [0, 5, 0], distance: 46,
  generator: {
    id: 'torre',
    generate(ctx) {
      for (let x = ctx.startX; x < ctx.endX; x++)
        for (let z = ctx.startZ; z < ctx.endZ; z++) {
          if (Math.hypot(x, z) > 18) continue;
          const torre = Math.abs(x) < 3 && Math.abs(z) < 3 ? 18 : 0;
          const muro = Math.abs(x) === 9 && z % 4 !== 0 ? 4 : 0;
          for (let y = ctx.startY; y < Math.min(ctx.endY, 1 + torre + muro); y++) ctx.setBlock(x, y, z, y ? BLOCKS.sand : BLOCKS.snow);
        }
    }
  }
});

let hora = 15;
slider('«hora|hour»', { min: 6.5, max: 17.5, value: 15, step: 0.1 }, (nova) => { hora = nova; });
slider('softness', { min: 0, max: 0.3, value: 0.06, step: 0.01 }, (softness) => world.setShadows(true, { softness }));
slider('strength', { min: 0, max: 1, value: 0.85, step: 0.05 }, (strength) => world.setShadows(true, { strength }));

onFrame(() => { world.getSky().dayTime = (hora - 6) / 24 * Math.PI * 2; });`)
    },
    when: t('Nos níveis `high` e `ultra` ele já vem ligado. Ligue à mão com `world.setShadows`, ou com o comando `/shadows`.', 'In the `high` and `ultra` levels it is already on. Turn it on by hand with `world.setShadows`, or with the `/shadows` command.'),
    runsIn: t('Engine worker. A classe é interna: ajuste por `ctx.world.setShadows(enabled, options)`.', 'Engine worker. The class is internal: adjust it through `ctx.world.setShadows(enabled, options)`.'),
    entry: 'ctx.world.setShadows(true, { resolution: 4096, softness: 0.1 });',
    sections: [
      api('Opções', 'Options', [
        e('resolution', 'number', '2048', 'O lado do mapa, de 256 a 4096. 4096 fica nítido e custa 4 vezes a memória.', 'The side of the map, from 256 to 4096. 4096 is sharp and costs 4 times the memory.'),
        e('radiusBlocks', 'number', '96', 'O raio coberto em volta da câmera, em blocos. Maior alcança mais longe, com menos nitidez.', 'The radius covered around the camera, in blocks. Larger reaches further, with less sharpness.'),
        e('strength', 'number', '0.85', 'Quanto escurece, de 0 a 1.', 'How much it darkens, from 0 to 1.'),
        e('softness', 'number', '0.06', 'Maciez da borda, que cresce com a distância do objeto. 0 é uma borda dura.', 'Softness of the edge, which grows with the distance to the object. 0 is a hard edge.'),
        e('angleStepDegrees', 'number', '0', 'De quantos em quantos graus a sombra acompanha o sol. 0 é contínuo.', 'How many degrees between updates as the shadow follows the sun. 0 is continuous.'),
        e('snapToTexel', 'boolean', 'false', 'Alinha o mapa aos pixels dele, para a borda não tremer quando a câmera anda.', 'Aligns the map to its pixels, so the edge does not shimmer as the camera moves.')
      ]),
      { title: t('Sombra dos seus objetos', 'Shadows from your objects'), intro: t('O terreno só recebe sombra dos objetos que estão na camada 7:', 'The terrain only gets shadows from objects on layer 7:'), code: [{ label: 'plugin.ts', text: `const SHADOW_LAYER = 7;
tower.layers.enable(SHADOW_LAYER);
ctx.scene.add(tower);` }] }
    ],
    cautions: [
      t('**No raymarch, isto não é usado.** A sombra de lá é um raio, com alcance em `raymarchLook.sunShadowBlocks`.', '**In raymarch, this is not used.** The shadow there is a ray, with its range in `raymarchLook.sunShadowBlocks`.')
    ],
    related: ['sky', 'shader-pipeline', 'three-objects', 'mesh-or-raymarch'],
    source: 'engine/render/ShadowMap.ts'
  },
  {
    id: 'post-processor',
    lead: t('Roda os efeitos de tela em sequência. É por ele que você acrescenta um efeito seu.', 'Runs the screen effects in sequence. It is how you add an effect of your own.'),
    demo: {
      hint: t('Um efeito de cores falsas, escrito em um shader curto. Mude a fórmula.', 'A false-colour effect, written in a short shader. Change the formula.'),
      code: code(`
const cena = voxelScene({
  size: 16, sky: false, target: [8, 7, 8], distance: 22,
  fill(ctx) {
    for (let x = 1; x < 15; x++) for (let z = 1; z < 15; z++) {
      const altura = 4 + (ctx.octaveBaseNoise(x, z, 0.5, 2) + 1) * 5;
      for (let y = 0; y < altura; y++) ctx.setBlock(x, y, z, y > 8 ? BLOCKS.snow : BLOCKS.grass);
    }
  }
});

const termico = {
  enabled: true,
  order: 100,
  material: new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: \`
      varying vec2 vUv;
      uniform sampler2D tDiffuse;  // «a imagem até aqui|the image so far»
      uniform float uTime;         // «preenchido pela engine|filled in by the engine»

      void main() {
        float luz = dot(texture2D(tDiffuse, vUv).rgb, vec3(0.3, 0.6, 0.1));
        float faixa = 0.5 + 0.5 * sin(uTime * 2.0 - vUv.y * 12.0);
        vec3 cor = vec3(luz * 1.6, luz * luz * 2.0, 0.6 - luz) * smoothstep(0.0, 0.05, luz);
        gl_FragColor = vec4(cor + faixa * 0.08, 1.0);
        #include <colorspace_fragment>
      }\`
  })
};

cena.postProcessor.enabled = true;
cena.postProcessor.add(termico);
buttons({ '«Ligar ou desligar|Turn on or off»': () => { termico.enabled = !termico.enabled; } });`)
    },
    when: t('Para efeitos de tela inteira: visão térmica, contorno, neblina própria, transições. Para mudar um objeto só, troque o material dele.', 'For full-screen effects: thermal view, outlines, your own fog, transitions. To change a single object, replace its material.'),
    runsIn: t('Engine worker. A engine já tem um, em `ctx.postProcessor`.', 'Engine worker. The engine already has one, in `ctx.postProcessor`.'),
    entry: "import { PostProcessor, type ScreenPass } from '@voxel/engine/worker';",
    sections: [
      { title: t('Exemplo de plugin', 'Plugin example'), code: [{ label: 'thermal.plugin.ts', file: 'pass.ts' }] },
      api('Um passe', 'A pass', [
        e('material', 'ShaderMaterial', '!', 'O shader. Ele recebe a imagem anterior em `tDiffuse`.', 'The shader. It receives the previous image in `tDiffuse`.'),
        e('enabled', 'boolean', '!', 'Se ele roda.', 'Whether it runs.'),
        e('order', 'number', '0', 'Os menores rodam antes. Os da engine usam 10, 20, 30, 90 e 95.', 'Lower ones run first. Those of the engine use 10, 20, 30, 90 and 95.'),
        e('needsDepth', 'boolean', 'false', 'Pede a profundidade da cena, em `tDepth`.', 'Asks for the scene depth, in `tDepth`.'),
        e('prepare(renderer, input, frame)', 'function', '', 'Roda antes, para passes que desenham em imagens próprias.', 'Runs before, for passes that draw to images of their own.'),
        e('setSize(width, height), dispose()', 'function', '', 'Mudança de tamanho e limpeza.', 'Resize and cleanup.'),
        e('label', 'string', '', 'O nome dele nas [medições](measure).', 'Its name in the [measurements](measure).')
      ]),
      api('Valores que chegam sozinhos', 'Values that arrive by themselves', [
        e('tDepth, uNear, uFar', '', '', 'Profundidade e os limites da câmera.', 'Depth and the camera limits.'),
        e('uResolution, uTexel, uTime', '', '', 'Tamanho em pixels, tamanho de um pixel e segundos.', 'Size in pixels, size of one pixel and seconds.'),
        e('uProjection, uInvProjection, uView, uInvView, uCameraPos', '', '', 'A câmera.', 'The camera.'),
        e('uSunDirection, uSunScreen, uSunColor, uSkyColor, uDaylight', '', '', 'O sol e o céu.', 'The sun and the sky.'),
        e('uUnderwater, uWetness, uWorldScale', '', '', 'Dentro da água, chão molhado e voxels por bloco.', 'Inside water, wet ground and voxels per block.')
      ], t('Basta declarar o uniform no material. A engine preenche a cada quadro.', 'Just declare the uniform in the material. The engine fills it in on every frame.')),
      api('Métodos e propriedades', 'Methods and properties', [
        e('add(pass), remove(pass)', 'void', '', 'Acrescenta ou tira um passe.', 'Adds or removes a pass.'),
        e('enabled', 'boolean', 'true', 'Com `false`, a cena vai direto para a tela.', 'With `false`, the scene goes straight to the screen.'),
        e('renderScale', 'number', '1', 'Fração da resolução em que tudo roda. Ver [DynamicResolution](dynamic-resolution).', 'Fraction of the resolution everything runs at. See [DynamicResolution](dynamic-resolution).')
      ])
    ],
    cautions: [
      t('**Termine o shader com `#include <colorspace_fragment>`.** Sem isso, se o seu for o último, a imagem sai escura.', '**End the shader with `#include <colorspace_fragment>`.** Without it, if yours is the last, the image comes out dark.'),
      t('**Com `/shaders off`, o seu efeito também para**, porque o nível `off` desliga o processador inteiro.', '**With `/shaders off`, your effect also stops**, because the `off` level turns off the whole processor.')
    ],
    related: ['shader-pipeline', 'cinematic-pass', 'dynamic-resolution'],
    source: 'engine/render/PostProcessor.ts'
  },
  {
    id: 'dynamic-resolution',
    lead: t('Diminui a resolução quando a placa de vídeo não dá conta, e volta quando sobra tempo.', 'Lowers the resolution when the graphics card cannot keep up, and restores it when there is time to spare.'),
    demo: {
      hint: t('Aumente a carga. A escala cai em degraus até o tempo caber na meta.', 'Raise the load. The scale drops in steps until the time fits the target.'),
      visual: '2d',
      code: code(`
const resolucao = new DynamicResolution({ targetMs: 7, minScale: 0.6 });

let carga = 12;
slider('«carga (ms)|load (ms)»', { min: 2, max: 30, value: 12, step: 0.5 }, (ms) => { carga = ms; });

const c = canvas.getContext('2d');
const historico = [];

const timer = setInterval(() => {
  // «O tempo cresce com o número de pixels: o quadrado da escala.|Time grows with the number of pixels: the square of the scale.»
  const tempo = carga * resolucao.scale ** 2 * (0.95 + Math.random() * 0.1);
  const escala = resolucao.update(tempo);

  historico.push([tempo, escala]);
  if (historico.length > 300) historico.shift();
  hud('scale ' + Math.round(escala * 100) + '% · ' + tempo.toFixed(1) + ' ms');

  const { width: w, height: h } = canvas;
  c.fillStyle = '#000';
  c.fillRect(0, 0, w, h);
  const linha = (cor, valorEm) => {
    c.strokeStyle = cor;
    c.lineWidth = w / 300;
    c.beginPath();
    historico.forEach((item, i) => c.lineTo(i / 300 * w, h * (0.95 - 0.9 * valorEm(item))));
    c.stroke();
  };
  linha('#444', () => 7 / 30);              // «a meta|the target»
  linha('#ff8a3d', ([ms]) => ms / 30);      // «o tempo de cada quadro|the time of each frame»
  linha('#7ee787', ([, valor]) => valor);   // «a escala|the scale»
}, 16);
onStop(() => clearInterval(timer));`)
    },
    when: t('Quando a aplicação roda em computadores muito diferentes. Vale mais no [raymarch](mesh-or-raymarch), em que o custo é por pixel.', 'When the application runs on very different computers. It pays off most in [raymarch](mesh-or-raymarch), where the cost is per pixel.'),
    runsIn: ENGINE_WORKER,
    entry: "import { DynamicResolution } from '@voxel/engine/worker';",
    sections: [
      { title: t('Ligar', 'Turning it on'), code: [{ label: 'engine.worker.ts', text: `runEngineWorker({
  createChunkWorker,
  dynamicResolution: { targetMs: 10, minScale: 0.5 }
});` }], note: t('Com `dynamicResolution: true`, valem os padrões. Em execução, use o comando `/resolution`.', 'With `dynamicResolution: true`, the defaults apply. While running, use the `/resolution` command.') },
      api('Opções', 'Options', [
        e('targetMs', 'number', '7', 'O tempo de placa de vídeo que se quer por quadro.', 'The graphics card time you want per frame.'),
        e('minScale', 'number', '0.6', 'A menor fração da resolução em cada lado, de 0,25 a 1.', 'The smallest fraction of the resolution on each side, from 0.25 to 1.')
      ]),
      api('Usar sozinho', 'Using it alone', [
        e('update(gpuMs)', 'number', '', 'Recebe o tempo do último quadro e devolve a escala.', 'Takes the time of the last frame and returns the scale.'),
        e('scale', 'number', '1', 'A escala atual.', 'The current scale.')
      ])
    ],
    cautions: [
      t('**Só funciona com os efeitos ligados.** No nível `off`, a cena vai direto para a tela, em resolução cheia.', '**It only works with the effects on.** At the `off` level, the scene goes straight to the screen, at full resolution.'),
      t('**Precisa que o navegador meça a placa de vídeo.** Onde ele não mede, a escala fica em 1.', '**It needs the browser to measure the graphics card.** Where it does not, the scale stays at 1.')
    ],
    related: ['post-processor', 'measure', 'tune', 'built-in-commands'],
    source: 'engine/render/DynamicResolution.ts'
  },
  {
    id: 'three-objects',
    lead: t('Modelos, linhas e luzes do Three.js entram na mesma cena dos voxels, com a mesma câmera.', 'Three.js models, lines and lights enter the same scene as the voxels, with the same camera.'),
    demo: {
      hint: t('Um drone feito com formas do Three.js voa sobre um terreno de voxels.', 'A drone made with Three.js shapes flies over a voxel terrain.'),
      code: code(`
const cena = voxelScene({
  size: 32, sky: false, target: [16, 7, 16], distance: 36,
  fill(ctx) {
    for (let x = 0; x < 32; x++) for (let z = 0; z < 32; z++) {
      const altura = 2 + (ctx.octaveBaseNoise(x, z, 0.7, 3) + 1) * 4;
      for (let y = 0; y < altura; y++) ctx.setBlock(x, y, z, y > 6 ? BLOCKS.snow : BLOCKS.grass);
    }
  }
});

const drone = new THREE.Group();
const metal = new THREE.MeshStandardMaterial({ color: 0x9aa4b5, roughness: 0.4 });
drone.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.7, 1.6, 4, 12).rotateX(Math.PI / 2), metal));

const helices = [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]].map(([x, z]) => {
  const helice = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.3), new THREE.MeshStandardMaterial({ color: 0xff8a3d }));
  helice.position.set(x, 0.5, z);
  drone.add(helice);
  return helice;
});
drone.add(new THREE.PointLight(0xffd9a0, 60, 14));
cena.add(drone);

const feixe = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -1, 0)]),
  new THREE.LineBasicMaterial({ color: 0xff5a3d })
);
drone.add(feixe);

const baixo = new THREE.Vector3(0, -1, 0);
let tempo = 0;
cena.onFrame((ms) => {
  tempo += ms / 1000;
  drone.position.set(16 + Math.cos(tempo * 0.6) * 9, 14, 16 + Math.sin(tempo * 0.6) * 9);
  drone.rotation.y = -tempo * 0.6;
  helices.forEach((helice) => { helice.rotation.y += ms * 0.03; });

  // «O modelo pergunta aos voxels a que altura está.|The model asks the voxels how high it is.»
  const chao = raycastVoxel(cena.world, drone.position, baixo, 40);
  feixe.scale.y = chao ? chao.distance : 0;
  hud(chao ? '«altura|height»: ' + chao.distance.toFixed(1) : '');
});`)
    },
    when: t('Para tudo o que não é voxel: personagens, veículos, marcadores, trajetos e luzes. Um objeto que cai e colide fica melhor como [entidade](entities).', 'For everything that is not a voxel: characters, vehicles, markers, paths and lights. An object that falls and collides is better as an [entity](entities).'),
    runsIn: t('Engine worker, em `ctx.scene`. Funciona com a malha e com o raymarch.', 'Engine worker, in `ctx.scene`. It works with the mesh and with raymarch.'),
    entry: "import { Mesh, BoxGeometry, MeshStandardMaterial } from 'three';",
    sections: [
      { title: t('Exemplo', 'Example'), code: [{ label: 'marker.plugin.ts', text: `export const markerPlugin: EnginePlugin = {
  name: 'marker',
  setup(ctx) {
    const marker = new Mesh(
      new BoxGeometry(2, 20, 2),
      new MeshStandardMaterial({ color: 0xff5500 })
    );
    marker.position.set(10, 60, 10);
    ctx.scene.add(marker);

    ctx.on<RenderEvent>('render', ({ frameDeltaMs }) => {
      marker.rotation.y += frameDeltaMs * 0.001;
    });
  }
};` }] },
      {
        title: t('O que muda em relação a uma cena comum', 'What differs from an ordinary scene'),
        list: [
          t('**As posições são em voxels.** Com `voxelsPerBlock: 8`, um objeto de 1 metro tem 8 unidades.', '**Positions are in voxels.** With `voxelsPerBlock: 8`, a 1 metre object is 8 units.'),
          t('**A luz do sol já ilumina os seus objetos.** Ela vem do [Sky](sky). O terreno não recebe as luzes do Three.js que você criar: ele usa a [luz dos voxels](voxel-light).', '**Sunlight already lights your objects.** It comes from the [Sky](sky). The terrain does not get the Three.js lights you create: it uses [voxel light](voxel-light).'),
          t('**Para fazer sombra no terreno**, o objeto precisa estar na [camada de sombra](shadow-map).', '**To cast a shadow on the terrain**, the object must be on the [shadow layer](shadow-map).')
        ]
      }
    ],
    cautions: [
      t('**No worker não existe `document`.** Carregadores que criam uma tag de imagem falham. Use `ImageBitmapLoader`, ou carregue os bytes com `fetch`.', '**There is no `document` in a worker.** Loaders that create an image tag fail. Use `ImageBitmapLoader`, or load the bytes with `fetch`.'),
      t('**Libere o que você tirar da cena**, com `geometry.dispose()` e `material.dispose()`.', '**Free what you remove from the scene**, with `geometry.dispose()` and `material.dispose()`.')
    ],
    related: ['scene-object', 'entities', 'engine-context', 'shadow-map'],
    source: 'engine/runtime/EngineRuntime.ts'
  },
  {
    id: 'scene-object',
    lead: t('Um objeto Three.js com começo e fim: ele se atualiza, some quando acaba e libera a memória sozinho.', 'A Three.js object with a beginning and an end: it updates itself, disappears when done and frees its memory.'),
    demo: {
      hint: t('Cada pulso cresce por dois segundos e some.', 'Each pulse grows for two seconds and disappears.'),
      code: code(`
const cena = voxelScene({
  size: 32, sky: false, target: [16, 3, 16], distance: 36,
  fill(ctx) {
    for (let x = 0; x < 32; x++) for (let z = 0; z < 32; z++) {
      const altura = 2 + (ctx.octaveBaseNoise(x, z, 0.7, 3) + 1) * 3;
      for (let y = 0; y < altura; y++) ctx.setBlock(x, y, z, BLOCKS.grass);
    }
  }
});

class «Pulso|Pulse» extends SceneObject {
  «idade|age» = 0;

  constructor() {
    super();
    this.add(new THREE.Mesh(
      new THREE.SphereGeometry(1, 24, 16),
      new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(Math.random(), 0.8, 0.6), wireframe: true })
    ));
    this.position.set(6 + Math.random() * 20, 5, 6 + Math.random() * 20);
  }

  update(«segundos|seconds») {
    this.«idade|age» += «segundos|seconds»;
    this.scale.setScalar(1 + this.«idade|age» * 4);
    if (this.«idade|age» > 2) this.dispose();
  }
}

const «pulsos|pulses» = new SceneObjects(cena.scene);
const novo = () => «pulsos|pulses».add(new «Pulso|Pulse»());
novo();
buttons({ '«Mais um|One more»': novo });

cena.onFrame((ms) => {
  «pulsos|pulses».update(ms / 1000);
  hud('size: ' + «pulsos|pulses».size);
});`)
    },
    when: t('Para o que tem forma própria e tempo de vida, como marcadores, feixes e astros. Se ele cai e colide, use uma [entidade](entities).', 'For what has its own shape and a lifetime, such as markers, beams and celestial bodies. If it falls and collides, use an [entity](entities).'),
    runsIn: t('Engine worker. Funciona com a malha e com o raymarch.', 'Engine worker. It works with the mesh and with raymarch.'),
    entry: "import { SceneObject, SceneObjects } from '@voxel/engine/worker';",
    sections: [
      { title: t('Exemplo de plugin', 'Plugin example'), intro: t('O pulso também empurra as entidades em volta, com [bodiesWithin](bodies-within).', 'The pulse also pushes the entities around it, with [bodiesWithin](bodies-within).'), code: [{ label: 'pulse.plugin.ts', file: 'scene.object.ts' }] },
      api('SceneObject', 'SceneObject', [
        e('update(dtSeconds)', 'void', '!', 'A sua animação. O tempo é em segundos.', 'Your animation. The time is in seconds.'),
        e('dispose()', 'void', '', 'Sai da cena e libera a geometria e os materiais que estão dentro dele.', 'Leaves the scene and frees the geometry and materials inside it.'),
        e('isDisposed', 'boolean', '', 'Se ele já acabou.', 'Whether it has ended.'),
        e('release()', 'void', '', 'Reescreva para liberar o que ficou fora dele, como um material guardado.', 'Override it to free what is kept outside, such as a stored material.')
      ]),
      api('SceneObjects', 'SceneObjects', [
        e('add(object)', 'object', '', 'Põe na cena e devolve o objeto.', 'Adds it to the scene and returns the object.'),
        e('update(dtSeconds)', 'void', '', 'Atualiza todos e esquece os que acabaram.', 'Updates all of them and forgets the ones that ended.'),
        e('clear()', 'void', '', 'Encerra todos.', 'Ends all of them.'),
        e('size', 'number', '', 'Quantos estão vivos. Um `for...of` percorre todos.', 'How many are alive. A `for...of` goes through them.')
      ])
    ],
    cautions: [
      t('**A luz, a sombra e a neblina dos voxels não chegam nele.** Elas dependem do material que você escolher.', '**The light, shadow and fog of the voxels do not reach it.** They depend on the material you choose.')
    ],
    related: ['three-objects', 'entities', 'bodies-within', 'engine-context'],
    source: 'engine/entities/SceneObject.ts'
  }
];
