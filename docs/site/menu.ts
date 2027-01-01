/**
 * O menu da documentacao: 11 capitulos, na ordem em que se aprende a engine. Cada item e uma
 * pagina de `pages/` e mora em `/docs/<id>/`; o primeiro e a entrada, em `/docs/`.
 */
export interface Localized {
  pt: string;
  en: string;
}

export interface MenuItem {
  id: string;
  title: Localized;
}

export interface Chapter {
  /** O desenho do capitulo, em `icons.ts`. */
  icon: string;
  title: Localized;
  items: MenuItem[];
}

const item = (id: string, pt: string, en: string): MenuItem => ({ id, title: { pt, en } });
const mod = (id: string, name: string): MenuItem => item(id, name, name);

export const CHAPTERS: Chapter[] = [
  {
    icon: 'start',
    title: { pt: 'Começar', en: 'Start' },
    items: [
      item('what-is', 'O que é a engine', 'What the engine is'),
      item('first-world', 'Primeiro mundo', 'First world'),
      item('how-it-works', 'Como a engine funciona', 'How the engine works'),
      item('units', 'Medidas e coordenadas', 'Units and coordinates'),
      item('glossary', 'Glossário', 'Glossary'),
      item('current-limits', 'Limites atuais', 'Current limits')
    ]
  },
  {
    icon: 'page',
    title: { pt: 'A página', en: 'The page' },
    items: [
      mod('voxel-engine', 'VoxelEngine'),
      item('events', 'Eventos e mensagens', 'Events and messages'),
      mod('orbit-camera-rig', 'createOrbitCameraRig')
    ]
  },
  {
    icon: 'engine',
    title: { pt: 'Engine worker', en: 'Engine worker' },
    items: [
      mod('run-engine-worker', 'runEngineWorker'),
      item('engine-context', 'EngineContext e plugins', 'EngineContext and plugins'),
      mod('command-registry', 'CommandRegistry'),
      item('built-in-commands', 'Comandos prontos', 'Built-in commands'),
      mod('game-loop', 'GameLoop')
    ]
  },
  {
    icon: 'blocks',
    title: { pt: 'Blocos', en: 'Blocks' },
    items: [
      mod('block-registry', 'blockRegistry'),
      item('block-surface', 'Cor, superfície e luz', 'Colour, surface and light'),
      item('custom-shapes', 'Formas próprias', 'Custom shapes')
    ]
  },
  {
    icon: 'chunks',
    title: { pt: 'Chunks e geração', en: 'Chunks and generation' },
    items: [
      mod('run-chunk-worker', 'runChunkWorker'),
      mod('chunk-data', 'ChunkData'),
      mod('chunk-geometry', 'ChunkGeometry'),
      item('choose-generator', 'Escolher um gerador', 'Choosing a generator'),
      mod('world-generator', 'WorldGenerator'),
      mod('create-world', 'createWorld'),
      item('terrain-layers', 'Camadas de relevo', 'Terrain layers'),
      item('regions', 'Regiões', 'Regions'),
      item('biomes', 'Biomas', 'Biomes'),
      item('surface-and-ores', 'Superfície e minérios', 'Surface and ores'),
      mod('custom-generator', 'customGenerator'),
      mod('volume-generator', 'volumeGenerator'),
      mod('cave-carver', 'CaveCarver'),
      item('rng', 'RNG e ruído', 'RNG and noise')
    ]
  },
  {
    icon: 'world',
    title: { pt: 'Mundo', en: 'World' },
    items: [
      mod('procedural-world', 'ProceduralWorld'),
      item('world-options', 'Opções do mundo', 'World options'),
      item('read-and-edit', 'Leitura e edição', 'Reading and editing'),
      item('async-voxels', 'Carregamento assíncrono', 'Asynchronous loading'),
      item('voxel-light', 'Luz dos voxels', 'Voxel light'),
      mod('dimension-registry', 'dimensionRegistry'),
      mod('sky', 'Sky'),
      mod('environment', 'Environment'),
      item('thread-types', 'Tipos entre threads', 'Types between threads')
    ]
  },
  {
    icon: 'player',
    title: { pt: 'Física, jogador e entidades', en: 'Physics, player and entities' },
    items: [
      mod('kinematic-body', 'KinematicBody'),
      mod('raycast-voxel', 'raycastVoxel'),
      mod('player', 'Player'),
      mod('voxel-tool', 'VoxelTool'),
      item('entities', 'Entidades', 'Entities'),
      mod('bodies-within', 'bodiesWithin'),
      mod('voxel-particles', 'VoxelParticles')
    ]
  },
  {
    icon: 'fluids',
    title: { pt: 'Fluidos', en: 'Fluids' },
    items: [
      item('choose-fluid', 'Escolher o simulador', 'Choosing a simulator'),
      item('register-fluid', 'Registrar um fluido', 'Registering a fluid'),
      mod('fluid-ca', 'FluidCellularAutomata'),
      mod('fluid-volume', 'FluidVolume'),
      mod('run-fluid-worker', 'runFluidWorker')
    ]
  },
  {
    icon: 'rendering',
    title: { pt: 'Imagem', en: 'Rendering' },
    items: [
      item('mesh-or-raymarch', 'Malha ou raymarch', 'Mesh or raymarch'),
      mod('shader-pipeline', 'ShaderPipeline'),
      mod('ssao-pass', 'SsaoPass'),
      mod('volumetric-pass', 'VolumetricPass'),
      mod('bloom-pass', 'BloomPass'),
      mod('cinematic-pass', 'CinematicPass'),
      mod('fxaa-pass', 'FxaaPass'),
      mod('shadow-map', 'ShadowMap'),
      mod('post-processor', 'PostProcessor'),
      mod('dynamic-resolution', 'DynamicResolution'),
      item('three-objects', 'Objetos Three.js', 'Three.js objects'),
      mod('scene-object', 'SceneObject')
    ]
  },
  {
    icon: 'performance',
    title: { pt: 'Desempenho', en: 'Performance' },
    items: [
      item('measure', 'Medir', 'Measuring'),
      item('tune', 'Ajustar', 'Tuning')
    ]
  },
  {
    icon: 'applications',
    title: { pt: 'Aplicações', en: 'Applications' },
    items: [
      item('lidar', 'Lidar', 'Lidar'),
      item('tomography', 'Tomografia', 'Tomography'),
      item('real-places', 'Avenida Paulista', 'Avenida Paulista'),
      item('digital-twin', 'Gêmeo digital', 'Digital twin'),
      item('fluid-lab', 'Simulação de fluidos', 'Fluid simulation'),
      item('repository-examples', 'Exemplos do repositório', 'Repository examples')
    ]
  }
];

export const ITEMS: MenuItem[] = CHAPTERS.flatMap((chapter) => chapter.items);
