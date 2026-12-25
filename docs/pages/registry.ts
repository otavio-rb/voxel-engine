/**
 * Sumario do manual. O texto de cada capitulo fica em `pt/<id>.md` e `en/<id>.md`, e o codigo
 * mostrado neles em `snippets/`, que passa pelo `npm run typecheck`. As paginas saem de
 * `node scripts/gen-docs-pages.mjs`.
 */
export interface Localized {
  pt: string;
  en: string;
}

export interface DocPage {
  /** Nome do arquivo de texto e da rota: `/docs/<id>/`. */
  id: string;
  title: Localized;
  /** Uma frase, no topo da pagina e no sumario. */
  lead: Localized;
}

export interface DocGroup {
  title: Localized;
  pages: DocPage[];
}

export const GROUPS: DocGroup[] = [
  {
    title: { pt: 'Fundamentos', en: 'Fundamentals' },
    pages: [
      {
        id: 'getting-started',
        title: { pt: 'Primeiros passos', en: 'Getting started' },
        lead: { pt: 'Um mundo voxel completo em cinco arquivos pequenos.', en: 'A complete voxel world in five small files.' }
      },
      {
        id: 'architecture',
        title: { pt: 'Arquitetura', en: 'Architecture' },
        lead: { pt: 'O que roda em cada thread, e as regras que decorrem disso.', en: 'What runs on each thread, and the rules that follow from it.' }
      },
      {
        id: 'core',
        title: { pt: 'A página: VoxelEngine', en: 'The page: VoxelEngine' },
        lead: { pt: 'Canvas, entrada, eventos e mensagens na thread principal.', en: 'Canvas, input, events and messages on the main thread.' }
      },
      {
        id: 'runtime',
        title: { pt: 'Engine worker e plugins', en: 'Engine worker and plugins' },
        lead: { pt: 'Onde a simulação roda, e onde o código da sua aplicação entra.', en: 'Where the simulation runs, and where your application code goes.' }
      }
    ]
  },
  {
    title: { pt: 'Mundo de voxels', en: 'Voxel world' },
    pages: [
      {
        id: 'blocks',
        title: { pt: 'Blocos', en: 'Blocks' },
        lead: { pt: 'O tipo de cada voxel: cor, colisão, luz, atrito e comportamento.', en: 'The type of each voxel: colour, collision, light, friction and behaviour.' }
      },
      {
        id: 'chunk-worker',
        title: { pt: 'Chunks e opções do mundo', en: 'Chunks and world options' },
        lead: { pt: 'Escala, alcance e memória: como dimensionar um mundo.', en: 'Scale, range and memory: how to size a world.' }
      },
      {
        id: 'procedural-generation',
        title: { pt: 'Geração procedural', en: 'Procedural generation' },
        lead: { pt: 'De um relevo pronto por camadas até uma função por voxel.', en: 'From layered terrain to one function per voxel.' }
      },
      {
        id: 'async-loading',
        title: { pt: 'Carregamento assíncrono', en: 'Asynchronous loading' },
        lead: { pt: 'Voxels que vêm da rede, de um arquivo ou de um sensor, sem travar a tela.', en: 'Voxels that come from the network, a file or a sensor, without freezing the screen.' }
      },
      {
        id: 'editing',
        title: { pt: 'Leitura e edição', en: 'Reading and editing' },
        lead: { pt: 'Consultar, escavar, pintar e escrever voxels em lote.', en: 'Query, dig, paint and write voxels in bulk.' }
      },
      {
        id: 'dimensions',
        title: { pt: 'Dimensões', en: 'Dimensions' },
        lead: { pt: 'Gerador, gravidade, céu e luz reunidos em um ambiente.', en: 'Generator, gravity, sky and light bundled into one environment.' }
      }
    ]
  },
  {
    title: { pt: 'Imagem e simulação', en: 'Rendering and simulation' },
    pages: [
      {
        id: 'rendering',
        title: { pt: 'Renderização', en: 'Rendering' },
        lead: { pt: 'Malha ou raymarch, sombras, efeitos e passes próprios.', en: 'Mesh or raymarch, shadows, effects and custom passes.' }
      },
      {
        id: 'physics',
        title: { pt: 'Física, jogador e entidades', en: 'Physics, player and entities' },
        lead: { pt: 'Colisão com a grade, câmera em primeira pessoa e corpos móveis.', en: 'Grid collision, first-person camera and moving bodies.' }
      },
      {
        id: 'fluids',
        title: { pt: 'Fluidos', en: 'Fluids' },
        lead: { pt: 'Os três simuladores da engine e quando usar cada um.', en: 'The three simulators in the engine and when to use each.' }
      }
    ]
  },
  {
    title: { pt: 'Aplicações', en: 'Applications' },
    pages: [
      {
        id: 'practical',
        title: { pt: 'Aplicações práticas', en: 'Practical applications' },
        lead: { pt: 'Lidar de drone, tomografia, relevo real e gêmeos digitais.', en: 'Drone lidar, tomography, real terrain and digital twins.' }
      },
      {
        id: 'fluid-simulation',
        title: { pt: 'Simulação de fluidos', en: 'Fluid simulation' },
        lead: { pt: 'A água fora do jogo: um vale, uma barragem e medidas que fecham.', en: 'Water outside a game: a valley, a dam and measurements that add up.' }
      },
      {
        id: 'examples',
        title: { pt: 'Exemplos do repositório', en: 'Repository examples' },
        lead: { pt: 'Cinco aplicações para abrir, ler e copiar.', en: 'Five applications to open, read and copy from.' }
      }
    ]
  },
  {
    title: { pt: 'Operação', en: 'Operation' },
    pages: [
      {
        id: 'commands',
        title: { pt: 'Comandos', en: 'Commands' },
        lead: { pt: 'Todos os comandos que já vêm na engine, e como criar os seus.', en: 'Every command built into the engine, and how to add yours.' }
      },
      {
        id: 'performance',
        title: { pt: 'Desempenho', en: 'Performance' },
        lead: { pt: 'O que medir, o que custa caro e o que ajustar primeiro.', en: 'What to measure, what is expensive and what to tune first.' }
      },
      {
        id: 'limits',
        title: { pt: 'Limites atuais', en: 'Current limits' },
        lead: { pt: 'O que a engine ainda não faz, para decidir antes de começar.', en: 'What the engine does not do yet, so you can decide before starting.' }
      }
    ]
  }
];

export const PAGES: DocPage[] = GROUPS.flatMap((group) => group.pages);
