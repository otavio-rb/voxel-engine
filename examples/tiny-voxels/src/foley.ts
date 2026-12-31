import { synth, type SoundDesign } from '@voxel/engine';
import { MATERIALS, touchOf, type Material, type Touch } from './content/materials';
import { between, dice, type Random } from './dice';

/**
 * Os sons do que o jogador faz e do que cai, tambem gerados por codigo. Quem decide quando cada um
 * toca e `plugins/foley.ts`.
 *
 * Um material e uma receita de quatro ingredientes: a pancada grave, o atrito, os graos que se soltam
 * e o que nele ressoa. Quebrar, por e pisar usam a mesma receita em doses diferentes.
 */
const { addTone, filter, noise } = synth;

/** Ruido numa faixa de Hz, que bate e some. `gain` e o volume medio do comeco. */
function hiss(out: Float32Array, rate: number, r: Random, at: number, seconds: number, low: number, high: number, gain: number, attack = 0.02): void {
  const n = Math.max(16, Math.round(seconds * rate)), start = Math.round(at * rate);
  const band = filter(filter(noise(n, Math.floor(r() * 1e6)), rate, 'highpass', low), rate, 'lowpass', high);
  let sum = 0;
  for (const v of band) sum += v * v;
  const scale = gain / (Math.sqrt(sum / n) || 1);
  for (let i = 0; i < n && start + i < out.length; i++) {
    const t = i / n, shape = t < attack ? t / attack : Math.exp(-4.5 * (t - attack) / (1 - attack)) * (1 - t);
    out[start + i] += band[i] * scale * shape;
  }
}

/** Algo que ressoa e se cala. `hz` pode cair ao longo do som. */
function ring(out: Float32Array, rate: number, at: number, hz: number, decay: number, gain: number, fall = 0): void {
  const start = Math.round(at * rate), n = Math.min(out.length - start, Math.round(decay * 6 * rate));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    phase += (hz * (1 - fall * Math.min(1, t / (decay * 3))) / rate) * Math.PI * 2;
    out[start + i] += Math.sin(phase) * gain * Math.exp(-t / decay) * Math.min(1, t / 0.0012);
  }
}

/** Gotas e bolhas: pios curtos que sobem, entre `from` e `to` segundos. */
function drops(out: Float32Array, rate: number, r: Random, count: number, from: number, to: number, low: number, high: number, gain: number): void {
  for (let i = 0; i < count; i++) {
    const hz = low * (high / low) ** r(), length = between(r, 0.025, 0.07);
    addTone(out, rate, { at: Math.min(between(r, from, to), out.length / rate - length - 0.01), length, pitch: [hz, hz * between(r, 1.1, 1.6)], gain: gain * (0.25 + 0.75 * r() ** 2), attack: 0.08 });
  }
}

const HEARING = 300, MOMENT = 0.05;
/** O instante mais alto, em 50 ms, sem os graves que o ouvido mal percebe. */
export function loudest(samples: Float32Array, rate: number): number {
  const heard = filter(Float32Array.from(samples), rate, 'highpass', HEARING), n = Math.round(rate * MOMENT);
  let sum = 0, most = 0;
  for (let i = 0; i < heard.length; i++) {
    sum += heard[i] ** 2 - (i >= n ? heard[i - n] ** 2 : 0);
    most = Math.max(most, sum);
  }
  return Math.sqrt(most / Math.min(n, heard.length));
}

/** Todos os sons saem daqui com o mesmo volume ao ouvido: quem os diferencia e `gain`. */
const EVEN = 0.1;
function even(out: Float32Array, rate: number): Float32Array {
  const tail = Math.round(rate * 0.03);
  for (let i = 1; i <= tail; i++) out[out.length - i] *= (i - 1) / tail;
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const gain = Math.min(EVEN / loudest(out, rate), 0.95 / peak);
  for (let i = 0; i < out.length; i++) out[i] *= gain;
  return out;
}

// ─── Materiais ─────────────────────────────────────────────────────────────

interface Recipe {
  /** Pancada: altura em Hz, duracao, volume. */
  thud?: [hz: number, seconds: number, gain: number];
  /** Atrito: faixa em Hz, duracao, volume, e quanto dele e subida. */
  rub?: [low: number, high: number, seconds: number, gain: number, attack: number];
  /** Pedacinhos: quantos, faixa em Hz, duracao de cada um, em quanto tempo se espalham, volume. */
  grains?: [count: number, low: number, high: number, seconds: number, spread: number, gain: number];
  /** Ressonancias: quantas, faixa em Hz, quanto duram, em quanto tempo se espalham, volume. */
  rings?: [count: number, low: number, high: number, decay: number, spread: number, gain: number];
}

const RECIPES: Record<Exclude<Material, 'water'>, Recipe> = {
  grass: { thud: [110, 0.09, 0.5], rub: [1300, 5200, 0.2, 0.5, 0.2], grains: [9, 900, 3800, 0.018, 0.2, 0.5] },
  dirt: { thud: [95, 0.12, 0.9], rub: [220, 1300, 0.15, 0.7, 0.04], grains: [14, 350, 2100, 0.014, 0.26, 0.5] },
  sand: { thud: [90, 0.07, 0.3], rub: [1800, 6500, 0.3, 0.7, 0.16], grains: [12, 2200, 7000, 0.02, 0.24, 0.35] },
  gravel: { thud: [120, 0.07, 0.4], rub: [900, 4200, 0.12, 0.3, 0.05], grains: [26, 1100, 5200, 0.009, 0.28, 0.9], rings: [8, 1500, 3400, 0.006, 0.24, 0.3] },
  snow: { thud: [130, 0.09, 0.4], rub: [500, 2600, 0.2, 0.5, 0.3], grains: [30, 700, 2900, 0.011, 0.17, 0.6] },
  stone: { thud: [140, 0.08, 0.8], rub: [700, 4200, 0.07, 0.7, 0.01], grains: [12, 900, 5000, 0.009, 0.28, 0.6], rings: [5, 650, 2500, 0.018, 0.012, 0.4] },
  brick: { thud: [170, 0.07, 0.7], rub: [600, 3400, 0.09, 0.6, 0.01], grains: [16, 800, 4200, 0.01, 0.3, 0.6], rings: [5, 850, 2100, 0.035, 0.05, 0.4] },
  wood: { thud: [150, 0.08, 0.7], rub: [500, 2600, 0.06, 0.4, 0.01], grains: [8, 900, 4200, 0.008, 0.16, 0.6], rings: [5, 190, 950, 0.045, 0.02, 0.6] },
  leaves: { rub: [2000, 7500, 0.26, 0.45, 0.25], grains: [20, 2300, 8000, 0.016, 0.26, 0.6] },
  glass: { rub: [2800, 9000, 0.05, 0.4, 0.01], grains: [10, 3500, 10000, 0.007, 0.25, 0.5], rings: [11, 1900, 6800, 0.06, 0.26, 0.3] },
  metal: { thud: [160, 0.06, 0.5], rub: [1200, 5000, 0.04, 0.4, 0.01], rings: [7, 420, 3600, 0.13, 0.008, 0.3] },
  cloth: { thud: [120, 0.1, 0.8], rub: [350, 2200, 0.2, 0.6, 0.2] }
};

/** Quanto de cada ingrediente entra: volume da pancada, tempo do resto, quantos graos, volume das ressonancias. */
const DOSES: Record<Touch, { thud: number; time: number; count: number; rings: number; seconds: number }> = {
  break: { thud: 1, time: 1, count: 1, rings: 1, seconds: 0.55 },
  place: { thud: 1.5, time: 0.4, count: 0.35, rings: 0.9, seconds: 0.32 },
  step: { thud: 1.1, time: 0.55, count: 0.45, rings: 0.4, seconds: 0.28 }
};

function touch(material: Exclude<Material, 'water'>, how: Touch, rate: number, r: Random): Float32Array {
  const { thud, rub, grains, rings } = RECIPES[material], dose = DOSES[how], out = new Float32Array(Math.round(rate * dose.seconds));
  const vary = (v: number, by = 0.12) => v * between(r, 1 - by, 1 + by), some = (count: number) => Math.max(1, Math.round(vary(count * dose.count, 0.2)));
  // O pe e um calcanhar e uma ponta: a segunda batida, mais fraca, e o que faz soar como passo.
  const heel = how === 'step' ? between(r, 0.045, 0.07) : 0;
  if (thud) {
    const [hz, seconds, gain] = thud;
    ring(out, rate, 0.002, vary(hz), seconds * 0.35, gain * dose.thud, 0.4);
    hiss(out, rate, r, 0, seconds, 30, hz * 4, gain * dose.thud * 0.6);
  }
  if (rub) {
    const [low, high, seconds, gain, attack] = rub;
    hiss(out, rate, r, 0, vary(seconds * dose.time), vary(low), vary(high), gain, attack);
    if (heel) hiss(out, rate, r, heel, vary(seconds * dose.time), vary(low), vary(high), gain * 0.55, attack);
  }
  if (grains) {
    const [count, low, high, seconds, spread, gain] = grains;
    for (let i = some(count); i > 0; i--) {
      // Mais juntos no comeco, e os ultimos a cair mais fracos.
      const late = r() ** 1.6, mid = low * (high / low) ** r();
      hiss(out, rate, r, late * spread * dose.time, vary(seconds, 0.4), mid * 0.7, mid * 1.5, gain * (1 - 0.75 * late) * between(r, 0.4, 1), 0.05);
    }
  }
  if (rings) {
    const [count, low, high, decay, spread, gain] = rings;
    for (let i = some(count); i > 0; i--) {
      const late = r();
      ring(out, rate, 0.001 + late * spread * dose.time, low * (high / low) ** r(), vary(decay, 0.3), gain * dose.rings * (1 - 0.5 * late) * between(r, 0.4, 1));
    }
  }
  return even(out, rate);
}

// ─── Agua, corpo e quedas ──────────────────────────────────────────────────

type Make = (rate: number, r: Random) => Float32Array;
const blank = (rate: number, seconds: number) => new Float32Array(Math.round(rate * seconds));

const wade: Make = (rate, r) => {
  const out = blank(rate, 0.5);
  hiss(out, rate, r, 0, 0.34, 350, between(r, 1500, 2300), 0.5, 0.25);
  hiss(out, rate, r, between(r, 0.1, 0.16), 0.24, 700, 3600, 0.2, 0.3);
  drops(out, rate, r, 9, 0.04, 0.4, 420, 1500, 0.4);
  return even(out, rate);
};

const pour: Make = (rate, r) => {
  const out = blank(rate, 0.55);
  hiss(out, rate, r, 0, 0.3, 300, 2400, 0.35, 0.1);
  drops(out, rate, r, 14, 0, 0.45, 300, 1300, 0.5);
  return even(out, rate);
};

const splash: Make = (rate, r) => {
  const out = blank(rate, 1.2);
  ring(out, rate, 0, between(r, 85, 110), 0.07, 0.8, 0.4);
  hiss(out, rate, r, 0, 0.5, 250, 2600, 0.8, 0.04);
  hiss(out, rate, r, 0.05, 0.9, 1500, 6500, 0.4, 0.12);
  drops(out, rate, r, 34, 0.08, 1.05, 330, 1700, 0.35);
  return even(out, rate);
};

const emerge: Make = (rate, r) => {
  const out = blank(rate, 1);
  hiss(out, rate, r, 0, 0.5, 500, 3400, 0.35, 0.3);
  drops(out, rate, r, 24, 0.08, 0.9, 600, 2300, 0.4);
  return even(out, rate);
};

const stroke: Make = (rate, r) => {
  const out = blank(rate, 0.8);
  hiss(out, rate, r, 0, 0.7, 260, between(r, 1000, 1500), 0.5, 0.4);
  drops(out, rate, r, 10, 0.15, 0.65, 260, 900, 0.3);
  return even(out, rate);
};

const jump: Make = (rate, r) => {
  const out = blank(rate, 0.22);
  hiss(out, rate, r, 0, 0.2, 450, between(r, 1900, 2600), 0.5, 0.4);
  ring(out, rate, 0.004, 120, 0.02, 0.3, 0.3);
  return even(out, rate);
};

const land: Make = (rate, r) => {
  const out = blank(rate, 0.4);
  ring(out, rate, 0, between(r, 80, 100), 0.05, 1, 0.45);
  hiss(out, rate, r, 0, 0.16, 60, 700, 0.8);
  hiss(out, rate, r, 0.03, 0.22, 500, 2400, 0.18, 0.2);
  return even(out, rate);
};

/** Fibra que prende e solta, cada vez mais depressa, ate o estalo. */
const creak: Make = (rate, r) => {
  const out = blank(rate, 2), voices = [between(r, 260, 340), between(r, 620, 760), between(r, 1150, 1450)], end = 1.45;
  for (let at = 0.02, gap = 0.034; at < end; at += gap * between(r, 0.8, 1.2)) {
    const t = at / end;
    gap = 0.034 - 0.022 * t + 0.008 * Math.sin(t * 17);
    voices.forEach((hz, i) => ring(out, rate, at, hz * (1 + 0.18 * t), 0.012, (0.12 + 0.3 * t) * between(r, 0.6, 1) / (1 + i * 0.7)));
  }
  for (let i = 0; i < 7; i++) {
    const at = end - 0.12 + 0.35 * r();
    hiss(out, rate, r, at, 0.014, 800, 4800, between(r, 0.6, 1.3), 0.03);
    ring(out, rate, at, between(r, 220, 800), 0.03, between(r, 0.3, 0.6));
  }
  return even(out, rate);
};

/** A arvore no chao: o tronco, os galhos que quebram e a copa que assenta. */
const treefall: Make = (rate, r) => {
  const out = blank(rate, 2);
  ring(out, rate, 0, between(r, 58, 72), 0.14, 1.3, 0.35);
  hiss(out, rate, r, 0, 0.45, 40, 420, 1);
  hiss(out, rate, r, 0, 1.7, 1500, 6500, 0.6, 0.07);
  for (let i = 0; i < 20; i++) {
    const late = r() ** 1.5, at = late * 0.9, gain = 1 - 0.7 * late;
    hiss(out, rate, r, at, 0.013, 900, 4600, gain * between(r, 0.5, 1.2), 0.03);
    ring(out, rate, at, between(r, 180, 900), 0.03, gain * between(r, 0.15, 0.4));
  }
  return even(out, rate);
};

const explosion: Make = (rate, r) => {
  const out = blank(rate, 2.4);
  ring(out, rate, 0, 62, 0.25, 1.3, 0.5);
  hiss(out, rate, r, 0, 0.12, 300, 3500, 0.9, 0.01);
  hiss(out, rate, r, 0, 2, 30, 500, 1.1);
  for (let i = 0; i < 26; i++) hiss(out, rate, r, between(r, 0.2, 1.7), 0.014, 500, 3000, 0.25 * r(), 0.05);
  return even(out, rate);
};

// ─── Volumes ───────────────────────────────────────────────────────────────

/** Passo abaixo de por, e por abaixo de quebrar: o que mais se repete e o mais discreto. */
const TOUCHES: Record<Touch, Pick<SoundDesign, 'variants' | 'gain' | 'near' | 'far'>> = {
  break: { variants: 5, gain: 0.42, near: 3, far: 26 },
  place: { variants: 4, gain: 0.3, near: 3, far: 22 },
  step: { variants: 6, gain: 0.17, near: 2.5, far: 16 }
};
const WATER: Record<Touch, Make> = { break: pour, place: pour, step: wade };

const design = (seed: number, make: Make, spec: Omit<SoundDesign, 'make'>): SoundDesign =>
  ({ ...spec, make: (rate, variant) => make(rate, dice(seed * 977 + variant * 131)) });

const touches = (Object.keys(TOUCHES) as Touch[]).flatMap((how, t) => MATERIALS.map((material, m) => [
  touchOf(how, material),
  design(100 + t * 20 + m, material === 'water' ? WATER[how] : (rate, r) => touch(material, how, rate, r), TOUCHES[how])
] as const));

export const FOLEY: Record<string, SoundDesign> = {
  ...Object.fromEntries(touches),
  jump: design(170, jump, { variants: 4, gain: 0.14, near: 2.5, far: 12 }),
  land: design(171, land, { variants: 4, gain: 0.42, near: 2.5, far: 26 }),
  splash: design(172, splash, { variants: 4, gain: 0.42, near: 3, far: 28 }),
  emerge: design(173, emerge, { variants: 4, gain: 0.2, near: 3, far: 18 }),
  stroke: design(174, stroke, { variants: 5, gain: 0.17, near: 2.5, far: 16 }),
  creak: design(175, creak, { variants: 3, gain: 0.42, near: 5, far: 42 }),
  treefall: design(176, treefall, { variants: 3, gain: 0.7, near: 5, far: 55 }),
  explosion: design(177, explosion, { variants: 3, gain: 1, near: 6, far: 70 })
};
