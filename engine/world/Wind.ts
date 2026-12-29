import { Vector4 } from 'three';

/** O vento de um mundo. Tudo em metros, segundos e m/s, seja qual for o tamanho do voxel. */
export interface WindOptions {
  /** Para onde ele sopra, em radianos: 0 e +X, `Math.PI / 2` e +Z. Default 0,6. */
  direction?: number;
  /** Velocidade media. Default 0: sem vento. 3 e uma brisa; 8 verga a grama. */
  strength?: number;
  /** De 0 (constante) a 1 (rajadas que dobram a velocidade, com calmaria entre elas). Default 0,6. */
  gusts?: number;
}

export interface WindVector { x: number; z: number }

/** Largura de uma rajada e das ondas pequenas dentro dela, em metros. */
const SIZES = [11, 2.7] as const;
/** Quanto cada uma anda mais rapido que o vento medio: a onda corre por cima da grama. */
const PACES = [1.5, 2.3] as const;
const SALT = { gust: 11, ripple: 23, turn: 37 };

/** Valor de 0 a 1 de um canto da grade. So inteiros de 32 bits, para o shader chegar ao mesmo. */
function corner(x: number, z: number, salt: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1) ^ Math.imul(salt, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 8) / 16777215;
}

function noise(x: number, z: number, salt: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = corner(ix, iz, salt), b = corner(ix + 1, iz, salt), c = corner(ix, iz + 1, salt), d = corner(ix + 1, iz + 1, salt);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}

/**
 * Campo de vento: uma funcao pura do lugar e da hora, sem estado por ponto.
 *
 * E ruido de duas larguras que ANDA na direcao do vento, por isso a rajada se ve chegar e passar.
 * A mesma conta existe em TypeScript (`at`: som, particulas, plantas) e em GLSL (`WIND_GLSL`), e da
 * o mesmo resultado nos dois.
 */
export class Wind {
  public direction = 0.6;
  public strength = 0;
  public gusts = 0.6;
  /** Relogio do mundo, em segundos: a hora que o desenho usa. */
  public time = 0;

  /** Quanto cada largura ja andou alem de `velocidade * tempo`. Ver `set`. */
  private readonly drift = [{ x: 0, z: 0 }, { x: 0, z: 0 }];

  public readonly uniforms = {
    /** Direcao (x, z), velocidade media e rajadas. */
    uWind: { value: new Vector4(1, 0, 0, 0) },
    uWindTime: { value: 0 },
    /** Celula da grade em que esta a origem do shader: rajada em xy, onda pequena em zw. */
    uWindCell: { value: new Vector4() },
    /** O resto dela dentro da celula. */
    uWindFrac: { value: new Vector4() },
    /** Voxels para celulas, em cada largura. */
    uWindScale: { value: new Vector4(1, 1, 0, 0) }
  };

  constructor(options: WindOptions = {}) {
    this.set(options);
  }

  /** Muda o vento sem dar salto: a rajada que esta no meio do caminho continua dali. */
  public set(options: WindOptions, time = this.time): void {
    const speed = (i: number) => {
      const v = this.strength * PACES[i];
      return { x: Math.cos(this.direction) * v, z: Math.sin(this.direction) * v };
    };
    const before = [speed(0), speed(1)];
    this.direction = options.direction ?? this.direction;
    this.strength = Math.max(0, options.strength ?? this.strength);
    this.gusts = Math.min(1, Math.max(0, options.gusts ?? this.gusts));
    this.drift.forEach((d, i) => {
      const now = speed(i);
      d.x += (before[i].x - now.x) * time;
      d.z += (before[i].z - now.z) * time;
    });
  }

  /** Ponto da grade de largura `i` em cima de `(x, z)`, na hora `time`. */
  private cellX(i: number, x: number, time: number): number {
    return (x - this.drift[i].x - Math.cos(this.direction) * this.strength * PACES[i] * time) / SIZES[i];
  }

  private cellZ(i: number, z: number, time: number): number {
    return (z - this.drift[i].z - Math.sin(this.direction) * this.strength * PACES[i] * time) / SIZES[i];
  }

  /** Velocidade do vento em `(x, z)` metros, `time` segundos, em m/s. */
  public at(x: number, z: number, time: number = this.time, out: WindVector = { x: 0, z: 0 }): WindVector {
    const gx = this.cellX(0, x, time), gz = this.cellZ(0, z, time);
    const gust = noise(gx, gz, SALT.gust), turn = noise(gx, gz, SALT.turn);
    const ripple = noise(this.cellX(1, x, time), this.cellZ(1, z, time), SALT.ripple);
    const dx = Math.cos(this.direction), dz = Math.sin(this.direction);
    const along = this.strength * (1 + this.gusts * (gust * gust * (3 - 2 * gust) * 1.6 - 0.65 + (ripple - 0.5) * 0.6));
    const across = this.strength * this.gusts * (turn - 0.5) * 0.9;
    out.x = dx * along - dz * across;
    out.z = dz * along + dx * across;
    return out;
  }

  /**
   * Atualiza os uniforms para um shader cuja origem esta em `(baseX, baseZ)` voxels do mundo.
   *
   * A parte inteira vai separada: longe da origem, ou depois de horas, um float nao guardaria a
   * posicao da rajada com precisao.
   */
  public prepare(baseX: number, baseZ: number, voxelsPerMeter: number): void {
    const u = this.uniforms, x = baseX / voxelsPerMeter, z = baseZ / voxelsPerMeter;
    const p = [this.cellX(0, x, this.time), this.cellZ(0, z, this.time), this.cellX(1, x, this.time), this.cellZ(1, z, this.time)];
    u.uWind.value.set(Math.cos(this.direction), Math.sin(this.direction), this.strength, this.gusts);
    // So move `sin`: uma volta inteira de todos eles, para o numero ficar pequeno.
    u.uWindTime.value = this.time % (Math.PI * 200);
    u.uWindCell.value.fromArray(p.map(Math.floor));
    u.uWindFrac.value.fromArray(p.map((v) => v - Math.floor(v)));
    u.uWindScale.value.set(1 / (SIZES[0] * voxelsPerMeter), 1 / (SIZES[1] * voxelsPerMeter), 0, 0);
  }
}

/** `windAt(p)`: o mesmo que `Wind.at`, com `p` em voxels a partir da origem dada a `prepare`. */
export const WIND_GLSL = /* glsl */ `
  uniform vec4 uWind;
  uniform float uWindTime;
  uniform vec4 uWindCell;
  uniform vec4 uWindFrac;
  uniform vec4 uWindScale;

  float windCorner(ivec2 c, uint salt) {
    uint h = (uint(c.x) * 0x27d4eb2du) ^ (uint(c.y) * 0x165667b1u) ^ (salt * 0x9e3779b1u);
    h = (h ^ (h >> 15)) * 0x85ebca6bu;
    h = (h ^ (h >> 13)) * 0xc2b2ae35u;
    return float((h ^ (h >> 16)) >> 8) / 16777215.0;
  }

  float windNoise(ivec2 cell, vec2 p, uint salt) {
    vec2 whole = floor(p), f = p - whole;
    ivec2 i = cell + ivec2(whole);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(windCorner(i, salt), windCorner(i + ivec2(1, 0), salt), f.x),
      mix(windCorner(i + ivec2(0, 1), salt), windCorner(i + ivec2(1, 1), salt), f.x), f.y);
  }

  /** Velocidade do vento, em m/s. */
  vec2 windAt(vec2 p) {
    ivec2 big = ivec2(uWindCell.xy), small = ivec2(uWindCell.zw);
    vec2 g = uWindFrac.xy + p * uWindScale.x;
    float gust = windNoise(big, g, ${SALT.gust}u), turn = windNoise(big, g, ${SALT.turn}u);
    float ripple = windNoise(small, uWindFrac.zw + p * uWindScale.y, ${SALT.ripple}u);
    float along = uWind.z * (1.0 + uWind.w * (gust * gust * (3.0 - 2.0 * gust) * 1.6 - 0.65 + (ripple - 0.5) * 0.6));
    float across = uWind.z * uWind.w * (turn - 0.5) * 0.9;
    return uWind.xy * along + vec2(-uWind.y, uWind.x) * across;
  }
`;
