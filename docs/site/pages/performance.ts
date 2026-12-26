import type { ModulePage } from '../types';
import { api, code, e, t, table } from '../write';

export const PERFORMANCE: ModulePage[] = [
  {
    id: 'measure',
    lead: t('Antes de ajustar, meça. O `FrameProfiler` mostra quanto cada parte do seu código custa, e qual foi o pior caso.', 'Before tuning, measure. `FrameProfiler` shows how much each part of your code costs, and what the worst case was.'),
    demo: {
      hint: t('Cada barra é uma fase, medida de verdade. Aumente o chunk e veja qual cresce mais.', 'Each bar is a phase, measured for real. Enlarge the chunk and see which grows the most.'),
      visual: '2d',
      code: code(`
const medidor = new FrameProfiler(500);  // «um resumo a cada meio segundo|one summary every half second»

let lado = 32;
slider('«voxels por lado|voxels per side»', { min: 8, max: 48, value: 32, step: 8 }, (valor) => { lado = valor; });

const trabalhar = () => {
  const chunk = medidor.measure('«gerar|generate»', () => voxelVolume(lado, (ctx) => {
    for (let x = 0; x < lado; x++) for (let z = 0; z < lado; z++) {
      const altura = lado * (0.5 + ctx.octaveBaseNoise(x, z, 1, 3) * 0.4);
      for (let y = 0; y < altura; y++) ctx.setBlock(x, y, z, BLOCKS.stone);
    }
  }));
  const malha = medidor.measure('«malha|mesh»', () => new ChunkGeometry(chunk.getData()).getData());
  medidor.measure('«copiar|copy»', () => malha.opaque.positions.slice());
};

const c = canvas.getContext('2d');
let antes = performance.now();

const timer = setInterval(() => {
  trabalhar();

  const agora = performance.now();
  const resumo = medidor.frame(agora - antes);  // «null até a janela fechar|null until the window closes»
  antes = agora;
  if (!resumo) return;

  const { width: w, height: h } = canvas;
  c.fillStyle = '#000';
  c.fillRect(0, 0, w, h);
  c.font = h / 16 + 'px sans-serif';
  Object.entries(resumo.phases).forEach(([nome, fase], i) => {
    const y = h * (0.12 + i * 0.3);
    const media = fase.totalMs / fase.calls;
    c.fillStyle = '#263238';
    c.fillRect(w * 0.05, y + h * 0.05, Math.min(0.9, fase.maxMs / 40) * w, h * 0.09);
    c.fillStyle = '#7ee787';
    c.fillRect(w * 0.05, y + h * 0.05, Math.min(0.9, media / 40) * w, h * 0.09);
    c.fillStyle = '#fff';
    c.fillText(nome + '  ' + media.toFixed(1) + ' ms · «pior|worst» ' + fase.maxMs.toFixed(1) + ' ms', w * 0.05, y + h * 0.02);
  });
  hud('«pior intervalo|worst interval»: ' + resumo.worstFrameMs + ' ms');
}, 60);
onStop(() => clearInterval(timer));`)
    },
    when: t('Quando algo trava ou fica lento. Olhe o pior caso antes da média: é ele que se sente como travada.', 'When something stutters or gets slow. Look at the worst case before the average: it is what feels like a stutter.'),
    runsIn: t('Página ou worker. A engine já mede as fases dela no engine worker.', 'Page or worker. The engine already measures its own phases in the engine worker.'),
    entry: "import { FrameProfiler } from '@voxel/engine/worker';",
    sections: [
      { title: t('Comece pelo evento stats', 'Start with the stats event'), intro: t('Ele chega à página com o que a engine sabe, sem nenhum código no worker.', 'It reaches the page with what the engine knows, with no code in the worker.'), code: [{ label: 'main.ts', text: `engine.on<EngineStats>('stats', (stats) => {
  console.log(stats.fps, stats.worstFrameMs, stats.workers.queued);
});` }] },
      table('O que cada número diz', 'What each number tells', [t('Campo', 'Field'), t('O que indica', 'What it shows')], [
        [t('`fps`, `worstFrameMs`'), t('A média e o pior quadro. As travadas aparecem no segundo', 'The average and the worst frame. Stutters show in the second')],
        [t('`renderTimeMs`'), t('Tempo do engine worker para preparar o desenho', 'Engine worker time to prepare the drawing')],
        [t('`workers.queued`'), t('Chunks na fila. Sempre alto quer dizer gerador lento', 'Chunks in the queue. Always high means a slow generator')],
        [t('`loadedChunks`, `voxelRamMB`, `gpuMemoryMB`'), t('O tamanho do mundo na memória', 'The size of the world in memory')],
        [t('`calls`, `triangles`'), t('O peso da malha', 'The weight of the mesh')]
      ]),
      api('FrameProfiler', 'FrameProfiler', [
        e('new FrameProfiler(windowMs?)', 'number', '1000', 'A duração de cada resumo.', 'The length of each summary.'),
        e('measure(name, fn)', 'T', '', 'Roda a função, mede e devolve o resultado dela.', 'Runs the function, measures it and returns its result.'),
        e('add(name, ms)', 'void', '', 'Soma um tempo que você mediu.', 'Adds a time you measured.'),
        e('frame(frameMs)', 'ProfilerSnapshot | null', '', 'Marca um quadro. Devolve o resumo quando a janela fecha.', 'Marks a frame. Returns the summary when the window closes.'),
        e('latest', 'ProfilerSnapshot | null', '', 'O último resumo.', 'The last summary.'),
        e('FrameProfiler.format(snapshot)', 'string', '', 'O resumo em texto, em português, para o console.', 'The summary as text, in Portuguese, for the console.')
      ]),
      api('Resumo', 'Summary', [
        e('fps, worstFrameMs, windowMs', 'number', '', 'Quadros por segundo, pior quadro e duração da janela.', 'Frames per second, worst frame and window length.'),
        e('phases[name]', '{ maxMs, totalMs, calls }', '', 'O pior caso, a soma e quantas vezes rodou.', 'The worst case, the sum and how many times it ran.')
      ])
    ],
    cautions: [
      t('**O relógio do código não vê a placa de vídeo.** Ele mede o envio dos comandos, não o desenho. Se tudo parece rápido e os quadros demoram, o peso está nos pixels.', '**The clock in code does not see the graphics card.** It measures sending the commands, not the drawing. If everything looks fast and frames are slow, the weight is in the pixels.')
    ],
    related: ['tune', 'dynamic-resolution', 'voxel-engine', 'game-loop'],
    source: 'engine/core/FrameProfiler.ts'
  },
  {
    id: 'tune',
    lead: t('O que fazer com cada sintoma, e o que mais pesa em uma aplicação de voxels.', 'What to do with each symptom, and what weighs the most in a voxel application.'),
    when: t('Depois de [medir](measure). Mude uma coisa por vez e meça de novo.', 'After [measuring](measure). Change one thing at a time and measure again.'),
    sections: [
      table('Do sintoma à solução', 'From symptom to solution', [t('Sintoma', 'Symptom'), t('Causa provável', 'Likely cause'), t('O que fazer', 'What to do')], [
        [t('Melhora ao diminuir a janela', 'Improves when the window shrinks'), t('Pixels'), t('Um [nível](shader-pipeline) menor, ou [resolução dinâmica](dynamic-resolution)', 'A lower [level](shader-pipeline), or [dynamic resolution](dynamic-resolution)')],
        [t('Trava ao andar', 'Stutters while moving'), t('Chegada de chunks', 'Chunks arriving'), t('Menos `renderDistance`, ou um [gerador](world-generator) mais rápido', 'Less `renderDistance`, or a faster [generator](world-generator)')],
        [t('O mundo demora a aparecer', 'The world takes long to appear'), t('Gerador ou rede', 'Generator or network'), t('Mais `workerCount`, menos conta por voxel', 'More `workerCount`, less work per voxel')],
        [t('Memória alta', 'High memory'), t('Alcance ou resolução', 'Range or resolution'), t('Menos alcance e um `chunkYRange` mais justo', 'Less range and a tighter `chunkYRange`')],
        [t('Cai com água se mexendo', 'Drops with moving water'), t('Muitas células ativas', 'Many active cells'), t('Uma saída para a água, ou o [modo por volume](choose-fluid)', 'A way out for the water, or the [volume mode](choose-fluid)')],
        [t('Trava ao editar', 'Stutters while editing'), t('`setBlockAt` em um laço', '`setBlockAt` in a loop'), t('[`setBlockFast` e um `flushDirtyChunks` no fim](read-and-edit)', '[`setBlockFast` and one `flushDirtyChunks` at the end](read-and-edit)')]
      ]),
      {
        title: t('O que mais pesa', 'What weighs the most'),
        steps: [
          t('**O tamanho do voxel.** Metade do lado são oito vezes mais voxels no mesmo espaço.', '**The voxel size.** Half the side is eight times more voxels in the same space.'),
          t('**O alcance horizontal.** O dobro do raio são quatro vezes mais chunks.', '**The horizontal range.** Twice the radius is four times more chunks.'),
          t('**O gerador.** Ele roda para cada voxel. Calcule por coluna o que não depende da altura, e saia cedo quando o chunk está vazio.', '**The generator.** It runs for every voxel. Compute per column what does not depend on height, and leave early when the chunk is empty.'),
          t('**Os efeitos.** O nível `ultra` custa mais por causa da [sombra nos cantos](ssao-pass).', '**The effects.** The `ultra` level costs more because of the [shade in corners](ssao-pass).')
        ],
        note: t('Material uniforme é barato: um chunk todo de ar ou de rocha divide a memória com os outros iguais.', 'Uniform material is cheap: a chunk made only of air or rock shares its memory with the others like it.')
      },
      table('Números de referência', 'Reference numbers', [t('Cena do tiny-voxels', 'tiny-voxels scene'), t('Tempo por quadro', 'Time per frame')], [
        [t('Voxel de 4 cm, parado', '4 cm voxel, standing still'), t('7,2 ms', '7.2 ms')],
        [t('Voxel de 8 cm, parado', '8 cm voxel, standing still'), t('6,5 ms', '6.5 ms')],
        [t('Voxel de 4 cm, andando', '4 cm voxel, moving'), t('8,3 ms', '8.3 ms')],
        [t('Voxel de 4 cm, com muita água se mexendo', '4 cm voxel, with a lot of moving water'), t('11,1 ms', '11.1 ms')]
      ], t('Em 1920 × 1080, no Chrome, com uma Radeon RX 9060 XT. 95% dos quadros ficam abaixo desse tempo. Houve quadros isolados de até 61 ms.', 'At 1920 × 1080, in Chrome, with a Radeon RX 9060 XT. 95% of frames stay below that time. There were isolated frames of up to 61 ms.'))
    ],
    cautions: [
      t('**Meça no equipamento de quem vai usar.** Um notebook sem placa dedicada tem outro gargalo.', '**Measure on the equipment of whoever will use it.** A laptop without a dedicated card has a different bottleneck.')
    ],
    related: ['measure', 'world-options', 'mesh-or-raymarch', 'dynamic-resolution']
  }
];
