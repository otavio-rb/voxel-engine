import type { VoxelEngine } from '@voxel/engine';

/** Os sons e o clarao dos efeitos: buraco negro, explosao, raio e feixe. Tudo sintetizado, sem arquivos. */
export class EffectSounds {
  constructor(engine: VoxelEngine) {
    engine.on<{ x: number; y: number; z: number; radius: number }>('blackhole:merger', () => {
      this.playGravitationalWaveSound();
    });

    engine.on<{ position: any; radius: number; soundType?: string }>('explosion:occurred', ({ radius, soundType }) => {
      if (soundType === 'nuke') {
        this.triggerNuclearFlash();
        this.playNuclearSound();
      } else {
        this.playExplosionSound(radius);
      }
    });

    engine.on('beam:charging_start', () => {
      this.playKamehamehaChargeSound();
    });

    engine.on('beam:charging_stop', () => {
      this.stopKamehamehaChargeSound();
    });

    engine.on<{ type: string; origin: any; target: any; radius: number; charge?: number }>('beam:fired', ({ type, radius, charge }) => {
      if (type === 'lightning') {
        this.playLightningSound();
      } else if (type === 'laser') {
        this.playLaserSound();
      } else if (type === 'orbital') {
        this.playLightningSound();
        this.playExplosionSound(radius ?? 12);
      } else if (type === 'kamehameha') {
        this.playKamehamehaSound(charge ?? 1.0);
      }
    });
  }

  /** Alguns efeitos so se anunciam no chat. */
  public hear(text: string): void {
    if (text.includes('Singularidade')) {
      this.playSingularitySound();
    } else if (text.includes('espaguetificado')) {
      this.playSpaghettifySound();
    } else if (text.includes('Colapso') || text.includes('implodiu')) {
      this.playImplosionSound();
    } else if (text.includes('FUSÃO GRAVITACIONAL')) {
      this.playGravitationalWaveSound();
    }
  }

  private audioCtx: AudioContext | null = null;

  private getAudioContext(): AudioContext | null {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  private lastSoundTime = 0;

  private playSingularitySound(): void {
    try {
      if (performance.now() - this.lastSoundTime < 500) return;
      this.lastSoundTime = performance.now();

      const ctx = this.getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(32, now + 2.2);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(400, now);
      filter.frequency.exponentialRampToValueAtTime(80, now + 2.2);

      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.5);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 2.6);
    } catch {
      // Audio autoplay policy or hardware limitation
    }
  }

  private playSpaghettifySound(): void {
    try {
      if (performance.now() - this.lastSoundTime < 500) return;
      this.lastSoundTime = performance.now();

      const ctx = this.getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(600, now);
      osc.frequency.exponentialRampToValueAtTime(30, now + 0.9);

      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.1);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 1.2);
    } catch {
      // Ignore audio error
    }
  }

  private playImplosionSound(): void {
    try {
      if (performance.now() - this.lastSoundTime < 500) return;
      this.lastSoundTime = performance.now();

      const ctx = this.getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(50, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.3);
      osc.frequency.exponentialRampToValueAtTime(20, now + 1.8);

      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 2.0);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 2.1);
    } catch {
      // Ignore audio error
    }
  }

  private playGravitationalWaveSound(): void {
    try {
      const ctx = this.getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      // 1. Chirp de ondas gravitacionais (frequência sobe exponencialmente até a coalescência)
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(45, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 1.25);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.linearRampToValueAtTime(0.38, now + 1.2);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.45);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 1.5);

      // 2. Ringdown grave sub-bass do horizonte de eventos coalescido
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();

      subOsc.type = 'triangle';
      subOsc.frequency.setValueAtTime(75, now + 1.2);
      subOsc.frequency.exponentialRampToValueAtTime(28, now + 2.5);

      subGain.gain.setValueAtTime(0.001, now);
      subGain.gain.setValueAtTime(0.42, now + 1.2);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 2.6);

      subOsc.connect(subGain);
      subGain.connect(ctx.destination);

      subOsc.start(now + 1.2);
      subOsc.stop(now + 2.7);
    } catch {
      // Ignore audio error
    }
  }

  private playLightningSound(): void {
    try {
      const ctx = this.getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      // 1. Estalo elétrico inicial (alta frequência instantânea)
      const crackOsc = ctx.createOscillator();
      const crackGain = ctx.createGain();

      crackOsc.type = 'sawtooth';
      crackOsc.frequency.setValueAtTime(2400, now);
      crackOsc.frequency.exponentialRampToValueAtTime(120, now + 0.12);

      crackGain.gain.setValueAtTime(0.4, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      crackOsc.connect(crackGain);
      crackGain.connect(ctx.destination);

      crackOsc.start(now);
      crackOsc.stop(now + 0.2);

      // 2. Trovão retumbante no peito (sub-bass rumble)
      const thunderOsc = ctx.createOscillator();
      const thunderGain = ctx.createGain();

      thunderOsc.type = 'triangle';
      thunderOsc.frequency.setValueAtTime(85, now + 0.04);
      thunderOsc.frequency.exponentialRampToValueAtTime(22, now + 1.8);

      thunderGain.gain.setValueAtTime(0.001, now);
      thunderGain.gain.setValueAtTime(0.45, now + 0.05);
      thunderGain.gain.exponentialRampToValueAtTime(0.001, now + 1.9);

      thunderOsc.connect(thunderGain);
      thunderGain.connect(ctx.destination);

      thunderOsc.start(now + 0.04);
      thunderOsc.stop(now + 2.0);
    } catch {
      // Ignore audio error
    }
  }

  private playLaserSound(): void {
    try {
      const ctx = this.getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + 0.35);

      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.45);
    } catch {
      // Ignore audio error
    }
  }

  private playExplosionSound(radius: number = 5.0): void {
    try {
      const ctx = this.getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const scale = Math.min(2.5, Math.max(0.6, radius / 5.0));

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(110 * scale, now);
      osc.frequency.exponentialRampToValueAtTime(20, now + 0.6 * scale);

      gain.gain.setValueAtTime(0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8 * scale);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.85 * scale);
    } catch {
      // Ignore audio error
    }
  }

  private chargeAudioNodes: {
    osc: OscillatorNode;
    gain: GainNode;
    lfo: OscillatorNode;
    lfoGain: GainNode;
  } | null = null;

  private playKamehamehaChargeSound(): void {
    try {
      this.stopKamehamehaChargeSound();
      const ctx = this.getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();

      // Drone e subida contínua de pitch de Ki
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(95, now);
      osc.frequency.exponentialRampToValueAtTime(580, now + 3.0);

      // LFO para modulação trêmula de energia (14 Hz aumentando para 26 Hz)
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(14, now);
      lfo.frequency.linearRampToValueAtTime(26, now + 3.0);
      lfoGain.gain.setValueAtTime(0.12, now);

      lfo.connect(gain.gain);
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.4);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(350, now);
      filter.frequency.exponentialRampToValueAtTime(1200, now + 3.0);
      filter.Q.value = 3.5;

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      lfo.start(now);

      this.chargeAudioNodes = { osc, gain, lfo, lfoGain };
    } catch {
      // Audio error ignored
    }
  }

  private stopKamehamehaChargeSound(): void {
    if (!this.chargeAudioNodes) return;
    try {
      const ctx = this.getAudioContext();
      if (ctx) {
        const now = ctx.currentTime;
        this.chargeAudioNodes.gain.gain.linearRampToValueAtTime(0.001, now + 0.05);
        this.chargeAudioNodes.osc.stop(now + 0.06);
        this.chargeAudioNodes.lfo.stop(now + 0.06);
      }
    } catch {
      // Audio error ignored
    }
    this.chargeAudioNodes = null;
  }

  private playKamehamehaSound(charge = 1.0): void {
    try {
      const ctx = this.getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const power = Math.max(0.3, Math.min(2.0, charge));

      // 1. Rugido do Feixe de Plasma Ki (Sawtooth + Filtro Bandpass)
      const beamDuration = 1.0 + power * 1.0;
      const beamOsc = ctx.createOscillator();
      const beamFilter = ctx.createBiquadFilter();
      const beamGain = ctx.createGain();

      beamOsc.type = 'sawtooth';
      beamOsc.frequency.setValueAtTime(110 + power * 35, now);
      beamOsc.frequency.exponentialRampToValueAtTime(50, now + beamDuration);

      beamFilter.type = 'bandpass';
      beamFilter.frequency.setValueAtTime(800 + power * 350, now);
      beamFilter.frequency.exponentialRampToValueAtTime(280, now + beamDuration * 0.9);
      beamFilter.Q.value = 4.0;

      beamGain.gain.setValueAtTime(0.001, now);
      beamGain.gain.linearRampToValueAtTime(Math.min(0.65, 0.35 * power + 0.15), now + 0.06);
      beamGain.gain.setValueAtTime(0.35 * power, now + beamDuration * 0.5);
      beamGain.gain.exponentialRampToValueAtTime(0.001, now + beamDuration);

      beamOsc.connect(beamFilter);
      beamFilter.connect(beamGain);
      beamGain.connect(ctx.destination);

      beamOsc.start(now);
      beamOsc.stop(now + beamDuration + 0.05);

      // 2. Sub-bass estrondoso proporcional à carga
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = 'triangle';
      subOsc.frequency.setValueAtTime(65 + power * 20, now);
      subOsc.frequency.exponentialRampToValueAtTime(24, now + beamDuration * 1.1);

      subGain.gain.setValueAtTime(0.001, now);
      subGain.gain.linearRampToValueAtTime(Math.min(0.7, 0.4 * power + 0.1), now + 0.05);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + beamDuration * 1.1);

      subOsc.connect(subGain);
      subGain.connect(ctx.destination);

      subOsc.start(now);
      subOsc.stop(now + beamDuration * 1.15);

      // 3. Ruído branco filtrado (varredura sônica de pressão de ar)
      const bufferSize = Math.floor(ctx.sampleRate * Math.min(2.0, beamDuration));
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      const whiteNoise = ctx.createBufferSource();
      whiteNoise.buffer = noiseBuffer;

      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'lowpass';
      noiseFilter.frequency.setValueAtTime(1600 * power, now);
      noiseFilter.frequency.exponentialRampToValueAtTime(180, now + beamDuration * 0.9);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.25 * power, now + 0.08);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + beamDuration);

      whiteNoise.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(ctx.destination);

      whiteNoise.start(now);
      whiteNoise.stop(now + beamDuration + 0.05);
    } catch {
      // Audio error ignored
    }
  }

  private playNuclearSound(): void {
    try {
      const ctx = this.getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      // 1. Estalo e onda de choque de pressão do ar
      const flashOsc = ctx.createOscillator();
      const flashGain = ctx.createGain();
      flashOsc.type = 'sawtooth';
      flashOsc.frequency.setValueAtTime(3200, now);
      flashOsc.frequency.exponentialRampToValueAtTime(80, now + 0.18);
      flashGain.gain.setValueAtTime(0.5, now);
      flashGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      flashOsc.connect(flashGain);
      flashGain.connect(ctx.destination);
      flashOsc.start(now);
      flashOsc.stop(now + 0.25);

      // 2. Detonação atômica com grave profundo e reverberação sísmica de 4 segundos
      const nukeOsc = ctx.createOscillator();
      const nukeGain = ctx.createGain();
      nukeOsc.type = 'triangle';
      nukeOsc.frequency.setValueAtTime(75, now + 0.08);
      nukeOsc.frequency.exponentialRampToValueAtTime(14, now + 3.8);

      nukeGain.gain.setValueAtTime(0.001, now);
      nukeGain.gain.setValueAtTime(0.7, now + 0.12);
      nukeGain.gain.exponentialRampToValueAtTime(0.001, now + 4.2);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(380, now + 0.1);
      filter.frequency.exponentialRampToValueAtTime(45, now + 4.0);

      nukeOsc.connect(filter);
      filter.connect(nukeGain);
      nukeGain.connect(ctx.destination);

      nukeOsc.start(now + 0.08);
      nukeOsc.stop(now + 4.3);
    } catch {
      // Audio error ignored
    }
  }

  private triggerNuclearFlash(): void {
    const flashEl = document.getElementById('nuclear-flash-overlay');
    if (!flashEl) return;

    // Clarão ofuscante instantâneo branco puro
    flashEl.style.transition = 'none';
    flashEl.style.opacity = '0.98';

    // Fade out cinematográfico suave de 2.4 segundos
    setTimeout(() => {
      flashEl.style.transition = 'opacity 2.4s cubic-bezier(0.1, 0.8, 0.2, 1.0)';
      flashEl.style.opacity = '0';
    }, 70);
  }
}
