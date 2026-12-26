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
  campo: 'plains', luz: 'light', faixa: 'band', opcoes: 'options',
  caixa: 'box', lugares: 'places', lugar: 'place', cubos: 'cubes', matriz: 'matrix', ajustar: 'set', modo: 'mode',
  editar: 'edit', alvo: 'target', mudou: 'changed', clicar: 'click', evento: 'event', area: 'area', direcao: 'direction',
  acerto: 'hit', bloco: 'block', pedaco: 'piece', baixar: 'download', fila: 'queue', prontos: 'done', buscar: 'work',
  alturaEm: 'heightAt', pedidosJuntos: 'parallelRequests', parede: 'wall', lampada: 'lamp', aberta: 'open', porta: 'door',
  pedra: 'rock', dimensao: 'dimension', viajar: 'travel', terra: 'earth', lua: 'moon', hora: 'hour', nova: 'next',
  degrau: 'step', corpo: 'body', voltar: 'restart', origem: 'origin', alcance: 'range', linha: 'ray', seta: 'arrow',
  contorno: 'outline', angulo: 'angle', buraco: 'gap', olhos: 'eyes', correndo: 'running', pes: 'feet', vazio: 'empty',
  mira: 'aim', mao: 'hand', botao: 'button', mirar: 'pointAt', beirada: 'rim', Saltador: 'Jumper', entidades: 'entities',
  soltar: 'drop', particulas: 'particles', sorte: 'random', forca: 'strength', gravidade: 'gravity', faisca: 'spark',
  fonteLigada: 'fountainOn', modelos: 'models', modelo: 'model', passo: 'step',
  montar: 'build', degraus: 'steps', acido: 'acid', nascente: 'spring', nascentes: 'springs', automato: 'automaton',
  barreira: 'barrier', niveis: 'levels', agua: 'water', fluido: 'fluid', inicial: 'initial', nivel: 'level',
  pesos: 'counts', espera: 'waited', tijolos: 'bricks', atraso: 'delay', recebidos: 'received', atualizar: 'update',
  largura: 'width', indice: 'index', colocar: 'put', tanque: 'tank', valores: 'values', dentro: 'inside', acesso: 'access', funcao: 'fn',
  cadaCelula: 'eachCell', chave: 'key', dados: 'data', de: 'from', usar: 'use', chao: 'ground', nascenteDeAgua: 'waterSpring',
  nascenteDeAcido: 'acidSpring', contar: 'countOf', soma: 'sum', gelo: 'ice', despejar: 'pour', ligados: 'active', passe: 'pass',
  pilar: 'pillar', janela: 'window', raios: 'shafts', cinema: 'grading', curva: 'curve', cru: 'raw', muro: 'fence',
  termico: 'thermal', resolucao: 'resolution', carga: 'load', historico: 'history', valorEm: 'valueOf', helices: 'rotors',
  helice: 'rotor', feixe: 'beam', baixo: 'down', medidor: 'profiler',
  trabalhar: 'doWork', malha: 'mesh', resumo: 'summary', fase: 'phase', media: 'average', pontos: 'points', chaoEm: 'groundAt',
  predio: 'building', arvore: 'tree', classe: 'kind', tamanho: 'voxelSize', porAltura: 'byHeight', agrupar: 'group',
  exame: 'scan', olho: 'eye', corte: 'cut', limite: 'threshold', ossos: 'bones', osso: 'bone', visivel: 'visible',
  metros: 'metres', vale: 'valley', morro: 'hill', cota: 'waterLevel', alagadas: 'flooded', CORES: 'COLOURS', salas: 'rooms',
  sala: 'room', graus: 'degrees', ar: 'airOn', interna: 'inner', receber: 'receive', celula: 'cell', barragem: 'dam',
  soloEm: 'soilAt', romper: 'breakDam', criar: 'create', solo: 'soil', dique: 'wallMesh', fundura: 'depth', lamina: 'column',
  inteiro: 'intact', erro: 'error',
  nuvem: 'cloud', tipos: 'kinds', RAIOS: 'RAYS', rumo: 'heading', inclina: 'slope', feitos: 'done', mudaram: 'changed',
  escrever: 'writeRange', apagar: 'erase', arquivo: 'file', fim: 'end', mapa: 'map', posicao: 'offset', camada: 'layer', tipo: 'type',
  poe: 'fill', casca: 'shell', ver: 'look', vistas: 'views', ate: 'to', para: 'aimAt', tom: 'tone', credito: 'credit'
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
