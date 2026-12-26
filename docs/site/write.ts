/** Atalhos para escrever as paginas de `pages/` nos dois idiomas. */
import type { Localized } from './menu';
import type { Entry, Section } from './types';

/** Um texto; com um argumento so, o mesmo nos dois idiomas (nomes, numeros). */
export const t = (pt: string, en = pt): Localized => ({ pt, en });

/** Nomes de variaveis dos exemplos, trocados na versao em ingles. */
const NAMES: Record<string, string> = {
  LADO: 'SIDE', ilha: 'island', borda: 'edge', topo: 'top', fundo: 'bottom', cena: 'scene', escalas: 'scales',
  escala: 'scale', esfera: 'sphere', raio: 'radius', total: 'total', pedir: 'ask', torre: 'tower',
  velocidade: 'speed', cubo: 'cube', tempo: 'time', antes: 'before', agora: 'now', novo: 'makeCube',
  saltando: 'jumping', deslizando: 'gliding', passosPorSegundo: 'stepsPerSecond', superficies: 'surfaces',
  cor: 'colour', cores: 'colours', alto: 'tall', canteiro: 'garden', lado: 'side', inicio: 'start', solidos: 'solid',
  desenhar: 'draw', cheios: 'filled', altura: 'height', mostrar: 'show', juntar: 'merge', pronto: 'ready',
  montado: 'assembled', livre: 'free', puro: 'plain', gerador: 'generator', amostra: 'sample', camadas: 'layers',
  quantas: 'count', relevo: 'terrain', plato: 'plateau', regras: 'rules', ponto: 'dot', porAmostra: 'perSample',
  conta: 'tally', bioma: 'biome', minerios: 'ores', minerio: 'ore', centro: 'centre', furos: 'holes',
  distancia: 'distance', ruido: 'noise', funcoes: 'functions', nome: 'name', valor: 'value', fonte: 'fontSize',
  campo: 'plains', luz: 'light', faixa: 'band'
};
const NAME = new RegExp(`(?<![\\w$])(${Object.keys(NAMES).join('|')})(?![\\w$])`, 'g');

/**
 * Codigo escrito uma vez. Os trechos traduzidos ficam entre aspas angulares, `«largura|width»`, e
 * os nomes de `NAMES` sao trocados sozinhos.
 */
export const code = (text: string): Localized => ({
  pt: text.trim().replace(/«([^|»]*)\|([^»]*)»/g, '$1'),
  en: text.trim().replace(/«([^|»]*)\|([^»]*)»/g, '$2').replace(NAME, (name) => NAMES[name])
});

/** Uma linha da referencia. `def` e o valor padrao; `'!'` marca o campo como obrigatorio. */
export const e = (name: string, type: string, def: string, pt: string, en: string): Entry => ({
  name,
  type: type || undefined,
  def: def && def !== '!' ? def : undefined,
  required: def === '!' || undefined,
  desc: { pt, en }
});

export const api = (pt: string, en: string, entries: Entry[], intro?: Localized): Section => ({ title: { pt, en }, intro, entries });

export const table = (pt: string, en: string, head: Localized[], rows: Localized[][], intro?: Localized): Section => ({
  title: { pt, en }, intro, table: { head, rows }
});
