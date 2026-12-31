import { runEngineWorker, voxelPhysics } from '@voxel/engine/worker';
import { registerGameContent, TinyBlockType } from '../content';
import { tinyPlugins } from '../plugins';
import { CHUNK_RENDERER, GREEDY_MESHING, SURFACE_BLOCK_Y, VOXELS_PER_BLOCK } from '../config';
import { FOLIAGE, PHONE_WORLD, SETTINGS, WIND, maxFpsOf, workerName } from '../settings';

/** Lado do chunk em voxels: 1,28 m com voxel de 4 cm. */
const CHUNK = 32;
/** Quantos chunks cabem num metro, para escrever as distancias em metros. */
const CHUNKS_PER_METER = VOXELS_PER_BLOCK / CHUNK;

/**
 * Distancias de carregamento, em METROS.
 *
 * Quem limita e a memoria, nao a GPU: o raio pula vazio de 32 em 32 voxels e custa quase o mesmo
 * nos tres. Medido numa RX 9060 XT a 1920x1080, mesma semente (RAM do processo parado / andando):
 *
 *   20 m   18.000 chunks    796 / 1349 MB    VRAM do mundo 173 MB
 *   30 m   38.000 chunks   1167 / 1867 MB    VRAM do mundo 402 MB   <- escolhido
 *   40 m   69.000 chunks   1780 / 2180 MB    VRAM do mundo 687 MB
 *
 * O atlas guarda um slot por brick MISTO (casca da superficie e parede de caverna). Se estourar,
 * `brickMapStats().allocFailures` deixa de ser zero e aparecem manchas de pedra uniforme.
 */
const VIEW_METERS = SETTINGS.phone ? PHONE_WORLD.view[SETTINGS.distance] / VOXELS_PER_BLOCK : 30 * (25 / VOXELS_PER_BLOCK);
/** Para cima: as arvores vao a 12 m e as torres do castelo a 10. */
const VIEW_METERS_UP = 14;
/** Para baixo: o que se quer enxergar de uma boca de caverna. */
const VIEW_METERS_DOWN = 18;

/** Extremos do mundo em METROS, acompanhando content/world/shape.ts. */
const BEDROCK_METERS = 0;
/** Topo possivel do relevo, em metros. */
const MAX_TERRAIN_METERS = 82;
/** Teto do mundo: a arvore ou torre mais alta em cima do morro mais alto. */
const SKY_TOP_METERS = MAX_TERRAIN_METERS + 18;

const chunksFor = (meters: number) => Math.max(1, Math.round(meters * CHUNKS_PER_METER));
/** Converte uma altitude em metros para indice de chunk, para a faixa nao desalinhar. */
const chunkYOf = (meters: number) => Math.floor((meters * VOXELS_PER_BLOCK) / CHUNK);

/** No celular, o motor, os workers, o fluido e o navegador dividem 8 nucleos, metade deles lentos. */
const PHONE_WORKERS = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 3));

runEngineWorker({
  setup: registerGameContent,
  createChunkWorker: () => new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module', /* @vite-ignore */ name: workerName() }),
  createFluidWorker: () => new Worker(new URL('./fluid.worker.ts', import.meta.url), { type: 'module', /* @vite-ignore */ name: workerName() }),
  plugins: tinyPlugins,
  // Com voxel de 8 cm, um corpo a 40 m tem poucos pixels.
  physics: voxelPhysics({ maxDistance: 40, maxBodies: 120, pushForce: 600 }),
  world: {
    voxelsPerBlock: VOXELS_PER_BLOCK,

    /**
     * 32 voxels de lado (2 blocos).
     *
     * Eu tinha escolhido 64 para ter menos chunks (1.773 contra 13.549 para a mesma visao) e
     * menos custo fixo de bookkeeping. Foi erro: o custo de bookkeeping e por chunk e e
     * pequeno, enquanto TODO custo pesado escala com o volume do chunk. Medido, por chunk:
     *
     *                             32^3        64^3
     *   geracao do terreno        ~1.5 ms    ~10 ms
     *   luz (computeLocal)         2.2 ms     21.7 ms
     *   luz (costura)              1.0 ms      3.5 ms
     *   greedy meshing            ~9 ms      ~76 ms
     *   geometria gerada         ~340 KB      2,7 MB
     *
     * Ou seja, 64 transformava cada chunk que chega num bloco de trabalho grande o bastante
     * para ser sentido como travada, em vez de muitos blocos pequenos que caber num orcamento
     * por quadro. E a tabela de memoria ja apontava 32 como melhor (210 MB contra 258 MB para
     * a mesma visao) — eu escolhi 64 contra a propria medicao que tinha feito.
     */
    chunkSize: CHUNK,
    chunkHeight: CHUNK,

    // Longe nos tres eixos. So e possivel porque chunks uniformes compartilham arrays na
    // engine: sem isso, essa mesma visao custaria 1.270 MB em vez de ~258 MB.
    renderDistance: chunksFor(VIEW_METERS),
    verticalRenderDistance: chunksFor(VIEW_METERS_UP),
    verticalRenderDistanceDown: chunksFor(VIEW_METERS_DOWN),

    // Derivada das alturas em blocos: escrita a mao, ela desalinha sempre que CHUNK muda.
    chunkYRange: [chunkYOf(BEDROCK_METERS), chunkYOf(SKY_TOP_METERS) + 1],
    // A fixacao de superficie do mundo classico multiplicaria os chunks vivos.
    surfacePinRange: null,

    /**
     * Acima do terreno mais alto possivel, em voxels. Um chunk sem nada carregado acima so
     * e tratado como ceu aberto a partir daqui; mais baixo que isso ele comeca escuro e
     * espera a luz real chegar. Com o default 0, todo o subsolo nasceria iluminado.
     */
    openSkyMinY: (SKY_TOP_METERS + 1) * VOXELS_PER_BLOCK,

    // A superficie lisa e o que mais faz um minivoxel parecer um bloco grande: o greedy
    // meshing funde a parede num quad unico e a AO e por vertice. O grao por voxel e o
    // contorno de aresta sao o que devolve a escala para o olho.
    // Mais suaves do que a 32 voxels/metro: com voxel de 12,5 cm o cubo ja se le sozinho
    // na tela, e grao e contorno fortes viravam ruido em vez de pista de escala.
    voxelGrain: 0.22,
    voxelEdge: 0.25,
    // O contorno precisa sobreviver quase ate a nevoa, senao a escala do voxel desaparece
    // a poucos metros e o mundo volta a parecer feito de blocos grandes.
    voxelEdgeFadeBlocks: 8,

    // Ver config.ts: 'mesh' (greedy meshing) ou 'raymarch' (brickmap global).
    chunkRenderer: CHUNK_RENDERER,
    greedyMeshing: GREEDY_MESHING,

    // A 20 m o pior caso medido, dentro de caverna, pediu 255.000 slots; a area cresce com o
    // quadrado do raio, entao 30 m pedem ate ~575.000.
    brickAtlasSlots: SETTINGS.phone ? PHONE_WORLD.atlasSlots[SETTINGS.distance] : 700_000,
    workerCount: SETTINGS.phone ? PHONE_WORKERS : undefined,
    // Cada unidade e um DDA de sombra a mais por pixel. 3 cobre o caso da cena de referencia
    // (lanterna + dois aglomerados de cristal visiveis ao mesmo tempo) sem passar disso.
    lightShadowBudget: SETTINGS.phone ? PHONE_WORLD.lights : 4,

    raymarchLook: {
      // Uma arvore de 10 m com o sol a 50 graus joga sombra a 13 m.
      sunShadowBlocks: SETTINGS.phone ? PHONE_WORLD.sunShadow : 15,
      softSky: true,
      waterReflectionBlocks: SETTINGS.phone ? PHONE_WORLD.reflection : 26,
      // Lago raso: o fundo aparece na margem e some no meio.
      waterDensity: 0.55,
      lightGain: 4.5,
      ...FOLIAGE
    },
    wind: WIND[SETTINGS.wind],

    // Volume conservado, simulado fora da thread que desenha. `/fluid ca` volta ao automato antigo.
    fluidSimulation: 'volume',

    initialDimension: 'micro_world'
  },
  // Sem `dynamicResolution`: no PC a imagem sai sempre na resolucao da tela. Outro programa usando a
  // placa bastava para ela cair a 60%. O celular liga a dele no `DevicePlugin`; `/resolution auto` liga aqui.
  maxFps: maxFpsOf(SETTINGS),
  // Logo acima da planicie, nao 30 m acima dela: com 20 m de visao, cair de alto e
  // atravessar nevoa sem ver nada ate aterrissar. `settleSpawn` ajusta o resto.
  spawnPoint: { x: 0, y: (SURFACE_BLOCK_Y + 6) * VOXELS_PER_BLOCK, z: 0 }
});
