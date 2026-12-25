import {
  BufferGeometry, DoubleSide, GLSL3, InstancedBufferGeometry, Mesh, NearestFilter, NoBlending, OrthographicCamera, Scene,
  ShaderMaterial, Vector2, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer
} from 'three';
import { GpuTexture3D } from './GpuTexture3D';
import { WORLD_GLSL, type GlobalRaymarchPass } from './GlobalRaymarchPass';

/** Feixes por pagina: um chunk ocupa paginas inteiras, e a pagina e o que se desenha ou se pula. */
const PAGE = 64;
const PAGES_PER_ROW = 16;
/** Fileiras de paginas por camada da textura: nenhum lado passa do que toda placa aceita. */
const ROWS_PER_LAYER = 512;
const LIST_WIDTH = 256;
/** Fileiras de mil feixes que refazem a luz por quadro: as que acabaram de chegar, e o rodizio da vista inteira. */
const LIT_ROWS = 16;
const TURN_ROWS = 4;

/** Cinco pontos por lamina: os dois do pe, os dois do meio e a ponta. O 4 esta nos tres triangulos. */
const TRIANGLES = [0, 1, 4, 1, 2, 4, 2, 3, 4];

const ROOTS_GLSL = /* glsl */ `
  uniform usampler3D uBladeRoots;
  uint rootAt(int column, int row) {
    return texelFetch(uBladeRoots, ivec3(column, row % ${ROWS_PER_LAYER}, row / ${ROWS_PER_LAYER}), 0).r;
  }
  ivec3 rootVoxel(uint root) {
    return ivec3(root & 31u, (root >> 10) & 31u, (root >> 5) & 31u);
  }
`;

/**
 * A luz de cada feixe, calculada uma vez para todas as laminas dele e guardada.
 *
 * Sao dois raios. Por lamina e por quadro eles custavam vinte vezes mais que desenhar o capim; o sol
 * e a copa em cima mudam devagar, entao cada quadro refaz algumas fileiras.
 */
const LIGHT_VERTEX = /* glsl */ `
  uniform int uRows[${LIT_ROWS}];
  uniform float uRowCount;
  void main() {
    vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    gl_Position = vec4(c.x * 2.0 - 1.0, (float(uRows[gl_InstanceID]) + c.y) / uRowCount * 2.0 - 1.0, 0.0, 1.0);
  }
`;
const LIGHT_FRAGMENT = /* glsl */ `
  ${WORLD_GLSL}
  ${ROOTS_GLSL}
  uniform usampler3D uBladeChunks;
  layout(location = 0) out highp vec4 pc_fragColor;

  void main() {
    ivec2 at = ivec2(gl_FragCoord.xy);
    uint root = rootAt(at.x, at.y);
    pc_fragColor = vec4(0.0);
    if (root == 0u) return;
    ivec3 chunk = ivec3(texelFetch(uBladeChunks, ivec3(at.x / ${PAGE}, at.y % ${ROWS_PER_LAYER}, at.y / ${ROWS_PER_LAYER}), 0).xyz) - ivec3(uBase);
    vec3 foot = vec3(chunk + rootVoxel(root)) + vec3(0.5, 0.0, 0.5);
    pc_fragColor = vec4(openReach(foot + vec3(0.0, max(float((root >> 15) & 15u) * 0.6, 0.6), 0.0)), 0.0, 1.0);
  }
`;

const VERTEX_SHADER = /* glsl */ `
  ${WORLD_GLSL}

  ${ROOTS_GLSL}
  uniform usampler3D uBladePages;
  uniform sampler2D uBladeLight;
  /** Voxels por metro, largura de uma lamina em voxels, e o tamanho de um pixel a 1 de distancia. */
  uniform vec3 uBlade;
  uniform float uBladeSway;

  out vec3 vAlbedo;
  /**
   * Luz da lamina inteira, calculada so no ponto comum aos tres triangulos: ali o peso (w) e 1, nos
   * outros 0, e no fragmento a divisao pelo peso devolve o valor dele em qualquer lugar.
   */
  out vec4 vLight;
  out vec4 vFog;

  uint mixBits(uint h) {
    h = (h ^ (h >> 15)) * 0x85ebca6bu;
    h = (h ^ (h >> 13)) * 0xc2b2ae35u;
    return h ^ (h >> 16);
  }
  float chance(inout uint h) {
    h = mixBits(h + 0x9e3779b9u);
    return float(h >> 8) / 16777216.0;
  }

  void main() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAlbedo = vec3(0.0); vLight = vec4(0.0); vFog = vec4(0.0);

    int entry = gl_InstanceID / ${PAGE};
    uvec4 page = texelFetch(uBladePages, ivec3(entry % ${LIST_WIDTH}, entry / ${LIST_WIDTH}, 0), 0);
    int at = int(page.x) * ${PAGE} + gl_InstanceID % ${PAGE};
    ivec2 slot = ivec2(at % ${PAGE * PAGES_PER_ROW}, at / ${PAGE * PAGES_PER_ROW});
    uint root = rootAt(slot.x, slot.y);
    if (root == 0u) return;

    ivec3 voxel = ivec3(page.yzw) + rootVoxel(root);
    ivec3 world = voxel + ivec3(uBase);
    int blade = gl_VertexID / 5, corner = gl_VertexID % 5;
    uint h = mixBits((uint(world.x) * 0x27d4eb2du) ^ (uint(world.z) * 0x165667b1u) ^ (uint(world.y) * 0x9e3779b1u) ^ uint(blade * 7919));

    vec3 foot = vec3(voxel) + vec3(chance(h) * 1.5 - 0.25, 0.0, chance(h) * 1.5 - 0.25);
    float dist = distance(foot, uCamera);
    float fog = smoothstep(uFogNear, uFogFar, dist);
    if (fog > 0.995) return;

    float metre = uBlade.x;
    float tall = float((root >> 15) & 15u) * (0.7 + 0.5 * chance(h));
    float yaw = chance(h) * 6.2832, lean = 0.12 + 0.55 * chance(h) * chance(h) + 0.12 * chance(h);
    float tint = chance(h), phase = chance(h) * 6.2832;

    // A lamina e um arco de comprimento fixo: quanto mais vento, mais ele fecha para o lado dele.
    vec2 bend = vec2(cos(yaw), sin(yaw)) * lean;
    if (uBladeSway > 0.0) {
      vec2 wind = windAt(foot.xz);
      float speed = length(wind);
      vec2 along = wind / max(speed, 1e-4);
      float give = 0.55 + 0.6 * smoothstep(0.05, 0.35, tall / metre);
      float push = 1.05 * (1.0 - exp(-speed * 0.16));
      float shake = min(speed * 0.03, 0.3);
      bend += (along * (push + shake * sin(uWindTime * 5.3 + phase + dot(foot.xz, along) * 1.7 / metre * 2.0))
        + vec2(-along.y, along.x) * shake * 0.7 * sin(uWindTime * 3.7 + phase * 1.7)) * give * uBladeSway;
    }
    float turn = min(length(bend), 1.45);
    vec2 way = bend / max(length(bend), 1e-4);

    float k = corner == 0 || corner == 1 ? 0.0 : corner == 3 ? 1.0 : 0.55;
    vec3 p = foot + vec3(way * sin(turn * k), cos(turn * k)).xzy * tall * k;
    vec3 axis = vec3(way * sin(turn), cos(turn)).xzy;
    vec3 side = normalize(cross(axis, foot + vec3(0.0, tall * 0.5, 0.0) - uCamera));
    // Nunca mais fina que um pixel: longe, laminas que somem e voltam sao chuvisco.
    float wide = max(uBlade.y * (0.75 + 0.5 * tint), uBlade.z * dist * 0.9);
    float edge = corner == 0 ? -0.5 : corner == 1 ? 0.5 : corner == 2 ? 0.4 : corner == 4 ? -0.4 : 0.0;
    p += side * edge * wide;

    vec4 clip = uViewProjection * vec4(p - uCamera, 1.0);
    gl_Position = clip;

    uint tipId = (root >> 19) & 127u, down = root >> 26;
    vec3 tip = texelFetch(uPalette, ivec2(int(tipId), 0), 0).rgb;
    vec3 low = texelFetch(uPalette, ivec2(int(tipId) - (int(down) << 26 >> 26), 0), 0).rgb;
    // Capim de um voxel so tem o tom da raiz: a ponta e ele mesmo ao sol.
    if (down == 0u) tip = low * vec3(1.45, 1.25, 1.1);
    vAlbedo = mix(low, tip, smoothstep(0.0, 1.0, k)) * (0.82 + 0.36 * tint) * mix(0.62, 1.12, k);

    if (corner == 4) {
      vec2 reach = texelFetch(uBladeLight, slot, 0).rg;
      vec3 light = openLight(reach);
      if (reach.y * uDaylight <= 0.6) {
        vec3 glow = vec3(0.0);
        for (int i = 0; i < uLightCount; i++) {
          vec4 lp = texelFetch(uLights, ivec2(i * 2, 0), 0);
          vec3 to = lp.xyz - vec3(uBase) - foot;
          float fall = 1.0 - length(to) / lp.w;
          if (fall <= 0.0) continue;
          vec4 lc = texelFetch(uLights, ivec2(i * 2 + 1, 0), 0);
          glow += lc.rgb * fall * fall * lc.w * uLightGain * 0.6;
        }
        light += glow / (1.0 + 0.7 * max(glow.r, max(glow.g, glow.b)));
      }
      vLight = vec4(max(light, vec3(uMinLight)), 1.0);
      vFog = vec4(skyAt(uCamera, normalize(foot - uCamera)), fog);
    }
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  layout(location = 0) out highp vec4 pc_fragColor;
  in vec3 vAlbedo;
  in vec4 vLight;
  in vec4 vFog;

  void main() {
    float w = 1.0 / max(vLight.w, 1e-6);
    vec4 fog = vFog * w;
    pc_fragColor = vec4(mix(vAlbedo * vLight.rgb * w, fog.rgb, clamp(fog.a, 0.0, 1.0)), 1.0);
  }
`;

/** `low` e `high`: a faixa de altura, em voxels do chunk, onde ha capim. */
interface ChunkBlades { x: number; y: number; z: number; low: number; high: number; pages: number[] }

/** Folga em volta da caixa: a lamina mais alta, deitada para qualquer lado. */
const REACH = 16;

export interface BladeFieldOptions {
  chunkSize: number;
  voxelsPerBlock: number;
  perRoot: number;
  /** Largura de uma lamina, em blocos. */
  width: number;
  /** Quantos feixes cabem. */
  capacity: number;
}

/**
 * O capim do raymarch: laminas de verdade, mais finas que um voxel, num draw call so.
 *
 * Quem diz onde ha capim sao os voxels (`sway: 'blades'`): quebrar um tira o feixe dele. Aqui eles
 * viram uma lista por chunk (`findBlades`), guardada em paginas de uma textura, e a cada quadro so
 * as paginas a vista sao desenhadas. As laminas usam a camera, a luz e a profundidade do raymarch,
 * que desenha antes, entao uma pedra na frente as tapa e a sombra de uma copa cai nelas.
 */
export class BladeField {
  public readonly mesh: Mesh;
  /** Paginas que nao couberam. Diferente de zero, falta capim em algum lugar. */
  public missing = 0;

  private readonly roots: GpuTexture3D;
  private readonly list: GpuTexture3D;
  private readonly listed: Uint32Array;
  private readonly free: number[] = [];
  private readonly chunks = new Map<string, ChunkBlades>();
  private readonly page = new Uint32Array(PAGE);
  private readonly target = new Vector2();
  /** Chunk de cada pagina, em voxels do mundo. */
  private readonly owners: GpuTexture3D;
  private readonly owner = new Uint32Array(4);
  private readonly light: WebGLRenderTarget;
  private readonly lightScene = new Scene();
  private readonly lightCamera = new OrthographicCamera();
  private readonly lightGeometry = new InstancedBufferGeometry();
  private readonly lightMaterial: ShaderMaterial;
  /** Fileiras cujos feixes mudaram: passam na frente. */
  private readonly unlit = new Set<number>();
  private readonly seenRows = new Set<number>();
  private readonly rows: number[] = new Array(LIT_ROWS).fill(0);
  private turn = 0;
  private readonly planes = new Float64Array(12);
  private readonly geometry = new InstancedBufferGeometry();
  private readonly uniforms: ShaderMaterial['uniforms'];

  constructor(private readonly pass: GlobalRaymarchPass, private readonly options: BladeFieldOptions) {
    const rows = Math.ceil(options.capacity / (PAGE * PAGES_PER_ROW)), layers = Math.ceil(rows / ROWS_PER_LAYER);
    const high = Math.min(rows, ROWS_PER_LAYER), pages = high * layers * PAGES_PER_ROW;
    this.roots = new GpuTexture3D(PAGE * PAGES_PER_ROW, high, layers, 'R32UI');
    this.owners = new GpuTexture3D(PAGES_PER_ROW, high, layers, 'RGBA32UI');
    this.light = new WebGLRenderTarget(PAGE * PAGES_PER_ROW, high * layers, {
      minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false, generateMipmaps: false
    });
    this.list = new GpuTexture3D(LIST_WIDTH, Math.ceil(pages / LIST_WIDTH), 1, 'RGBA32UI');
    this.listed = new Uint32Array(this.list.width * this.list.height * 4);
    for (let i = pages - 1; i >= 0; i--) this.free.push(i);

    const index: number[] = [];
    // O ponto 4 e o meio esquerdo; 2 o meio direito; 3 a ponta.
    for (let b = 0; b < options.perRoot; b++) for (const i of TRIANGLES) index.push(b * 5 + i);
    this.geometry.setIndex(index);
    this.geometry.instanceCount = 0;

    // Os uniforms do raymarch entram por referencia: camera, sol e vento sao os do mesmo quadro.
    this.uniforms = {
      ...pass.material.uniforms,
      uBladeRoots: { value: this.roots.texture },
      uBladePages: { value: this.list.texture },
      uBladeLight: { value: this.light.texture },
      uBlade: { value: [options.voxelsPerBlock, options.width * options.voxelsPerBlock, 0] },
      uBladeSway: { value: 1 }
    };
    this.lightMaterial = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: LIGHT_VERTEX, fragmentShader: LIGHT_FRAGMENT, blending: NoBlending, depthTest: false, depthWrite: false,
      uniforms: {
        ...pass.material.uniforms, uBladeRoots: { value: this.roots.texture }, uBladeChunks: { value: this.owners.texture },
        uRows: { value: this.rows }, uRowCount: { value: high * layers }
      }
    });
    this.lightGeometry.setIndex([0, 1, 2, 2, 1, 3]);
    const strips = new Mesh(this.lightGeometry as BufferGeometry, this.lightMaterial);
    strips.frustumCulled = false;
    this.lightScene.add(strips);
    this.lightScene.matrixWorldAutoUpdate = false;

    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: VERTEX_SHADER, fragmentShader: FRAGMENT_SHADER, uniforms: this.uniforms, side: DoubleSide
    });
    this.mesh = new Mesh(this.geometry as BufferGeometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    // Logo depois do mundo, que ja deixou a profundidade dele.
    this.mesh.renderOrder = -999;
    this.mesh.onBeforeRender = (renderer, _scene, camera) => this.refresh(renderer as WebGLRenderer, camera as PerspectiveCamera);
  }

  public get byteLength(): number { return this.roots.byteLength + this.list.byteLength + this.owners.byteLength + this.light.width * this.light.height * 4; }
  /** Feixes guardados, arredondado para paginas. */
  public get used(): number { return this.roots.width * this.roots.height * this.roots.depth - this.free.length * PAGE; }

  public attach(renderer: WebGLRenderer): void {
    this.roots.attach(renderer);
    this.owners.attach(renderer);
    this.list.attach(renderer);
  }

  /** O contexto WebGL se perdeu: quem chama manda os chunks de novo. */
  public restore(renderer: WebGLRenderer): void {
    for (const key of [...this.chunks.keys()]) this.removeChunk(key);
    this.roots.dispose();
    this.owners.dispose();
    this.list.dispose();
    this.attach(renderer);
  }

  /** Troca os feixes de um chunk. `blades` vem de `findBlades`. */
  public setChunk(key: string, x: number, y: number, z: number, blades: Uint32Array | null | undefined): void {
    const pages = this.chunks.get(key)?.pages ?? [], need = Math.ceil((blades?.length ?? 0) / PAGE);
    while (pages.length > need) this.free.push(pages.pop()!);
    while (pages.length < need) {
      const page = this.free.pop();
      if (page === undefined) { this.missing += need - pages.length; break; }
      pages.push(page);
    }
    if (pages.length === 0) { this.chunks.delete(key); return; }
    let low = 31, high = 0;
    for (const root of blades!) {
      const h = (root >> 10) & 31;
      if (h < low) low = h;
      if (h > high) high = h;
    }
    this.chunks.set(key, { x, y, z, low, high, pages });
    this.roots.bindForWrites();
    pages.forEach((page, i) => {
      this.page.fill(0);
      this.page.set(blades!.subarray(i * PAGE, (i + 1) * PAGE));
      const row = (page / PAGES_PER_ROW) | 0;
      this.roots.put((page % PAGES_PER_ROW) * PAGE, row % ROWS_PER_LAYER, (row / ROWS_PER_LAYER) | 0, PAGE, 1, 1, this.page);
      this.unlit.add(row);
    });
    // Coordenada negativa vira complemento de dois; o shader a le de volta com sinal.
    this.owner[0] = x; this.owner[1] = y; this.owner[2] = z;
    this.owners.bindForWrites();
    for (const page of pages) {
      const row = (page / PAGES_PER_ROW) | 0;
      this.owners.put(page % PAGES_PER_ROW, row % ROWS_PER_LAYER, (row / ROWS_PER_LAYER) | 0, 1, 1, 1, this.owner);
    }
  }

  public removeChunk(key: string): void {
    const chunk = this.chunks.get(key);
    if (!chunk) return;
    this.free.push(...chunk.pages);
    this.chunks.delete(key);
  }

  /** Escolhe as paginas a vista. Roda depois do raymarch, que ja pos a camera nos uniforms. */
  private refresh(renderer: WebGLRenderer, camera: PerspectiveCamera): void {
    const u = this.uniforms, base = u.uBase.value, eye = u.uCamera.value, m = u.uViewProjection.value.elements;
    const size = this.options.chunkSize, far = u.uFogFar.value + size;
    const target = renderer.getRenderTarget();
    const height = target ? target.height : renderer.getDrawingBufferSize(this.target).y;
    u.uBlade.value[2] = 2 / (camera.projectionMatrix.elements[5] * Math.max(1, height));

    // A caixa do capim de cada chunk contra os quatro lados da vista: w +- x e w +- y, em clip space.
    const p = this.planes, half = size / 2 + REACH;
    for (let i = 0; i < 4; i++) {
      const row = i >> 1, sign = i & 1 ? -1 : 1;
      for (let c = 0; c < 3; c++) p[i * 3 + c] = m[c * 4 + 3] + sign * m[c * 4 + row];
    }
    let n = 0;
    this.seenRows.clear();
    each: for (const chunk of this.chunks.values()) {
      const x = chunk.x - base.x, y = chunk.y - base.y, z = chunk.z - base.z;
      const cx = x + size / 2 - eye.x, cz = z + size / 2 - eye.z;
      const cy = y + (chunk.low + chunk.high + 1) / 2 - eye.y, tall = (chunk.high - chunk.low + 1) / 2 + REACH;
      if (cx * cx + cy * cy + cz * cz > far * far) continue;
      for (let i = 0; i < 12; i += 3) {
        const out = p[i] * cx + p[i + 1] * cy + p[i + 2] * cz;
        if (out < -(Math.abs(p[i]) * half + Math.abs(p[i + 1]) * tall + Math.abs(p[i + 2]) * half)) continue each;
      }
      for (const page of chunk.pages) {
        this.seenRows.add((page / PAGES_PER_ROW) | 0);
        this.listed[n * 4] = page;
        this.listed[n * 4 + 1] = x;
        this.listed[n * 4 + 2] = y;
        this.listed[n * 4 + 3] = z;
        n++;
      }
    }
    this.geometry.instanceCount = n * PAGE;
    if (n === 0) return;
    const rows = Math.ceil(n / LIST_WIDTH);
    this.list.writeBox(0, 0, 0, LIST_WIDTH, rows, 1, this.listed.subarray(0, LIST_WIDTH * rows * 4));
    this.relight(renderer);
  }

  /** Refaz a luz de algumas fileiras: primeiro as que mudaram, depois um rodizio das que estao a vista. */
  private relight(renderer: WebGLRenderer): void {
    let count = 0;
    for (const row of this.unlit) {
      if (count === LIT_ROWS) break;
      if (!this.seenRows.has(row)) continue;
      this.unlit.delete(row);
      this.rows[count++] = row;
    }
    const seen = [...this.seenRows];
    for (let i = 0; i < seen.length && count < TURN_ROWS; i++) this.rows[count++] = seen[this.turn++ % seen.length];
    if (count === 0) return;
    this.lightGeometry.instanceCount = count;

    // Um desenho dentro do outro, como faz um espelho: a camera e o sol deste quadro ja estao nos uniforms.
    const target = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.light);
    renderer.render(this.lightScene, this.lightCamera);
    renderer.setRenderTarget(target, face, mip);
    renderer.autoClear = autoClear;
  }

  public dispose(): void {
    this.roots.dispose();
    this.list.dispose();
    this.owners.dispose();
    this.light.dispose();
    this.lightGeometry.dispose();
    this.lightMaterial.dispose();
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
