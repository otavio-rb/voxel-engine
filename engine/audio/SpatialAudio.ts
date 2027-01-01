import type { EventEmitter } from '../core/EventEmitter';
import type { Vec3Like } from './acoustics';
import { SOUND_FRAME, SOUND_SHOT, type SoundFrame, type SoundShot } from './SoundStage';

/** Um som gerado por codigo, ou decodificado de um arquivo. */
export interface SoundDesign {
  /** As amostras de uma variante, em mono e na taxa pedida. Ver `synth.ts`. */
  make: (rate: number, variant: number) => Float32Array;
  variants?: number;
  gain?: number;
  /** Ate esta distancia, em blocos, ele soa inteiro. */
  near?: number;
  /** Daqui em diante, em blocos, nao se ouve. */
  far?: number;
}

export interface SpatialAudioOptions {
  sounds: Record<string, SoundDesign>;
  /** O mesmo do mundo: as posicoes chegam em voxels. */
  voxelsPerBlock?: number;
  /** Volume geral, de 0 a 1. */
  volume?: number;
  /** Direcao pelo formato da cabeca, melhor no fone. Desligado, pesa menos. */
  hrtf?: boolean;
  /** Taxa em que os sons sao gerados. */
  sampleRate?: number;
}

interface Listener extends Vec3Like { yaw: number }
interface Voice {
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: PannerNode;
  design: SoundDesign;
  at: Vec3Like;
  level: number;
  occlusion: number;
}
interface Bed { filter: BiquadFilterNode; gain: GainNode; sources: AudioBufferSourceNode[] }

const MAX_SHOTS = 12;
/** O compressor do navegador sobe o volume de tudo por conta propria; `LIMIT_TRIM` desfaz. */
const LIMIT_DB = -9, LIMIT_RATIO = 8, LIMIT_TRIM = 10 ** ((LIMIT_DB * (1 - 1 / LIMIT_RATIO) * 0.6) / 20);
/** Tempo, em segundos, em que um parametro alcanca o valor novo. */
const GLIDE = 0.08, FADE = 0.5;
const POSE_MS = 30;
/** Folga da pagina, em ms, que ainda cabe gerar mais um som curto. */
const IDLE_SPARE_MS = 12;
const GESTURES = ['pointerup', 'touchend', 'click', 'keydown'] as const;

/** Volume pela distancia, em blocos: inteiro ate `near`, e zero em `far`. */
export function attenuation(distance: number, near: number, far: number): number {
  if (distance <= near) return 1;
  const left = Math.max(0, Math.min(1, (far - distance) / (far * 0.35)));
  return (near / distance) * left * left * (3 - 2 * left);
}

/** Uma variante ao acaso entre `count`, diferente da ultima. `random` de 0 a 1. */
export function pickVariant(count: number, last: number | undefined, random: number): number {
  if (last === undefined || last >= count || count < 2) return Math.floor(random * count);
  const pick = Math.floor(random * (count - 1));
  return pick < last ? pick : pick + 1;
}

/** Corte de agudos, em Hz: o ar come os agudos com a distancia, e a parede come quase tudo. */
export function cutoff(distance: number, occlusion: number): number {
  return Math.max(220, (18000 / (1 + (distance / 12) ** 1.5)) * (1 - occlusion) ** 2.2);
}

/**
 * Direcao da fonte vista de quem ouve: `x` direita, `y` cima, `z` atras. Dentro de `near` ela vai
 * para o centro, senao um passo ao lado de uma cachoeira a jogaria de um ouvido para o outro.
 */
export function direction(ear: Listener, source: Vec3Like, near: number): [number, number, number] {
  const dx = source.x - ear.x, dy = source.y - ear.y, dz = source.z - ear.z, d = Math.hypot(dx, dy, dz);
  if (d < 1e-6) return [0, 0, -1];
  const cos = Math.cos(ear.yaw), sin = Math.sin(ear.yaw), k = Math.min(1, d / near);
  return [((dx * cos - dz * sin) / d) * k, (dy / d) * k, ((dx * sin + dz * cos) / d) * k - (1 - k)];
}

/**
 * O som do jogo, na pagina: ouve o `SoundStage` do engine worker e toca em volta do jogador.
 *
 * O navegador so libera audio depois de um toque, clique ou tecla; ate la nada soa, e o que devia
 * estar tocando comeca nessa hora. Os sons sao gerados nas folgas da pagina.
 */
export class SpatialAudio {
  private readonly rate: number;
  private readonly scale: number;
  private readonly buffers = new Map<string, AudioBuffer[]>();
  private readonly lastVariant = new Map<string, number>();
  private readonly voices = new Map<string, Voice>();
  private readonly shots = new Set<Voice>();
  private readonly beds = new Map<string, Bed>();
  private readonly cleanup: Array<() => void> = [];

  private context: AudioContext | null = null;
  private master!: GainNode;
  private water!: BiquadFilterNode;
  private world!: GainNode;
  private echo!: GainNode;

  private ear: Listener = { x: 0, y: 0, z: 0, yaw: 0 };
  private frame: SoundFrame | null = null;
  private underwater = false;
  private volume: number;
  private duck = 1;
  private posedAt = 0;

  constructor(engine: EventEmitter, private readonly options: SpatialAudioOptions) {
    this.rate = options.sampleRate ?? 32000;
    this.scale = 1 / (options.voxelsPerBlock ?? 1);
    this.volume = options.volume ?? 1;

    this.cleanup.push(
      engine.on<SoundFrame>(SOUND_FRAME, (frame) => { this.frame = frame; this.apply(); }),
      engine.on<SoundShot>(SOUND_SHOT, (shot) => this.shoot(shot)),
      engine.on<Listener & { isUnderwater: boolean }>('stats', (stats) => this.pose(stats))
    );
    const unlock = () => this.unlock();
    for (const name of GESTURES) window.addEventListener(name, unlock, true);
    const visibility = () => { void (document.hidden ? this.context?.suspend() : this.context?.resume())?.catch(() => {}); };
    document.addEventListener('visibilitychange', visibility);
    this.cleanup.push(
      () => { for (const name of GESTURES) window.removeEventListener(name, unlock, true); },
      () => document.removeEventListener('visibilitychange', visibility)
    );
    this.prepare();
  }

  /** `running` quando o navegador ja liberou o som. */
  public get state(): AudioContextState | 'locked' {
    return this.context?.state ?? 'locked';
  }

  public setVolume(volume: number): void {
    this.volume = volume;
    this.applyMaster();
  }

  /** Abaixa tudo sem mudar o volume escolhido, por exemplo na pausa. 1 e o normal. */
  public setDuck(duck: number): void {
    this.duck = duck;
    this.applyMaster();
  }

  public destroy(): void {
    for (const undo of this.cleanup.splice(0)) undo();
    void this.context?.close().catch(() => {});
    this.context = null;
  }

  // ─── Preparo ─────────────────────────────────────────────────────────────

  private prepare(): void {
    const jobs = Object.entries(this.options.sounds).flatMap(([name, { variants = 1 }]) =>
      Array.from({ length: variants }, (_, variant) => ({ name, variant, variants })));
    const idle = (run: (deadline?: IdleDeadline) => void) => ('requestIdleCallback' in window ? requestIdleCallback(run, { timeout: 500 }) : setTimeout(run, 16));
    const make = () => {
      const job = jobs.shift();
      if (!job) return;
      const samples = this.options.sounds[job.name].make(this.rate, job.variant);
      const buffer = new AudioBuffer({ length: samples.length, sampleRate: this.rate });
      buffer.getChannelData(0).set(samples);
      const ready = this.buffers.get(job.name) ?? [];
      ready.push(buffer);
      this.buffers.set(job.name, ready);
    };
    const next = (deadline?: IdleDeadline) => {
      // Os curtos saem varios por folga; sem folga, um por vez.
      do make(); while (jobs.length > 0 && deadline && deadline.timeRemaining() > IDLE_SPARE_MS);
      if (jobs.length > 0) idle(next);
    };
    idle(next);
  }

  /** So dentro de um gesto. No iPhone uma ligacao interrompe o som, e o proximo toque o traz de volta. */
  private unlock(): void {
    if (!this.context) this.build();
    if (this.context!.state !== 'running' && !document.hidden) void this.context!.resume().catch(() => {});
  }

  /** world -> (eco) -> water -> master -> limitador. */
  private build(): void {
    const ctx = this.context = new AudioContext({ latencyHint: 'balanced' });
    const limiter = new DynamicsCompressorNode(ctx, { threshold: LIMIT_DB, knee: 0, ratio: LIMIT_RATIO, attack: 0.005, release: 0.25 });
    limiter.connect(new GainNode(ctx, { gain: LIMIT_TRIM })).connect(ctx.destination);
    this.master = new GainNode(ctx, { gain: 0 });
    this.master.connect(limiter);
    this.water = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000 });
    this.water.connect(this.master);
    this.world = new GainNode(ctx);
    this.world.connect(this.water);
    this.echo = new GainNode(ctx, { gain: 0 });
    this.world.connect(this.echo).connect(new ConvolverNode(ctx, { buffer: this.cave(ctx) })).connect(this.water);
    this.applyMaster();
    this.apply();
  }

  /** Resposta de uma camara de pedra: reflexos que somem em pouco mais de um segundo. */
  private cave(ctx: AudioContext): AudioBuffer {
    const buffer = new AudioBuffer({ length: Math.round(ctx.sampleRate * 1.4), sampleRate: ctx.sampleRate, numberOfChannels: 2 });
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c);
      let low = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        // Os agudos morrem primeiro.
        low += (Math.random() * 2 - 1 - low) * (0.6 - 0.5 * t);
        data[i] = low * Math.exp(-6 * t) * Math.min(1, i / 400);
      }
    }
    return buffer;
  }

  // ─── Estado ──────────────────────────────────────────────────────────────

  private applyMaster(): void {
    this.glide(this.master?.gain, this.volume * this.duck, 0.15);
  }

  private pose(stats: Listener & { isUnderwater: boolean }): void {
    this.ear = { x: stats.x, y: stats.y, z: stats.z, yaw: stats.yaw ?? 0 };
    if (!this.context) return;
    const now = performance.now();
    if (now - this.posedAt < POSE_MS) return;
    this.posedAt = now;
    if (stats.isUnderwater !== this.underwater) {
      this.underwater = stats.isUnderwater;
      this.glide(this.water.frequency, this.underwater ? 420 : 20000, 0.1);
    }
    for (const voice of this.voices.values()) this.place(voice);
    for (const voice of this.shots) this.place(voice);
  }

  private apply(): void {
    const { frame } = this;
    if (!this.context || !frame) return;
    const live = new Set<string>();
    for (const { id, sound, gain, occlusion, x, y, z } of frame.emitters) {
      const key = `${sound}|${id}`;
      let voice = this.voices.get(key);
      if (!voice) {
        const made = this.voice(sound, { x, y, z }, true);
        if (!made) continue;
        voice = made;
        this.voices.set(key, voice);
      }
      live.add(key);
      Object.assign(voice, { at: { x, y, z }, level: gain, occlusion });
      this.place(voice, 0.25);
    }
    for (const [key, voice] of this.voices) {
      if (live.has(key)) continue;
      this.voices.delete(key);
      this.glide(voice.gain.gain, 0, FADE);
      voice.source.stop(this.context.currentTime + FADE * 6);
    }
    for (const [sound, { level, tone = 1 }] of Object.entries(frame.beds)) {
      const bed = this.beds.get(sound) ?? this.bed(sound);
      if (!bed) continue;
      this.glide(bed.gain.gain, level * (this.options.sounds[sound].gain ?? 1), 0.3);
      this.glide(bed.filter.frequency, 250 * 2 ** (tone * 6), 0.3);
    }
    this.glide(this.echo.gain, 0.9 * (1 - frame.open) ** 1.5, FADE);
  }

  private shoot({ sound, x, y, z, gain = 1, rate = 1, variant, occlusion }: SoundShot): void {
    // Com o som ainda bloqueado o relogio esta parado: as notas se acumulariam para tocar juntas.
    if (this.context?.state !== 'running' || this.shots.size >= MAX_SHOTS) return;
    const voice = this.voice(sound, { x, y, z }, false, variant);
    if (!voice) return;
    Object.assign(voice, { level: gain, occlusion });
    voice.source.playbackRate.value = rate;
    this.shots.add(voice);
    const ended = voice.source.onended;
    voice.source.onended = (e) => { this.shots.delete(voice); ended?.call(voice.source, e); };
    this.place(voice, 0);
  }

  // ─── Nos ─────────────────────────────────────────────────────────────────

  private voice(sound: string, at: Vec3Like, loop: boolean, variant?: number): Voice | null {
    const design = this.options.sounds[sound], ready = this.buffers.get(sound);
    if (!design || !ready) return null;
    const pick = (variant ?? pickVariant(ready.length, this.lastVariant.get(sound), Math.random())) % ready.length;
    this.lastVariant.set(sound, pick);
    const ctx = this.context!, buffer = ready[pick];
    const source = new AudioBufferSourceNode(ctx, { buffer, loop });
    const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: 0.3 });
    const gain = new GainNode(ctx, { gain: 0 });
    // A distancia ja entrou no volume: o panner so cuida da direcao.
    const panner = new PannerNode(ctx, { panningModel: this.options.hrtf === false ? 'equalpower' : 'HRTF', distanceModel: 'linear', rolloffFactor: 0 });
    source.connect(filter).connect(gain).connect(panner).connect(this.world);
    source.onended = () => panner.disconnect();
    // Duas quedas com o mesmo som nao podem tocar em fase.
    source.start(0, loop ? Math.random() * buffer.duration : 0);
    return { source, filter, gain, panner, design, at, level: 1, occlusion: 0 };
  }

  /** Duas copias defasadas, uma de cada lado: som largo com um buffer so. */
  private bed(sound: string): Bed | null {
    const buffer = this.buffers.get(sound)?.[0], ctx = this.context!;
    if (!buffer) return null;
    const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 2000, Q: 0.3 }), gain = new GainNode(ctx, { gain: 0 });
    filter.connect(gain).connect(this.water);
    const sources = [-0.8, 0.8].map((pan, i) => {
      const source = new AudioBufferSourceNode(ctx, { buffer, loop: true, playbackRate: i ? 0.96 : 1 });
      source.connect(new StereoPannerNode(ctx, { pan })).connect(filter);
      source.start(0, buffer.duration * i * 0.5);
      return source;
    });
    const bed = { filter, gain, sources };
    this.beds.set(sound, bed);
    return bed;
  }

  private place(voice: Voice, glide = GLIDE): void {
    const { near = 2, far = 30, gain = 1 } = voice.design, { ear, scale } = this;
    const distance = Math.hypot(voice.at.x - ear.x, voice.at.y - ear.y, voice.at.z - ear.z) * scale;
    this.glide(voice.gain.gain, gain * voice.level * attenuation(distance, near, far) * (1 - 0.65 * voice.occlusion), glide);
    this.glide(voice.filter.frequency, cutoff(distance, voice.occlusion), glide);
    const [x, y, z] = direction(ear, voice.at, near / scale);
    this.glide(voice.panner.positionX, x, glide && GLIDE);
    this.glide(voice.panner.positionY, y, glide && GLIDE);
    this.glide(voice.panner.positionZ, z, glide && GLIDE);
  }

  private glide(param: AudioParam | undefined, value: number, seconds: number): void {
    if (!param || !this.context) return;
    if (seconds === 0) param.value = value;
    else param.setTargetAtTime(value, this.context.currentTime, seconds);
  }
}
