import type { Color, PerspectiveCamera, ShaderMaterial, Vector3, WebGLRenderer } from 'three';
import { AIR, blockRegistry } from '../blocks/BlockRegistry';
import type { FrameProfiler } from '../core/FrameProfiler';
import { EmissiveLightField } from '../render/brickmap/EmissiveLightField';
import { GlobalBrickMap } from '../render/brickmap/GlobalBrickMap';
import { GlobalRaymarchPass, type RaymarchLook } from '../render/brickmap/GlobalRaymarchPass';
import { BladeField } from '../render/brickmap/BladeField';
import { BRICK, MAX_ATLAS_ID, MAX_BLADE_CHUNK, findBlades } from '../render/brickmap/brickFormat';
import type { ChunkDataResult } from '../types';
import type { ChunkRenderer } from './ChunkRenderer';
import type { ChunkStore, LoadedChunk } from './ChunkStore';
import type Sky from './Sky';
import type { Wind } from './Wind';

/** Teto por tick da copia de chunks novos para as texturas do brickmap. */
const PUBLISH_BUDGET_MS = 2.5;

/** Quantos feixes de capim por metro quadrado do alcance cabem na placa, em media. */
const BLADES_PER_SQUARE = 260;

/** Teto por tick do envio de bricks editados. Uma explosao grande chega em alguns quadros. */
const EDIT_BUDGET_MS = 1.5;
/** Bricks por envio: cada lote liga cada textura uma vez so. */
const BATCH = 16;

export interface RaymarchChunksOptions {
  voxelsPerBlock: number;
  voxelGrain: number;
  voxelEdge: number;
  voxelEdgeFadeBlocks: number;
  /** Alcance em chunks: horizontal, e niveis abaixo e acima do chunk da camera. */
  renderDistance: number;
  levelsDown: number;
  levelsUp: number;
  atlasSlots: number;
  shadowBudget?: number;
  look?: RaymarchLook;
  wind?: Wind;
}

export interface RaymarchHost {
  /** Falso enquanto ha chunk velho para descarregar: ele pode ocupar o texel do novo. */
  canPublish(): boolean;
  chunkReady(key: string, data: ChunkDataResult): void;
}

/** O que muda por quadro e vem do mundo. */
export interface RaymarchFrame {
  sky: Sky;
  /** Uniforms do terreno: nevoa e cores ja resolvidas por dimensao, clima e hora. */
  terrain: ShaderMaterial['uniforms'];
  minLight: number;
  underwater: boolean;
  renderDistance: number;
  levelsDown: number;
}

/**
 * Leva os chunks carregados ao brickmap global e desenha o mundo com um raio por pixel.
 * Ver render/brickmap/.
 */
export class RaymarchChunks implements ChunkRenderer {
  private readonly chunkSize: number;
  public readonly brickMap: GlobalBrickMap;
  private readonly lightField: EmissiveLightField;
  public readonly pass: GlobalRaymarchPass;
  /** So em mundo que tem bloco com `sway: 'blades'`. */
  public readonly blades: BladeField | null = null;
  /**
   * Chunks carregados que ainda nao foram copiados para as texturas.
   *
   * Existe por dois motivos. Dez chunks podem chegar no mesmo quadro, e copiar todos na hora
   * era uma travada. E o `GpuTexture3D` so aceita dados depois que o mundo recebe o renderer
   * em `attach`: sem a fila, o que carregasse antes disso virava um buraco permanente.
   */
  private readonly publishQueue: LoadedChunk[] = [];
  private publishQueueSorted = true;
  private readonly batch: number[] = [];
  /** Chunks com `editedBricks`, na ordem em que foram editados. */
  private readonly editedChunks = new Set<LoadedChunk>();

  /** Soma em `out` as luzes de bloco que chegam a um ponto. */
  public addGlow(at: Vector3, out: Color): void {
    const gain = this.pass.material.uniforms.uLightGain.value as number;
    this.lightField.glowAt(at, out);
    out.multiplyScalar(gain);
    if (gain > 1) out.multiplyScalar(1 / (1 + 0.7 * Math.max(out.r, out.g, out.b)));
  }

  /** Pinta cada pixel pelo numero de passos de DDA gastos: verde barato, vermelho caro. */
  public debugSteps = false;

  constructor(
    private readonly store: ChunkStore,
    private readonly camera: PerspectiveCamera,
    private readonly host: RaymarchHost,
    options: RaymarchChunksOptions
  ) {
    this.chunkSize = store.chunkSize;

    // A janela precisa ser maior que o conjunto de chunks vivos, senao dois chunks caem no
    // mesmo texel do toro. A margem de +3 chunks por eixo absorve o arredondamento da
    // origem (que anda em passo de chunk) sem recortar nada que esteja carregado.
    const cb = this.chunkSize / BRICK;
    const windowChunksXZ = 2 * options.renderDistance + 3;
    const windowChunksY = options.levelsDown + options.levelsUp + 3;

    const tooBig = blockRegistry.getAll().filter((block) => block.id > MAX_ATLAS_ID);
    if (tooBig.length > 0) {
      console.error(
        `[raymarch] blocos com id acima de ${MAX_ATLAS_ID} aparecem com a cor do ${MAX_ATLAS_ID}: ` +
        tooBig.map((block) => `${block.name} (${block.id})`).join(', '));
    }
    this.brickMap = new GlobalBrickMap({
      chunkSize: this.chunkSize,
      windowBricks: {
        x: windowChunksXZ * cb,
        y: windowChunksY * cb,
        z: windowChunksXZ * cb
      },
      atlasSlots: options.atlasSlots
    });

    this.lightField = new EmissiveLightField(options.voxelsPerBlock);
    this.pass = new GlobalRaymarchPass(this.brickMap, this.lightField, {
      voxelsPerBlock: options.voxelsPerBlock,
      voxelGrain: options.voxelGrain,
      voxelEdge: options.voxelEdge,
      voxelEdgeFadeBlocks: options.voxelEdgeFadeBlocks,
      shadowBudget: options.shadowBudget,
      look: options.look,
      wind: options.wind
    });

    const perRoot = options.look?.bladesPerRoot ?? 2;
    if (perRoot > 0 && blockRegistry.getAll().some((block) => block.sway === 'blades')) {
      if (this.chunkSize > MAX_BLADE_CHUNK) throw new Error(`capim em laminas pede chunk de ate ${MAX_BLADE_CHUNK} voxels`);
      const side = (2 * options.renderDistance + 1) * this.chunkSize / options.voxelsPerBlock;
      this.blades = new BladeField(this.pass, {
        chunkSize: this.chunkSize, voxelsPerBlock: options.voxelsPerBlock, perRoot,
        width: options.look?.bladeWidth ?? 0.012, capacity: side * side * BLADES_PER_SQUARE
      });
    }
  }

  public chunkArrived(chunk: LoadedChunk): void {
    // Sem costura de luz: a iluminacao e do shader. Falta so a copia para as texturas, que tem
    // orcamento por quadro.
    this.queuePublish(chunk);
  }

  /** Leva as edicoes as texturas. Tambem roda por quadro, com a agua que anda. */
  public sendEdits(profiler: FrameProfiler | null): void {
    if (this.editedChunks.size === 0) return;
    const start = performance.now();
    this.drainEdits(EDIT_BUDGET_MS);
    profiler?.add('chunk:editar', performance.now() - start);
  }

  /** Edicoes primeiro, que o jogador esta olhando; depois o que chegou dos workers. */
  public tickArrivals(profiler: FrameProfiler | null): void {
    this.sendEdits(profiler);

    const publishStart = performance.now();
    if (this.host.canPublish()) this.drainPublishQueue(PUBLISH_BUDGET_MS);
    profiler?.add('chunk:publicar', performance.now() - publishStart);
  }

  /** Nao ha malha a refazer: a escrita ja anotou os bricks que mudaram. */
  public rebuild(): void {}

  public editsDone(): void {}

  public clear(): void {
    this.publishQueue.length = 0;
    for (const chunk of this.store.loaded.values()) this.remove(chunk);
    this.editedChunks.clear();
  }

  /** Anota o brick de um voxel que acabou de mudar; `drainEdits` o leva as texturas. */
  public voxelChanged(chunk: LoadedChunk, _index: number, lx: number, ly: number, lz: number): void {
    (chunk.editedSolids ??= new Set()).add(this.markBrick(chunk, lx, ly, lz));
  }

  public fluidChanged(chunk: LoadedChunk, lx: number, ly: number, lz: number): void {
    this.markBrick(chunk, lx, ly, lz);
  }

  private markBrick(chunk: LoadedChunk, lx: number, ly: number, lz: number): number {
    const cb = this.brickMap.chunkBricks;
    const local = (((lz / BRICK) | 0) * cb + ((ly / BRICK) | 0)) * cb + ((lx / BRICK) | 0);
    (chunk.editedBricks ??= new Set()).add(local);
    this.editedChunks.add(chunk);
    return local;
  }

  /** Para quem reescreve o chunk por dentro e nao sabe dizer onde mexeu. */
  public chunkRewritten(chunk: LoadedChunk): void {
    const bricks = (chunk.editedBricks ??= new Set()), solids = (chunk.editedSolids ??= new Set());
    for (let i = 0; i < this.brickMap.chunkBricks ** 3; i++) { bricks.add(i); solids.add(i); }
    this.editedChunks.add(chunk);
  }

  /**
   * Envia os bricks editados, e so eles, ate `budgetMs`. Um voxel custa um brick; o que nao
   * couber fica para o proximo tick.
   */
  private drainEdits(budgetMs: number): void {
    const brickMap = this.brickMap;
    if (!brickMap.isAttached || this.editedChunks.size === 0) return;
    const start = performance.now();
    for (const chunk of this.editedChunks) {
      const bricks = chunk.editedBricks;
      if (!bricks || this.store.loaded.get(chunk.key) !== chunk) {
        this.editedChunks.delete(chunk);
        continue;
      }
      const solids = chunk.editedSolids;
      if (!chunk.inBrickMap || (solids?.size ?? 0) > brickMap.chunkBricks ** 3 / 2) {
        // Ainda nao publicado, ou quase todo mudado: sai mais barato inteiro. Um chunk que ainda
        // nao esta la espera a descarga pelo mesmo motivo de `tickArrivals`.
        if (chunk.inBrickMap || this.host.canPublish()) this.publishChunk(chunk);
      } else {
        const { startX, startY, startZ, blocks } = chunk.data;
        const lit: number[] = [];
        while (bricks.size > 0) {
          const batch = this.batch;
          batch.length = 0;
          for (const brick of bricks) {
            batch.push(brick);
            bricks.delete(brick);
            if (batch.length === BATCH) break;
          }
          brickMap.uploadBricks(chunk.key, startX, startY, startZ, blocks, batch, solids);
          if (solids) for (const brick of batch) if (solids.delete(brick)) lit.push(brick);
          if (performance.now() - start >= budgetMs) break;
        }
        if (lit.length > 0) this.lightField.updateBricks(chunk.key, startX, startY, startZ, blocks, this.chunkSize, lit);
        if (lit.length > 0) this.blades?.setChunk(chunk.key, startX, startY, startZ, findBlades(blocks, this.chunkSize));
        if (bricks.size === 0) this.editedChunks.delete(chunk);
      }
      if (performance.now() - start >= budgetMs) return;
    }
  }

  /**
   * Publica um chunk no brickmap global.
   *
   * Substitui o `applyRaymarchChunk` antigo, que criava uma caixa, um material clonado, uma
   * textura 3D de voxels e uma de macro-grade POR CHUNK. Aqui nao nasce objeto nenhum: os
   * voxels sao copiados para as duas texturas globais e o chunk deixa de existir como coisa
   * desenhavel. Foi isso que tirou ~28.000 draw calls do quadro.
   *
   * Chunk uniforme de ar nao e publicado: ele e a maioria do mundo e o texel zero da
   * indirecao ja o representa.
   */
  private publishChunk(chunk: LoadedChunk): void {
    const brickMap = this.brickMap;
    if (!brickMap.isAttached) {
      this.queuePublish(chunk);
      return;
    }
    chunk.publishQueued = false;
    chunk.editedBricks = chunk.editedSolids = undefined;
    this.editedChunks.delete(chunk);
    const { bricks, clusterLights: lights, blades } = chunk;
    chunk.bricks = undefined;
    chunk.clusterLights = undefined;
    chunk.blades = undefined;

    const { startX, startY, startZ, blocks } = chunk.data;

    if (chunk.sharedBlocks && blocks[0] === AIR) {
      if (chunk.inBrickMap) {
        brickMap.removeChunk(chunk.key, startX, startY, startZ);
        this.lightField.removeChunk(chunk.key);
        this.blades?.removeChunk(chunk.key);
        chunk.inBrickMap = false;
      }
      return;
    }

    if (chunk.sharedBlocks) {
      // Solido uniforme: nenhum voxel exposto, logo nenhuma luz.
      brickMap.uploadUniformChunk(chunk.key, startX, startY, startZ, blocks[0]);
      this.lightField.removeChunk(chunk.key);
      this.blades?.removeChunk(chunk.key);
    } else {
      brickMap.uploadChunk(chunk.key, startX, startY, startZ, blocks, bricks);
      if (bricks) this.lightField.setChunk(chunk.key, lights);
      else this.lightField.scanChunk(chunk.key, startX, startY, startZ, blocks, this.chunkSize);
      this.blades?.setChunk(chunk.key, startX, startY, startZ, bricks ? blades : findBlades(blocks, this.chunkSize));
    }
    chunk.inBrickMap = true;

    if (!chunk.readyNotified) {
      chunk.readyNotified = true;
      this.host.chunkReady(chunk.key, this.publicData(chunk));
    }
  }

  private queuePublish(chunk: LoadedChunk): void {
    if (chunk.publishQueued) return;
    chunk.publishQueued = true;
    this.publishQueue.push(chunk);
    this.publishQueueSorted = false;
  }

  /**
   * Copia para as texturas o que couber em `budgetMs`, do mais perto para o mais longe.
   *
   * Chunk descarregado, ou ja publicado por uma edicao enquanto esperava, sai com
   * `publishQueued` falso e e so pulado.
   */
  private drainPublishQueue(budgetMs: number): void {
    const queue = this.publishQueue;
    if (queue.length === 0 || !this.brickMap.isAttached) return;
    const start = performance.now();
    if (!this.publishQueueSorted) {
      const { x, y, z } = this.camera.position;
      const half = this.chunkSize / 2;
      const distance = ({ data }: LoadedChunk) =>
        (data.startX + half - x) ** 2 + (data.startY + half - y) ** 2 + (data.startZ + half - z) ** 2;
      queue.sort((a, b) => distance(b) - distance(a));
      this.publishQueueSorted = true;
    }
    while (queue.length > 0) {
      const chunk = queue.pop()!;
      if (chunk.publishQueued) this.publishChunk(chunk);
      if (performance.now() - start >= budgetMs) break;
    }
  }

  public remove(chunk: LoadedChunk): void {
    chunk.publishQueued = false;
    chunk.editedBricks = chunk.editedSolids = undefined;
    this.editedChunks.delete(chunk);
    if (!chunk.inBrickMap) return;
    const { startX, startY, startZ } = chunk.data;
    this.brickMap.removeChunk(chunk.key, startX, startY, startZ);
    this.lightField.removeChunk(chunk.key);
    this.blades?.removeChunk(chunk.key);
    chunk.inBrickMap = false;
  }

  /** Os dados do chunk como a API os promete: ids em 16 bits, convertidos so se alguem ler. */
  private publicData(chunk: LoadedChunk): ChunkDataResult {
    const { data } = chunk;
    if (data.blocks instanceof Int16Array) return data as ChunkDataResult;
    return Object.defineProperty({ ...data }, 'blocks', {
      enumerable: true, configurable: true,
      get: () => new Int16Array(data.blocks)
    }) as unknown as ChunkDataResult;
  }

  /**
   * Estado por quadro do raymarch global: atmosfera, janela residente e camera.
   *
   * Sao poucos uniforms porque sao os uniforms do MUNDO, nao de um chunk. A versao por chunk
   * tinha que redirecionar 15 deles por referencia em cada clone de material para nao pagar
   * 28.000 copias por quadro; aqui o problema nao existe.
   */
  public updateFrame(frame: RaymarchFrame): void {
    const pass = this.pass;
    const { sky, terrain } = frame;

    const u = pass.material.uniforms;
    u.uSunDirection.value.copy(sky.directional.position).normalize();
    u.uDaylight.value = sky.daylight;
    u.uMinLight.value = frame.minLight;
    u.uSkyColor.value.copy(terrain.uSkyColor.value);
    u.uSunColor.value.copy(terrain.uSunColor.value);
    u.uAmbientColor.value.copy(terrain.uAmbientColor.value);
    // A nevoa fecha antes da borda carregada, seja qual for a faixa pedida pela dimensao ou
    // pelo clima: alem dela nao ha voxel, e o fim do mundo apareceria como um corte.
    const reach = this.reach(frame.renderDistance);
    u.uFogNear.value = Math.min(terrain.uFogNear.value, reach * 0.55);
    u.uFogFar.value = Math.min(terrain.uFogFar.value, reach);
    const dome = sky.domeUniforms;
    u.uFogToSky.value = frame.underwater ? 0 : 1;
    u.uSkyDay.value.copy(dome.uDayColor.value);
    u.uSkyNight.value.copy(dome.uNightColor.value);
    u.uSkyHorizon.value.copy(dome.uHorizonColor.value);
    u.uSkySunHeight.value = dome.uSunHeight.value;

    // A janela anda em passo de CHUNK, nao de brick. Em passo de brick a caixa de um chunk
    // poderia cruzar a emenda do toro, e o upload de um chunk deixaria de caber num unico
    // texSubImage3D (ver GlobalBrickMap).
    const cb = this.chunkSize / BRICK;
    const halfX = Math.floor(pass.windowBricksX / cb / 2);
    const halfZ = Math.floor(pass.windowBricksZ / cb / 2);
    const pcx = Math.floor(this.camera.position.x / this.chunkSize);
    const pcy = Math.floor(this.camera.position.y / this.chunkSize);
    const pcz = Math.floor(this.camera.position.z / this.chunkSize);
    // Em Y a janela nao e centrada: ela acompanha a faixa carregada, que vai mais fundo do
    // que sobe. Centrada, metade dela ficaria sobre ceu vazio e o fundo seria recortado.
    const originCy = pcy - frame.levelsDown - 1;
    pass.setWindowOriginBrick((pcx - halfX) * cb, originCy * cb, (pcz - halfZ) * cb);

    pass.setDebugSteps(this.debugSteps);
    // A camera nao e lida aqui: ver o `onBeforeRender` em GlobalRaymarchPass.
  }

  /**
   * Raio horizontal em que ha voxel carregado em toda direcao, em voxels.
   *
   * O conjunto carregado e um disco de chunks inteiros em volta do chunk da camera, e ela pode
   * estar em qualquer ponto do seu. Na diagonal isso come ate raiz de 2 chunks do raio.
   */
  private reach(renderDistance: number): number {
    return Math.max(1, renderDistance - Math.SQRT2) * this.chunkSize;
  }

  /**
   * Entrega o renderer ao caminho de raymarch. O que chegou antes dele sai da fila no `tick`.
   *
   * O mundo e construido antes do primeiro quadro, mas as texturas do brickmap so podem
   * existir depois que o three tem um contexto WebGL. O runtime chama isto uma vez.
   */
  public attach(renderer: WebGLRenderer, view: { xz: number; down: number; up: number }): void {
    if (this.brickMap.isAttached) return;

    this.brickMap.attach(renderer);
    this.blades?.attach(renderer);
    this.brickMap.assertWindowCoversView(view.xz, view.down, view.up);
  }

  /** As texturas morreram com o contexto WebGL: cria outras e poe todo chunk carregado na fila. */
  public restore(renderer: WebGLRenderer): void {
    this.brickMap.restore(renderer);
    this.blades?.restore(renderer);
    for (const chunk of this.store.loaded.values()) {
      chunk.inBrickMap = false;
      this.queuePublish(chunk);
    }
  }

  /** Numeros do brickmap para o relatorio de memoria e para o HUD de depuracao. */
  public stats(): {
    slotsUsed: number; totalSlots: number; peakSlotsUsed: number;
    allocFailures: number; gpuBytes: number; activeLights: number;
  } {
    return {
      slotsUsed: this.brickMap.slotsUsed,
      totalSlots: this.brickMap.totalSlots,
      peakSlotsUsed: this.brickMap.peakSlotsUsed,
      allocFailures: this.brickMap.allocFailures,
      gpuBytes: this.brickMap.byteLength + (this.blades?.byteLength ?? 0),
      activeLights: this.lightField.activeCount ?? 0
    };
  }
}
