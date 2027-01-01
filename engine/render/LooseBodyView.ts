import {
  BufferAttribute, BufferGeometry, Color, Matrix3, Matrix4, Mesh, Sphere, Vector3,
  type PerspectiveCamera, type Scene, type ShaderMaterial, type WebGLRenderer
} from 'three';
import { AIR, blockRegistry } from '../blocks/BlockRegistry';
import type { LightSample } from '../models/VoxelModelInstance';
import type { LooseBody } from '../physics/LooseBody';
import type { BodySkin, BodyView } from '../physics/PhysicsWorld';
import type { Sliced, VoxelPiece } from '../physics/VoxelPiece';
import type ProceduralWorld from '../world/ProceduralWorld';
import { createLooseMeshMaterial } from '../world/terrainMaterials';
import { createLooseRaymarchMaterial } from './looseRaymarchMaterial';
import { SHADOW_LAYER, ShadowMap } from './ShadowMap';

/** Raio da sombra dos corpos no raymarch, em blocos em volta da camera. */
const SHADOW_BLOCKS = 22;
const SHADOW_RESOLUTION = 1536;
/** Intervalo entre duas sondagens de luz do mesmo corpo, em ms. */
const PROBE_MS = 180;

/** Eixo, sentido e os dois eixos do plano de cada face, na ordem -X, +X, -Y, +Y, -Z, +Z. */
const FACES = [0, 1, 2].flatMap((axis) => [-1, 1].map((sign) => ({ axis, sign, u: (axis + 1) % 3, v: (axis + 2) % 3 })));

class Skin implements BodySkin {
  public readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  public readonly light: LightSample = { sun: 1, sky: 1, glow: new Color(0, 0, 0), waterY: -Infinity };
  public readonly target: LightSample = { sun: 1, sky: 1, glow: new Color(0, 0, 0), waterY: -Infinity };
  public nextProbe = -1;
  private readonly turn = new Matrix3();
  private readonly shift = new Matrix4();

  constructor(geometry: BufferGeometry, material: ShaderMaterial, private readonly parent: Scene, origin: Vector3) {
    const mesh = this.mesh = new Mesh(geometry, material);
    mesh.name = 'corpo solto';
    mesh.matrixAutoUpdate = false;
    mesh.layers.enable(SHADOW_LAYER);
    // Um material para todos: o que muda de um corpo para outro entra logo antes de cada desenho.
    mesh.onBeforeRender = () => {
      const u = material.uniforms, { light } = this;
      u.uBodyTurn.value = this.turn;
      u.uBodyOrigin.value = origin;
      u.uBodyLight.value.set(light.sun, light.sky, Number.isFinite(light.waterY) ? light.waterY : -1e9);
      u.uBodyGlow.value = light.glow;
      material.uniformsNeedUpdate = true;
    };
  }

  public attach(body: LooseBody): void {
    this.place(body);
    this.parent.add(this.mesh);
  }

  public place({ viewPosition, viewRotation, mass: { center } }: LooseBody): void {
    const { matrix } = this.mesh;
    matrix.makeRotationFromQuaternion(viewRotation);
    this.turn.setFromMatrix4(matrix);
    matrix.setPosition(viewPosition).multiply(this.shift.makeTranslation(-center.x, -center.y, -center.z));
    this.mesh.matrixWorldNeedsUpdate = true;
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}

/**
 * Desenha os corpos soltos como malhas, com a cor, a luz e a sombra do terreno em volta: a do material dos
 * chunks no desenho por malha, a do raymarch quando o mundo e um raio por pixel. A profundidade dos dois
 * mundos esta no z-buffer, entao corpo e terreno se cobrem pixel a pixel.
 */
export class LooseBodyView implements BodyView {
  private readonly material: ShaderMaterial;
  private readonly shadow: ShadowMap | null = null;
  private readonly shadowed: ReturnType<ProceduralWorld['receiveMeshShadows']>;
  private readonly skins = new WeakMap<LooseBody, Skin>();
  private readonly sun = new Vector3();
  private readonly point = new Vector3();
  private clock = 0;

  constructor(
    private readonly world: ProceduralWorld, private readonly scene: Scene,
    private readonly camera: PerspectiveCamera, private readonly renderer: WebGLRenderer
  ) {
    this.shadowed = world.receiveMeshShadows();
    if (this.shadowed) {
      this.shadow = new ShadowMap({ resolution: SHADOW_RESOLUTION, radiusBlocks: SHADOW_BLOCKS * world.voxelsPerBlock, snapToTexel: true });
      this.material = createLooseRaymarchMaterial(world.surfaceUniforms, world.grainUniforms, this.shadowed);
    } else this.material = createLooseMeshMaterial(world.getOpaqueMaterial());
  }

  public *build(piece: VoxelPiece, origin: Vector3): Sliced<BodySkin> {
    const [sx, sy, sz] = piece.size, { ids } = piece, linear = this.shadowed !== null;
    const at = (x: number, y: number, z: number) => x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz ? AIR : ids[(y * sz + z) * sx + x];
    const place: number[] = [], tint: number[] = [], look: number[] = [], index: number[] = [];
    const colors = new Map<number, [number, number, number]>(), shade = new Color();
    const colorOf = (id: number) => {
      let c = colors.get(id);
      if (!c) {
        const hex = blockRegistry.getColor(id);
        // A paleta do raymarch esta em espaco linear; as malhas de chunk usam os bytes da cor.
        shade.setHex(hex);
        c = linear ? [shade.r * 255, shade.g * 255, shade.b * 255].map(Math.round) as [number, number, number] : [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
        colors.set(id, c);
      }
      return c;
    };

    // Quanto do ceu a propria peca tapa, na posicao em que nasceu: os dois raios que o terreno traca por pixel.
    const length = 7 * this.world.voxelsPerBlock;
    const reach = (x: number, y: number, z: number, dx: number, dy: number, dz: number) => {
      for (let t = 1; t < length; t++) {
        x += dx; y += dy; z += dz;
        if (y >= sy || x < 0 || z < 0 || x >= sx || z >= sz) return 1;
        if (at(Math.floor(x), Math.floor(y), Math.floor(z)) !== AIR) return 0.6 * t / length;
      }
      return 1;
    };
    const skyOf = (axis: number, sign: number) => {
      const n = [0, 0, 0];
      n[axis] = sign;
      const turn = 0.6 + ((p[0] * 73 + p[1] * 151 + p[2] * 283) % 97) / 97 * 0.7, c = Math.cos(turn), s = Math.sin(turn);
      const ray = (k: number) => {
        const x = n[0] * 0.7 + c * k, y = n[1] * 0.7 + 0.95, z = n[2] * 0.7 + s * k, l = Math.hypot(x, y, z);
        return reach(p[0] + 0.5 + n[0] * 0.53, p[1] + 0.5 + n[1] * 0.53, p[2] + 0.5 + n[2] * 0.53, x / l, y / l, z / l);
      };
      const a = ray(1), b = ray(-1);
      return (a + b) * 0.5 * (Math.max(a, b) < 0.99 ? 0.5 : 1);
    };

    const p = [0, 0, 0], q = [0, 0, 0];
    let faces = 0;
    for (p[1] = 0; p[1] < sy; p[1]++) for (p[2] = 0; p[2] < sz; p[2]++) for (p[0] = 0; p[0] < sx; p[0]++) {
      const id = at(p[0], p[1], p[2]);
      if (id === AIR) continue;
      for (let f = 0; f < 6; f++) {
        const { axis, sign, u, v } = FACES[f];
        q[0] = p[0]; q[1] = p[1]; q[2] = p[2];
        q[axis] += sign;
        if (at(q[0], q[1], q[2]) !== AIR) continue;
        const near = (du: number, dv: number) => {
          const n = [q[0], q[1], q[2]];
          n[u] += du; n[v] += dv;
          return at(n[0], n[1], n[2]) === AIR ? 0 : 1;
        };
        const sides = [near(-1, 0), near(1, 0), near(0, -1), near(0, 1)];
        const flat = 1 - 0.16 * (sides[0] + sides[1] + sides[2] + sides[3]) - 0.07 * (near(-1, -1) + near(1, -1) + near(-1, 1) + near(1, 1));
        const sky = linear ? Math.round(skyOf(axis, sign) * 255) : 255, first = place.length / 4, corners: number[] = [], [r, g, b] = colorOf(id);
        for (let c = 0; c < 4; c++) {
          const du = c === 1 || c === 2 ? 1 : 0, dv = c >= 2 ? 1 : 0;
          const a = sides[du], e = sides[2 + dv];
          // No raymarch a oclusao e uma por face; na malha, uma por canto.
          const ao = linear ? Math.max(0.08, flat) : (a && e ? 0 : 3 - a - e - near(du * 2 - 1, dv * 2 - 1)) / 3;
          corners.push(ao);
          const w = [p[0], p[1], p[2]];
          w[axis] += sign > 0 ? 1 : 0; w[u] += du; w[v] += dv;
          place.push(w[0], w[1], w[2], 0);
          tint.push(r, g, b, Math.round(ao * 255));
          look.push(Math.round(blockRegistry.getLightEmission(id) * 17), blockRegistry.getSurfaceTypeId(id), f, sky);
        }
        const [a, b2, c, d] = [first, first + 1, first + 2, first + 3], flip = corners[0] + corners[2] < corners[1] + corners[3];
        const order = flip ? [b2, c, d, b2, d, a] : [a, b2, c, a, c, d];
        if (sign < 0) order.reverse();
        index.push(...order);
        if (++faces % 512 === 0) yield;
      }
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(Int16Array.from(place), 4));
    geometry.setAttribute('tint', new BufferAttribute(Uint8Array.from(tint), 4, true));
    geometry.setAttribute('look', new BufferAttribute(Uint8Array.from(look), 4));
    geometry.setIndex(new BufferAttribute(place.length / 4 > 65535 ? Uint32Array.from(index) : Uint16Array.from(index), 1));
    geometry.boundingSphere = new Sphere(new Vector3(sx, sy, sz).multiplyScalar(0.5), Math.hypot(sx, sy, sz) / 2);
    const skin = new Skin(geometry, this.material, this.scene, origin.clone());
    const attach = skin.attach.bind(skin);
    skin.attach = (body) => { this.skins.set(body, skin); attach(body); };
    return skin;
  }

  public update(bodies: ReadonlySet<LooseBody>, frameDeltaMs: number): void {
    this.clock += frameDeltaMs;
    const smooth = 1 - Math.exp(-frameDeltaMs / 140);
    for (const body of bodies) {
      const skin = this.skins.get(body);
      if (!skin) continue;
      skin.place(body);
      const { light, target } = skin;
      if (this.clock >= skin.nextProbe) {
        const first = skin.nextProbe < 0;
        skin.nextProbe = this.clock + PROBE_MS * (body.sleeping ? 3 : 1) * (0.8 + Math.random() * 0.4);
        this.probe(body, target);
        if (first) { light.sun = target.sun; light.sky = target.sky; light.glow.copy(target.glow); }
        light.waterY = target.waterY;
      }
      light.sun += (target.sun - light.sun) * smooth;
      light.sky += (target.sky - light.sky) * smooth;
      light.glow.lerp(target.glow, smooth);
    }
  }

  /** So no raymarch: por malha, os corpos ja entram no mapa de sombra do mundo. */
  public renderShadows(bodies: ReadonlySet<LooseBody>): void {
    const { shadow, shadowed, world } = this;
    if (!shadow || !shadowed) return;
    const reach = SHADOW_BLOCKS * 1.5 * world.voxelsPerBlock;
    let near = false;
    for (const body of bodies) if (body.viewPosition.distanceTo(this.camera.position) < reach) { near = true; break; }
    world.getSunDirection(this.sun);
    shadowed.uMeshShadowOn.value = near && this.sun.y > 0.05 ? 1 : 0;
    if (shadowed.uMeshShadowOn.value === 0) return;
    shadow.render(this.renderer, this.scene, this.camera, this.sun);
    shadowed.uMeshShadow.value = shadow.texture;
    shadowed.uMeshShadowMatrix.value.copy(shadow.matrix);
    shadowed.uMeshShadowTexel.value = shadow.texelSize.x;
  }

  public dispose(): void {
    this.shadow?.dispose();
    this.material.dispose();
  }

  /** A luz do alto e do meio do corpo: embaixo, quem escurece e ele mesmo. */
  private probe(body: LooseBody, out: LightSample): void {
    const { world, point } = this, { minX, maxX, minY, maxY, minZ, maxZ } = body.bounds;
    const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2;
    if (world.isRaymarched) {
      world.sampleLight(point.set(x, maxY + 0.5, z), out);
      return;
    }
    let sky = 0, block = 0;
    for (const y of [maxY + 0.5, (minY + maxY) / 2]) for (const [dx, dz] of [[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) {
      const light = world.packedLightAt(Math.floor(x + dx), Math.floor(y), Math.floor(z + dz));
      sky = Math.max(sky, light >> 4);
      block = Math.max(block, light & 15);
    }
    out.sun = sky / 15;
    out.sky = block / 15;
  }
}
