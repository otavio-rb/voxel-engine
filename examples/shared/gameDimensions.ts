import { dimensionRegistry, type DimensionAtmosphere, type DimensionDefinition } from '@voxel/engine/worker';
import type { Vector3 } from 'three';

/** Uma dimensao da engine com o que so os jogos usam. */
export interface GameDimension extends DimensionDefinition {
  /** Texto mostrado na chegada e em `/dim info`. */
  readonly description?: string;
  /** Escala das coordenadas em relacao a superficie: 8 faz um bloco daqui valer oito la. */
  readonly coordinateScale?: number;
  /** Altura de chegada na primeira visita. */
  readonly defaultSpawnY?: number;
  /** Cor da fenda e da travessia. */
  readonly accentColor?: number;
  readonly atmosphere: DimensionAtmosphere & {
    skyType?: 'skybox' | 'space' | 'hell' | 'void' | 'subterranean';
  };
  readonly celestial?: {
    allowStars?: boolean;
    allowPlanets?: boolean;
    allowBlackHoles?: boolean;
  };
}

export interface DimensionTravelOptions {
  /** Destino exato, no lugar da posicao salva ou da escala de coordenadas. */
  targetPosition?: Vector3;
  useCoordinateScaling?: boolean;
  /** Abre uma fenda de volta na chegada. */
  createReturnPortal?: boolean;
}

/** O registro da engine, visto com o tipo dos jogos: quem registra as dimensoes aqui e o proprio jogo. */
export const gameDimensions = dimensionRegistry as {
  register(dimension: GameDimension): void;
  get(id: string): GameDimension | undefined;
  has(id: string): boolean;
  getAll(): GameDimension[];
};
