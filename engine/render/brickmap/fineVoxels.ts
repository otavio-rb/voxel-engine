import { Color, Data3DTexture, NearestFilter, RGBAFormat, RedFormat, RepeatWrapping, UnsignedByteType } from 'three';
import { blockRegistry } from '../../blocks/BlockRegistry';

/**
 * O que ha DENTRO de um voxel que nao e um cubo cheio: o miudo de `detail` e a chama de `flame`.
 *
 * Os dois moram em texturas pequenas, lidas so quando o raio ja chegou a um voxel desses. O mundo
 * guarda um id por voxel, como sempre: uma lavoura inteira custa o mesmo que um muro.
 */

/** Lado de um voxel com `detail`, em voxels miudos. */
export const DETAIL = 8;
/** Lado da textura de chama, em voxels miudos. Ela se repete, em qualquer direcao. */
const FLAME_SIZE = 32;
/** Cabe num byte da paleta. */
const MAX_TILES = 256;

export interface DetailTiles {
  texture: Data3DTexture;
  /** Primeira peca de cada bloco com `detail`. */
  first: Map<number, number>;
  /** A caixa que os desenhos de cada bloco ocupam, num byte: meia largura menos um (2 bits), pe (3) e topo (3). */
  box: Map<number, number>;
}

/** Uma peca de 8^3 por desenho, empilhadas em Z: RGB e a cor, A diz se ha voxel. */
export function createDetailTiles(): DetailTiles {
  const first = new Map<number, number>(), blocks = blockRegistry.getAll().filter((b) => b.detail && b.id >= 0 && b.id < 255);
  let tiles = 0;
  for (const b of blocks) { first.set(b.id, tiles); tiles += b.detail!.length; }
  if (tiles > MAX_TILES) throw new Error(`${tiles} desenhos de voxel miudo; cabem ${MAX_TILES}`);

  const depth = Math.max(1, tiles) * DETAIL, data = new Uint8Array(DETAIL * DETAIL * depth * 4), tint = new Color();
  // A caixa e centrada no eixo para valer em qualquer giro.
  const box = new Map<number, number>();
  for (const b of blocks) {
    let wide = 1, low = 7, high = 0;
    for (const sculpt of b.detail!) sculpt.each((x, y, z) => {
      wide = Math.max(wide, x - 3, 4 - x, z - 3, 4 - z);
      low = Math.min(low, y);
      high = Math.max(high, y);
    });
    box.set(b.id, ((wide - 1) << 6) | (low << 3) | high);
  }
  for (const b of blocks) b.detail!.forEach((sculpt, k) => sculpt.each((x, y, z, color) => {
    if (Math.min(x, y, z) < 0 || Math.max(x, y, z) >= DETAIL) throw new Error(`${b.name}: voxel miudo fora da caixa, em ${x}, ${y}, ${z}`);
    const o = (((first.get(b.id)! + k) * DETAIL + z) * DETAIL + y) * DETAIL * 4 + x * 4;
    tint.setHex(color);
    data[o] = Math.round(tint.r * 255); data[o + 1] = Math.round(tint.g * 255); data[o + 2] = Math.round(tint.b * 255); data[o + 3] = 255;
  }));
  const texture = new Data3DTexture(data, DETAIL, DETAIL, depth);
  texture.format = RGBAFormat;
  return { texture: crisp(texture), first, box };
}

/** Ruido que se repete a cada 32: a chama e um corte dele que sobe. Espalhado por igual entre 0 e 1. */
export function createFlameNoise(): Data3DTexture {
  const n = FLAME_SIZE, field = new Float32Array(n ** 3);
  const corner = (x: number, y: number, z: number, salt: number) => {
    let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1) ^ salt;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const ease = (f: number) => f * f * (3 - 2 * f);
  // A lingua e mais alta que larga: em Y as celulas tem o dobro do tamanho.
  for (const [cells, tall, weight, salt] of [[8, 4, 0.65, 11], [16, 8, 0.35, 23]]) {
    for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i++) {
      const px = (x * cells) / n, py = (y * tall) / n, pz = (z * cells) / n, ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
      const fx = ease(px - ix), fy = ease(py - iy), fz = ease(pz - iz);
      let sum = 0;
      for (let k = 0; k < 8; k++) {
        const a = k & 1, b = (k >> 1) & 1, c = k >> 2;
        sum += (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (c ? fz : 1 - fz) * corner((ix + a) % cells, (iy + b) % tall, (iz + c) % cells, salt);
      }
      field[i] += sum * weight;
    }
  }
  const order = Array.from(field.keys()).sort((a, b) => field[a] - field[b]), data = new Uint8Array(n ** 3);
  order.forEach((at, rank) => { data[at] = Math.floor((rank * 256) / order.length); });
  const texture = new Data3DTexture(data, n, n, n);
  texture.format = RedFormat;
  return crisp(texture);
}

function crisp(texture: Data3DTexture): Data3DTexture {
  texture.type = UnsignedByteType;
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Quanto uma chama ilumina agora, em volta de 1. Cada uma no seu ritmo, pelo lugar em que esta. */
export function flicker(x: number, z: number, seconds: number): number {
  const p = x * 0.37 + z * 0.73;
  return 1 + 0.1 * Math.sin(seconds * 9.1 + p) + 0.08 * Math.sin(seconds * 15.7 + p * 2.3) + 0.06 * Math.sin(seconds * 23.3 + p * 4.1);
}

/** Precisa de `uBase`, `uLoose`, `uBend`, `uFlowTime`, `uVoxelsPerBlock`, `uPalette` e `safeInverse`. */
export const FINE_VOXELS_GLSL = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uDetail;
  uniform sampler3D uFlame;
  /** Em voxels: dali em diante o voxel miudo nao enche um pixel. */
  const float DETAIL_FAR = 110.0;

  /** O que o raio achou dentro do ultimo voxel miudo: a cor, e em w 1 para 'detail' e 2 para chama. */
  vec4 gFineHit = vec4(0.0);

  uint fineHash(ivec3 at) {
    uint h = (uint(at.x) * 0x27d4eb2du) ^ (uint(at.z) * 0x165667b1u) ^ (uint(at.y) * 0x9e3779b1u);
    h = (h ^ (h >> 15)) * 0x85ebca6bu;
    return h ^ (h >> 13);
  }

  /** O voxel miudo 'm' do desenho. 'pick': peca, em x, e quartos de volta, em y. */
  vec4 detailAt(ivec3 m, ivec2 pick) {
    if ((pick.y & 1) != 0) m.xz = ivec2(m.z, 7 - m.x);
    if ((pick.y & 2) != 0) m.xz = 7 - m.xz;
    return texelFetch(uDetail, ivec3(m.xy, pick.x * 8 + m.z), 0);
  }

  /** O desenho sorteado: o giro e da coluna inteira, para a haste seguir reta; a peca muda com a altura. */
  ivec2 detailPick(ivec3 at, vec4 more) {
    int packed = int(more.b * 255.0 + 0.5), count = packed & 127;
    ivec3 world = at + ivec3(uBase);
    int turn = packed > 127 ? 0 : int(fineHash(ivec3(world.x, 0, world.z)) >> 9) & 3;
    return ivec2(int(more.g * 255.0 + 0.5) + (count > 1 ? int((fineHash(world) >> 5) % uint(count)) : 0), turn);
  }

  /** A caixa ocupada, de 0 a 1: quase todo raio passa ao lado da haste, e aqui ele sai sem ler o desenho. */
  void detailSpan(vec4 more, out vec3 low, out vec3 high) {
    int packed = int(more.a * 255.0 + 0.5);
    float wide = float((packed >> 6) + 1) * 0.125;
    low = vec3(0.5 - wide, float((packed >> 3) & 7) * 0.125, 0.5 - wide);
    high = vec3(0.5 + wide, float((packed & 7) + 1) * 0.125, 0.5 + wide);
  }

  /**
   * O raio dentro de UM voxel que nao e cubo cheio, em passos do miudo dele: um oitavo em 'detail', um quarto na
   * chama. Um laco so para os dois: cada laco a mais aqui custa segundos na compilacao.
   *
   * O vento inclina a planta: o pe do voxel anda 'foot' e o topo 'top', e quem esta em cima comeca onde este
   * acaba. Inclinar tudo por igual e o mesmo que inclinar o raio para o outro lado, e ele continua reto.
   *
   * O fogo e um ruido que sobe, cortado pelo calor do lugar ('more.rg', no pe e no topo): onde ele e alto quase
   * tudo arde, na ponta so uma lingua ou outra. Dela sai o calor, em 'gFineHit.x', e 'flameColor' da a cor.
   */
  bool fineBox(vec3 ro, vec3 rd, ivec3 at, bool flame, vec4 more, float foot, float top, out float tHit, out int axis, out vec3 pushed) {
    vec3 along = vec3(float(uLoose.x), 0.0, float(uLoose.y)), p = ro - vec3(at);
    vec3 q = p - along * (foot + (top - foot) * p.y), d = rd - along * ((top - foot) * rd.y), inv = safeInverse(d), low = vec3(0.0), high = vec3(1.0);
    if (!flame) detailSpan(more, low, high);
    vec3 a = (low - q) * inv, b = (high - q) * inv, near = min(a, b), far = max(a, b);
    float t = max(near.x, max(near.y, near.z)), tEnd = min(far.x, min(far.y, far.z));
    axis = near.x == t ? 0 : near.y == t ? 1 : 2;
    if (tEnd <= max(t, 0.0)) return false;
    bool within = t <= 0.0;
    t = max(t, 0.0);
    ivec2 pick = ivec2(0);
    ivec3 world = (at + ivec3(uBase)) * 4, slow = ivec3(0), quick = ivec3(0);
    float grain = 8.0;
    if (flame) {
      float pace = uFlowTime * uVoxelsPerBlock;
      slow = world - ivec3(0, int(pace * 3.2), 0);
      quick = world.zyx + ivec3(11, -int(pace * 5.3), 19);
      grain = 4.0;
    } else {
      pick = detailPick(at, more);
    }
    // De longe um voxel miudo de planta ja e menor que um pixel: quatro amostras no caminho dizem o mesmo que andar por todos.
    bool coarse = !flame && t > DETAIL_FAR;
    float stride = (tEnd - t) * 0.25;
    if (coarse) t += stride * 0.5;
    ivec3 m = clamp(ivec3(floor((q + d * t) * grain)), 0, int(grain) - 1), go = ivec3(greaterThan(inv, vec3(0.0)));
    vec4 found = vec4(0.0);
    for (int i = 0; i < 22; i++) {
      if (flame) {
        float n = 0.6 * texelFetch(uFlame, (slow + m) & 31, 0).r + 0.4 * texelFetch(uFlame, (quick + m.zyx) & 31, 0).r;
        float here = mix(more.r, more.g, (float(m.y) + 0.5) * 0.25);
        found = vec4(here * 0.45 + (here - n) * 0.75, 0.0, 0.0, n < here ? 1.0 : 0.0);
      } else {
        found = detailAt(m, pick);
      }
      // Com o olho dentro de uma folha ela nao aparece: tapava a tela inteira.
      if (found.a > 0.5 && !within) break;
      within = false;
      found.a = 0.0;
      if (coarse) {
        t += stride;
        m = clamp(ivec3(floor((q + d * t) * grain)), 0, 7);
      } else {
        vec3 planes = (vec3(m + go) / grain - q) * inv;
        t = min(planes.x, min(planes.y, planes.z));
        axis = planes.x == t ? 0 : planes.y == t ? 1 : 2;
        m += ivec3(equal(ivec3(axis), ivec3(0, 1, 2))) * (go * 2 - 1);
      }
      if (t >= tEnd) break;
    }
    tHit = t;
    pushed = along * (foot + (top - foot) * (p.y + rd.y * t));
    gFineHit = vec4(found.rgb, flame ? 2.0 : 1.0);
    return found.a > 0.5;
  }

  /** A cor da chama pelo calor: vermelho na beira, amarelo claro no meio. */
  vec3 flameColor(float k) {
    vec3 color = mix(vec3(0.75, 0.05, 0.005), vec3(1.0, 0.24, 0.015), smoothstep(0.1, 0.4, k));
    color = mix(color, vec3(1.0, 0.58, 0.08), smoothstep(0.4, 0.75, k));
    return mix(color, vec3(1.0, 0.86, 0.45), smoothstep(0.75, 1.1, k));
  }
`;
