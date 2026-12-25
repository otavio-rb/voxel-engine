import type { Column, Pond } from './shape';
import { clamp, lerp, smoothstep, value2, value3 } from './noise';
import { COATS, Plan } from './plan';
import { TONE as T } from './palette';
import { Dice } from './noise';

/**
 * Uma cachoeira: paredao, riacho em cima, queda, bacia e o riacho que leva a agua ate um lago.
 *
 * Medidas em metros, num referencial proprio: `u` cresce no sentido da agua, com zero no pe da
 * parede, e `v` e para o lado. A queda olha sempre para um dos quatro eixos do mundo, para a lamina
 * ficar lisa em vez de serrilhada.
 */
export interface Fall {
  x: number; z: number;
  /** Sentido da agua: um dos quatro eixos. */
  fx: number; fz: number;
  /** Nivel da agua em cima, na bacia e no lago. */
  high: number; low: number; end: number;
  /** Meia largura da lamina. */
  half: number;
  /** O riacho de saida, da bacia ao lago, com a distancia percorrida em cada ponto. */
  out: { u: number; v: number; at: number }[];
  /** Onde o riacho de saida desce um degrau, em distancia percorrida. */
  steps: number[];
  pond: Pond;
  salt: number;
}

/** Riacho de cima: do olho d'agua ate a borda. */
const HEAD = -8.5, HEAD_R = 1.35;
/** Bacia, em `u`, e raios. */
const POOL_U = 1.3, POOL_RU = 2.1, POOL_RV = 2.6;
/** Largura da face da queda de um degrau do riacho. */
const STEP = 0.13;
/** Ate onde o terreno muda: atras, dos lados e na frente. */
export const FALL_REACH = 27;

export const toLocal = (f: Fall, x: number, z: number): [number, number] =>
  [(x - f.x) * f.fx + (z - f.z) * f.fz, -(x - f.x) * f.fz + (z - f.z) * f.fx];
export const toWorld = (f: Fall, u: number, v: number): [number, number] =>
  [f.x + u * f.fx - v * f.fz, f.z + u * f.fz + v * f.fx];

/** Traca a saida: serpenteia da bacia ao meio do lago, com tres degraus antes da margem. */
export function traceOutlet(f: Omit<Fall, 'out' | 'steps'>, d: Dice): Pick<Fall, 'out' | 'steps'> {
  const goal = (f.pond.x - f.x) * f.fx + (f.pond.z - f.z) * f.fz, start = POOL_U + POOL_RU * 0.6;
  const n = Math.ceil((goal - start) / 0.4), bend = d.range(0.8, 1.3) * (d.chance(0.5) ? 1 : -1), waves = d.range(0.75, 1.1);
  const out: Fall['out'] = [];
  let at = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = lerp(start, goal, t), v = Math.sin(t * Math.PI) * bend * Math.sin(t * Math.PI * 2 * waves);
    if (i) at += Math.hypot(u - out[i - 1].u, v - out[i - 1].v);
    out.push({ u, v, at });
  }
  const from = POOL_RU * 0.55, to = goal - start - f.pond.r * 1.45;
  return { out, steps: [0.08, 0.36, 0.64].map(t => from + (to - from) * t) };
}

/** Se um ponto esta na area que a cachoeira toma para si, com `margin` metros de folga. */
export function inFall(f: Fall, x: number, z: number, margin: number): boolean {
  const [u, v] = toLocal(f, x, z);
  if (u > -17 - margin && u < 5 + margin && Math.abs(v) < 12 + margin) return true;
  if (Math.hypot(x - f.pond.x, z - f.pond.z) < f.pond.r * 1.5) return false;
  return f.out.some(p => Math.hypot(p.u - u, p.v - v) < 1.6 + margin);
}

/** Perto demais da agua, ou na frente da vista: nada de arvore. */
export function inFallView(f: Fall, x: number, z: number): boolean {
  const [u, v] = toLocal(f, x, z);
  return (u > -10.5 && u < 0 && Math.abs(v) < 2.6) || (u >= 0 && u < 6 && Math.abs(v) < 5) ||
    (u >= 6 && u < f.out[f.out.length - 1].u && Math.abs(v) < 3.6);
}

/** Quantos degraus do riacho de saida ficaram para tras. */
function passed(f: Fall, at: number): number {
  let n = 0;
  while (n < f.steps.length && at >= f.steps[n]) n++;
  return n;
}

const heading = (f: Fall, u: number, v: number) =>
  ((Math.round(Math.atan2(u * f.fz + v * f.fx, u * f.fx - v * f.fz) / (Math.PI / 4)) % 8) + 8) % 8;

/** Rochas dentro da bacia e na beira: `u`, `v`, raio e altura acima da agua. */
const ROCKS: readonly (readonly [number, number, number, number])[] = [
  [0.75, 1.95, 0.62, 0.42], [1.7, 2.35, 0.5, 0.26], [0.65, -2.05, 0.7, 0.5], [2.35, -1.75, 0.45, 0.2], [2.95, 1.25, 0.38, 0.16], [1.5, -2.6, 0.5, 0.55]
];

/** Codigos de `Column.flow`: 0 parada, 1 a 8 corrente, 9 a 16 revolta, 17 olho d'agua. */
export const FLOW_RUN = 1, FLOW_CHURN = 9, FLOW_SOURCE = 17;

/** Aplica a cachoeira a uma coluna ja calculada. Devolve sem mexer onde ela nao chega. */
export function shapeFall(f: Fall, x: number, z: number, c: Column): void {
  const [u, v] = toLocal(f, x, z), side = Math.abs(v);
  if (u < -FALL_REACH || side > 18 || u > f.out[f.out.length - 1].u) return;
  const { high, low, salt } = f, natural = c.ground;
  const fine = value2(x / 0.45, z / 0.45, salt + 1) - 0.5, broad = value2(x / 1.5, z / 1.5, salt + 2) - 0.5;

  // ─── Relevo: um degrau de pedra em ferradura, que morre para os lados e desce devagar para tras ───
  const away = smoothstep(f.half + 0.12, f.half + 1.3, side);
  const wall = away * (0.32 + 0.042 * Math.min(side, 11) ** 2 * 0.8 + broad * 1.3 + fine * 0.35);
  const lift = (1 - smoothstep(6.5, 16.5, side + broad * 2)) * (1 - smoothstep(10.5, 25, -u));
  const d = u - wall;
  const top = natural < high + 0.3 || u > -11 ? lerp(natural, high + 0.32 + 0.14 * broad + 0.012 * side * side * 0.3, lift) : natural;

  // Bacia
  const pu = (u - POOL_U) / POOL_RU, pv = v / POOL_RV;
  const pool = Math.hypot(pu, pv) + (value2(x / 0.9, z / 0.9, salt + 3) - 0.5) * 0.3;
  const rim = Math.max(0, pool - 1) * 2.2;
  let floor = natural;
  if (rim < 7) {
    floor = Math.min(floor, low + 0.2 + rim * 0.42 + fine * 0.08);
    floor = Math.max(floor, Math.min(low + 0.14, low + 0.14 - (rim - 1.2) * 0.5));
  }

  let ground = floor, rock = 0, wet = 0, bare = 0;
  if (lift > 0.02 && u < 14) {
    if (d < 0) {
      ground = top;
      // Beirada: pedra nua que aflora, e grama dali para tras.
      bare = lift * (1 - smoothstep(0.5, 1.5, -d + broad));
    } else {
      // Patamares: a parede desce em blocos, mais altos em cima.
      const width = 0.15 + away * (1.15 + broad * 0.7), t = clamp(1 - d / width + fine * 0.25 * away, 0, 1);
      const ledge = away > 0.01 ? Math.floor(t * 5 + value2(v / 0.8, salt % 997, salt + 5) * 0.9) / 5 : 0;
      if (top > floor) ground = lerp(floor, top - 0.25 * away, clamp(ledge, 0, 0.94));
      bare = lift * (1 - smoothstep(width + 0.2, width + 1.4, d + broad * 0.6));
    }
    rock = clamp(bare * 1.7, 0, 1) * smoothstep(0.12, 0.3, lift);
    wet = (1 - smoothstep(f.half + 0.4, f.half + 4, side)) * smoothstep(-1.5, 0, u);
  }

  let water = -Infinity, drop = -Infinity, flow = 0, shore = Math.max(c.shore, 0);
  if (pool < 2.2 && d > -0.2) shore = Math.min(shore, Math.max(1.03, pool));

  // ─── Riacho de cima ───
  if (u < 0 && u > HEAD - HEAD_R * 2.4) {
    const calm = smoothstep(-0.4, -3, u), k = 0.62;
    const centre = calm * 0.95 * Math.sin(u * k + salt % 7), slope = calm * 0.95 * k * Math.cos(u * k + salt % 7);
    const half = lerp(f.half, 0.55, calm), wob = (value2(x / 0.6, z / 0.6, salt + 4) - 0.5) * 0.32 * calm;
    let e = u > HEAD ? (Math.abs(v - centre) + wob) / half : 9;
    const spring = (Math.hypot(u - HEAD, v - 0.95 * Math.sin(HEAD * k + salt % 7)) + wob) / HEAD_R;
    const source = spring < 1;
    e = Math.min(e, spring);
    if (e < 1) {
      water = high;
      ground = high - 0.13 - (source ? 0.5 : 0.26) * (1 - e * e) * smoothstep(-0.05, -0.7, u);
      flow = source ? FLOW_SOURCE : FLOW_RUN + heading(f, 1, slope);
      shore = 0.62 + 0.38 * e;
      rock = u > -0.9 ? 1 : 0;
      wet = 1;
    } else if (e < 3) {
      const bank = (e - 1) * half;
      ground = Math.max(high + 0.1, Math.min(ground, high + 0.14 + bank * 0.7));
      shore = Math.min(shore, Math.max(1.03, e));
      if (bank < 0.35 && u > -2.2) { rock = 1; wet = 0.8; }
    }
  }

  // ─── Lamina e bacia ───
  if (u >= 0 && pool < 1.02 && lift > 0.5) {
    const sheet = side < f.half && u < 0.1 + 0.1 * value2(v / 0.35 + 40, salt % 991, salt + 6);
    let bed = low - 0.22 - 1.4 * smoothstep(1, 0.35, pool) - 0.1 * (fine + 0.5);
    if (!sheet) {
      for (const [ru, rv, r, h] of ROCKS) {
        const q = Math.hypot(u - ru, v - rv) / r + fine * 0.35;
        if (q < 1) { const lump = low + h * Math.sqrt(1 - q * q) - 1.3 * q * q; if (lump > bed) { bed = lump; rock = 1; wet = 1; } }
      }
      // So os patamares da parede, e nunca no pe da lamina: ali a agua que cai bateria em pedra.
      if (away > 0.06 && ground > low + 0.35 && d < 0.15 + away * 1.9) bed = Math.max(bed, ground);
      if (pool >= 1) bed = Math.max(bed, low + 0.12);
    }
    ground = bed;
    if (bed < low) {
      water = low;
      shore = Math.min(0.95, pool);
      // Foge de onde a queda bate, para os lados, e depois se junta na direcao da saida.
      const du = u + 0.1, dv = Math.sign(v) * Math.max(0, side - f.half * 0.6), far = Math.hypot(du, dv), pull = smoothstep(1.1, 2.5, far);
      const gu = f.out[0].u + 0.9 - u, gv = f.out[0].v - v, g = Math.hypot(gu, gv) + 1e-6, r = Math.hypot(du, dv) + 1e-6;
      const h = heading(f, (du / r) * (1 - pull) + (gu / g) * pull * 1.4, (dv / r) * (1 - pull) + (gv / g) * pull * 1.4);
      flow = (far + fine * 0.5 + broad * 0.4 < 0.95 && side < f.half + 0.8 ? FLOW_CHURN : FLOW_RUN) + h;
      if (sheet) { water = high; drop = low; }
    }
  }

  // ─── Riacho de saida ───
  if (u > f.out[0].u && c.shore >= 1 && !(water > -Infinity)) {
    let best = Infinity, at = 0, du = 1, dv = 0;
    for (let i = 1; i < f.out.length; i++) {
      const a = f.out[i - 1], b = f.out[i], eu = b.u - a.u, ev = b.v - a.v, l = b.at - a.at;
      const t = clamp(((u - a.u) * eu + (v - a.v) * ev) / (l * l), 0, 1), q = Math.hypot(u - a.u - eu * t, v - a.v - ev * t);
      if (q < best) { best = q; at = a.at + l * t; du = eu; dv = ev; }
    }
    // Na foz o riacho se abre e se junta ao lago.
    const mouth = smoothstep(2, 1.05, c.shore) * smoothstep(0.3, 1.4, at - f.steps[f.steps.length - 1]);
    const half = 0.52 + 0.24 * value2(at / 1.1, 7, salt + 8) + 1.5 * mouth, dist = best + (value2(x / 0.5, z / 0.5, salt + 9) - 0.5) * 0.28;
    const fall = (low - f.end) / f.steps.length;
    const done = passed(f, at), level = done === f.steps.length ? f.end : low - fall * done;
    const falling = done > 0 && at - f.steps[done - 1] < STEP, before = falling ? level + fall : level;
    if (dist < half) {
      const e = dist / half, near = done < f.steps.length && f.steps[done] - at < 0.3;
      ground = level - 0.12 - (near ? 0.03 : 0.24 * (1 - e * e));
      water = before;
      drop = falling ? level : -Infinity;
      flow = (done > 0 && at - f.steps[done - 1] < 0.5 ? FLOW_CHURN : FLOW_RUN) + heading(f, du, dv);
      shore = 0.62 + 0.38 * Math.max(0, e);
      rock = 0;
      wet = 0;
    } else if (dist < half + 2.4) {
      const bank = dist - half;
      ground = Math.min(ground, before + 0.13 + bank * 0.6);
      if (bank < 0.6) ground = Math.max(ground, before + 0.09);
      shore = Math.min(shore, 1.03 + bank);
    }
  }

  if (ground === natural && water === -Infinity && rock === 0) return;
  c.ground = ground;
  if (water > -Infinity || c.shore >= 1) { c.water = water; c.drop = drop; c.flow = flow; c.shore = shore; }
  c.rock = Math.max(rock, lift > 0.3 ? 0 : c.rock * (1 - lift));
  c.wet = wet;
  if (lift > 0.1 || shore < 2) c.path = 0;
}

const WET = { tones: [T.stoneDark, T.stoneDark, T.stoneMid, T.stoneMoss, T.mossDeep], core: T.stoneMid };
const MOSS = { tones: [T.mossDeep, T.mossDeep, T.mossBright, T.leafGreen], core: T.mossDeep };
const VINE = { tones: [T.leafDark, T.mossDeep, T.leafGreen, T.leafLight], core: T.leafDark };

/** Pedras soltas, almofadas de musgo e trepadeiras em volta da agua. */
export function dressFall(f: Fall, s: number, column: (x: number, z: number) => Column): Plan[] {
  const plans: Plan[] = [], d = new Dice(Math.round(f.x * 5), Math.round(f.z * 5), f.salt + 11);
  const dry = (u: number, v: number, r: number) => {
    for (let i = 0; i < 8; i++) {
      const [x, z] = toWorld(f, u + Math.cos(i * 0.785) * r, v + Math.sin(i * 0.785) * r);
      if (column(x, z).water > -Infinity) return false;
    }
    return true;
  };
  const put = (u: number, v: number, r: number, draw: (p: Plan, x: number, y: number, z: number) => void) => {
    if (!dry(u, v, r)) return;
    const [x, z] = toWorld(f, u, v), p = new Plan(s);
    draw(p, x, column(x, z).ground, z);
    plans.push(p);
  };
  // Pedras na margem da bacia.
  for (let i = 0; i < 18; i++) {
    const a = d.range(-1.9, 1.9), k = d.range(1.12, 1.5), r = d.range(0.18, 0.5);
    put(POOL_U + Math.cos(a) * POOL_RU * k, Math.sin(a) * POOL_RV * k, r * 1.25, (p, x, y, z) => {
      p.tuft(x, y + r * 0.2, z, r * d.range(0.95, 1.3), r * d.range(0.65, 0.95), r, WET, 0.16, 0.25);
      if (d.chance(0.6)) p.tuft(x, y + r * 0.72, z, r * 0.75, r * 0.3, r * 0.7, MOSS, 0.07, 0.6);
    });
  }
  // Duas pedras grandes guardando a borda, em cima.
  for (const k of [-1, 1]) {
    const r = d.range(0.42, 0.6);
    put(-0.75, k * (f.half + r + 0.4), r * 1.1, (p, x, y, z) => p.tuft(x, y + r * 0.25, z, r, r * 0.9, r * 1.1, WET, 0.18, 0.25).tuft(x, y + r * 0.95, z, r * 0.7, r * 0.25, r * 0.7, MOSS, 0.07, 0.6));
  }
  // De onde o riacho nasce: um monte de pedras atras do olho d'agua.
  for (let i = 0; i < 6; i++) {
    const a = Math.PI + (i - 2.5) * 0.42, r = d.range(0.4, 0.75);
    put(HEAD + Math.cos(a) * 2.3, 0.95 * Math.sin(HEAD * 0.62 + f.salt % 7) + Math.sin(a) * 2.3, r * 0.8, (p, x, y, z) => p.tuft(x, y + r * 0.35, z, r, r * 1.05, r, COATS.stone, 0.2, 0.25));
  }
  // Trepadeiras e musgo na parede, dos dois lados da lamina.
  for (let i = 0; i < 26; i++) {
    const v = (i % 2 ? 1 : -1) * (f.half + 0.45 + 5.5 * d.next() ** 1.4), h = d.next(), r = d.range(0.16, 0.4), hang = d.chance(0.55);
    // Procura a face da parede nesta altura, vindo de fora.
    const y = lerp(f.low + 0.7, f.high - 0.1, h);
    for (let u = 5; u > -1; u -= 0.08) {
      const [x, z] = toWorld(f, u, v);
      if (column(x, z).ground < y) continue;
      if (dry(u + 0.1, v, r + 0.12) && Math.abs(v) - r - 0.25 > f.half) {
        const p = new Plan(s);
        if (hang) for (let k = 0; k < 4; k++) {
          const l = d.range(0.35, 1.1), w = d.range(0.05, 0.1), o = d.range(-1, 1) * r, [ax, az] = toWorld(f, u + 0.12, v + o);
          p.capsule(ax, y + 0.1, az, ax, y - l, az, w * 1.2, w * 0.5, VINE);
        }
        const [ax, az] = toWorld(f, u + 0.06, v);
        p.tuft(ax, y + 0.1, az, r, r * 0.55, r, hang ? VINE : MOSS, 0.08, 0.8);
        plans.push(p);
      }
      break;
    }
  }
  return plans;
}

/** Tom da pedra molhada: mais escura, com musgo em manchas. `null` deixa a pedra comum. */
export function wetTone(x: number, y: number, z: number, mix: number, wet: number, salt: number): number | null {
  const moss = value3(x / 0.9, y / 0.6, z / 0.9, salt + 40);
  if (moss > 0.72 - 0.2 * wet) return mix < 0.35 ? T.mossDeep : mix < 0.6 ? T.stoneMoss : mix < 0.85 ? T.mossBright : T.grassDeep;
  if (mix > 0.95 - 0.55 * wet) return null;
  return mix < 0.5 ? T.stoneDark : T.stoneMid;
}
