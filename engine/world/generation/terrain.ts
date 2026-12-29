import type { ChunkContext, WorldGenerator } from '../WorldGenerator';
import { AIR } from '../../blocks/BlockRegistry';
import { baseTerrain, composeTerrain, hills, mountains, type TerrainLayer } from './terrainLayers';
import type { TerrainOverride } from './overrides';
import { classifyBiome, type BiomeRule, type ClimateNoiseOptions } from './biomes';
import { applySurfaceLayers, scatterOres, type SurfaceLayerConfig, type OreRule } from './surfaceLayers';
import { CaveCarver, type CaveBiomeConfig, type CaveCarverOptions } from './caves';

export interface WorldOptions {
  id: string;
  /** Composed in order over each column — see `baseTerrain`/`mountains`/`hills`/`flatTerrain`. Put a `baseTerrain` first unless you know you don't need `sample.raw`. Default: plains, hills and mountains around y = 40. */
  terrain?: TerrainLayer[];
  /** XZ regions (see `region()`) whose own `terrain` array replaces the top-level one inside their bounds. First match wins. */
  overrides?: TerrainOverride[];
  /** Omit when `layers` is a single config, used everywhere. */
  biomes?: {
    rules: BiomeRule[];
    temperature?: ClimateNoiseOptions;
    moisture?: ClimateNoiseOptions;
  };
  /** One config for the whole world, or one per biome id (from `biomes.rules`). A biome with no entry stays empty. */
  layers: SurfaceLayerConfig | Record<string, SurfaceLayerConfig>;
  /** Fills every column whose surface is below `level`, up to and including it. */
  water?: { blockId: number; level: number };
  ores?: OreRule[];
  /** How many blocks below the surface ores start appearing. Default 8. */
  oreMinDepth?: number;
  /**
   * Omit to generate a cave-free world. `true` digs bare tunnels, chambers and entrances; with an
   * object, whatever you leave out comes from `water`, `layers` and the terrain.
   */
  caves?: true | Partial<CaveCarverOptions>;
}

const DEFAULT_TERRAIN: TerrainLayer[] = [baseTerrain({ height: 128 }), mountains(), hills({ height: 6 })];

const isSingle = (layers: WorldOptions['layers']): layers is SurfaceLayerConfig => typeof layers.stoneBlockId === 'number';

/** Bare rock everywhere: the carver only digs. */
const bareCaves = (rock: number): CaveBiomeConfig => ({
  id: 'bare',
  test: () => true,
  profile: { tunnelScale: 38, tunnelWidth: 0.225, tunnelSquash: 1.15, chamberScale: 44, chamberThreshold: 0.52, wall: rock, floor: rock, lined: false }
});

function resolveCaves(options: WorldOptions, sampleSurfaceHeight: CaveCarverOptions['sampleSurfaceHeight']): CaveCarverOptions | undefined {
  if (!options.caves) return undefined;
  const custom = options.caves === true ? {} : options.caves;
  const layers = isSingle(options.layers) ? [options.layers] : Object.values(options.layers);
  const waterBlockId = custom.waterBlockId ?? options.water?.blockId;
  const rock = layers.flatMap(({ top, fill, stoneBlockId }) => [stoneBlockId, top?.blockId, fill?.blockId]);
  return {
    sampleSurfaceHeight,
    biomes: [bareCaves(layers[0]?.stoneBlockId ?? AIR)],
    seaLevel: options.water?.level ?? -Infinity,
    waterBlockId: AIR,
    lavaBlockId: AIR,
    rockBlockIds: [...rock, ...(options.ores ?? []).map((ore) => ore.blockId)].filter((id) => id !== undefined),
    ...custom,
    // No water in this world: no lakes either.
    ...(waterBlockId === undefined ? { chamberLakeThreshold: 1 } : { waterBlockId })
  };
}

/**
 * Composes terrain layers + biomes + surface layers + (optionally) caves into one ready
 * `WorldGenerator` — register the result with `worldGeneratorRegistry` and you have a complete
 * terrain-and-caves world. Only `id` and `layers` are required:
 *
 * ```ts
 * createWorld({
 *   id: 'my-world',
 *   layers: { top: { blockId: GRASS, depth: 1 }, stoneBlockId: STONE },
 *   water: { blockId: WATER, level: 40 },
 *   caves: true
 * });
 * ```
 *
 * And each part can be described in full:
 *
 * ```ts
 * worldGeneratorRegistry.register(createWorld({
 *   id: 'my-world',
 *   terrain: [baseTerrain({ height: 128 }), mountains(), hills({ height: 8 })],
 *   biomes: { rules: [
 *     { id: 'desert', test: (c) => c.temp > 0.3 },
 *     { id: 'plains', test: () => true }
 *   ] },
 *   layers: {
 *     desert: { top: { blockId: SAND, depth: 3 }, stoneBlockId: STONE },
 *     plains: { top: { blockId: GRASS, depth: 1 }, fill: { blockId: DIRT, depth: 3 }, stoneBlockId: STONE }
 *   }
 * }));
 * ```
 *
 * Need to carve out an exception (a flat pad for a build site, say)? Add a `region()` to
 * `overrides`. Need something this shape can't express at all — overhangs, floating islands,
 * a pure density field? `customGenerator` hands you one point at a time instead of a heightmap.
 * And `sampleHeight`/`classifyBiome`/`applySurfaceLayers`/`scatterOres`/`CaveCarver` are the
 * same pieces this function calls, exported on their own — call them yourself from a
 * hand-written `generate(ctx)` for anything in between, or skip this module entirely and
 * implement `WorldGenerator` directly as before.
 */
export function createWorld(options: WorldOptions): WorldGenerator {
  const { water, biomes } = options;
  const terrain = options.terrain ?? DEFAULT_TERRAIN;
  const single = isSingle(options.layers) ? options.layers : undefined;
  const byBiome = options.layers as Record<string, SurfaceLayerConfig>;
  if (!single && !biomes) throw new Error(`createWorld "${options.id}": layers por bioma pedem biomes.rules`);
  const overrides = options.overrides ?? [];
  const oreMinDepth = options.oreMinDepth ?? 8;

  const resolveHeight = (ctx: ChunkContext, x: number, z: number): number => {
    const override = overrides.find((o) => o.contains(x, z));
    return composeTerrain(ctx, x, z, override ? override.terrain : terrain).height;
  };

  const caveOptions = resolveCaves(options, resolveHeight);

  return {
    id: options.id,
    generate(ctx: ChunkContext): void {
      for (let z = ctx.startZ; z < ctx.endZ; z++) {
        for (let x = ctx.startX; x < ctx.endX; x++) {
          const height = resolveHeight(ctx, x, z);
          if (water) {
            const yEnd = Math.min(ctx.endY, water.level + 1);
            for (let y = Math.max(ctx.startY, height + 1); y < yEnd; y++) ctx.setBlock(x, y, z, water.blockId);
          }

          const layers = single ?? byBiome[classifyBiome(ctx, x, z, height, biomes!).id];
          if (!layers) continue;
          applySurfaceLayers(ctx, x, z, height, layers);

          if (options.ores && options.ores.length > 0) {
            const yEnd = Math.min(ctx.endY, height - oreMinDepth + 1);
            for (let y = ctx.startY; y < yEnd; y++) {
              if (ctx.getBlock(x, y, z) !== layers.stoneBlockId) continue;
              const ore = scatterOres(ctx, x, y, z, options.ores);
              if (ore !== null) ctx.setBlock(x, y, z, ore);
            }
          }
        }
      }

      if (caveOptions) new CaveCarver(ctx, caveOptions).apply();
    }
  };
}
