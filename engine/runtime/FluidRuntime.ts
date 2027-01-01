import { FluidVolume, type FluidBricks, type FluidReactionEvent } from '../physics/FluidVolume';

/** Da thread do mundo para o worker de fluido. */
export type FluidRequest =
  | { type: 'load'; bricks: FluidBricks; wake: Uint8Array }
  /** `cells`: cinco numeros por celula, x y z id nivel. */
  | { type: 'edit'; seq: number; cells: Int32Array }
  /** Bricks que sairam do mundo, tres coordenadas por brick. */
  | { type: 'remove'; at: Int32Array }
  /** Liga ou desliga as bordas que soltam agua nestes bricks. */
  | { type: 'pour'; at: Int32Array; on: boolean }
  | { type: 'clear'; epoch: number }
  | { type: 'run'; running: boolean }
  /** Liga a agua com velocidade e pressao, com a gravidade nesta escala. */
  | { type: 'momentum'; voxelsPerMetre: number }
  /** Simula um passo a cada `every` da cadencia normal: para quando ninguem esta olhando. */
  | { type: 'pace'; every: number }
  /** O mundo aplicou um passo: o proximo ja pode vir. `spare` devolve os vetores dele. */
  | { type: 'ack'; spare?: FluidBricks };

/** Do worker para a thread do mundo: o que um passo mudou. */
export interface FluidStepMessage {
  epoch: number;
  /** Ultima edicao que o worker ja tinha visto. */
  seq: number;
  changes: FluidBricks | null;
  /** Bricks que faltam a simulacao, e bricks que ela esqueceu. Tres coordenadas por brick. */
  need: Int32Array;
  dropped: Int32Array;
  reactions: FluidReactionEvent[];
  /** Amostra de onde uma queda bateu na agua, tres coordenadas por ponto. */
  impacts: number[];
  activeBricks: number;
  bricks: number;
  /** Porcoes com velocidade propria. */
  rushingCells: number;
  /** Duracao do passo, em ms. */
  stepMs: number;
}

export interface FluidWorkerOptions {
  /** Roda uma vez antes de tudo. Registre aqui os blocos do jogo: cada worker tem o seu registro. */
  setup?: () => void;
  /** Passos por segundo (padrao 25). */
  stepsPerSecond?: number;
}

/** Passos entregues e ainda nao aplicados pelo mundo. Com mais, um quadro lento vira fila. */
const MAX_IN_FLIGHT = 2;
/** Passos atrasados que a agua que corre recupera de uma vez. */
const MAX_SPAN = 3;
/** De quantos em quantos passos procurar bricks que dormem. */
const DROP_EVERY = 4;

/** Entrada do worker de fluido por volume. Ver `WorldConfig.fluidSimulation`. */
export function runFluidWorker(options: FluidWorkerOptions = {}): void {
  options.setup?.();
  const sim = new FluidVolume(), stepsPerSecond = options.stepsPerSecond ?? 25;
  const post = (message: FluidStepMessage, transfer: ArrayBuffer[]) =>
    (self as unknown as { postMessage(m: unknown, t: ArrayBuffer[]): void }).postMessage(message, transfer);

  let epoch = 0;
  let seq = 0;
  let inFlight = 0;
  let running = true;
  let steps = 0;
  let lastSeq = 0;
  let every = 1;
  let beats = 0;
  /** Passos que o relogio ja pediu e ainda nao foram dados, e quando foi conferido. */
  let owed = 0;
  let last = 0;
  const spares: FluidBricks[] = [];

  self.onmessage = ({ data }: MessageEvent<FluidRequest>) => {
    switch (data.type) {
      case 'load': {
        const { at, ids, levels } = data.bricks;
        for (let k = 0; k < data.wake.length; k++) {
          sim.load(
            at[k * 3], at[k * 3 + 1], at[k * 3 + 2],
            ids.subarray(k * 512, (k + 1) * 512), levels.subarray(k * 512, (k + 1) * 512),
            data.wake[k] === 1
          );
        }
        break;
      }
      case 'edit': {
        const c = data.cells;
        for (let i = 0; i < c.length; i += 5) sim.edit(c[i], c[i + 1], c[i + 2], c[i + 3], c[i + 4]);
        seq = data.seq;
        break;
      }
      case 'remove':
        for (let i = 0; i < data.at.length; i += 3) sim.remove(data.at[i], data.at[i + 1], data.at[i + 2]);
        break;
      case 'pour':
        for (let i = 0; i < data.at.length; i += 3) sim.pour(data.at[i], data.at[i + 1], data.at[i + 2], data.on);
        break;
      case 'clear':
        sim.clear();
        epoch = data.epoch;
        inFlight = 0;
        break;
      case 'run':
        running = data.running;
        break;
      case 'momentum':
        sim.enableMomentum(data.voxelsPerMetre, stepsPerSecond);
        sim.pace();
        break;
      case 'pace':
        every = Math.max(1, data.every);
        break;
      case 'ack':
        inFlight--;
        if (data.spare && spares.length < MAX_IN_FLIGHT) spares.push(data.spare);
        break;
    }
  };

  setInterval(() => {
    if (!running || inFlight >= MAX_IN_FLIGHT) return;
    // Sem recuperar atraso: passo que nao coube nao volta depois em rajada.
    // Agua correndo nao entra em camera lenta quando se olha para o outro lado.
    if (sim.brickCount === 0 || (++beats % every !== 0 && sim.rushingCells === 0)) return;
    const start = performance.now();
    // A agua que corre recupera o atraso num passo maior, e nao em mais passos: menos quadros, na velocidade certa.
    owed = sim.rushingCells > 0 ? owed + Math.min(MAX_SPAN, (start - last) * stepsPerSecond / 1000) : 1;
    last = start;
    const span = Math.min(MAX_SPAN, Math.max(1, Math.floor(owed + 0.25)));
    owed = Math.min(1, Math.max(-0.5, owed - span));
    sim.step(span);
    const stepMs = performance.now() - start;

    const spare = spares.pop() ?? null;
    const changes = sim.takeChanges(spare);
    if (spare && changes !== spare && spares.length === 0) spares.push(spare);
    const need = Int32Array.from(sim.takeRequests());
    const dropped = Int32Array.from(++steps % DROP_EVERY === 0 ? sim.dropSleeping(DROP_EVERY) : []);
    // Sem novidade nao ha mensagem, a nao ser a que solta as edicoes ainda por confirmar.
    if (!changes && need.length === 0 && dropped.length === 0 && seq === lastSeq) return;
    lastSeq = seq;
    inFlight++;
    post({
      epoch, seq, changes, need, dropped,
      reactions: sim.takeReactions(), impacts: sim.takeImpacts(),
      activeBricks: sim.activeCount, bricks: sim.brickCount, rushingCells: sim.rushingCells, stepMs
    }, [
      need.buffer as ArrayBuffer, dropped.buffer as ArrayBuffer,
      ...(changes ? [changes.at.buffer, changes.ids.buffer, changes.levels.buffer] as ArrayBuffer[] : [])
    ]);
  }, 1000 / stepsPerSecond);
}
