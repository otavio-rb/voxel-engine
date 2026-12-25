import { blockRegistry, type FluidCurrent } from '@voxel/engine/chunk-worker';

/**
 * Agua que corre. Para quem joga e tudo a mesma agua; os ids separam o que o automato precisa saber
 * (de onde ela vem e para onde vai) e o que o shader desenha com isso.
 *
 * Ficam depois da paleta do mundo. Os que passam de 127 fazem o chunk ocupar 16 bits por voxel: sao
 * so os da bacia de uma cachoeira, e os que aparecem quando alguem mexe num riacho.
 */
const WATER = 30, FIRST = 114;

/** Corrente nas oito direcoes: `RUN + k`, com k em oitavos de volta de +X para +Z. */
export const RUN = FIRST;
export const FALL = FIRST + 8;
export const SOURCE = FIRST + 9;
export const DROP = FIRST + 10;
/** A borda de onde a queda se solta. */
export const LIP = FIRST + 11;
/** Corrente revolta, onde a queda bate. */
export const CHURN = FIRST + 12;
const STILL = FIRST + 20;

const eight = (first: number) => Array.from({ length: 8 }, (_, k) => first + k);

export const isWater = (id: number) => id === WATER || (id >= FIRST && id < STILL + 8);

export function registerCurrents(reactions: Record<number, object>): void {
  const add = (id: number, name: string, current: Omit<FluidCurrent, 'fluid'>) => blockRegistry.register({
    id, name, color: 0x3E86A0, solid: false, opaque: false, fluid: true, flows: true, swimmable: true, transparent: true,
    lightOpacity: 2, surfaceType: 'water', fluidConfig: { viscosity: 1, reactions, current: { ...current, fluid: WATER } }
  });
  const runs = eight(RUN);
  for (let k = 0; k < 8; k++) {
    add(RUN + k, `Correnteza ${k}`, { role: 'run', heading: k, twin: STILL + k, runs, below: FALL, ledge: LIP, foam: 0.12 });
    add(CHURN + k, `Agua revolta ${k}`, { role: 'run', heading: k, twin: STILL + k, runs, below: FALL, ledge: LIP, foam: 0.9 });
    add(STILL + k, `Remanso ${k}`, { role: 'still', heading: k, twin: RUN + k });
  }
  add(SOURCE, 'Olho d\'agua', { role: 'source', runs, below: FALL, ledge: LIP, foam: 0 });
  add(FALL, 'Queda d\'agua', { role: 'fall', ledge: LIP, foam: 0.7 });
  add(LIP, 'Borda da queda', { role: 'fall', below: FALL, pours: DROP, foam: 0.5 });
  add(DROP, 'Agua caindo', { role: 'drop', foam: 0.75 });
}
