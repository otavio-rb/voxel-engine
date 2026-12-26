import type { Localized } from './menu';

/**
 * Uma pagina da documentacao. Nos textos, `crase` vira codigo, **isto** fica forte e
 * `[texto](id)` leva a outra pagina do menu (`id#titulo` leva a uma parte dela); o gerador
 * (`scripts/gen-site-pages.mjs`) cuida dos tres. So `id`, `lead` e `related` sao obrigatorios:
 * uma pagina de assunto, como o glossario, nao tem demonstracao nem importacao.
 */
export interface ModulePage {
  /** O mesmo id do menu. */
  id: string;
  /** Uma frase: para que serve. */
  lead: Localized;
  demo?: Demo;
  /** SVG no lugar da demonstracao, para o que e melhor desenhado que executado. */
  figure?: Localized;
  when?: Localized;
  runsIn?: Localized;
  /** A linha de importacao; em modulo interno, por onde se chega a ele. */
  entry?: string;
  sections?: Section[];
  cautions?: Localized[];
  related: string[];
  source?: string;
}

export interface Demo {
  /** O que fazer com o resultado. */
  hint: Localized;
  code: Localized;
  visual?: '2d' | 'webgl';
  /** Espera o leitor clicar em Executar, para o que e pesado demais para rodar ao abrir. */
  manual?: boolean;
}

export interface Section {
  title: Localized;
  intro?: Localized;
  steps?: Localized[];
  list?: Localized[];
  table?: { head: Localized[]; rows: Localized[][] };
  /** Codigo so de leitura. `file` e um arquivo de `docs/site/snippets/`, que o typecheck confere. */
  code?: Array<{ label?: string; file?: string; text?: string; plain?: boolean }>;
  entries?: Entry[];
  note?: Localized;
}

export interface Entry {
  name: string;
  type?: string;
  /** Valor padrao; ausente quando o campo e obrigatorio ou nao tem padrao. */
  def?: string;
  required?: boolean;
  desc: Localized;
}
