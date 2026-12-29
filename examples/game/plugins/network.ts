import type { EnginePlugin, FixedUpdateEvent, VoxelEditEvent } from '@voxel/engine/worker';
import NetworkClient from '../network/NetworkClient';
import { WORLD_REGENERATED, type WorldRegeneratedEvent } from '../../shared/plugins/dimensions';

/** Multiplayer sync over WebSocket (`/ws`), connected when the game starts. */
export const networkPlugin: EnginePlugin = {
  name: 'network',
  setup(ctx) {
    if (!ctx.player) return;
    const networkClient = new NetworkClient(ctx.world, ctx.player);
    networkClient.onWorldInit = (config) => ctx.emitToMain('world_init', config);
    networkClient.onWorldRegen = (config) => ctx.emitToMain('world_regen', config);

    ctx.on('start', () => {
      const protocol = self.location.protocol === 'https:' ? 'wss:' : 'ws:';
      networkClient.connect(`${protocol}//${self.location.host}/ws`);
    });

    ctx.on<FixedUpdateEvent>('fixedUpdate', ({ deltaMs }) => {
      networkClient.update(performance.now(), deltaMs);
    });

    ctx.on<VoxelEditEvent>('voxel:edit', ({ action, position: p, material }) => {
      if (action === 'remove') networkClient.broadcastBlockBreak(p.x, p.y, p.z);
      else networkClient.broadcastBlockPlace(p.x, p.y, p.z, material);
    });

    ctx.on<WorldRegeneratedEvent>(WORLD_REGENERATED, ({ type }) => {
      networkClient.broadcastWorldConfig({ type });
    });
  }
};
