import { FallingWater, type EngineContext, type EnginePlugin, type FixedUpdateEvent } from '@voxel/engine/worker';
import { SURFACE_BLOCK_Y } from '../config';
import { TONE } from '../content/world/palette';
import { SPECIES, songOf, type Species } from '../species';

interface Point { x: number; y: number; z: number }
/** Vento num ponto (em blocos) e instante (em segundos), em m/s. */
export type WindField = (x: number, z: number, time: number) => { x: number; z: number };

/** Vento forte, para o som: acima disto ele nao fica mais alto. */
const STRONG_WIND = 9;

// ─── Agua ──────────────────────────────────────────────────────────────────

const MAX_WATER = 7;
const WATER_REST_MS = 400;
/** Metros quadrados de agua caindo em que o riacho vira cachoeira, com folga para nao ficar trocando. */
const FALL_FROM = 1.2, FALL_UNTIL = 0.6;

/** Som e volume de uma queda. `was` e como ela soava antes. */
export function waterVoice(area: number, was?: string): { sound: 'brook' | 'waterfall'; gain: number } {
  return area > (was === 'waterfall' ? FALL_UNTIL : FALL_FROM)
    ? { sound: 'waterfall', gain: Math.min(1, 0.3 + 0.7 * Math.sqrt(area / 12)) }
    : { sound: 'brook', gain: Math.min(1, 0.25 + 0.6 * Math.sqrt(area)) };
}

/**
 * O maximo que toda a agua de um tipo soma no ouvido. Uma cachoeira larga sao varias fontes, e um
 * riacho tem um degrau a cada poucos metros: sem teto, quanto mais pedacos, mais alto.
 */
const WATER_CAP = { waterfall: 1, brook: 0.75 };
/** Ate esta distancia, em metros, cada som soa inteiro (ver `near` em `sounds.ts`). */
const WATER_NEAR = { waterfall: 3, brook: 1.6 };

/** Abaixa cada tipo de agua, por igual, para o conjunto caber no teto. */
export function balanceWater<T extends { sound: 'brook' | 'waterfall'; gain: number; distance: number }>(voices: T[]): T[] {
  const sum = { waterfall: 0, brook: 0 };
  for (const { sound, gain, distance } of voices) sum[sound] += (gain * Math.min(1, WATER_NEAR[sound] / distance)) ** 2;
  return voices.map((w) => ({ ...w, gain: w.gain * Math.min(1, WATER_CAP[w.sound] / Math.sqrt(sum[w.sound])) }));
}

// ─── Passaros ──────────────────────────────────────────────────────────────

const LEAF = new Set(Object.entries(TONE).filter(([name]) => /^(leaf|pine|petal)/.test(name)).map(([, id]) => id));
/** Quantas colunas sorteadas a memoria das arvores em volta guarda. */
const SAMPLES = 60;
const TREE_REACH = 22;
const SINGERS = 3;
/** Perto demais o passaro se cala e muda de galho; longe demais ele ficou para tras. */
const SHY = 3.5, LOST = 30;

interface Singer { at: Point; species: Species; rate: number; songs: number; wait: number }

/**
 * O som do mundo: vento, folhas, agua e passaros. O que toca esta em `sounds.ts`.
 *
 * O vento que se ouve e o do mundo, `world.wind`: a rajada que verga a grama e a que sopra no ouvido.
 * `wind` e `perch` podem ser trocados por quem souber mais, como os passaros de verdade, que tambem podem cantar direto com `ctx.sound.play(songOf(...), posicao)`.
 */
export class AmbiencePlugin implements EnginePlugin {
  public readonly name = 'tiny-ambience';
  public wind: WindField | null = null;
  /** De onde um passaro canta, em voxels, ou `null` se nao ha lugar. O ponto pode andar. */
  public perch: () => Point | null;
  /** O canto de quem esta naquele ponto; `null` se ele ja foi embora. */
  private readonly songAt: ((at: Point) => string | null) | null;

  private treetops: Point[] = [];

  /** Com `perch`, os cantos saem de passaros de verdade; sem, de copas sorteadas. */
  constructor(birds?: { perch: () => Point | null; songOf: (at: Point) => string | null }) {
    this.perch = birds?.perch ?? (() => this.treetops.length ? this.treetops[Math.floor(Math.random() * this.treetops.length)] : null);
    this.songAt = birds?.songOf ?? null;
  }

  public setup(ctx: EngineContext): void {
    const { world, sound } = ctx, { ear } = sound, v = ctx.voxelsPerBlock;
    const falling = new FallingWater(world);
    const playing = new Map<string, string>();
    const columns: Array<Point | null> = [];
    const singers: Singer[] = Array.from({ length: SINGERS }, (_, i) => ({ at: { x: 0, y: 0, z: 0 }, species: SPECIES[0], rate: 1, songs: 0, wait: 2 + i * 3 }));
    const distance = (p: Point) => Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z) / v;
    let time = 0, elapsed = 0, rest = 0;

    const water = () => {
      const near = falling.sources()
        .map((s) => ({ s, distance: distance(s), ...waterVoice(s.area, playing.get(s.id)) }))
        // Quem ja toca tem preferencia: duas quase iguais nao ficam se revezando.
        .map((w) => ({ ...w, weight: (w.gain * (w.sound === 'waterfall' ? 3 : 0.8) * (playing.has(w.s.id) ? 1.2 : 1)) / Math.max(1, w.distance) }))
        .sort((a, b) => b.weight - a.weight).slice(0, MAX_WATER);
      const next = new Set(near.map((w) => w.s.id));
      for (const id of [...playing.keys()]) if (!next.has(id)) { playing.delete(id); sound.stop(`water:${id}`); }
      for (const { s, sound: name, gain } of balanceWater(near)) {
        playing.set(s.id, name);
        sound.set(`water:${s.id}`, { sound: name, x: s.x, y: s.y, z: s.z, gain });
      }
    };

    /** Uma coluna sorteada em volta: a copa que houver nela, de cima para baixo. */
    const lookForTree = () => {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * TREE_REACH * v;
      const x = Math.floor(ear.x + Math.cos(a) * r), z = Math.floor(ear.z + Math.sin(a) * r), step = Math.max(1, Math.round(v * 0.16));
      let top: Point | null = null;
      for (let y = Math.floor(ear.y + 10 * v); y > ear.y - 4 * v && !top; y -= step) {
        const id = world.getBlock(x, y, z);
        if (id < 0) continue;
        if (!LEAF.has(id)) break;
        top = { x: x + 0.5, y: y + step, z: z + 0.5 };
      }
      columns.push(top);
      if (columns.length > SAMPLES) columns.shift();
      this.treetops = columns.filter((p): p is Point => p !== null);
    };

    const blow = () => {
      const w = this.wind?.(ear.x / v, ear.z / v, time) ?? world.wind.at(ear.x / v, ear.z / v), force = Math.min(1, Math.hypot(w.x, w.z) / STRONG_WIND);
      // No alto venta mais; numa caverna, quase nada.
      const height = Math.max(0, Math.min(0.35, (ear.y / v - SURFACE_BLOCK_Y - 8) / 60)), open = sound.open;
      sound.setBed('wind', { level: Math.min(1, 0.12 + 0.75 * force + height) * (0.1 + 0.9 * open), tone: (0.25 + 0.45 * force + height) * (0.3 + 0.7 * open) });
      let trees = 0;
      for (const p of this.treetops) trees += Math.max(0, 1 - distance(p) / 14);
      sound.setBed('leaves', { level: Math.min(1, trees / 7) * force ** 1.3 * open, tone: 0.7 + 0.3 * force });
    };

    const sing = (seconds: number) => {
      // De noite dormem; o amanhecer os acorda aos poucos.
      const awake = Math.max(0, Math.min(1, (world.daylight - 0.2) / 0.35));
      for (const s of singers) {
        if ((s.wait -= seconds) > 0) continue;
        const shy = this.songAt ? 0 : SHY;
        if (s.songs <= 0 || this.songAt?.(s.at) === null || distance(s.at) < shy || distance(s.at) > LOST) {
          const at = this.perch();
          if (!at || Math.random() > awake || distance(at) < shy * 1.5 || distance(at) > LOST) { s.wait = 1 + Math.random() * 3; continue; }
          Object.assign(s, { at, species: SPECIES[Math.floor(Math.random() * SPECIES.length)], rate: 0.93 + Math.random() * 0.14, songs: 3 + Math.floor(Math.random() * 5) });
        }
        s.songs--;
        sound.play(this.songAt?.(s.at) ?? songOf(s.species), s.at, { rate: s.rate, gain: 0.7 + Math.random() * 0.3 });
        s.wait = s.songs > 0 ? 2.4 + Math.random() * 4.5 : 5 + Math.random() * 9;
      }
    };

    ctx.on<FixedUpdateEvent>('fixedUpdate', ({ deltaMs }) => {
      time += deltaMs / 1000;
      // Entre uma volta e outra, um descanso: a agua nao muda tanto.
      if ((rest -= deltaMs) <= 0 && falling.update(ear)) rest = WATER_REST_MS;
      if ((elapsed += deltaMs) < 100) return;
      lookForTree();
      water();
      blow();
      sing(elapsed / 1000);
      elapsed = 0;
    });
  }
}
