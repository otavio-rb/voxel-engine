import { AIR, blockRegistry } from '../../engine/blocks/BlockRegistry';
// Fora do repositorio nao ha como importar o FluidVolume pelo pacote: ele ainda nao e exportado.
import { FLUID_BRICK, FLUID_CELLS, FluidVolume, FULL } from '../../engine/physics/FluidVolume';

/** Tamanho do vale, em celulas. Multiplo de 8, o lado do brick de fluido. */
export const WIDTH = 128;
export const HEIGHT = 40;
export const DEPTH = 96;
/** Lado da celula, em metros: e o que transforma niveis em volume e area. */
export const CELL_METERS = 2;

const GROUND = 1, WATER = 2, DAM = 3, SPRING = 4;
const DAM_X = 40;
const DAM_TOP = 27;
/** Cota da agua do reservatorio, uma celula abaixo da crista. */
const WATER_TOP = DAM_TOP - 1;
/** Metade da largura da brecha, em celulas. */
const BREACH = 7;

export interface FloodMeasures {
  /** Agua no vale, em m³. */
  volume: number;
  /** Agua que saiu pela foz desde o inicio, em m³. */
  drained: number;
  /** Agua que as nascentes soltaram, em m³. */
  emitted: number;
  /** Area alagada abaixo da barragem, em m². */
  floodedArea: number;
  /** Maior lamina abaixo da barragem, em metros. */
  maxDepth: number;
  /** Diferenca entre o que entrou e o que saiu ou ficou, em m³. Tem que ser zero. */
  balance: number;
}

/**
 * Rompimento de barragem num vale, sobre o `FluidVolume` puro: sem jogador, sem mundo carregado
 * por chunk e sem renderizacao. O modelo so conhece celulas, e quem desenha le dele.
 */
export class FloodModel {
  public readonly fluid = new FluidVolume();
  /** Cota do terreno por coluna, em celulas, na ordem z, x. */
  public readonly ground = new Uint8Array(WIDTH * DEPTH);
  public steps = 0;
  public broken = false;
  private inflow = false;
  private readonly initial: number;

  constructor() {
    registerBlocks();
    for (let z = 0; z < DEPTH; z++) for (let x = 0; x < WIDTH; x++) this.ground[z * WIDTH + x] = groundHeight(x, z);
    for (let bx = 0; bx < WIDTH / FLUID_BRICK; bx++) {
      for (let by = 0; by < HEIGHT / FLUID_BRICK; by++) {
        for (let bz = 0; bz < DEPTH / FLUID_BRICK; bz++) this.loadBrick(bx, by, bz);
      }
    }
    this.initial = this.fluid.volume;
  }

  /** A celula inicial: terreno, barragem, reservatorio ou ar. */
  public initialBlock(x: number, y: number, z: number): number {
    if (y < this.ground[z * WIDTH + x]) return GROUND;
    if (x >= DAM_X && x < DAM_X + 2 && y < DAM_TOP) return DAM;
    return x < DAM_X && y < WATER_TOP ? WATER : AIR;
  }

  public isDam(x: number, y: number, z: number): boolean {
    return this.fluid.idAt(x, y, z) === DAM;
  }

  /** Um passo fixo, com a foz aberta: o que chega a ultima coluna sai do modelo. */
  public step(): void {
    this.fluid.step();
    this.steps++;
    const x = WIDTH - 1;
    for (let z = 0; z < DEPTH; z++) {
      for (let y = this.ground[z * WIDTH + x]; y < HEIGHT; y++) {
        if (this.fluid.levelAt(x, y, z) <= 0) break;
        // `edit` soma o que foi tirado em `consumed`, e e dai que sai a vazao.
        this.fluid.edit(x, y, z, AIR, 0);
      }
    }
    // O vale inteiro ja esta carregado: o que o fluido pede fica fora dele, e vale como parede.
    this.fluid.takeRequests();
  }

  /** Abre uma brecha no meio da barragem, do topo ate o leito. */
  public breakDam(): void {
    this.broken = true;
    const middle = Math.round(riverAt(DAM_X));
    for (let x = DAM_X; x < DAM_X + 2; x++) {
      for (let z = middle - BREACH; z <= middle + BREACH; z++) {
        for (let y = 0; y < DAM_TOP; y++) if (this.isDam(x, y, z)) this.fluid.edit(x, y, z, AIR, 0);
      }
    }
  }

  /** Liga ou desliga uma linha de nascentes na cabeceira, para uma cheia que nao para. */
  public setInflow(on: boolean): void {
    if (on === this.inflow) return;
    this.inflow = on;
    const middle = Math.round(riverAt(2));
    for (let z = middle - 6; z <= middle + 6; z++) this.fluid.edit(2, HEIGHT - 6, z, on ? SPRING : AIR, 0);
  }

  /** Escreve em `depth` a lamina de agua de cada coluna, em celulas. */
  public depths(depth: Float32Array): void {
    depth.fill(0);
    for (let z = 0; z < DEPTH; z++) {
      for (let x = 0; x < WIDTH; x++) {
        const at = z * WIDTH + x;
        let sum = 0;
        for (let y = this.ground[at]; y < HEIGHT; y++) sum += Math.max(0, this.fluid.levelAt(x, y, z));
        depth[at] = sum / FULL;
      }
    }
  }

  public measure(depth: Float32Array): FloodMeasures {
    const cubic = CELL_METERS ** 3 / FULL;
    let cells = 0, deepest = 0;
    for (let z = 0; z < DEPTH; z++) {
      for (let x = DAM_X + 2; x < WIDTH; x++) {
        const d = depth[z * WIDTH + x];
        if (d > 0) cells++;
        if (d > deepest) deepest = d;
      }
    }
    const { volume, emitted, consumed } = this.fluid;
    return {
      volume: volume * cubic,
      drained: consumed * cubic,
      emitted: emitted * cubic,
      floodedArea: cells * CELL_METERS ** 2,
      maxDepth: deepest * CELL_METERS,
      balance: (this.initial + emitted - consumed - volume) * cubic
    };
  }

  private loadBrick(bx: number, by: number, bz: number): void {
    const ids = new Int16Array(FLUID_CELLS), levels = new Uint8Array(FLUID_CELLS);
    let i = 0;
    for (let y = 0; y < FLUID_BRICK; y++) {
      for (let z = 0; z < FLUID_BRICK; z++) {
        for (let x = 0; x < FLUID_BRICK; x++, i++) {
          ids[i] = this.initialBlock(bx * FLUID_BRICK + x, by * FLUID_BRICK + y, bz * FLUID_BRICK + z);
          levels[i] = ids[i] === WATER ? FULL : 0;
        }
      }
    }
    this.fluid.load(bx, by, bz, ids, levels);
  }
}

function registerBlocks(): void {
  blockRegistry.register({ id: GROUND, name: 'terreno', color: 0x8a7a5c });
  blockRegistry.register({ id: WATER, name: 'agua', color: 0x2f86d8, solid: false, opaque: false, fluid: true, flows: true });
  blockRegistry.register({ id: DAM, name: 'barragem', color: 0xb8bec6 });
  blockRegistry.register({
    id: SPRING, name: 'nascente', color: 0x9fd8ff, fluidConfig: { isSpring: true, emitsFluidId: WATER }
  });
}

/** Eixo do rio, em z, para cada x. */
function riverAt(x: number): number {
  return DEPTH / 2 + Math.sin(x / 17) * 9 + Math.sin(x / 41) * 6;
}

/** Leito que desce para a foz, varzea plana dos dois lados e encostas. */
function groundHeight(x: number, z: number): number {
  const bed = 14 - (x / WIDTH) * 13;
  const away = Math.abs(z - riverAt(x));
  const plain = Math.min(1, Math.max(0, away - 3) / 5) * 2;
  const slope = Math.max(0, away - 16) * 0.95;
  const relief = Math.sin(x / 7) * Math.cos(z / 6) * (away > 16 ? 1.6 : 0);
  return Math.max(1, Math.min(HEIGHT - 2, Math.round(bed + plain + slope + relief)));
}
