/**
 * O menu da documentacao: 11 capitulos, na ordem em que se aprende a engine. Uma pagina com
 * arquivo em `pages/` mora em `/docs/<id>/`. Enquanto a dela nao existe, o menu leva para
 * `legacy`, a pagina antiga que trata do assunto; sem nenhuma das duas, o nome aparece apagado.
 */
export interface Localized {
  pt: string;
  en: string;
}

export interface MenuItem {
  id: string;
  title: Localized;
  legacy?: string;
}

export interface Chapter {
  /** O desenho do capitulo, em `icons.ts`. */
  icon: string;
  title: Localized;
  items: MenuItem[];
}

const item = (id: string, pt: string, en: string, legacy?: string): MenuItem => ({ id, title: { pt, en }, legacy });
const mod = (id: string, name: string, legacy = `/docs/api/${id}/`): MenuItem => item(id, name, name, legacy);

export const CHAPTERS: Chapter[] = [
  {
    icon: 'start',
    title: { pt: 'Começar', en: 'Start' },
    items: [
      item('what-is', 'O que é a engine', 'What the engine is', '/docs/'),
      item('first-world', 'Primeiro mundo', 'First world', '/docs/getting-started/'),
      item('how-it-works', 'Como a engine funciona', 'How the engine works', '/docs/architecture/'),
      item('units', 'Medidas e coordenadas', 'Units and coordinates', '/docs/architecture/#coordenadas'),
      item('glossary', 'Glossário', 'Glossary'),
      item('current-limits', 'Limites atuais', 'Current limits', '/docs/limits/')
    ]
  },
  {
    icon: 'page',
    title: { pt: 'A página', en: 'The page' },
    items: [
      mod('voxel-engine', 'VoxelEngine'),
      item('events', 'Eventos e mensagens', 'Events and messages', '/docs/api/event-emitter/'),
      mod('orbit-camera-rig', 'createOrbitCameraRig')
    ]
  },
  {
    icon: 'engine',
    title: { pt: 'Engine worker', en: 'Engine worker' },
    items: [
      mod('run-engine-worker', 'runEngineWorker'),
      item('engine-context', 'EngineContext e plugins', 'EngineContext and plugins', '/docs/api/engine-context/'),
      mod('command-registry', 'CommandRegistry'),
      item('built-in-commands', 'Comandos prontos', 'Built-in commands', '/docs/commands/'),
      mod('game-loop', 'GameLoop')
    ]
  },
  {
    icon: 'blocks',
    title: { pt: 'Blocos', en: 'Blocks' },
    items: [
      mod('block-registry', 'blockRegistry'),
      item('block-surface', 'Cor, superfície e luz', 'Colour, surface and light', '/docs/blocks/#propriedades'),
      item('custom-shapes', 'Formas próprias', 'Custom shapes', '/docs/blocks/#formas-proprias')
    ]
  },
  {
    icon: 'chunks',
    title: { pt: 'Chunks e geração', en: 'Chunks and generation' },
    items: [
      mod('run-chunk-worker', 'runChunkWorker'),
      mod('chunk-data', 'ChunkData'),
      mod('chunk-geometry', 'ChunkGeometry'),
      item('choose-generator', 'Escolher um gerador', 'Choosing a generator', '/docs/api/generator-types/'),
      mod('world-generator', 'WorldGenerator'),
      mod('create-world', 'createWorld', '/docs/api/terrain-generator/'),
      item('terrain-layers', 'Camadas de relevo', 'Terrain layers'),
      item('regions', 'Regiões', 'Regions'),
      item('biomes', 'Biomas', 'Biomes'),
      item('surface-and-ores', 'Superfície e minérios', 'Surface and ores'),
      mod('custom-generator', 'customGenerator'),
      mod('cave-carver', 'CaveCarver'),
      item('rng', 'RNG e ruído', 'RNG and noise', '/docs/api/rng/')
    ]
  },
  {
    icon: 'world',
    title: { pt: 'Mundo', en: 'World' },
    items: [
      mod('procedural-world', 'ProceduralWorld'),
      item('world-options', 'Opções do mundo', 'World options', '/docs/chunk-worker/#opcoes-do-mundo'),
      item('read-and-edit', 'Leitura e edição', 'Reading and editing', '/docs/editing/'),
      item('async-voxels', 'Carregamento assíncrono', 'Asynchronous loading', '/docs/async-loading/'),
      item('voxel-light', 'Luz dos voxels', 'Voxel light'),
      mod('dimension-registry', 'dimensionRegistry'),
      mod('sky', 'Sky'),
      item('thread-types', 'Tipos entre threads', 'Types between threads', '/docs/api/types/')
    ]
  },
  {
    icon: 'player',
    title: { pt: 'Física, jogador e entidades', en: 'Physics, player and entities' },
    items: [
      mod('kinematic-body', 'KinematicBody'),
      mod('raycast-voxel', 'raycastVoxel'),
      mod('player', 'Player'),
      mod('player-interaction', 'PlayerInteraction'),
      item('entities', 'Entidades', 'Entities', '/docs/api/entities/'),
      mod('voxel-particles', 'VoxelParticles')
    ]
  },
  {
    icon: 'fluids',
    title: { pt: 'Fluidos', en: 'Fluids' },
    items: [
      item('choose-fluid', 'Escolher o simulador', 'Choosing a simulator', '/docs/fluids/'),
      item('register-fluid', 'Registrar um fluido', 'Registering a fluid', '/docs/fluids/#registrar-fluidos'),
      mod('fluid-ca', 'FluidCellularAutomata'),
      mod('fluid-volume', 'FluidVolume'),
      mod('run-fluid-worker', 'runFluidWorker')
    ]
  },
  {
    icon: 'rendering',
    title: { pt: 'Imagem', en: 'Rendering' },
    items: [
      item('mesh-or-raymarch', 'Malha ou raymarch', 'Mesh or raymarch', '/docs/api/brickmap/'),
      mod('shader-pipeline', 'ShaderPipeline'),
      mod('ssao-pass', 'SsaoPass', '/docs/api/post-passes/'),
      mod('volumetric-pass', 'VolumetricPass', '/docs/api/post-passes/'),
      mod('bloom-pass', 'BloomPass', '/docs/api/post-passes/'),
      mod('cinematic-pass', 'CinematicPass'),
      mod('fxaa-pass', 'FxaaPass', '/docs/api/post-passes/'),
      mod('shadow-map', 'ShadowMap'),
      mod('post-processor', 'PostProcessor'),
      mod('dynamic-resolution', 'DynamicResolution'),
      item('three-objects', 'Objetos Three.js', 'Three.js objects', '/docs/rendering/#objetos-three-js')
    ]
  },
  {
    icon: 'performance',
    title: { pt: 'Desempenho', en: 'Performance' },
    items: [
      item('measure', 'Medir', 'Measuring', '/docs/api/frame-profiler/'),
      item('tune', 'Ajustar', 'Tuning', '/docs/performance/')
    ]
  },
  {
    icon: 'applications',
    title: { pt: 'Aplicações', en: 'Applications' },
    items: [
      item('lidar', 'Lidar de drone', 'Drone lidar', '/docs/practical/#lidar-de-drone'),
      item('tomography', 'Tomografia', 'Tomography', '/docs/practical/#tomografia'),
      item('real-places', 'Relevo e lugares reais', 'Real terrain and places', '/docs/practical/#relevo-e-agua-reais'),
      item('digital-twin', 'Gêmeo digital', 'Digital twin', '/docs/practical/#gemeo-digital'),
      item('fluid-lab', 'Simulação de fluidos', 'Fluid simulation', '/docs/fluid-simulation/'),
      item('repository-examples', 'Exemplos do repositório', 'Repository examples', '/docs/examples/')
    ]
  }
];

export const ITEMS: MenuItem[] = CHAPTERS.flatMap((chapter) => chapter.items);
