import {
  AlwaysDepth,
  BufferAttribute,
  BufferGeometry,
  Color,
  type Data3DTexture,
  DataTexture,
  GLSL3,
  Matrix4,
  Mesh,
  NearestFilter,
  RGBAFormat,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  type PerspectiveCamera
} from 'three';
import type { GpuTimer } from '../GpuTimer';
import { bendOf, blockRegistry } from '../../blocks/BlockRegistry';
import { BRICK, REGION } from './brickFormat';
import { FINE_VOXELS_GLSL, createDetailTiles, createFlameNoise, type DetailTiles } from './fineVoxels';
import type { GlobalBrickMap } from './GlobalBrickMap';
import { MAX_ACTIVE_LIGHTS, type EmissiveLightField } from './EmissiveLightField';
import { SKY_DOME_RADIUS, SKY_GRADIENT_GLSL } from '../../world/Sky';
import { WIND_GLSL, Wind } from '../../world/Wind';
import { MESH_SHADOW_GLSL, type GrainUniforms, type MeshShadowUniforms } from '../looseRaymarchMaterial';

/**
 * Paleta indexada por id de bloco: RGB e a cor, A e a emissao (0 a 1).
 *
 * A emissao vai no alpha porque o shader precisa dela no mesmo fetch da cor -- um voxel de
 * cristal precisa brilhar sozinho, alem de iluminar os vizinhos pela lista de luzes.
 *
 * A segunda linha e a agua corrente: RG e a direcao no plano (0,5 = parada), B a espuma e A o papel,
 * 0 em tudo o que nao corre. Em quem nao e agua ela diz como o vento o pega: R o quanto o topo cede, G se e haste, e
 * B o que ha dentro: metade para `detail`, cheio para `flame`. So desses se le a terceira linha: em `detail`, o quanto o
 * pe cede, a primeira peca, quantas sao (mais 128 se nao giram) e a caixa que ocupam; em `flame`, o calor no pe e no topo.
 */
export function createPaletteTexture(tiles?: Pick<DetailTiles, 'first' | 'box'>): DataTexture {
  const data = new Uint8Array(256 * 3 * 4);
  const color = new Color();
  for (const block of blockRegistry.getAll()) {
    if (block.id < 0 || block.id > 255) continue;
    color.setHex(blockRegistry.getColor(block.id));
    const o = block.id * 4;
    data[o] = Math.round(color.r * 255);
    data[o + 1] = Math.round(color.g * 255);
    data[o + 2] = Math.round(color.b * 255);
    data[o + 3] = Math.round((blockRegistry.getLightEmission(block.id) / 15) * 255);
    // A segunda linha e da agua corrente ou, em quem nao e agua, de como o vento o pega.
    const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255), [foot, top] = bendOf(block);
    data[o + 1024] = byte(top);
    data[o + 1025] = block.stalk ? 255 : 0;
    if (block.flame) {
      data[o + 1026] = 255;
      data.set(block.flame.map(byte), o + 2048);
    } else if (block.detail && tiles?.first.has(block.id)) {
      data[o + 1026] = 128;
      data.set([byte(foot), tiles.first.get(block.id)!, block.detail.length + (block.detailFixed ? 128 : 0), tiles.box.get(block.id)!], o + 2048);
    }
    const current = blockRegistry.getFluidCurrent(block.id);
    if (!current || current.role === 'still') continue;
    const turn = ((current.heading ?? 0) * Math.PI) / 4, runs = current.role === 'run' ? 1 : 0, f = o + 1024;
    data[f] = Math.round(127.5 + 127.5 * Math.cos(turn) * runs);
    data[f + 1] = Math.round(127.5 + 127.5 * Math.sin(turn) * runs);
    data[f + 2] = Math.round((current.foam ?? 0) * 255);
    data[f + 3] = current.role === 'drop' || current.role === 'fall' ? 255 : 128;
  }
  const texture = new DataTexture(data, 256, 3, RGBAFormat, UnsignedByteType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Triangulo que cobre a tela inteira em clip space.
 *
 * Um triangulo, e nao dois: na emenda diagonal de um quad a GPU roda os quads de 2x2 pixels
 * duas vezes, o que num shader deste tamanho e desperdicio puro.
 */
function fullscreenTriangle(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([
    -1, -1, 0,
     3, -1, 0,
    -1,  3, 0
  ]), 3));
  return geometry;
}

const VERTEX_SHADER = /* glsl */ `
  out vec2 vNdc;

  void main() {
    vNdc = position.xy;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Anda pelo mundo ate o primeiro voxel solido, um vazio de cada vez.
 *
 * A cada passo acha a maior caixa vazia alinhada que contem o voxel atual -- 32, 8, 4 ou 1 de
 * lado -- e vai direto para a saida dela. E um laco so, em vez de um DDA dentro do outro: numa
 * GPU os pixels de um grupo esperam pelo mais lento, e com lacos aninhados esperavam duas vezes.
 *
 * A posicao nunca acumula erro: 't' sai sempre dos planos da caixa, o eixo atravessado recebe a
 * coordenada inteira exata, e os outros dois ficam presos a caixa de onde o raio saiu.
 *
 * 'axis' e o eixo da face de entrada, ou -1 quando o raio ja nasce dentro de um solido.
 *
 * Num brick de folhas o vento desloca o RAIO, nao os voxels: dali ate sair do brick ele anda numa
 * copia do mundo empurrada por 'leafSway', em que so folha existe. 'v' continua sendo o voxel
 * guardado, e por isso cor, grao e AO acompanham a folha.
 *
 * So o raio da camera ('sways') ve o vento. Luz e reflexo andam no mundo parado, sem nem carregar o
 * teste: a folha leva a propria luz com ela, e a sombra no chao nao pisca. Com o teste em todos os
 * raios, ate quadro sem arvore ficava um terco mais caro.
 */
const traceGlsl = (name: string, sways: boolean) => /* glsl */ `
  bool ${name}(vec3 ro, vec3 rd, float tMax, int maxSteps,
             out float t, out ivec3 v, out int axis, out uint cell, out int steps) {
    vec3 inv = safeInverse(rd);
    ivec3 ahead = ivec3(greaterThan(inv, vec3(0.0)));

    t = 0.0;
    v = ivec3(floor(ro));
    axis = -1;
    cell = 0u;
    steps = 0;

    ivec3 region = ivec3(0x7FFFFFFF);
    uvec2 bricks = uvec2(0u);
    ivec3 corner = ivec3(0x7FFFFFFF);
    uvec2 voxels = uvec2(0u);
    bool wet = false;

    ${sways ? `vec3 o = ro;
    bool swaying = false;
    bool loose = false;
    uvec2 upwind = uvec2(0u);
    uint cellUp = 0u;
    float windHere = 0.0, windUp = 0.0;
    bool again = false, second = false;
    float best = 0.0;
    int axisBest = -1;
    vec3 pushedBest = vec3(0.0), thinBest = vec3(-1.0);
    vec4 fineBest = vec4(0.0);
    gStalk = vec3(-1.0);
    gFine = vec4(0.0);
    float tLeave = 0.0;
    ivec3 vLeave = ivec3(0);
    int axisLeave = 0;
    gSwayed = vec3(0.0);` : ''}

    for (int i = 0; i < 512; i++) {
      if (i >= maxSteps) return false;
      steps = i;

      ivec3 r = v >> 5;
      if (${sways ? '!swaying && ' : ''}r != region) {
        region = r;
        if (outside(r)) return false;
        uvec4 mask = regionMask(r);
        bricks = mask.xy;
        wet = (mask.z | mask.w) != 0u;
        if (wet && gWet < 0.0) { gWet = t; gWetVoxel = v; gWetAxis = axis; }
      }

      int size = 5;
      if (${sways ? 'swaying || ' : ''}(bricks.x | bricks.y) != 0u) {
        ivec3 b = v >> 3;
        size = 3;
        if (${sways ? 'swaying || ' : ''}bitAt(bricks, b & 3)) {
          ivec3 c = v >> 2;
          if (c != corner) {
            corner = c;
            cell = brickCell(b);
            ${sways ? `loose = false;
            if (swaying) {
              voxels = (cell & TAG_SWAY) != 0u ? cellMask(cell, v) : uvec2(0u);
            } else if ((cell & TAG_SWAY) != 0u && uSway.x > 0.0) {
              ivec3 lo = b << 3;
              ivec3 exit_ = lo + (ahead << 3);
              vec3 planes = (vec3(exit_) - ro) * inv;
              tLeave = min(planes.x, min(planes.y, planes.z));
              vLeave = clamp(ivec3(floor(ro + rd * tLeave)), lo, lo + 7);
              if (planes.x == tLeave)      { axisLeave = 0; vLeave.x = exit_.x - 1 + ahead.x; }
              else if (planes.y == tLeave) { axisLeave = 1; vLeave.y = exit_.y - 1 + ahead.y; }
              else                         { axisLeave = 2; vLeave.z = exit_.z - 1 + ahead.z; }
              swaying = true;
              gSwayed = leafSway(b);
              o = ro - gSwayed;
              v = ivec3(floor(o + rd * t));
              corner = v >> 2;
              cell = brickCell(corner >> 1);
              voxels = (cell & TAG_SWAY) != 0u ? cellMask(cell, v) : uvec2(0u);
            } else {
              voxels = cellMask(cell, v);
              loose = (cell & TAG_LOOSE_ANY) != 0u && uLoose.z != 0;
              if (loose) {
                // Da coluna de tras tambem pode ter chegado planta: a fileira dela que encosta aqui.
                ivec3 up = c - ivec3(uLoose.x, 0, uLoose.y);
                cellUp = (up >> 1) == b ? cell : brickCell(up >> 1);
                upwind = (cellUp & TAG_SWAY) != 0u ? uvec2(0u) : cellMask(cellUp, up << 2) & upwindFace();
                // O vento e tres sorteios: so se conta quando o raio chega a uma planta.
                windHere = windUp = -1.0;
              }
            }` : 'voxels = cellMask(cell, v);'}
          }
          size = 2;
          ${sways ? `if (loose) {
            if ((voxels.x | voxels.y | upwind.x | upwind.y) != 0u) {
              size = 0;
              bool own = bitAt(voxels, v & 3);
              ivec3 from = v - ivec3(uLoose.x, 0, uLoose.y);
              bool inside = (from >> 2) == c;
              bool came = bitAt(inside ? voxels : upwind, from & 3);
              if (own || came) {
                // A planta daqui e a que chegou, uma em cada volta DESTE laco: com duas chamadas, ou num laco de
                // dentro, a planta inteira entra dobrada no shader, e ele leva o dobro para compilar.
                bool here = own && !again;
                if (!again) {
                  best = min(min((float(v.x + ahead.x) - ro.x) * inv.x, (float(v.y + ahead.y) - ro.y) * inv.y), (float(v.z + ahead.z) - ro.z) * inv.z) + 1e-3;
                  axisBest = -1;
                }
                ivec3 at = here ? v : from;
                int id = int(idAt(here || inside ? cell : cellUp, at));
                vec4 kind = texelFetch(uPalette, ivec2(id, 1), 0);
                bool moves = kind.r > 0.0 || kind.g > 0.0 || kind.b > 0.0;
                // Chao e pedra enchem a celula: o raio bate na entrada dela, como em qualquer brick.
                if (here && !moves) { if (wet) gWetEnd = t; return true; }
                // A chama nao sai do voxel dela.
                if (moves && (here || kind.b < 0.75)) {
                  float wind;
                  if (here || inside) { if (windHere < 0.0) windHere = looseWind(c.xz); wind = windHere; }
                  else { if (windUp < 0.0) windUp = looseWind(from.xz >> 2); wind = windUp; }
                  float tBox; int axisBox; vec3 pushed, thin;
                  if (looseBox(ro, rd, inv, at, id, kind.rgb, wind, tBox, axisBox, pushed, thin) && tBox < best) {
                    best = tBox; axisBest = axisBox; pushedBest = pushed; thinBest = thin; fineBest = gFineHit; second = !here;
                  }
                }
                again = here && came;
                if (again) continue;
                if (axisBest >= 0 && best <= tMax) {
                  t = best; axis = axisBest; gSwayed = pushedBest; gStalk = thinBest; gFine = fineBest;
                  if (second) { v = from; if (!inside) cell = cellUp; }
                  if (wet) gWetEnd = t;
                  return true;
                }
              }
            }
          } else` : ''}
          if ((voxels.x | voxels.y) != 0u) {
            if (bitAt(voxels, v & 3)${sways ? '' : ' && fills(ro, rd, inv, v, cell)'}) { if (wet) gWetEnd = t; return true; }
            size = 0;
          }
        }
      }

      ivec3 lo = (v >> size) << size;
      ivec3 exit_ = lo + (ahead << size);
      vec3 planes = (vec3(exit_) - ${sways ? 'o' : 'ro'}) * inv;
      t = min(planes.x, min(planes.y, planes.z));
      ${sways ? `if (swaying && t >= tLeave) {
        t = tLeave;
        if (wet) gWetEnd = min(t, tMax);
        if (t > tMax) return false;
        v = vLeave;
        axis = axisLeave;
        swaying = false;
        o = ro;
        gSwayed = vec3(0.0);
        corner = ivec3(0x7FFFFFFF);
        continue;
      }` : ''}
      if (wet) gWetEnd = min(t, tMax);
      if (t > tMax) return false;

      ivec3 next = clamp(ivec3(floor(${sways ? 'o' : 'ro'} + rd * t)), lo, lo + ((1 << size) - 1));
      if (planes.x == t)      { axis = 0; next.x = exit_.x - 1 + ahead.x; }
      else if (planes.y == t) { axis = 1; next.y = exit_.y - 1 + ahead.y; }
      else                    { axis = 2; next.z = exit_.z - 1 + ahead.z; }
      v = next;
    }
    return false;
  }`;

/** O mundo e os raios nele, para qualquer shader que use os uniforms deste passe. */
export const WORLD_GLSL = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp usampler3D;

  uniform usampler3D uIndirection;
  uniform usampler3D uAtlas;
  uniform usampler3D uMasks;
  uniform usampler3D uRegions;
  uniform sampler2D uPalette;
  uniform sampler2D uLights;

  /**
   * Origem das coordenadas do shader: um canto de regiao perto da camera, em voxels do mundo.
   *
   * Tudo aqui dentro e relativo a ela. A milhares de voxels da origem do mundo um float so guarda
   * milesimos, e o raio atravessa centenas de fronteiras; perto de zero o erro some.
   */
  uniform ivec3 uBase;
  /** Camera, relativa a uBase. */
  uniform vec3 uCamera;
  /** Janela residente em regioes, relativa a uBase: primeiro canto e tamanho. */
  uniform ivec3 uRegionMin;
  uniform ivec3 uRegionCount;
  /** Onde a regiao e o brick de uBase caem no toro. */
  uniform ivec3 uRegionOffset;
  uniform ivec3 uBrickOffset;
  uniform ivec3 uWindowSize;

  /** Projecao da camera sem a translacao, e a inversa. */
  uniform mat4 uInvViewProjection;
  uniform mat4 uViewProjection;

  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform vec3 uSkyColor;
  uniform vec3 uAmbientColor;
  uniform float uDaylight;
  uniform float uMinLight;

  uniform float uFogNear;
  uniform float uFogFar;
  /** 1: a nevoa termina na cor do domo de ceu; 0: em uSkyColor (debaixo d'agua). */
  uniform float uFogToSky;
  uniform vec3 uSkyDay;
  uniform vec3 uSkyNight;
  uniform vec3 uSkyHorizon;
  uniform float uSkySunHeight;
  uniform float uVoxelGrain;
  uniform float uVoxelEdge;
  uniform float uVoxelEdgeFade;

  uniform int uLightCount;
  uniform int uShadowBudget;
  uniform float uSunShadowLength;
  uniform float uSkyProbeLength;
  uniform int uMaxSteps;
  uniform float uDebugSteps;
  /** Absorcao da agua por voxel, para um canal que a cor dela nao tem. */
  uniform float uWaterDensity;
  /** 1: o ceu e sondado dos dois lados, e a sombra vira penumbra em vez de preto. */
  uniform float uSoftSky;
  /** Alcance do reflexo tracado na agua, em voxels; 0 reflete so o ceu. */
  uniform float uReflectLength;
  uniform float uLightGain;
  /** Segundos, dando a volta em FLOW_LOOP: todo desenho que corre se repete nesse tempo, sem emenda. */
  uniform float uFlowTime;
  uniform float uVoxelsPerBlock;

  /** Folhas ao vento, em voxels por m/s: o quanto vergam, e o quanto oscilam em volta disso. */
  uniform vec2 uSway;
  /** Para que lado as plantas vergam, um eixo so da grade em xy (x e z do mundo), e em z se ha alguma. */
  uniform ivec3 uLoose;
  /** Deslocamento maximo de quem tem 'bend' 1, em voxels. */
  uniform float uBend;
  uniform bool uHasFine;

  ${SKY_GRADIENT_GLSL}
  ${WIND_GLSL}

  const uint TAG_UNIFORM = 0x80000000u;
  const uint TAG_WET = 0x20000000u;
  const uint TAG_SWAY = 0x08000000u;
  /** Tem planta que verga, ou encosta num brick que tem. */
  const uint TAG_LOOSE_ANY = 0x06000000u;
  /** Misto ou uniforme: ha voxels aqui. Sem nenhum dos dois, TAG_SWAY e so a margem de uma folha. */
  const uint TAG_FILLED = 0xC0000000u;

  /** Profundidade de agua, vezes uWaterDensity, em que o fundo ja sumiu por completo. */
  const float WATER_OPAQUE = 7.0;

  /** Primeira regiao com agua no caminho do ultimo raio: distancia (-1 = nenhum), voxel e face. */
  float gWet = -1.0;
  /** Onde o raio saiu da ultima regiao com agua: dali em diante nao ha mais agua a procurar. */
  float gWetEnd = 0.0;
  ivec3 gWetVoxel;
  int gWetAxis;
  /** Quanto o vento deslocou o que o ultimo raio acertou. */
  vec3 gSwayed = vec3(0.0);
  /** Numa haste, onde a caixa de meio voxel comeca dentro da celula. -1 em x: voxel inteiro. */
  vec3 gStalk = vec3(-1.0);
  /** Num voxel com desenho proprio, a cor do voxel miudo; em w, 1 para 'detail' e 2 para chama. */
  vec4 gFine = vec4(0.0);

  /** Endereco no toro. As coordenadas passam no maximo uma volta para cada lado: dispensa o '%'. */
  ivec3 wrap(ivec3 a, ivec3 n) {
    a += n * ivec3(lessThan(a, ivec3(0)));
    return a - n * ivec3(greaterThanEqual(a, n));
  }

  bool outside(ivec3 region) {
    ivec3 rel = region - uRegionMin;
    return any(lessThan(rel, ivec3(0))) || any(greaterThanEqual(rel, uRegionCount));
  }

  /** Um bit por brick da regiao: em xy os que tem solido, em zw os que tem agua. */
  uvec4 regionMask(ivec3 region) {
    return texelFetch(uRegions, wrap(region + uRegionOffset, uRegionCount), 0);
  }

  uint brickCell(ivec3 brick) {
    return texelFetch(uIndirection, wrap(brick + uBrickOffset, uWindowSize), 0).r;
  }

  /** Canto do slot dentro do atlas, em bricks: vem pronto no texel, 8 bits em x e y, 7 em z. */
  ivec3 slotOf(uint cell) {
    return ivec3(cell & 255u, (cell >> 8) & 255u, (cell >> 16) & 127u);
  }

  /** Um bit por voxel solido da celula de 4^3 que contem 'v'. Agua nao conta. */
  uvec2 cellMask(uint cell, ivec3 v) {
    if ((cell & TAG_UNIFORM) != 0u) return uvec2((cell & TAG_WET) != 0u ? 0u : 0xFFFFFFFFu);
    if ((cell & TAG_FILLED) == 0u) return uvec2(0u);
    ivec3 half_ = (v >> 2) & 1;
    ivec3 s = slotOf(cell);
    uvec4 m = texelFetch(uMasks, ivec3(s.x * 2 + half_.y, s.y * 2 + half_.z, s.z), 0);
    return half_.x == 0 ? m.rg : m.ba;
  }

  /** Bit de 'c' (0..3 por eixo) numa mascara de 4^3. */
  bool bitAt(uvec2 mask, ivec3 c) {
    int i = (c.z << 4) | (c.y << 2) | c.x;
    return (((i < 32 ? mask.x : mask.y) >> (i & 31)) & 1u) != 0u;
  }

  uint idAt(uint cell, ivec3 v) {
    if ((cell & TAG_UNIFORM) != 0u) return cell & 0xFFu;
    return texelFetch(uAtlas, slotOf(cell) * 8 + (v & 7), 0).r;
  }

  /**
   * Ha voxel em 'v'? Vale para qualquer coordenada: AO e normal consultam o mundo direto, sem
   * depender de uma casca copiada na fronteira do chunk.
   */
  bool solidAt(ivec3 v) {
    ivec3 region = v >> 5;
    if (outside(region)) return false;
    ivec3 brick = v >> 3;
    uint cell = brickCell(brick);
    if (cell == 0u) return false;
    return bitAt(cellMask(cell, v), v & 3);
  }

  vec3 safeInverse(vec3 d) {
    return 1.0 / vec3(
      abs(d.x) < 1e-6 ? (d.x < 0.0 ? -1e-6 : 1e-6) : d.x,
      abs(d.y) < 1e-6 ? (d.y < 0.0 ? -1e-6 : 1e-6) : d.y,
      abs(d.z) < 1e-6 ? (d.z < 0.0 ? -1e-6 : 1e-6) : d.z);
  }

  ${FINE_VOXELS_GLSL}

  /**
   * Quanto o vento desloca um brick de folhas. Um so valor por brick: o raio continua reto dentro
   * dele, e entre dois vizinhos a diferenca e uma fracao de voxel.
   */
  vec3 leafSway(ivec3 brick) {
    vec3 c = vec3(brick * 8 + 4);
    vec2 w = windAt(c.xz);
    float speed = length(w), cells = uWindScale.y * 6.0;
    vec3 fixed_ = c + vec3(uBase);
    float phase = (fixed_.x * 0.8 + fixed_.y + fixed_.z * 0.6) * cells;
    vec2 swing = vec2(sin(uWindTime * 1.9 + phase), sin(uWindTime * 1.37 + phase * 1.3 + 2.0));
    return vec3(w * uSway.x + swing * speed * uSway.y, 0.0).xzy;
  }

  /** Os bits da fileira de uma celula de 4^3 que encosta na celula seguinte, no sentido do vento. */
  uvec2 upwindFace() {
    return uLoose.x > 0 ? uvec2(0x88888888u) : uLoose.x < 0 ? uvec2(0x11111111u)
      : uLoose.y > 0 ? uvec2(0u, 0xFFFF0000u) : uvec2(0x0000FFFFu, 0u);
  }

  /** Quanto o vento empurra as plantas de uma coluna de 4x4 voxels, de 0 a 1. */
  float looseWind(ivec2 column) {
    float speed = length(windAt(vec2(column * 4 + 2)));
    return (1.0 - exp(-speed * 0.2)) * (0.8 + 0.2 * sin(uWindTime * 2.6 + float(column.x + (uBase.x >> 2)) * 0.9 + float(column.y + (uBase.z >> 2)) * 1.3));
  }

  /**
   * O raio contra UM voxel de planta: um cubo reto, alinhado a grade, empurrado menos de um voxel
   * inteiro. Cada altura cede o que o 'bend' dela manda, e por isso a de baixo fica presa.
   */
  bool looseBox(vec3 ro, vec3 rd, vec3 inv, ivec3 at, int id, vec3 kind, float wind, out float tHit, out int axis, out vec3 pushed, out vec3 thin) {
    uint h = (uint(at.x + uBase.x) * 0x27d4eb2du) ^ (uint(at.z + uBase.z) * 0x165667b1u);
    h = (h ^ (h >> 15)) * 0x85ebca6bu;
    h ^= h >> 13;
    vec3 along = vec3(float(uLoose.x), 0.0, float(uLoose.y));
    float give = wind * (0.85 + 0.15 * sin(uWindTime * 4.1 + float(h & 63u) * 0.1));
    gFineHit = vec4(0.0);
    if (kind.b > 0.25) {
      vec4 more = texelFetch(uPalette, ivec2(id, 2), 0);
      pushed = vec3(0.0);
      thin = vec3(-1.0);
      bool flame = kind.b > 0.75;
      vec2 lean = flame ? vec2(0.0) : min(vec2(more.r, kind.r) * uBend * give, vec2(0.98));
      return fineBox(ro, rd, at, flame, more, lean.x, lean.y, tHit, axis, pushed);
    }
    pushed = along * min(kind.r * uBend * give, 0.98);
    vec3 size = vec3(1.0);
    thin = vec3(-1.0);
    if (kind.g > 0.5) {
      // Meia celula, no quarto que a coluna sorteou.
      thin = vec3(float((h >> 7) & 1u), 0.0, float((h >> 8) & 1u)) * 0.5;
      size = vec3(0.5, 1.0, 0.5);
      // A ponta de algumas ja nasce um degrau adiante, mesmo sem vento. Some na rajada: somado a ela, a ponta se soltaria.
      if (kind.r > 0.7 && (h & 512u) != 0u) pushed += along * 0.25 * (1.0 - wind);
    }
    vec3 low = vec3(at) + pushed + max(thin, vec3(0.0));
    vec3 a = (low - ro) * inv, b = (low + size - ro) * inv, near = min(a, b), far = max(a, b);
    tHit = max(near.x, max(near.y, near.z));
    axis = near.x == tHit ? 0 : near.y == tHit ? 1 : 2;
    // Com o olho dentro de uma folha ela nao aparece: tapava a tela inteira.
    return tHit > 0.0 && tHit <= min(far.x, min(far.y, far.z));
  }

  /** Para luz e reflexo: o voxel solido em 'v' esta no caminho? So uma haste, que nao enche a celula, pode nao estar. */
  bool fills(vec3 ro, vec3 rd, vec3 inv, ivec3 v, uint cell) {
    if (!uHasFine || (cell & TAG_LOOSE_ANY) == 0u) return true;
    int id = int(idAt(cell, v));
    vec4 kind = texelFetch(uPalette, ivec2(id, 1), 0);
    if (kind.b > 0.75) return false;
    bool detail = kind.b > 0.25;
    if (!detail && kind.g < 0.5) return true;
    vec3 low, high, p = ro - vec3(v);
    vec4 more = texelFetch(uPalette, ivec2(id, 2), 0);
    detailSpan(more, low, high);
    if (!detail) {
      // Uma haste parada, como em 'looseBox'.
      uint h = (uint(v.x + uBase.x) * 0x27d4eb2du) ^ (uint(v.z + uBase.z) * 0x165667b1u);
      h = (h ^ (h >> 15)) * 0x85ebca6bu;
      h ^= h >> 13;
      low = vec3(float((h >> 7) & 1u), 0.0, float((h >> 8) & 1u)) * 0.5;
      high = low + vec3(0.5, 1.0, 0.5);
    }
    vec3 a = (low - p) * inv, b = (high - p) * inv, near = min(a, b), far = max(a, b);
    float t = max(near.x, max(near.y, near.z)), tEnd = min(far.x, min(far.y, far.z));
    if (!detail) return t > 0.0 && t <= tEnd;
    // Duas amostras do primeiro desenho, sem giro: a sombra de uma planta nao precisa de mais.
    t = max(t, 0.0);
    if (tEnd <= t) return false;
    ivec3 tile = ivec3(0, 0, int(more.g * 255.0 + 0.5) * 8);
    vec3 s = (p + rd * mix(t, tEnd, 0.3)) * 8.0, e = (p + rd * mix(t, tEnd, 0.7)) * 8.0;
    return texelFetch(uDetail, clamp(ivec3(s), 0, 7) + tile, 0).a + texelFetch(uDetail, clamp(ivec3(e), 0, 7) + tile, 0).a > 0.5;
  }

  ${traceGlsl('trace', false)}
  ${traceGlsl('traceSwaying', true)}

  /**
   * Agua entre o primeiro brick molhado e 'tEnd': onde comeca, em que face, e quantos voxels de
   * agua o raio atravessa. So roda no pixel cujo raio passou por um brick com agua, e so dentro
   * desses bricks anda voxel a voxel.
   */
  bool traceWater(vec3 ro, vec3 rd, float tEnd, out float tSurface, out int face, out float depth, out uint id) {
    vec3 inv = safeInverse(rd);
    ivec3 ahead = ivec3(greaterThan(inv, vec3(0.0)));
    float t = gWet;
    ivec3 v = gWetVoxel;
    int axis = gWetAxis;
    tSurface = -1.0;
    face = -1;
    depth = 0.0;
    id = 255u;

    float enough = WATER_OPAQUE / uWaterDensity;
    ivec3 region = ivec3(0x7FFFFFFF);
    uvec2 bricks = uvec2(0u);
    ivec3 brick = ivec3(0x7FFFFFFF);
    uint cell = 0u;
    for (int i = 0; i < 256; i++) {
      if (t >= tEnd || depth >= enough) break;
      ivec3 r = v >> 5;
      if (r != region) {
        region = r;
        if (outside(r)) break;
        bricks = regionMask(r).zw;
      }

      int size = 5;
      bool water = false;
      ivec3 b = v >> 3;
      if ((bricks.x | bricks.y) != 0u) size = 3;
      if (size == 3 && bitAt(bricks, b & 3)) {
        if (b != brick) { brick = b; cell = brickCell(b); }
        if ((cell & TAG_UNIFORM) != 0u) {
          water = true;
        } else {
          size = 0;
          uint here = texelFetch(uAtlas, slotOf(cell) * 8 + (v & 7), 0).r;
          // A mascara so e consultada ate saber qual id e a agua.
          water = here != 255u && (here == id || !bitAt(cellMask(cell, v), v & 3));
        }
        if (water && tSurface < 0.0) { tSurface = t; face = axis; id = idAt(cell, v); }
      }

      ivec3 lo = (v >> size) << size;
      ivec3 exit_ = lo + (ahead << size);
      vec3 planes = (vec3(exit_) - ro) * inv;
      float next_ = min(planes.x, min(planes.y, planes.z));
      if (water) depth += max(min(next_, tEnd) - t, 0.0);
      ivec3 next = clamp(ivec3(floor(ro + rd * next_)), lo, lo + ((1 << size) - 1));
      if (planes.x == next_)      { axis = 0; next.x = exit_.x - 1 + ahead.x; }
      else if (planes.y == next_) { axis = 1; next.y = exit_.y - 1 + ahead.y; }
      else                        { axis = 2; next.z = exit_.z - 1 + ahead.z; }
      v = next;
      t = next_;
    }
    return tSurface >= 0.0;
  }

  #ifdef MESH_SHADOWS
    ${MESH_SHADOW_GLSL}
    /** Do espaco da camera, com origem em uBase, para o mapa. */
    uniform mat4 uMeshShadowLocal;
  #endif

  /** Raio de sombra: so interessa SE bate, nao onde. */
  bool occluded(vec3 ro, vec3 rd, float maxDist, int maxSteps) {
    if (maxDist <= 0.0) return false;
    float t; ivec3 v; int axis; uint cell; int steps;
    return trace(ro, rd, maxDist, maxSteps, t, v, axis, cell, steps);
  }

  /** 1 se o raio sai para o ceu; senao cresce com a distancia do que o barrou. */
  float skyReach(vec3 ro, vec3 rd, float len) {
    float t; ivec3 v; int axis; uint cell; int steps;
    if (!trace(ro, rd, len, 64, t, v, axis, cell, steps)) return 1.0;
    float far = min(t / len, 1.0);
    return 0.6 * far;
  }

  float hash13(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  /**
   * Oclusao de ambiente por voxel, de verdade.
   *
   * No caminho de malha a AO e por vertice, e um quad fundido de 8x8 voxels interpola uma AO
   * so -- que e parte do motivo de uma parede de minivoxels parecer uma parede de blocos
   * grandes. Aqui o voxel exato e conhecido, entao a AO e a dele.
   *
   * Sao os 8 vizinhos do plano da face (4 lados + 4 diagonais), com a diagonal pesando menos,
   * mais um toque de oclusao do voxel imediatamente a frente para fechar fendas estreitas.
   */
  float voxelAO(ivec3 v, vec3 n) {
    vec3 ta = abs(n.y) > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 tb = cross(n, ta);
    ivec3 nn = ivec3(n), ia = ivec3(ta), ib = ivec3(tb);

    float side = 0.0;
    side += solidAt(v + nn + ia) ? 1.0 : 0.0;
    side += solidAt(v + nn - ia) ? 1.0 : 0.0;
    side += solidAt(v + nn + ib) ? 1.0 : 0.0;
    side += solidAt(v + nn - ib) ? 1.0 : 0.0;

    float diag = 0.0;
    diag += solidAt(v + nn + ia + ib) ? 1.0 : 0.0;
    diag += solidAt(v + nn + ia - ib) ? 1.0 : 0.0;
    diag += solidAt(v + nn - ia + ib) ? 1.0 : 0.0;
    diag += solidAt(v + nn - ia - ib) ? 1.0 : 0.0;

    return clamp(1.0 - 0.16 * side - 0.07 * diag, 0.08, 1.0);
  }

  /** Cor do ceu na direcao 'rd', a mesma do domo; em uSkyColor debaixo d'agua. */
  vec3 skyAt(vec3 ro, vec3 rd) {
    // Mesma direcao que o domo usa (posicao no domo, nao a do raio), senao as cores nao casam.
    return uFogToSky > 0.5
      ? skyGradient(normalize(vec3(uBase) + ro + rd * ${SKY_DOME_RADIUS.toFixed(1)}), uSkyDay, uSkyNight, uSkyHorizon, uSkySunHeight)
      : uSkyColor;
  }

  // --- Agua corrente ---

  /** Sorteio de 0 a 1 por celula inteira; 'y' da a volta a cada 256, para o tempo poder dar a volta. */
  float cellNoise(ivec2 p) {
    uint h = uint(p.x) * 374761393u ^ uint(p.y & 255) * 668265263u;
    h = (h ^ (h >> 13)) * 1103515245u;
    return float((h ^ (h >> 16)) & 0xFFFFu) / 65535.0;
  }

  float flowNoise(vec2 p) {
    ivec2 i = ivec2(floor(p));
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(cellNoise(i), cellNoise(i + ivec2(1, 0)), f.x),
               mix(cellNoise(i + ivec2(0, 1)), cellNoise(i + ivec2(1, 1)), f.x), f.y);
  }

  /**
   * Desenho da superficie que corre na direcao 'dir': x e a espuma em fios, y e z a ondulacao.
   * O ruido e preso a agua e anda com ela. As velocidades sao multiplas de 1/4 de celula por segundo,
   * que e o que fecha a volta do relogio.
   */
  vec3 streaks(vec2 at, vec2 dir) {
    float along = dot(at, dir) / uVoxelsPerBlock, across = dot(at, vec2(-dir.y, dir.x)) / uVoxelsPerBlock;
    float a = flowNoise(vec2(across / 0.11, along / 0.36 - uFlowTime * 2.5));
    float b = flowNoise(vec2(across / 0.055 + 31.0, along / 0.16 - uFlowTime * 5.25));
    float c = flowNoise(vec2(across / 0.3 + 9.0, along / 0.5 - uFlowTime * 1.5));
    return vec3(a * 0.45 + b * 0.25 + c * 0.3, a - 0.5, b - 0.5);
  }

  /**
   * O que a corrente faz na superficie em 'at': espuma em x, inclinacao da onda no plano em yz.
   *
   * A direcao vem do automato, uma por voxel, e muda de um para o outro em saltos de 45 graus. Para
   * a mudanca nao aparecer como uma emenda, o desenho e feito nas direcoes dos quatro cantos em
   * volta e misturado entre eles.
   */
  vec3 flowAt(vec3 at, vec4 here) {
    float TILE = max(5.0, floor(uVoxelsPerBlock * 0.32));
    vec3 world = at + vec3(uBase);
    vec2 g = world.xz / TILE - 0.5, corner = floor(g), f = g - corner;
    f = f * f * (3.0 - 2.0 * f);
    vec4 sum = vec4(0.0);
    vec2 self = here.xy * 2.0 - 1.0;
    int y = int(floor(at.y));
    // Num trecho reto os quatro cantos tem a mesma direcao: o desenho de um serve para os outros.
    vec2 drawn = vec2(9.0);
    vec3 s = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(float(i & 1), float(i >> 1));
      vec2 p = (corner + o + 0.5) * TILE - vec2(uBase.xz);
      ivec3 v = ivec3(int(floor(p.x)), y, int(floor(p.y)));
      vec4 there = here;
      if (!outside(v >> 5)) {
        uint cell = brickCell(v >> 3);
        if ((cell & TAG_WET) != 0u) {
          vec4 found = texelFetch(uPalette, ivec2(int(idAt(cell, v)), 1), 0);
          if (found.a > 0.0) there = found;
        }
      }
      vec2 dir = there.xy * 2.0 - 1.0;
      if (dot(dir, dir) < 0.2) dir = self;
      if (dot(dir, dir) < 0.2) dir = vec2(0.7071);
      dir = normalize(dir);
      if (dot(abs(dir - drawn), vec2(1.0)) > 0.01) { s = streaks(world.xz, dir); drawn = dir; }
      float w = (o.x > 0.5 ? f.x : 1.0 - f.x) * (o.y > 0.5 ? f.y : 1.0 - f.y);
      sum.x += w * s.x;
      sum.yz += w * (dir * s.y + vec2(-dir.y, dir.x) * s.z);
      sum.w += w * there.b;
    }
    // Espuma alta cobre quase tudo; baixa, so os fios mais fortes. O corte vem depois da mistura: a
    // beira da espuma sai rasgada pelo proprio ruido, e nao em degrade nem em linha reta.
    float foam = smoothstep(0.80 - 0.50 * sum.w, 0.95 - 0.27 * sum.w, sum.x) * (0.35 + 0.6 * sum.w);
    return vec3(foam, sum.yz);
  }

  /** Espuma de uma face que cai: fios verticais descendo a 4 voxels por passo do automato, 25 passos por segundo. */
  float fallFoam(vec3 at, int face, float foam) {
    vec3 world = floor(at) + vec3(uBase) + 0.5;
    float a = face == 0 ? world.z : face == 2 ? world.x : world.x + world.z, y = world.y;
    float fine = flowNoise(vec2(a / 1.6, y / 12.5 + uFlowTime * 8.0));
    float broad = flowNoise(vec2(a / 5.0 + 17.0, y / 25.0 + uFlowTime * 4.0));
    float slow = flowNoise(vec2(a / 9.0 + 5.0, y / 50.0 + uFlowTime * 2.0));
    return clamp(0.12 + foam * (0.25 + 0.75 * smoothstep(0.25, 0.72, fine * 0.45 + broad * 0.35 + slow * 0.2)), 0.0, 1.0);
  }

  /** Agua por cima do que o raio viu atras dela: o fundo some com a profundidade (Beer-Lambert). */
  vec3 throughWater(vec3 behind, vec3 ro, vec3 rd, float tSurface, int face, float depth, uint id) {
    vec3 tint = texelFetch(uPalette, ivec2(int(id), 0), 0).rgb;
    vec3 n = face >= 0 ? vec3(equal(ivec3(face), ivec3(0, 1, 2))) * -sign(rd) : vec3(0.0, 1.0, 0.0);
    vec3 at = ro + rd * tSurface + n * 0.03;
    float open = occluded(at, normalize(n + vec3(0.0, 1.6, 0.0)), uSkyProbeLength, 48) ? 0.0 : 1.0;

    vec3 light = uAmbientColor * mix(0.06, 0.9, open) * uDaylight + uSunColor * 0.35 * open * uDaylight;
    vec3 body = tint * max(light, vec3(uMinLight));
    // Descontado o que restaria no fim, para chegar a zero exatamente em WATER_OPAQUE.
    vec3 rate = 1.2 - tint;
    vec3 rest = exp(-rate * WATER_OPAQUE);
    vec3 clear = clamp((exp(-rate * uWaterDensity * depth) - rest) / (1.0 - rest), 0.0, 1.0);
    vec3 color = mix(body, behind, clear);

    // --- Correnteza e espuma, so nas celulas que o automato marcou como agua corrente ---
    float foam = 0.0;
    bool falling = false;
    vec3 ripple = vec3(0.0);
    vec4 current = texelFetch(uPalette, ivec2(int(id), 1), 0);
    if (current.a > 0.0 && face >= 0) {
      vec3 inside = at - n * 0.53;
      if (current.a > 0.75 || face != 1) {
        foam = fallFoam(inside, face, max(current.b, 0.35));
        falling = true;
      } else {
        // Um valor por voxel: a espuma anda pela agua no mesmo grao do resto do mundo.
        vec3 flow = flowAt(vec3(floor(inside.x) + 0.5, inside.y, floor(inside.z) + 0.5), current);
        foam = flow.x;
        ripple = vec3(flow.y, 0.0, flow.z) * 0.22;
      }
      // Longe, um fio de espuma e menor que o pixel: vira a media dele, em vez de cintilar.
      foam = mix(foam, max(current.b, 0.05) * 0.55, smoothstep(uFogNear * 0.7, uFogFar, tSurface));
      // O raio de sombra so serve para pintar a espuma: sem ela, nao sai.
      float sun = foam > 0.03 && !occluded(at, uSunDirection, uSunShadowLength, 96) ? 1.0 : 0.0;
      vec3 white = vec3(0.90, 0.96, 1.0) *
        (uAmbientColor * mix(0.25, 0.8, open) + uSunColor * sun * (0.3 + 0.4 * max(dot(n, uSunDirection), 0.0))) * uDaylight;
      color = mix(color, max(white, vec3(uMinLight)), foam * 0.92);
    }

    // Superficie: reflexo do mundo ou do ceu, mais forte de raspao. Nascida dentro d'agua, a camera nao a ve.
    if (face >= 0) {
      float facing = clamp(dot(-rd, n), 0.0, 1.0);
      float fresnel = 0.06 + 0.94 * pow(1.0 - facing, 5.0);
      vec3 mirror = reflect(rd, normalize(n + ripple));
      if (dot(mirror, n) < 0.02) mirror = reflect(rd, n);
      vec3 seen = skyAt(ro, mirror);
      float strength = fresnel * 0.7 * open;
      // Agua que cai nao espelha nada: e fio e espuma. O reflexo dela seria o raio mais longo do pixel.
      if (falling) strength *= 0.5;
      else if (uReflectLength > 0.0) {
        strength = 0.14 + 0.8 * pow(1.0 - facing, 3.0);
        float t; ivec3 v; int axis; uint cell; int steps;
        if (trace(at, mirror, uReflectLength, 128, t, v, axis, cell, steps)) {
          // So a cor do que se reflete, com sol e ceu sem sombra: na agua ninguem confere.
          vec3 rn = axis >= 0 ? vec3(equal(ivec3(axis), ivec3(0, 1, 2))) * -sign(mirror) : -mirror;
          vec4 pal = texelFetch(uPalette, ivec2(int(idAt(cell, v)), 0), 0);
          vec3 lit = uSunColor * max(dot(rn, uSunDirection), 0.0) * 0.75 + uAmbientColor * 0.75;
          vec3 there = pal.rgb * (lit * uDaylight + uMinLight + pal.a);
          seen = mix(there, seen, smoothstep(uReflectLength * 0.6, uReflectLength, t));
        } else {
          seen *= max(open, 0.1);
        }
      }
      color = mix(color, seen, strength * (1.0 - foam));
    }
    return mix(color, skyAt(ro, rd), smoothstep(uFogNear, uFogFar, tSurface));
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  ${WORLD_GLSL}

  layout(location = 0) out highp vec4 pc_fragColor;

  in vec2 vNdc;

  void main() {
    // --- Raio da camera ---
    vec4 farH = uInvViewProjection * vec4(vNdc, 1.0, 1.0);
    vec3 rd = normalize(farH.xyz / farH.w);
    vec3 ro = uCamera;

    // Alem do fim da nevoa o pixel ja e ceu, a nao ser debaixo d'agua, onde a cor dela e outra.
    float range = uFogToSky > 0.5 ? uFogFar : uFogFar * 1.25;

    float t; ivec3 voxel; int axis; uint cell; int steps;
    bool hit = traceSwaying(ro, rd, range, uMaxSteps, t, voxel, axis, cell, steps);
    vec3 swayed = gSwayed;

    float tSurface = -1.0, waterDepth = 0.0; int waterFace = -1; uint waterId = 0u;
    bool water = gWet >= 0.0 &&
      traceWater(ro, rd, gWetEnd, tSurface, waterFace, waterDepth, waterId);
    // Os raios de luz daqui para baixo nao precisam anotar agua.
    gWet = 0.0;

    // Agua funda esconde o que ha atras: nao vale calcular a luz de um fundo que nao aparece.
    bool deep = water && waterDepth * uWaterDensity >= WATER_OPAQUE;

    if (!hit || deep) {
      // Sem acerto, o pixel pertence ao ceu: deixa o Sky desenhar por baixo.
      if (!water || (uFogToSky > 0.5 && smoothstep(uFogNear, uFogFar, tSurface) > 0.998)) discard;
      vec4 surface = uViewProjection * vec4(rd * tSurface, 1.0);
      gl_FragDepth = clamp((surface.z / surface.w) * 0.5 + 0.5, 0.0, 1.0);
      pc_fragColor = vec4(throughWater(deep ? vec3(0.0) : skyAt(ro, rd), ro, rd, tSurface, waterFace, waterDepth, waterId), 1.0);
      return;
    }

    // Totalmente na nevoa o pixel ja E o ceu: deixa o domo desenhar, com sol e estrelas.
    float fog = smoothstep(uFogNear, uFogFar, t);
    if (!water && uFogToSky > 0.5 && fog > 0.998) discard;

    vec3 worldHit = ro + rd * t;
    vec4 clip = uViewProjection * vec4(rd * t, 1.0);
    gl_FragDepth = clamp((clip.z / clip.w) * 0.5 + 0.5, 0.0, 1.0);

    // Custo por pixel: quantos passos de DDA foram gastos. Verde barato, vermelho caro.
    // E a leitura direta de onde o pulo de espaco vazio nao esta funcionando.
    if (uDebugSteps > 0.5) {
      float load = float(steps) / 96.0;
      pc_fragColor = vec4(load, 1.0 - load, 0.0, 1.0);
      return;
    }

    // Camera nascida dentro de um voxel solido: sem face de entrada, usa a direcao do raio.
    vec3 n = -rd;
    if (axis >= 0) n = vec3(equal(ivec3(axis), ivec3(0, 1, 2))) * -sign(rd);

    // A chama e a propria luz: nao recebe sol, sombra nem contorno. De noite a imagem abre a exposicao, e ela ficaria branca.
    if (gFine.w > 1.5) {
      vec3 fire = mix(flameColor(gFine.x) * mix(0.6, 1.25, uDaylight), skyAt(ro, rd), fog);
      if (water) fire = throughWater(fire, ro, rd, tSurface, waterFace, waterDepth, waterId);
      pc_fragColor = vec4(fire, 1.0);
      return;
    }
    bool fine = gFine.w > 0.5;

    vec4 pal = texelFetch(uPalette, ivec2(int(idAt(cell, voxel)), 0), 0);
    if (fine) pal.rgb = gFine.rgb;
    vec3 albedo = pal.rgb;
    float emission = pal.a;

    // Grao por voxel: aqui sai de graca, o voxel exato ja e conhecido.
    // Numa haste cada metade da altura e um cubo.
    float upper = gStalk.x >= 0.0 && fract(ro.y + rd.y * t) > 0.5 ? 0.37 : 0.0;
    if (fine) upper = dot(floor((worldHit - swayed - vec3(voxel) - n * 0.02) * 8.0), vec3(0.37, 0.71, 0.13));
    float grain = hash13(vec3(voxel + uBase) + 17.0 + upper);
    albedo *= 1.0 - uVoxelGrain * 0.5 + uVoxelGrain * grain;

    // Entre folhas miudas a sombra vem dos raios: a dos vizinhos cheios escureceria a planta inteira.
    float ao = fine ? 0.92 : voxelAO(voxel, n);

    // Origem das secundarias, deslocada da face para nao bater no proprio voxel.
    // No mundo parado: numa folha ou numa haste, de volta ao lugar dela.
    vec3 local = worldHit - swayed - vec3(voxel);
    bool stalk = gStalk.x >= 0.0;
    vec3 shadowOrigin = worldHit - swayed + n * 0.03;
    if (stalk) ao = mix(ao, 1.0, 0.5);

    vec3 lighting = vec3(0.0);
    // Pedra atras de agua que cai: os fios tapam quase tudo, e ela nao gasta raio de sol nem de ceu.
    bool veiled = water && texelFetch(uPalette, ivec2(int(waterId), 1), 0).a > 0.75;

    // --- Sol, com sombra tracada ---
    if (uDaylight > 0.01) {
      float ndl = max(dot(n, uSunDirection), 0.0);
      if (ndl > 0.0 && !veiled && !occluded(shadowOrigin, uSunDirection, uSunShadowLength, 96)) {
        float direct = ndl * uDaylight;
        #ifdef MESH_SHADOWS
          direct *= meshSun(worldHit + n * 0.6, uMeshShadowLocal);
        #endif
        lighting += uSunColor * direct;
      }
    }

    // --- Ceu: uma sondagem para cima diz se este ponto ve o aberto ---
    // E o que separa a caverna do exterior sem precisar de lightmap: dentro da caverna o raio
    // bate no teto e o ambiente cai para 'uMinLight', que e a escuridao de fundo da cena.
    vec3 skyDir = normalize(n + vec3(0.0, 1.6, 0.0));
    float skyVis = 0.0;
    if (veiled) {
      skyVis = 0.7;
      lighting += uAmbientColor * 0.75 * uDaylight;
    } else if (uSoftSky > 0.5) {
      // Dois raios inclinados e opostos em vez de um so para cima: debaixo de uma copa o ceu entra pelos lados; no fundo
      // de uma caverna, nao. O giro por voxel e pequeno: so desfaz a borda da penumbra.
      float turn = 0.6 + hash13(vec3(voxel + uBase) + 5.0) * 0.7;
      vec3 side = vec3(cos(turn), 0.0, sin(turn));
      vec3 low = n * 0.7 + vec3(0.0, 0.95, 0.0);
      float a = skyReach(shadowOrigin, normalize(low + side), uSkyProbeLength * 1.4);
      float b = skyReach(shadowOrigin, normalize(low - side), uSkyProbeLength * 1.4);
      // Nenhum dos dois saiu: e lugar fechado, e lugar fechado e escuro.
      float shut = max(a, b) < 0.99 ? 0.5 : 1.0;
      skyVis = (a + b) * 0.5 * shut;
      ao = mix(ao, 1.0, 0.3);
      // O sol que bate no chao em volta volta para cima, quente.
      lighting += (uAmbientColor * mix(0.05, 1.1, skyVis) + uSunColor * 0.16 * skyVis) * uDaylight;
    } else {
      skyVis = occluded(shadowOrigin, skyDir, uSkyProbeLength, 48) ? 0.0 : 1.0;
      lighting += uAmbientColor * mix(0.06, 0.9, skyVis) * uDaylight;
    }


    // --- Luzes emissivas ---
    // A lista chega ordenada da mais forte para a mais fraca (ver EmissiveLightField.refresh),
    // entao gastar o orcamento de sombra nas primeiras e gasta-lo onde se enxerga a diferenca.
    int shadowsLeft = uShadowBudget;
    vec3 glow = vec3(0.0);
    // De dia e a ceu aberto o sol apaga qualquer cristal: nem percorre a lista.
    int lightCount = uSoftSky > 0.5 && skyVis * uDaylight > 0.6 ? 0 : uLightCount;
    for (int i = 0; i < ${MAX_ACTIVE_LIGHTS}; i++) {
      if (i >= lightCount) break;

      vec4 lp = texelFetch(uLights, ivec2(i * 2, 0), 0);
      vec3 toLight = lp.xyz - vec3(uBase) - worldHit;
      float dist = length(toLight);
      float reach = lp.w;
      if (dist > reach) continue;

      vec3 ldir = toLight / max(dist, 1e-4);
      float ndl = max(dot(n, ldir), 0.0);
      if (ndl <= 0.0) continue;

      vec4 lc = texelFetch(uLights, ivec2(i * 2 + 1, 0), 0);
      float falloff = 1.0 - dist / reach;
      float atten = falloff * falloff * lc.w;
      if (atten < 0.004) continue;

      if (shadowsLeft > 0) {
        shadowsLeft--;
        // O raio para antes do centro: a luz de um lampiao solto fica DENTRO dele, que se taparia.
        if (occluded(shadowOrigin, ldir, dist - 4.0, 64)) continue;
      } else if (skyVis > 0.5) {
        // Sem raio para conferir, luz de caverna nao pode vazar para o chao la em cima.
        continue;
      }

      glow += lc.rgb * ndl * atten * uLightGain;
    }
    // Muitos cristais juntos somam sem limite; a compressao segura o branco e mantem a cor.
    if (uLightGain > 1.0) glow /= 1.0 + 0.7 * max(glow.r, max(glow.g, glow.b));
    lighting += glow;

    // Piso de luz: sem ele o fundo da caverna e preto puro e some junto com o relevo.
    lighting = max(lighting, vec3(uMinLight));

    vec3 shaded = albedo * lighting * ao;
    // O proprio voxel emissivo acende, para que o cristal tenha nucleo e nao so halo.
    // 1.25 e nao 2.2: acima de ~1.3 o nucleo satura antes do bloom e o cristal vira uma
    // mancha branca sem cor -- um aglomerado de neon ciano chegava na tela como papel.
    shaded += albedo * emission * 1.25;

    // --- Contorno de voxel ---
    // A posicao exata dentro do voxel e conhecida: nao precisa de fract do mundo nem de
    // heuristica de derivada como no caminho de malha.
    if (uVoxelEdge > 0.0 && !fine) {
      vec3 inVoxel = stalk ? fract(local * 2.0) : local;
      vec3 d = abs(inVoxel - 0.5);
      vec3 planeMask = 1.0 - abs(n);
      float edge = max(max(d.x * planeMask.x, d.y * planeMask.y), d.z * planeMask.z);
      float line = smoothstep(0.40, 0.5, edge);
      float fade = 1.0 - smoothstep(uVoxelEdgeFade * 0.35, uVoxelEdgeFade, t);
      shaded *= 1.0 - uVoxelEdge * line * fade;
    }

    vec3 color = mix(shaded, skyAt(ro, rd), fog);
    if (water) color = throughWater(color, ro, rd, tSurface, waterFace, waterDepth, waterId);
    pc_fragColor = vec4(color, 1.0);
  }
`;

/** Volta do relogio da agua corrente, em segundos: 256 celulas de ruido vezes 4. */
const FLOW_LOOP = 1024;

export interface GlobalRaymarchPassOptions {
  voxelsPerBlock: number;
  voxelGrain: number;
  voxelEdge: number;
  voxelEdgeFadeBlocks: number;
  /** Quantos raios de sombra de luz pontual cada pixel pode gastar. */
  shadowBudget?: number;
  look?: RaymarchLook;
  wind?: Wind;
}

/** Quanto de luz indireta e reflexo o raymarch traca. Cada item e um raio a mais por pixel. */
export interface RaymarchLook {
  /** Alcance da sombra do sol, em blocos. Default 6: so relevo de contato. */
  sunShadowBlocks?: number;
  /** Sonda o ceu dos dois lados, com penumbra, em vez de um raio so. Default false. */
  softSky?: boolean;
  /** Alcance do reflexo na agua, em blocos. Default 0: reflete so o ceu. */
  waterReflectionBlocks?: number;
  /** Quanto a agua absorve, relativo ao padrao. Menor e mais transparente. */
  waterDensity?: number;
  /** Forca das luzes de cristal e lampiao. Default 1. */
  lightGain?: number;
  /** As folhas (`sway: 'leaves'`) se mexem com o vento do mundo. Default true; sem vento nao custa nada. */
  leafSway?: boolean;
  /** Quem tem `bend` verga com o vento do mundo. Default true. */
  plantSway?: boolean;
}

/**
 * O mundo inteiro em um draw call.
 *
 * O objeto e um triangulo de tela cheia com `depthFunc: Always` e escrita de profundidade:
 * ele desenha primeiro, preenche o z-buffer com a profundidade real do voxel atingido, e tudo
 * que vem depois -- ceu, particulas, entidades, contorno do bloco mirado, mao do jogador --
 * testa contra ele normalmente. Pixel sem acerto faz `discard`, entao o ceu aparece por baixo
 * sem precisar de ordem especial.
 *
 * `depthTest` fica LIGADO com funcao `Always` em vez de desligado: com o teste de profundidade
 * desligado o OpenGL tambem nao escreve profundidade, e o mundo ficaria por cima de tudo.
 */
export class GlobalRaymarchPass {
  public readonly mesh: Mesh;
  public readonly material: ShaderMaterial;

  public gpuTimer: GpuTimer | null = null;

  /** Vento do mundo; parado ate alguem dar forca a ele. */
  public readonly wind: Wind;
  public leafSway: boolean;
  public plantSway: boolean;
  private readonly hasFine: boolean;
  private readonly voxelsPerBlock: number;
  private readonly palette: DataTexture;
  private readonly fine: Data3DTexture[];
  /** Canto da janela residente, em regioes do mundo. */
  private readonly windowOrigin = new Vector3();
  private meshShadow: MeshShadowUniforms | null = null;
  private readonly invViewProjection = new Matrix4();
  private readonly viewProjection = new Matrix4();

  constructor(
    private readonly brickMap: GlobalBrickMap,
    private readonly lights: EmissiveLightField,
    options: GlobalRaymarchPassOptions
  ) {
    const detail = createDetailTiles(), flame = createFlameNoise();
    this.fine = [detail.texture, flame];
    this.palette = createPaletteTexture(detail);

    const s = this.voxelsPerBlock = options.voxelsPerBlock;
    this.wind = options.wind ?? new Wind();
    this.leafSway = options.look?.leafSway ?? true;
    this.plantSway = options.look?.plantSway ?? true;
    this.hasFine = blockRegistry.getAll().some((block) => block.stalk || block.detail || block.flame);

    this.material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      depthTest: true,
      depthWrite: true,
      depthFunc: AlwaysDepth,
      transparent: false,
      uniforms: {
        uIndirection: { value: brickMap.indirection.texture },
        uAtlas: { value: brickMap.atlas.texture },
        uMasks: { value: brickMap.masks.texture },
        uRegions: { value: brickMap.regions.texture },
        uPalette: { value: this.palette },
        uDetail: { value: detail.texture },
        uFlame: { value: flame },
        uLights: { value: lights.texture },

        uBase: { value: new Vector3() },
        uCamera: { value: new Vector3() },
        uRegionMin: { value: new Vector3() },
        uRegionCount: {
          value: new Vector3(brickMap.nx / REGION, brickMap.ny / REGION, brickMap.nz / REGION)
        },
        uRegionOffset: { value: new Vector3() },
        uBrickOffset: { value: new Vector3() },
        uWindowSize: { value: new Vector3(brickMap.nx, brickMap.ny, brickMap.nz) },

        uInvViewProjection: { value: this.invViewProjection },
        uViewProjection: { value: this.viewProjection },

        uSunDirection: { value: new Vector3(0.4, 0.9, 0.2).normalize() },
        uSunColor: { value: new Color(1.0, 0.96, 0.9) },
        uSkyColor: { value: new Color(0x87ceeb) },
        uAmbientColor: { value: new Color(0.55, 0.66, 0.86) },
        uDaylight: { value: 1.0 },
        uMinLight: { value: 0.025 },

        uFogNear: { value: 96 * s },
        uFogFar: { value: 200 * s },
        uFogToSky: { value: 1 },
        uSkyDay: { value: new Color(0x87ceeb) },
        uSkyNight: { value: new Color(0x050510) },
        uSkyHorizon: { value: new Color(0xffa07a) },
        uSkySunHeight: { value: 1 },
        uVoxelGrain: { value: options.voxelGrain },
        uVoxelEdge: { value: options.voxelEdge },
        uVoxelEdgeFade: { value: options.voxelEdgeFadeBlocks * s },

        uFlowTime: { value: 0 },
        uVoxelsPerBlock: { value: s },
        uLightCount: { value: 0 },
        uShadowBudget: { value: options.shadowBudget ?? 3 },
        // Sombra de sol curta de proposito: ela existe para dar relevo de contato, nao para
        // projetar a montanha inteira. Longa, custaria o dobro do raio primario por pixel.
        uSunShadowLength: { value: (options.look?.sunShadowBlocks ?? 6) * s },
        uSkyProbeLength: { value: 5 * s },
        uMaxSteps: { value: 256 },
        uDebugSteps: { value: 0.0 },
        // Em metros: o vermelho cai a um terco em cerca de um metro de agua.
        uWaterDensity: { value: (1.3 * (options.look?.waterDensity ?? 1)) / s },
        uLightGain: { value: options.look?.lightGain ?? 1 },
        uSoftSky: { value: options.look?.softSky ? 1 : 0 },
        uSway: { value: new Vector2() },
        uLoose: { value: new Vector3() },
        uBend: { value: 0 },
        uHasFine: { value: false },
        ...this.wind.uniforms,
        uReflectLength: { value: (options.look?.waterReflectionBlocks ?? 0) * s }
      }
    });

    this.mesh = new Mesh(fullscreenTriangle(), this.material);
    this.mesh.frustumCulled = false;
    // Antes de tudo: ele e quem preenche o z-buffer do mundo.
    this.mesh.renderOrder = -1000;
    this.mesh.matrixAutoUpdate = false;

    // A matriz da camera e lida AQUI, e nao no tick do mundo, porque o raio primario sai
    // dela: um quadro de defasagem entre a camera do raymarch e a do resto da cena aparece
    // como o mundo deslizando contra as particulas e a mao do jogador a cada giro de mouse.
    // `onBeforeRender` roda imediatamente antes do draw, com a camera que vai ser usada.
    this.mesh.onBeforeRender = (_renderer, _scene, camera) => {
      this.update(camera as PerspectiveCamera);
      this.gpuTimer?.mark('gpu:raymarch');
    };
    this.mesh.onAfterRender = () => this.gpuTimer?.mark('gpu:cena');
  }

  public get windowBricksX(): number { return this.brickMap.nx; }
  public get windowBricksY(): number { return this.brickMap.ny; }
  public get windowBricksZ(): number { return this.brickMap.nz; }

  /** Faz o terreno ler a sombra de malhas soltas. Muda o shader: chame antes do primeiro quadro. */
  public receiveMeshShadows(): MeshShadowUniforms {
    const shadow: MeshShadowUniforms = {
      uMeshShadow: { value: null }, uMeshShadowMatrix: { value: new Matrix4() },
      uMeshShadowTexel: { value: 0 }, uMeshShadowOn: { value: 0 }
    };
    const { material } = this;
    Object.assign(material.uniforms, shadow, { uMeshShadowLocal: { value: new Matrix4() } });
    material.defines = { ...material.defines, MESH_SHADOWS: '' };
    material.needsUpdate = true;
    this.meshShadow = shadow;
    return shadow;
  }

  public get grainUniforms(): GrainUniforms {
    const { uVoxelGrain, uVoxelEdge, uVoxelEdgeFade } = this.material.uniforms;
    return { uVoxelGrain, uVoxelEdge, uVoxelEdgeFade };
  }

  /** A janela residente segue a camera, alinhada ao brick. */
  public setWindowOriginBrick(bx: number, by: number, bz: number): void {
    this.windowOrigin.set(Math.floor(bx / REGION), Math.floor(by / REGION), Math.floor(bz / REGION));
  }

  public update(camera: PerspectiveCamera): void {
    camera.updateMatrixWorld();
    const u = this.material.uniforms;
    u.uFlowTime.value = (performance.now() / 1000) % FLOW_LOOP;

    // A base anda em passo de regiao, para regioes e bricks relativos seguirem alinhados.
    const base = u.uBase.value as Vector3;
    const eye = (u.uCamera.value as Vector3).setFromMatrixPosition(camera.matrixWorld);
    base.copy(eye).divideScalar(REGION * BRICK).floor();
    const { nx, ny, nz } = this.brickMap;
    const mod = (a: number, n: number) => ((a % n) + n) % n;
    u.uRegionMin.value.copy(this.windowOrigin).sub(base);
    u.uRegionOffset.value.set(mod(base.x, nx / REGION), mod(base.y, ny / REGION), mod(base.z, nz / REGION));
    u.uBrickOffset.value.copy(u.uRegionOffset.value).multiplyScalar(REGION);
    base.multiplyScalar(REGION * BRICK);
    eye.sub(base);
    if (this.meshShadow) {
      const local = u.uMeshShadowLocal.value as Matrix4;
      local.makeTranslation(base.x, base.y, base.z).premultiply(this.meshShadow.uMeshShadowMatrix.value);
    }

    this.wind.prepare(base.x, base.z, this.voxelsPerBlock);
    // Com 3 m/s uma copa verga 2 cm e oscila 1 cm; numa rajada forte chega a 6 cm.
    const sway = this.leafSway && this.wind.strength > 0 ? this.voxelsPerBlock : 0;
    u.uSway.value.set(0.0065 * sway, 0.004 * sway);
    // As plantas so andam num eixo da grade, o que o vento mais segue: assim o raio olha um vizinho, e nao tres.
    const dx = Math.cos(this.wind.direction), dz = Math.sin(this.wind.direction), alongX = Math.abs(dx) >= Math.abs(dz);
    const blows = this.plantSway && this.wind.strength > 0;
    u.uLoose.value.set(alongX ? Math.sign(dx) : 0, alongX ? 0 : Math.sign(dz), blows || this.hasFine ? 1 : 0);
    u.uBend.value = blows ? 1.35 : 0;
    u.uHasFine.value = this.hasFine;

    this.viewProjection.copy(camera.matrixWorldInverse).setPosition(0, 0, 0);
    this.viewProjection.premultiply(camera.projectionMatrix);
    this.invViewProjection.copy(this.viewProjection).invert();

    this.lights.refresh(camera.position);
    u.uLightCount.value = this.lights.activeCount;
  }

  public setDebugSteps(on: boolean): void {
    this.material.uniforms.uDebugSteps.value = on ? 1.0 : 0.0;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.palette.dispose();
    for (const texture of this.fine) texture.dispose();
  }
}
