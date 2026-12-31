import { occlusion, openness, type AcousticWorld, type Vec3Like } from './acoustics';

/** Um som que dura, num ponto do mundo (em voxels). */
export interface SoundEmitter extends Vec3Like {
  /** Nome de um som de `SpatialAudioOptions.sounds`. */
  sound: string;
  gain?: number;
}

/** Um som em toda a volta do jogador, como o vento. */
export interface SoundBed {
  /** Volume, de 0 a 1. */
  level: number;
  /** De 0 (abafado) a 1 (aberto). */
  tone?: number;
}

export interface PlayOptions {
  gain?: number;
  /** Velocidade: 2 toca uma oitava acima. */
  rate?: number;
  /** Qual variante; sem isto, uma ao acaso, nunca a mesma duas vezes seguidas. */
  variant?: number;
}

/** O estado inteiro do som, do engine worker para a pagina. Perder um nao faz falta. */
export interface SoundFrame {
  emitters: Array<Required<SoundEmitter> & { id: string; occlusion: number }>;
  beds: Record<string, SoundBed>;
  /** Ver `openness`. */
  open: number;
}
export interface SoundShot extends Vec3Like, PlayOptions { sound: string; occlusion: number }

export const SOUND_FRAME = 'audio:frame', SOUND_SHOT = 'audio:play';
const FRAME_MS = 100;

/**
 * O lado do som que conhece o mundo: `ctx.sound`, no engine worker.
 *
 * Plugins dizem o que soa e onde; aqui se mede o que ha entre a fonte e o ouvido, e a pagina
 * (`SpatialAudio`) toca. Sem uso, nao custa nem manda nada.
 */
export class SoundStage {
  private readonly emitters = new Map<string, SoundEmitter>();
  private readonly beds = new Map<string, SoundBed>();
  private elapsed = 0;
  private used = false;
  /** Fracao de ceu aberto sobre o ouvido na ultima medida: 1 no campo, 0 numa caverna. */
  public open = 1;

  constructor(
    private readonly world: AcousticWorld,
    /** Onde esta quem ouve, em voxels: a posicao da camera. */
    public readonly ear: Vec3Like,
    private readonly send: (event: string, payload: SoundFrame | SoundShot) => void
  ) {}

  /** Toca uma vez, num ponto do mundo. */
  public play(sound: string, at: Vec3Like, options: PlayOptions = {}): void {
    this.send(SOUND_SHOT, { sound, x: at.x, y: at.y, z: at.z, ...options, occlusion: occlusion(this.world, this.ear, at) });
  }

  /** Liga um som que dura, ou muda o que ja toca com este `id`. */
  public set(id: string, emitter: SoundEmitter): void {
    this.used = true;
    this.emitters.set(id, emitter);
  }

  public stop(id: string): void {
    this.emitters.delete(id);
  }

  /** Som em toda a volta. Com `level` 0 ele se cala. */
  public setBed(sound: string, bed: SoundBed): void {
    this.used = true;
    this.beds.set(sound, bed);
  }

  /** Chamado pelo runtime a cada tick. */
  public update(deltaMs: number): void {
    if (!this.used || (this.elapsed += deltaMs) < FRAME_MS) return;
    this.elapsed = 0;
    this.open = openness(this.world, this.ear);
    const emitters: SoundFrame['emitters'] = [];
    for (const [id, { sound, x, y, z, gain = 1 }] of this.emitters) {
      emitters.push({ id, sound, x, y, z, gain, occlusion: occlusion(this.world, this.ear, { x, y, z }) });
    }
    this.send(SOUND_FRAME, { emitters, beds: Object.fromEntries(this.beds), open: this.open });
  }
}
