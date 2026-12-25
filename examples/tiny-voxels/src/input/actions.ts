import type { PadBrand, PadButton } from '@voxel/engine';

/** O que se faz uma vez por toque. */
export type Action =
  | 'inventory' | 'chat' | 'command' | 'pause' | 'panel' | 'flight' | 'bobbing' | 'steps' | 'fullscreen'
  | 'carveLess' | 'carveMore' | 'buildLess' | 'buildMore' | 'bothSizes' | 'nextBlock' | 'previousBlock';
/** O que dura enquanto se segura. */
export type Held = 'jump' | 'crouch' | 'run' | 'carve' | 'build';

/** Teclado, toque e controle so falam com isto; quem sabe o que cada acao faz e `main.ts`. */
export interface ActionTarget {
  run(action: Action): void;
  hold(action: Held, on: boolean): void;
  /** -1 a 1: `x` para a direita, `z` para a frente. */
  move(x: number, z: number): void;
  /** Em pontos de mouse. */
  look(dx: number, dy: number): void;
}

/** Andar, pular, agachar, correr e 1-9 chegam ao jogador pela propria engine. */
export const KEYS: Readonly<Record<string, Action>> = {
  e: 'inventory', ';': 'chat', '/': 'command', f3: 'panel', escape: 'pause',
  z: 'carveLess', x: 'carveMore', r: 'buildLess', t: 'buildMore', b: 'bothSizes',
  f: 'flight', v: 'bobbing', g: 'steps'
};

export const PAD_HELD: Partial<Record<PadButton, Held>> = { a: 'jump', b: 'crouch', ls: 'run', rt: 'carve', lt: 'build' };
export const PAD_ACTIONS: Partial<Record<PadButton, Action>> = {
  x: 'flight', y: 'inventory', lb: 'previousBlock', rb: 'nextBlock', start: 'pause', back: 'chat', rs: 'bothSizes',
  up: 'carveMore', down: 'carveLess', right: 'buildMore', left: 'buildLess'
};

export type Device = 'keyboard' | 'touch' | 'pad';

const NAMES: Record<PadBrand, Record<'a' | 'b' | 'x' | 'y' | 'l' | 'r' | 'lt' | 'rt' | 'start' | 'back', string>> = {
  xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', l: 'LB', r: 'RB', lt: 'LT', rt: 'RT', start: 'Menu', back: 'View' },
  playstation: { a: '✕', b: '○', x: '□', y: '△', l: 'L1', r: 'R1', lt: 'L2', rt: 'R2', start: 'Options', back: 'Create' }
};

export interface Hints { tips: string[]; inventory: string; sizes: [carve: string, build: string]; welcome: string }

/** As dicas da tela, conforme o ultimo aparelho usado. */
export function hintsFor(device: Device, brand: PadBrand = 'xbox'): Hints {
  if (device === 'touch') return {
    tips: [
      'Direcional: Andar, e até a borda para Correr | Arraste o dedo: Olhar',
      'Toque na tela: Construir | Segure parado: Quebrar | Os botões fazem o mesmo',
      'Agachar: segure, ou toque rápido para travar'
    ],
    inventory: 'Toque em um espaço da barra e depois no bloco que vai para ele',
    sizes: ['', ''],
    welcome: 'Direcional anda, arrastar o dedo olha. Toque para construir e segure para quebrar.'
  };
  if (device === 'pad') {
    const n = NAMES[brand];
    return {
      tips: [
        `Analógicos: Andar e Olhar | ${n.rt}: Quebrar | ${n.lt}: Construir | ${n.a}: Pular, duas vezes para Voar`,
        `${n.b}: Agachar | L3: Correr | ${n.l} e ${n.r}: Trocar Bloco | ${n.x}: Voo | ${n.y}: Inventário`,
        `Direcional ↑↓: Raio de Quebrar | ←→: Raio de Construir | R3: Muda os Dois | ${n.back}: Comandos | ${n.start}: Pausa`
      ],
      inventory: `${n.a}: equipar no espaço ativo | ${n.l} e ${n.r}: trocar de aba | ${n.b}: fechar`,
      sizes: ['↑↓', '←→'],
      welcome: `${n.y} abre o inventário e ${n.back} mostra os comandos prontos.`
    };
  }
  return {
    tips: [
      'WASD: Mover | Espaço: Pular | Shift: Agachar | Ctrl: Correr | Clique: Cavar e Construir',
      'E: Inventário | ; ou /: Chat | F: Voo | V: Balanço | F3: Painel | Esc: Pausa',
      'Z e X: Raio de Quebrar | R e T: Raio de Construir | B: Muda os Dois'
    ],
    inventory: 'Clique em um bloco para equipar no slot ativo, ou pressione <strong>1-9</strong> com o cursor sobre o bloco',
    sizes: ['Z X', 'R T'],
    welcome: "Pressione 'E' para abrir o inventário e ';' para o chat."
  };
}
