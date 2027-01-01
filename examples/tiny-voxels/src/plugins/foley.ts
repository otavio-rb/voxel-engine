import {
  AIR, blockRegistry, type BodyImpact, type EngineContext, type EnginePlugin, type FixedUpdateEvent, type LooseBody, type SoundPlayOptions,
  type VoxelEditEvent, type VoxelPiece
} from '@voxel/engine/worker';
import { materialOf, touchOf, type Material } from '../content/materials';
import { isTrunk } from '../content/world/palette';

interface Point { x: number; y: number; z: number }
type Play = (sound: string, at: Point, options: SoundPlayOptions) => void;

/** Nenhum toque igual ao anterior: a variante quem troca e o `SpatialAudio`. */
const vary = (v: number, by: number) => v * (1 - by + 2 * by * Math.random());
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

// ─── Agrupar ───────────────────────────────────────────────────────────────

/**
 * Junta o que acontece quase ao mesmo tempo. O primeiro toca na hora; o que vier nos `everyMs` seguintes
 * espera e sai junto, os iguais somados num so e no maximo `most` sons, os mais altos.
 */
export class SoundGroup {
  private readonly waiting = new Map<string, { at: Point; gain: number; rate: number; energy: number }>();
  private rest = 0;

  constructor(private readonly play: Play, private readonly everyMs: number, private readonly most: number) {}

  public add(sound: string, at: Point, gain: number, rate = 1): void {
    const same = this.waiting.get(sound), energy = gain * gain;
    if (!same) this.waiting.set(sound, { at: { x: at.x, y: at.y, z: at.z }, gain, rate, energy });
    else {
      same.energy += energy;
      // Fica o lugar e o tom do mais alto.
      if (gain > same.gain) Object.assign(same, { at: { x: at.x, y: at.y, z: at.z }, gain, rate });
    }
  }

  public update(deltaMs: number): void {
    if ((this.rest -= deltaMs) > 0 || this.waiting.size === 0) return;
    this.rest = this.everyMs;
    const loud = [...this.waiting].sort(([, a], [, b]) => b.gain - a.gain).slice(0, this.most);
    this.waiting.clear();
    // Cem pedacos soam mais cheios que um, mas nao cem vezes mais alto.
    for (const [sound, { at, gain, rate, energy }] of loud) this.play(sound, at, { gain: Math.min(gain * 1.5, Math.sqrt(energy)), rate });
  }
}

// ─── Andar ─────────────────────────────────────────────────────────────────

/** O corpo num tick, em metros. */
export interface Stance {
  x: number;
  z: number;
  feet: number;
  /** Ver `Player.strides`. */
  strides: number;
  grounded: boolean;
  /** Fracao do corpo dentro da agua, a partir dos pes. */
  wet: number;
  /** Velocidade de quem anda sem correr, em m/s. */
  walk: number;
}
export type Move = 'step' | 'jump' | 'land' | 'splash' | 'emerge' | 'stroke';

const SWIM_FROM = 0.33, SWIM_UNTIL = 0.18;
/** Metros nadados por bracada, e queda que ja soa como aterrissagem. */
const STROKE = 1.5, DROP = 0.3;
/** Mais que isto num tick nao e andar: e teletransporte. */
const JUMP_CUT = 3;

/** Transforma o corpo se mexendo em passos, pulos, quedas e mergulhos, com a forca de cada um (1 = um passo andando). */
export class Footwork {
  private last: Stance | null = null;
  private peak = 0;
  private speed = 0;
  private swimming = false;
  private swum = 0;
  /** Passos ate aqui ja soaram. */
  private stepped = 0;
  private dry = 0;

  /** `null`: voando, ou sem corpo. */
  public next(now: Stance | null, seconds: number): Array<{ move: Move; force: number }> {
    const { last } = this, moves: Array<{ move: Move; force: number }> = [];
    this.last = now;
    if (!now || !last || Math.hypot(now.x - last.x, now.feet - last.feet, now.z - last.z) > JUMP_CUT) {
      this.peak = now?.feet ?? 0;
      this.speed = this.swum = 0;
      this.stepped = now?.strides ?? 0;
      this.swimming = !!now && now.wet > SWIM_FROM;
      return moves;
    }
    const flat = Math.hypot(now.x - last.x, now.z - last.z), rise = now.feet - last.feet;
    this.speed += (flat / seconds - this.speed) * Math.min(1, seconds / 0.08);
    this.dry -= seconds;

    const was = this.swimming, fallen = Math.max(0, this.peak - now.feet);
    this.swimming = now.wet > (was ? SWIM_UNTIL : SWIM_FROM);
    if (this.swimming !== was) {
      // Boiando na superficie, o corpo entra e sai sem parar.
      if (this.dry <= 0) moves.push(this.swimming ? { move: 'splash', force: clamp(0.35 + 0.45 * Math.sqrt(fallen), 0.35, 1.5) } : { move: 'emerge', force: 1 });
      this.dry = 0.6;
      this.swum = 0;
    }
    if (this.swimming) {
      this.peak = now.feet;
      this.stepped = now.strides;
      this.swum += Math.hypot(flat, rise > 0 ? rise : 0);
      if (this.swum >= STROKE) {
        this.swum = 0;
        moves.push({ move: 'stroke', force: 1 });
      }
      return moves;
    }

    if (last.grounded && !now.grounded && rise / seconds > 0.5) moves.push({ move: 'jump', force: 1 });
    if (!last.grounded && now.grounded && fallen > DROP) {
      moves.push({ move: 'land', force: clamp(Math.sqrt(fallen / 5), 0.2, 1.3) });
      // O pe que aterrissou ja soou.
      this.stepped = now.strides + 0.4;
    }
    this.peak = now.grounded ? now.feet : Math.max(this.peak, now.feet);
    if (now.grounded && Math.floor(now.strides) > Math.floor(this.stepped) && this.speed > 0.15 * now.walk) {
      const pace = this.speed / now.walk;
      moves.push({ move: 'step', force: clamp(pace < 1 ? pace ** 1.4 : pace ** 0.6, 0.2, 1.5) });
    }
    if (now.grounded) this.stepped = Math.max(this.stepped, now.strides);
    return moves;
  }
}

// ─── Corpos soltos ─────────────────────────────────────────────────────────

interface Lump { material: Material; tree: boolean; quietUntil: number }

/** Do que um pedaco e feito, por amostra, e se e uma arvore. `s` = voxels por metro. */
export function lumpOf({ ids, size }: VoxelPiece, s: number): Omit<Lump, 'quietUntil'> {
  const votes = new Map<Material, number>(), every = Math.max(1, Math.floor(ids.length / 4000));
  let trunk = false;
  for (let i = 0; i < ids.length; i += every) {
    if (ids[i] === AIR) continue;
    const material = materialOf(ids[i]);
    votes.set(material, (votes.get(material) ?? 0) + 1);
    trunk ||= isTrunk(ids[i]);
  }
  // Uma peca rala pode escapar da amostra inteira.
  const [material] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [materialOf(ids.find((id) => id !== AIR) ?? AIR)];
  return { material, tree: trunk && Math.max(...size) > 1.4 * s };
}

/** Volume de uma batida: `speed` em m/s, `mass` em kg. */
export const impactGain = (speed: number, mass: number) =>
  clamp(speed / 7, 0.1, 1) * clamp(0.25 + 0.25 * Math.log10(1 + mass), 0.25, 1.1);

// ─── O plugin ──────────────────────────────────────────────────────────────

/** Quebrar, por, andar, pular, nadar, cair: o som do que o jogador faz e do que desaba. Os sons estao em `foley.ts`. */
export class FoleyPlugin implements EnginePlugin {
  public readonly name = 'tiny-foley';

  public setup(ctx: EngineContext): void {
    const { player, world, physics, sound } = ctx, s = ctx.voxelsPerBlock;
    const play: Play = (name, at, { gain = 1, rate = 1 }) => sound.play(name, at, { gain: vary(gain, 0.1), rate: vary(rate, 0.07) });
    // Segurando o botao, o pincel edita 14 vezes por segundo.
    const edits = new SoundGroup(play, 125, 1), impacts = new SoundGroup(play, 140, 2);
    let time = 0;
    ctx.on<FixedUpdateEvent>('fixedUpdate', ({ deltaMs }) => {
      time += deltaMs;
      walk(deltaMs / 1000);
      edits.update(deltaMs);
      impacts.update(deltaMs);
    });

    ctx.on<VoxelEditEvent>('voxel:edit', ({ action, material, position, radius }) => {
      // Uma esfera acabada de por cobre a mira: o som sai da face dela, e nao de dentro.
      const { ear } = sound, dx = ear.x - position.x, dy = ear.y - position.y, dz = ear.z - position.z;
      const near = Math.min(1, radius / (Math.hypot(dx, dy, dz) || 1)), size = Math.min(1, radius / s);
      edits.add(touchOf(action === 'remove' ? 'break' : 'place', materialOf(material)),
        { x: position.x + 0.5 + dx * near, y: position.y + 0.5 + dy * near, z: position.z + 0.5 + dz * near }, 0.8 + 0.35 * size, 1.1 - 0.25 * size);
    });

    const feet = new Footwork();
    const walk = (seconds: number) => {
      if (!player) return;
      const { body } = player, { x, y, z } = body.position, bottom = y - body.eyeHeight, gait = player.getGait();
      if (!player.collides || !gait) { feet.next(null, seconds); return; }
      const low = Math.floor(bottom + 0.01), tall = Math.max(1, Math.round(body.dimensions.height));
      let wet = 0;
      while (wet < tall && blockRegistry.isSwimmable(world.getBlock(Math.floor(x), low + wet, Math.floor(z)))) wet++;
      const at = { x, y: bottom, z };
      for (const { move, force } of feet.next({ x: x / s, z: z / s, feet: bottom / s, strides: player.strides, grounded: body.isGrounded, wet: wet / tall, walk: gait.walk }, seconds)) {
        const ground = () => (wet > 0 ? 'water' : materialOf(this.groundAt(ctx, x, low, z, body.dimensions.width / 2)));
        switch (move) {
          case 'step': play(touchOf('step', ground()), at, { gain: force, rate: 0.94 + 0.08 * force }); break;
          case 'jump':
            play('jump', at, {});
            play(touchOf('step', ground()), at, { gain: 0.7, rate: 1.08 });
            break;
          case 'land':
            play('land', at, { gain: force, rate: 1.1 - 0.2 * force });
            play(touchOf('step', ground()), at, { gain: 0.9 + force, rate: 0.9 });
            break;
          case 'splash': play('splash', at, { gain: force, rate: 1.2 - 0.25 * force }); break;
          default: play(move, at, { gain: force });
        }
      }
    };

    if (!physics) return;
    const lumps = new WeakMap<LooseBody, Lump>();
    const lump = (body: LooseBody): Lump => {
      let known = lumps.get(body);
      if (!known) lumps.set(body, known = { ...lumpOf(body.piece, s), quietUntil: 0 });
      return known;
    };
    physics.events.on<LooseBody>('body:detached', (body) => {
      const { material, tree } = lump(body), at = { x: body.position.x, y: body.bounds.minY, z: body.position.z };
      if (tree && body.piece.size[1] > 1.4 * s) play('creak', at, { rate: clamp(1.25 - 0.1 * Math.log10(1 + body.mass.mass), 0.8, 1.2) });
      else impacts.add(touchOf('break', material), at, 0.6 * impactGain(4, body.mass.mass), 0.9);
    });
    physics.events.on<BodyImpact>('body:impact', ({ body, speed, at }) => {
      const it = lump(body);
      if (time < it.quietUntil) return;
      const gain = impactGain(speed, body.mass.mass);
      // A primeira pancada forte de uma arvore e o tombo dela; as outras, madeira batendo.
      const crash = it.tree && speed > 2.2;
      it.quietUntil = time + (crash ? 1500 : 200);
      impacts.add(crash ? 'treefall' : touchOf('break', it.tree ? 'wood' : it.material), at, gain, clamp(1.15 - 0.12 * Math.log10(1 + body.mass.mass), 0.7, 1.15));
    });
  }

  /** O bloco sob os pes: a planta que se pisa, o chao no meio do corpo ou na beirada, ou um corpo solto. */
  private groundAt({ world, physics }: EngineContext, x: number, low: number, z: number, half: number): number {
    const plant = world.getBlock(Math.floor(x), low, Math.floor(z));
    if (plant !== AIR && !blockRegistry.isSolid(plant)) return plant;
    for (const [dx, dz] of [[0, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const id = world.getBlock(Math.floor(x + dx * half * 0.9), low - 1, Math.floor(z + dz * half * 0.9));
      if (id !== AIR && blockRegistry.isSolid(id)) return id;
    }
    for (const body of physics?.bodies ?? []) for (const down of [0.3, 1]) {
      const id = body.blockAt(x, low - down, z);
      if (id !== AIR) return id;
    }
    return AIR;
  }
}
