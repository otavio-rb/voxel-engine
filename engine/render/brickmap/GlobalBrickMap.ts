import type { WebGLRenderer } from 'three';
import { GpuTexture3D } from './GpuTexture3D';
import {
  AIR_TEXEL, BRICK, BRICK_VOXELS, MASK_WORDS, MAX_ATLAS_ID, REGION, SLOT_MASK, TAG_EMPTY, TAG_MIXED, TAG_NO_SOLID,
  TAG_LOOSE, TAG_LOOSE_EDGE, TAG_SWAY, TAG_UNIFORM, TAG_WET,
  packBricks, readBrick, uniformTag, writeBrickMask, type PackedBricks
} from './brickFormat';

export interface GlobalBrickMapOptions {
  /** Lado do chunk, em voxels. Precisa ser multiplo de BRICK. */
  chunkSize: number;
  /** Janela do mundo residente na GPU, em bricks, por eixo. Arredondada para multiplo do chunk. */
  windowBricks: { x: number; y: number; z: number };
  /** Quantos bricks mistos o atlas comporta. Cada um custa 512 bytes de VRAM. */
  atlasSlots: number;
}

/**
 * O mundo inteiro como UMA estrutura na GPU: grade de indirecao esparsa + atlas de bricks.
 *
 * ## Por que isso substitui a caixa por chunk
 *
 * O prototipo anterior desenhava uma caixa por chunk, cada uma com a sua textura 3D e o seu
 * clone de material. Com uma visao longa em voxels pequenos (18 chunks na horizontal, 10 na
 * vertical, 40 camadas) isso dava ~28.000 chunks vivos: 28.000 draw calls e mais de 1 GB de
 * VRAM so em texturas de 34^3. Nao existe raymarcher que sobreviva a isso, e nenhum conserto
 * de shader ia mudar o numero -- o custo era a contagem de objetos, nao o tracado do raio.
 *
 * Aqui existem quatro texturas e um draw call para o mundo todo:
 *
 *   indirecao  um texel R32UI por brick de 8^3 voxels, enderecado em toro (`mod` da janela).
 *              Diz se o brick e ar, solido uniforme, ou aponta um slot do atlas.
 *   atlas      um R8UI com os ids de bloco dos bricks MISTOS, e so deles.
 *   mascaras   um bit por voxel dos mesmos bricks; e o que o raio consulta, e o atlas so e lido
 *              no voxel acertado.
 *   regioes    um bit por brick, 4^3 bricks por texel: uma regiao zerada e um passo de 32 voxels.
 *
 * O ganho de memoria vem de nao armazenar o que e uniforme: num mundo de cavernas, a rocha
 * macica e o ar aberto sao a maioria esmagadora do volume e custam 4 bytes por 512 voxels em
 * vez de 512. So a casca -- superficie, parede de caverna, veio de cristal -- chega ao atlas.
 *
 * ## Enderecamento em toro
 *
 * A janela nao e recentralizada por copia: o brick de coordenada global `b` mora sempre no
 * texel `b mod N`. Mover o jogador nao move nada na GPU; so muda qual faixa de `b` e valida.
 *
 * Isso so e seguro porque a janela e maior que o conjunto de chunks vivos: dois chunks
 * carregados ao mesmo tempo nunca caem no mesmo texel. `assertWindowCoversView` cobra isso na
 * construcao, porque a falha seria um chunk sobrescrevendo outro -- um bug que aparece como
 * terreno piscando a 200 metros e e quase impossivel de rastrear depois.
 *
 * ## Sem apron
 *
 * A versao por chunk mantinha uma casca de 1 voxel copiada dos seis vizinhos, so para que o
 * DDA e a AO nao caissem num buraco na fronteira. Aqui nao existe fronteira: uma consulta de
 * voxel em qualquer coordenada do mundo passa pela indirecao e acha o brick certo. As ~200
 * linhas de costura de borda desaparecem junto.
 */
export class GlobalBrickMap {
  public readonly indirection: GpuTexture3D;
  public readonly atlas: GpuTexture3D;
  public readonly masks: GpuTexture3D;
  public readonly regions: GpuTexture3D;

  /** Lado da janela em bricks, por eixo. */
  public readonly nx: number;
  public readonly ny: number;
  public readonly nz: number;

  /** Layout do atlas em bricks, por eixo. */
  private readonly ax: number;
  private readonly ay: number;

  private readonly chunkSize: number;
  /** Lado do chunk em bricks (chunkSize / BRICK). */
  public readonly chunkBricks: number;

  /** Espelho em CPU da indirecao: a GPU nao e legivel, e remover um chunk precisa ler. */
  private readonly grid: Uint32Array;

  /** Espelho das regioes, quatro `uint` por texel (bricks com solido, bricks com agua), e as que mudaram desde o ultimo envio. */
  private readonly regionBits: Uint32Array;
  private readonly dirtyRegions = new Set<number>();
  private readonly regionTexel = new Uint32Array(4);
  private readonly maskStaging = new Uint32Array(MASK_WORDS);

  /** Pilha de slots livres do atlas. */
  private readonly freeSlots: Int32Array;
  private freeCount: number;

  /** Slots que cada chunk detem, para devolve-los no unload. -1 = brick sem slot. */
  private readonly chunkSlots = new Map<string, Int32Array>();
  /** Quem publicou por ultimo em cada lugar do toro, pelo indice do primeiro brick do chunk. */
  private readonly owners = new Map<number, string>();

  /** Buffers de staging reusados: zero alocacao por chunk no caminho quente. */
  private editTexels = new Uint8Array(0);
  private editTags = new Uint32Array(0);
  private readonly editMasks: number[] = [];
  private readonly chunkIndirStaging: Uint32Array;
  private readonly uniformTags: PackedBricks;
  private readonly oneTexel = new Uint32Array(1);

  /** Alto-da-agua de uso do atlas, para o relatorio de memoria e para detectar pressao. */
  public peakSlotsUsed = 0;
  /** Quantas alocacoes falharam por atlas cheio. Diferente de zero = janela ou atlas pequenos. */
  public allocFailures = 0;

  constructor(options: GlobalBrickMapOptions) {
    this.chunkSize = options.chunkSize;
    if (this.chunkSize % BRICK !== 0) {
      throw new Error(`GlobalBrickMap: chunkSize ${this.chunkSize} nao e multiplo de ${BRICK}`);
    }
    this.chunkBricks = this.chunkSize / BRICK;

    // Arredondar a janela para multiplo do chunk e o que garante que a caixa de bricks de um
    // chunk nunca cruze a emenda do toro -- e por isso ela sobe em UM texSubImage3D, nao 64.
    // E multiplo da regiao tambem, para a regiao nao cruzar a emenda (os dois sao potencia de 2
    // vezes um numero pequeno; o produto dividido pelo que ha em comum basta).
    const unit = this.chunkBricks % REGION === 0 ? this.chunkBricks
      : this.chunkBricks % 2 === 0 ? this.chunkBricks * (REGION / 2) : this.chunkBricks * REGION;
    const round = (v: number) => Math.max(unit, Math.ceil(v / unit) * unit);
    this.nx = round(options.windowBricks.x);
    this.ny = round(options.windowBricks.y);
    this.nz = round(options.windowBricks.z);

    this.grid = new Uint32Array(this.nx * this.ny * this.nz);
    this.indirection = new GpuTexture3D(this.nx, this.ny, this.nz, 'R32UI');

    // O atlas e um cubo de bricks o mais quadrado possivel: eixos muito desiguais estouram o
    // limite de MAX_3D_TEXTURE_SIZE (tipicamente 2048) antes de usar os slots pedidos.
    const side = Math.ceil(Math.cbrt(options.atlasSlots));
    this.ax = side;
    this.ay = side;
    const az = Math.ceil(options.atlasSlots / (side * side));
    if (az > 128 || side > 256) throw new Error(`GlobalBrickMap: ${options.atlasSlots} bricks nao cabem no endereco de um slot`);
    this.atlas = new GpuTexture3D(side * BRICK, side * BRICK, az * BRICK, 'R8UI');

    this.masks = new GpuTexture3D(side * 2, side * 2, az, 'RGBA32UI');
    this.regions = new GpuTexture3D(this.nx / REGION, this.ny / REGION, this.nz / REGION, 'RGBA32UI');
    this.regionBits = new Uint32Array(this.regions.width * this.regions.height * this.regions.depth * 4);

    const slots = side * side * az;
    this.freeSlots = new Int32Array(slots);
    for (let i = 0; i < slots; i++) this.freeSlots[i] = slots - 1 - i;
    this.freeCount = slots;

    this.chunkIndirStaging = new Uint32Array(this.chunkBricks ** 3);
    this.uniformTags = { tags: new Uint32Array(this.chunkBricks ** 3), texels: new Uint8Array(0), masks: new Uint32Array(0) };
  }

  public get totalSlots(): number {
    return this.freeSlots.length;
  }

  public get slotsUsed(): number {
    return this.freeSlots.length - this.freeCount;
  }

  /** Bytes de VRAM das quatro texturas. */
  public get byteLength(): number {
    return this.indirection.byteLength + this.atlas.byteLength +
      this.masks.byteLength + this.regions.byteLength;
  }

  public attach(renderer: WebGLRenderer): void {
    this.indirection.attach(renderer);
    this.atlas.attach(renderer);
    this.masks.attach(renderer);
    this.regions.attach(renderer);
  }

  /** Texturas novas e vazias, depois que o contexto WebGL antigo se perdeu. */
  public restore(renderer: WebGLRenderer): void {
    for (const texture of [this.indirection, this.atlas, this.masks, this.regions]) texture.dispose();
    this.grid.fill(TAG_EMPTY);
    this.regionBits.fill(0);
    this.dirtyRegions.clear();
    this.chunkSlots.clear();
    this.owners.clear();
    this.freeCount = this.freeSlots.length;
    for (let i = 0; i < this.freeCount; i++) this.freeSlots[i] = this.freeCount - 1 - i;
    this.attach(renderer);
  }

  public get isAttached(): boolean {
    return this.indirection.isAttached && this.atlas.isAttached;
  }

  /**
   * Cobra que a janela comporte a visao pedida.
   *
   * Ver o comentario da classe: janela menor que o conjunto vivo faz dois chunks colidirem no
   * mesmo texel do toro, e o sintoma e sutil demais para ser descoberto em runtime.
   */
  public assertWindowCoversView(viewChunksXZ: number, down: number, up: number): void {
    const needXZ = (2 * viewChunksXZ + 3) * this.chunkBricks;
    const needY = (down + up + 3) * this.chunkBricks;
    if (this.nx < needXZ || this.nz < needXZ || this.ny < needY) {
      throw new Error(
        `GlobalBrickMap: janela ${this.nx}x${this.ny}x${this.nz} bricks nao cobre a visao ` +
        `(precisa de ${needXZ}x${needY}x${needXZ}). Dois chunks cairiam no mesmo texel.`
      );
    }
  }

  // --- Enderecamento --------------------------------------------------------

  /** Indice no espelho/textura do brick de coordenada global `(bx, by, bz)`. */
  private gridIndex(bx: number, by: number, bz: number): number {
    const tx = ((bx % this.nx) + this.nx) % this.nx;
    const ty = ((by % this.ny) + this.ny) % this.ny;
    const tz = ((bz % this.nz) + this.nz) % this.nz;
    return (tz * this.ny + ty) * this.nx + tx;
  }

  /**
   * Posicao do slot no atlas, em bricks, 8 bits em x e y e 7 em z: e assim que ele vai na
   * indirecao, para o shader nao precisar de uma divisao inteira por fetch.
   */
  private slotCoords(slot: number): number {
    const x = slot % this.ax;
    const y = ((slot / this.ax) | 0) % this.ay;
    const z = (slot / (this.ax * this.ay)) | 0;
    return (z << 16) | (y << 8) | x;
  }

  /** Grava um brick no espelho e nos dois bits da regiao dele: tem solido, tem agua. */
  private setGrid(bx: number, by: number, bz: number, value: number): void {
    this.grid[this.gridIndex(bx, by, bz)] = value;
    const wrapRegion = (b: number, n: number) => (((b % n) + n) % n) >> 2;
    const region = (wrapRegion(bz, this.nz) * this.regions.height + wrapRegion(by, this.ny)) *
      this.regions.width + wrapRegion(bx, this.nx);
    const bit = ((bz & 3) << 4) | ((by & 3) << 2) | (bx & 3);
    this.setRegionBit(region, bit, value !== TAG_EMPTY && (value & TAG_NO_SOLID) === 0);
    this.setRegionBit(region, 64 + bit, value !== TAG_EMPTY && (value & TAG_WET) !== 0);
  }

  // --- Margem do vento ------------------------------------------------------
  // Uma folha que o vento empurra sai do brick dela, e o raio pularia o brick de ar ao lado. Por
  // isso esse vizinho leva `TAG_SWAY`. Com a planta que verga o vizinho leva `TAG_LOOSE_EDGE`, e
  // pode ser misto: ela avanca por cima do chao. So os quatro lados: o vento e horizontal.

  private leafAt(bx: number, by: number, bz: number): boolean {
    const value = this.grid[this.gridIndex(bx, by, bz)];
    return (value & TAG_SWAY) !== 0 && (value & (TAG_MIXED | TAG_UNIFORM)) !== 0;
  }

  private looseAt(bx: number, by: number, bz: number): boolean {
    const value = this.grid[this.gridIndex(bx, by, bz)];
    return (value & TAG_MIXED) !== 0 && (value & TAG_UNIFORM) === 0 && (value & TAG_LOOSE) !== 0;
  }

  /** O texel com a margem que os vizinhos pedem. So ar e misto com solido tem margem. */
  private edged(bx: number, by: number, bz: number, value: number): number {
    const mixed = (value & (TAG_UNIFORM | TAG_MIXED | TAG_NO_SOLID | TAG_SWAY)) === TAG_MIXED;
    if (!mixed && value !== TAG_EMPTY && value !== TAG_SWAY && value !== TAG_LOOSE_EDGE) return value;
    const base = mixed ? (value & ~TAG_LOOSE_EDGE) >>> 0 : this.airValue(bx, by, bz);
    if (base === TAG_SWAY) return base;
    return this.looseAt(bx - 1, by, bz) || this.looseAt(bx + 1, by, bz) ||
      this.looseAt(bx, by, bz - 1) || this.looseAt(bx, by, bz + 1) ? (base | TAG_LOOSE_EDGE) >>> 0 : base;
  }

  /** Texel de um brick de ar: vazio, ou margem de folha. */
  private airValue(bx: number, by: number, bz: number): number {
    return this.leafAt(bx - 1, by, bz) || this.leafAt(bx + 1, by, bz) ||
      this.leafAt(bx, by, bz - 1) || this.leafAt(bx, by, bz + 1) ? TAG_SWAY : TAG_EMPTY;
  }

  /** Refaz a margem de um brick cujo vizinho mudou. */
  private refreshEdge(bx: number, by: number, bz: number): void {
    const before = this.grid[this.gridIndex(bx, by, bz)];
    const value = this.edged(bx, by, bz, before);
    if (value === before) return;
    this.setGrid(bx, by, bz, value);
    this.writeOne(bx, by, bz, value);
  }

  private writeOne(bx: number, by: number, bz: number, value: number): void {
    this.oneTexel[0] = value;
    this.indirection.writeBox(
      ((bx % this.nx) + this.nx) % this.nx,
      ((by % this.ny) + this.ny) % this.ny,
      ((bz % this.nz) + this.nz) % this.nz,
      1, 1, 1,
      this.oneTexel
    );
  }

  /** As quatro faces de fora de um chunk que acabou de mudar. */
  private refreshAround(b0x: number, b0y: number, b0z: number): void {
    const cb = this.chunkBricks;
    for (let y = b0y; y < b0y + cb; y++) for (let i = 0; i < cb; i++) {
      this.refreshEdge(b0x - 1, y, b0z + i);
      this.refreshEdge(b0x + cb, y, b0z + i);
      this.refreshEdge(b0x + i, y, b0z - 1);
      this.refreshEdge(b0x + i, y, b0z + cb);
    }
  }

  /** Marca a margem nos bricks do chunk, em `chunkIndirStaging` e no espelho. */
  private markEdges(b0x: number, b0y: number, b0z: number): void {
    const cb = this.chunkBricks, indir = this.chunkIndirStaging;
    for (let i = 0; i < indir.length; i++) {
      const bx = b0x + i % cb, by = b0y + ((i / cb) | 0) % cb, bz = b0z + ((i / (cb * cb)) | 0);
      const value = this.edged(bx, by, bz, indir[i]);
      if (value === indir[i]) continue;
      indir[i] = value;
      this.setGrid(bx, by, bz, value);
    }
  }

  private setRegionBit(region: number, bit: number, on: boolean): void {
    const word = region * 4 + (bit >> 5);
    const before = this.regionBits[word];
    const mask = 1 << (bit & 31);
    const after = (on ? before | mask : before & ~mask) >>> 0;
    if (before === after) return;
    this.regionBits[word] = after;
    this.dirtyRegions.add(region);
  }

  /** Envia as regioes que mudaram. Sempre depois dos bricks que elas anunciam. */
  private flushRegions(): void {
    if (this.dirtyRegions.size === 0) return;
    const { width, height } = this.regions;
    this.regions.bindForWrites();
    for (const region of this.dirtyRegions) {
      for (let i = 0; i < 4; i++) this.regionTexel[i] = this.regionBits[region * 4 + i];
      this.regions.put(
        region % width, ((region / width) | 0) % height, (region / (width * height)) | 0,
        1, 1, 1, this.regionTexel
      );
    }
    this.dirtyRegions.clear();
  }

  // --- Carga de chunk -------------------------------------------------------

  /**
   * Publica (ou republica) um chunk inteiro no brickmap.
   *
   * Reusa os slots que o chunk ja detinha: um chunk reconstruido nao devolve e repede 64
   * slots, o que fragmentaria a pilha livre a cada edicao.
   *
   * `packed` e a classificacao feita no worker; sem ela (edicao), sai daqui mesmo.
   */
  public uploadChunk(
    key: string,
    startX: number, startY: number, startZ: number,
    blocks: ArrayLike<number>,
    packed: PackedBricks = packBricks(blocks, this.chunkSize)
  ): void {
    if (!this.isAttached) return;

    const cb = this.chunkBricks;
    const b0x = Math.floor(startX / BRICK);
    const b0y = Math.floor(startY / BRICK);
    const b0z = Math.floor(startZ / BRICK);

    let slots = this.chunkSlots.get(key);
    if (!slots) {
      slots = new Int32Array(cb ** 3).fill(-1);
      this.chunkSlots.set(key, slots);
    }
    this.owners.set(this.gridIndex(b0x, b0y, b0z), key);

    const indir = this.chunkIndirStaging;
    if (packed.texels.length > 0) this.atlas.bindForWrites();

    for (let lbz = 0; lbz < cb; lbz++) {
      for (let lby = 0; lby < cb; lby++) {
        for (let lbx = 0; lbx < cb; lbx++) {
          const local = (lbz * cb + lby) * cb + lbx;
          const tag = packed.tags[local];
          let value = tag;
          if ((tag & TAG_MIXED) !== 0) {
            const i = tag & SLOT_MASK;
            value = this.storeMixed(
              packed.texels.subarray(i * BRICK_VOXELS, (i + 1) * BRICK_VOXELS), slots, local, tag & (TAG_WET | TAG_NO_SOLID | TAG_SWAY | TAG_LOOSE));
          } else {
            this.releaseSlot(slots, local);
          }

          // A staging segue o layout da textura: x rapido, depois y, depois z.
          indir[local] = value;
          this.setGrid(b0x + lbx, b0y + lby, b0z + lbz, value);
        }
      }
    }

    this.markEdges(b0x, b0y, b0z);

    // A caixa e alinhada ao chunk, entao nunca cruza a emenda do toro: um upload so.
    this.indirection.writeBox(
      ((b0x % this.nx) + this.nx) % this.nx,
      ((b0y % this.ny) + this.ny) % this.ny,
      ((b0z % this.nz) + this.nz) % this.nz,
      cb, cb, cb,
      indir
    );
    if (packed.masks.length > 0) {
      this.masks.bindForWrites();
      for (let local = 0; local < packed.tags.length; local++) {
        const tag = packed.tags[local];
        if ((tag & TAG_MIXED) === 0 || slots[local] < 0) continue;
        const at = (tag & SLOT_MASK) * MASK_WORDS;
        this.putMask(slots[local], packed.masks.subarray(at, at + MASK_WORDS));
      }
    }
    this.refreshAround(b0x, b0y, b0z);
    this.flushRegions();

    const used = this.slotsUsed;
    if (used > this.peakSlotsUsed) this.peakSlotsUsed = used;
  }

  /** Publica um chunk inteiro de um unico bloco solido: nenhum slot, so a indirecao. */
  public uploadUniformChunk(
    key: string,
    startX: number, startY: number, startZ: number,
    id: number
  ): void {
    this.uniformTags.tags.fill(uniformTag(Math.min(id, MAX_ATLAS_ID)));
    this.uploadChunk(key, startX, startY, startZ, [], this.uniformTags);
  }

  /**
   * Guarda um brick misto no atlas, reusando o slot dele se houver, e devolve o texel de
   * indirecao. Quem chama ja ligou o atlas com `bindForWrites`.
   */
  private storeMixed(texels: Uint8Array, slots: Int32Array, local: number, flags: number): number {
    let slot = slots[local];
    if (slot < 0) {
      slot = this.acquireSlot();
      if (slot < 0) {
        // Atlas cheio. Degradar para solido uniforme e melhor que para ar: um buraco no
        // terreno deixa o jogador cair pelo mundo, uma mancha de pedra so fica feia.
        this.allocFailures++;
        const solid = texels.find((id) => id !== AIR_TEXEL) ?? 0;
        return uniformTag(solid);
      }
      slots[local] = slot;
    }

    const at = this.slotCoords(slot);
    this.atlas.put(
      (at & 255) * BRICK, ((at >> 8) & 255) * BRICK, (at >> 16) * BRICK,
      BRICK, BRICK, BRICK,
      texels
    );
    return TAG_MIXED | flags | at;
  }

  /** Quem chama ja ligou `masks`. */
  private putMask(slot: number, words: Uint32Array): void {
    const at = this.slotCoords(slot);
    this.masks.put((at & 255) * 2, ((at >> 8) & 255) * 2, at >> 16, 2, 2, 1, words);
  }

  private acquireSlot(): number {
    if (this.freeCount === 0) return -1;
    return this.freeSlots[--this.freeCount];
  }

  private releaseSlot(slots: Int32Array, local: number): void {
    const slot = slots[local];
    if (slot < 0) return;
    this.freeSlots[this.freeCount++] = slot;
    slots[local] = -1;
  }

  /** Devolve os slots do chunk e zera a regiao dele na indirecao. */
  public removeChunk(key: string, startX: number, startY: number, startZ: number): void {
    const slots = this.chunkSlots.get(key);
    if (!slots) return;

    for (let i = 0; i < slots.length; i++) this.releaseSlot(slots, i);
    this.chunkSlots.delete(key);

    if (!this.isAttached) return;

    const cb = this.chunkBricks;
    const b0x = Math.floor(startX / BRICK);
    const b0y = Math.floor(startY / BRICK);
    const b0z = Math.floor(startZ / BRICK);

    // Num salto longo o chunk novo pode chegar antes de o velho sair, e no mesmo lugar do toro. O
    // velho so devolve os slots: apagar o lugar abriria um buraco no terreno novo.
    const place = this.gridIndex(b0x, b0y, b0z);
    if (this.owners.get(place) !== key) return;
    this.owners.delete(place);

    this.chunkIndirStaging.fill(TAG_EMPTY);
    for (let lbz = 0; lbz < cb; lbz++) {
      for (let lby = 0; lby < cb; lby++) {
        for (let lbx = 0; lbx < cb; lbx++) {
          this.setGrid(b0x + lbx, b0y + lby, b0z + lbz, TAG_EMPTY);
        }
      }
    }
    this.markEdges(b0x, b0y, b0z);

    this.indirection.writeBox(
      ((b0x % this.nx) + this.nx) % this.nx,
      ((b0y % this.ny) + this.ny) % this.ny,
      ((b0z % this.nz) + this.nz) % this.nz,
      cb, cb, cb,
      this.chunkIndirStaging
    );
    this.refreshAround(b0x, b0y, b0z);
    this.flushRegions();
  }

  /**
   * Republica bricks de um chunk depois de uma edicao. `locals` sao os indices deles no chunk, x mais rapido.
   *
   * O caminho de edicao nao passa por `uploadChunk`: reclassificar os 64 bricks de um chunk a
   * cada voxel pintado e 32.768 leituras para mudar uma. Aqui sao 512 por brick.
   *
   * `solids`: os que mudaram em mais que fluido. A mascara so conta solidos, entao a dos outros nao
   * sobe de novo; sem `solids`, nenhum mudou alem de fluido. Uma textura por vez, e nao um brick por
   * vez: religar textura e o que mais custa quando uma queda muda cem bricks por passo.
   */
  public uploadBricks(
    key: string,
    startX: number, startY: number, startZ: number,
    blocks: ArrayLike<number>,
    locals: readonly number[],
    solids?: ReadonlySet<number>
  ): void {
    if (!this.isAttached || locals.length === 0) return;
    const slots = this.chunkSlots.get(key);
    if (!slots) return;

    const cb = this.chunkBricks, n = locals.length;
    if (this.editTexels.length < n * BRICK_VOXELS) {
      this.editTexels = new Uint8Array(n * BRICK_VOXELS);
      this.editTags = new Uint32Array(n);
    }
    const texels = this.editTexels, tags = this.editTags, masks = this.editMasks;
    masks.length = 0;
    let bound = false;
    for (let k = 0; k < n; k++) {
      const local = locals[k], at = k * BRICK_VOXELS;
      const tag = readBrick(blocks, this.chunkSize, local % cb, ((local / cb) | 0) % cb, (local / (cb * cb)) | 0, texels, at);
      tags[k] = tag;
      if ((tag & TAG_MIXED) === 0) {
        this.releaseSlot(slots, local);
        continue;
      }
      if (!bound) { this.atlas.bindForWrites(); bound = true; }
      const fresh = slots[local] < 0;
      tags[k] = this.storeMixed(texels.subarray(at, at + BRICK_VOXELS), slots, local, tag & (TAG_WET | TAG_NO_SOLID | TAG_SWAY | TAG_LOOSE));
      if (slots[local] >= 0 && (fresh || solids?.has(local))) masks.push(k);
    }
    if (masks.length > 0) {
      this.masks.bindForWrites();
      for (const k of masks) {
        writeBrickMask(texels, k * BRICK_VOXELS, this.maskStaging, 0);
        this.putMask(slots[locals[k]], this.maskStaging);
      }
    }
    if (this.slotsUsed > this.peakSlotsUsed) this.peakSlotsUsed = this.slotsUsed;

    const bx0 = Math.floor(startX / BRICK), by0 = Math.floor(startY / BRICK), bz0 = Math.floor(startZ / BRICK);
    bound = false;
    // Os bricks de folha ou de planta que nasceram ou sumiram: a margem do vento em volta deles muda.
    const leaves: number[] = [];
    for (let k = 0; k < n; k++) {
      const local = locals[k];
      const bx = bx0 + local % cb, by = by0 + ((local / cb) | 0) % cb, bz = bz0 + ((local / (cb * cb)) | 0);
      tags[k] = this.edged(bx, by, bz, tags[k]);
      const before = this.grid[this.gridIndex(bx, by, bz)];
      if (before === tags[k]) continue;
      if (((before ^ tags[k]) & (TAG_SWAY | TAG_LOOSE | TAG_MIXED | TAG_UNIFORM)) !== 0) leaves.push(bx, by, bz);
      this.setGrid(bx, by, bz, tags[k]);
      if (!bound) { this.indirection.bindForWrites(); bound = true; }
      this.oneTexel[0] = tags[k];
      this.indirection.put(
        ((bx % this.nx) + this.nx) % this.nx,
        ((by % this.ny) + this.ny) % this.ny,
        ((bz % this.nz) + this.nz) % this.nz,
        1, 1, 1, this.oneTexel
      );
    }
    for (let i = 0; i < leaves.length; i += 3) {
      const bx = leaves[i], by = leaves[i + 1], bz = leaves[i + 2];
      this.refreshEdge(bx - 1, by, bz);
      this.refreshEdge(bx + 1, by, bz);
      this.refreshEdge(bx, by, bz - 1);
      this.refreshEdge(bx, by, bz + 1);
    }
    this.flushRegions();
  }

  /** Republica um brick em que qualquer coisa pode ter mudado. */
  public uploadBrick(
    key: string,
    startX: number, startY: number, startZ: number,
    blocks: ArrayLike<number>,
    local: number
  ): void {
    this.uploadBricks(key, startX, startY, startZ, blocks, [local], new Set([local]));
  }

  public dispose(): void {
    this.indirection.dispose();
    this.atlas.dispose();
    this.masks.dispose();
    this.regions.dispose();
    this.chunkSlots.clear();
    this.owners.clear();
  }
}
