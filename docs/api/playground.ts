/**
 * O playground de uma pagina: editor, palco (canvas) e console. O codigo do exemplo e compilado
 * com `new Function` e recebe os modulos reais de `engine/` como parametros, mais os sandboxes
 * de `sandbox.ts`. Usado pela referencia de API e pelas paginas de `docs/site/`.
 */
import { parseLas } from '../../examples/lidar/pointCloud';
import * as THREE from 'three';

import { EventEmitter } from '../../engine/core/EventEmitter';
import { GameLoop } from '../../engine/core/GameLoop';
import { FrameProfiler } from '../../engine/core/FrameProfiler';
import { AIR, blockRegistry } from '../../engine/blocks/BlockRegistry';
import { CommandRegistry } from '../../engine/runtime/CommandRegistry';
import ChunkData from '../../engine/chunk/ChunkData';
import ChunkGeometry from '../../engine/chunk/ChunkGeometry';
import { worldGeneratorRegistry } from '../../engine/world/WorldGeneratorRegistry';
import { dimensionRegistry } from '../../engine/dimension/DimensionRegistry';
import { DEFAULT_DIMENSION } from '../../engine/dimension/Dimension';
import { KinematicBody } from '../../engine/physics/AABBPhysics';
import { pointAhead, raycastFromCamera, raycastVoxel } from '../../engine/physics/VoxelRaycaster';
import FluidCellularAutomata, { packCoord, unpackCoord } from '../../engine/physics/FluidCellularAutomata';
import { FluidVolume } from '../../engine/physics/FluidVolume';
import WaterSimulator from '../../engine/physics/WaterSimulator';
import { DynamicResolution } from '../../engine/render/DynamicResolution';
import { createOrbitCameraRig } from '../../engine/camera/OrbitCameraRig';
import { VoxelParticles } from '../../engine/effects/VoxelParticles';
import { CaveCarver } from '../../engine/world/generation/caves';
import { createWorld } from '../../engine/world/generation/terrain';
import { baseTerrain, composeTerrain, flatTerrain, hills, mountains } from '../../engine/world/generation/terrainLayers';
import { region } from '../../engine/world/generation/overrides';
import { customGenerator } from '../../engine/world/generation/customGenerator';
import { volumeGenerator } from '../../engine/world/generation/volume';
import { sampleHeight } from '../../engine/world/generation/heightmap';
import { classifyBiome } from '../../engine/world/generation/biomes';
import { applySurfaceLayers, scatterOres } from '../../engine/world/generation/surfaceLayers';
import { cellHash2, cellHash3, ridgeNoise2D } from '../../engine/world/generation/noise';
import Player, { MOVEMENT, scaleMovement } from '../../engine/player/Player';
import { VoxelTool } from '../../engine/world/VoxelTool';
import { blendEnvironment, clearEnvironment } from '../../engine/world/Environment';
import { SceneObject, SceneObjects } from '../../engine/entities/SceneObject';
import { bodiesWithin } from '../../engine/physics/bodies';
import Sky from '../../engine/world/Sky';
import RNG from '../../engine/utils/rng';
import { PostProcessor, FULLSCREEN_VERTEX, bindSceneUniforms } from '../../engine/render/PostProcessor';
import { ShaderPipeline } from '../../engine/render/ShaderPipeline';
import { CinematicPass } from '../../engine/render/CinematicPass';
import { ShadowMap, SHADOW_LAYER } from '../../engine/render/ShadowMap';
import { BloomPass } from '../../engine/render/post/BloomPass';
import { SsaoPass } from '../../engine/render/post/SsaoPass';
import { VolumetricPass } from '../../engine/render/post/VolumetricPass';
import { FxaaPass } from '../../engine/render/post/FxaaPass';
import { Entity } from '../../engine/entities/Entity';
import { EntityManager } from '../../engine/entities/EntityManager';
import { entityRegistry } from '../../engine/entities/EntityRegistry';
import { VoxelEngine } from '../../engine/core/VoxelEngine';

import { registerDocsContent, DOCS_BLOCKS } from './content';
import {
  createChunkWorkerHandle,
  createFluidWorkerHandle,
  createEngine,
  download,
  createViewer,
  createVoxelScene,
  createWorld as createWorldSandbox,
  voxelMesh,
  voxelObject,
  voxelVolume,
  type RunHandle,
  type Stage
} from './sandbox';
import { highlight } from './highlight';

registerDocsContent();

export interface PlaygroundDemo {
  id: string;
  code: string;
  visual?: '2d' | 'webgl';
}

export interface PlaygroundOptions {
  labels?: Partial<typeof LABELS>;
  /** Largura e altura do palco, em CSS px. Padrao: a largura da coluna, em proporcao de paisagem. */
  size?: (stageWidth: number, aspect?: number) => { width: number; height: number };
  background?: number;
  /** Roda de novo sozinho, este tanto de ms depois da ultima tecla, se o codigo compilar. */
  autoRunMs?: number;
}

interface SliderRange {
  min: number;
  max: number;
  value: number;
  step?: number;
}

const LABELS = {
  copy: 'copiar', copied: 'copiado', running: 'rodando…', stopped: 'parado', demoStopped: 'demo parada', error: 'erro',
  frozen: 'A última edição travou a página, então ela não rodou sozinha. Corrija o código e execute, ou restaure o original.'
};

const landscape = (stageWidth: number, aspect?: number) => {
  const width = Math.max(320, stageWidth - 20);
  return { width, height: Math.round(aspect ? width / aspect : Math.min(460, Math.max(280, width * 0.58))) };
};

// ─── Playground ─────────────────────────────────────────────────────────────
export class Playground {
  private readonly editor: HTMLTextAreaElement;
  private readonly overlay: HTMLElement;
  private readonly output: HTMLElement;
  private readonly status: HTMLElement;
  private readonly stage: Stage;
  private current: RunHandle | null = null;

  private readonly labels: typeof LABELS;
  private autoRun = 0;

  constructor(private readonly demo: PlaygroundDemo, private readonly root: HTMLElement, private readonly options: PlaygroundOptions = {}) {
    this.labels = { ...LABELS, ...options.labels };
    this.editor = root.querySelector('.pg-editor') as HTMLTextAreaElement;
    this.overlay = root.querySelector('.pg-highlight') as HTMLElement;
    this.output = root.querySelector('.pg-output') as HTMLElement;
    this.status = root.querySelector('.pg-status') as HTMLElement;

    const stageEl = root.querySelector('.pg-stage') as HTMLElement;
    const canvas = root.querySelector('.pg-canvas') as HTMLCanvasElement;
    const hud = root.querySelector('.pg-hud') as HTMLElement;

    this.stage = {
      element: stageEl,
      canvas,
      hud,
      background: options.background,
      show: () => stageEl.classList.remove('hidden'),
      resize: (aspect?: number) => {
        const { width, height } = (options.size ?? landscape)(stageEl.clientWidth, aspect);
        canvas.style.height = `${height}px`;
        canvas.width = Math.floor(width * Math.min(devicePixelRatio, 2));
        canvas.height = Math.floor(height * Math.min(devicePixelRatio, 2));
        return { width, height };
      }
    };

    this.editor.value = this.stored() ?? demo.code;
    this.sync();

    this.editor.addEventListener('input', () => {
      this.edited();
    });
    this.editor.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const { selectionStart: a, selectionEnd: b, value } = this.editor;
        this.editor.value = `${value.slice(0, a)}  ${value.slice(b)}`;
        this.editor.selectionStart = this.editor.selectionEnd = a + 2;
        this.edited();
      }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void this.run();
      }
    });

    root.querySelector('.pg-run')?.addEventListener('click', () => void this.run());
    root.querySelector('.pg-stop')?.addEventListener('click', () => this.stopCurrent(true));
    root.querySelector('.pg-reset')?.addEventListener('click', () => this.reset());
    root.querySelector('.pg-copy')?.addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      void navigator.clipboard.writeText(this.editor.value).then(() => {
        btn.textContent = this.labels.copied;
        setTimeout(() => (btn.textContent = this.labels.copy), 1600);
      });
    });

    // A demo morre junto com a página: nada de worker órfão ao navegar.
    window.addEventListener('pagehide', () => {
      this.stopCurrent(false);
      try {
        localStorage.removeItem(this.guardKey());
      } catch {
        /* navegacao privada */
      }
    });
  }

  get running(): boolean {
    return this.current !== null;
  }

  private storageKey(): string {
    return `voxel-docs-api:v2:${this.demo.id}`;
  }

  private stored(): string | null {
    try {
      localStorage.removeItem(`voxel-docs-api:${this.demo.id}`);
      return localStorage.getItem(this.storageKey());
    } catch {
      return null;
    }
  }

  private persist(): void {
    try {
      if (this.editor.value === this.demo.code) localStorage.removeItem(this.storageKey());
      else localStorage.setItem(this.storageKey(), this.editor.value);
    } catch {
      /* navegação privada: a edição vale só para esta aba */
    }
    this.root.querySelector('.pg-edited')?.classList.toggle('hidden', this.editor.value === this.demo.code);
  }

  private edited(): void {
    this.sync();
    this.persist();
    if (!this.options.autoRunMs) return;
    clearTimeout(this.autoRun);
    this.autoRun = window.setTimeout(() => {
      try {
        // eslint-disable-next-line no-new-func
        new Function(`return (async () => {\n${this.editor.value}\n})`);
      } catch {
        return; // ainda no meio de uma linha: o ultimo resultado continua na tela
      }
      void this.run();
    }, this.options.autoRunMs);
  }

  /** A execucao da abertura. Uma edicao que travou a pagina na visita anterior espera o leitor. */
  start(): void {
    let frozen = false;
    try {
      frozen = localStorage.getItem(this.guardKey()) !== null;
      localStorage.removeItem(this.guardKey());
    } catch {
      /* sem armazenamento nao ha edicao salva para temer */
    }
    if (frozen && this.editor.value !== this.demo.code) this.line(this.labels.frozen, 'error');
    else void this.run();
  }

  private guardKey(): string {
    return `${this.storageKey()}:running`;
  }

  /** Marca que o codigo editado comecou; a marca some assim que a pagina volta a responder. */
  private guard(): void {
    if (this.editor.value === this.demo.code) return;
    try {
      localStorage.setItem(this.guardKey(), '1');
      setTimeout(() => localStorage.removeItem(this.guardKey()), 1500);
    } catch {
      /* navegacao privada */
    }
  }

  private sync(): void {
    this.overlay.innerHTML = `${highlight(this.editor.value)}\n`;
    this.editor.style.height = 'auto';
    const measured = this.editor.scrollHeight;
    const fallback = Math.max(this.editor.value.split('\n').length, 4) * 20 + 24;
    this.editor.style.height = `${measured > 0 ? measured : fallback}px`;
  }

  private reset(): void {
    this.editor.value = this.demo.code;
    this.sync();
    this.persist();
    void this.run();
  }

  private line(text: string, cls = ''): void {
    const el = document.createElement('div');
    el.className = `pg-line ${cls}`;
    el.textContent = text;
    this.output.appendChild(el);
    this.output.scrollTop = this.output.scrollHeight;
  }

  /** Botoes sob o resultado, para agir na demonstracao sem mexer no codigo. */
  private buttons(actions: Record<string, () => void>): void {
    for (const [label, action] of Object.entries(actions)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', action);
      this.controls().append(button);
    }
  }

  private slider(label: string, { min, max, value, step = (max - min) / 100 }: SliderRange, onChange: (value: number) => void): void {
    const row = document.createElement('label');
    const input = Object.assign(document.createElement('input'), { type: 'range', min: String(min), max: String(max), step: String(step) });
    const shown = document.createElement('output');
    input.value = String(value);
    const apply = () => {
      shown.textContent = String(Number(Number(input.value).toFixed(3)));
      onChange(Number(input.value));
    };
    input.addEventListener('input', apply);
    row.append(label, input, shown);
    this.controls().append(row);
    apply();
  }

  private controls(): HTMLElement {
    let bar = this.root.querySelector<HTMLElement>('.pg-controls');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'pg-controls';
      this.output.before(bar);
    }
    return bar;
  }

  private format(value: unknown): string {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean' || value == null) return String(value);
    if (value instanceof THREE.Vector3) return `Vector3(${value.x}, ${value.y}, ${value.z})`;
    if (ArrayBuffer.isView(value)) {
      const arr = value as unknown as ArrayLike<number>;
      const head = Array.from({ length: Math.min(arr.length, 10) }, (_, i) => arr[i]).join(', ');
      return `${(value as object).constructor.name}(${arr.length}) [${head}${arr.length > 10 ? ', …' : ''}]`;
    }
    try {
      const json = JSON.stringify(value, null, 1);
      return json ? json.replace(/\n\s*/g, ' ') : String(value);
    } catch {
      return String(value);
    }
  }

  private stopCurrent(announce: boolean): void {
    if (!this.current) return;
    this.current.cancelled = true;
    for (const stop of this.current.stops) {
      try {
        stop();
      } catch (err) {
        console.warn('[playground] falha ao parar', err);
      }
    }
    this.current = null;
    this.root.querySelector('.pg-stop')?.classList.add('hidden');
    if (announce) {
      this.status.textContent = this.labels.stopped;
      this.status.className = 'pg-status idle';
      this.stage.hud.textContent = this.labels.demoStopped;
    }
  }

  async run(): Promise<void> {
    clearTimeout(this.autoRun);
    this.stopCurrent(false);
    this.guard();
    this.output.innerHTML = '';
    this.root.querySelector('.pg-controls')?.remove();
    this.stage.hud.textContent = '';

    const handle: RunHandle = { stops: [], cancelled: false };
    this.current = handle;
    this.root.querySelector('.pg-stop')?.classList.remove('hidden');

    if (this.demo.visual === 'webgl') {
      this.stage.show();
      this.stage.resize();
    }
    if (this.demo.visual === '2d') {
      this.stage.show();
      this.stage.resize(2);
      this.stage.canvas.getContext('2d')?.clearRect(0, 0, this.stage.canvas.width, this.stage.canvas.height);
    }

    const print = (...args: unknown[]) => {
      if (handle.cancelled) return;
      this.line(args.map((a) => this.format(a)).join(' '));
    };

    const scope: Record<string, unknown> = {
      // sandboxes e utilidades da página
      print,
      sleep: (ms: number) =>
        new Promise((resolve) => {
          const id = setTimeout(resolve, ms);
          handle.stops.push(() => clearTimeout(id));
        }),
      onStop: (fn: () => void) => handle.stops.push(fn),
      canvas: this.stage.canvas,
      hud: (text: string) => {
        this.stage.hud.textContent = text;
      },
      buttons: (actions: Record<string, () => void>) => this.buttons(actions),
      slider: (label: string, range: SliderRange, onChange: (value: number) => void) => this.slider(label, range, onChange),
      view3D: (options?: Parameters<typeof createViewer>[2]) => createViewer(this.stage, handle, options),
      voxelScene: (options?: Parameters<typeof createVoxelScene>[2]) => createVoxelScene(this.stage, handle, options),
      worldSandbox: (options?: Parameters<typeof createWorldSandbox>[2]) => createWorldSandbox(this.stage, handle, options),
      engineSandbox: (options?: Parameters<typeof createEngine>[2]) => createEngine(this.stage, handle, options),
      chunkWorker: () => createChunkWorkerHandle(handle),
      fluidWorker: () => createFluidWorkerHandle(handle),
      download,
      parseLas,
      voxelMesh,
      voxelObject,
      voxelVolume,
      THREE,
      BLOCKS: DOCS_BLOCKS,
      // engine
      VoxelEngine,
      EventEmitter,
      GameLoop,
      FrameProfiler,
      CommandRegistry,
      blockRegistry,
      AIR,
      ChunkData,
      ChunkGeometry,
      worldGeneratorRegistry,
      dimensionRegistry,
      DEFAULT_DIMENSION,
      KinematicBody,
      raycastVoxel,
      raycastFromCamera,
      pointAhead,
      FluidCellularAutomata,
      packCoord,
      unpackCoord,
      FluidVolume,
      WaterSimulator,
      DynamicResolution,
      createOrbitCameraRig,
      VoxelParticles,
      MOVEMENT,
      scaleMovement,
      RNG,
      PostProcessor,
      FULLSCREEN_VERTEX,
      bindSceneUniforms,
      ShaderPipeline,
      CinematicPass,
      ShadowMap,
      SHADOW_LAYER,
      BloomPass,
      SsaoPass,
      VolumetricPass,
      FxaaPass,
      CaveCarver,
      createWorld,
      baseTerrain,
      composeTerrain,
      flatTerrain,
      hills,
      mountains,
      region,
      customGenerator,
      volumeGenerator,
      sampleHeight,
      classifyBiome,
      applySurfaceLayers,
      scatterOres,
      cellHash2,
      cellHash3,
      ridgeNoise2D,
      Player,
      VoxelTool,
      blendEnvironment,
      clearEnvironment,
      SceneObject,
      SceneObjects,
      bodiesWithin,
      Sky,
      Entity,
      EntityManager,
      entityRegistry
    };

    const names = Object.keys(scope);
    const t0 = performance.now();
    this.status.textContent = this.labels.running;
    this.status.className = 'pg-status running';

    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function(...names, `"use strict";\nreturn (async () => {\n${this.editor.value}\n})();`);
      await fn(...names.map((n) => scope[n]));
      if (handle.cancelled) return;
      this.status.textContent = `ok · ${(performance.now() - t0).toFixed(0)} ms`;
      this.status.className = 'pg-status ok';
    } catch (err) {
      if (handle.cancelled) return;
      const error = err as Error;
      this.line(`${error.name ?? 'Erro'}: ${error.message ?? String(err)}`, 'error');
      this.status.textContent = this.labels.error;
      this.status.className = 'pg-status error';
      console.error(`[playground:${this.demo.id}]`, err);
    }
  }
}
