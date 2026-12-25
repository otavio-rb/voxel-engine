import {
  BufferAttribute, BufferGeometry, Mesh, type Group, type PerspectiveCamera, type ShaderMaterial
} from 'three';
import { blockRegistry } from '../blocks/BlockRegistry';
import type { FrameProfiler } from '../core/FrameProfiler';
import { SHADOW_LAYER } from '../render/ShadowMap';
import type {
  ChunkBorders, ChunkDataResult, ChunkWaterBorders, GeometryData, WorkerResponse, WorldParams
} from '../types';
import type { ChunkRenderer } from './ChunkRenderer';
import type { ChunkStore, LoadedChunk } from './ChunkStore';
import { LightEngine } from './LightEngine';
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
  opaque: ShaderMaterial;
  water: ShaderMaterial;
}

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

  private isDebugMode     = true;  // player starts in debug, no occlusion culling
  private occlusionTick   = 0;
  private occlusionDirty  = false; // set to true whenever mode or chunks change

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
    this.light.unlink(chunk);
    this.staleRebuildChunks.delete(chunk.key);
  }

  public clear(): void {
    for (const chunk of this.store.loaded.values()) this.destroyMeshes(chunk);
    this.epoch++;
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
        let creationTime: number;

        if (!chunk.hasAnimated) {
          // First time this chunk is receiving a mesh: start the rise animation!
          chunk.hasAnimated = true;
          chunk.animationStartTime = now;
          creationTime = now;
        } else if (
          chunk.animationStartTime !== undefined &&
          (now - chunk.animationStartTime) < 1.0
        ) {
          // Still rising (e.g. neighbour border rebuild shortly after spawn):
          // keep original start time so the chunk continues smoothly without popping
          creationTime = chunk.animationStartTime;
        } else {
          // Chunk is already in place and animated; render immediately without rise
          creationTime = now - 10.0;
        }

        const applyStart = performance.now();
        this.applyChunkData(nextRebuild, creationTime);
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

    // 4. Neighbor-solidity occlusion culling (throttled — runs every 15 frames ~250ms @ 60fps)
    this.occlusionTick++;
    if (this.occlusionTick >= 15 || this.occlusionDirty) {
      this.occlusionTick = 0;
      this.occlusionDirty = false;
      this.updateOcclusion();
    }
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

  private applyChunkData(response: WorkerResponse, uTime: number): void {
    const chunk = this.store.loaded.get(response.chunkKey);
    if (!chunk) return;

    // Blocks, borders and light stay as the main thread holds them: the worker's copies are a
    // snapshot from dispatch time and would undo edits made while the job was in flight.
    this.destroyMeshes(chunk);

    if (response.opaque && response.opaque.positions.length > 3) {
        chunk.opaqueMesh = this.buildSingleMesh(response.opaque, uTime, this.options.opaque);
        this.group.add(chunk.opaqueMesh);
    }
    if (response.water && response.water.positions.length > 3) {
        chunk.waterMesh = this.buildSingleMesh(response.water, uTime, this.options.water);
        this.group.add(chunk.waterMesh);
    }
    chunk.hasAnimated = true;

    if (!chunk.readyNotified) {
        chunk.readyNotified = true;
        this.host.chunkReady(chunk.key, chunk.data as ChunkDataResult);
    }
  }

  private buildSingleMesh(data: GeometryData, creationTime: number, material: ShaderMaterial): Mesh {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position',     new BufferAttribute(data.positions, 3));
    geometry.setAttribute('normal',       new BufferAttribute(data.normals,   3));
    geometry.setAttribute('color',        new BufferAttribute(data.colors,    3));
    geometry.setAttribute('ao',           new BufferAttribute(data.ao,        1));
    geometry.setAttribute('light',        new BufferAttribute(data.light,     2));
    geometry.setAttribute('uv',           new BufferAttribute(data.uvs,       2));

    data.creationTime.fill(creationTime);
    geometry.setAttribute('creationTime', new BufferAttribute(data.creationTime, 1));

    geometry.setIndex(new BufferAttribute(data.vertices, 1));

    // Compute bounding sphere immediately so Three.js frustum culling
    // works without lazy per-frame computation on the main thread.
    geometry.computeBoundingSphere();
    if (geometry.boundingSphere) {
      // Expand bounding sphere so frustum culling does not clip the chunk while it rises from below
      geometry.boundingSphere.radius += 30.0 * this.options.voxelsPerBlock;
    }

    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = true;
    // O vertice ja esta em coordenada de mundo e a malha nunca se move: recompor a matriz de
    // cada uma, duas vezes por quadro (sombra e cena), era trabalho para nada.
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldAutoUpdate = false;
    // So o terreno opaco projeta sombra. A agua e transparente e o ceu cobriria tudo.
    if (material === this.options.opaque) mesh.layers.enable(SHADOW_LAYER);
    return mesh;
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

  /** Called by Player when switching between debug/survival modes. */
  public setDebugMode(debug: boolean): void {
    this.isDebugMode = debug;
    if (debug) {
      // Immediately reveal all chunks when entering debug mode
      for (const chunk of this.store.loaded.values()) {
        if (chunk.opaqueMesh) chunk.opaqueMesh.visible = true;
        if (chunk.waterMesh)  chunk.waterMesh.visible  = true;
      }
    } else {
      // Force immediate occlusion pass when switching to survival
      this.occlusionDirty = true;
    }
  }

  /** Returns true if every block in a border slice is opaque solid. */
  private isBorderSolid(border: Int16Array | undefined): boolean {
    if (!border) return false; // neighbour not loaded = unknown, treat as open
    for (let i = 0; i < border.length; i++) {
      if (!blockRegistry.isOpaque(border[i])) return false;
    }
    return true;
  }

  /**
   * A chunk is "enclosed" when ALL 6 neighbouring chunks have a fully solid
   * face pressed against it — meaning no light (or player view) can enter.
   *
   * The key fix: we must look at the NEIGHBOUR's border slice that faces THIS
   * chunk, not this chunk's own borders.
   *   - negX neighbour's posX face seals our left side
   *   - posX neighbour's negX face seals our right side
   *   - etc.
   */
  private isChunkEnclosed(chunk: LoadedChunk): boolean {
    const { startX, startY, startZ } = chunk.data;
    const s = this.chunkSize;

    const nxChunk = this.store.loaded.get(this.store.chunkKey(startX - s, startY, startZ));
    const pxChunk = this.store.loaded.get(this.store.chunkKey(startX + s, startY, startZ));
    const nyChunk = this.store.loaded.get(this.store.chunkKey(startX, startY - s, startZ));
    const pyChunk = this.store.loaded.get(this.store.chunkKey(startX, startY + s, startZ));
    const nzChunk = this.store.loaded.get(this.store.chunkKey(startX, startY, startZ - s));
    const pzChunk = this.store.loaded.get(this.store.chunkKey(startX, startY, startZ + s));

    // Each neighbour's face that touches this chunk must be fully solid.
    // If a neighbour is not loaded we cannot confirm the seal → not enclosed.
    return (
      this.isBorderSolid(nxChunk?.borders.posX) &&
      this.isBorderSolid(pxChunk?.borders.negX) &&
      this.isBorderSolid(nyChunk?.borders.posY) &&
      this.isBorderSolid(pyChunk?.borders.negY) &&
      this.isBorderSolid(nzChunk?.borders.posZ) &&
      this.isBorderSolid(pzChunk?.borders.negZ)
    );
  }

  /**
   * Hides meshes of fully-enclosed chunks.
   * Skipped entirely in debug mode (player can fly through solid walls).
   * The chunk the camera is currently inside is always kept visible.
   */
  private updateOcclusion(): void {
    if (this.isDebugMode) return;

    const camX = this.options.camera.position.x;
    const camY = this.options.camera.position.y;
    const camZ = this.options.camera.position.z;

    for (const chunk of this.store.loaded.values()) {
      if (!chunk.opaqueMesh && !chunk.waterMesh) continue;

      let visible = true;

      if (this.isChunkEnclosed(chunk)) {
        const { startX, endX, startY, endY, startZ, endZ } = chunk.data;
        const s = this.chunkSize;
        // Keep visible if camera is inside OR directly adjacent (within 1 chunk margin)
        // so looking down holes or caves never causes chunks underneath to be invisible
        const cameraNear =
          camX >= (startX - s) && camX < (endX + s) &&
          camY >= (startY - s) && camY < (endY + s) &&
          camZ >= (startZ - s) && camZ < (endZ + s);
        visible = cameraNear;
      }

      if (chunk.opaqueMesh) chunk.opaqueMesh.visible = visible;
      if (chunk.waterMesh)  chunk.waterMesh.visible  = visible;
    }
  }
}
