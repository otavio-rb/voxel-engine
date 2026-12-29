import { raycastVoxel, type EnginePlugin } from '@voxel/engine/worker';
import { Vector3 } from 'three';
import type { VolumeMessage } from './content';
import { parsePointCloud, sampleSurvey } from './pointCloud';
import { CHUNK, WORLD_CHUNKS_Y, type ColorMode } from './settings';
import { toWorld, voxelize, type VoxelizeStats, type VoxelVolume } from './voxelVolume';

export interface LoadRequest {
  /** Conteudo do arquivo, ou `null` para o levantamento ficticio. */
  buffer: ArrayBuffer | null;
  cell: number;
}

export interface LoadedEvent extends VoxelizeStats {
  size: readonly [number, number, number];
  cell: number;
  ms: number;
}

export interface MeasureEvent {
  east: number;
  north: number;
  altitude: number;
  /** Distancia em metros ate o ponto anterior, se havia um. */
  distance: number | null;
}

/** Ate onde o clique alcanca, em voxels. */
const MEASURE_REACH = 600;
/** Ate onde o voxel na mira ganha contorno. */
const OUTLINE_REACH = 8;

export const lidarPlugin = (chunkWorkers: readonly Worker[]): EnginePlugin => ({
  name: 'lidar',
  setup(ctx) {
    let volume: VoxelVolume | null = null;
    let color: ColorMode = 'height';
    let last: MeasureEvent | null = null;

    /** Entrega o volume aos chunk workers e refaz o mundo. As mensagens chegam em ordem. */
    const publish = () => {
      if (!volume) return;
      const message: VolumeMessage = { type: 'lidar:volume', volume, color };
      for (const worker of chunkWorkers) worker.postMessage(message);
      ctx.world.reset();
    };

    ctx.onMessage<LoadRequest>('lidar:load', ({ buffer, cell }) => {
      try {
        const started = performance.now();
        const cloud = buffer ? parsePointCloud(buffer) : sampleSurvey();
        const result = voxelize(cloud, cell, WORLD_CHUNKS_Y * CHUNK);
        volume = result.volume;
        last = null;
        publish();

        const [width, height, depth] = volume.geo.size;
        ctx.player?.teleport(width / 2, height + 25, depth * 0.8, 0, -0.45);
        ctx.emitToMain<LoadedEvent>('lidar:loaded', {
          ...result.stats, size: volume.geo.size, cell, ms: performance.now() - started
        });
      } catch (err) {
        ctx.emitToMain('lidar:error', { message: err instanceof Error ? err.message : String(err) });
      }
    });

    ctx.onMessage<ColorMode>('lidar:color', (mode) => {
      color = mode;
      publish();
    });

    const direction = new Vector3();
    const aim = (reach: number) => raycastVoxel(ctx.world, ctx.camera.position, ctx.camera.getWorldDirection(direction), reach);

    ctx.on<number>('mousedown', (button) => {
      const hit = volume && button === 0 ? aim(MEASURE_REACH) : null;
      if (!volume || !hit) return;

      const at = toWorld(volume.geo, hit.blockPos.x, hit.blockPos.y, hit.blockPos.z);
      const distance = last && Math.hypot(at.east - last.east, at.north - last.north, at.altitude - last.altitude);
      last = { ...at, distance };
      ctx.emitToMain<MeasureEvent>('lidar:measure', last);
    });

    let locked = false;
    ctx.on<boolean>('lock', (isLocked) => {
      locked = isLocked;
      if (!locked) ctx.world.clearBlockOutline();
    });
    ctx.on('render', () => {
      if (!locked) return;
      const hit = aim(OUTLINE_REACH);
      if (hit) ctx.world.setBlockOutline(hit.blockPos.x, hit.blockPos.y, hit.blockPos.z, false);
      else ctx.world.clearBlockOutline();
    });
  }
});
