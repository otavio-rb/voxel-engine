import { registerDimensions as registerOtherDimensions } from '../../shared/content/dimensions';
import { gameDimensions } from '../../shared/gameDimensions';

export function registerDimensions(): void {
  // ── 1. Overworld & Av. Paulista / MASP (Google 3D Tiles) ─────────────────
  const paulistaAtmosphere = {
    skyType: 'skybox' as const,
    daySkyColor: 0x87ceeb,
    nightSkyColor: 0x050510,
    horizonColor: 0xffa07a,
    ambientDayColor: 0x87ceeb,
    ambientNightColor: 0x0c0c20,
    fogNear: 160.0,
    fogFar: 340.0,
    hasDayNightCycle: true,
    hasClouds: true,
    cloudColor: 0xffffff,
    sunScale: 1.5,
    hasSun: true,
    hasMoon: true,
    starsVisible: 0.0,
    ambientIntensity: 0.75
  };

  const paulistaMaspDef = {
    id: 'paulista_masp',
    name: 'Av. Paulista / MASP (Google 3D Tiles)',
    description: 'Reconstrução 3D fotogramétrica real dos pórticos vermelhos e Vão Livre do MASP e arranha-céus da Avenida Paulista.',
    generatorId: 'paulista_masp',
    coordinateScale: 1.0,
    defaultSpawnY: 34,
    spawnPoint: { x: -65, y: 32, z: -10, yaw: -1.2, pitch: 0.05 },
    accentColor: 0xdc2626,
    physics: { gravity: 0.008, friction: 0.9, jumpForce: 0.16 },
    atmosphere: paulistaAtmosphere,
    celestial: { allowStars: true, allowPlanets: true, allowBlackHoles: true }
  };

  gameDimensions.register({ ...paulistaMaspDef, id: 'overworld' });
  gameDimensions.register(paulistaMaspDef);

  // ── 2. Congresso Nacional • Brasília (Google 3D Tiles) ───────────────────
  gameDimensions.register({
    id: 'congresso',
    name: 'Congresso Nacional • Brasília (Google 3D Tiles)',
    description: 'Eixo Monumental, cúpulas do Senado e da Câmara dos Deputados e torres gêmeas de Oscar Niemeyer em Brasília.',
    generatorId: 'congresso',
    coordinateScale: 1.0,
    defaultSpawnY: 35,
    spawnPoint: { x: -110, y: 34, z: 0, yaw: -Math.PI / 2, pitch: 0.08 },
    accentColor: 0x2563eb,
    physics: { gravity: 0.008, friction: 0.9, jumpForce: 0.16 },
    atmosphere: {
      skyType: 'skybox',
      daySkyColor: 0x60a5fa,
      nightSkyColor: 0x030712,
      horizonColor: 0xfed7aa,
      ambientDayColor: 0x93c5fd,
      ambientNightColor: 0x0f172a,
      fogNear: 180.0,
      fogFar: 400.0,
      hasDayNightCycle: true,
      hasClouds: true,
      cloudColor: 0xffffff,
      sunScale: 1.6,
      hasSun: true,
      hasMoon: true,
      starsVisible: 0.0,
      ambientIntensity: 0.8
    },
    celestial: { allowStars: true, allowPlanets: true, allowBlackHoles: true }
  });

  // ── 3. Parque Trianon & Paulista (Google 3D Tiles) ────────────────────────
  gameDimensions.register({
    id: 'trianon',
    name: 'Parque Trianon & Paulista (Google 3D Tiles)',
    description: 'Mata Atlântica preservada cercada pelas torres da Avenida Paulista.',
    generatorId: 'trianon',
    coordinateScale: 1.0,
    defaultSpawnY: 34,
    spawnPoint: { x: -35, y: 32, z: -40, yaw: 0.5, pitch: 0.0 },
    accentColor: 0x16a34a,
    physics: { gravity: 0.008, friction: 0.9, jumpForce: 0.16 },
    atmosphere: paulistaAtmosphere,
    celestial: { allowStars: true, allowPlanets: true, allowBlackHoles: true }
  });

  // ── 4. Cristo Redentor • Corcovado (Google 3D Tiles) ──────────────────────
  gameDimensions.register({
    id: 'cristo',
    name: 'Cristo Redentor • Corcovado (Google 3D Tiles)',
    description: 'Topo do Morro do Corcovado e monumento do Cristo Redentor no Rio de Janeiro.',
    generatorId: 'cristo',
    coordinateScale: 1.0,
    defaultSpawnY: 45,
    spawnPoint: { x: 0, y: 45, z: 35, yaw: Math.PI, pitch: 0.15 },
    accentColor: 0x38bdf8,
    physics: { gravity: 0.008, friction: 0.9, jumpForce: 0.16 },
    atmosphere: paulistaAtmosphere,
    celestial: { allowStars: true, allowPlanets: true, allowBlackHoles: true }
  });

  registerOtherDimensions();
}
