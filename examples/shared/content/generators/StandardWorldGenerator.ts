import type { ChunkContext, WorldGenerator } from '@voxel/engine/chunk-worker';
import { scatterOres, type OreRule } from '@voxel/engine/chunk-worker';
import { BlockType } from '../blocks';
import { CaveCarver } from './caves';
import { coverGround, plantStructures } from './overworldFlora';
import { GLOBAL_HEIGHT, overworldShape, type OverworldShape } from './overworldShape';
import { canyonBand, soilAt } from './overworldSoil';

/** Carvão e ferro, por um único campo de ruído 3D. */
const ORES: OreRule[] = [
  { blockId: BlockType.Coal, threshold: 0.82 },
  { blockId: BlockType.Iron, threshold: -0.86 }
];

/** Acima do terreno mais alto e da arvore mais alta. */
const SKY_Y = GLOBAL_HEIGHT + 30;

/**
 * O mundo padrão. Relevo e biomas vêm de `overworldShape`, o solo de `overworldSoil`, as cavernas de
 * `caves` e as plantas de `overworldFlora`; aqui fica só a ordem das passagens.
 */
export class StandardWorldGenerator implements WorldGenerator {
  public readonly id = 'standard';

  public generate(ctx: ChunkContext): void {
    if (ctx.startY > SKY_Y || ctx.endY <= -512) return;

    const shape = overworldShape(ctx.worldParams.seed, ctx.simplex);
    for (let x = ctx.startX; x < ctx.endX; x++) {
      for (let z = ctx.startZ; z < ctx.endZ; z++) this.fillColumn(ctx, shape, x, z);
    }

    const caves = new CaveCarver(ctx, shape);
    caves.apply();
    plantStructures(ctx, shape, caves);
    coverGround(ctx, shape, caves);
  }

  private fillColumn(ctx: ChunkContext, shape: OverworldShape, x: number, z: number): void {
    const c = shape.at(x, z), sy = c.height;
    for (let y = Math.max(ctx.startY, sy + 1); y < ctx.endY && y <= c.water; y++) ctx.setBlock(x, y, z, BlockType.Water);
    if (ctx.startY > sy) return;

    const { simplex } = ctx;
    const soil = soilAt(simplex, shape.seed, x, z, c);
    const underY = sy - soil.underDepth, deepY = underY - soil.deepDepth;
    const deepslateY = -2 + simplex.noise3d(x / 30, 0, z / 30) * 5;

    for (let y = ctx.startY; y < ctx.endY && y <= sy; y++) {
      let type: number;
      if (y === sy) type = soil.top;
      else if (y >= underY) type = soil.under;
      else if (y >= deepY) type = soil.deep;
      else if (soil.banded && y > 22) type = canyonBand(simplex, x, y, z);
      else {
        type = BlockType.Stone;
        // A rocha escurece com a profundidade, com veios de tufo e minério.
        if (y < sy - 8) {
          if (y < deepslateY) type = BlockType.Deepslate;
          else if (simplex.noise3d(x / 26, y / 17, z / 26) > 0.55) type = BlockType.Tuff;
          type = scatterOres(ctx, x, y, z, ORES) ?? type;
        }
      }
      ctx.setBlock(x, y, z, type);
    }
  }
}
