import RNG from '../utils/rng';

/**
 * Pecas para gerar som por codigo, em arrays comuns: rodam em qualquer thread e no Node.
 *
 * As que terminam em laco (`noise`, `filter`, `swell`) tratam o array como um circulo: o fim emenda
 * no comeco sem estalo, porque o filtro da uma volta de aquecimento antes de gravar.
 */
export type FilterKind = 'lowpass' | 'highpass' | 'bandpass';

/** Ruido branco entre -1 e 1. */
export function noise(length: number, seed: number): Float32Array {
  const rng = new RNG(seed), out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = rng.random() * 2 - 1;
  return out;
}

/** Filtro de segunda ordem, no proprio array. `frequency` em Hz. */
export function filter(samples: Float32Array, rate: number, kind: FilterKind, frequency: number, q = 0.707): Float32Array {
  const w = 2 * Math.PI * Math.min(0.49, frequency / rate), cos = Math.cos(w), alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
  const edge = kind === 'lowpass' ? 1 - cos : 1 + cos;
  const b0 = (kind === 'bandpass' ? alpha : edge / 2) / a0;
  const b1 = (kind === 'bandpass' ? 0 : kind === 'lowpass' ? edge : -edge) / a0;
  const b2 = kind === 'bandpass' ? -b0 : b0;
  const a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const step = (x: number) => {
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
  // O aquecimento passa pelo fim do array: o estado na primeira amostra e o de quem ja vinha tocando.
  for (let i = Math.max(0, samples.length - Math.round(rate / 4)); i < samples.length; i++) step(samples[i]);
  for (let i = 0; i < samples.length; i++) samples[i] = step(samples[i]);
  return samples;
}

/** Sobe e desce o volume devagar, entre `1 - depth` e 1, com voltas inteiras dentro do laco. */
export function swell(samples: Float32Array, depth: number, turns: readonly number[], seed: number): Float32Array {
  const rng = new RNG(seed), phases = turns.map(() => rng.random() * Math.PI * 2);
  for (let i = 0; i < samples.length; i++) {
    let wave = 0;
    for (let k = 0; k < turns.length; k++) wave += Math.sin((i / samples.length) * Math.PI * 2 * turns[k] + phases[k]);
    samples[i] *= 1 - depth * (0.5 + 0.5 * wave / turns.length);
  }
  return samples;
}

/** Soma `other * gain` em `into`. */
export function mix(into: Float32Array, other: Float32Array, gain: number): Float32Array {
  for (let i = 0; i < into.length; i++) into[i] += other[i] * gain;
  return into;
}

export interface Tone {
  /** Inicio e duracao, em segundos. */
  at: number;
  length: number;
  /** Altura em Hz ao longo da nota, em pontos igualmente espacados. */
  pitch: readonly number[];
  gain?: number;
  /** Quanto da nota e subida de volume, de 0 a 1; o resto e queda. */
  attack?: number;
  /** Harmonicos depois do fundamental, em volume relativo. */
  overtones?: readonly number[];
  /** Tremor da altura: Hz por segundo e fracao da altura. */
  vibrato?: readonly [rate: number, depth: number];
}

/** Soma uma nota. O que passa do fim volta ao comeco, entao tambem serve dentro de um laco. */
export function addTone(samples: Float32Array, rate: number, tone: Tone): void {
  const { pitch, gain = 1, attack = 0.2, overtones = [], vibrato } = tone;
  const start = Math.round(tone.at * rate), length = Math.max(1, Math.round(tone.length * rate));
  let phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / length, p = t * (pitch.length - 1), k = Math.min(pitch.length - 1, Math.floor(p)), next = pitch[Math.min(pitch.length - 1, k + 1)];
    let hz = pitch[k] + (next - pitch[k]) * (p - k);
    if (vibrato) hz *= 1 + vibrato[1] * Math.sin((i / rate) * Math.PI * 2 * vibrato[0]);
    phase += (hz / rate) * Math.PI * 2;
    let v = Math.sin(phase);
    for (let h = 0; h < overtones.length; h++) if (hz * (h + 2) < rate / 2) v += overtones[h] * Math.sin(phase * (h + 2));
    const edge = t < attack ? t / attack : (1 - t) / (1 - attack);
    samples[(start + i) % samples.length] += v * gain * edge * edge * (3 - 2 * edge);
  }
}

/** Leva o volume medio (RMS) a `level`, sem deixar nenhum pico passar de 0,98. */
export function level(samples: Float32Array, rms: number): Float32Array {
  let sum = 0, peak = 0;
  for (const v of samples) { sum += v * v; peak = Math.max(peak, Math.abs(v)); }
  if (peak === 0) return samples;
  const gain = Math.min(rms / Math.sqrt(sum / samples.length), 0.98 / peak);
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return samples;
}
