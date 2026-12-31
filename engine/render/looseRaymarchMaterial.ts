import { Color, GLSL3, Matrix3, Matrix4, ShaderMaterial, Vector3, type DepthTexture, type IUniform } from 'three';
import { SURFACE_LIGHT_GLSL, type SurfaceUniforms } from './surfaceLight';

/** O mapa de sombra das malhas soltas, que o raymarch e elas mesmas leem. */
export interface MeshShadowUniforms {
  uMeshShadow: IUniform<DepthTexture | null>;
  /** Do mundo para a textura e a profundidade do mapa. */
  uMeshShadowMatrix: IUniform<Matrix4>;
  uMeshShadowTexel: IUniform<number>;
  uMeshShadowOn: IUniform<number>;
}

/** O grao e o contorno de voxel do terreno. */
export type GrainUniforms = Record<'uVoxelGrain' | 'uVoxelEdge' | 'uVoxelEdgeFade', IUniform<number>>;

/** `meshSun(ponto, matriz)`: 1 = nenhuma malha entre o ponto e o sol. */
export const MESH_SHADOW_GLSL = /* glsl */ `
  uniform highp sampler2D uMeshShadow;
  uniform float uMeshShadowTexel;
  uniform float uMeshShadowOn;

  float meshSun(vec3 at, mat4 toMap) {
    if (uMeshShadowOn < 0.5) return 1.0;
    vec3 c = (toMap * vec4(at, 1.0)).xyz;
    vec2 edge = abs(c.xy - 0.5) * 2.0;
    float inside = 1.0 - smoothstep(0.85, 1.0, max(edge.x, edge.y));
    if (inside <= 0.0 || c.z >= 1.0) return 1.0;
    float open = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      open += step(c.z - 0.0006, texture(uMeshShadow, c.xy + vec2(x, y) * uMeshShadowTexel).x);
    }
    return mix(1.0, open / 9.0, inside);
  }
`;

const VERTEX = /* glsl */ `
  precision highp float;
  in vec4 tint;
  in vec4 look;
  out vec4 vTint;
  out vec3 vLocal;
  out vec3 vWorld;
  flat out vec3 vSide;
  flat out float vGlowing;
  /** Quanto do ceu a peca deixa ver desta face. */
  flat out float vSky;

  void main() {
    int face = int(look.z + 0.5);
    float side = (face % 2 == 0) ? -1.0 : 1.0;
    vSide = face < 2 ? vec3(side, 0.0, 0.0) : face < 4 ? vec3(0.0, side, 0.0) : vec3(0.0, 0.0, side);
    vTint = tint;
    vGlowing = look.x / 255.0;
    vSky = look.w / 255.0;
    vLocal = position;
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp float;
  layout(location = 0) out highp vec4 pc_fragColor;
  uniform float uVoxelGrain;
  uniform float uVoxelEdge;
  uniform float uVoxelEdgeFade;
  uniform mat3 uBodyTurn;
  uniform vec3 uBodyOrigin;
  uniform vec3 uBodyLight;
  uniform vec3 uBodyGlow;
  uniform mat4 uMeshShadowMatrix;
  in vec4 vTint;
  in vec3 vLocal;
  in vec3 vWorld;
  flat in vec3 vSide;
  flat in float vGlowing;
  flat in float vSky;
  ${SURFACE_LIGHT_GLSL}
  ${MESH_SHADOW_GLSL}

  float hash13(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  void main() {
    vec3 n = uBodyTurn * vSide;
    vec3 voxel = floor(vLocal - vSide * 0.01);
    vec3 albedo = vTint.rgb * (1.0 - uVoxelGrain * 0.5 + uVoxelGrain * hash13(voxel + uBodyOrigin + 17.0));

    // Uma folga ao longo da face, em voxels, para ela nao cair na propria sombra.
    float sun = uBodyLight.x * meshSun(vWorld + n * 0.9, uMeshShadowMatrix);
    // A conta do terreno com ceu suave: o ambiente nao depende da face, so do ceu que ela ve.
    float sky = uBodyLight.y * vSky;
    vec3 light = uSunColor * max(dot(n, uSunDirection), 0.0) * sun + uAmbientColor * mix(0.05, 1.1, sky) + uSunColor * 0.16 * sky;
    vec3 color = albedo * max(light * uDaylight + uBodyGlow, vec3(uMinLight)) * mix(vTint.a, 1.0, 0.3);
    color += albedo * vGlowing * 1.25;

    vec3 d = abs(vLocal - voxel - 0.5) * (1.0 - abs(vSide));
    float line = smoothstep(0.40, 0.5, max(max(d.x, d.y), d.z));
    color *= 1.0 - uVoxelEdge * line * (1.0 - smoothstep(uVoxelEdgeFade * 0.35, uVoxelEdgeFade, distance(vWorld, cameraPosition)));

    color = surfaceWater(color, vWorld, uBodyLight.z, uBodyLight.y);
    pc_fragColor = vec4(mix(color, surfaceSky(vWorld), surfaceFog(vWorld)), 1.0);
  }
`;

/** O que cada corpo muda no material comum, logo antes do seu desenho. */
export function looseBodyUniforms(): Record<string, IUniform> {
  return {
    uBodyTurn: { value: new Matrix3() }, uBodyOrigin: { value: new Vector3() },
    uBodyLight: { value: new Vector3(1, 1, -1e9) }, uBodyGlow: { value: new Color(0, 0, 0) }
  };
}

/** Voxels soltos com a mesma conta de cor do terreno em raymarch. */
export function createLooseRaymarchMaterial(surface: SurfaceUniforms, grain: GrainUniforms, shadow: MeshShadowUniforms): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { ...surface, ...grain, ...shadow, ...looseBodyUniforms() }
  });
}
