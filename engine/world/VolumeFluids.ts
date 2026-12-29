import { blockRegistry } from '../blocks/BlockRegistry';
import { FLUID_BRICK, FLUID_CELLS, FULL, brickKey } from '../physics/FluidVolume';
import type { VoxelParticles } from '../effects/VoxelParticles';
import type { FluidRequest, FluidStepMessage } from '../runtime/FluidRuntime';
import type { ChunkRenderer } from './ChunkRenderer';
import type { ChunkStore, LoadedChunk } from './ChunkStore';

/** Teto por tick para aplicar no mundo o que a simulacao mudou. */
const APPLY_BUDGET_MS = 1;
/** Um passo se espalha pelos quadros deste intervalo, em ms, em vez de cair inteiro num so. Menor que um passo. */
const SPREAD_MS = 34;
/** Bricks por tick, no minimo: abaixo disso espalhar nao compra nada. */
const MIN_BRICKS = 16;
/** Com as quedas todas fora da vista, a simulacao anda a um passo destes. */
const IDLE_PACE = 5;
/** Depois de uma edicao a cadencia fica cheia por este tempo, olhando ou nao. */
const EDIT_HOLD_MS = 15000;
/** Particulas de vapor por passo: uma frente de lava reage em centenas de celulas de uma vez. */
const MAX_PARTICLES = 24;
/** Ate esta distancia do observador, em metros, as quedas soltam agua. Mais longe, dormem. */
const POUR_RANGE = 24;

/** Voxels por metro a partir dos quais a agua ganha velocidade e pressao. Num mundo de blocos ela segue so o automato. */
const MOMENTUM_SCALE = 8;

/** Celula do mundo num numero exato: 20 bits em x e z, 13 em y. */
function cellKey(x: number, y: number, z: number): number {
  return ((x + 524288) * 1048576 + (z + 524288)) * 8192 + (y + 4096);
}

/**
 * O lado do mundo da simulacao por volume (`fluidSimulation: 'volume'`).
 *
 * O worker simula; o mundo continua dono dos voxels. Tres regras mantem os dois de acordo:
 *
 * - O worker so tem os bricks que pediu, ou que uma edicao tocou perto de fluido. `held` diz quais.
 * - Edicao vale mais que simulacao. Ate o worker confirmar que a viu (`seq`), o que ele mandar para
 *   aquela celula foi calculado sem ela e e ignorado; depois, ele parte do valor editado.
 * - Chunk descarregado leva embora os seus bricks. Para a agua que fica, a borda e uma parede, e o
 *   pedido espera em `waiting` ate o chunk voltar.
 */
export class VolumeFluids {
  private readonly worker: Worker;
  private readonly held = new Set<number>();
  /** Bricks pedidos de chunks que ainda nao carregaram, pela chave do chunk. */
  private readonly waiting = new Map<string, number[]>();
  private readonly inbox: FluidStepMessage[] = [];
  /** Proximo brick de `inbox[0]` a aplicar. */
  private cursor = 0;

  /** Celulas editadas desde o ultimo envio, tres coordenadas por celula. */
  private edits: number[] = [];
  /** Celulas editadas que o worker ainda nao confirmou, e em qual envio foram. */
  private readonly pending = new Map<number, number>();
  private seq = 0;
  private epoch = 0;
  private running = true;

  private loadAt: number[] = [];
  private loadWake: number[] = [];
  private readonly loading = new Set<number>();

  /** Bricks com borda que solta agua, por chunk, e se estao soltando. */
  private readonly pours = new Map<string, { x: number; y: number; z: number; bricks: number[]; on: boolean }>();
  private updates = 0;
  private pace = 1;
  private lastEdit = -Infinity;
  /** Bricks que ainda cabem neste tick. */
  private allowance = 0;

  private readonly unlitIds: boolean[] = [];

  public particles: VoxelParticles | null = null;
  /** Do ultimo passo: bricks se mexendo, bricks na memoria do worker e duracao em ms. */
  public readonly stats = { activeBricks: 0, bricks: 0, rushingCells: 0, stepMs: 0 };

  constructor(
    private readonly store: ChunkStore,
    private readonly renderer: ChunkRenderer,
    createWorker: () => Worker,
    /** Voxels por metro: o alcance das quedas e o tamanho dos respingos sao em metros. */
    private readonly voxelsPerBlock = 1
  ) {
    this.worker = createWorker();
    this.worker.onmessage = ({ data }: MessageEvent<FluidStepMessage>) => {
      if (data.epoch === this.epoch) this.inbox.push(data);
    };
    if (voxelsPerBlock >= MOMENTUM_SCALE) this.post({ type: 'momentum', voxelsPerMetre: voxelsPerBlock });
    this.worker.onerror = (event) => console.error('[fluid] erro no worker:', event.message);
  }

  private post(message: FluidRequest, transfer: Transferable[] = []): void {
    this.worker.postMessage(message, transfer);
  }

  /** Uma vez por tick: aplica o que chegou, dentro do orcamento, e envia o que mudou. */
  public update(viewer?: { x: number; y: number; z: number }, look?: { x: number; y: number; z: number }, deltaMs = 16): void {
    const start = performance.now();
    if (viewer && this.updates++ % 8 === 0) {
      if (this.pours.size > 0) this.updatePours(viewer);
      this.updatePace(viewer, look, start);
    }
    if (deltaMs > 0) this.flow(deltaMs);
    this.sendEdits();
    this.sendLoads();
  }

  /**
   * Leva ao mundo a parte deste quadro do que a simulacao mudou. Quem desenha acima da taxa do
   * mundo chama isto a cada quadro, e `update` com `deltaMs` 0: pelo tique, a 180 quadros por
   * segundo, a agua de tres quadros cairia num so.
   */
  public flow(deltaMs: number): void {
    if (this.inbox.length === 0) return;
    const start = performance.now();
    // Dois passos na fila andam no dobro do ritmo, sem despejar o atraso num quadro.
    let count = 0;
    for (const { changes } of this.inbox) count += changes?.count ?? 0;
    this.allowance = Math.max(MIN_BRICKS, Math.ceil(count * deltaMs / SPREAD_MS));
    while (this.inbox.length > 0) {
      if (!this.applyStep(this.inbox[0], start)) break;
      this.inbox.shift();
      this.cursor = 0;
    }
  }

  /** O relogio do mundo parou ou voltou. */
  public setRunning(running: boolean): void {
    if (this.running === running) return;
    this.running = running;
    this.post({ type: 'run', running });
  }

  public clear(): void {
    this.epoch++;
    this.held.clear();
    this.waiting.clear();
    this.inbox.length = 0;
    this.cursor = 0;
    this.edits = [];
    this.pending.clear();
    this.loadAt = [];
    this.loadWake = [];
    this.loading.clear();
    this.pours.clear();
    this.post({ type: 'clear', epoch: this.epoch });
  }

  // --- Mundo -> simulacao ---------------------------------------------------

  /** Um voxel foi editado por alguem que nao e a simulacao. O valor e lido no proximo envio. */
  public voxelEdited(x: number, y: number, z: number): void {
    this.pending.set(cellKey(x, y, z), this.seq + 1);
    this.lastEdit = performance.now();
    this.edits.push(x, y, z);
  }

  public chunkArrived(chunk: LoadedChunk, springs?: readonly number[]): void {
    const bricks = this.waiting.get(chunk.key);
    if (bricks) {
      this.waiting.delete(chunk.key);
      for (let i = 0; i < bricks.length; i += 3) this.queueLoad(bricks[i], bricks[i + 1], bricks[i + 2], false);
    }
    if (!springs) return;
    const s = this.store.chunkSize;
    const { startX, startY, startZ } = chunk.data;
    for (const i of springs) {
      const x = startX + (i % s), y = startY + ((i / (s * s)) | 0), z = startZ + (((i / s) | 0) % s);
      if (blockRegistry.isSpring(chunk.data.blocks[i])) { this.queueLoad(x >> 3, y >> 3, z >> 3, true); continue; }
      let pour = this.pours.get(chunk.key);
      if (!pour) this.pours.set(chunk.key, pour = { x: startX + s / 2, y: startY + s / 2, z: startZ + s / 2, bricks: [], on: false });
      const b = pour.bricks;
      let known = false;
      for (let k = 0; k < b.length && !known; k += 3) known = b[k] === x >> 3 && b[k + 1] === y >> 3 && b[k + 2] === z >> 3;
      if (!known) b.push(x >> 3, y >> 3, z >> 3);
    }
  }

  /**
   * Acorda as quedas de perto e adormece as de longe, com folga entre as duas distancias. A que
   * dorme so deixa de soltar agua: o miolo dela continua cheio, entao volta sem se encher de novo.
   */
  private updatePours(viewer: { x: number; y: number; z: number }): void {
    for (const pour of this.pours.values()) {
      const far = Math.hypot(pour.x - viewer.x, pour.y - viewer.y, pour.z - viewer.z);
      const on = far < POUR_RANGE * this.voxelsPerBlock * (pour.on ? 1.15 : 1);
      if (on === pour.on) continue;
      pour.on = on;
      const held: number[] = [], b = pour.bricks;
      for (let k = 0; k < b.length; k += 3) {
        if (this.held.has(brickKey(b[k], b[k + 1], b[k + 2]))) held.push(b[k], b[k + 1], b[k + 2]);
        else if (on) this.queueLoad(b[k], b[k + 1], b[k + 2], true);
      }
      if (held.length > 0) this.post({ type: 'pour', at: Int32Array.from(held), on });
    }
  }

  /**
   * Ninguem esta olhando para queda nenhuma, e ninguem mexeu na agua ha pouco: a simulacao anda
   * devagar. Virar a camera traz a cadencia cheia de volta em poucos quadros, com a queda cheia.
   */
  private updatePace(viewer: { x: number; y: number; z: number }, look: { x: number; y: number; z: number } | undefined, now: number): void {
    let watched = !look || this.pours.size === 0 || now - this.lastEdit < EDIT_HOLD_MS;
    for (const pour of this.pours.values()) {
      if (watched) break;
      if (!pour.on) continue;
      const dx = pour.x - viewer.x, dy = pour.y - viewer.y, dz = pour.z - viewer.z, far = Math.hypot(dx, dy, dz);
      // Perto, a queda ocupa um angulo maior que o da borda dela.
      watched = far < 8 * this.voxelsPerBlock || dx * look!.x + dy * look!.y + dz * look!.z > far * 0.2;
    }
    const pace = watched ? 1 : IDLE_PACE;
    if (pace === this.pace) return;
    this.pace = pace;
    this.post({ type: 'pace', every: pace });
  }

  public chunkRemoved(chunk: LoadedChunk): void {
    this.pours.delete(chunk.key);
    const { startX, startY, startZ } = chunk.data;
    const n = this.store.chunkSize / FLUID_BRICK;
    const gone: number[] = [];
    if (this.held.size === 0) return;
    for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
      const bx = (startX >> 3) + x, by = (startY >> 3) + y, bz = (startZ >> 3) + z;
      if (this.held.delete(brickKey(bx, by, bz))) gone.push(bx, by, bz);
    }
    if (gone.length === 0) return;
    const at = Int32Array.from(gone);
    this.post({ type: 'remove', at }, [at.buffer]);
  }

  /** Acorda todo fluido num raio, em voxels. */
  public wakeRadius(cx: number, cy: number, cz: number, radius: number): void {
    const r = Math.min(radius, 256);
    for (let by = (cy - r) >> 3; by <= (cy + r) >> 3; by++) {
      for (let bz = (cz - r) >> 3; bz <= (cz + r) >> 3; bz++) {
        for (let bx = (cx - r) >> 3; bx <= (cx + r) >> 3; bx++) {
          const dx = bx * 8 + 4 - cx, dy = by * 8 + 4 - cy, dz = bz * 8 + 4 - cz;
          if (dx * dx + dy * dy + dz * dz > r * r) continue;
          // Brick que ja esta la acorda sozinho quando algo muda; os outros vao agora.
          if (!this.held.has(brickKey(bx, by, bz)) && this.hasFluid(bx, by, bz)) this.queueLoad(bx, by, bz, true);
        }
      }
    }
  }

  private chunkOfBrick(bx: number, by: number, bz: number): LoadedChunk | undefined {
    return this.store.loaded.get(this.store.keyForBlock(bx << 3, by << 3, bz << 3));
  }

  /** Fluido ou nascente dentro do brick. */
  private hasFluid(bx: number, by: number, bz: number): boolean {
    const chunk = this.chunkOfBrick(bx, by, bz);
    if (!chunk) return false;
    const { blocks, startX, startY, startZ } = chunk.data;
    const s = this.store.chunkSize;
    const base = (((by << 3) - startY) * s + (bz << 3) - startZ) * s + (bx << 3) - startX;
    for (let i = 0; i < FLUID_CELLS; i++) {
      const id = blocks[base + ((i >> 6) * s + ((i >> 3) & 7)) * s + (i & 7)];
      if (id >= 0 && (blockRegistry.isFluid(id) || blockRegistry.isSpring(id))) return true;
    }
    return false;
  }

  /** Poe um brick na lista do proximo envio, ou na espera se o chunk dele nao esta carregado. */
  private queueLoad(bx: number, by: number, bz: number, wake: boolean): void {
    const key = brickKey(bx, by, bz);
    if (this.held.has(key)) return;
    if (this.loading.has(key)) {
      if (wake) {
        for (let k = 0; k < this.loadWake.length; k++) {
          if (this.loadAt[k * 3] === bx && this.loadAt[k * 3 + 1] === by && this.loadAt[k * 3 + 2] === bz) this.loadWake[k] = 1;
        }
      }
      return;
    }
    const chunkKey = this.store.keyForBlock(bx << 3, by << 3, bz << 3);
    if (!this.store.loaded.has(chunkKey)) {
      const list = this.waiting.get(chunkKey);
      if (list) list.push(bx, by, bz);
      else this.waiting.set(chunkKey, [bx, by, bz]);
      return;
    }
    this.loading.add(key);
    this.loadAt.push(bx, by, bz);
    this.loadWake.push(wake ? 1 : 0);
  }

  private sendLoads(): void {
    if (this.loadWake.length === 0) return;
    const s = this.store.chunkSize;
    const at: number[] = [], wake: number[] = [];
    const ids = new Int16Array(this.loadWake.length * FLUID_CELLS);
    const levels = new Uint8Array(ids.length);
    for (let k = 0; k < this.loadWake.length; k++) {
      const bx = this.loadAt[k * 3], by = this.loadAt[k * 3 + 1], bz = this.loadAt[k * 3 + 2];
      const chunk = this.chunkOfBrick(bx, by, bz);
      if (!chunk) continue;
      const { blocks, waterLevels, startX, startY, startZ } = chunk.data;
      const base = (((by << 3) - startY) * s + (bz << 3) - startZ) * s + (bx << 3) - startX;
      const o = wake.length * FLUID_CELLS;
      for (let i = 0; i < FLUID_CELLS; i++) {
        const j = base + ((i >> 6) * s + ((i >> 3) & 7)) * s + (i & 7);
        ids[o + i] = blocks[j];
        levels[o + i] = waterLevels[j];
      }
      this.held.add(brickKey(bx, by, bz));
      at.push(bx, by, bz);
      wake.push(this.loadWake[k]);
    }
    this.loadAt = [];
    this.loadWake = [];
    this.loading.clear();
    if (wake.length === 0) return;
    const bricks = { at: Int32Array.from(at), ids, levels };
    this.post(
      { type: 'load', bricks, wake: Uint8Array.from(wake) },
      [bricks.at.buffer, ids.buffer, levels.buffer]
    );
  }

  private sendEdits(): void {
    if (this.edits.length === 0) return;
    const cells: number[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < this.edits.length; i += 3) {
      const x = this.edits[i], y = this.edits[i + 1], z = this.edits[i + 2];
      const key = cellKey(x, y, z);
      if (seen.has(key)) continue;
      seen.add(key);
      if (this.held.has(brickKey(x >> 3, y >> 3, z >> 3))) {
        cells.push(x, y, z, this.store.getBlock(x, y, z), this.store.getWaterLevel(x, y, z));
      } else {
        // O worker nao tem este brick, entao nao ha o que ignorar dele.
        this.pending.delete(key);
      }
    }
    this.wakeAround(this.edits);
    this.edits = [];
    if (cells.length === 0) return;
    const data = Int32Array.from(cells);
    this.post({ type: 'edit', seq: ++this.seq, cells: data }, [data.buffer]);
  }

  /**
   * Traz para a simulacao os bricks com fluido encostados nas celulas editadas. Por brick, nao por
   * celula: um balde de agua edita milhares delas de uma vez, quase todas nos mesmos bricks.
   */
  private wakeAround(cells: readonly number[]): void {
    const checked = new Set<number>();
    for (let i = 0; i < cells.length; i += 3) {
      const x = cells[i], y = cells[i + 1], z = cells[i + 2];
      const x1 = (x + 1) >> 3, y1 = (y + 1) >> 3, z1 = (z + 1) >> 3;
      for (let by = (y - 1) >> 3; by <= y1; by++) {
        for (let bz = (z - 1) >> 3; bz <= z1; bz++) {
          for (let bx = (x - 1) >> 3; bx <= x1; bx++) {
            const key = brickKey(bx, by, bz);
            if (checked.has(key)) continue;
            checked.add(key);
            if (!this.held.has(key) && this.hasFluid(bx, by, bz)) this.queueLoad(bx, by, bz, true);
          }
        }
      }
    }
  }

  // --- Simulacao -> mundo ---------------------------------------------------

  /** Aplica um passo a partir de `cursor`. Falso se o orcamento acabou antes. */
  private applyStep(step: FluidStepMessage, start: number): boolean {
    const { changes } = step;
    if (this.cursor === 0) {
      for (const [key, seq] of this.pending) if (seq <= step.seq) this.pending.delete(key);
    }
    if (changes) {
      const count = changes.count ?? changes.at.length / 3;
      while (this.cursor < count) {
        this.applyBrick(changes.at, changes.ids, changes.levels, this.cursor++);
        if (this.cursor < count && (--this.allowance <= 0 || performance.now() - start >= APPLY_BUDGET_MS)) return false;
      }
      this.renderer.editsDone();
    }

    for (let i = 0; i < step.dropped.length; i += 3) {
      const bx = step.dropped[i], by = step.dropped[i + 1], bz = step.dropped[i + 2];
      this.held.delete(brickKey(bx, by, bz));
    }
    if (step.dropped.length > 0) this.resendLostEdits(step.dropped);
    for (let i = 0; i < step.need.length; i += 3) {
      this.queueLoad(step.need[i], step.need[i + 1], step.need[i + 2], false);
    }
    this.emitReactions(step);
    this.emitSplashes(step.impacts);
    this.stats.activeBricks = step.activeBricks;
    this.stats.bricks = step.bricks;
    this.stats.rushingCells = step.rushingCells;
    this.stats.stepMs = step.stepMs;
    if (changes) this.post({ type: 'ack', spare: changes }, [changes.at.buffer, changes.ids.buffer, changes.levels.buffer] as ArrayBuffer[]);
    else this.post({ type: 'ack' });
    return true;
  }

  /** Edicoes enviadas a um brick que o worker ja tinha soltado: valem como novas. */
  private resendLostEdits(dropped: Int32Array): void {
    if (this.pending.size === 0) return;
    const gone = new Set<number>();
    for (let i = 0; i < dropped.length; i += 3) gone.add(brickKey(dropped[i], dropped[i + 1], dropped[i + 2]));
    for (const key of this.pending.keys()) {
      const y = (key % 8192) - 4096;
      const rest = Math.floor(key / 8192);
      const z = (rest % 1048576) - 524288;
      const x = Math.floor(rest / 1048576) - 524288;
      if (gone.has(brickKey(x >> 3, y >> 3, z >> 3))) this.voxelEdited(x, y, z);
    }
  }

  private applyBrick(at: Int32Array, ids: Int16Array, levels: Uint8Array, k: number): void {
    const x0 = at[k * 3] << 3, y0 = at[k * 3 + 1] << 3, z0 = at[k * 3 + 2] << 3;
    const chunk = this.store.loaded.get(this.store.keyForBlock(x0, y0, z0));
    // Descarregado enquanto o passo vinha: a agua dele foi junto, como qualquer edicao.
    if (!chunk || !this.held.has(brickKey(at[k * 3], at[k * 3 + 1], at[k * 3 + 2]))) return;
    const s = this.store.chunkSize;
    const lx0 = x0 - chunk.data.startX, ly0 = y0 - chunk.data.startY, lz0 = z0 - chunk.data.startZ;
    const base = (ly0 * s + lz0) * s + lx0;
    const o = k * FLUID_CELLS;
    let changed = false, moved = false;
    const plain = !!this.renderer.fluidChanged;
    for (let i = 0; i < FLUID_CELLS; i++) {
      const x = i & 7, y = i >> 6, z = (i >> 3) & 7;
      const j = base + (y * s + z) * s + x;
      const id = ids[o + i];
      const level = levels[o + i];
      const before = chunk.data.blocks[j];
      if (before === id && chunk.data.waterLevels[j] === level) continue;
      // Solido ou ar que o mundo ja tem igual: o nivel fora do fluido nao interessa.
      if (before === id && !blockRegistry.isFluid(id)) continue;
      if (this.pending.size > 0 && this.pending.has(cellKey(x0 + x, y0 + y, z0 + z))) continue;
      this.store.write(chunk, lx0 + x, ly0 + y, lz0 + z, id, level);
      changed = true;
      if (before === id) continue;
      if (plain && this.unlit(before) && this.unlit(id)) { moved = true; continue; }
      this.renderer.voxelChanged(chunk, j, lx0 + x, ly0 + y, lz0 + z);
    }
    if (moved) this.renderer.fluidChanged!(chunk, lx0, ly0, lz0);
    if (changed) this.renderer.rebuild(chunk);
  }

  /** Gotas que pulam de onde a queda bate, e uma poeira fina que sobe devagar. */
  private emitSplashes(at: readonly number[]): void {
    if (!this.particles) return;
    const m = this.voxelsPerBlock, spread = () => Math.random() - 0.5;
    for (let i = 0; i < at.length; i += 3) {
      const position = { x: at[i] + 0.5, y: at[i + 1] + 1, z: at[i + 2] + 0.5 };
      const mist = i < 6;
      this.particles.emit({
        position, color: 0xFFFFFF, collide: false, upright: true,
        velocity: mist
          ? { x: spread() * 0.05 * m, y: (0.015 + Math.random() * 0.03) * m, z: spread() * 0.05 * m }
          : { x: spread() * 0.09 * m, y: (0.06 + Math.random() * 0.09) * m, z: spread() * 0.09 * m },
        size: (mist ? 0.024 : 0.04) * m, lifetime: mist ? 34 : 14, gravity: (mist ? 0.0004 : 0.0123 * 0.9) * m, drag: mist ? 0.95 : 0.99
      });
    }
  }

  /** Ar, ou fluido que nao emite luz nem a barra. */
  private unlit(id: number): boolean {
    if (id < 0) return true;
    return this.unlitIds[id] ??= blockRegistry.isFluid(id) && !blockRegistry.isOpaque(id) && blockRegistry.getLightEmission(id) === 0;
  }

  private emitReactions({ reactions }: FluidStepMessage): void {
    if (!this.particles) return;
    const every = Math.max(1, Math.ceil(reactions.length / MAX_PARTICLES));
    for (let i = 0; i < reactions.length; i += every) {
      const { x, y, z, color } = reactions[i];
      this.particles.emit({
        position: { x: x + 0.5, y: y + 1.0, z: z + 0.5 },
        velocity: { x: (Math.random() - 0.5) * 0.1, y: 0.18, z: (Math.random() - 0.5) * 0.1 },
        color, size: 0.14, lifetime: 18, gravity: -0.015, upright: true
      });
    }
  }

  /** Volume de fluido carregado, em celulas cheias. Varre o mundo: so para teste e depuracao. */
  public loadedVolume(): number {
    let sum = 0;
    for (const { data } of this.store.loaded.values()) {
      for (let i = 0; i < data.waterLevels.length; i++) if (blockRegistry.isFluid(data.blocks[i])) sum += data.waterLevels[i] || FULL;
    }
    return sum / FULL;
  }
}
