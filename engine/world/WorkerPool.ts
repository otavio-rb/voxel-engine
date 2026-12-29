import type { ChunkJobData, ChunkWorkerReply, ChunkWorkerRequest, WorkerResponse } from '../types';

type JobCallback = (response: WorkerResponse) => void;

interface Job {
  data: ChunkJobData;
  callback: JobCallback;
  /** O gerador falhou neste chunk. */
  onError?: (message: string) => void;
  cancelled?: boolean;
}

export interface WorkerPoolStats {
  total: number;
  idle: number;
  busy: number;
  queued: number;
}

/**
 * Manages a pool of Web Workers and a job queue.
 * Jobs are dispatched to idle workers; queued while all workers are busy.
 */
export default class WorkerPool {
  /** Cada worker e o que ele esta fazendo; `null` esta livre. */
  private readonly running = new Map<Worker, Job | null>();
  private readonly idle: Worker[] = [];
  private readonly queue: Job[] = [];
  private readonly data = new Map<string, unknown>();

  /** `onCrash`: um erro que o worker nao tratou, como um arquivo que nao carregou. */
  constructor(workerCount: number, private readonly createWorker: () => Worker, private readonly onCrash?: (message: string) => void) {
    for (let i = 0; i < workerCount; i++) this.addWorker();
  }

  public addWorker(): void {
    const worker = this.createWorker();
    worker.onmessage = (e: MessageEvent<ChunkWorkerReply>) => this.onReply(worker, e.data);
    worker.onerror = (err) => {
      console.error('[WorkerPool] Chunk Worker error:', err);
      this.onCrash?.(err?.message || 'O chunk worker não carregou.');
    };
    this.running.set(worker, null);
    for (const [name, data] of this.data) this.post(worker, { type: 'generator-data', name, data });
    this.next(worker);
  }

  /** Entrega um dado a todos os workers, inclusive aos que ainda vao ser criados. */
  public setData(name: string, data: unknown): void {
    this.data.set(name, data);
    for (const worker of this.running.keys()) this.post(worker, { type: 'generator-data', name, data });
  }

  public getStats(): WorkerPoolStats {
    const total = this.running.size;
    return { total, idle: this.idle.length, busy: total - this.idle.length, queued: this.queue.length };
  }

  /** Enqueue a chunk generation job. Runs immediately if a worker is free. */
  dispatch(data: ChunkJobData, callback: JobCallback, highPriority: boolean = false, onError?: (message: string) => void): void {
    const job: Job = { data, callback, onError };
    const worker = this.idle.pop();
    if (worker) this.run(worker, job);
    else if (highPriority) this.queue.unshift(job);
    else this.queue.push(job);
  }

  /** Desiste de gerar um chunk: tira da fila, ou interrompe a espera de `prepare`. */
  cancel(chunkKey: string): void {
    const idx = this.queue.findIndex(j => j.data.chunkKey === chunkKey);
    if (idx !== -1) this.queue.splice(idx, 1);
    this.stop((job) => job.data.chunkKey === chunkKey);
  }

  /** Esquece a fila toda, e as geracoes em andamento. */
  clear(): void {
    this.queue.length = 0;
    this.stop(() => true);
  }

  /** So geracao: quem refaz a malha de um chunk pronto nao espera nada, e o seu dono conta com a resposta. */
  private stop(matches: (job: Job) => boolean): void {
    for (const [worker, job] of this.running) {
      if (!job || job.cancelled || job.data.existingBlocks || !matches(job)) continue;
      job.cancelled = true;
      this.post(worker, { type: 'cancel', chunkKey: job.data.chunkKey });
    }
  }

  private run(worker: Worker, job: Job): void {
    this.running.set(worker, job);
    this.post(worker, job.data);
  }

  private post(worker: Worker, message: ChunkWorkerRequest): void {
    worker.postMessage(message);
  }

  private onReply(worker: Worker, reply: ChunkWorkerReply): void {
    const job = this.running.get(worker);
    try {
      if (!job || job.cancelled) return;
      if (!('error' in reply)) job.callback(reply);
      else if (job.onError) job.onError(reply.error);
      else console.error(`[WorkerPool] chunk ${reply.chunkKey}:`, reply.error);
    } finally {
      // Depois de avisar: a malha que a resposta pede passa na frente da fila.
      this.next(worker);
    }
  }

  private next(worker: Worker): void {
    const job = this.queue.shift();
    if (job) return this.run(worker, job);
    this.running.set(worker, null);
    this.idle.push(worker);
  }

  terminate(): void {
    for (const worker of this.running.keys()) worker.terminate();
  }
}
