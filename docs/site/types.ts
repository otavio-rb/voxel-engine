import type { Localized } from './menu';

/**
 * Uma pagina de modulo. Nos textos, `crase` vira codigo e `[texto](id)` leva a outra pagina do
 * menu; o gerador (`scripts/gen-site-pages.mjs`) cuida dos dois.
 */
export interface ModulePage {
  /** O mesmo id do menu. */
  id: string;
  /** Uma frase: para que serve. */
  lead: Localized;
  demo: {
    /** O que fazer com o resultado. */
    hint: Localized;
    code: Localized;
    visual?: '2d' | 'webgl';
  };
  when: Localized;
  runsIn: Localized;
  /** A linha de importacao; em modulo interno, por onde se chega a ele. */
  entry: string;
  sections: Section[];
  cautions: Localized[];
  related: string[];
  source: string;
}

export interface Section {
  title: Localized;
  intro?: Localized;
  entries: Entry[];
}

export interface Entry {
  name: string;
  type?: string;
  /** Valor padrao; ausente quando o campo e obrigatorio ou nao tem padrao. */
  def?: string;
  required?: boolean;
  desc: Localized;
}
