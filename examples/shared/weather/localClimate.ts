import { BIOMES } from '../content/generators/overworldBiomes';
import { isFreezing, type Column } from '../content/generators/overworldShape';
import type { WeatherType } from './WeatherTypes';

/** O que o tempo pode fazer num lugar. */
export interface LocalClimate {
  name: string;
  /** Nao chove. */
  arid: boolean;
  /** Tem areia solta para o vento levantar. */
  sandstorm: boolean;
  /** A chuva cai como neve. */
  cold: boolean;
  /** Chance de o tempo fechar a cada mudanca natural. */
  wetness: number;
}

export function localClimate(column: Column): LocalClimate {
  const { name, precipitation, sandstorm = false, wetness } = BIOMES[column.biome];
  return { name, arid: precipitation === 'none', sandstorm, cold: isFreezing(column), wetness };
}

/** O proximo tempo natural de um lugar. `chance` e `kind` sao sorteios de 0 a 1. */
export function nextNaturalWeather({ arid, sandstorm, wetness }: LocalClimate, chance: number, kind: number): WeatherType {
  if (chance >= wetness) return 'clear';
  if (arid) return sandstorm ? 'sandstorm' : 'clear';
  return kind < 0.7 ? 'rain' : 'storm';
}
