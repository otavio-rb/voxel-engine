import { AIR, type ChunkContext } from '@voxel/engine/chunk-worker';
import { BlockType } from '../blocks';
import type { CaveCarver } from './caves';
import type { OverworldBiome } from './overworldBiomes';
import { canyonBand, soilAt } from './overworldSoil';
import { SEA_LEVEL, columnHash, isFreezing, type Column, type OverworldShape } from './overworldShape';
import { MAX_REACH, Planter, type Dice } from './overworldTrees';

const B = BlockType;

/** Uma muda por celula, no maximo. */
const CELL = 7;
/** Acima disto nenhuma estrutura chega, e abaixo nenhuma raiz. */
const TALLEST = 36, DEEPEST = 6;

interface Spot { p: Planter; x: number; y: number; z: number; d: Dice; c: Column; shape: OverworldShape }

/** O que nasce numa celula. `roll` decide o que, e o que sobra dele fica vazio. */
type Grow = (s: Spot, roll: number) => void;

/** Escolhe por faixas de `roll`: `[chance, o que plantar]`. */
const mix = (...options: Array<[number, (s: Spot) => void]>): Grow => (s, roll) => {
  for (const [chance, grow] of options) {
    if (roll < chance) return grow(s);
    roll -= chance;
  }
};

/** Mata fechada com clareiras: a chance cai onde o ruido e baixo. */
const wooded = (grow: Grow): Grow => (s, roll) => {
  const open = s.shape.noise.noise(s.x / 64 + 300, s.z / 64);
  grow(s, open < -0.55 ? roll + 0.55 : open < -0.3 ? roll + 0.2 : roll);
};

const autumnLeaves = (s: Spot): [number, number] => {
  // Manchas da mesma cor, com vizinhas de outra no meio.
  const tint = s.shape.noise.noise(s.x / 46, s.z / 46 + 500) + (s.d.next() - 0.5) * 1.1;
  return tint > 0.28 ? [B.RedLeaves, B.OrangeLeaves] : tint < -0.28 ? [B.YellowLeaves, B.OrangeLeaves] : [B.OrangeLeaves, B.YellowLeaves];
};

const GROW: Partial<Record<OverworldBiome, Grow>> = {
  plains: mix(
    [0.035, ({ p, x, y, z, d }) => p.oak(x, y, z, d, B.Wood, B.Leaves)],
    [0.012, ({ p, x, y, z, d }) => p.greatOak(x, y, z, d, B.Wood, B.Leaves)],
    [0.05, ({ p, x, y, z, d }) => p.bush(x, y, z, d, B.Leaves)],
    [0.015, ({ p, x, y, z, d }) => p.boulder(x, y, z, d, B.Stone, B.Moss)]
  ),

  flower_fields: mix(
    [0.014, ({ p, x, y, z, d }) => p.greatOak(x, y, z, d, B.Wood, B.Leaves)],
    [0.02, ({ p, x, y, z, d }) => p.birch(x, y, z, d)],
    [0.03, ({ p, x, y, z, d }) => p.bush(x, y, z, d, B.BirchLeaves)]
  ),

  forest: wooded(mix(
    [0.40, ({ p, x, y, z, d }) => p.oak(x, y, z, d, B.Wood, B.Leaves)],
    [0.16, ({ p, x, y, z, d }) => p.greatOak(x, y, z, d, B.Wood, B.Leaves)],
    [0.05, ({ p, x, y, z, d }) => p.birch(x, y, z, d)],
    [0.10, ({ p, x, y, z, d }) => p.bush(x, y, z, d, B.Leaves)],
    [0.04, ({ p, x, y, z, d }) => p.fallenLog(x, y, z, d, B.Wood, B.BrownMushroom)],
    [0.03, ({ p, x, y, z, d }) => p.boulder(x, y, z, d, B.Stone, B.Moss)]
  )),

  birch: wooded(mix(
    [0.34, ({ p, x, y, z, d }) => p.birch(x, y, z, d)],
    [0.20, ({ p, x, y, z, d }) => p.slender(x, y, z, d, B.BirchLog, B.BirchLeaves)],
    [0.03, ({ p, x, y, z, d }) => p.snag(x, y, z, d, B.BirchLog)],
    [0.07, ({ p, x, y, z, d }) => p.bush(x, y, z, d, B.BirchLeaves, B.BirchLog)],
    [0.04, ({ p, x, y, z, d }) => p.fallenLog(x, y, z, d, B.BirchLog)]
  )),

  autumn: wooded(mix(
    [0.32, (s) => s.p.oak(s.x, s.y, s.z, s.d, B.Wood, ...autumnLeaves(s))],
    [0.20, (s) => s.p.greatOak(s.x, s.y, s.z, s.d, B.Wood, ...autumnLeaves(s))],
    [0.10, ({ p, x, y, z, d }) => p.slender(x, y, z, d, B.BirchLog, B.YellowLeaves)],
    [0.08, (s) => s.p.bush(s.x, s.y, s.z, s.d, autumnLeaves(s)[0])],
    [0.05, ({ p, x, y, z, d }) => p.fallenLog(x, y, z, d, B.Wood, B.BrownMushroom)],
    [0.03, ({ p, x, y, z, d }) => p.stump(x, y, z, d, B.Wood)],
    [0.03, ({ p, x, y, z, d }) => p.boulder(x, y, z, d, B.Stone, B.Moss)]
  )),

  cherry: mix(
    [0.24, ({ p, x, y, z, d }) => p.cherry(x, y, z, d)],
    [0.10, ({ p, x, y, z, d }) => p.weepingCherry(x, y, z, d)],
    [0.05, ({ p, x, y, z, d }) => p.bush(x, y, z, d, B.CherryLeaves)],
    [0.03, ({ p, x, y, z, d }) => p.boulder(x, y, z, d, B.Stone, B.Moss)]
  ),

  taiga: wooded(mix(
    [0.32, ({ p, x, y, z, d, c }) => p.pine(x, y, z, d, false, isFreezing(c))],
    [0.24, ({ p, x, y, z, d, c }) => p.pine(x, y, z, d, true, isFreezing(c))],
    [0.05, ({ p, x, y, z, d }) => p.snag(x, y, z, d, B.PineLog)],
    [0.06, ({ p, x, y, z, d }) => p.fallenLog(x, y, z, d, B.PineLog, B.RedMushroom)],
    [0.06, ({ p, x, y, z, d }) => p.boulder(x, y, z, d, B.Stone, B.Moss)],
    [0.05, ({ p, x, y, z, d }) => p.bush(x, y, z, d, B.PineLeaves, B.PineLog)]
  )),

  snow_tundra: mix(
    [0.035, ({ p, x, y, z, d }) => p.pine(x, y, z, d, true, true)],
    [0.02, ({ p, x, y, z, d }) => p.snag(x, y, z, d, B.PineLog)],
    [0.05, ({ p, x, y, z, d }) => p.boulder(x, y, z, d, B.Stone, B.Snow)],
    [0.02, ({ p, x, y, z, d }) => p.iceSpike(x, y, z, d, false)]
  ),

  glacier: (s, roll) => {
    const { p, x, y, z, d } = s;
    // As agulhas nascem em campos, e nao espalhadas por igual.
    const field = s.shape.noise.noise(x / 58, z / 58 + 800);
    if (field > 0.2 && roll < 0.16) p.iceSpike(x, y, z, d, true);
    else if (roll < (field > 0 ? 0.36 : 0.05)) p.iceSpike(x, y, z, d, false);
    else if (roll > 0.96) p.boulder(x, y, z, d, B.PackedIce, B.Snow);
  },

  desert: mix(
    [0.045, ({ p, x, y, z, d }) => p.saguaro(x, y, z, d)],
    [0.012, ({ p, x, y, z, d }) => p.boulder(x, y, z, d, B.Sandstone, B.Sand)],
    [0.008, ({ p, x, y, z, d }) => p.snag(x, y, z, d, B.AcaciaLog)]
  ),

  oasis: mix(
    [0.55, ({ p, x, y, z, d }) => p.palm(x, y, z, d)],
    [0.2, ({ p, x, y, z, d }) => p.bush(x, y, z, d, B.PalmLeaves, B.PalmLog)]
  ),

  canyon: mix(
    [0.05, ({ p, x, y, z, d, shape }) => p.hoodoo(x, y, z, d, (h) => canyonBand(shape.noise, x, h, z))],
    [0.03, ({ p, x, y, z, d }) => p.saguaro(x, y, z, d)],
    [0.03, ({ p, x, y, z, d }) => p.snag(x, y, z, d, B.AcaciaLog)],
    [0.03, ({ p, x, y, z, d }) => p.boulder(x, y, z, d, B.RedTerracotta, B.OrangeTerracotta)]
  ),

  savanna: mix(
    [0.10, ({ p, x, y, z, d }) => p.acacia(x, y, z, d)],
    [0.05, ({ p, x, y, z, d }) => p.bush(x, y, z, d, B.AcaciaLeaves, B.AcaciaLog)],
    [0.015, ({ p, x, y, z, d }) => p.snag(x, y, z, d, B.AcaciaLog)],
    [0.02, ({ p, x, y, z, d }) => p.boulder(x, y, z, d, B.Stone, B.Sandstone)]
  ),

  jungle: mix(
    [0.13, ({ p, x, y, z, d }) => p.jungleGiant(x, y, z, d)],
    [0.42, ({ p, x, y, z, d }) => p.jungleTree(x, y, z, d)],
    [0.22, ({ p, x, y, z, d }) => p.bush(x, y, z, d, B.JungleLeaves, B.JungleLog)],
    [0.05, ({ p, x, y, z, d }) => p.fallenLog(x, y, z, d, B.JungleLog, B.Fern)],
    [0.03, ({ p, x, y, z, d }) => p.boulder(x, y, z, d, B.Stone, B.Moss)]
  ),

  swamp: mix(
    [0.32, ({ p, x, y, z, d }) => p.mangrove(x, y, z, d)],
    [0.06, ({ p, x, y, z, d, c }) => { if (c.height >= SEA_LEVEL) p.snag(x, y, z, d, B.MangroveLog); }],
    [0.07, ({ p, x, y, z, d, c }) => { if (c.height >= SEA_LEVEL) p.bush(x, y, z, d, B.MangroveLeaves, B.MangroveLog); }],
    [0.06, ({ p, x, y, z, d, c }) => { if (c.height >= SEA_LEVEL) p.fallenLog(x, y, z, d, B.MangroveLog, B.BrownMushroom); }]
  ),

  mountains: (s, roll) => {
    const { p, x, y, z, d, c } = s, snow = isFreezing(c);
    if (roll < 0.24 * (1 - (y - 72) / 18)) {
      // As arvores da encosta sao as do clima em volta.
      if (c.temp < 0.2) p.pine(x, y, z, d, d.chance(0.5), snow);
      else if (c.moisture > 0) p.bush(x, y, z, d, B.Leaves);
      else if (roll < 0.05) p.acacia(x, y, z, d);
    }
    else if (roll > 0.94) p.boulder(x, y, z, d, B.Stone, snow ? B.Snow : B.Gravel);
  },

  volcanic: mix(
    [0.09, ({ p, x, y, z, d, c }) => { if (!c.onCone) p.snag(x, y, z, d, B.Wood); }],
    [0.05, ({ p, x, y, z, d, c }) => { if (!c.onCone) p.boulder(x, y, z, d, B.Basalt, B.Obsidian); }]
  )
};

/** Onde a celula poe a muda dela. */
function sproutAt(seed: number, gx: number, gz: number): [number, number] {
  return [gx * CELL + Math.floor(columnHash(seed, gx, gz, 101) * (CELL - 1)), gz * CELL + Math.floor(columnHash(seed, gx, gz, 102) * (CELL - 1))];
}

/** Se cabe planta grande na coluna: em terra firme, menos no pantano, onde o mangue nasce na poca. */
function canGrow(c: Column): boolean {
  if (c.biome === 'swamp') return c.height >= SEA_LEVEL - 2;
  if (c.biome === 'oasis') return c.height > c.water;
  return c.height > SEA_LEVEL + 1;
}

/** Arvores, arbustos, troncos e pedras que tocam este chunk, inclusive os que nascem fora dele. */
export function plantStructures(ctx: ChunkContext, shape: OverworldShape, caves: CaveCarver): void {
  const { seed } = shape;
  const planter = new Planter(ctx, seed, (x, z) => shape.at(x, z).height);

  for (let gx = Math.floor((ctx.startX - MAX_REACH) / CELL) - 1; gx * CELL <= ctx.endX + MAX_REACH; gx++) {
    for (let gz = Math.floor((ctx.startZ - MAX_REACH) / CELL) - 1; gz * CELL <= ctx.endZ + MAX_REACH; gz++) {
      const [x, z] = sproutAt(seed, gx, gz);
      if (x < ctx.startX - MAX_REACH || x >= ctx.endX + MAX_REACH || z < ctx.startZ - MAX_REACH || z >= ctx.endZ + MAX_REACH) continue;

      const c = shape.at(x, z), y = c.height;
      if (y + TALLEST < ctx.startY || y - DEEPEST >= ctx.endY || !canGrow(c)) continue;
      const grow = GROW[c.biome];
      if (!grow || c.lava !== 'none' || caves.isOpen(x, y, z)) continue;
      grow({ p: planter, x, y, z, d: planter.dice(x, z, 104), c, shape }, columnHash(seed, gx, gz, 103));
    }
  }
}

/** Se nenhuma planta grande nasce a menos de `radius` blocos: um lugar aberto para por o jogador. */
export function isClearing(shape: OverworldShape, x: number, z: number, radius: number): boolean {
  for (let gx = Math.floor((x - radius) / CELL) - 1; gx * CELL <= x + radius; gx++) {
    for (let gz = Math.floor((z - radius) / CELL) - 1; gz * CELL <= z + radius; gz++) {
      const [sx, sz] = sproutAt(shape.seed, gx, gz);
      if (Math.abs(sx - x) > radius || Math.abs(sz - z) > radius) continue;
      const c = shape.at(sx, sz);
      if (canGrow(c) && columnHash(shape.seed, gx, gz, 103) < DENSITY[c.biome]) return false;
    }
  }
  return true;
}

/** A parte das celulas que recebe algo, por bioma. Um pouco acima do certo: so serve para fugir delas. */
const DENSITY: Record<OverworldBiome, number> = {
  plains: 0.12, flower_fields: 0.07, forest: 0.8, birch: 0.7, autumn: 0.82, cherry: 0.43, taiga: 0.79,
  snow_tundra: 0.13, glacier: 0.37, desert: 0.07, oasis: 0.76, canyon: 0.15, savanna: 0.19, jungle: 0.86,
  swamp: 0.52, mountains: 0.25, volcanic: 0.15
};

// ── Plantas rasteiras ────────────────────────────────────────────────────────

/** O que cobre o bloco de cima de uma coluna, ou `AIR`. */
function coverAt(shape: OverworldShape, x: number, z: number, c: Column): number {
  const { noise: n, seed } = shape;
  const roll = columnHash(seed, x, z, 201), kind = columnHash(seed, x, z, 202);

  switch (c.biome) {
    case 'plains': {
      const tuft = n.noise(x / 21, z / 21 + 5);
      if (roll < (tuft > 0.1 ? 0.2 : 0.05)) return B.TallGrass;
      if (roll > 0.88 && n.noise(x / 30 + 9, z / 30) > 0.42) return kind < 0.45 ? B.YellowFlower : kind < 0.8 ? B.Daisy : B.RedFlower;
      return AIR;
    }
    case 'flower_fields': {
      // Faixas que serpenteiam, uma flor em cada, com trilhas de grama no meio.
      const u = (x * 0.55 + z * 0.84 + n.noise(x / 70, z / 70) * 15) / 11, band = Math.floor(u), across = u - band;
      if (across > 0.84) return roll < 0.1 ? B.TallGrass : AIR;
      if (roll > 0.62) return AIR;
      const which = columnHash(seed, band, 0, 203);
      return which < 0.56 ? B.Lavender : which < 0.7 ? B.Tulip : which < 0.84 ? B.Daisy : which < 0.93 ? B.YellowFlower : B.RedFlower;
    }
    case 'forest':
      if (roll < 0.07) return B.TallGrass;
      if (roll < 0.11) return B.Fern;
      if (roll > 0.992) return kind < 0.5 ? B.BrownMushroom : B.RedMushroom;
      return roll > 0.975 ? B.YellowFlower : AIR;
    case 'birch':
      if (roll < 0.09) return B.TallGrass;
      return roll > 0.9 && n.noise(x / 26, z / 26 + 14) > 0.2 ? (kind < 0.6 ? B.Daisy : B.Tulip) : AIR;
    case 'autumn':
      if (roll < 0.24) return B.LeafLitter;
      if (roll < 0.28) return B.Fern;
      return roll > 0.99 ? B.BrownMushroom : AIR;
    case 'cherry':
      if (roll < 0.26 && n.noise(x / 16, z / 16) > -0.35) return B.PinkPetals;
      if (roll > 0.94) return B.TallGrass;
      return roll > 0.925 ? B.Daisy : AIR;
    case 'taiga':
      if (isFreezing(c)) return roll < 0.02 ? B.DeadBush : AIR;
      if (roll < 0.12) return B.Fern;
      if (roll > 0.993) return B.RedMushroom;
      return roll > 0.97 ? B.Pebbles : AIR;
    case 'snow_tundra':
      return roll < 0.012 ? B.DeadBush : roll > 0.986 ? B.Pebbles : AIR;
    case 'desert':
      return roll < 0.007 ? B.DeadBush : roll > 0.996 ? B.Pebbles : AIR;
    case 'oasis':
      if (c.height === c.water) return roll < 0.45 ? B.Reeds : AIR;
      return roll < 0.26 ? B.TallGrass : roll > 0.95 ? B.RedFlower : AIR;
    case 'canyon':
      return roll < 0.02 ? B.DeadBush : roll > 0.975 ? B.Pebbles : AIR;
    case 'savanna': {
      const tuft = n.noise(x / 18 + 3, z / 18);
      if (roll < (tuft > 0 ? 0.32 : 0.12)) return B.DryTallGrass;
      return roll > 0.994 ? B.DeadBush : AIR;
    }
    case 'jungle':
      if (roll < 0.13) return B.Fern;
      if (roll < 0.2) return B.TallGrass;
      return roll > 0.99 ? B.RedFlower : roll > 0.982 ? B.BigDripleaf : AIR;
    case 'swamp':
      if (c.height === SEA_LEVEL && roll < 0.22) return B.Reeds;
      if (roll < 0.13) return B.TallGrass;
      return roll > 0.985 ? B.BrownMushroom : AIR;
    case 'mountains':
      if (isFreezing(c)) return AIR;
      return roll > 0.972 ? B.Pebbles : AIR;
    default:
      return AIR;
  }
}

/** O que cresce em cada chao; o resto fica nu, mesmo dentro do bioma. */
const FERTILE = new Set<number>([B.Grass, B.Dirt, B.Podzol, B.Moss, B.DryGrass, B.SwampGrass, B.AutumnGrass, B.Mud]);
const BARREN_PLANTS = new Set<number>([B.DeadBush, B.Pebbles, B.Reeds]);

/** Plantas rasteiras, nenufares e o gelo do mar: uma coisa por coluna, depois de tudo pronto. */
export function coverGround(ctx: ChunkContext, shape: OverworldShape, caves: CaveCarver): void {
  for (let z = ctx.startZ; z < ctx.endZ; z++) {
    for (let x = ctx.startX; x < ctx.endX; x++) {
      const c = shape.at(x, z);
      if (c.height < c.water) {
        coverWater(ctx, shape, x, z, c);
        continue;
      }
      if (c.height <= SEA_LEVEL + 1 && c.biome !== 'swamp' && c.biome !== 'oasis') continue;

      const y = c.height + 1;
      if (y < ctx.startY || y >= ctx.endY || ctx.getBlock(x, y, z) !== AIR) continue;
      const cover = coverAt(shape, x, z, c);
      if (cover === AIR) continue;
      // O chao pode ter ido embora com uma caverna, ou estar no chunk de baixo.
      const floor = y > ctx.startY ? ctx.getBlock(x, y - 1, z)
        : caves.isOpen(x, y - 1, z) ? AIR : soilAt(shape.noise, shape.seed, x, z, c).top;
      if (floor === AIR || floor === B.Water) continue;
      if (BARREN_PLANTS.has(cover) || FERTILE.has(floor)) ctx.setBlock(x, y, z, cover);
    }
  }
}

function coverWater(ctx: ChunkContext, shape: OverworldShape, x: number, z: number, c: Column): void {
  const roll = columnHash(shape.seed, x, z, 204);
  // Mar congelado no frio, partido em placas.
  if (c.water === SEA_LEVEL && c.temp < -0.42 && c.biome !== 'volcanic') {
    const floe = shape.noise.noise(x / 19, z / 19 + 900) + (-0.42 - c.temp) * 2.4;
    if (floe > 0.1 && ctx.getBlock(x, c.water, z) === B.Water) ctx.setBlock(x, c.water, z, B.Ice);
    return;
  }
  // Nenufar so em agua rasa, em mantas.
  const calm = c.height >= c.water - 4 && shape.noise.noise(x / 13, z / 13 + 40) > -0.1;
  const lilies = !calm ? 0 : c.biome === 'swamp' ? 0.24 : c.biome === 'oasis' ? 0.12 : 0;
  if (roll < lilies && ctx.getBlock(x, c.water + 1, z) === AIR) ctx.setBlock(x, c.water + 1, z, B.LilyPad);
}
