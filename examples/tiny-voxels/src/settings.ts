/**
 * O que o jogador escolhe na pausa e o que o aparelho aguenta.
 *
 * A pagina decide (`localStorage` e o tipo de tela) e entrega aos workers pelo nome deles, que e a
 * unica coisa que um worker ja tem quando o primeiro modulo roda: o tamanho do voxel e uma
 * constante, e todo o resto do mundo e calculado a partir dela.
 */
export type ControlMode = 'auto' | 'touch' | 'keyboard';
export type Resolution = 'auto' | 'low' | 'medium' | 'high';
export type Distance = 'near' | 'medium' | 'far';
export type Effects = 'low' | 'medium' | 'high';
export type WindChoice = 'off' | 'breeze' | 'strong';

export interface Settings {
  /** Perfil de celular: mundo menor, menos raios por pixel e menos workers. */
  phone: boolean;
  /** Voxels por metro; 0 e o padrao de config.ts. */
  voxels: number;
  distance: Distance;
  resolution: Resolution;
  effects: Effects;
  controls: ControlMode;
  /** De 1 a 5, para o dedo e para o analogico. */
  sensitivity: number;
  invertY: boolean;
  /** Tocar na tela constroi, segurar quebra. */
  gestures: boolean;
  deadzone: number;
  /** Altura do personagem, em metros. */
  playerHeight: number;
  wind: WindChoice;
}

export const DEFAULT_PLAYER_HEIGHT = 1.1;

const DEFAULTS: Settings = {
  phone: false, voxels: 0, distance: 'medium', resolution: 'auto', effects: 'low', controls: 'auto',
  sensitivity: 3, invertY: false, gestures: true, deadzone: 0.15,
  playerHeight: DEFAULT_PLAYER_HEIGHT, wind: 'breeze'
};
/** Voxel de 8,3 cm: com 4 cm o mesmo alcance em metros custa oito vezes mais memoria. */
export const PHONE_VOXELS = 12;

const CHOICES: { [K in keyof Settings]?: ReadonlyArray<Settings[K]> } = {
  voxels: [0, 12, 25],
  distance: ['near', 'medium', 'far'],
  resolution: ['auto', 'low', 'medium', 'high'],
  effects: ['low', 'medium', 'high'],
  controls: ['auto', 'touch', 'keyboard'],
  sensitivity: [1, 2, 3, 4, 5],
  invertY: [false, true],
  gestures: [true, false],
  deadzone: [0.08, 0.15, 0.25],
  playerHeight: [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.55],
  wind: ['breeze', 'strong', 'off']
};
export const choicesOf = <K extends keyof Settings>(key: K): ReadonlyArray<Settings[K]> => CHOICES[key]! as ReadonlyArray<Settings[K]>;

/** Le o que foi guardado, ignorando o que nao for uma escolha conhecida. */
export function parseSettings(text: string | null | undefined, phone: boolean): Settings {
  const out: Settings = { ...DEFAULTS, phone, voxels: phone ? PHONE_VOXELS : 0 };
  let saved: Partial<Record<keyof Settings, unknown>> = {};
  try { saved = JSON.parse(text || '{}') ?? {}; } catch { /* guardado por outra versao */ }
  for (const key of Object.keys(CHOICES) as Array<keyof Settings>) {
    // Fora do celular o tamanho do voxel e o do build.
    if (key === 'voxels' && (!phone || !saved.voxels)) continue;
    if ((choicesOf(key) as readonly unknown[]).includes(saved[key])) (out as unknown as Record<string, unknown>)[key] = saved[key];
  }
  return out;
}

const KEY = 'tiny-voxels';
const inPage = typeof document !== 'undefined';

/** Tela de toque sem mouse. Um notebook com tela de toque continua sendo um computador. */
export const isPhone = (): boolean => inPage && navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches;

function load(): Settings {
  if (inPage) {
    let text: string | null = null;
    try { text = localStorage.getItem(KEY); } catch { /* navegacao privada */ }
    return parseSettings(text, isPhone());
  }
  const name = (globalThis as { name?: unknown }).name;
  if (typeof name !== 'string' || !name.startsWith('{')) return parseSettings(null, false);
  return parseSettings(name, (JSON.parse(name) as Settings).phone === true);
}

export const SETTINGS: Settings = load();
/** O nome que leva as escolhas para um worker. */
export const workerName = (): string => JSON.stringify(SETTINGS);

export function saveSettings(): void {
  // O tamanho do voxel e do aparelho em que foi escolhido, e o perfil se descobre a cada visita.
  const { phone: _phone, ...rest } = SETTINGS;
  try { localStorage.setItem(KEY, JSON.stringify(rest)); } catch { /* navegacao privada */ }
}

/**
 * O que muda na engine com o perfil de celular. Alcance em VOXELS: e o que a memoria sente, seja
 * qual for o tamanho deles.
 */
export const PHONE_WORLD = {
  view: { near: 288, medium: 384, far: 560 } satisfies Record<Distance, number>,
  atlasSlots: { near: 60_000, medium: 100_000, far: 210_000 } satisfies Record<Distance, number>,
  lights: 1, sunShadow: 9, reflection: 8
};

/** O vento de cada escolha, em m/s. */
export const WIND: Record<WindChoice, { direction: number; strength: number; gusts: number }> = {
  off: { direction: 0.6, strength: 0, gusts: 0.6 },
  breeze: { direction: 0.6, strength: 3, gusts: 0.7 },
  strong: { direction: 0.6, strength: 6.5, gusts: 0.8 }
};
/**
 * Laminas por voxel de capim. Com voxel de 8 cm cada um cobre quatro vezes mais chao. No celular a
 * grama se mexe e a copa fica parada, que e a parte cara.
 */
export const FOLIAGE = SETTINGS.phone
  ? { bladesPerRoot: 3, bladeWidth: 0.02, leafSway: false }
  : { bladesPerRoot: SETTINGS.voxels === 12 ? 5 : 3, bladeWidth: 0.014, leafSway: true };

/** Pixels por ponto da tela, e se a resolucao desce sozinha quando a imagem engasga. */
export const PHONE_RESOLUTION: Record<Resolution, { pixelRatio: number; dynamic: boolean }> = {
  auto: { pixelRatio: 1.5, dynamic: true },
  low: { pixelRatio: 0.7, dynamic: false },
  medium: { pixelRatio: 1, dynamic: false },
  high: { pixelRatio: 2, dynamic: false }
};
export const PHONE_DYNAMIC = { targetMs: 14, minScale: 0.45, frameMs: 24 };
