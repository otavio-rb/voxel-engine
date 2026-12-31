import { DataTexture, FloatType, NearestFilter, RGBAFormat, type Color, type Vector3 } from 'three';
import { BRICK, LIGHT_RADIUS_BLOCKS, clusterLights, type ClusterLight } from './brickFormat';
import { flicker } from './fineVoxels';

/** Quantas luzes o shader considera por quadro. Cada uma custa um raio de sombra por pixel. */
export const MAX_ACTIVE_LIGHTS = 48;

/** Ate onde uma luz disputa vaga, em alcances maximos de luz. */
const VISIBLE_REACH = 3.5;

/** Lado da regiao que divide uma vaga por cor, em alcances maximos de luz. */
const REGION = 0.4;

/**
 * As luzes do mundo, agrupadas por brick e enviadas ao shader como lista.
 *
 * ## Por que lista, e nao lightmap
 *
 * O caminho de malha propaga luz voxel a voxel num lightmap (`LightEngine`) -- um canal de ceu
 * e um de bloco, no estilo Minecraft. Isso nao serve aqui por dois motivos. Primeiro, custa:
 * `computeLocal` media 2,2 ms por chunk de 32^3, e o brickmap carrega chunks muito mais rapido
 * que o caminho de malha conseguia. Segundo, e sem cor: um canal escalar por voxel nao sabe
 * dizer que a luz que bate na parede veio de um cristal ciano, e a cena de referencia e
 * inteiramente sobre isso -- o verde do musgo, o azul do cristal e o branco da lanterna
 * coexistindo na mesma parede.
 *
 * A lista resolve os dois: nada e pre-calculado por voxel, e cada luz carrega a sua cor. O
 * custo sai do carregamento de chunk e vai para o pixel, que e onde o resto do raymarcher ja
 * vive. Em troca, o numero de luzes simultaneas e limitado -- dai o corte pelas mais fortes
 * perto da camera.
 *
 * ## Agrupamento por brick
 *
 * Um veio de cristal nao e uma luz, sao algumas centenas de voxels emissivos adjacentes. Como
 * ponto de luz individual cada um seria irrelevante e o orcamento estouraria na primeira
 * caverna. Agrupados pelo brick de 8^3 que os contem, viram uma luz no centroide com potencia
 * somada -- que e visualmente o que um aglomerado de cristais faz de qualquer forma.
 */
export class EmissiveLightField {
  /** Luzes por chunk, para poder removê-las junto com ele. */
  private readonly byChunk = new Map<string, ClusterLight[]>();
  /** As mesmas luzes, juntas por chunk e cor: o que concorre as `MAX_ACTIVE_LIGHTS` vagas. */
  private readonly merged = new Map<string, ClusterLight[]>();

  /** `uLights`: 2 texels por luz (posicao+raio, cor+potencia). */
  public readonly texture: DataTexture;
  private readonly data: Float32Array;

  /** Quantas luzes o ultimo `refresh` deixou ativas. */
  public activeCount = 0;

  /** Buffer de ordenacao reusado, para nao alocar por quadro. */
  private readonly scratch: ClusterLight[] = [];
  /** Vaga de cada regiao e cor neste quadro. */
  private readonly spots = new Map<string, number>();

  /**
   * Alcance maximo de uma luz, em voxels. Escrito em voxels e nao em blocos porque o shader
   * trabalha em voxels; o chamador converte.
   */
  private readonly maxRadius: number;

  /**
   * O alcance e escrito em BLOCOS, e e pequeno de proposito.
   *
   * Comecou em 10 blocos, que num mundo de blocos grandes seria uma tocha generosa. Aqui um
   * tunel tem ~2 blocos de largura: uma luz de 10 blocos alcanca cinco larguras de tunel em
   * todas as direcoes, entao toda luz da caverna ilumina toda parede da caverna, as
   * contribuicoes somam, e o resultado medido foi uma gruta uniformemente clara sem queda de
   * luz nenhuma -- o oposto de uma caverna. A queda de luz e o efeito; o alcance e o que a
   * produz.
   */
  constructor(voxelsPerBlock: number, maxRadiusBlocks = LIGHT_RADIUS_BLOCKS) {
    this.maxRadius = maxRadiusBlocks * voxelsPerBlock;
    this.data = new Float32Array(MAX_ACTIVE_LIGHTS * 2 * 4);
    this.texture = new DataTexture(
      this.data as unknown as BufferSource, MAX_ACTIVE_LIGHTS * 2, 1, RGBAFormat, FloatType
    );
    this.texture.minFilter = NearestFilter;
    this.texture.magFilter = NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  /**
   * Varre um chunk e substitui as luzes dele.
   *
   * E o caminho da edicao. Na carga quem varre e o worker, e o resultado entra por `setChunk`.
   */
  public scanChunk(
    key: string,
    startX: number, startY: number, startZ: number,
    blocks: ArrayLike<number>,
    chunkSize: number
  ): void {
    this.setChunk(key, clusterLights(blocks, chunkSize, startX, startY, startZ, this.maxRadius));
  }

  /** Troca as luzes de um chunk pelas que o worker ja agrupou. */
  public setChunk(key: string, lights: ClusterLight[] | null | undefined): void {
    if (lights && lights.length > 0) {
      this.byChunk.set(key, lights);
      this.merged.set(key, mergeByColor(lights));
    } else {
      this.removeChunk(key);
    }
  }

  /**
   * Refaz so as luzes que a edicao destes bricks pode ter mudado. Os vizinhos de face entram
   * porque abrir ou tapar um voxel expoe ou esconde o emissivo do brick ao lado.
   */
  public updateBricks(
    key: string,
    startX: number, startY: number, startZ: number,
    blocks: ArrayLike<number>,
    chunkSize: number,
    bricks: Iterable<number>
  ): void {
    const cb = chunkSize / BRICK;
    const affected = new Set<number>();
    for (const brick of bricks) {
      const x = brick % cb, y = ((brick / cb) | 0) % cb, z = (brick / (cb * cb)) | 0;
      affected.add(brick);
      if (x > 0) affected.add(brick - 1);
      if (x < cb - 1) affected.add(brick + 1);
      if (y > 0) affected.add(brick - cb);
      if (y < cb - 1) affected.add(brick + cb);
      if (z > 0) affected.add(brick - cb * cb);
      if (z < cb - 1) affected.add(brick + cb * cb);
    }
    const fresh = clusterLights(blocks, chunkSize, startX, startY, startZ, this.maxRadius, affected);
    const kept = (this.byChunk.get(key) ?? []).filter((light) => !affected.has(light.brick));
    this.setChunk(key, fresh ? kept.concat(fresh) : kept);
  }

  public removeChunk(key: string): void {
    this.byChunk.delete(key);
    this.merged.delete(key);
  }

  /**
   * Escolhe as luzes que o shader vai ver neste quadro e sobe a textura.
   *
   * O criterio nao e distancia pura: uma lanterna forte a 30 m importa mais que um cristal
   * fraco a 10 m. O peso e `potencia / (1 + (dist/raio)^2)`, que e aproximadamente a
   * contribuicao real dela no pixel mais proximo.
   */
  public refresh(cameraPosition: Vector3): void {
    const picks = this.scratch;
    picks.length = 0;
    this.spots.clear();
    const region = this.maxRadius * REGION;

    for (const lights of this.merged.values()) {
      for (const light of lights) {
        const dx = light.x - cameraPosition.x;
        const dy = light.y - cameraPosition.y;
        const dz = light.z - cameraPosition.z;
        const dist2 = dx * dx + dy * dy + dz * dz;

        // O que importa e a luz alcancar o que se VE, nao a camera: um cristal no fundo do tunel
        // ilumina a parede de la. Longe demais, a mancha que ela faz ja e pequena na tela.
        const reach = this.maxRadius * VISIBLE_REACH + light.radius;
        if (dist2 > reach * reach) continue;

        // Uma vaga por cor em cada regiao: uma camara de cristal nao apaga os lampioes do tunel.
        const spot = `${Math.floor(light.x / region)},${Math.floor(light.y / region)},${Math.floor(light.z / region)},${hueOf(light)}`;
        const taken = this.spots.get(spot);
        if (taken === undefined) {
          this.spots.set(spot, picks.length);
          picks.push(light);
        } else if (light.power > picks[taken].power) {
          picks[taken] = light;
        }
      }
    }

    // A ordenacao e incondicional, nao so quando estoura o teto: o shader gasta o orcamento
    // de raios de sombra nas PRIMEIRAS luzes da lista, entao a ordem e o que decide quais
    // projetam sombra. Lista fora de ordem = sombra sorteada, que cintila quando a camera
    // anda e a ordem de iteracao dos chunks muda.
    const camX = cameraPosition.x, camY = cameraPosition.y, camZ = cameraPosition.z;
    picks.sort((a, b) => weight(b, camX, camY, camZ) - weight(a, camX, camY, camZ));
    if (picks.length > MAX_ACTIVE_LIGHTS) picks.length = MAX_ACTIVE_LIGHTS;

    const data = this.data, seconds = performance.now() / 1000;
    for (let i = 0; i < picks.length; i++) {
      const light = picks[i];
      const o = i * 8;
      data[o] = light.x;
      data[o + 1] = light.y;
      data[o + 2] = light.z;
      data[o + 3] = light.radius;
      data[o + 4] = light.r;
      data[o + 5] = light.g;
      data[o + 6] = light.b;
      data[o + 7] = light.flame ? light.power * (1 + light.flame * (flicker(light.x, light.z, seconds) - 1)) : light.power;
    }

    this.activeCount = picks.length;
    this.texture.needsUpdate = true;
  }

  /** Os fogos do mundo a ate `reach` voxels de um ponto: um por brick que tem chama, no meio dela. */
  public flamesNear(at: { x: number; y: number; z: number }, reach: number, visit: (light: ClusterLight) => void): void {
    for (const lights of this.byChunk.values()) for (const light of lights) {
      if (light.flame && (light.x - at.x) ** 2 + (light.y - at.y) ** 2 + (light.z - at.z) ** 2 < reach * reach) visit(light);
    }
  }

  /**
   * Soma em `out` as luzes ativas que alcancam um ponto, como o shader as somaria numa face virada
   * para elas. Sem raio de sombra: serve para iluminar um objeto pequeno, nao uma parede.
   */
  public glowAt(at: Vector3, out: Color): void {
    const { data } = this;
    for (let i = 0; i < this.activeCount; i++) {
      const o = i * 8, reach = data[o + 3];
      const distance = Math.hypot(data[o] - at.x, data[o + 1] - at.y, data[o + 2] - at.z);
      if (distance >= reach) continue;
      const k = (1 - distance / reach) ** 2 * data[o + 7] * 0.6;
      out.r += data[o + 4] * k; out.g += data[o + 5] * k; out.b += data[o + 6] * k;
    }
  }

  public dispose(): void {
    this.texture.dispose();
    this.byChunk.clear();
    this.merged.clear();
  }
}

/**
 * Uma luz por cor dominante em cada chunk.
 *
 * Uma parede de cristal tem centenas de bricks acesos. Um por um, os 48 mais perto da camera
 * levavam todas as vagas e o resto da camara ficava preto.
 */
function mergeByColor(lights: ClusterLight[]): ClusterLight[] {
  if (lights.length === 1) return lights;
  const groups = new Map<number, ClusterLight & { sum: number; energy: number }>();
  for (const l of lights) {
    const hue = hueOf(l);
    const w = l.power;
    const g = groups.get(hue);
    if (!g) {
      groups.set(hue, { ...l, r: l.r * w, g: l.g * w, b: l.b * w, sum: w, energy: w * w });
      continue;
    }
    // Fica onde esta a mais forte: a media de dois pontos da parede cairia dentro da rocha.
    if (w > g.power) { g.x = l.x; g.y = l.y; g.z = l.z; g.power = w; }
    g.r += l.r * w; g.g += l.g * w; g.b += l.b * w;
    g.sum += w; g.energy += w * w;
    g.flame = Math.max(g.flame ?? 0, l.flame ?? 0);
    if (l.radius > g.radius) g.radius = l.radius;
  }
  return [...groups.values()].map(({ sum, energy, ...g }) => ({
    ...g, r: g.r / sum, g: g.g / sum, b: g.b / sum,
    power: Math.min(2, Math.sqrt(energy))
  }));
}

/** Quais canais dominam a cor: separa cristal, musgo e lampiao. */
function hueOf(l: ClusterLight): number {
  const top = Math.max(l.r, l.g, l.b) * 0.7;
  return (l.r > top ? 4 : 0) | (l.g > top ? 2 : 0) | (l.b > top ? 1 : 0);
}

function weight(light: ClusterLight, cx: number, cy: number, cz: number): number {
  const dx = light.x - cx, dy = light.y - cy, dz = light.z - cz;
  const d2 = dx * dx + dy * dy + dz * dz;
  const r = Math.max(1, light.radius);
  return light.power / (1 + d2 / (r * r));
}
