import { runEngineWorker } from '@voxel/engine/worker';
import { registerGameContent, TinyBlockType } from '../content';
import { tinyPlugins } from '../plugins';
import { CHUNK_RENDERER, DEFAULT_HOTBAR, DEFAULT_PLAYER_SCALE, GREEDY_MESHING, SURFACE_BLOCK_Y, VOXELS_PER_BLOCK } from '../config';

/** Lado do chunk em voxels. A 8 voxels por metro, um chunk cobre 4 x 4 x 4 metros. */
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
const VIEW_METERS = 30;
/** Para cima: quase so ceu, que nao custa desenhar mas custa carregar. */
const VIEW_METERS_UP = 10;
/** Para baixo: o que se quer enxergar de uma boca de caverna. */
const VIEW_METERS_DOWN = 18;

/** Extremos do mundo em METROS, acompanhando o gerador (MicroTerrainGenerator). */
const BEDROCK_METERS = 0;
/** Topo possivel do relevo, em metros (MicroTerrainGenerator.MAX_HEIGHT). */
const MAX_TERRAIN_METERS = 158;
/** Teto do mundo, com folga acima do pico mais alto. */
const SKY_TOP_METERS = MAX_TERRAIN_METERS + 12;

const chunksFor = (meters: number) => Math.max(1, Math.round(meters * CHUNKS_PER_METER));
/** Converte uma altitude em metros para indice de chunk, para a faixa nao desalinhar. */
const chunkYOf = (meters: number) => Math.floor((meters * VOXELS_PER_BLOCK) / CHUNK);

runEngineWorker({
  setup: registerGameContent,
  createChunkWorker: () => new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module' }),
  createFluidWorker: () => new Worker(new URL('./fluid.worker.ts', import.meta.url), { type: 'module' }),
  plugins: tinyPlugins,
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
    openSkyMinY: (MAX_TERRAIN_METERS + 4) * VOXELS_PER_BLOCK,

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
    brickAtlasSlots: 700_000,
    // Cada unidade e um DDA de sombra a mais por pixel. 3 cobre o caso da cena de referencia
    // (lanterna + dois aglomerados de cristal visiveis ao mesmo tempo) sem passar disso.
    lightShadowBudget: 4,

    raymarchLook: {
      // Uma arvore de 10 m com o sol a 50 graus joga sombra a 13 m.
      sunShadowBlocks: 20,
      softSky: true,
      waterReflectionBlocks: 26,
      // Lago raso: o fundo aparece na margem e some no meio.
      waterDensity: 0.55
    },

    // Volume conservado, simulado fora da thread que desenha. `/fluid ca` volta ao automato antigo.
    fluidSimulation: 'volume',

    initialDimension: 'micro_world'
  },
  // So age em GPU que nao sustenta 7 ms por quadro; `/resolution off` desliga.
  dynamicResolution: { targetMs: 7, minScale: 0.6 },
  playerScale: DEFAULT_PLAYER_SCALE,
  // Logo acima da planicie, nao 30 m acima dela: com 20 m de visao, cair de alto e
  // atravessar nevoa sem ver nada ate aterrissar. `settleSpawn` ajusta o resto.
  spawnPoint: { x: 0, y: (SURFACE_BLOCK_Y + 6) * VOXELS_PER_BLOCK, z: 0 },
  hotbar: DEFAULT_HOTBAR
});
