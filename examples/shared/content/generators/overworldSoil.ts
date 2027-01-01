import { BlockType } from '../blocks';
import type { Simplex } from './overworldBiomes';
import { SEA_LEVEL, columnHash, snowLine, type Column } from './overworldShape';

/** As camadas de uma coluna, de cima para baixo. Abaixo delas vem `rock`. */
export interface Soil {
  top: number;
  under: number;
  /** Quantos blocos de `under` ha debaixo de `top`. */
  underDepth: number;
  deep: number;
  deepDepth: number;
  /** A pedra e listrada pela altura, como no canion. */
  banded: boolean;
}

const B = BlockType;

/** Faixas do canion, de baixo para cima; repetem a cada 20 blocos. */
const BANDS = [
  B.OrangeTerracotta, B.OrangeTerracotta, B.RedTerracotta, B.RedTerracotta, B.OrangeTerracotta,
  B.YellowTerracotta, B.OrangeTerracotta, B.BrownTerracotta, B.RedTerracotta, B.WhiteTerracotta,
  B.OrangeTerracotta, B.OrangeTerracotta, B.YellowTerracotta, B.YellowTerracotta, B.RedTerracotta,
  B.OrangeTerracotta, B.WhiteTerracotta, B.BrownTerracotta, B.OrangeTerracotta, B.RedTerracotta
];

/** A cor da rocha do canion numa altura. As faixas ondulam um pouco, juntas. */
export function canyonBand(n: Simplex, x: number, y: number, z: number): number {
  const i = y + Math.round(n.noise(x / 85, z / 85) * 1.6);
  return BANDS[((i % BANDS.length) + BANDS.length) % BANDS.length];
}

const shared: Soil = { top: 0, under: 0, underDepth: 0, deep: 0, deepDepth: 0, banded: false };

function layers(top: number, under: number, underDepth: number, deep: number = B.Stone, deepDepth = 0, banded = false): Soil {
  shared.top = top;
  shared.under = under;
  shared.underDepth = underDepth;
  shared.deep = deep;
  shared.deepDepth = deepDepth;
  shared.banded = banded;
  return shared;
}

/** O solo de uma coluna. O objeto devolvido e sempre o mesmo: use antes da proxima chamada. */
export function soilAt(n: Simplex, seed: number, x: number, z: number, c: Column): Soil {
  const sy = c.height, shore = sy <= SEA_LEVEL + 1;

  switch (c.biome) {
    case 'volcanic': {
      if (c.lava !== 'none') return layers(B.Lava, B.Magma, 2, B.Basalt, 200);
      let top: number = B.Basalt;
      if (c.onCone) {
        const r = n.noise3d(x / 5, sy / 5, z / 5);
        top = r > 0.4 ? B.Magma : r < -0.3 ? B.Ash : B.Basalt;
      } else {
        const r = n.noise3d(x / 7, 0, z / 7);
        top = r > 0.15 ? B.Ash : r < -0.55 ? B.Obsidian : r < -0.3 ? B.Magma : B.Basalt;
      }
      return layers(top, B.Basalt, 2, B.Basalt, 200);
    }

    case 'mountains': {
      const rough = n.noise(x / 10, z / 10);
      if (sy >= snowLine(c.temp) + rough * 4) return layers(B.Snow, B.Snow, sy > 96 ? 2 : 1);
      // Encosta: pedra, cascalho solto e manchas de relva alpina que somem com a altura.
      if (n.noise(x / 24 + 70, z / 24) > 0.52) return layers(B.Gravel, B.Gravel, 1);
      if (rough < -0.12 - (sy - 72) * 0.035) return layers(B.Grass, B.Dirt, 2);
      return layers(n.noise(x / 14, z / 14 + 40) > 0.6 ? B.Tuff : B.Stone, B.Stone, 0);
    }

    case 'desert':
      return layers(B.Sand, B.Sand, 3, B.Sandstone, 6);

    case 'oasis':
      return sy < c.water ? layers(B.Clay, B.Clay, 1, B.Sandstone, 6)
        : sy === c.water ? layers(B.Sand, B.Sand, 3, B.Sandstone, 6)
        : layers(B.Grass, B.Dirt, 2, B.Sandstone, 6);

    case 'canyon': {
      if (shore) return layers(B.RedSand, B.RedSand, 3, B.Sandstone, 4);
      const loose = n.noise(x / 21, z / 21 + 10);
      if (sy < 41) return layers(loose > 0.55 ? B.Gravel : B.RedSand, B.RedSand, 2, B.Stone, 0, true);
      if (loose > 0.25) return layers(B.RedSand, B.RedSand, 0, B.Stone, 0, true);
      return layers(loose < -0.45 ? B.RedTerracotta : B.OrangeTerracotta, B.OrangeTerracotta, 0, B.Stone, 0, true);
    }

    case 'savanna': {
      if (shore) break;
      const worn = n.noise(x / 16, z / 16 + 25);
      return layers(worn > 0.56 ? B.Dirt : worn < -0.74 ? B.RedSand : B.DryGrass, B.Dirt, 3, B.Sandstone, 2);
    }

    case 'swamp': {
      if (sy < SEA_LEVEL) return layers(n.noise(x / 9, z / 9) > 0.5 ? B.Clay : B.Mud, B.Mud, 2, B.Clay, 2);
      return layers(n.noise(x / 8 + 12, z / 8) > 0.42 ? B.Mud : B.SwampGrass, B.Mud, 3, B.Clay, 2);
    }

    case 'snow_tundra': {
      if (sy < SEA_LEVEL) return layers(B.Gravel, B.Gravel, 2);
      const bare = n.noise(x / 13 + 31, z / 13);
      if (bare > 0.68) return layers(B.Gravel, B.Gravel, 1);
      if (bare < -0.76) return layers(B.Moss, B.Dirt, 1);
      return layers(B.Snow, B.Dirt, 2, B.Gravel, 1);
    }

    case 'glacier': {
      if (sy < SEA_LEVEL) return layers(B.Gravel, B.Gravel, 2);
      // O fundo da fenda e gelo azul; o lencol tem neve em cima e gelo cada vez mais denso.
      if (sy < 39) return layers(B.BlueIce, B.BlueIce, 3, B.Stone, 0);
      const swept = n.noise(x / 18, z / 18 + 55) > 0.4;
      return layers(swept ? B.PackedIce : B.Snow, swept ? B.PackedIce : B.Snow, 1, B.PackedIce, 9);
    }

    case 'taiga': {
      if (shore) return layers(B.Gravel, B.Gravel, 2);
      const patch = n.noise(x / 19 + 8, z / 19);
      if (c.temp + patch * 0.05 < -0.3) return layers(B.Snow, B.Dirt, 2, B.Gravel, 1);
      return layers(patch > 0.1 ? B.Podzol : patch < -0.72 ? B.Moss : B.Grass, B.Dirt, 2, B.Gravel, 1);
    }

    case 'autumn':
      if (shore) break;
      return layers(n.noise(x / 14, z / 14 + 66) > 0.42 ? B.Podzol : B.AutumnGrass, B.Dirt, 3);

    case 'jungle': {
      if (shore) break;
      const patch = n.noise(x / 12 + 44, z / 12);
      return layers(patch > 0.45 ? B.Moss : patch < -0.7 ? B.Podzol : B.Grass, B.Dirt, 4, B.Clay, 1);
    }

    case 'forest':
      if (shore) break;
      return layers(n.noise(x / 15, z / 15 + 12) > 0.6 ? B.Podzol : B.Grass, B.Dirt, 3);
  }

  if (shore) return layers(B.Sand, B.Sand, 3, B.Sandstone, 2);
  return layers(B.Grass, B.Dirt, 3 + (columnHash(seed, x, z, 5) > 0.5 ? 1 : 0));
}
