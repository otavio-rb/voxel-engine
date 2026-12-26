import { synth, type SoundDesign } from '@voxel/engine';
import { SPECIES, songOf, type Species } from './species';

/**
 * Os sons do mundo, todos gerados por codigo: nenhum arquivo para baixar nem licenca para cuidar.
 * Quem decide quando e onde cada um toca e `plugins/ambience.ts`.
 */
const { addTone, filter, level, mix, noise, swell } = synth;

type Random = () => number;
/** Aleatorio que se repete: o mesmo som em toda visita. */
const dice = (seed: number): Random => {
  const values = noise(4096, seed);
  let i = 0;
  return () => values[i++ % values.length] * 0.5 + 0.5;
};
const between = (r: Random, a: number, b: number) => a + (b - a) * r();

/** Bolhas estourando: cada uma e um pio curto que sobe. E o que faz agua soar como agua. */
function bubbles(out: Float32Array, rate: number, perSecond: number, low: number, high: number, gain: number, seed: number): void {
  const r = dice(seed), seconds = out.length / rate;
  for (let i = 0; i < perSecond * seconds; i++) {
    const hz = low * (high / low) ** r();
    addTone(out, rate, { at: r() * seconds, length: between(r, 0.02, 0.07) * (low / hz) ** 0.3, pitch: [hz, hz * between(r, 1.05, 1.5)], gain: gain * r() ** 2, attack: 0.08 });
  }
}

function waterfall(rate: number): Float32Array {
  const n = rate * 7, out = new Float32Array(n);
  // O peso da agua batendo no poco, o corpo do ruido e o chiado dos respingos.
  mix(out, level(swell(filter(noise(n, 11), rate, 'lowpass', 170), 0.35, [5, 11, 17], 1), 0.1), 0.6);
  mix(out, level(swell(filter(filter(noise(n, 12), rate, 'lowpass', 1100), rate, 'highpass', 180), 0.2, [9, 23, 31], 2), 0.1), 1);
  mix(out, level(swell(filter(filter(noise(n, 13), rate, 'highpass', 1800), rate, 'lowpass', 7500), 0.3, [13, 29, 47], 3), 0.1), 0.5);
  bubbles(out, rate, 160, 350, 1600, 0.09, 14);
  return level(out, 0.2);
}

function brook(rate: number): Float32Array {
  const n = rate * 9, out = new Float32Array(n);
  mix(out, level(swell(filter(filter(noise(n, 21), rate, 'bandpass', 700, 0.6), rate, 'highpass', 250), 0.5, [7, 16, 27], 4), 0.1), 0.35);
  mix(out, level(swell(filter(noise(n, 22), rate, 'bandpass', 3200, 0.7), 0.6, [11, 19, 37], 5), 0.1), 0.1);
  bubbles(out, rate, 34, 380, 1500, 0.34, 23);
  bubbles(out, rate, 14, 220, 520, 0.3, 24);
  return level(out, 0.13);
}

function wind(rate: number): Float32Array {
  const n = rate * 13, out = new Float32Array(n);
  mix(out, level(swell(filter(noise(n, 31), rate, 'lowpass', 260), 0.5, [2, 3, 7], 6), 0.1), 1);
  mix(out, level(swell(filter(noise(n, 32), rate, 'bandpass', 480, 1.4), 0.8, [3, 5, 8], 7), 0.1), 0.5);
  mix(out, level(swell(filter(noise(n, 33), rate, 'bandpass', 900, 2.2), 0.9, [2, 5, 11], 8), 0.1), 0.16);
  return level(out, 0.16);
}

/** Folhas roçando: chiado agudo e picotado. */
function leaves(rate: number): Float32Array {
  const n = rate * 11, out = filter(filter(noise(n, 41), rate, 'highpass', 2200), rate, 'lowpass', 8500);
  const grain = filter(noise(n, 42), rate, 'lowpass', 14);
  let peak = 0;
  for (const v of grain) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < n; i++) out[i] *= 0.25 + 0.75 * Math.abs(grain[i]) / peak;
  return level(swell(out, 0.5, [3, 5, 9], 9), 0.12);
}

type Song = (out: Float32Array, rate: number, r: Random) => void;

/** Cada especie com o seu jeito de cantar; cada variante e uma frase diferente dela. */
const SONGS: Record<Species, Song> = {
  /** Sabia: assobios redondos, sem pressa. */
  thrush: (out, rate, r) => {
    let at = 0.02;
    for (let i = 0, n = 4 + Math.floor(r() * 3); i < n; i++) {
      const hz = between(r, 1700, 2700), length = between(r, 0.14, 0.3);
      addTone(out, rate, { at, length, pitch: [hz, hz * between(r, 0.85, 1.3), hz * between(r, 0.8, 1.15)], gain: between(r, 0.6, 1), attack: 0.25, overtones: [0.12, 0.03] });
      at += length + between(r, 0.05, 0.16);
    }
  },
  /** Trinado: a mesma nota curta repetida, acelerando. */
  warbler: (out, rate, r) => {
    const hz = between(r, 3600, 4600), n = 9 + Math.floor(r() * 6);
    let at = 0.02, gap = 0.12;
    for (let i = 0; i < n; i++) {
      addTone(out, rate, { at, length: 0.055, pitch: [hz * 1.18, hz * 0.86], gain: 0.4 + 0.6 * (i / n), attack: 0.2, overtones: [0.06] });
      at += gap = Math.max(0.065, gap * 0.94);
    }
  },
  /** Chapim: duas ou tres notas claras, a segunda mais grave. */
  chickadee: (out, rate, r) => {
    const hz = between(r, 3300, 3900), fall = between(r, 0.8, 0.86);
    addTone(out, rate, { at: 0.02, length: 0.32, pitch: [hz * 1.02, hz, hz * 0.99], attack: 0.15 });
    addTone(out, rate, { at: 0.42, length: 0.4, pitch: [hz * fall * 1.02, hz * fall], gain: 0.85, attack: 0.15 });
    if (r() > 0.5) addTone(out, rate, { at: 0.88, length: 0.34, pitch: [hz * fall, hz * fall * 0.99], gain: 0.6, attack: 0.15 });
  },
  /** Pomba: grave e arrulhado, bom de longe. */
  dove: (out, rate, r) => {
    const hz = between(r, 470, 560);
    [[0.02, 0.22, 1], [0.32, 0.5, 1.12], [0.95, 0.32, 0.98], [1.38, 0.36, 0.96]].forEach(([at, length, up]) =>
      addTone(out, rate, { at, length, pitch: [hz * up * 0.94, hz * up, hz * up * 0.95], attack: 0.3, overtones: [0.18, 0.05], vibrato: [24, 0.012] }));
  }
};

/** Os cantos agudos parecem mais altos com a mesma energia: aqui todos chegam iguais ao ouvido. */
const SONG_GAIN: Record<Species, number> = { thrush: 0.38, warbler: 0.25, chickadee: 0.34, dove: 0.28 };

const song = (species: Species, i: number): SoundDesign => ({
  variants: 4, near: 3.5, far: 34, gain: SONG_GAIN[species],
  make: (rate, variant) => {
    const out = new Float32Array(Math.round(rate * 2));
    SONGS[species](out, rate, dice(500 + i * 40 + variant));
    return level(out, 0.12);
  }
});

export const SOUNDS: Record<string, SoundDesign> = {
  waterfall: { make: waterfall, near: 3, far: 34, gain: 0.42 },
  brook: { make: brook, near: 1.6, far: 13, gain: 0.27 },
  wind: { make: wind, gain: 0.25 },
  leaves: { make: leaves, gain: 0.2 },
  ...Object.fromEntries(SPECIES.map((species, i) => [songOf(species), song(species, i)]))
};
