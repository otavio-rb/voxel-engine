import {
  DataTexture, DynamicDrawUsage, FloatType, Frustum, GLSL3, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  BufferAttribute, Matrix4, Mesh, NearestFilter, RGBAFormat, ShaderMaterial, Sphere, Vector2, Vector3, type PerspectiveCamera
} from 'three';
import { SURFACE_LIGHT_GLSL, type SurfaceUniforms } from '../render/surfaceLight';
import type { VoxelModel } from './VoxelModel';
import { VoxelModelInstance, type LightSample } from './VoxelModelInstance';

/** O que o desenho dos modelos precisa saber do mundo. */
export interface VoxelModelWorld {
  readonly voxelsPerBlock: number;
  readonly surfaceUniforms: SurfaceUniforms;
  isBlockSolid(x: number, y: number, z: number): boolean;
  sampleLight(at: Vector3, out: LightSample): void;
}

/** Texels por instancia alem das matrizes: luz e brilho. */
const EXTRA_TEXELS = 2;
/** Intervalo entre duas sondagens de luz da mesma instancia, em ms, perto e no fim da vista. */
const PROBE_NEAR_MS = 130, PROBE_FAR_MS = 500;
/** Ate onde uma sombra cai abaixo de quem a faz, em blocos. */
const SHADOW_DROP = 9;
const SHADOW_STRENGTH = 0.5;

const VERTEX = /* glsl */ `
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D uInstances;
  in vec4 aColor;
  in vec4 aNormal;
  in vec4 aFace;
  out vec4 vColor;
  out vec3 vWorld;
  out vec2 vFace;
  flat out vec4 vNormalGlow;
  flat out vec4 vLight;
  flat out vec3 vGlow;

  void main() {
    int part = int(aFace.x + 0.5) * 3;
    vec4 r0 = texelFetch(uInstances, ivec2(part, gl_InstanceID), 0);
    vec4 r1 = texelFetch(uInstances, ivec2(part + 1, gl_InstanceID), 0);
    vec4 r2 = texelFetch(uInstances, ivec2(part + 2, gl_InstanceID), 0);
    int last = textureSize(uInstances, 0).x - 1;
    vLight = texelFetch(uInstances, ivec2(last - 1, gl_InstanceID), 0);
    vGlow = texelFetch(uInstances, ivec2(last, gl_InstanceID), 0).rgb;

    vec4 p = vec4(position, 1.0);
    vWorld = vec3(dot(r0, p), dot(r1, p), dot(r2, p));
    vNormalGlow = vec4(normalize(vec3(dot(r0.xyz, aNormal.xyz), dot(r1.xyz, aNormal.xyz), dot(r2.xyz, aNormal.xyz))), aNormal.w);
    vColor = aColor;
    vFace = aFace.yz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp float;
  layout(location = 0) out highp vec4 pc_fragColor;
  uniform float uEdge;
  in vec4 vColor;
  in vec3 vWorld;
  in vec2 vFace;
  flat in vec4 vNormalGlow;
  flat in vec4 vLight;
  flat in vec3 vGlow;
  ${SURFACE_LIGHT_GLSL}

  void main() {
    vec3 color = vColor.rgb * surfaceLight(vNormalGlow.xyz, vLight.xy, vGlow) * vColor.a;
    color += vColor.rgb * vNormalGlow.w * 1.25;

    // Contorno do voxel, enquanto ele ocupa alguns pixels.
    vec2 d = abs(vFace - 0.5), w = fwidth(vFace);
    float line = smoothstep(0.38, 0.5, max(d.x, d.y));
    color *= 1.0 - uEdge * line * (1.0 - smoothstep(0.12, 0.4, max(w.x, w.y)));

    color = surfaceWater(color, vWorld, vLight.z, vLight.y);
    pc_fragColor = vec4(mix(color, surfaceSky(vWorld), surfaceFog(vWorld)), 1.0);
  }
`;

const SHADOW_VERTEX = /* glsl */ `
  precision highp float;
  in vec4 aCenter;
  in vec4 aShape;
  out vec2 vOffset;
  out vec3 vWorld;
  flat out vec4 vCenter;
  flat out vec4 vShape;

  void main() {
    vShape = aShape;
    vCenter = aCenter;
    float r = max(aShape.x, aShape.y) + 1.0;
    vWorld = vec3(aCenter.x + position.x * r, aCenter.y, aCenter.z + position.z * r);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const SHADOW_FRAGMENT = /* glsl */ `
  precision highp float;
  layout(location = 0) out highp vec4 pc_fragColor;
  in vec3 vWorld;
  flat in vec4 vCenter;
  flat in vec4 vShape;
  ${SURFACE_LIGHT_GLSL}

  void main() {
    // Presa a grade do mundo: a sombra tambem e feita de voxels.
    vec2 p = floor(vWorld.xz) + 0.5 - vCenter.xz;
    p = vec2(p.x * vShape.w - p.y * vShape.z, p.x * vShape.z + p.y * vShape.w) / vShape.xy;
    float a = vCenter.w * (1.0 - smoothstep(0.35, 1.0, length(p))) * (1.0 - surfaceFog(vWorld));
    if (a < 0.01) discard;
    pc_fragColor = vec4(vec3(0.0), a);
  }
`;

/** Um modelo e as instancias dele: um draw call, com as poses numa textura. */
class ModelBatch {
  public readonly instances = new Set<VoxelModelInstance>();
  public readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly stride: number;
  private rows = 0;
  private data = new Float32Array(0);
  private texture: DataTexture | null = null;

  constructor(private readonly model: VoxelModel, uniforms: SurfaceUniforms, edge: number) {
    this.stride = model.partCount * 3 + EXTRA_TEXELS;
    const material = new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: { ...uniforms, uInstances: { value: null }, uEdge: { value: edge } }
    });
    this.mesh = new Mesh(model.buildGeometry(), material);
    this.mesh.name = `modelo:${model.id}`;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.grow(8);
  }

  public begin(): void {
    this.mesh.geometry.instanceCount = 0;
  }

  public write(instance: VoxelModelInstance, unit: number): void {
    const row = this.mesh.geometry.instanceCount++;
    if (row >= this.rows) this.grow(this.rows * 2);
    const at = row * this.stride * 4, light = at + this.model.partCount * 12, { sun, sky, glow, waterY } = instance.light;
    instance.writeMatrices(this.data, at, unit);
    this.data[light] = sun;
    this.data[light + 1] = sky;
    this.data[light + 2] = Number.isFinite(waterY) ? waterY : -1e9;
    this.data[light + 4] = glow.r;
    this.data[light + 5] = glow.g;
    this.data[light + 6] = glow.b;
  }

  public end(): void {
    this.mesh.visible = this.mesh.geometry.instanceCount > 0;
    if (this.mesh.visible) this.texture!.needsUpdate = true;
  }

  public dispose(): void {
    this.texture?.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }

  private grow(rows: number): void {
    const data = new Float32Array(this.stride * rows * 4);
    data.set(this.data);
    this.texture?.dispose();
    this.texture = new DataTexture(data, this.stride, rows, RGBAFormat, FloatType);
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    this.texture.generateMipmaps = false;
    this.mesh.material.uniforms.uInstances.value = this.texture;
    this.data = data;
    this.rows = rows;
  }
}

/** As sombras de contato: um quadrado por instancia, escurecido na grade do mundo. */
class ShadowBatch {
  public readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private capacity = 0;
  private center!: InstancedBufferAttribute;
  private shape!: InstancedBufferAttribute;

  constructor(uniforms: SurfaceUniforms) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.mesh = new Mesh(geometry, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: SHADOW_VERTEX, fragmentShader: SHADOW_FRAGMENT, uniforms: { ...uniforms },
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4
    }));
    this.mesh.name = 'modelos:sombra';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.grow(64);
  }

  public begin(): void {
    this.mesh.geometry.instanceCount = 0;
  }

  public write(x: number, y: number, z: number, opacity: number, halfX: number, halfZ: number, yaw: number): void {
    const i = this.mesh.geometry.instanceCount++;
    if (i >= this.capacity) this.grow(this.capacity * 2);
    this.center.setXYZW(i, x, y, z, opacity);
    this.shape.setXYZW(i, halfX, halfZ, Math.sin(yaw), Math.cos(yaw));
  }

  public end(): void {
    this.mesh.visible = this.mesh.geometry.instanceCount > 0;
    this.center.needsUpdate = this.shape.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }

  private grow(capacity: number): void {
    const { geometry } = this.mesh;
    const old = this.capacity > 0 ? [this.center.array, this.shape.array] : [];
    // Atributo maior e outro buffer: o three so solta o antigo com a geometria.
    if (this.capacity > 0) geometry.dispose();
    const make = (from?: ArrayLike<number>) => {
      const array = new Float32Array(capacity * 4);
      if (from) array.set(from);
      const attribute = new InstancedBufferAttribute(array, 4);
      attribute.setUsage(DynamicDrawUsage);
      return attribute;
    };
    this.center = make(old[0]);
    this.shape = make(old[1]);
    geometry.setAttribute('aCenter', this.center);
    geometry.setAttribute('aShape', this.shape);
    this.capacity = capacity;
  }
}

export interface VoxelModelsOptions {
  /** Intensidade do contorno escuro de cada voxel. Default 0,22. */
  edge?: number;
}

/**
 * Tudo que e feito de mini voxels e se mexe: bichos, portas, barcos, o que o jogo inventar.
 *
 * O terreno e um raio por pixel e nao sabe destes objetos. Eles entram como malha instanciada, com a
 * mesma luz e a mesma nevoa do terreno, e a profundidade dos dois se resolve no z-buffer. Sol, ceu,
 * agua e chao de cada instancia sao sondados na CPU algumas vezes por segundo.
 */
export class VoxelModels extends Group {
  private readonly batches = new Map<VoxelModel, ModelBatch>();
  private readonly shadows: ShadowBatch;
  private readonly edge: number;
  private clock = 0;
  private visibleCount = 0;
  private readonly frustum = new Frustum();
  private readonly viewProjection = new Matrix4();
  private readonly sphere = new Sphere();
  private readonly point = new Vector3();
  private readonly sun = new Vector3();
  private readonly foot = new Vector2();

  constructor(private readonly world: VoxelModelWorld, options: VoxelModelsOptions = {}) {
    super();
    this.edge = options.edge ?? 0.22;
    this.shadows = new ShadowBatch(world.surfaceUniforms);
    this.add(this.shadows.mesh);
  }

  /** Poe uma copia do modelo no mundo. */
  public spawn(model: VoxelModel): VoxelModelInstance {
    let batch = this.batches.get(model);
    if (!batch) {
      batch = new ModelBatch(model, this.world.surfaceUniforms, this.edge);
      this.batches.set(model, batch);
      this.add(batch.mesh);
    }
    const instance = new VoxelModelInstance(model);
    batch.instances.add(instance);
    return instance;
  }

  /** Tira do mundo. A malha do modelo fica pronta para a proxima copia. */
  public release(instance: VoxelModelInstance): void {
    this.batches.get(instance.model)?.instances.delete(instance);
  }

  /** Instancias no mundo, e quantas foram desenhadas no ultimo quadro. */
  public get stats(): { instances: number; visible: number } {
    let instances = 0;
    for (const batch of this.batches.values()) instances += batch.instances.size;
    return { instances, visible: this.visibleCount };
  }

  /** Uma vez por quadro, com a camera ja no lugar. */
  public update(camera: PerspectiveCamera, deltaMs: number): void {
    this.clock += deltaMs;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { surfaceUniforms, voxelsPerBlock: unit } = this.world;
    const far = surfaceUniforms.uFogFar.value as number;
    this.sun.copy(surfaceUniforms.uSunDirection.value as Vector3);
    const smooth = 1 - Math.exp(-deltaMs / 160);

    this.shadows.begin();
    this.visibleCount = 0;
    for (const batch of this.batches.values()) {
      batch.begin();
      for (const instance of batch.instances) {
        const reach = instance.model.reach * unit * instance.scale;
        const distance = instance.position.distanceTo(camera.position);
        if (!instance.visible || distance > far + reach) continue;
        this.probe(instance, distance / far, smooth);
        if (instance.castShadow) this.writeShadow(instance, unit);
        // Anda tambem fora da tela: quem controla o modelo pode depender da fase.
        instance.advance(deltaMs / 1000);
        this.sphere.set(instance.position, reach);
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
        batch.write(instance, unit);
        this.visibleCount++;
      }
      batch.end();
    }
    this.shadows.end();
  }

  public dispose(): void {
    for (const batch of this.batches.values()) batch.dispose();
    this.batches.clear();
    this.shadows.dispose();
  }

  private probe(instance: VoxelModelInstance, distance: number, smooth: number): void {
    const { light, target, model } = instance, unit = this.world.voxelsPerBlock * instance.scale;
    if (this.clock >= instance.nextProbe) {
      const first = instance.nextProbe < 0;
      const wait = PROBE_NEAR_MS + (PROBE_FAR_MS - PROBE_NEAR_MS) * Math.min(1, distance);
      instance.nextProbe = this.clock + wait * (0.8 + Math.random() * 0.4);
      this.point.copy(instance.position);
      this.point.y += (model.min[1] + model.max[1]) * 0.5 * unit;
      this.world.sampleLight(this.point, target);
      instance.shadowY = this.floorBelow(instance);
      if (first) {
        light.sun = target.sun; light.sky = target.sky; light.glow.copy(target.glow);
      }
      light.waterY = target.waterY;
    }
    light.sun += (target.sun - light.sun) * smooth;
    light.sky += (target.sky - light.sky) * smooth;
    light.glow.lerp(target.glow, smooth);
  }

  /** O chao na direcao contraria a do sol, a partir dos pes. */
  private floorBelow({ position }: VoxelModelInstance): number {
    const { x, y, z } = position, lean = this.lean(), drop = SHADOW_DROP * this.world.voxelsPerBlock;
    for (let d = -1; d < drop; d++) {
      const at = Math.floor(y) - d;
      const down = Math.max(0, y - at);
      if (this.world.isBlockSolid(Math.floor(x - this.sun.x * lean * down), at, Math.floor(z - this.sun.z * lean * down))) return at + 1;
    }
    return -Infinity;
  }

  /** Quanto a sombra anda para o lado a cada unidade de queda. Preso, para o sol baixo nao a jogar longe. */
  private lean(): number {
    return Math.min(1.5, 1 / Math.max(0.2, this.sun.y));
  }

  private writeShadow(instance: VoxelModelInstance, unit: number): void {
    const { position: p, model, light, shadowY, scale } = instance;
    if (shadowY === -Infinity || light.waterY > shadowY) return;
    const down = Math.max(0, p.y - shadowY), fade = 1 - down / (SHADOW_DROP * unit);
    const strength = SHADOW_STRENGTH * fade * (0.35 + 0.65 * light.sun) * (this.world.surfaceUniforms.uDaylight.value as number);
    if (strength < 0.02) return;
    const lean = this.lean() * down;
    this.foot.set(model.max[0] - model.min[0], model.max[2] - model.min[2]).multiplyScalar(0.5 * unit * scale);
    // Asa aberta e galhada sao finas: a mancha segue o corpo, nao a envergadura.
    const half = Math.max(1, Math.min(this.foot.x, this.foot.y * 0.8));
    const cz = (model.max[2] + model.min[2]) * 0.5 * unit * scale;
    this.shadows.write(
      p.x - this.sun.x * lean + Math.sin(instance.yaw) * cz, shadowY + 0.06, p.z - this.sun.z * lean + Math.cos(instance.yaw) * cz,
      strength, half, Math.max(1, this.foot.y), instance.yaw);
  }
}
