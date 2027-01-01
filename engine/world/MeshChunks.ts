import type { Group, Mesh, PerspectiveCamera, ShaderMaterial } from 'three';
import { blocksSight } from '../chunk/sightThrough';
import type { FrameProfiler } from '../core/FrameProfiler';
import { SHADOW_LAYER } from '../render/ShadowMap';
import type {
  ChunkBorders, ChunkDataResult, ChunkWaterBorders, PackedGeometry, WorkerResponse, WorldParams
} from '../types';
import { ChunkSight } from './ChunkSight';
import type { ChunkRenderer } from './ChunkRenderer';
import type { ChunkStore, LoadedChunk } from './ChunkStore';
import { LightEngine } from './LightEngine';
import { terrainMesh } from './terrainMesh';
import type WorkerPool from './WorkerPool';

export interface MeshChunksOptions {
  camera: PerspectiveCamera;
  /** O mesmo pool que gera terreno; malha entra na frente da fila. */
  pool: WorkerPool;
  params: WorldParams;
  voxelsPerBlock: number;
  greedyMeshing: boolean;
  /** Limites de distancia (em chunks) de cada anel de LOD; vazio = sempre resolucao cheia. */
  lodRings: number[];
  /** Cada chunk sobe do chao no primeiro segundo dele. */
  riseAnimation: boolean;
  opaque: ShaderMaterial;
  water: ShaderMaterial;
}

/** A subida de um chunk novo: de quantos voxels abaixo ele vem, e em quantos segundos. */
const RISE_HEIGHT = 25;
const RISE_SECONDS = 1;

export interface MeshHost {
  /** Chunk da camera, em coordenadas de chunk; infinito antes do primeiro carregamento. */
  playerChunk(): { x: number; y: number; z: number };
  isDesired(key: string): boolean;
  chunkReady(key: string, data: ChunkDataResult): void;
}

/** Desenha cada chunk como uma malha, com a luz propagada voxel a voxel pelo `LightEngine`. */
export class MeshChunks implements ChunkRenderer {
  private readonly chunkSize: number;
  private readonly light: LightEngine;

  /**
   * Chunks gerados esperando costura de luz. Ela rodava no callback de chegada, sem orcamento,
   * na thread que renderiza.
   */
  private readonly stitchQueue: Array<{ key: string; presumedSky: boolean }> = [];
  private readonly rebuildMeshQueue: WorkerResponse[] = [];
  private readonly rebuildQueue: string[] = [];
  private readonly rebuildSet           = new Set<string>();
  private readonly pendingRebuildChunks = new Set<string>();
  /** Chunks that changed while their mesh job was in flight; rebuilt again when it returns. */
  private readonly staleRebuildChunks = new Set<string>();
  /** Sobe a cada troca de mundo; malha pedida antes disso e ignorada quando chega. */
  private epoch = 0;

  /** Chunks que ainda estao subindo. */
  private readonly rising = new Set<LoadedChunk>();

  private readonly sight = new ChunkSight();
  /** Algum chunk entrou, saiu ou abriu passagem desde a ultima busca. */
  private sightDirty = false;
  /** De onde foi a ultima busca. Vazio: tudo aparece. */
  private sightFrom = '';
  private sightAge = 0;

  constructor(
    private readonly store: ChunkStore,
    private readonly group: Group,
    private readonly host: MeshHost,
    private readonly options: MeshChunksOptions
  ) {
    this.chunkSize = store.chunkSize;
    this.light = new LightEngine(this.chunkSize);
  }

  public chunkArrived(chunk: LoadedChunk, presumedSky: boolean): void {
    // Costura adiada para `tickArrivals`: varios chunks podem chegar no mesmo quadro.
    this.stitchQueue.push({ key: chunk.key, presumedSky });
  }

  public voxelChanged(chunk: LoadedChunk, index: number): void {
    this.light.queueEdit(chunk, index);
  }

  public chunkRewritten(): void {}

  public editsDone(): void {
    this.light.flushEdits();
  }

  public remove(chunk: LoadedChunk): void {
    this.destroyMeshes(chunk);
    this.rising.delete(chunk);
    this.sightDirty = true;
    this.light.unlink(chunk);
    this.staleRebuildChunks.delete(chunk.key);
  }

  public clear(): void {
    for (const chunk of this.store.loaded.values()) this.destroyMeshes(chunk);
    this.epoch++;
    this.rising.clear();
    this.sightDirty = true;
    this.stitchQueue.length = 0;
    this.rebuildMeshQueue.length = 0;
    this.rebuildQueue.length = 0;
    this.rebuildSet.clear();
    this.pendingRebuildChunks.clear();
    this.staleRebuildChunks.clear();
    this.light.dirty.clear();
  }

  /** Costura a luz dos chunks que chegaram. */
  public tickArrivals(profiler: FrameProfiler | null): void {
    // Costura de luz dos chunks que chegaram, com orcamento proprio. Medido: 1.0 ms por
    // chunk a 32^3 e 3.5 ms a 64^3 — barato sozinho, caro quando dez chegam no mesmo quadro.
    const stitchStart = performance.now();
    while (this.stitchQueue.length > 0 && (performance.now() - stitchStart) < 3.0) {
      const pending = this.stitchQueue.shift()!;
      const chunk = this.store.loaded.get(pending.key);
      if (!chunk) continue;
      const [cx, cy, cz] = this.store.decodeKey(pending.key);
      this.light.stitchChunk(chunk, this.store.neighborChunks(cx, cy, cz), pending.presumedSky);
      this.afterChunkStitched(pending.key);
    }
    profiler?.add('luz:costura', performance.now() - stitchStart);
  }

  /** Aplica as malhas prontas e despacha as que faltam. `now` e o relogio do mundo, em segundos. */
  public tick(now: number, tickStart: number, timeLimit: number, profiler: FrameProfiler | null): void {
    // 1. Process chunk meshes (from async rebuilds)
    while (this.rebuildMeshQueue.length > 0 && (performance.now() - tickStart) < timeLimit) {
      const nextRebuild = this.rebuildMeshQueue.shift();
      if (nextRebuild && this.store.loaded.has(nextRebuild.chunkKey)) {
        const chunk = this.store.loaded.get(nextRebuild.chunkKey)!;
        if (!chunk.hasAnimated) {
          chunk.hasAnimated = true;
          chunk.animationStartTime = now;
          if (this.options.riseAnimation) this.rising.add(chunk);
        }

        const applyStart = performance.now();
        this.applyChunkData(nextRebuild);
        profiler?.add('malha:aplicar', performance.now() - applyStart);
      }
    }

    // 2. Relight edits and remesh chunks whose light changed
    this.light.flushEdits();
    this.queueLightRebuilds();

    // 3. Dispatch meshing rebuilds
    const itemsInQueue = this.rebuildQueue.length;
    let itemsProcessed = 0;
    while (itemsProcessed < itemsInQueue && (performance.now() - tickStart) < timeLimit) {
      const toRebuild = this.rebuildQueue.shift();
      if (toRebuild !== undefined) {
        if (this.pendingRebuildChunks.has(toRebuild)) {
          // Chunk is currently rebuilding, push to back to try again later
          this.rebuildQueue.push(toRebuild);
        } else {
          this.rebuildSet.delete(toRebuild);
          const chunk = this.store.loaded.get(toRebuild);
          if (chunk) this.rebuild(chunk);
        }
      }
      itemsProcessed++;
    }

    this.tickRise(now);
    this.updateSight();
  }

  /** Chunks que cruzaram a fronteira de um anel precisam de uma malha nova no novo passo. */
  public refreshLod(): void {
    if (this.options.lodRings.length === 0) return;
    for (const [key, chunk] of this.store.loaded) {
      if (chunk.lod !== undefined && chunk.lod !== this.lodStepFor(key)) {
        this.checkAndQueueMeshing(key);
      }
    }
  }

  /** Pede a malha nova ao worker. Se ja ha um pedido em voo, refaz quando ele voltar. */
  public rebuild(chunk: LoadedChunk): void {
    const key = chunk.key;
    if (this.pendingRebuildChunks.has(key)) {
      this.staleRebuildChunks.add(key);
      return;
    }
    this.pendingRebuildChunks.add(key);
    const epoch = this.epoch;
    const [sx, sy, sz] = this.store.decodeKey(key);
    const lodStep = this.lodStepFor(key);
    chunk.lod = lodStep;
    this.options.pool.dispatch(
      {
        chunkKey: key, size: this.chunkSize, height: this.chunkSize,
        startX: sx, endX: sx + this.chunkSize, 
        startY: sy, endY: sy + this.chunkSize, 
        startZ: sz, endZ: sz + this.chunkSize,
        worldParams: this.options.params, voxelsPerBlock: this.options.voxelsPerBlock, neighbourBorderBlocks: this.getNeighbourBorderBlocks(sx, sy, sz),
        existingBlocks: chunk.data.blocks as Int16Array, // so o raymarch guarda em 8 bits
        existingWaterLevels: chunk.data.waterLevels,
        light: chunk.light,
        neighbourBorderLight: this.light.neighborBorders(chunk),
        neighbourBorderWaterLevels: this.getNeighbourBorderWaterLevels(sx, sy, sz),
        buildMesh: true, // Rebuild jobs explicitly request the mesh
        greedyMeshing: this.options.greedyMeshing,
        lodStep: lodStep
      },
      (response) => { if (epoch === this.epoch) this.onRebuildReady(response); },
      true // highPriority: meshing jobs take precedence over distant terrain generation
    );
  }

  private onRebuildReady(response: WorkerResponse): void {
    this.pendingRebuildChunks.delete(response.chunkKey);
    const chunk = this.store.loaded.get(response.chunkKey);
    if (chunk) {
      this.rebuildMeshQueue.push(response);
      if (this.staleRebuildChunks.delete(response.chunkKey)) this.rebuild(chunk);
    }
  }

  private applyChunkData(response: WorkerResponse): void {
    const chunk = this.store.loaded.get(response.chunkKey);
    if (!chunk) return;

    // Blocks, borders and light stay as the main thread holds them: the worker's copies are a
    // snapshot from dispatch time and would undo edits made while the job was in flight.
    this.destroyMeshes(chunk);

    if (response.sight?.some((exits, face) => exits !== chunk.sight?.[face])) {
      chunk.sight = response.sight;
      this.sightDirty = true;
    }
    // A malha nova herda se o chunk esta a vista; a busca so roda se algo mudou.
    if (response.opaque?.indices.length) chunk.opaqueMesh = this.buildMesh(chunk, response.opaque, this.options.opaque);
    if (response.water?.indices.length) chunk.waterMesh = this.buildMesh(chunk, response.water, this.options.water);
    this.place(chunk, 0);
    chunk.hasAnimated = true;

    if (!chunk.readyNotified) {
        chunk.readyNotified = true;
        this.host.chunkReady(chunk.key, chunk.data as ChunkDataResult);
    }
  }

  private buildMesh(chunk: LoadedChunk, data: PackedGeometry, material: ShaderMaterial): Mesh {
    const mesh = terrainMesh(data, material);
    // `place` escreve a matriz direto: recompor a de cada malha, duas vezes por quadro (sombra e
    // cena), era trabalho para nada.
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldAutoUpdate = false;
    if (chunk.hidden) mesh.layers.disable(0);
    // So o terreno opaco projeta sombra, e so onde bate sol: caverna fechada nao entra no mapa.
    if (material === this.options.opaque && data.skyLit) mesh.layers.enable(SHADOW_LAYER);
    this.group.add(mesh);
    return mesh;
  }

  /** Poe as malhas do chunk no lugar, `sink` voxels abaixo dele. */
  private place(chunk: LoadedChunk, sink: number): void {
    const { startX, startY, startZ } = chunk.data;
    for (const mesh of [chunk.opaqueMesh, chunk.waterMesh]) {
      if (!mesh) continue;
      mesh.position.set(startX, startY - sink, startZ);
      mesh.updateMatrix();
      mesh.matrixWorld.copy(mesh.matrix);
    }
  }

  private tickRise(now: number): void {
    for (const chunk of this.rising) {
      const left = Math.max(0, 1 - (now - (chunk.animationStartTime ?? now)) / RISE_SECONDS);
      this.place(chunk, left * left * RISE_HEIGHT);
      if (left === 0) this.rising.delete(chunk);
    }
  }

  private destroyMeshes(chunk: LoadedChunk): void {
    if (chunk.opaqueMesh) {
        chunk.opaqueMesh.geometry.dispose();
        this.group.remove(chunk.opaqueMesh);
        chunk.opaqueMesh = null;
    }
    if (chunk.waterMesh) {
        chunk.waterMesh.geometry.dispose();
        this.group.remove(chunk.waterMesh);
        chunk.waterMesh = null;
    }
  }

  /**
   * Passo de LOD de um chunk, pela distancia ate a camera. Sem aneis configurados, sempre 1.
   */
  private lodStepFor(key: string): number {
    if (this.options.lodRings.length === 0) return 1;
    const player = this.host.playerChunk();
    // Antes do primeiro updateChunks a posicao em chunks ainda e Infinity: resolucao cheia,
    // para nao malhar o spawn em LOD grosso e ter que refazer tudo no quadro seguinte.
    if (!Number.isFinite(player.x)) return 1;
    const [x, y, z] = this.store.decodeKey(key);
    const s = this.chunkSize;
    const dist = Math.hypot(x / s - player.x, y / s - player.y, z / s - player.z);
    for (let i = 0; i < this.options.lodRings.length; i++) {
      if (dist < this.options.lodRings[i]) return 2 ** i;
    }
    return 2 ** this.options.lodRings.length;
  }

  /** Enfileira a malha do chunk e dos seis vizinhos, depois que a luz dele foi costurada. */
  private afterChunkStitched(key: string): void {
    // Attempt to mesh this chunk and its existing neighbors.
    this.checkAndQueueMeshing(key);
    const [sx, sy, sz] = this.store.decodeKey(key);
    const endX = sx + this.chunkSize;
    const endY = sy + this.chunkSize;
    const endZ = sz + this.chunkSize;
    
    for (const k of [
      this.store.chunkKey(sx - this.chunkSize, sy, sz), this.store.chunkKey(endX, sy, sz),
      this.store.chunkKey(sx, sy - this.chunkSize, sz), this.store.chunkKey(sx, endY, sz),
      this.store.chunkKey(sx, sy, sz - this.chunkSize), this.store.chunkKey(sx, sy, endZ),
    ]) {
        this.checkAndQueueMeshing(k);
    }
  }

  private checkAndQueueMeshing(chunkKey: string): void {
    const chunk = this.store.loaded.get(chunkKey);
    if (!chunk || this.rebuildSet.has(chunkKey)) return; // Already queued
    
    // If it hasn't been meshed for the first time yet, wait for anticipated neighbors to avoid double-draws
    if (!chunk.hasAnimated) {
      const [sx, sy, sz] = this.store.decodeKey(chunkKey);
      const endX = sx + this.chunkSize;
      const endY = sy + this.chunkSize;
      const endZ = sz + this.chunkSize;
      
      // Check if any expected neighbor is missing
      for (const nk of [
        this.store.chunkKey(sx - this.chunkSize, sy, sz), this.store.chunkKey(endX, sy, sz),
        this.store.chunkKey(sx, sy - this.chunkSize, sz), this.store.chunkKey(sx, endY, sz),
        this.store.chunkKey(sx, sy, sz - this.chunkSize), this.store.chunkKey(sx, sy, endZ),
      ]) {
        // If the neighbor is within our desired boundaries but hasn't loaded its terrain data yet, we wait.
        if (this.host.isDesired(nk) && !this.store.loaded.has(nk)) {
          return; 
        }
      }
    }
    
    // Either all anticipated neighbors are fully generated! Or the chunk already has a mesh and needs to update borders!
    this.rebuildSet.add(chunkKey);
    this.rebuildQueue.push(chunkKey);
  }

  /** Queues remeshing for already-meshed chunks whose lighting changed. */
  private queueLightRebuilds(): void {
    for (const lightChunk of this.light.dirty) {
      const chunk = lightChunk as LoadedChunk;
      if (!chunk.hasAnimated || this.store.loaded.get(chunk.key) !== chunk) continue;
      if (this.rebuildSet.has(chunk.key)) continue;
      this.rebuildSet.add(chunk.key);
      this.rebuildQueue.push(chunk.key);
    }
    this.light.dirty.clear();
  }

  private getNeighbourBorderBlocks(startX: number, startY: number, startZ: number): ChunkBorders {
    const endX = startX + this.chunkSize;
    const endY = startY + this.chunkSize;
    const endZ = startZ + this.chunkSize;
    
    const nxKey = this.store.chunkKey(startX - this.chunkSize, startY, startZ);
    const pxKey = this.store.chunkKey(endX, startY, startZ);
    const nyKey = this.store.chunkKey(startX, startY - this.chunkSize, startZ);
    const pyKey = this.store.chunkKey(startX, endY, startZ);
    const nzKey = this.store.chunkKey(startX, startY, startZ - this.chunkSize);
    const pzKey = this.store.chunkKey(startX, startY, endZ);
    
    const nx = this.store.loaded.get(nxKey);
    const px = this.store.loaded.get(pxKey);
    const ny = this.store.loaded.get(nyKey);
    const py = this.store.loaded.get(pyKey);
    const nz = this.store.loaded.get(nzKey);
    const pz = this.store.loaded.get(pzKey);
    
    return {
      negX: nx?.borders.posX,
      posX: px?.borders.negX,
      negY: ny?.borders.posY,
      posY: py?.borders.negY,
      negZ: nz?.borders.posZ,
      posZ: pz?.borders.negZ
    };
  }

  /**
   * Water levels of the neighbors' facing layers, so the mesher can cull fluid faces
   * between chunks. Sliced on demand since water levels change every simulation tick.
   */
  private getNeighbourBorderWaterLevels(sx: number, sy: number, sz: number): ChunkWaterBorders {
    const S = this.chunkSize, A = S * S;
    const [nx, px, ny, py, nz, pz] = this.store.neighborChunks(sx, sy, sz);
    const slice = (n: LoadedChunk | null, pick: (a: number, b: number) => number): Uint8Array | undefined => {
      const levels = n?.data.waterLevels;
      if (!levels) return undefined;
      const out = new Uint8Array(A);
      for (let a = 0; a < S; a++) {
        for (let b = 0; b < S; b++) out[a * S + b] = levels[pick(a, b)];
      }
      return out;
    };
    return {
      negX: slice(nx, (y, z) => y * A + z * S + (S - 1)),
      posX: slice(px, (y, z) => y * A + z * S),
      negY: slice(ny, (z, x) => (S - 1) * A + z * S + x),
      posY: slice(py, (z, x) => z * S + x),
      negZ: slice(nz, (y, x) => y * A + (S - 1) * S + x),
      posZ: slice(pz, (y, x) => y * A + x)
    };
  }

  /** Esconde da camera, mas nao da sombra, os chunks que ela nao tem como enxergar. */
  private updateSight(): void {
    this.sightAge++;
    const { position } = this.options.camera;
    const eye = [position.x, position.y, position.z];
    // Dentro da pedra (voando, ou com a cabeca enfiada num bloco) enxerga-se por dentro das faces.
    const buried = blocksSight(this.store.getBlock(Math.floor(eye[0]), Math.floor(eye[1]), Math.floor(eye[2])));

    // O balanco do passo e o quadro entre dois ticks movem o olho um pouco alem daqui.
    const margin = this.options.voxelsPerBlock;
    const min = eye.map(v => Math.floor((v - margin) / this.chunkSize));
    const max = eye.map(v => Math.floor((v + margin) / this.chunkSize));
    const from = buried ? '' : `${min}|${max}`;
    // Carregando, chega chunk em todo tick: seis buscas por segundo bastam para eles.
    if (from === this.sightFrom && !(this.sightDirty && this.sightAge >= 10)) return;
    this.sightFrom = from;
    this.sightDirty = false;
    this.sightAge = 0;

    const chunks = [...this.store.loaded.values()];
    const visible = buried ? null : this.sight.find(chunks.map(({ data, sight }) => ({
      cx: data.startX / this.chunkSize, cy: data.startY / this.chunkSize, cz: data.startZ / this.chunkSize, sight
    })), { min, max });
    chunks.forEach((chunk, i) => {
      const hidden = visible !== null && visible[i] === 0;
      if (chunk.hidden === hidden) return;
      chunk.hidden = hidden;
      for (const mesh of [chunk.opaqueMesh, chunk.waterMesh]) {
        if (hidden) mesh?.layers.disable(0); else mesh?.layers.enable(0);
      }
    });
  }
}
