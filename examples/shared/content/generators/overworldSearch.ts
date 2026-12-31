import type { BiomeInfo, OverworldBiome } from './overworldBiomes';
import { CLIMATE_BIOMES } from './overworldBiomes';
import { isClearing } from './overworldFlora';
import { OASIS_CELL, VOLCANO_CELL, type OverworldShape } from './overworldShape';

/** Um lugar para ficar em pe: `y` e o ultimo bloco do chao. */
export interface Landing { x: number; y: number; z: number }

/** Folga, em blocos, entre o jogador e a planta grande mais proxima: a boa e a que basta na mata fechada. */
const ROOMY = 5, TIGHT = 3;

/** As casas do anel quadrado `ring`, da mais proxima do centro para a mais distante. */
function ringCells(ring: number): Array<[number, number]> {
  const cells: Array<[number, number]> = [];
  for (let a = -ring; a <= ring; a++) {
    for (let b = -ring; b <= ring; b++) {
      if (Math.max(Math.abs(a), Math.abs(b)) === ring) cells.push([a, b]);
    }
  }
  return cells.sort((p, q) => p[0] ** 2 + p[1] ** 2 - q[0] ** 2 - q[1] ** 2);
}

/** Chao seco, sem lava e sem barranco em volta. */
function isStandable(shape: OverworldShape, x: number, z: number, clearance: number): boolean {
  const c = shape.at(x, z), y = c.height;
  if (y < c.water || c.lava !== 'none') return false;
  for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
    const side = shape.at(x + dx, z + dz);
    if (side.lava !== 'none' || Math.abs(side.height - y) > 2) return false;
  }
  return isClearing(shape, x, z, clearance);
}

/** Lugares para ficar em pe em volta de um ponto, dos mais proximos aos mais distantes. */
function landingsAround(
  shape: OverworldShape, x: number, z: number, reach: number, count: number, clearance: number, accept: (biome: OverworldBiome, strength: number) => boolean
): Landing[] {
  const found: Landing[] = [];
  for (let ring = 0; ring * 3 <= reach; ring++) {
    for (const [a, b] of ringCells(ring)) {
      const px = x + a * 3, pz = z + b * 3, c = shape.at(px, pz);
      if (!accept(c.biome, c.strength) || !isStandable(shape, px, pz, clearance)) continue;
      found.push({ x: px, y: c.height, z: pz });
      if (found.length === count) return found;
    }
  }
  return found;
}

const SPOTS = 8;

/** Um pouco para dentro do bioma e com folga, se der; senao, em qualquer parte dele. */
function landingsIn(shape: OverworldShape, x: number, z: number, id: OverworldBiome): Landing[] {
  for (const clearance of [ROOMY, TIGHT]) {
    const inside = landingsAround(shape, x, z, 60, SPOTS, clearance, (biome, strength) => biome === id && strength > 0.7);
    if (inside.length) return inside;
  }
  return landingsAround(shape, x, z, 40, SPOTS, TIGHT, (biome) => biome === id);
}

/**
 * Onde pousar no bioma mais proximo de um ponto: alguns lugares vizinhos, o melhor primeiro, porque
 * uma boca de caverna pode ter comido o chao de um deles. Vazio se nao ha nenhum ate `reach` blocos.
 */
export function nearestBiome(shape: OverworldShape, { id }: BiomeInfo, x: number, z: number, reach = 8000): Landing[] {
  x = Math.floor(x);
  z = Math.floor(z);
  // Vulcao e oasis tem lugar marcado, um por celula; os outros se procuram em passos menores que eles.
  if (id === 'volcanic' || id === 'oasis') return nearestLandmark(shape, id, x, z, reach);

  const byClimate = (CLIMATE_BIOMES as readonly OverworldBiome[]).includes(id);
  const step = 48;
  for (let ring = 0; ring * step <= reach; ring++) {
    for (const [a, b] of ringCells(ring)) {
      const px = x + a * step, pz = z + b * step;
      if ((byClimate ? shape.climateBiomeAt(px, pz) : shape.at(px, pz).biome) !== id) continue;
      const spots = landingsIn(shape, px, pz, id);
      if (spots.length) return spots;
    }
  }
  return [];
}

function nearestLandmark(shape: OverworldShape, id: 'volcanic' | 'oasis', x: number, z: number, reach: number): Landing[] {
  const cell = id === 'oasis' ? OASIS_CELL : VOLCANO_CELL;
  const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
  const found: Array<{ x: number; z: number; d: number }> = [];
  let last = Math.ceil(reach / cell);
  for (let ring = 0; ring <= last; ring++) {
    for (const [a, b] of ringCells(ring)) {
      const place = id === 'oasis'
        ? shape.oasisIn((cx + a) * cell, (cz + b) * cell)
        : shape.volcanoIn((cx + a) * cell, (cz + b) * cell);
      if (!place || shape.at(place.x, place.z).biome !== id) continue;
      // No oasis, a margem; no vulcao, o pe do cone.
      const px = id === 'oasis' ? place.x : place.x + place.radius + 8;
      found.push({ x: px, z: place.z, d: Math.hypot(place.x - x, place.z - z) });
      // O ponto dentro da celula varia: a celula seguinte ainda pode ter um mais perto.
      last = Math.min(last, ring + 1);
    }
  }
  for (const place of found.sort((p, q) => p.d - q.d)) {
    const spots = landingsAround(shape, place.x, place.z, 45, SPOTS, TIGHT, (biome) => biome === id);
    if (spots.length) return spots;
  }
  return [];
}

/** Onde se comeca o jogo: clima ameno, com madeira ou campo aberto por perto. */
const GENTLE: ReadonlySet<OverworldBiome> = new Set(['plains', 'flower_fields', 'forest', 'birch', 'autumn', 'cherry', 'savanna']);

/** Se da para andar em volta: nenhum barranco nem agua a menos de seis blocos. */
function isLevel(shape: OverworldShape, x: number, z: number): boolean {
  const { height } = shape.at(x, z);
  for (let dx = -6; dx <= 6; dx += 3) {
    for (let dz = -6; dz <= 6; dz += 3) {
      const c = shape.at(x + dx, z + dz);
      if (Math.abs(c.height - height) > 2 || c.height < c.water) return false;
    }
  }
  return true;
}

/** A direcao com a vista mais aberta, em radianos: 0 olha para -Z. */
function openView(shape: OverworldShape, x: number, z: number): number {
  const eyes = shape.at(x, z).height + 2;
  let best = 0, least = Infinity;
  for (let k = 0; k < 8; k++) {
    const yaw = k * Math.PI / 4;
    let blocked = 0;
    for (let d = 4; d <= 48; d += 4) {
      const c = shape.at(Math.round(x - Math.sin(yaw) * d), Math.round(z - Math.cos(yaw) * d));
      blocked = Math.max(blocked, (Math.max(c.height, c.water) - eyes) / d);
    }
    if (blocked < least) { least = blocked; best = yaw; }
  }
  return best;
}

/** O nascimento de uma semente: chao seco, plano e aberto num bioma ameno, o mais perto da origem. */
export function findSpawn(shape: OverworldShape): Landing & { yaw: number } {
  for (let ring = 0; ring <= 125; ring++) {
    for (const [a, b] of ringCells(ring)) {
      const x = a * 32, z = b * 32, c = shape.at(x, z);
      if (c.height < c.water || !GENTLE.has(c.biome)) continue;
      const spot = landingsAround(shape, x, z, 15, SPOTS, ROOMY, (biome) => GENTLE.has(biome))
        .find((s) => isLevel(shape, s.x, s.z));
      if (spot) return { ...spot, yaw: openView(shape, spot.x, spot.z) };
    }
  }
  return { x: 0, y: shape.at(0, 0).height, z: 0, yaw: 0 };
}
