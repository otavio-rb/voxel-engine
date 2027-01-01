import { Vector3 } from 'three';
import { AIR, SWAY_GRASS, SWAY_PLANT, blockRegistry } from '../blocks/BlockRegistry';
import type FluidCellularAutomata from '../physics/FluidCellularAutomata';
import WaterSimulator, { type WorldWaterAccess } from '../physics/WaterSimulator';
import type { ChunkDataResult } from '../types';
import type { ChunkRenderer } from './ChunkRenderer';
import type { ChunkStore, LoadedChunk } from './ChunkStore';
import type { FluidMode } from './ProceduralWorld';
import type { VolumeFluids } from './VolumeFluids';

/** Como `editSphere` trata cada voxel da esfera. */
export type SphereEditMode = 'destroy' | 'fill' | 'paint';

export interface EditorHost {
  readonly fluidCA: FluidCellularAutomata;
  readonly volumeFluids: VolumeFluids | null;
  readonly fluidMode: FluidMode;
  readonly chunkYMin: number;
  readonly chunkYMax: number;
  /** Chamado a cada voxel gravado, com o que havia antes. A fisica de corpos soltos escuta aqui. */
  readonly onVoxelEdit?: VoxelEditListener | null;
}

export type VoxelEditListener = (x: number, y: number, z: number, was: number, now: number) => void;

/**
 * Toda escrita de voxel depois da geracao: um bloco, uma esfera, um passe de fluido. Grava pelo
 * `ChunkStore`, avisa quem desenha e acorda os fluidos em volta.
 */
export class WorldEditor {
  private readonly chunkSize: number;
  /** Chunks com agua a simular no modo escalar. */
  private readonly activeWaterChunks = new Set<string>();

  constructor(
    private readonly store: ChunkStore,
    private readonly renderer: ChunkRenderer,
    private readonly host: EditorHost
  ) {
    this.chunkSize = store.chunkSize;
  }

  public clear(): void {
    this.activeWaterChunks.clear();
  }

  public setBlockAt(bx: number, by: number, bz: number, blockType: number): void {
    const key = this.store.keyForBlock(bx, by, bz);
    const chunk = this.store.loaded.get(key);
    if (!chunk) return;

    const lx = bx - chunk.data.startX;
    const ly = by - chunk.data.startY;
    const lz = bz - chunk.data.startZ;
    const s = this.chunkSize;

    chunk.hasAnimated = true;
    chunk.animationStartTime = -10.0;

    const oldType = this.store.getBlock(bx, by, bz);
    // As fatias de borda mudam junto: os rebuilds vizinhos, despachados abaixo, leem delas.
    const idx = this.store.write(chunk, lx, ly, lz, blockType, blockRegistry.isFluid(blockType) ? 255 : 0);

    // Se colocou fluido ou removeu bloco adjacente a fluido, acorda chunks para simulação
    if (blockRegistry.isFluid(blockType)) {
      this.activeWaterChunks.add(key);
      if (lx === 0)     this.activeWaterChunks.add(this.store.chunkKey(bx - 1, by, bz));
      if (lx === s - 1) this.activeWaterChunks.add(this.store.chunkKey(bx + 1, by, bz));
      if (ly === 0)     this.activeWaterChunks.add(this.store.chunkKey(bx, by - 1, bz));
      if (ly === s - 1) this.activeWaterChunks.add(this.store.chunkKey(bx, by + 1, bz));
      if (lz === 0)     this.activeWaterChunks.add(this.store.chunkKey(bx, by, bz - 1));
      if (lz === s - 1) this.activeWaterChunks.add(this.store.chunkKey(bx, by, bz + 1));
    } else if (!blockRegistry.isSolid(blockType)) {
      const neighbors = [
        [bx + 1, by, bz], [bx - 1, by, bz],
        [bx, by + 1, bz], [bx, by - 1, bz],
        [bx, by, bz + 1], [bx, by, bz - 1]
      ];
      for (const [nx, ny, nz] of neighbors) {
        if (blockRegistry.isFluid(this.store.getBlock(nx, ny, nz))) {
          this.activeWaterChunks.add(this.store.keyForBlock(nx, ny, nz));
          this.activeWaterChunks.add(key);
          break;
        }
      }
    }

    this.voxelWritten(chunk, idx, lx, ly, lz, oldType);
    this.renderer.editsDone();

    if (this.host.fluidMode === 'cellular_automata') {
      if (this.host.fluidCA.isSpring(oldType)) {
        this.host.fluidCA.removeSpring(bx, by, bz);
      }
      if (this.host.fluidCA.isSpring(blockType)) {
        this.host.fluidCA.addSpring(bx, by, bz);
      }
      if (blockRegistry.isFluid(blockType)) {
        this.host.fluidCA.wakeVoxel(bx, by, bz);
      } else {
        this.host.fluidCA.wakeNeighbors(bx, by, bz);
      }
    }

    this.renderer.rebuild(chunk);
    this.rebuildAdjacentChunks(bx, by, bz, chunk);
  }

  /**
   * Fast block update for batch simulation passes (such as Cellular Automata).
   * Materializes the chunk if shared, updates voxels, updates borders, and records
   * the dirty chunk keys without triggering immediate expensive mesh/texture rebuilds.
   */
  public setBlockFast(
    bx: number,
    by: number,
    bz: number,
    type: number,
    dirtyKeys?: Set<string>,
    borderAdjKeys?: Set<string>
  ): boolean {
    const key = this.store.keyForBlock(bx, by, bz);
    const chunk = this.store.loaded.get(key);
    if (!chunk) return false;

    const s = this.chunkSize;
    const lx = bx - chunk.data.startX;
    const ly = by - chunk.data.startY;
    const lz = bz - chunk.data.startZ;
    if (lx < 0 || lx >= s || ly < 0 || ly >= s || lz < 0 || lz >= s) return false;

    const was = chunk.data.blocks[(ly * s + lz) * s + lx];
    const idx = this.store.write(chunk, lx, ly, lz, type, blockRegistry.isFluid(type) ? 255 : 0);
    this.voxelWritten(chunk, idx, lx, ly, lz, was);
    if (borderAdjKeys) this.addBorderNeighbours(chunk, lx, ly, lz, borderAdjKeys);
    dirtyKeys?.add(key);
    return true;
  }

  /**
   * Rebuild all chunks modified by batch simulation in a single coordinated pass.
   */
  public flushDirtyChunks(dirtyKeys: Set<string>, borderAdjKeys?: Set<string>): void {
    for (const key of dirtyKeys) {
      const chunk = this.store.loaded.get(key);
      if (chunk) this.renderer.rebuild(chunk);
    }
    if (borderAdjKeys) {
      for (const adjKey of borderAdjKeys) {
        if (!dirtyKeys.has(adjKey)) {
          const adjChunk = this.store.loaded.get(adjKey);
          if (adjChunk) this.renderer.rebuild(adjChunk);
        }
      }
    }
  }

  /**
   * Edita uma esfera de voxels em uma passada.
   *
   * E o caminho certo para qualquer ferramenta de volume (explosao, pincel de escultura):
   * agrupa as escritas por chunk, atualiza as fatias de fronteira afetadas e dispara um
   * unico rebuild por chunk no fim, em vez de um rebuild por voxel. Num mundo de
   * minivoxels isso e a diferenca entre um clique e um travamento: uma esfera de raio 4
   * toca ~268 voxels, e de raio 6 toca ~905.
   *
   * Retorna o que foi alterado, com o tipo que estava ali antes.
   */
  public editSphere(
    center: { x: number; y: number; z: number },
    radius: number,
    mode: SphereEditMode = 'destroy',
    blockType: number = AIR
  ): Array<{ pos: Vector3; blockType: number }> {
    const changed: Array<{ pos: Vector3; blockType: number }> = [];
    const newType = mode === 'destroy' ? AIR : blockType;

    const minX = Math.floor(center.x - radius);
    const maxX = Math.ceil(center.x + radius);
    // Limites verticais do mundo configurado: fixa-los em voxels, como antes, cortava
    // qualquer mundo com outra escala de voxel bem no meio do terreno.
    const minY = Math.max(this.host.chunkYMin * this.chunkSize, Math.floor(center.y - radius));
    const maxY = Math.min((this.host.chunkYMax + 1) * this.chunkSize - 1, Math.ceil(center.y + radius));
    const minZ = Math.floor(center.z - radius);
    const maxZ = Math.ceil(center.z + radius);

    const rSq = radius * radius;
    const modifiedChunks = new Map<string, LoadedChunk>();
    const adjacentKeys = new Set<string>();
    const s = this.chunkSize;
    const newIsFluid = blockRegistry.isFluid(newType);

    for (let x = minX; x <= maxX; x++) {
      const dx = (x + 0.5) - center.x;
      const dxSq = dx * dx;
      for (let z = minZ; z <= maxZ; z++) {
        const dz = (z + 0.5) - center.z;
        const dzSq = dz * dz;
        if (dxSq + dzSq > rSq) continue;

        for (let y = minY; y <= maxY; y++) {
          const dy = (y + 0.5) - center.y;
          if (dxSq + dy * dy + dzSq > rSq) continue;

          const key = this.store.keyForBlock(x, y, z);
          let chunk = modifiedChunks.get(key);
          if (!chunk) {
            chunk = this.store.loaded.get(key);
            if (chunk) {
              modifiedChunks.set(key, chunk);
            }
          }
          if (!chunk) continue;

          const lx = x - chunk.data.startX;
          const ly = y - chunk.data.startY;
          const lz = z - chunk.data.startZ;
          const idx = ly * s * s + lz * s + lx;
          const currentType = chunk.data.blocks[idx];

          // 'destroy' remove solidos e plantas; 'fill' ocupa vazio e capim; 'paint' so troca material
          // de quem ja existe. Assim o pincel nunca empareda o jogador por acidente nem
          // apaga o relevo quando a intencao era repintar.
          const applies =
            mode === 'destroy' ? blockRegistry.isSolid(currentType) || blockRegistry.getSway(currentType) !== 0
            : mode === 'fill'  ? currentType < 0 || blockRegistry.getSway(currentType) === SWAY_GRASS
            : currentType >= 0 && currentType !== newType;
          if (!applies) continue;

          this.store.write(chunk, lx, ly, lz, newType, newIsFluid ? 255 : 0);
          this.voxelWritten(chunk, idx, lx, ly, lz, currentType);
          changed.push({ pos: new Vector3(x, y, z), blockType: currentType });

          this.addBorderNeighbours(chunk, lx, ly, lz, adjacentKeys);
        }
      }
    }

    if (mode === 'destroy') this.dropPlants(changed, modifiedChunks);
    this.renderer.editsDone();

    // Notifica o simulador de fluidos para acordar os voxels colocados ou perturbados
    if (this.host.fluidMode === 'cellular_automata') {
      const isSpringNew = this.host.fluidCA.isSpring(newType);
      for (const c of changed) {
        if (this.host.fluidCA.isSpring(c.blockType)) {
          this.host.fluidCA.removeSpring(c.pos.x, c.pos.y, c.pos.z);
        }
        if (isSpringNew) {
          this.host.fluidCA.addSpring(c.pos.x, c.pos.y, c.pos.z);
        }
        if (newIsFluid) {
          this.host.fluidCA.wakeVoxel(c.pos.x, c.pos.y, c.pos.z);
        } else {
          this.host.fluidCA.wakeNeighbors(c.pos.x, c.pos.y, c.pos.z);
        }
      }
    }

    // Rebuild em lote de todos os chunks afetados
    for (const chunk of modifiedChunks.values()) {
      this.renderer.rebuild(chunk);
    }
    for (const adjKey of adjacentKeys) {
      if (!modifiedChunks.has(adjKey)) {
        const adj = this.store.loaded.get(adjKey);
        if (adj) this.renderer.rebuild(adj);
      }
    }

    return changed;
  }

  /**
   * Tira do mundo uma lista de voxels `x, y, z` em uma passada, de qualquer forma, com as plantas que estavam em
   * cima deles. Como em `editSphere`, cada chunk e refeito uma vez so.
   */
  public clearVoxels(cells: ArrayLike<number>): void {
    const modified = new Map<string, LoadedChunk>(), adjacent = new Set<string>(), s = this.chunkSize;
    const plants: Array<{ pos: Vector3; blockType: number }> = [];
    let chunk: LoadedChunk | undefined;
    for (let i = 0; i < cells.length; i += 3) {
      const x = cells[i], y = cells[i + 1], z = cells[i + 2];
      let lx = 0, ly = 0, lz = 0;
      const locate = () => {
        if (!chunk) return false;
        lx = x - chunk.data.startX; ly = y - chunk.data.startY; lz = z - chunk.data.startZ;
        return lx >= 0 && lx < s && ly >= 0 && ly < s && lz >= 0 && lz < s;
      };
      if (!locate()) {
        chunk = this.store.loaded.get(this.store.keyForBlock(x, y, z));
        if (!chunk) continue;
        modified.set(chunk.key, chunk);
        locate();
      }
      const was = chunk!.data.blocks[(ly * s + lz) * s + lx];
      if (was === AIR) continue;
      this.voxelWritten(chunk!, this.store.write(chunk!, lx, ly, lz, AIR, 0), lx, ly, lz, was);
      this.addBorderNeighbours(chunk!, lx, ly, lz, adjacent);
      const sway = blockRegistry.getSway(this.store.getBlock(x, y + 1, z));
      if (sway === SWAY_GRASS || sway === SWAY_PLANT) plants.push({ pos: new Vector3(x, y, z), blockType: was });
      if (this.host.fluidMode === 'cellular_automata') this.host.fluidCA.wakeNeighbors(x, y, z);
    }
    this.dropPlants(plants, modified);
    this.renderer.editsDone();
    for (const changed of modified.values()) this.renderer.rebuild(changed);
    for (const key of adjacent) {
      const other = modified.has(key) ? undefined : this.store.loaded.get(key);
      if (other) this.renderer.rebuild(other);
    }
  }

  /** Tira o capim e as plantas que ficaram no ar em cima do que foi quebrado. */
  private dropPlants(changed: Array<{ pos: Vector3; blockType: number }>, modified: Map<string, LoadedChunk>): void {
    const s = this.chunkSize;
    for (let i = 0; i < changed.length; i++) {
      const { x, y, z } = changed[i].pos, above = this.store.getBlock(x, y + 1, z);
      const sway = blockRegistry.getSway(above);
      if (sway !== SWAY_GRASS && sway !== SWAY_PLANT) continue;
      const key = this.store.keyForBlock(x, y + 1, z), chunk = this.store.loaded.get(key);
      if (!chunk) continue;
      modified.set(key, chunk);
      const lx = x - chunk.data.startX, ly = y + 1 - chunk.data.startY, lz = z - chunk.data.startZ;
      this.voxelWritten(chunk, this.store.write(chunk, lx, ly, lz, AIR, 0), lx, ly, lz, above);
      // Entra na lista, e a volta seguinte olha o que havia em cima dele.
      changed.push({ pos: new Vector3(x, y + 1, z), blockType: above });
    }
  }

  public setBlockAndWaterAt(bx: number, by: number, bz: number, type: number, level: number): void {
    const key = this.store.keyForBlock(bx, by, bz);
    const chunk = this.store.loaded.get(key);
    if (!chunk) return;
    const lx = bx - chunk.data.startX;
    const ly = by - chunk.data.startY;
    const lz = bz - chunk.data.startZ;
    const was = this.store.getBlock(bx, by, bz);
    const idx = this.store.write(chunk, lx, ly, lz, type, level);
    this.voxelWritten(chunk, idx, lx, ly, lz, was); // a luz e refeita em lote no proximo tick
    this.activeWaterChunks.add(key);
  }

  public tickWaterPhysics(): void {
    if (this.activeWaterChunks.size === 0) return;

    const waterAccess: WorldWaterAccess = {
      getBlock: (wx, wy, wz) => this.store.getBlock(wx, wy, wz),
      getWaterLevel: (wx, wy, wz) => this.store.getWaterLevel(wx, wy, wz),
      setBlockAndWater: (wx, wy, wz, type, level) => this.setBlockAndWaterAt(wx, wy, wz, type, level)
    };

    const chunksToProcess = Array.from(this.activeWaterChunks);

    for (const key of chunksToProcess) {
      const chunk = this.store.loaded.get(key);
      if (!chunk) {
        this.activeWaterChunks.delete(key);
        continue;
      }

      // stepChunk guarda waterLevels numa variavel local e escreve nela: materializar
      // depois da chamada seria tarde.
      this.store.materializeBlocks(chunk);
      this.store.materializeWater(chunk);
      const result = WaterSimulator.stepChunk(chunk.data as ChunkDataResult, this.chunkSize, waterAccess);

      if (result.hasChanged) {
        this.renderer.chunkRewritten(chunk);
        this.renderer.rebuild(chunk);

        const [sx, sy, sz] = this.store.decodeKey(key);
        const s = this.chunkSize;
        if (result.touchedBorders.negX) {
          const adjKey = this.store.chunkKey(sx - s, sy, sz);
          this.activeWaterChunks.add(adjKey);
          const adj = this.store.loaded.get(adjKey);
          if (adj) this.renderer.rebuild(adj);
        }
        if (result.touchedBorders.posX) {
          const adjKey = this.store.chunkKey(sx + s, sy, sz);
          this.activeWaterChunks.add(adjKey);
          const adj = this.store.loaded.get(adjKey);
          if (adj) this.renderer.rebuild(adj);
        }
        if (result.touchedBorders.negY) {
          const adjKey = this.store.chunkKey(sx, sy - s, sz);
          this.activeWaterChunks.add(adjKey);
          const adj = this.store.loaded.get(adjKey);
          if (adj) this.renderer.rebuild(adj);
        }
        if (result.touchedBorders.posY) {
          const adjKey = this.store.chunkKey(sx, sy + s, sz);
          this.activeWaterChunks.add(adjKey);
          const adj = this.store.loaded.get(adjKey);
          if (adj) this.renderer.rebuild(adj);
        }
        if (result.touchedBorders.negZ) {
          const adjKey = this.store.chunkKey(sx, sy, sz - s);
          this.activeWaterChunks.add(adjKey);
          const adj = this.store.loaded.get(adjKey);
          if (adj) this.renderer.rebuild(adj);
        }
        if (result.touchedBorders.posZ) {
          const adjKey = this.store.chunkKey(sx, sy, sz + s);
          this.activeWaterChunks.add(adjKey);
          const adj = this.store.loaded.get(adjKey);
          if (adj) this.renderer.rebuild(adj);
        }
      } else {
        this.activeWaterChunks.delete(key);
      }
    }
  }

  private rebuildAdjacentChunks(bx: number, by: number, bz: number, { data }: LoadedChunk): void {
    const offsets: Array<[number, number, number]> = [];
    if (bx === data.startX) offsets.push([-this.chunkSize, 0, 0]);
    if (bx === data.endX - 1) offsets.push([this.chunkSize, 0, 0]);
    if (by === data.startY) offsets.push([0, -this.chunkSize, 0]);
    if (by === data.endY - 1) offsets.push([0, this.chunkSize, 0]);
    if (bz === data.startZ) offsets.push([0, 0, -this.chunkSize]);
    if (bz === data.endZ - 1) offsets.push([0, 0, this.chunkSize]);
    for (const [dx, dy, dz] of offsets) {
      const adjKey = this.store.keyForBlock(bx + dx, by + dy, bz + dz);
      const adjChunk = this.store.loaded.get(adjKey);
      if (adjChunk) this.renderer.rebuild(adjChunk);
    }
  }

  /** Avisa quem precisa saber de um voxel recem-gravado: o desenho e a simulacao por volume. */
  private voxelWritten(chunk: LoadedChunk, index: number, lx: number, ly: number, lz: number, was: number): void {
    this.renderer.voxelChanged(chunk, index, lx, ly, lz);
    const { startX, startY, startZ } = chunk.data;
    this.host.onVoxelEdit?.(startX + lx, startY + ly, startZ + lz, was, chunk.data.blocks[index]);
    if (this.host.fluidMode !== 'volume') return;
    this.host.volumeFluids?.voxelEdited(startX + lx, startY + ly, startZ + lz);
  }

  /** Chaves dos chunks que encostam neste voxel, quando ele esta na borda do seu. */
  private addBorderNeighbours(chunk: LoadedChunk, lx: number, ly: number, lz: number, out: Set<string>): void {
    const { startX, startY, startZ } = chunk.data;
    const s = this.chunkSize;
    const b = chunk.borders;
    if (lx === 0     && b.negX) out.add(this.store.chunkKey(startX - s, startY, startZ));
    if (lx === s - 1 && b.posX) out.add(this.store.chunkKey(startX + s, startY, startZ));
    if (ly === 0     && b.negY) out.add(this.store.chunkKey(startX, startY - s, startZ));
    if (ly === s - 1 && b.posY) out.add(this.store.chunkKey(startX, startY + s, startZ));
    if (lz === 0     && b.negZ) out.add(this.store.chunkKey(startX, startY, startZ - s));
    if (lz === s - 1 && b.posZ) out.add(this.store.chunkKey(startX, startY, startZ + s));
  }
}
