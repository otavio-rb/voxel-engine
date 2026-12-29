/**
 * Engine worker da documentação.
 *
 * Diferente do worker de um jogo, este não decide a configuração do mundo em tempo de
 * build: ele espera a mensagem `docs:boot` (enviada pela página ANTES de `VoxelEngine`
 * ser construído, e portanto antes do `init`) e só então chama `runEngineWorker`. É isso
 * que permite ao exemplo da página ser editado e reexecutado com outras opções.
 *
 * Ele também instala um plugin-ponte: o código de plugin que o leitor escreve na página
 * chega por mensagem e é avaliado AQUI DENTRO, com o `EngineContext` real em mãos.
 */
import * as THREE from 'three';
import { runEngineWorker, type EngineContext, type EnginePlugin } from '../../../engine/runtime/EngineRuntime';
import { VoxelTool } from '../../../engine/world/VoxelTool';
import { registerDocsContent } from '../content';
import { DOCS_BLOCKS } from '../content';

interface BootPayload {
  world?: Record<string, unknown>;
  spawnPoint?: { x: number; y: number; z: number };
  materials?: number[];
  targetTps?: number;
  playerScale?: number;
  player?: false;
}

let booted = false;

/** Ponte de plugin: executa o código do leitor com o ctx real e devolve logs à página. */
const docsBridge: EnginePlugin = {
  name: 'docs-bridge',

  setup(ctx: EngineContext) {
    const disposers: Array<() => void> = [];

    ctx.onMessage<{ code: string }>('docs:plugin', (data) => {
      // Cada execução desfaz a anterior: o leitor reexecuta o exemplo à vontade.
      while (disposers.length) {
        try {
          disposers.pop()!();
        } catch (err) {
          console.warn('[docs-bridge] limpeza falhou', err);
        }
      }

      const log = (...args: unknown[]) =>
        ctx.emitToMain('docs:log', args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '));

      // `on` devolve unsubscribe; guardamos para a próxima execução limpar tudo.
      const on = (event: string, cb: (payload: unknown) => void) => {
        const off = ctx.on(event, cb);
        disposers.push(off);
        return off;
      };

      try {
        // eslint-disable-next-line no-new-func
        const fn = new Function('ctx', 'on', 'print', 'BLOCKS', 'THREE', `"use strict";\n${data.code}`);
        fn(ctx, on, log, DOCS_BLOCKS, THREE);
        ctx.emitToMain('docs:ready', '');
      } catch (err) {
        ctx.emitToMain('docs:error', String((err as Error)?.stack ?? err));
      }
    });

    // Sem os efeitos de tela, o material do terreno continua ligado: ele da volume aos blocos.
    ctx.world.setTime('1');
    ctx.on('shaders', (enabled) => {
      if (!enabled) ctx.world.toggleShaders(true);
    });

    ctx.emitToMain('docs:ready', '');
  }
};

/** Quebra e coloca, com as teclas 1 a 9 trocando o material. */
const docsTool = (materials: number[] = [DOCS_BLOCKS.grass, DOCS_BLOCKS.stone, DOCS_BLOCKS.sand, DOCS_BLOCKS.glass, DOCS_BLOCKS.glowstone, DOCS_BLOCKS.water]): EnginePlugin => ({
  name: 'docs-tool',
  setup(ctx) {
    const tool = new VoxelTool(ctx, { material: materials[0] }).listen(ctx);
    ctx.on<string>('keydown', (key) => { tool.material = materials[Number(key) - 1] ?? tool.material; });
  }
});

self.addEventListener('error', (event: ErrorEvent) => {
  self.postMessage({ type: 'fatal_error', payload: { message: event.message, stack: event.error?.stack } });
});

self.onmessage = (e: MessageEvent) => {
  if (booted || e.data?.type !== 'docs:boot') return;
  booted = true;

  const payload = (e.data.payload ?? {}) as BootPayload;

  runEngineWorker({
    setup: registerDocsContent,
    createChunkWorker: () => new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module' }),
    plugins: [
      docsTool(payload.materials),
      docsBridge
    ],
    world: {
      chunkSize: 16,
      renderDistance: 4,
      verticalRenderDistance: 1,
      chunkYRange: [0, 1],
      surfacePinRange: [0, 0],
      fluidSimulation: 'none',
      initialDimension: 'docs-estudio',
      ...(payload.world ?? {})
    } as never,
    spawnPoint: payload.spawnPoint ?? { x: 0, y: 48, z: 0 },
    targetTps: payload.targetTps ?? 60,
    playerScale: payload.playerScale ?? 1,
    player: payload.player
  });
};
