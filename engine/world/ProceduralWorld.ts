import {
  Group,
  Vector3,
  Mesh,
  BufferGeometry,
  ShaderMaterial,
  MeshBasicMaterial,
  LineBasicMaterial,
  LineSegments,
  EdgesGeometry,
  BoxGeometry,
  PerspectiveCamera,
  WebGLRenderer,
  Scene,
  Color
} from 'three';
import WorkerPool, { type WorkerPoolStats } from './WorkerPool';
import { ShadowMap, type ShadowMapOptions } from '../render/ShadowMap';
import Sky from './Sky';
import { clearEnvironment, type Environment } from './Environment';
import { createTerrainMaterials } from './terrainMaterials';
import type { ChunkRenderer } from './ChunkRenderer';
import { ChunkStore, type LoadedChunk, type StoredChunkData } from './ChunkStore';
import { MeshChunks } from './MeshChunks';
import { RaymarchChunks } from './RaymarchChunks';
import type { RaymarchLook } from '../render/brickmap/GlobalRaymarchPass';
import { WorldEditor, type SphereEditMode, type VoxelEditListener } from './WorldEditor';
import { VolumeFluids } from './VolumeFluids';
import { Wind, type WindOptions } from './Wind';
import FluidCellularAutomata from '../physics/FluidCellularAutomata';
import { AIR, blockRegistry } from '../blocks/BlockRegistry';
import { WorldParams, ChunkDataResult, WorkerResponse, WorldConfig } from '../types';
import { EventEmitter } from '../core/EventEmitter';
import { FrameProfiler } from '../core/FrameProfiler';
import { EntityManager } from '../entities/EntityManager';
import { DimensionDefinition, DEFAULT_DIMENSION } from '../dimension/Dimension';
import { dimensionRegistry } from '../dimension/DimensionRegistry';
import type { GpuTimer } from '../render/GpuTimer';
import type { SurfaceUniforms } from '../render/surfaceLight';
import type { GrainUniforms, MeshShadowUniforms } from '../render/looseRaymarchMaterial';
import type { ObstacleSource } from '../physics/AABBPhysics';
import { VoxelModels } from '../models/VoxelModels';
import type { LightSample } from '../models/VoxelModelInstance';

export type { SphereEditMode } from './WorldEditor';

/** Ver `ProceduralWorldOptions.fluidSimulation`. */
export type FluidMode = 'cellular_automata' | 'scalar' | 'volume' | 'none';

export interface ProceduralWorldOptions extends WorldConfig {
  camera: PerspectiveCamera;
  /** Spawns a chunk generation worker (usually the game's own chunk worker entry). */
  createChunkWorker: () => Worker;
  /**
   * Cria o worker de fluido, cuja entrada chama `runFluidWorker`. So e usado, e e obrigatorio, com
   * `fluidSimulation: 'volume'`.
   */
  createFluidWorker?: () => Worker;
  /** ID of a registered dimension to start in. Defaults to the first registered one. */
  initialDimension?: string;
  workerCount?: number;
  /**
   * Aneis de nivel de detalhe, em distancia de chunks. `[8, 14, 20]` significa: malha em
   * resolucao cheia ate 8 chunks, metade da resolucao ate 14, um quarto ate 20 e um oitavo
   * alem disso. Cada passo precisa dividir `chunkSize`; os aneis sao ordenados e truncados
   * no primeiro passo que nao divide.
   *
   * Omitido (padrao), todo chunk e malhado em resolucao cheia, como antes.
   */
  lodRings?: number[];
  /**
   * Amplitude da variacao de cor por voxel. Default 0.06, quase imperceptivel, que e o
   * suficiente para um mundo de blocos grandes. Um mundo de minivoxels precisa de bem
   * mais (~0.3) para que a superficie leia como granulada em vez de lisa.
   */
  voxelGrain?: number;
  /**
   * Intensidade do contorno escuro na aresta de cada voxel. Default 0 (desligado).
   * E o cue mais forte de escala: sem ele uma parede lisa de minivoxels e visualmente
   * identica a uma parede de blocos grandes, porque o greedy meshing funde as duas no
   * mesmo quad e a AO e por vertice.
   */
  voxelEdge?: number;
  /**
   * Distancia, em BLOCOS, onde o contorno de voxel desaparece por completo (comeca a sumir
   * a 35% dela). Default 20 blocos.
   *
   * Nao e so estetica: o contorno e a unica pista de escala numa superficie plana, porque o
   * greedy meshing funde a parede num quad unico. Se ele apaga perto, o mundo volta a
   * parecer feito de blocos grandes a poucos metros do jogador. Longe demais e o outro
   * extremo: um grid de 1 voxel menor que um pixel vira moire.
   */
  voxelEdgeFadeBlocks?: number;
  /**
   * Chunks uniformes (ar puro, solido puro) compartilham um array por valor em vez de cada um
   * guardar a sua copia, com copy-on-write na escrita. Default true: a semantica e identica e
   * a economia e grande (68% a 90% dos chunks sao uniformes conforme a distancia cresce).
   *
   * Existe para desligar em depuracao. Se algum dia aparecer bloco surgindo em lugar errado
   * pelo mundo, e aqui que se confirma ou se descarta a hipotese numa troca de flag.
   */
  shareUniformChunks?: boolean;
  /**
   * Como o mundo e desenhado.
   *
   * `'mesh'` (default) e o greedy meshing: uma malha por chunk.
   *
   * `'raymarch'` nao gera malha nenhuma. Os voxels do mundo inteiro vivem em UMA estrutura
   * esparsa na GPU (grade de indirecao + atlas de bricks) e um unico triangulo de tela cheia
   * percorre o DDA por pixel, com sombra e luz tracadas por raio secundario.
   * Ver render/brickmap/.
   */
  chunkRenderer?: 'mesh' | 'raymarch';
  /**
   * So no raymarch: quantos bricks de 8^3 o atlas da GPU comporta. Cada slot custa 512 bytes,
   * e so bricks MISTOS (nem ar puro, nem solido uniforme) ocupam um.
   *
   * Default 98.304 (48 MB). Estourar nao quebra nada -- o brick vira solido uniforme, que fica
   * feio mas nao abre buraco -- e `brickMapStats().allocFailures` denuncia.
   */
  brickAtlasSlots?: number;
  /**
   * So no raymarch: quantos raios de sombra de luz pontual cada pixel pode gastar (default 3).
   * E o controle de custo mais direto da cena: cada unidade e um DDA a mais por pixel.
   */
  lightShadowBudget?: number;
  /** So no raymarch: alcance da sombra do sol, luz de ceu, reflexo e transparencia da agua. */
  raymarchLook?: RaymarchLook;
  /** Vento, parado por padrao: `{ strength: 3 }` liga. Muda depois por `world.wind.set`. */
  wind?: WindOptions;
  /**
   * Se true (default), faz fusao de faces adjacentes coplanares na malha (Greedy Meshing).
   * Se false, emite quads individuais por face exposta (Naive Meshing).
   */
  greedyMeshing?: boolean;
  /**
   * Faixa vertical do mundo, em chunks: `[minChunkY, maxChunkY]`. Default `[-32, 8]`, que e
   * a faixa do mundo classico (chunks de 16 voxels). Um mundo com outro chunkSize ou outra
   * escala de voxel precisa da sua propria faixa, senao o teto cai no lugar errado.
   */
  chunkYRange?: [number, number];
  /**
   * Camada de chunks sempre carregada perto da superficie, em chunks: `[min, max]`.
   * Default `[0, 7]` (o Y=0..128 do mundo classico). `null` desliga a fixacao, o que
   * importa quando a faixa vertical e grande: ela multiplica o numero de chunks vivos.
   */
  surfacePinRange?: [number, number] | null;
  /**
   * A chunk with nothing loaded above is lit as open sky only if it sits at or above this Y
   * (deeper chunks stay dark until real light reaches them). Default 0.
   */
  openSkyMinY?: number;
  /**
   * Modo de simulacao de fluidos:
   * - 'cellular_automata': simulacao discreta por automato celular (ideal para minivoxels).
   * - 'scalar': simulacao escalar clássica por difusão / water levels.
   * - 'volume': volume conservado (nivel de 0 a 255 por celula), num worker proprio. So com
   *   `chunkRenderer: 'raymarch'`, e precisa de `createFluidWorker`.
   * - 'none': desativado.
   */
  fluidSimulation?: FluidMode;
  /** Intervalo em ms do tick da simulacao de fluidos (default 35ms). */
  fluidTickIntervalMs?: number;
  /** Limite maximo de atualizacoes de celula por tick (default 8000). */
  fluidMaxUpdatesPerTick?: number;
  /**
   * Anima a subida dos chunks recem-gerados (default: true).
   * Desligar (`false`) evita o efeito de 'pop-in' vindo de baixo em mundos estaticos/dioramas.
   */
  chunkRiseAnimation?: boolean;
}

/** Jobs de terreno na fila por worker: o que ele vence num tick quando so ha ceu para gerar. */
const REQUESTS_PER_WORKER = 12;

/** Coordenada de chunk em 30 bits, que o motor de JS guarda sem alocar. Unica numa janela de 1024. */
function slotOf(cx: number, cy: number, cz: number): number {
  return ((cx & 1023) << 20) | ((cz & 1023) << 10) | (cy & 1023);
}

const LIGHT_DIR = new Vector3();

/** Entorta uma direcao em ate `amount`. */
function jitter(v: Vector3, amount: number): Vector3 {
  const shake = () => (Math.random() - 0.5) * 2 * amount;
  return v.set(v.x + shake(), v.y + shake(), v.z + shake()).normalize();
}

/** Payload of the `chunk:ready` event, fired the first time a chunk gets a mesh. */
export interface ChunkReadyEvent {
  key: string;
  data: ChunkDataResult;
  chunkSize: number;
}

/** O evento `chunk:error`: o gerador falhou no chunk com este canto, em voxels. Ele fica vazio. */
export interface ChunkErrorEvent {
  x: number;
  y: number;
  z: number;
  message: string;
}

export default class ProceduralWorld extends Group {
  /**
   * Voxels por bloco (1 = voxel classico). O grid de voxels e sempre a unidade da cena;
   * esse fator so converte grandezas escritas em blocos (nevoa, alcance, fisica do jogador).
   */
  public readonly voxelsPerBlock: number;
  public readonly chunkSize: number;
  private chunkHeight: number;
  private renderDistance: number;
  private verticalRenderDistance: number;
  /** Alcance vertical para baixo, em chunks. Ver WorldConfig.verticalRenderDistanceDown. */
  private verticalRenderDistanceDown: number;
  private readonly camera: PerspectiveCamera;
  private readonly pool: WorkerPool;
  // ─── Chunk state ──────────────────────────────────────────────────────────
  private readonly store: ChunkStore;
  private readonly editor: WorldEditor;
  /** Um dos dois existe, conforme `chunkRenderer`; `renderer` e o que estiver ligado. */
  private readonly raymarch: RaymarchChunks | null = null;
  /** O vento do mundo, para desenho, som e particulas: `world.wind.at(x, z)`, em metros e m/s. */
  public readonly wind: Wind;
  private readonly meshes: MeshChunks | null = null;
  private readonly renderer: ChunkRenderer;
  private readonly pendingChunks     = new Set<string>();
  /** Os que o gerador nao conseguiu fazer. */
  private readonly failedChunks      = new Set<string>();

  private readonly openSkyMinY: number;

  public readonly chunkYMin: number;
  public readonly chunkYMax: number;
  private readonly surfacePinRange: [number, number] | null;

  private readonly opaqueMaterial: ShaderMaterial;
  private readonly waterMaterial: ShaderMaterial;
  private wireframeEnabled = false;
  private readonly sky: Sky;

  // ─── Water Simulation ─────────────────────────────────────────────────────
  private waterTickTimer = 0;
  public readonly fluidCA: FluidCellularAutomata;
  public fluidMode: FluidMode;
  /** Existe quando `createFluidWorker` foi dado e o mundo e desenhado por raymarch. */
  public readonly volumeFluids: VolumeFluids | null = null;
  private readonly lookDirection = new Vector3();

  private lastPlayerChunkX = Infinity;
  private lastPlayerChunkY = Infinity;
  private lastPlayerChunkZ = Infinity;
  private lastUpdatePos    = new Vector3();
  private elapsedTime      = 0;
  public isUnderwater     = false;
  private isTimePaused    = false;
  private readonly blockOutline:    Mesh;
  private readonly blockOutlineMat: MeshBasicMaterial;
  private readonly blockEdge:       LineSegments;   // black border edge lines
  private readonly blockEdgeMat:    LineBasicMaterial;
  private readonly entityManager: EntityManager;
  public activeDimension: DimensionDefinition;
  /** Luz, nevoa e agua do mundo, por referencia, para qualquer material que queira combinar com ele. */
  public readonly surfaceUniforms: SurfaceUniforms;
  /** Objetos de mini voxels que se mexem. Ver `VoxelModels`. */
  public readonly models: VoxelModels;

  public get daylight(): number {
    return this.sky.daylight;
  }

  /** World lifecycle hooks: `chunk:ready` (payload: ChunkReadyEvent), `world:clear` (troca de mundo). */
  public readonly events = new EventEmitter();
  /** Quem quer saber de cada voxel gravado depois da geracao. Um so; `null` nao custa nada. */
  public onVoxelEdit: VoxelEditListener | null = null;
  /** O que barra jogador e entidades alem dos voxels da grade; ver `VoxelColliderWorld`. */
  public obstacles: ObstacleSource | null = null;
  /** Medidor de fases; o runtime injeta o dele para somar com o do quadro. */
  public profiler: FrameProfiler | null = null;

  /**
   * Chunks fora de alcance esperando descarga, e o cursor dos que falta pedir.
   *
   * Isso existia como rajada sem orcamento: `updateChunks` despachava TODOS os chunks desejados
   * de uma vez (na primeira vez, mais de mil), na thread que renderiza.
   */
  private readonly unloadQueue: LoadedChunk[] = [];
  /** O que se quer em volta da camera (ver `offsetsFor`), e ate onde ja foi pedido. */
  private requestOffsets: Int16Array = new Int16Array(0);
  private requestCursor = 0;
  /**
   * Chunks carregados ou pedidos, por `slotOf`. O cursor consulta 23 mil posicoes a cada chunk
   * atravessado; com chave de texto isso levava mais ticks que a travessia, e a borda nunca
   * chegava a ser pedida em voo.
   */
  private readonly claimed = new Set<number>();
  /** Sobe a cada troca de mundo; job despachado antes disso tem o resultado ignorado. */
  private worldEpoch = 0;
  private offsetsId = '';

  readonly params: WorldParams = {
    seed: Math.floor(Math.random() * 100_000),
    worldType: DEFAULT_DIMENSION.generatorId,
    terrain: {
      scale:       64,
      magnitude:   0.7,
      offset:      0.4,
      octaves:     4,
      persistence: 0.5,
    },
  };

  constructor(config: ProceduralWorldOptions) {
    super();

    if (config.seed !== undefined) this.params.seed = config.seed;
    this.voxelsPerBlock = config.voxelsPerBlock ?? 1;
    this.chunkSize      = config.chunkSize;
    this.chunkHeight    = config.chunkHeight; // Kept for backwards compatibility but not used for mesh height
    this.renderDistance = config.renderDistance;
    this.verticalRenderDistance = config.verticalRenderDistance;
    this.verticalRenderDistanceDown =
      config.verticalRenderDistanceDown ?? config.verticalRenderDistance;
    this.camera         = config.camera;

    this.activeDimension =
      (config.initialDimension ? dimensionRegistry.get(config.initialDimension) : undefined) ??
      dimensionRegistry.getAll()[0] ??
      DEFAULT_DIMENSION;
    this.params.worldType = this.activeDimension.generatorId;

    const cores = navigator.hardwareConcurrency || 4;
    const workerCount = config.workerCount ?? Math.max(2, cores - 1);
    this.pool = new WorkerPool(workerCount, config.createChunkWorker,
      (message) => this.events.emit('chunk-worker:error', message));
    this.entityManager = new EntityManager(this);
    this.openSkyMinY = config.openSkyMinY ?? 0;
    [this.chunkYMin, this.chunkYMax] = config.chunkYRange ?? [-32, 8];
    this.surfacePinRange = config.surfacePinRange === undefined ? [0, 7] : config.surfacePinRange;

    // Inicializacao da simulacao de fluidos por automato celular
    this.fluidMode = config.fluidSimulation ?? (this.voxelsPerBlock > 1 ? 'cellular_automata' : 'scalar');
    this.fluidCA = new FluidCellularAutomata(this, {
      tickIntervalMs: config.fluidTickIntervalMs,
      maxUpdatesPerTick: config.fluidMaxUpdatesPerTick
    });

    const look = {
      voxelsPerBlock: this.voxelsPerBlock,
      voxelGrain: config.voxelGrain ?? 0.06,
      voxelEdge: config.voxelEdge ?? 0.0,
      voxelEdgeFadeBlocks: config.voxelEdgeFadeBlocks ?? 20.0
    };
    [this.opaqueMaterial, this.waterMaterial] = createTerrainMaterials(look);

    this.wind = new Wind(config.wind);
    const raymarch = config.chunkRenderer === 'raymarch';
    this.store = new ChunkStore(this.chunkSize, raymarch, config.shareUniformChunks ?? true);
    const chunkReady = (key: string, data: ChunkDataResult) =>
      this.events.emit<ChunkReadyEvent>('chunk:ready', { key, data, chunkSize: this.chunkSize });

    if (raymarch) {
      const span = this.chunkYMax - this.chunkYMin;
      this.raymarch = new RaymarchChunks(
        this.store, this.camera,
        { chunkReady, canPublish: () => this.unloadQueue.length === 0 },
        {
          ...look,
          renderDistance: this.renderDistance,
          levelsDown: Math.min(this.verticalRenderDistanceDown, span),
          levelsUp: Math.min(this.verticalRenderDistance, span),
          atlasSlots: config.brickAtlasSlots ?? 98_304,
          shadowBudget: config.lightShadowBudget,
          look: config.raymarchLook,
          wind: this.wind
        }
      );
      this.add(this.raymarch.pass.mesh);
      this.renderer = this.raymarch;
    } else {
      // Um passo de LOD so e valido se dividir o chunk: senao a reamostragem nao fecha.
      // Trunca o prefixo valido em vez de filtrar, porque o passo de cada anel vem do
      // indice dele: descartar um anel do meio deslocaria todos os seguintes.
      const rings = [...(config.lodRings ?? [])].sort((a, b) => a - b);
      let validRings = 0;
      while (validRings < rings.length && this.chunkSize % (2 ** (validRings + 1)) === 0) validRings++;

      this.meshes = new MeshChunks(
        this.store, this,
        {
          chunkReady,
          isDesired: (key) => this.isDesiredNumeric(key),
          playerChunk: () => ({ x: this.lastPlayerChunkX, y: this.lastPlayerChunkY, z: this.lastPlayerChunkZ })
        },
        {
          camera: this.camera,
          pool: this.pool,
          params: this.params,
          voxelsPerBlock: this.voxelsPerBlock,
          greedyMeshing: config.greedyMeshing ?? true,
          lodRings: rings.slice(0, validRings),
          riseAnimation: config.chunkRiseAnimation ?? true,
          opaque: this.opaqueMaterial,
          water: this.waterMaterial
        }
      );
      this.renderer = this.meshes;
    }
    if (this.raymarch && config.createFluidWorker) {
      this.volumeFluids = new VolumeFluids(this.store, this.renderer, config.createFluidWorker, this.voxelsPerBlock);
    }
    if (this.fluidMode === 'volume' && !this.volumeFluids) {
      console.warn(
        "[world] fluidSimulation: 'volume' precisa de createFluidWorker e de chunkRenderer: 'raymarch'; " +
        "usando 'cellular_automata'");
      this.fluidMode = 'cellular_automata';
    }
    this.editor = new WorldEditor(this.store, this.renderer, this);

    this.sky = new Sky(this.voxelsPerBlock);
    this.sky.setDimension(this.activeDimension);
    this.add(this.sky);
    this.surfaceUniforms = this.collectSurfaceUniforms();
    this.models = new VoxelModels(this);
    this.add(this.models);

    // ── Block outline: two-layer inset (shadow + main) ─────────────────────
    //  Shadow layer  (0.992) — slightly larger, dark-gray, low opacity
    //    creates the inset "pressed" shadow illusion
    //  Main  layer   (0.968) — pure black, higher opacity, renders on top
    //  Both use depthTest:false so they sit on top of the block faces.
    // ── Block face highlight ────────────────────────────────────────────────
    //  A semi-transparent dark face overlay rendered on top of the targeted block.
    //  polygonOffset pushes it just in front of the chunk faces to avoid z-fighting.
    this.blockOutlineMat = new MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.25,
      depthTest: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    });
    this.blockOutline = new Mesh(new BoxGeometry(1, 1, 1), this.blockOutlineMat);
    this.blockOutline.renderOrder = 1;
    this.blockOutline.visible = false;
    this.add(this.blockOutline);

    // Black border edges rendered on top of the face highlight
    this.blockEdgeMat = new LineBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    });
    this.blockEdge = new LineSegments(
      new EdgesGeometry(new BoxGeometry(1.001, 1.001, 1.001)),
      this.blockEdgeMat
    );
    this.blockEdge.renderOrder = 2;
    this.blockEdge.visible = false;
    this.add(this.blockEdge);
  }

  private collectSurfaceUniforms(): SurfaceUniforms {
    const terrain = this.opaqueMaterial.uniforms, march = this.raymarch?.pass.material.uniforms, dome = this.sky.domeUniforms;
    const water = blockRegistry.getAll().find((block) => blockRegistry.isFluid(block.id));
    const from = march ?? terrain;
    return {
      uSunDirection: from.uSunDirection, uSunColor: from.uSunColor, uAmbientColor: from.uAmbientColor,
      uDaylight: from.uDaylight, uMinLight: from.uMinLight,
      uFogNear: from.uFogNear, uFogFar: from.uFogFar, uSkyColor: from.uSkyColor,
      // O terreno de malha some em `uSkyColor`; o de raymarch, na cor do domo.
      uFogToSky: march?.uFogToSky ?? { value: 0 },
      uSkyDay: dome.uDayColor, uSkyNight: dome.uNightColor, uSkyHorizon: dome.uHorizonColor, uSkySunHeight: dome.uSunHeight,
      uWaterDensity: march?.uWaterDensity ?? { value: 1.3 / this.voxelsPerBlock },
      uWaterTint: { value: new Color(water ? blockRegistry.getColor(water.id) : 0x3f76e4) }
    };
  }

  /** De onde se ve o mundo. */
  public get viewpoint(): Readonly<Vector3> {
    return this.camera.position;
  }

  /**
   * Leva entidades e modelos ate este quadro. `alpha` e quanto do proximo tick ja passou, de 0 a 1:
   * a simulacao anda em passo fixo, e sem isso tudo que se mexe tremeria numa tela mais rapida.
   */
  public renderEntities(alpha: number, frameDeltaMs: number): void {
    this.entityManager.render(this.isTimePaused ? 1 : alpha, this.isTimePaused ? 0 : frameDeltaMs);
    this.models.update(this.camera, this.isTimePaused ? 0 : frameDeltaMs);
  }

  /** Os fogos (blocos com `flame`) a ate `reach` unidades de um ponto. So no raymarch: sem ele, nao visita nenhum. */
  public flamesNear(at: { x: number; y: number; z: number }, reach: number, visit: (fire: { x: number; y: number; z: number; power: number }) => void): void {
    this.raymarch?.flamesNear(at, reach, visit);
  }

  /**
   * A luz que chega a um ponto: sol, ceu, luzes de bloco e agua por cima.
   *
   * O raio do sol sai um pouco torto a cada chamada, e a media de varias da a penumbra. Anda de dois
   * em dois voxels: para uma folha perdida no caminho tanto faz.
   */
  public sampleLight(at: Vector3, out: LightSample): void {
    const s = this.voxelsPerBlock, sun = LIGHT_DIR.copy(this.surfaceUniforms.uSunDirection.value as Vector3);
    out.sun = sun.y > 0.02 && this.isOpen(at, jitter(sun, 0.06), 15 * s) ? 1 : 0;
    const turn = Math.random() * Math.PI;
    const a = this.isOpen(at, LIGHT_DIR.set(Math.cos(turn) * 0.7, 0.75, Math.sin(turn) * 0.7), 7 * s) ? 1 : 0;
    const b = this.isOpen(at, LIGHT_DIR.set(-Math.cos(turn) * 0.7, 0.75, -Math.sin(turn) * 0.7), 7 * s) ? 1 : 0;
    out.sky = a && b ? 1 : a || b ? 0.65 : 0.12;
    out.glow.setRGB(0, 0, 0);
    this.raymarch?.addGlow(at, out.glow);

    out.waterY = -Infinity;
    const x = Math.floor(at.x), z = Math.floor(at.z), y = Math.floor(at.y);
    // Quem boia tem o meio fora d'agua: procura a superficie um pouco abaixo tambem.
    for (let k = y - Math.ceil(0.35 * s); k <= y + 6 * s; k++) {
      const wet = blockRegistry.isFluid(this.getBlock(x, k, z));
      if (wet) out.waterY = k + 1;
      else if (k >= y || out.waterY !== -Infinity) break;
    }
  }

  private isOpen(from: Vector3, direction: Vector3, length: number): boolean {
    const step = this.voxelsPerBlock > 4 ? 2 : 0.5;
    for (let t = step * 1.5; t < length; t += step) {
      if (this.isBlockSolid(Math.floor(from.x + direction.x * t), Math.floor(from.y + direction.y * t), Math.floor(from.z + direction.z * t))) return false;
    }
    return true;
  }

  public setChunkHeight(height: number): void {
    this.chunkHeight = height;
  }

  public setRenderDistance(distance: number): void {
    this.renderDistance = distance;
    this.updateChunks(true);
  }

  public toggleShaders(enabled: boolean): void {
    const val = enabled ? 1.0 : 0.0;
    this.opaqueMaterial.uniforms.uShadersEnabled.value = val;
    this.waterMaterial.uniforms.uShadersEnabled.value  = val;
  }

  public toggleWireframe(force?: boolean): boolean {
    this.wireframeEnabled = force !== undefined ? force : !this.wireframeEnabled;
    this.opaqueMaterial.wireframe = this.wireframeEnabled;
    this.waterMaterial.wireframe  = this.wireframeEnabled;
    return this.wireframeEnabled;
  }

  public setUnderwater(underwater: boolean): void {
    if (this.isUnderwater === underwater) return;
    this.isUnderwater = underwater;
    
    let color: Color;
    if (underwater) {
        color = new Color(this.activeDimension.atmosphere.underwaterFogColor ?? 0x001133);
    } else {
        color = this.sky.ambient.color;
    }

    const fogStart = underwater ? 2.0 : 128.0;
    const fogEnd = underwater ? 32.0 : 256.0;

    this.opaqueMaterial.uniforms.uSkyColor.value.copy(color);
    this.waterMaterial.uniforms.uSkyColor.value.copy(color);
    
    this.setFogRange(fogStart, fogEnd);
  }

  public setTime(phase: string): void {
    if (phase === 'stop') {
        this.isTimePaused = true;
    } else if (phase === 'start') {
        this.isTimePaused = false;
    } else {
        this.sky.setTime(phase);
    }
  }

  public switchDimension(dimension: DimensionDefinition, targetPosition?: Vector3): void {
    this.activeDimension = dimension;
    this.params.worldType = dimension.generatorId;
    this.sky.setDimension(dimension);

    // Configura névoa e cores atmosféricas da dimensão
    const fogNear = dimension.atmosphere.fogNear ?? 128.0;
    const fogFar = dimension.atmosphere.fogFar ?? 256.0;
    this.setFogRange(fogNear, fogFar);

    const fogColor = new Color(dimension.atmosphere.fogColor ?? dimension.atmosphere.horizonColor);
    this.opaqueMaterial.uniforms.uSkyColor.value.copy(fogColor);
    this.waterMaterial.uniforms.uSkyColor.value.copy(fogColor);

    this.clearChunks();

    if (targetPosition) {
      this.lastUpdatePos.copy(targetPosition);
    }
    this.updateChunks(true);
  }

  public reset(newParams?: Partial<WorldParams>): void {
    if (newParams) {
        if (newParams.seed !== undefined) this.params.seed = newParams.seed;
        if (newParams.worldType !== undefined) {
          this.params.worldType = newParams.worldType;
          const matchedDim = dimensionRegistry.get(String(newParams.worldType).toLowerCase());
          if (matchedDim) {
            this.activeDimension = matchedDim;
            this.sky.setDimension(matchedDim);
          }
        }
        if (newParams.terrain) Object.assign(this.params.terrain, newParams.terrain);
    }
    this.clearChunks();
    this.sky.setDimension(this.activeDimension);
    this.updateChunks(true);
  }

  /**
   * Entrega um dado aos geradores, que o leem com `generatorData(name)`. Cada chunk worker recebe uma
   * copia, inclusive os criados depois. Os chunks prontos so mudam com `reset()`.
   */
  public setGeneratorData<T = unknown>(name: string, data: T): void {
    this.pool.setData(name, data);
  }

  /** Esvazia o mundo e tudo que estava em andamento nele. */
  private clearChunks(): void {
    this.renderer.clear();
    this.events.emit('world:clear');
    // O que ainda esta nos workers e do mundo anterior: as chaves sao as mesmas, e um resultado
    // atrasado plantaria no mundo novo um chunk do velho.
    this.worldEpoch++;
    this.pool.clear();
    this.unloadQueue.length = 0;
    this.claimed.clear();
    this.fluidCA.clear();
    this.volumeFluids?.clear();
    this.store.clear();
    this.pendingChunks.clear();
    this.failedChunks.clear();
    this.editor.clear();
    this.waterTickTimer   = 0;
    this.lastPlayerChunkX = Infinity;
    this.lastPlayerChunkY = Infinity;
    this.lastPlayerChunkZ = Infinity;
    this.elapsedTime      = 0;
  }

  warmUp(renderer: WebGLRenderer, scene: Scene): void {
    const dummy = new Mesh(new BufferGeometry(), this.opaqueMaterial);
    scene.add(dummy);
    renderer.compile(scene, this.camera);
    scene.remove(dummy);
    dummy.geometry.dispose();
  }

  public getSky(): Sky {
    return this.sky;
  }

  public getOpaqueMaterial(): ShaderMaterial {
    return this.opaqueMaterial;
  }

  public getWorkerStats(): WorkerPoolStats {
    return this.pool.getStats();
  }

  public getLoadedChunkCount(): number {
    return this.store.loaded.size;
  }

  public getActiveDimensionName(): string {
    return this.activeDimension?.name ?? 'Padrão';
  }

  public getVoxelRamBytes(): number {
    try {
      let bytes = 0;
      // Um array compartilhado por centenas de chunks uniformes ocupa a memoria uma vez so.
      const shared = new Set<ArrayBufferView>();
      const count = (array: ArrayBufferView | undefined, isShared: boolean | undefined) => {
        if (!array) return;
        if (isShared) {
          if (shared.has(array)) return;
          shared.add(array);
        }
        bytes += array.byteLength;
      };
      for (const chunk of this.store.loaded.values()) {
        count(chunk.data?.blocks, chunk.sharedBlocks);
        count(chunk.data?.waterLevels, chunk.sharedWater);
        count(chunk.light, chunk.sharedLight);
        if (chunk.opaqueMesh?.geometry) {
          bytes += this.getGeometryBytes(chunk.opaqueMesh.geometry);
        }
        if (chunk.waterMesh?.geometry) {
          bytes += this.getGeometryBytes(chunk.waterMesh.geometry);
        }
      }
      return bytes;
    } catch {
      return 0;
    }
  }

  public getEstimatedGpuMemoryBytes(): number {
    try {
      let bytes = 0;
      for (const chunk of this.store.loaded.values()) {
        if (chunk.opaqueMesh?.geometry) {
          bytes += this.getGeometryBytes(chunk.opaqueMesh.geometry);
        }
        if (chunk.waterMesh?.geometry) {
          bytes += this.getGeometryBytes(chunk.waterMesh.geometry);
        }
      }
      // Raymarch: as duas texturas do brickmap global sao o custo de GPU do mundo inteiro,
      // e ele nao cresce com o numero de chunks carregados.
      if (this.raymarch) bytes += this.raymarch.brickMap.byteLength;
      if (this.shadowMap) {
        bytes += 2048 * 2048 * 4;
      }
      return bytes;
    } catch {
      return 0;
    }
  }

  private getGeometryBytes(geom: BufferGeometry): number {
    let bytes = 0;
    for (const name in geom.attributes) {
      const attr = geom.attributes[name];
      if (attr && attr.array) {
        bytes += attr.array.byteLength;
      }
    }
    if (geom.index && geom.index.array) {
      bytes += geom.index.array.byteLength;
    }
    return bytes;
  }

  /** Define a nevoa em blocos; converte para unidades de voxel do mundo. */
  private setFogRange(nearBlocks: number, farBlocks: number): void {
    const s = this.voxelsPerBlock;
    for (const mat of [this.opaqueMaterial, this.waterMaterial]) {
      mat.uniforms.uFogNear.value = nearBlocks * s;
      mat.uniforms.uFogFar.value = farBlocks * s;
    }
  }

  public getWaterMaterial(): ShaderMaterial {
    return this.waterMaterial;
  }

  /**
   * Muda o ar por cima da atmosfera da dimensao; `null` volta a so ela. Vale ate a proxima
   * chamada: para uma passagem suave, chame a cada tick com `blendEnvironment`.
   */
  public setEnvironment(environment: Environment | null): void {
    this.sky.environment = environment ?? clearEnvironment();
    this.waterMaterial.uniforms.uStormChoppiness.value = Math.max(0, Math.min(1, this.sky.environment.waterRoughness));
  }

  /**
   * 0 = seco, 1 = encharcado. Escurece e deixa especulares as faces que veem o ceu, como
   * chuva de verdade: o clima (que vive no jogo, nao na engine) e quem decide o valor.
   */
  public wetness = 0;

  /**
   * Shadow map direcional. Criado sob demanda em `renderShadows`, porque ele custa um
   * desenho extra do terreno por quadro e nem todo preset de qualidade quer pagar.
   */
  private shadowMap: ShadowMap | null = null;
  private shadowEnabled = false;
  private readonly shadowLightDir = new Vector3(0, 1, 0);

  /** Liga as sombras direcionais e, opcionalmente, reconfigura o mapa. */
  public setShadows(enabled: boolean, options?: ShadowMapOptions): void {
    this.shadowEnabled = enabled;
    // A sombra do raymarch e um raio no shader: nao ha malha para projetar nem quem leia o mapa.
    if (this.raymarch) return;
    if (enabled && !this.shadowMap) {
      this.shadowMap = new ShadowMap({
        radiusBlocks: 96 * this.voxelsPerBlock,
        ...options
      });
    }
    if (options && this.shadowMap) {
      if (options.resolution !== undefined) this.shadowMap.setResolution(options.resolution);
      if (options.radiusBlocks !== undefined) {
        this.shadowMap.setRadius(options.radiusBlocks * this.voxelsPerBlock);
      }
      if (options.strength !== undefined) this.shadowMap.setStrength(options.strength);
      if (options.softness !== undefined) this.shadowMap.setSoftness(options.softness);
      if (options.angleStepDegrees !== undefined) {
        this.shadowMap.setAngleStep(options.angleStepDegrees);
      }
      if (options.snapToTexel !== undefined) {
        this.shadowMap.setSnapToTexel(options.snapToTexel);
      }
    }
    if (!enabled) {
      for (const mat of [this.opaqueMaterial, this.waterMaterial]) {
        mat.uniforms.uShadowStrength.value = 0;
      }
    }
  }

  public get shadowsEnabled(): boolean {
    return this.shadowEnabled;
  }

  /**
   * Desenha o shadow map deste quadro e publica a matriz nos materiais de chunk.
   * Precisa ser chamado antes de desenhar a cena, e recebe a cena porque a camera de luz
   * atravessa a mesma arvore (filtrada pela `SHADOW_LAYER`).
   */
  public renderShadows(renderer: WebGLRenderer, scene: Scene): void {
    if (!this.shadowEnabled || !this.shadowMap) return;

    this.getShadowLightDirection(this.shadowLightDir);
    this.shadowMap.render(renderer, scene, this.camera, this.shadowLightDir);

    const map = this.shadowMap;
    // A sombra se apaga junto com a luz direta: sem sol a pino nao ha o que projetar, e
    // insistir nela ao crepusculo produz sombras longas de uma fonte que ja nao ilumina.
    // A elevacao vem da direcao JA NORMALIZADA — o `directional.position` fica a 1900
    // unidades de distancia, e usar o seu y cru deixa a escala do fade dependendo de um
    // raio de orbita que nao tem nada a ver com iluminacao.
    // O limiar de 0.10 (~6 graus de elevacao) e o ponto em que um unico mapa ortografico
    // ainda tem precisao: mais rasante que isso, o alcance de profundidade ao longo da luz
    // explode e a sombra vira listras de bias. Perde-se a sombra nos ultimos graus do
    // poente — o preco de nao ter cascatas.
    const lightUp = Math.max(0, this.shadowLightDir.y);
    const grazing = Math.min(1, lightUp / 0.10);
    const strength = map.strength * grazing * this.sky.daylight;
    for (const mat of [this.opaqueMaterial, this.waterMaterial]) {
      const u = mat.uniforms;
      u.uShadowMap.value = map.texture;
      u.uShadowMatrix.value.copy(map.matrix);
      u.uShadowTexel.value.copy(map.texelSize);
      u.uShadowNormalBias.value = map.normalBias;
      u.uShadowRadius.value = (map.camera.right - map.camera.left) * 0.5;
      u.uShadowSoftness.value = map.softness;
      u.uShadowDepthRange.value = map.depthRange;
      u.uShadowStrength.value = strength;
    }
  }

  public setWetness(amount: number): void {
    this.wetness = Math.max(0, Math.min(1, amount));
  }

  /** Direcao da camera para o sol, normalizada. Para os passes de tela. */
  public getSunDirection(target: Vector3): Vector3 {
    const sun = this.sky.directional.position;
    if (!Number.isFinite(sun.x) || sun.lengthSq() < 1e-4) return target.set(0, 1, 0);
    return target.copy(sun).normalize();
  }

  /**
   * Direcao da fonte de luz dominante: o sol de dia, a lua de noite. E o equivalente do
   * `shadowLightPosition` do contrato de shaders do Minecraft, e e o que os passes de
   * tela devem usar — a direcao do sol sozinha aponta para baixo do horizonte a noite, e
   * os raios volumetricos passariam a marchar na direcao de uma fonte enterrada.
   */
  public getShadowLightDirection(target: Vector3): Vector3 {
    const sun = this.sky.directional.position;
    if (!Number.isFinite(sun.x) || sun.lengthSq() < 1e-4) return target.set(0, 1, 0);
    const dir = target.copy(sun).normalize();
    return sun.y >= 0 ? dir : dir.negate();
  }

  /** Cor da luz direta (sol ou lua) deste quadro, com a intensidade aplicada. */
  public getSunLightColor(target: Color): Color {
    return target.copy(this.sky.directional.color)
      .multiplyScalar(Math.max(0.12, this.sky.directional.intensity));
  }

  /** Cor da atmosfera usada na nevoa deste quadro (ja considera clima e dimensao). */
  public getAtmosphereColor(target: Color): Color {
    return target.copy(this.opaqueMaterial.uniforms.uSkyColor.value as Color);
  }

  public disposeShadows(): void {
    this.shadowMap?.dispose();
    this.shadowMap = null;
    this.shadowEnabled = false;
  }

  private updateVolumeFluids(): void {
    const start = performance.now();
    this.volumeFluids?.update(this.camera.position, this.camera.getWorldDirection(this.lookDirection), 0);
    this.profiler?.add('fluido:aplicar', performance.now() - start);
  }

  /** Por quadro desenhado: a parte da agua que cabe a ele. */
  public renderFluids(frameMs: number): void {
    if (!this.volumeFluids || this.isTimePaused || this.fluidMode !== 'volume') return;
    const start = performance.now();
    this.volumeFluids.flow(frameMs);
    this.profiler?.add('fluido:aplicar', performance.now() - start);
    this.raymarch?.sendEdits(this.profiler);
  }

  tick(delta: number = 16.6667): void {
    this.wind.time = this.elapsedTime;
    this.raymarch?.updateFrame({
      sky: this.sky,
      terrain: this.opaqueMaterial.uniforms,
      minLight: this.activeDimension.atmosphere.minLight ?? 0.025,
      underwater: this.isUnderwater,
      renderDistance: this.renderDistance,
      levelsDown: Math.min(this.verticalRenderDistanceDown, this.chunkYMax - this.chunkYMin)
    });

    const { fogColor, fogNear, fogFar } = this.sky.environment;
    [this.opaqueMaterial, this.waterMaterial].forEach(mat => {
        mat.uniforms.uTime.value = this.elapsedTime;
        if (!this.isUnderwater) {
          if (fogColor) {
            mat.uniforms.uSkyColor.value.copy(fogColor);
          } else {
            mat.uniforms.uSkyColor.value.copy(this.sky.ambient.color);
          }
        }
        if (fogNear !== null) {
          mat.uniforms.uFogNear.value = fogNear * this.voxelsPerBlock;
        }
        if (fogFar !== null) {
          mat.uniforms.uFogFar.value = fogFar * this.voxelsPerBlock;
        }
        mat.uniforms.uSunDirection.value.copy(this.sky.directional.position).normalize();
        mat.uniforms.uDaylight.value = this.sky.daylight;
        mat.uniforms.uMinLight.value = this.activeDimension.atmosphere.minLight ?? 0.03;
        // A cor da luz vem do ceu, nao de constantes: e o que faz o terreno acompanhar o
        // poente e o crepusculo sem nenhuma regra por hora do dia no shader.
        mat.uniforms.uSunColor.value
          .copy(this.sky.directional.color)
          .multiplyScalar(Math.max(0.12, this.sky.directional.intensity));
        mat.uniforms.uAmbientColor.value
          .copy(this.sky.ambient.color)
          .multiplyScalar(Math.max(0.12, this.sky.ambient.intensity));
        mat.uniforms.uWetness.value = this.wetness;
        if (this.activeDimension.atmosphere.alwaysLit) {
            mat.uniforms.uShadersEnabled.value = 1.0;
        }
    });

    // ── Block highlight animation ──────────────────────────────────────────────
    if (this.blockOutline.visible) {
      // Breaking state has higher base opacity
      const isBreaking = this.blockOutlineMat.opacity >= 0.5; 
      const speed = isBreaking ? 15.0 : 5.0;
      const pulse = (Math.sin(this.elapsedTime * speed) + 1.0) * 0.5;
      
      if (isBreaking) {
          // ... (position reset and jitter)
          const bx = Math.floor(this.blockOutline.position.x);
          const by = Math.floor(this.blockOutline.position.y);
          const bz = Math.floor(this.blockOutline.position.z);
          
          this.blockOutline.position.set(bx + 0.5, by + 0.5, bz + 0.5);
          this.blockEdge.position.set(bx + 0.5, by + 0.5, bz + 0.5);

          const jitter = 0.02;
          const jx = (Math.random() - 0.5) * jitter;
          const jy = (Math.random() - 0.5) * jitter;
          const jz = (Math.random() - 0.5) * jitter;

          this.blockOutline.position.x += jx;
          this.blockOutline.position.y += jy;
          this.blockOutline.position.z += jz;
          this.blockEdge.position.x += jx;
          this.blockEdge.position.y += jy;
          this.blockEdge.position.z += jz;

          this.blockOutlineMat.opacity = 0.5 + 0.3 * pulse; // 0.5 to 0.8
          this.blockEdgeMat.opacity    = 0.7 + 0.3 * pulse;
      } else {
          this.blockOutlineMat.opacity = 0.12 + 0.23 * pulse; // 0.12 to 0.35
          this.blockEdgeMat.opacity    = 0.60 + 0.40 * pulse;
      }
    }

    // Com o relogio parado o ceu ainda precisa seguir a camera (delta 0 nao avanca a hora).
    if (this.isTimePaused) this.sky.tick(this.camera, 0);
    this.volumeFluids?.setRunning(!this.isTimePaused && this.fluidMode === 'volume');
    if (!this.isTimePaused) {
        this.sky.tick(this.camera, delta);
        this.elapsedTime += delta / 1000;
        // 3. Update Entities
        this.entityManager.update(delta);

        // 4. Update Water Physics (Cellular Automata or Scalar Field)
        if (this.fluidMode === 'volume') {
          this.updateVolumeFluids();
        } else if (this.fluidMode === 'cellular_automata') {
          this.fluidCA.update(delta);
        } else if (this.fluidMode === 'scalar') {
          this.waterTickTimer += delta;
          if (this.waterTickTimer >= 80) {
            this.waterTickTimer = 0;
            this.editor.tickWaterPhysics();
          }
        }
    }

    if (this.camera.position.distanceToSquared(this.lastUpdatePos) > 16) {
        const uc = performance.now();
        this.updateChunks(false);
        this.profiler?.add('chunks:desejados', performance.now() - uc);
        this.lastUpdatePos.copy(this.camera.position);
    }

    // Time budget to prevent main thread stutters (max ~12ms per frame for geometry processing)
    const tickStart = performance.now();
    const timeLimit = 6.0;

    this.meshes?.tickArrivals(this.profiler);

    const unloadStart = performance.now();
    // Num teletransporte o mundo inteiro sai de uma vez, e o novo so aparece depois disso.
    this.drainUnloadQueue(this.unloadQueue.length > 3000 ? 8.0 : 2.0);
    this.profiler?.add('chunk:descarga', performance.now() - unloadStart);

    this.raymarch?.tickArrivals(this.profiler);

    // Despacho de geracao, tambem com orcamento.
    const requestStart = performance.now();
    this.pumpRequests(1.5);
    this.profiler?.add('chunk:pedido', performance.now() - requestStart);

    this.meshes?.tick(this.elapsedTime, tickStart, timeLimit, this.profiler);
  }

  getChunkMeshes(): Mesh[] {
    const meshes: Mesh[] = [];
    for (const chunk of this.store.loaded.values()) {
        // Only include visible meshes — occlusion-culled chunks must not be raycast-clickable
        if (chunk.opaqueMesh?.layers.isEnabled(0)) meshes.push(chunk.opaqueMesh);
        if (chunk.waterMesh?.layers.isEnabled(0))  meshes.push(chunk.waterMesh);
    }
    return meshes;
  }

  public setBlockAt(bx: number, by: number, bz: number, blockType: number): void {
    this.editor.setBlockAt(bx, by, bz, blockType);
  }

  public setBlockAndWaterAt(bx: number, by: number, bz: number, type: number, level: number): void {
    this.editor.setBlockAndWaterAt(bx, by, bz, type, level);
  }

  public setBlockFast(
    bx: number, by: number, bz: number, type: number,
    dirtyKeys?: Set<string>, borderAdjKeys?: Set<string>
  ): boolean {
    return this.editor.setBlockFast(bx, by, bz, type, dirtyKeys, borderAdjKeys);
  }

  public flushDirtyChunks(dirtyKeys: Set<string>, borderAdjKeys?: Set<string>): void {
    this.editor.flushDirtyChunks(dirtyKeys, borderAdjKeys);
  }

  /** Edita uma esfera de voxels em uma passada. Ver `WorldEditor.editSphere`. */
  public editSphere(
    center: { x: number; y: number; z: number },
    radius: number,
    mode: SphereEditMode = 'destroy',
    blockType: number = AIR
  ): Array<{ pos: Vector3; blockType: number }> {
    return this.editor.editSphere(center, radius, mode, blockType);
  }

  /** Tira uma lista de voxels `x, y, z` em uma passada. Ver `WorldEditor.clearVoxels`. */
  public clearVoxels(cells: ArrayLike<number>): void {
    this.editor.clearVoxels(cells);
  }

  /** Os blocos do chunk que contem esta celula, `(y * lado + z) * lado + x`; `null` se ele nao carregou. So para ler. */
  public chunkBlocksAt(bx: number, by: number, bz: number): ArrayLike<number> | null {
    return this.store.loaded.get(this.store.keyForBlock(bx, by, bz))?.data.blocks ?? null;
  }

  /** Luz propagada numa celula, so no desenho por malha: ceu nos 4 bits altos, blocos nos baixos. */
  public packedLightAt(bx: number, by: number, bz: number): number {
    const chunk = this.store.loaded.get(this.store.keyForBlock(bx, by, bz)), s = this.chunkSize;
    if (!chunk || chunk.light.length === 0) return 0xf0;
    return chunk.light[((by - chunk.data.startY) * s + bz - chunk.data.startZ) * s + bx - chunk.data.startX];
  }

  /** O relogio do mundo esta parado: nada que se mexe sozinho deve andar. */
  public get timePaused(): boolean {
    return this.isTimePaused;
  }

  /** Se o mundo e desenhado por raymarch, sem malha de terreno. */
  public get isRaymarched(): boolean {
    return this.raymarch !== null;
  }

  /** Grao e contorno de voxel do terreno, por referencia. */
  public get grainUniforms(): GrainUniforms {
    const { uVoxelGrain, uVoxelEdge, uVoxelEdgeFade } = this.opaqueMaterial.uniforms;
    return this.raymarch?.pass.grainUniforms ?? { uVoxelGrain, uVoxelEdge, uVoxelEdgeFade };
  }

  /**
   * So no raymarch: faz o terreno receber a sombra de malhas soltas. Chame antes do primeiro quadro, porque
   * muda o shader. Devolve onde escrever o mapa a cada quadro; `null` no desenho por malha, que ja a recebe.
   */
  public receiveMeshShadows(): MeshShadowUniforms | null {
    return this.raymarch?.pass.receiveMeshShadows() ?? null;
  }

  public getWaterLevel(bx: number, by: number, bz: number): number {
    return this.store.getWaterLevel(bx, by, bz);
  }

  /** Os voxels do chunk que contem este, ou `null` se ele nao carregou ou nunca teve fluido. So para ler. */
  public fluidChunkAt(bx: number, by: number, bz: number): StoredChunkData | null {
    const chunk = this.store.loaded.get(this.store.keyForBlock(bx, by, bz));
    return chunk && !chunk.sharedWater ? chunk.data : null;
  }

  getBlock(bx: number, by: number, bz: number): number {
    return this.store.getBlock(bx, by, bz);
  }

  destroyBlock(point: { x: number; y: number; z: number }, normal: { x: number; y: number; z: number }): void {
    const bx = Math.floor(point.x - normal.x * 0.5);
    const by = Math.floor(point.y - normal.y * 0.5);
    const bz = Math.floor(point.z - normal.z * 0.5);
    
    this.setBlockAt(bx, by, bz, -1);
  }

  destroyBlockAt(bx: number, by: number, bz: number): boolean {
    const current = this.getBlock(bx, by, bz);
    if (!blockRegistry.isSolid(current)) return false;
    this.setBlockAt(bx, by, bz, -1);
    if (this.fluidCA && this.fluidMode === 'cellular_automata') {
      this.fluidCA.wakeNeighbors(bx, by, bz);
    }
    return true;
  }

  /** Remove todos os solidos de uma esfera. Atalho de `editSphere(..., 'destroy')`. */
  destroySphere(center: Vector3, radius: number): Array<{ pos: Vector3; blockType: number }> {
    return this.editSphere(center, radius, 'destroy');
  }

  getEntityManager(): EntityManager {
    return this.entityManager;
  }

  addBlock(point: { x: number; y: number; z: number }, normal: { x: number; y: number; z: number }, blockType: number): void {
    // Offset by +0.5 along normal to get to the empty space next to the hit face
    const bx = Math.floor(point.x + normal.x * 0.5);
    const by = Math.floor(point.y + normal.y * 0.5);
    const bz = Math.floor(point.z + normal.z * 0.5);

    // Basic collision check if player is at that position? 
    // For now we just place it.
    this.setBlockAt(bx, by, bz, blockType);
  }

  isBlockSolid(bx: number, by: number, bz: number): boolean { 
      const b = this.getBlock(bx, by, bz);
      return b !== -1 && blockRegistry.isSolid(b);
  }

  isBlockFluid(bx: number, by: number, bz: number): boolean {
    return blockRegistry.isFluid(this.getBlock(bx, by, bz));
  }

  /** True quando o chunk que contem esse voxel ja esta carregado. */
  public isColumnLoaded(bx: number, by: number, bz: number): boolean {
    return this.store.loaded.has(this.store.keyForBlock(bx, by, bz));
  }

  /** O chunk desse voxel esta no alcance, foi ou sera pedido, e ainda nao chegou. */
  public isPending(bx: number, by: number, bz: number): boolean {
    if (this.isColumnLoaded(bx, by, bz)) return false;
    const s = this.chunkSize;
    return this.isDesiredAt(Math.floor(bx / s), Math.floor(by / s), Math.floor(bz / s), 1)
      && !this.failedChunks.has(this.store.keyForBlock(bx, by, bz));
  }

  /**
   * Chao solido e seco da coluna `(bx, bz)`, em voxels, com `clearance` voxels de ar em cima.
   *
   * Se ha ar em `topY`, procura para baixo, ate `bottomY`. Se `topY` esta dentro da rocha, ou numa
   * fresta menor que `clearance`, procura para cima. `null`: nao ha lugar nesta coluna, ou ele esta
   * submerso. `undefined`: depende de um chunk que ainda nao chegou, entao vale perguntar de novo.
   */
  public findGround(bx: number, bz: number, topY: number, bottomY: number, clearance = 1): number | null | undefined {
    const s = this.chunkSize;
    let air = 0;
    // O teste de "carregado" e uma busca em Map: uma por chunk, e nao uma por voxel.
    const unknown = (y: number, edge: number) =>
      (y === topY || ((y % s) + s) % s === edge) && this.isPending(bx, y, bz);

    let y = topY;
    for (; y >= bottomY; y--) {
      if (unknown(y, s - 1)) return undefined;
      const b = this.getBlock(bx, y, bz);
      if (b === AIR) { air++; continue; }
      if (!blockRegistry.isSolid(b)) return null;
      break;
    }
    if (y < bottomY) return null;
    const floor = y;

    // O ar entre o chao e `topY` pode ser so parte do vao: conta o resto, e segue subindo se for baixo.
    let ground = floor;
    for (y = topY + 1; air < clearance; y++) {
      if (unknown(y, 0)) return undefined;
      // Acima do que o mundo carrega nao ha o que esperar: so serve o que ja estava aberto.
      if (!this.isColumnLoaded(bx, y, bz)) return air > 0 ? ground : null;
      const b = this.getBlock(bx, y, bz);
      if (b === AIR) { air++; continue; }
      if (blockRegistry.isFluid(b)) return null;
      air = 0;
      ground = y;
    }
    return ground;
  }

  /** Como `findGround`, com `null` tambem para a coluna que ainda nao chegou. */
  public drySurfaceAt(bx: number, bz: number, topY: number, bottomY: number): number | null {
    return this.findGround(bx, bz, topY, bottomY) ?? null;
  }

  private updateChunks(force: boolean): void {
    const cx = Math.floor(this.camera.position.x / this.chunkSize);
    const cy = Math.floor(this.camera.position.y / this.chunkSize);
    const cz = Math.floor(this.camera.position.z / this.chunkSize);
    if (!force && cx === this.lastPlayerChunkX && cy === this.lastPlayerChunkY && cz === this.lastPlayerChunkZ) return;
    this.lastPlayerChunkX = cx; this.lastPlayerChunkY = cy; this.lastPlayerChunkZ = cz;
    

    // Quem saiu do alcance vai para uma fila, drenada com orcamento no `tick`.
    for (const chunk of this.store.loaded.values()) {
      if (!chunk.unloadQueued && !this.isDesiredChunk(chunk)) {
        chunk.unloadQueued = true;
        this.unloadQueue.push(chunk);
      }
    }

    // Sao poucos: `pumpRequests` so despacha o que os workers vencem em alguns quadros.
    for (const key of this.pendingChunks) {
      if (this.isDesiredNumeric(key)) continue;
      this.pool.cancel(key);
      this.pendingChunks.delete(key);
      this.release(key);
    }

    for (const key of this.failedChunks) {
      if (this.isDesiredNumeric(key)) continue;
      this.failedChunks.delete(key);
      this.release(key);
    }

    this.meshes?.refreshLod();

    this.requestOffsets = this.offsetsFor(cy);
    this.requestCursor = 0;
  }

  /**
   * Deslocamentos `(dx, dy, dz)` em chunks de tudo que se quer em volta do chunk da camera, do
   * mais perto para o mais longe.
   *
   * A lista nao depende de onde a camera esta em X e Z, e em Y so quando ha camada de superficie
   * fixa. Por isso ela e montada e ordenada uma vez e percorrida por um cursor: montar um
   * `Set` com as 23 mil chaves e ordenar o que faltava, a cada chunk atravessado, chegou a
   * 99 ms num quadro so.
   */
  private offsetsFor(cy: number): Int16Array {
    const pin = cy >= -2 ? this.surfacePinRange : null;
    const id = `${this.renderDistance}_${pin ? cy : 'livre'}`;
    if (id === this.offsetsId) return this.requestOffsets;
    this.offsetsId = id;

    const levels = new Set<number>();
    for (let dy = -this.verticalRenderDistanceDown; dy <= this.verticalRenderDistance; dy++) levels.add(dy);
    if (pin) for (let level = pin[0]; level <= pin[1]; level++) levels.add(level - cy);

    const R = this.renderDistance;
    const found: Array<[number, number, number]> = [];
    for (let dx = -R; dx <= R; dx++) {
      for (let dz = -R; dz <= R; dz++) {
        if (dx * dx + dz * dz > R * R) continue;
        for (const dy of levels) found.push([dx, dy, dz]);
      }
    }
    found.sort((a, b) =>
      (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) - (b[0] * b[0] + b[1] * b[1] + b[2] * b[2]));
    return Int16Array.from(found.flat());
  }

  /**
   * Pede aos workers os proximos chunks que faltam, do mais perto para o mais longe.
   *
   * So mantem na fila do pool o bastante para ninguem ficar ocioso entre dois ticks. O resto
   * espera no cursor, que nao custa nada para descartar quando a camera muda de lugar.
   */
  private pumpRequests(budgetMs: number): void {
    const { total, queued } = this.pool.getStats();
    let room = total * REQUESTS_PER_WORKER - queued;
    if (room <= 0) return;

    const start = performance.now();
    const offsets = this.requestOffsets;
    const s = this.chunkSize;
    let i = this.requestCursor;
    for (; i < offsets.length && room > 0; i += 3) {
      if (i % 768 === 0 && performance.now() - start >= budgetMs) break;
      const cx = this.lastPlayerChunkX + offsets[i];
      const cy = this.lastPlayerChunkY + offsets[i + 1];
      const cz = this.lastPlayerChunkZ + offsets[i + 2];
      if (!this.isDesiredLevel(cy) || this.claimed.has(slotOf(cx, cy, cz))) continue;
      this.requestChunk(this.store.chunkKey(cx * s, cy * s, cz * s));
      room--;
    }
    this.requestCursor = i;
  }

  /** Descarrega o que saiu do alcance. Quem voltou a ser desejado enquanto esperava, fica. */
  private drainUnloadQueue(budgetMs: number): void {
    if (this.unloadQueue.length === 0) return;
    const start = performance.now();
    while (this.unloadQueue.length > 0) {
      const chunk = this.unloadQueue.pop()!;
      chunk.unloadQueued = false;
      if (this.store.loaded.get(chunk.key) === chunk && !this.isDesiredChunk(chunk)) this.unloadChunk(chunk.key);
      if (performance.now() - start >= budgetMs) break;
    }
    // Um chunk velho pode ter ocupado o `slotOf` de um novo (teletransporte de 1024 chunks).
    if (this.unloadQueue.length === 0) this.requestCursor = 0;
  }

  private release(key: string): void {
    const [x, y, z] = this.store.decodeKey(key);
    this.claimed.delete(slotOf(x / this.chunkSize, y / this.chunkSize, z / this.chunkSize));
  }

  private requestChunk(key: string): void {
    this.pendingChunks.add(key);
    const epoch = this.worldEpoch;
    const [startX, startY, startZ] = this.store.decodeKey(key);
    this.claimed.add(slotOf(startX / this.chunkSize, startY / this.chunkSize, startZ / this.chunkSize));
    this.pool.dispatch(
      {
        chunkKey: key, size: this.chunkSize, height: this.chunkSize,
        startX, endX: startX + this.chunkSize, 
        startY, endY: startY + this.chunkSize, 
        startZ, endZ: startZ + this.chunkSize,
        worldParams: this.params, voxelsPerBlock: this.voxelsPerBlock,
        neighbourBorderBlocks: {}, // Na criacao inicial nao precisa de bordas (buildMesh=false)
        computeLight: !this.raymarch,
        voxelsOnly: this.raymarch !== null,
        findSprings: this.fluidMode === 'cellular_automata' || this.fluidMode === 'volume',
        presumeSky: this.presumesSky(startY),
        buildMesh: false // We only want terrain data first!
      },
      (response) => { if (epoch === this.worldEpoch) this.onChunkReady(response); },
      false,
      (message) => { if (epoch === this.worldEpoch) this.onChunkFailed(key, message); }
    );
  }

  /** O lugar continua reservado, para nao pedir de novo a cada quadro: volta a tentar quem sai do alcance e retorna. */
  private onChunkFailed(key: string, message: string): void {
    if (!this.pendingChunks.delete(key)) return;
    this.failedChunks.add(key);
    const [x, y, z] = this.store.decodeKey(key);
    this.events.emit<ChunkErrorEvent>('chunk:error', { x, y, z, message });
  }

  private onChunkReady(response: WorkerResponse): void {
    // Pedido cancelado enquanto o worker ja trabalhava nele: ninguem espera o resultado.
    if (!this.pendingChunks.delete(response.chunkKey)) return;
    if (this.store.loaded.has(response.chunkKey)) return;
    const chunk = this.store.adopt(response);

    // Escaneia fluidos naturais gerados no chunk para simulação por autômato celular
    if (response.springs && this.fluidMode === 'cellular_automata') {
      const { startX, startY, startZ } = chunk.data;
      this.fluidCA.addChunkSprings(startX, startY, startZ, response.springs);
    }
    if (this.fluidMode === 'volume') this.volumeFluids?.chunkArrived(chunk, response.springs);
    this.renderer.chunkArrived(chunk, !!response.light && this.presumesSky(chunk.data.startY));
  }

  private unloadChunk(key: string): void {
    const chunk = this.store.loaded.get(key);
    if (!chunk) return;
    this.renderer.remove(chunk);
    this.volumeFluids?.chunkRemoved(chunk);
    this.store.remove(chunk);
    this.release(key);
  }

  /**
   * Entrega o renderer ao caminho de raymarch. O mundo e construido antes do primeiro quadro, mas
   * as texturas do brickmap so existem depois que o three tem um contexto WebGL.
   */
  public attachRenderer(renderer: WebGLRenderer): void {
    this.raymarch?.attach(renderer, {
      xz: this.renderDistance, down: this.verticalRenderDistanceDown, up: this.verticalRenderDistance
    });
  }

  /** Depois de a placa perder o contexto WebGL e devolver: reenvia os voxels que estao na memoria. */
  public restoreRenderer(renderer: WebGLRenderer): void {
    this.raymarch?.restore(renderer);
  }

  /** Numeros do brickmap para o relatorio de memoria e para o HUD; `null` no modo de malha. */
  public brickMapStats(): ReturnType<RaymarchChunks['stats']> | null {
    return this.raymarch?.stats() ?? null;
  }

  /** Pinta cada pixel pelo numero de passos de DDA gastos: verde barato, vermelho caro. */
  public get raymarchDebugSteps(): boolean {
    return this.raymarch?.debugSteps ?? false;
  }

  public set raymarchDebugSteps(on: boolean) {
    if (this.raymarch) this.raymarch.debugSteps = on;
  }

  /** So no raymarch: se as folhas se mexem com o vento. */
  public setLeafSway(on: boolean): void {
    if (this.raymarch) this.raymarch.pass.leafSway = on;
  }

  /** Separa o tempo de GPU do raymarch do resto da cena. */
  public setGpuTimer(timer: GpuTimer): void {
    if (this.raymarch) this.raymarch.pass.gpuTimer = timer;
  }

  /**
   * New chunks are lit as if open to the sky (terrain above the surface is mostly air), so
   * they look right on arrival; stitching corrects columns a chunk above actually blocks.
   * Deep chunks stay dark until real light reaches them.
   */
  private presumesSky(startY: number): boolean {
    return startY + this.chunkSize >= this.openSkyMinY;
  }

  /** Shows the wireframe outline at the given block grid position. */
  public setBlockOutline(bx: number, by: number, bz: number, isBreaking: boolean = false): void {
    this.blockOutline.position.set(bx + 0.5, by + 0.5, bz + 0.5);
    this.blockOutline.visible = true;
    this.blockEdge.position.set(bx + 0.5, by + 0.5, bz + 0.5);
    this.blockEdge.visible = true;

    // Use black/dark gray for both states as requested (the red was confusing)
    this.blockOutlineMat.color.set(0x000000);
    this.blockEdgeMat.color.set(0x000000);

    if (isBreaking) {
      this.blockOutlineMat.opacity = 0.5; // Start at 0.5 for breaking
      this.blockEdgeMat.opacity = 0.9;
    } else {
      this.blockOutlineMat.opacity = 0.12; // Start at low for normal
      this.blockEdgeMat.opacity = 0.8;
    }
  }

  /** Hides the block highlight. */
  public clearBlockOutline(): void {
    this.blockOutline.visible = false;
    this.blockEdge.visible    = false;
  }

  private isDesiredLevel(cy: number): boolean {
    return cy >= this.chunkYMin && cy <= this.chunkYMax;
  }

  private isDesiredChunk({ data }: LoadedChunk): boolean {
    const s = this.chunkSize;
    return this.isDesiredAt(data.startX / s, data.startY / s, data.startZ / s, 1.0);
  }

  private isDesiredNumeric(key: string, margin = 1.0): boolean {
    const [startX, startY, startZ] = this.store.decodeKey(key);
    const kx = Math.floor(startX / this.chunkSize);
    const ky = Math.floor(startY / this.chunkSize);
    const kz = Math.floor(startZ / this.chunkSize);
    return this.isDesiredAt(kx, ky, kz, margin);
  }

  private isDesiredAt(kx: number, ky: number, kz: number, margin: number): boolean {
    // Fora da faixa vertical CONFIGURADA do mundo. Estava fixo em -32..8, os limites do
    // mundo classico de chunks de 16: num mundo com outra faixa (de -8 a
    // 49) isso recusava a superficie inteira.
    if (!this.isDesiredLevel(ky)) return false;

    const dx = kx - this.lastPlayerChunkX;
    const dy = ky - this.lastPlayerChunkY;
    const dz = kz - this.lastPlayerChunkZ;
    
    // Outside horizontal bounds
    if (dx * dx + dz * dz > (this.renderDistance * margin) ** 2) return false;
    
    // Check our two rules: Surface Pinning or Dynamic Vertical Distance
    const isSurfacePined =
      this.surfacePinRange !== null &&
      this.lastPlayerChunkY >= -2 &&
      ky >= this.surfacePinRange[0] &&
      ky <= this.surfacePinRange[1];
    const isVerticalDesired =
      dy <= this.verticalRenderDistance * margin &&
      -dy <= this.verticalRenderDistanceDown * margin;
    
    return isSurfacePined || isVerticalDesired;
  }
}