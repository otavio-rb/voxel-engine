import { Color, Matrix4, ShaderMaterial, Vector2, Vector3 } from 'three';
import { looseBodyUniforms } from '../render/looseRaymarchMaterial';

/** Abre os vertices de `PackedGeometry`. */
const PACKED_VERTEX_GLSL = /* glsl */ `
  attribute vec4 tint;
  attribute vec4 shade;
  varying vec3 vNormal;
  varying vec3 vColor;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vAo;
  varying vec2 vLight;

  void unpackVertex() {
    // Na ordem de blockSides: -X, +X, -Y, +Y, -Z, +Z.
    int code = int(shade.w * 255.0 + 0.5);
    int face = code % 6;
    float side = (face % 2 == 0) ? -1.0 : 1.0;
    vNormal = face < 2 ? vec3(side, 0.0, 0.0) : face < 4 ? vec3(0.0, side, 0.0) : vec3(0.0, 0.0, side);
    vColor = tint.rgb;
    vAo = tint.a;
    vLight = shade.xy;
    vUv = vec2(shade.z, float(code / 6));
    vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
  }`;

/** O mesmo, para voxels soltos: a face gira com o corpo, e a luz propagada e uma so para ele inteiro. */
const LOOSE_VERTEX_GLSL = /* glsl */ `
  attribute vec4 tint;
  attribute vec4 look;
  uniform mat3 uBodyTurn;
  uniform vec3 uBodyLight;
  varying vec3 vNormal;
  varying vec3 vSide;
  varying vec3 vLocal;
  varying vec3 vColor;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vAo;
  varying vec2 vLight;

  void main() {
    int face = int(look.z + 0.5);
    float side = (face % 2 == 0) ? -1.0 : 1.0;
    vSide = face < 2 ? vec3(side, 0.0, 0.0) : face < 4 ? vec3(0.0, side, 0.0) : vec3(0.0, 0.0, side);
    vNormal = uBodyTurn * vSide;
    vLocal = position;
    vColor = tint.rgb;
    vAo = tint.a;
    vLight = uBodyLight.xy;
    vUv = vec2(look.x / 255.0, look.y);
    vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
  }`;

/**
 * GLSL shared by the chunk materials.
 *
 * O lightmap continua sendo o do Minecraft (um canal de ceu e um de bloco, propagados pelo
 * `LightEngine`), mas quem decide a *cor* da luz aqui e o ceu: `uSunColor` e
 * `uAmbientColor` vem do `Sky` a cada quadro, entao a mesma parede fica dourada no poente,
 * azul-acinzentada no crepusculo e quase monocromatica a noite, sem nenhuma logica por
 * bioma. E a diferenca entre "terreno iluminado" e "terreno sob um ceu".
 *
 * Em cima disso ha um modelo especular GGX: a luz direta ganha um lobo de reflexao com
 * rugosidade por material, o que da a pedra um brilho largo, ao metal um brilho cravado e
 * a chuva (via `uWetness`) o verniz escuro e refletivo que e metade do efeito "shaderpack".
 */
const VOXEL_SHADING_GLSL = /* glsl */ `
  uniform vec3 uSkyColor;
  uniform vec3 uSunColor;
  uniform vec3 uAmbientColor;
  uniform vec3 uSunDirection;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uDaylight;
  uniform float uMinLight;
  uniform vec3 uBlockLightColor;
  uniform float uWetness;
  varying vec2 vLight;

  uniform float uVoxelGrain;
  uniform float uVoxelEdge;
  uniform float uVoxelEdgeFade;

  float voxelHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float luminance3(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

  float voxelEdge(vec3 p, vec3 n, float dist) {
    vec3 f = abs(fract(p) - 0.5);
    vec3 planeMask = 1.0 - abs(n);
    float d = max(max(f.x * planeMask.x, f.y * planeMask.y), f.z * planeMask.z);
    float line = smoothstep(0.40, 0.5, d);
    float fade = 1.0 - smoothstep(uVoxelEdgeFade * 0.35, uVoxelEdgeFade, dist);
    return line * fade;
  }

  /** Base ortonormal da face. Em voxels toda face e alinhada ao eixo, entao e exata. */
  void voxelTangents(vec3 n, out vec3 tangent, out vec3 bitangent) {
    vec3 up = abs(n.y) > 0.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    bitangent = normalize(cross(n, up));
    tangent = normalize(cross(bitangent, n));
  }

  /**
   * Perturba a normal pelo gradiente do mesmo hash que desenha o grao da superficie.
   * Sem isso o grao e só uma variacao de albedo, que o olho le como sujeira; com a normal
   * perturbada ele passa a reagir a direcao do sol, e a superficie ganha relevo de fato.
   */
  vec3 voxelBumpNormal(vec3 p, vec3 n, float strength) {
    if (strength <= 0.0) return n;
    vec3 t, b;
    voxelTangents(n, t, b);
    const float scale = 16.0;
    float h0 = voxelHash(floor(p * scale));
    float ht = voxelHash(floor((p + t / scale) * scale));
    float hb = voxelHash(floor((p + b / scale) * scale));
    return normalize(n - (t * (ht - h0) + b * (hb - h0)) * strength);
  }

  // ── Especular GGX ──────────────────────────────────────────────────────────
  float ggxDistribution(float NdotH, float roughness) {
    float a = roughness * roughness;
    float a2 = a * a;
    float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
    return a2 / max(3.14159265 * d * d, 1e-6);
  }

  float ggxGeometry(float NdotV, float NdotL, float roughness) {
    float k = (roughness + 1.0);
    k = k * k * 0.125;
    float gv = NdotV / (NdotV * (1.0 - k) + k);
    float gl = NdotL / (NdotL * (1.0 - k) + k);
    return gv * gl;
  }

  float fresnelSchlick(float cosTheta, float f0) {
    return f0 + (1.0 - f0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  }

  /** Reflexo especular da luz direta. visibility e o quanto a face ve o ceu. */
  vec3 voxelSpecular(vec3 normal, vec3 viewDir, float roughness, float f0, float visibility) {
    vec3 L = normalize(uSunDirection);
    float NdotL = dot(normal, L);
    if (NdotL <= 0.0 || visibility <= 0.001) return vec3(0.0);

    vec3 H = normalize(L + viewDir);
    float NdotV = max(dot(normal, viewDir), 1e-3);
    float NdotH = max(dot(normal, H), 0.0);
    float D = ggxDistribution(NdotH, max(roughness, 0.03));
    float G = ggxGeometry(NdotV, NdotL, max(roughness, 0.03));
    float F = fresnelSchlick(max(dot(H, viewDir), 0.0), f0);
    float spec = (D * G * F) / (4.0 * NdotV);
    // O sol baixo no horizonte nao deve cravar um ponto de luz em todas as faces.
    float sunUp = smoothstep(-0.08, 0.18, L.y);
    return uSunColor * spec * visibility * uDaylight * sunUp;
  }

  /**
   * Rampa da luz de bloco. Uma tocha nao e um branco escurecido: o nucleo e ambar quase
   * branco e a borda do alcance cai para vermelho profundo, porque a fonte e uma chama.
   * Essa troca de matiz ao longo da queda e o que faz uma caverna iluminada parecer quente.
   */
  vec3 blockLightRamp(float intensity) {
    float i = clamp(intensity, 0.0, 1.0);
    vec3 ember = vec3(0.95, 0.26, 0.06);
    vec3 core = uBlockLightColor;
    float falloff = i * i * (3.0 - 2.0 * i);
    return mix(ember, core, pow(i, 0.55)) * falloff;
  }

  /** Cor da luz difusa do ceu: azul do zenite de dia, quase neutra e escura de noite. */
  vec3 skyAmbientColor() {
    vec3 night = vec3(0.09, 0.12, 0.22);
    return mix(night, max(uAmbientColor, vec3(0.02)), clamp(uDaylight * 1.25, 0.0, 1.0));
  }

  // ── Sombra direcional ──────────────────────────────────────────────────────
  uniform sampler2D uShadowMap;
  uniform mat4 uShadowMatrix;
  uniform vec2 uShadowTexel;
  uniform float uShadowStrength;
  uniform float uShadowNormalBias;
  uniform float uShadowRadius;
  uniform float uShadowSoftness;
  uniform float uShadowDepthRange;

  /**
   * Amostra i de uma espiral de angulo dourado. A espiral e FIXA, nao girada por pixel:
   * girar distribui melhor, mas troca a borda em degraus por granulado — e granulado e
   * exatamente o que nao se quer aqui.
   */
  vec2 shadowTap(int i, int count, float radius) {
    float fi = (float(i) + 0.5) / float(count);
    float angle = fi * 6.2831853 * 3.0;
    return vec2(cos(angle), sin(angle)) * sqrt(fi) * radius;
  }

  /**
   * 1 = recebe sol, 0 = totalmente na sombra de outra geometria.
   *
   * O deslocamento e feito ao longo da normal da face, nao na profundidade: as faces de
   * um voxel sao planos alinhados ao eixo, e um bias de profundidade nelas desgruda a
   * sombra da base do objeto (peter-panning). Empurrar o ponto de amostragem para fora
   * da face resolve o acne sem mover a sombra de lugar.
   */
  float shadowFactor(vec3 worldPos, vec3 faceNormal) {
    if (uShadowStrength <= 0.001) return 1.0;

    float texelWorld = (2.0 * uShadowRadius) * uShadowTexel.x;
    vec3 biased = worldPos + faceNormal * texelWorld * uShadowNormalBias;
    vec4 lightSpace = uShadowMatrix * vec4(biased, 1.0);
    if (lightSpace.w <= 0.0) return 1.0;
    vec3 coord = lightSpace.xyz / lightSpace.w;
    // Fora do volume do mapa nao ha informacao: assumir "iluminado" e o unico palpite
    // que nao escurece metade do mundo alem do alcance da sombra.
    if (coord.z > 1.0 || coord.x < 0.0 || coord.x > 1.0 || coord.y < 0.0 || coord.y > 1.0) {
      return 1.0;
    }

    // ── PCSS com transicoes continuas sem popping ─────────────────────────────
    float bias = 0.0006;
    float searchRadius = 4.5;
    float blockerDepth = 0.0;
    float blockerWeight = 0.0;
    for (int i = 0; i < 12; i++) {
      vec2 offset = shadowTap(i, 12, searchRadius) * uShadowTexel;
      float mapDepth = texture2D(uShadowMap, coord.xy + offset).x;
      float diff = (coord.z - bias) - mapDepth;
      if (diff > 0.0) {
        float w = clamp(diff * 4000.0, 0.0, 1.0);
        blockerDepth += mapDepth * w;
        blockerWeight += w;
      }
    }
    // Nenhum oclusor na vizinhanca: o pixel ve o sol
    if (blockerWeight < 0.001) return 1.0;
    blockerDepth /= blockerWeight;

    // A diferenca de profundidade normalizada vira distancia em unidades de cena, e dai
    // em texels — e assim a penumbra fica em blocos, independente da resolucao do mapa.
    float gapWorld = max(0.0, (coord.z - blockerDepth) * uShadowDepthRange);
    float penumbra = clamp(gapWorld * uShadowSoftness / max(texelWorld, 1e-5), 1.0, 10.0);

    float visible = 0.0;
    for (int i = 0; i < 16; i++) {
      vec2 offset = shadowTap(i, 16, penumbra) * uShadowTexel;
      float mapDepth = texture2D(uShadowMap, coord.xy + offset).x;
      float depthDelta = mapDepth - (coord.z - bias);
      // Rampa suave de profundidade elimina o degrau de 1-bit e o flickering de texel
      visible += clamp(depthDelta * 4000.0 + 0.5, 0.0, 1.0);
    }
    visible /= 16.0;

    // Transicao suave na borda da deteccao de oclusores para evitar popping binario
    float blockerFade = smoothstep(0.0, 1.5, blockerWeight);
    visible = mix(1.0, visible, blockerFade);

    // Desvanece na borda do mapa, senao o limite do volume desenha uma linha reta no chao.
    vec2 edge = abs(coord.xy - 0.5) * 2.0;
    float fade = 1.0 - smoothstep(0.82, 1.0, max(edge.x, edge.y));
    return mix(1.0, mix(1.0, visible, uShadowStrength), fade);
  }

  /**
   * O parametro shadow multiplica APENAS a componente direta. A luz difusa do ceu chega de toda a
   * cupula e nao e bloqueada pelo mesmo obstaculo, entao escurecer ela junto produziria
   * sombras pretas em vez do azul que uma sombra ao ar livre realmente tem.
   */
  vec3 voxelLight(vec3 normal, float sunDiffuse, float shadow) {
    float sky = vLight.x * uDaylight;
    float blk = vLight.y;

    float skyB = pow(sky, 1.35);
    float blkB = pow(blk, 1.45);

    // Directional face shading: top face is bright, bottom shaded, sides contrasty
    #ifdef LOOSE_BODY
      // Os mesmos valores nos seis eixos, sem salto entre eles: o corpo gira.
      vec3 weight = normal * normal;
      float face = weight.x * 0.72 + weight.y * (normal.y > 0.0 ? 1.0 : 0.52) + weight.z * 0.86;
    #else
      float face = normal.y > 0.5 ? 1.0 : (normal.y < -0.5 ? 0.52 : (abs(normal.x) > 0.5 ? 0.72 : 0.86));
    #endif

    // Separa a luz do ceu em difusa (de toda a cupula) e direta (do disco do sol). A
    // difusa e a que sobra na sombra, e e azulada; a direta e colorida pelo poente.
    vec3 ambient = skyAmbientColor() * (0.42 + 0.24 * face);
    vec3 direct = max(uSunColor, vec3(0.02)) * (0.62 + 0.48 * sunDiffuse) * face * shadow;
    vec3 skyLight = skyB * mix(ambient, direct, uDaylight * (0.35 + 0.5 * sunDiffuse));

    vec3 blockLight = blockLightRamp(blkB) * (0.75 + 0.45 * face) * 1.25;

    // max em vez de soma: os dois canais do lightmap descrevem a MESMA energia vista por
    // duas fontes, e somar estoura o interior de uma casa iluminada em pleno dia.
    vec3 light = max(skyLight, blockLight);
    return max(light, vec3(uMinLight * face));
  }

  vec3 voxelLight(vec3 normal, float sunDiffuse) {
    return voxelLight(normal, sunDiffuse, 1.0);
  }

  vec3 voxelLight(vec3 normal, vec3 worldPos, float aoMultiplier) {
    float NdotL = max(dot(normal, normalize(uSunDirection)), 0.0);
    return voxelLight(normal, NdotL, shadowFactor(worldPos, normal)) * aoMultiplier;
  }

  /**
   * Nevoa de distancia com perspectiva aerea: cristalina ate uFogNear, e depois cresce
   * com a distancia enquanto acende na direcao do sol. O expoente alto do termo de
   * espalhamento concentra o brilho perto do disco solar, que e o que produz o horizonte
   * dourado em vez de um veu uniforme por toda a borda do mundo.
   */
  vec3 applyFog(vec3 color, vec3 worldPos) {
    vec3 toFrag = worldPos - cameraPosition;
    float dist = length(toFrag);

    // Completely clear up to uFogNear - ZERO fog near the player
    float t = smoothstep(uFogNear, uFogFar, dist);
    if (t <= 0.001) return color;
    // Curva exponencial sobre a rampa: a transicao para o horizonte fica sem a "parede"
    // visivel que um smoothstep puro deixa no limite de renderizacao.
    float fog = 1.0 - exp(-3.0 * t * t);

    vec3 rayDir = toFrag / max(dist, 1e-3);
    float cosSun = max(dot(rayDir, normalize(uSunDirection)), 0.0);
    float sunScatter = (pow(cosSun, 8.0) * 0.55 + pow(cosSun, 2.0) * 0.18) * uDaylight;

    vec3 glow = mix(vec3(1.0, 0.86, 0.66), max(uSunColor, vec3(0.05)), 0.55);
    vec3 fogColor = mix(uSkyColor, glow, clamp(sunScatter, 0.0, 0.8));
    // O ar olhado para baixo e mais denso e mais escuro que o olhado para o zenite.
    fogColor *= mix(0.82, 1.06, clamp(rayDir.y * 0.5 + 0.5, 0.0, 1.0));

    return mix(color, fogColor, fog);
  }`;

export interface TerrainMaterialOptions {
  voxelsPerBlock: number;
  voxelGrain: number;
  voxelEdge: number;
  voxelEdgeFadeBlocks: number;
}

/** Os dois materiais que toda malha de chunk usa: terreno opaco e agua (que tambem e a lava). */
export function createTerrainMaterials(options: TerrainMaterialOptions): [opaque: ShaderMaterial, water: ShaderMaterial] {
  const opaque = new ShaderMaterial({
    uniforms: {
      uTime:           { value: 0 },
      uSkyColor:       { value: new Color(0x87CEEB) },
      uSunDirection:   { value: new Vector3(1, 1, 1).normalize() },
      uShadersEnabled: { value: 1.0 },
      uFogNear:        { value: 128.0 * options.voxelsPerBlock },
      uFogFar:         { value: 256.0 * options.voxelsPerBlock },
      uDaylight:       { value: 1.0 },
      uMinLight:       { value: 0.03 },
      uBlockLightColor: { value: new Color(1.0, 0.85, 0.65) },
      uSunColor:       { value: new Color(1.0, 0.96, 0.9) },
      uAmbientColor:   { value: new Color(0.55, 0.66, 0.86) },
      uWetness:        { value: 0.0 },
      uShadowMap:      { value: null },
      uShadowMatrix:   { value: new Matrix4() },
      uShadowTexel:    { value: new Vector2(1 / 2048, 1 / 2048) },
      uShadowStrength: { value: 0.0 },
      uShadowNormalBias: { value: 1.6 },
      uShadowRadius:   { value: 96.0 * options.voxelsPerBlock },
      uShadowSoftness: { value: 0.06 },
      uShadowDepthRange: { value: 384.0 * options.voxelsPerBlock },
      uVoxelGrain:     { value: options.voxelGrain },
      uVoxelEdge:      { value: options.voxelEdge },
      uVoxelEdgeFade:  { value: options.voxelEdgeFadeBlocks * options.voxelsPerBlock },
    },
    vertexShader: `
      ${PACKED_VERTEX_GLSL}
      void main() {
        unpackVertex();

        gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uShadersEnabled;
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vAo;
      #ifdef LOOSE_BODY
        uniform mat3 uBodyTurn;
        uniform vec3 uBodyOrigin;
        varying vec3 vSide;
        varying vec3 vLocal;
      #endif
      ${VOXEL_SHADING_GLSL}

      void main() {
        float aoMultiplier = 0.2 + 0.8 * vAo;
        float emissive = vUv.x;

        if (uShadersEnabled < 0.5) {
          vec3 lit = vColor * aoMultiplier * voxelLight(vec3(0.0, 1.0, 0.0), 0.0);
          if (emissive > 0.05) {
            lit = max(lit, vColor * (1.1 + 0.45 * emissive));
          }
          gl_FragColor = vec4(applyFog(lit, vWorldPos), 1.0);
          return;
        }

        // Textura procedural: 16x16 texels por face e variação leve por bloco (sem texturas)
        #ifdef LOOSE_BODY
          // Nos eixos do corpo, e a partir de onde ele se soltou: o grao de cada voxel vai com ele.
          vec3 inside = vLocal + uBodyOrigin - vSide * 0.001;
        #else
          vec3 inside = vWorldPos - vNormal * 0.001;
        #endif
        float texel = voxelHash(floor(inside * 16.0));
        float block = voxelHash(floor(inside) + 17.0);
        // Centrado em 1.0: com uVoxelGrain 0.06 isso e exatamente (0.97 + 0.06 * block).
        vec3 albedo = vColor * (0.93 + 0.1 * texel) * (1.0 - uVoxelGrain * 0.5 + uVoxelGrain * block);

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        // O relevo do grao desaparece com a distancia: de longe um texel e sub-pixel, e
        // manter a perturbacao ali so produziria cintilacao entre quadros.
        float detail = 1.0 - smoothstep(uVoxelEdgeFade * 0.25, uVoxelEdgeFade, length(vWorldPos - cameraPosition));
        #ifdef LOOSE_BODY
          vec3 normal = uBodyTurn * voxelBumpNormal(inside, vSide, 0.35 * detail);
        #else
          vec3 normal = voxelBumpNormal(inside, vNormal, 0.35 * detail);
        #endif

        // ── Propriedades de material (via surfaceType em vUv.y) ─────────────────
        int surfaceType = int(vUv.y + 0.5);
        float isFoliage = (surfaceType == 2) ? 1.0 : 0.0;
        float isStone = (surfaceType == 1) ? 1.0 : 0.0;
        float roughness = mix(0.82, 0.55, isStone);
        roughness = mix(roughness, 0.95, isFoliage);
        float f0 = mix(0.035, 0.05, isStone);

        // Chuva: a agua preenche a microestrutura. A superficie escurece (a luz entra e
        // nao volta), fica lisa e ganha Fresnel — o verniz molhado. So nas faces que
        // veem o ceu e que recebem chuva, por isso o peso pela normal e pela luz de ceu.
        float wet = uWetness * clamp(normal.y, 0.0, 1.0) * clamp(vLight.x * 1.4, 0.0, 1.0);
        albedo *= mix(1.0, 0.68, wet);
        roughness = mix(roughness, 0.12, wet);
        f0 = mix(f0, 0.15, wet);

        // A sombra usa a normal GEOMETRICA, nao a perturbada pelo relevo: a bumped
        // pode apontar para dentro da face e empurrar a amostra para o lado errado.
        float shadow = shadowFactor(vWorldPos, vNormal);

        float diffuse = max(dot(normal, normalize(uSunDirection)), 0.0);
        vec3 lighting = albedo * voxelLight(normal, diffuse, shadow) * aoMultiplier * 1.1;

        // ── Luz direta especular ────────────────────────────────────────────────
        // O especular tambem e luz direta: um reflexo de sol numa face na sombra de
        // outro bloco nao existe.
        float skyAccess = clamp(vLight.x * 1.25, 0.0, 1.0) * aoMultiplier;
        lighting += voxelSpecular(normal, viewDir, roughness, f0, skyAccess * shadow);

        // Reflexo do ceu nas pocas: num angulo rasante a face molhada vira espelho.
        if (wet > 0.01) {
          float fres = fresnelSchlick(max(dot(normal, viewDir), 0.0), 0.04);
          vec3 skyReflection = mix(skyAmbientColor(), uSkyColor, 0.6) * skyAccess;
          lighting = mix(lighting, lighting + skyReflection * 0.9, fres * wet);
        }

        // Translucidez de folhagem: olhando contra o sol, a luz atravessa a folha. E o
        // que faz uma arvore acender nas bordas no contraluz em vez de virar silhueta.
        if (isFoliage > 0.5) {
          float through = pow(max(dot(viewDir, -normalize(uSunDirection)), 0.0), 3.0);
          vec3 transmit = albedo * max(uSunColor, vec3(0.05)) * through * uDaylight
                        * clamp(vLight.x, 0.0, 1.0) * mix(1.0, shadow, 0.6);
          lighting += transmit * 0.85;
        }

        if (uVoxelEdge > 0.0) {
          #ifdef LOOSE_BODY
            lighting *= 1.0 - uVoxelEdge * voxelEdge(inside, vSide, length(vWorldPos - cameraPosition));
          #else
            lighting *= 1.0 - uVoxelEdge * voxelEdge(inside, vNormal, length(inside - cameraPosition));
          #endif
        }

        // Magma emissive heat (surfaceType == 3: magma)
        if (surfaceType == 3) {
          float heatGlow = 0.45 + 0.25 * sin(uTime * 3.0 + vWorldPos.x * 2.0 + vWorldPos.y * 2.0 + vWorldPos.z * 2.0);
          lighting = max(lighting, albedo * (1.1 + heatGlow));
        }

        // Autoiluminação / Emissão bioluminescente (cogumelos, flores, bagas, cristais, chapéus gigantes)
        if (emissive > 0.05) {
          float glowPulse = 1.0 + 0.08 * sin(uTime * 2.6 + vWorldPos.x * 2.5 + vWorldPos.y * 2.5 + vWorldPos.z * 2.5);
          vec3 selfGlow = albedo * (1.15 + 0.5 * emissive) * glowPulse;
          lighting = max(lighting, selfGlow);
        }

        gl_FragColor = vec4(applyFog(lighting, vWorldPos), 1.0);
      }
    `,
  });

  const water = new ShaderMaterial({
    uniforms: {
      uTime:           { value: 0 },
      uSkyColor:       { value: new Color(0x87CEEB) },
      uSunDirection:   { value: new Vector3(1, 1, 1).normalize() },
      uShadersEnabled: { value: 1.0 },
      uFogNear:        { value: 128.0 * options.voxelsPerBlock },
      uFogFar:         { value: 256.0 * options.voxelsPerBlock },
      uDaylight:       { value: 1.0 },
      uMinLight:       { value: 0.03 },
      uBlockLightColor: { value: new Color(1.0, 0.85, 0.65) },
      uSunColor:       { value: new Color(1.0, 0.96, 0.9) },
      uAmbientColor:   { value: new Color(0.55, 0.66, 0.86) },
      uWetness:        { value: 0.0 },
      uShadowMap:      { value: null },
      uShadowMatrix:   { value: new Matrix4() },
      uShadowTexel:    { value: new Vector2(1 / 2048, 1 / 2048) },
      uShadowStrength: { value: 0.0 },
      uShadowNormalBias: { value: 1.6 },
      uShadowRadius:   { value: 96.0 * options.voxelsPerBlock },
      uShadowSoftness: { value: 0.06 },
      uShadowDepthRange: { value: 384.0 * options.voxelsPerBlock },
      uVoxelGrain:     { value: options.voxelGrain },
      uVoxelEdge:      { value: options.voxelEdge },
      uVoxelEdgeFade:  { value: options.voxelEdgeFadeBlocks * options.voxelsPerBlock },
      uStormChoppiness: { value: 0.0 },
    },
    vertexShader: `
      ${PACKED_VERTEX_GLSL}
      uniform float uTime;
      uniform float uStormChoppiness;

      void main() {
        unpackVertex();
        
        // Use world coordinates so waves align across chunk borders (surfaceType 5 = lava)
        bool isLava = (int(vUv.y + 0.5) == 5);
        float waveSpeed = isLava ? 0.8 : (1.6 + uStormChoppiness * 2.2);
        float waveAmp = isLava ? 0.03 : (0.045 + uStormChoppiness * 0.16);
        float wave = sin(uTime * waveSpeed + vWorldPos.x * 0.5) + cos(uTime * (waveSpeed * 0.75) + vWorldPos.z * 0.5);
        vWorldPos.y += wave * waveAmp;
        
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorldPos, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uShadersEnabled;
      uniform float uStormChoppiness;
      varying vec3 vNormal;
      varying vec3 vColor;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      ${VOXEL_SHADING_GLSL}

      // Normal da superfície a partir de uma soma de ondas direcionais (derivadas analíticas)
      // detail: 1 up close, fading with distance so fine ripples don't alias into speckle
      vec3 waveNormal(vec2 p, float t, float detail) {
        vec2 grad = vec2(0.0);
        vec2 d1 = vec2(0.8, 0.6);  float w1 = dot(p, d1) * 1.7 + t * 1.9;
        vec2 d2 = vec2(-0.5, 0.87); float w2 = dot(p, d2) * 2.9 + t * 2.6;
        vec2 d3 = vec2(0.28, -0.96); float w3 = dot(p, d3) * 5.3 + t * 3.4;
        vec2 d4 = vec2(-0.93, -0.37); float w4 = dot(p, d4) * 9.1 + t * 4.7;
        grad += d1 * cos(w1) * 1.7 * 0.05;
        grad += d2 * cos(w2) * 2.9 * 0.03;
        grad += d3 * cos(w3) * 5.3 * 0.014 * detail;
        grad += d4 * cos(w4) * 9.1 * 0.007 * detail * detail;
        return normalize(vec3(-grad.x * (0.4 + 0.6 * detail), 1.0, -grad.y * (0.4 + 0.6 * detail)));
      }

      void main() {
        bool isLava = (int(vUv.y + 0.5) == 5);
        if (isLava) {
          float pulse = sin(uTime * 2.5 + vWorldPos.x * 1.5 + vWorldPos.z * 1.5) * 0.5 + 0.5;
          float slow = cos(uTime * 1.2 - vWorldPos.x * 0.8 + vWorldPos.z * 0.8) * 0.5 + 0.5;
          float crust = voxelHash(floor(vWorldPos * 8.0 + vec3(0.0, 0.0, floor(uTime * 0.5))));
          vec3 coreHeat = vec3(1.0, 0.75, 0.1);
          vec3 darkCrust = vec3(0.85, 0.15, 0.02);
          vec3 lavaBase = mix(darkCrust, coreHeat, pulse * 0.4 + slow * 0.3) * (0.9 + 0.15 * crust);
          vec3 foggedLava = applyFog(lavaBase, vWorldPos);
          gl_FragColor = vec4(mix(lavaBase, foggedLava, 0.8), 1.0);
          return;
        }

        vec3 light = voxelLight(vNormal, 0.0);
        vec3 base = mix(vColor, vec3(0.02, 0.32, 0.62), 0.35);
        if (uShadersEnabled < 0.5) {
          gl_FragColor = vec4(applyFog(base * light * 1.1, vWorldPos), 0.7);
          return;
        }

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        bool top = vNormal.y > 0.5;
        float detail = clamp(1.0 - length(cameraPosition - vWorldPos) / 48.0, 0.0, 1.0);
        vec3 n = top ? waveNormal(vWorldPos.xz, uTime, detail) : vNormal;
        // Visto de baixo (câmera submersa), a superfície vira para o observador
        if (dot(n, viewDir) < 0.0) n = -n;

        // Fresnel (Schlick): transparente olhando para baixo, espelho de céu no ângulo rasante
        float cosTheta = clamp(dot(n, viewDir), 0.0, 1.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0);

        // Absorcao: a agua come o vermelho primeiro, entao o volume fica turquesa, e o
        // tom muda com a profundidade aparente (o quanto do angulo olha para dentro).
        float depthView = mix(1.0, 0.35, cosTheta);
        vec3 absorbed = base * exp(-vec3(0.62, 0.16, 0.08) * depthView * 2.2);
        vec3 deep = absorbed * light * 1.05;

        // Reflexo do ceu com gradiente: o zenite e mais claro e mais azul que o horizonte,
        // entao a crista e a encosta de cada onda refletem cores diferentes.
        vec3 horizonSky = mix(uSkyColor, skyAmbientColor(), 0.45);
        vec3 zenithSky = mix(skyAmbientColor(), uSkyColor, 0.25) * 1.2;
        vec3 skyLight = mix(horizonSky, zenithSky, clamp(n.y, 0.0, 1.0)) * (0.35 + 0.65 * vLight.x);
        vec3 col = mix(deep, skyLight, fresnel * 0.9);

        // Especular GGX em duas rugosidades: o lobo estreito e o reflexo do disco solar,
        // o largo e o brilho que a agitacao das ondas espalha em volta dele.
        float skyAccess = clamp(vLight.x * 1.2, 0.0, 1.0) * shadowFactor(vWorldPos, vec3(0.0, 1.0, 0.0));
        vec3 spec = voxelSpecular(n, viewDir, 0.045, 0.02, skyAccess) * 1.6
                  + voxelSpecular(n, viewDir, 0.22, 0.02, skyAccess) * 0.5;
        col += spec;

        // Espuma na crista: onde a inclinacao da onda e maior a agua arrasta ar.
        if (top) {
          float slope = 1.0 - clamp(n.y, 0.0, 1.0);
          float foam = smoothstep(0.035, 0.11, slope * (0.35 + uStormChoppiness)) * detail;
          float speckle = voxelHash(floor(vWorldPos * 6.0 + vec3(uTime * 1.3, 0.0, uTime * 0.7)));
          col = mix(col, vec3(0.92, 0.96, 1.0) * light, foam * (0.35 + 0.4 * speckle) * uStormChoppiness);
        }

        float alpha = mix(0.62, 0.95, fresnel) + clamp(luminance3(spec), 0.0, 1.0) * 0.25;
        gl_FragColor = vec4(applyFog(col, vWorldPos), clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
  });

  return [opaque, water];
}

/** Voxels soltos com a cor, a luz e a sombra das malhas de chunk. Divide os uniforms com `opaque`. */
export function createLooseMeshMaterial(opaque: ShaderMaterial): ShaderMaterial {
  return new ShaderMaterial({
    defines: { LOOSE_BODY: '' },
    uniforms: { ...opaque.uniforms, ...looseBodyUniforms() },
    vertexShader: LOOSE_VERTEX_GLSL,
    fragmentShader: opaque.fragmentShader
  });
}
