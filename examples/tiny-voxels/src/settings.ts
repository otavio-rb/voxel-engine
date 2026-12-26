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
export type Animals = 'off' | 'few' | 'many';
export type SoundVolume = 'off' | 'low' | 'medium' | 'high';
export type WindChoice = 'off' | 'breeze' | 'strong';
/** `voxels`: tufos de hastes que o vento verga. `simple`: o capim antigo, parado e mais leve. */
export type Grass = 'voxels' | 'simple';

export interface Settings {
  /** Perfil de celular: mundo menor, menos raios por pixel e menos workers. */
  phone: boolean;
  /** Voxels por metro: 12 (8,3 cm) ou 25 (4 cm). */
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
  sound: SoundVolume;
  animals: Animals;
  /** Folhas que se soltam das copas. */
  leaves: boolean;
  wind: WindChoice;
  grass: Grass;
  /** Maximo de quadros por segundo no PC; 0 e sem limite. */
  fpsLimit: number;
}

export const DEFAULT_PLAYER_HEIGHT = 1.1;

/** Voxel de 8,3 cm: com 4 cm o mesmo alcance em metros custa oito vezes mais memoria. */
export const PHONE_VOXELS = 12;
/**
 * O tamanho do voxel no PC para quem nunca escolheu: 12 (8,3 cm, ve a 62 m) ou 25 (4 cm, ve a 30 m).
 * `VITE_VOXELS_PER_METER` troca no build; `?voxel=4` ou `?voxel=8`, no endereco; e ha a pausa.
 */
export const DESKTOP_VOXELS = fromBuild() ?? 12;

function fromBuild(): number | null {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const asked = Math.round(Number(env?.VITE_VOXELS_PER_METER));
  return asked >= 8 && asked <= 32 ? asked : null;
}

const DEFAULTS: Settings = {
  phone: false, voxels: DESKTOP_VOXELS, distance: 'medium', resolution: 'auto', effects: 'low', controls: 'auto',
  sensitivity: 3, invertY: false, gestures: true, deadzone: 0.15,
  playerHeight: DEFAULT_PLAYER_HEIGHT, sound: 'medium', animals: 'many', leaves: true, wind: 'breeze', grass: 'voxels', fpsLimit: 90
};

const CHOICES: { [K in keyof Settings]?: ReadonlyArray<Settings[K]> } = {
  voxels: [12, 25],
  distance: ['near', 'medium', 'far'],
  resolution: ['auto', 'low', 'medium', 'high'],
  effects: ['low', 'medium', 'high'],
  controls: ['auto', 'touch', 'keyboard'],
  sensitivity: [1, 2, 3, 4, 5],
  invertY: [false, true],
  gestures: [true, false],
  deadzone: [0.08, 0.15, 0.25],
  playerHeight: [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.55],
  sound: ['off', 'low', 'medium', 'high'],
  animals: ['many', 'few', 'off'],
  leaves: [true, false],
  wind: ['breeze', 'strong', 'off'],
  grass: ['voxels', 'simple'],
  fpsLimit: [90, 0]
};
export const choicesOf = <K extends keyof Settings>(key: K): ReadonlyArray<Settings[K]> => CHOICES[key]! as ReadonlyArray<Settings[K]>;

/** Le o que foi guardado, ignorando o que nao for uma escolha conhecida. */
export function parseSettings(text: string | null | undefined, phone: boolean): Settings {
  const out: Settings = { ...DEFAULTS, phone, voxels: phone ? PHONE_VOXELS : DESKTOP_VOXELS };
  let saved: Partial<Record<keyof Settings, unknown>> = {};
  try { saved = JSON.parse(text || '{}') ?? {}; } catch { /* guardado por outra versao */ }
  for (const key of Object.keys(CHOICES) as Array<keyof Settings>) {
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
    const settings = parseSettings(text, isPhone());
    settings.voxels = voxelsFromAddress(location.search) ?? settings.voxels;
    return settings;
  }
  const name = (globalThis as { name?: unknown }).name;
  if (typeof name !== 'string' || !name.startsWith('{')) return parseSettings(null, false);
  return parseSettings(name, (JSON.parse(name) as Settings).phone === true);
}

/** `?voxel=4` ou `?voxel=8`, em centimetros: vale para esta visita e ganha do que estava guardado. */
export function voxelsFromAddress(search: string): number | null {
  const size = new URLSearchParams(search).get('voxel');
  return size === '4' ? 25 : size === '8' ? 12 : null;
}

/** Recarrega com o que foi escolhido na pausa, que agora vale mais que o endereco. */
export function reloadWithSettings(): void {
  const url = new URL(location.href);
  if (!url.searchParams.has('voxel')) return location.reload();
  url.searchParams.set('voxel', SETTINGS.voxels === 25 ? '4' : '8');
  location.replace(url);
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
 * O limite que vai para a engine. A 1920x1080 a placa leva ~8 ms por quadro: numa tela de 180 Hz,
 * sem limite, eles saem em rajadas com buracos de 22 a 45 ms. O celular segue o ritmo da tela dele.
 */
export const maxFpsOf = (settings: Pick<Settings, 'phone' | 'fpsLimit'>): number | null =>
  settings.phone ? null : settings.fpsLimit || null;
/** O que se mexe com o vento. No celular as plantas vergam e a copa, que e a parte cara, fica parada. */
export const FOLIAGE = { leafSway: !SETTINGS.phone };

/** Pixels por ponto da tela, e se a resolucao desce sozinha quando a imagem engasga. */
export const PHONE_RESOLUTION: Record<Resolution, { pixelRatio: number; dynamic: boolean }> = {
  auto: { pixelRatio: 1.5, dynamic: true },
  low: { pixelRatio: 0.7, dynamic: false },
  medium: { pixelRatio: 1, dynamic: false },
  high: { pixelRatio: 2, dynamic: false }
};
/** Volume geral de cada escolha. */
export const SOUND_VOLUME: Record<SoundVolume, number> = { off: 0, low: 0.3, medium: 0.65, high: 1 };
export const PHONE_DYNAMIC = { targetMs: 14, minScale: 0.45, frameMs: 24 };
