import { Color, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { POSE_STRIDE, VoxelPose, type VoxelClip, type VoxelModel } from './VoxelModel';

/** A luz que chega a um ponto, sondada no mundo (ver `ProceduralWorld.sampleLight`). */
export interface LightSample {
  /** 0 = na sombra, 1 = o sol alcanca. */
  sun: number;
  /** 0 = fechado, 1 = ceu aberto. */
  sky: number;
  /** Cor somada das luzes de bloco. */
  glow: Color;
  /** Altura da superficie da agua que cobre o ponto, ou -Infinity. */
  waterY: number;
}

export interface PlayOptions {
  /** Velocidade da animacao. Default 1. */
  rate?: number;
  /** Segundos para passar da pose anterior para esta. Default 0,2. */
  blend?: number;
  /** Fase em que comeca, de 0 a 1. */
  phase?: number;
}

/**
 * Um `VoxelModel` posto no mundo. Quem criou move `position`, `yaw`, `pitch` e `roll` a vontade;
 * `world.models` cuida do desenho, da luz e da sombra no chao.
 */
export class VoxelModelInstance {
  /** Origem do modelo (o chao entre os pes), em unidades do mundo. */
  public readonly position = new Vector3();
  public yaw = 0;
  /** Positivo levanta a frente. */
  public pitch = 0;
  public roll = 0;
  public scale = 1;
  public visible = true;
  public castShadow = true;

  public readonly light: LightSample = { sun: 1, sky: 1, glow: new Color(0, 0, 0), waterY: -Infinity };
  /** Topo do chao que recebe a sombra, ou -Infinity. Mantido por `VoxelModels`. */
  public shadowY = -Infinity;
  /** Quando sondar a luz de novo. Mantido por `VoxelModels`. */
  public nextProbe = -1;
  public readonly target: LightSample = { sun: 1, sky: 1, glow: new Color(0, 0, 0), waterY: -Infinity };

  private clip: VoxelClip | null = null;
  private clipName = '';
  private phase_ = 0;
  private rate = 1;
  private readonly pose: VoxelPose;
  /** A pose de onde a transicao sai. */
  private readonly from: Float32Array;
  private readonly shown: Float32Array;
  private blendLeft = 0;
  private blendTime = 0;

  constructor(public readonly model: VoxelModel) {
    this.pose = new VoxelPose(model);
    this.from = new Float32Array(this.pose.values.length);
    this.shown = new Float32Array(this.pose.values.length);
  }

  /** Nome da animacao que esta tocando. */
  public get playing(): string {
    return this.clipName;
  }

  /** Fase do ciclo, de 0 a 1. */
  public get phase(): number {
    return this.phase_;
  }

  /** Toca uma animacao. Repetir a que ja toca so muda a velocidade. */
  public play(name: string, { rate = 1, blend = 0.2, phase = 0 }: PlayOptions = {}): void {
    this.rate = rate;
    if (name === this.clipName) return;
    const clip = this.model.clips.get(name);
    if (!clip) throw new Error(`modelo ${this.model.id}: nao existe a animacao '${name}'`);
    this.from.set(this.shown);
    this.blendLeft = this.blendTime = this.clip ? blend : 0;
    this.clip = clip;
    this.clipName = name;
    this.phase_ = phase;
  }

  public advance(seconds: number): void {
    const { clip, pose, shown, from } = this;
    if (!clip) return;
    const next = this.phase_ + (seconds * this.rate) / clip.seconds;
    this.phase_ = clip.loop === false ? Math.min(1, next) : next - Math.floor(next);
    clip.pose(this.phase_, pose.reset());
    this.blendLeft = Math.max(0, this.blendLeft - seconds);
    const k = this.blendTime > 0 ? 1 - this.blendLeft / this.blendTime : 1;
    for (let i = 0; i < shown.length; i++) shown[i] = from[i] + (pose.values[i] - from[i]) * k;
  }

  /** Escreve uma matriz 3x4 por peca (linhas), em unidades do mundo. `unit` e o tamanho do bloco nelas. */
  public writeMatrices(out: Float32Array, offset: number, unit: number): void {
    const { model, shown, scale } = this;
    const size = model.voxelSize * unit * scale;
    ROOT.compose(this.position, QUAT.setFromEuler(EULER.set(-this.pitch, this.yaw, this.roll, 'YXZ')), SCALE.setScalar(size));
    while (CHAIN.length < model.partCount) CHAIN.push(new Matrix4());
    for (let i = 0; i < model.partCount; i++) {
      const o = i * POSE_STRIDE, p = i * 3;
      const px = model.pivots[p], py = model.pivots[p + 1], pz = model.pivots[p + 2];
      const parent = model.parents[i] >= 0 ? CHAIN[model.parents[i]] : ROOT;
      LOCAL.makeRotationFromEuler(EULER.set(shown[o], shown[o + 1], shown[o + 2], 'YXZ'));
      const e = LOCAL.elements;
      e[12] = px + shown[o + 3] - (e[0] * px + e[4] * py + e[8] * pz);
      e[13] = py + shown[o + 4] - (e[1] * px + e[5] * py + e[9] * pz);
      e[14] = pz + shown[o + 5] - (e[2] * px + e[6] * py + e[10] * pz);
      const m = CHAIN[i].multiplyMatrices(parent, LOCAL).elements;
      for (let row = 0; row < 3; row++) {
        out[offset++] = m[row]; out[offset++] = m[row + 4]; out[offset++] = m[row + 8]; out[offset++] = m[row + 12];
      }
    }
  }
}

const ROOT = new Matrix4(), LOCAL = new Matrix4(), CHAIN: Matrix4[] = [];
const QUAT = new Quaternion(), EULER = new Euler(), SCALE = new Vector3();
