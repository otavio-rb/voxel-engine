import { BIOMES } from './biomes';
import { Dice, clamp, lerp, smoothstep, value2 } from './noise';
import { footDistance, type StructureDef } from './structures/kit';
import { plotOf, type Member, type Place, type Seat } from './structures';
import { fallenStones, sign } from './structures/traces';
import type { Pond } from './shape';

/** Uma construcao no mundo. O terreno em volta fica como e: so o piso dela e cortado, em `level`. */
export interface Site {
  def: StructureDef;
  x: number; z: number; r: number;
  level: number;
  /** O chao mais baixo embaixo dela. */
  low: number;
  /** Em quartos de volta; ver `StructureDef.round`. */
  turn: number;
  salt: number;
  /** O lugar de que ela faz parte. */
  place?: Place;
  /** O coracao desse lugar, se nao for ela mesma. */
  heart?: Site;
}

/** Um trecho de caminho batido. */
export interface Road { ax: number; az: number; bx: number; bz: number }

/** O que ha numa celula: as construcoes e os caminhos entre elas. */
export interface Settled { sites: Site[]; roads: Road[] }

/** O que se precisa saber do terreno para escolher um lugar. */
export interface Land {
  /** Uma semente para cada sorteio. */
  sow(salt: number): number;
  /** Altura do morro, sem nada em cima. */
  natural(x: number, z: number): number;
  /** Quanto o ponto e trilha, de 0 a 1, e a distancia aproximada ate uma, em metros. */
  trail(x: number, z: number): number;
  trailDistance(x: number, z: number): number;
  ponds(x: number, z: number, reach: number): Pond[];
  blocked(x: number, z: number, margin: number): boolean;
  /** O bioma que mais pesa no ponto, e quanto. */
  dominant(x: number, z: number): { index: number; weight: number };
}

/** Coordenadas do mundo vistas de dentro da construcao, com a frente em +z, e o contrario. */
export function toLocal(s: { x: number; z: number; turn: number }, x: number, z: number): [number, number] {
  const a = s.turn * (Math.PI / 2), c = Math.cos(a), n = Math.sin(a), dx = x - s.x, dz = z - s.z;
  return [dx * c + dz * n, dz * c - dx * n];
}
export function toWorld(s: { x: number; z: number; turn: number }, x: number, z: number): [number, number] {
  const a = s.turn * (Math.PI / 2), c = Math.cos(a), n = Math.sin(a);
  return [s.x + x * c - z * n, s.z + x * n + z * c];
}
/** O giro que vira a frente para a direcao `(dx, dz)`. */
const facing = (dx: number, dz: number) => (Math.atan2(-dx, dz) / (Math.PI / 2) + 4) % 4;
const apart = (a: number, b: number) => { const d = Math.abs(a - b) % 4; return Math.min(d, 4 - d); };

/** Quanto uma coluna esta longe do que a construcao ocupa: do piso, se ela tem um, e do terreiro. */
export function clearance(s: Site, x: number, z: number): number {
  const d = Math.hypot(x - s.x, z - s.z) - s.r;
  if (d > 6 || !s.def.foot || s.def.yard) return d;
  return Math.max(d, footDistance(s.def, ...toLocal(s, x, z)));
}

/** Descida maxima da soleira ao chao: mais que isso a escada nao alcanca. */
const DROP = 2.5;

/** Assenta uma construcao num ponto, virada para `(dx, dz)` ou para onde a porta fica mais perto do chao. */
function seatAt(land: Land, def: StructureDef, x: number, z: number, dx: number, dz: number, salt: number, wet: Pond | null, place?: Place): (Site & { slope: number; bad: number }) | null {
  const reach = def.r * 0.75;
  let low = land.natural(x, z), high = low, sum = low;
  for (let i = 0; i < 8; i++) {
    const h = land.natural(x + Math.cos(i * 0.785) * reach, z + Math.sin(i * 0.785) * reach);
    low = Math.min(low, h); high = Math.max(high, h); sum += h;
  }
  const sit = def.sit ?? (def.foot ? 0.6 : 0.4), level = (wet ? wet.level : lerp(low, high, sit)) + (def.lift ?? 0.12), want = facing(dx, dz);
  const site = { def, x, z, r: def.r, level, low: Math.min(low, wet ? wet.level - 1.3 : low), turn: def.round ? want : 0, salt, place, slope: high - low, bad: 0 };
  let least = Infinity, turn = site.turn;
  for (let k = 0; k < (def.round ? 1 : 4); k++) {
    if (!def.round) site.turn = k;
    let bad = apart(site.turn, want) * 1.1;
    if (def.door) {
      const [px, pz] = toWorld(site, def.door[0], def.door[1] + 1), drop = level - land.natural(px, pz);
      bad += Math.max(0, -drop) * 1.4 + Math.max(0, drop - 0.9) * 1.2 + (drop > DROP ? 20 : 0);
    }
    if (bad < least) { least = bad; turn = site.turn; }
  }
  site.turn = turn; site.bad = least;
  return least >= 20 ? null : site;
}

/** Quanto um ponto e mais alto que o que ha em volta. */
function prominence(land: Land, x: number, z: number): number {
  let sum = 0;
  for (let i = 0; i < 6; i++) sum += land.natural(x + Math.cos(i * 1.047) * 13, z + Math.sin(i * 1.047) * 13);
  return land.natural(x, z) - sum / 6;
}

/** Para que lado o morro desce. */
function downhill(land: Land, x: number, z: number, reach: number): [number, number] {
  return [land.natural(x - reach, z) - land.natural(x + reach, z), land.natural(x, z - reach) - land.natural(x, z + reach)];
}

const near = (p: Pond, x: number, z: number) => Math.hypot(p.x - x, p.z - z);

/** Quanto um ponto serve ao que a construcao procura (menos e melhor), e para onde ela olharia; `null` se nao serve. */
function judge(land: Land, seat: Seat, def: StructureDef, x: number, z: number): { score: number; dx: number; dz: number } | null {
  const ponds = land.ponds(x, z, 24), wet = ponds.find((p) => near(p, x, z) < p.r + def.r * 0.6);
  if (land.blocked(x, z, def.r + 3)) return null;
  if (!def.wades && seat !== 'water' && ponds.some((p) => near(p, x, z) < p.r * 1.75 + def.r + 0.6)) return null;
  let [dx, dz] = downhill(land, x, z, Math.max(2, def.r));
  const fall = Math.hypot(dx, dz);
  let score = 0;
  switch (seat) {
    case 'peak': score = -prominence(land, x, z) * 1.6; break;
    case 'slope': score = -Math.min(fall, 5) * 1.3; break;
    case 'trail': score = Math.abs(land.trailDistance(x, z) - def.r - 2) * 0.35; break;
    case 'gate': score = land.trailDistance(x, z) * 0.6; break;
    case 'hidden': score = -Math.min(18, land.trailDistance(x, z)) * 0.25; break;
    case 'water': score = wet ? 0 : 4; break;
    case 'shore': {
      const p = ponds.sort((a, b) => near(a, x, z) - near(b, x, z))[0];
      if (!p) return { score: 6, dx, dz };
      score = (near(p, x, z) - p.r * 1.75 - def.r) * 0.4;
      dx = p.x - x; dz = p.z - z;
    }
  }
  return { score, dx, dz };
}

const steepest = (def: StructureDef, seat: Seat) => (def.yard && !def.foot && def.half > 1 ? 2.6 : seat === 'slope' ? 6 : def.r > 8 ? 4.2 : 2.9);

/** Os coracoes nao olham os lagos: sao os lagos que desviam deles. */
export function settleHeart(land: Land, cx: number, cz: number, size: number): Site | null {
  const d = new Dice(cx, cz, land.sow(101));
  if (!d.chance(0.92)) return null;
  let best: Site | null = null, least = Infinity;
  for (let i = 0; i < 12; i++) {
    const x = (cx + d.range(0.33, 0.67)) * size, z = (cz + d.range(0.33, 0.67)) * size, { index, weight } = land.dominant(x, z), { places } = plotOf(BIOMES[index].id);
    const place = places[(((cx + cz) % places.length) + places.length) % places.length], { heart: def, seat } = place;
    let [dx, dz] = downhill(land, x, z, def.r);
    const site = seatAt(land, def, x, z, dx, dz, land.sow(cx * 31 + cz * 17), null, place);
    if (!site) continue;
    const want = seat === 'peak' ? -prominence(land, x, z) * 1.2 : seat === 'slope' ? -Math.min(4, Math.hypot(dx, dz)) * 1.2
      : seat === 'trail' ? Math.abs(land.trailDistance(x, z) - def.r) * 0.2 : seat === 'hidden' ? -Math.min(15, land.trailDistance(x, z)) * 0.15 : 0;
    // Longe das divisas: um lugar inteiro pede um bioma inteiro.
    const score = want + site.slope * (seat === 'slope' ? 0.3 : 0.9) + site.bad * 0.5 + (1 - weight) * 9;
    if (score < least) { least = score; best = site; }
  }
  return best;
}

/** Povoa a volta de um coracao: quem faz parte da historia, os caminhos ate cada um, e os marcos deles. */
export function settlePlace(land: Land, heart: Site): Settled {
  const place = heart.place!, d = new Dice(Math.round(heart.x * 7), Math.round(heart.z * 7), land.sow(111));
  const sites = [heart], out: Settled = { sites, roads: [] }, home = land.dominant(heart.x, heart.z).index, first = d.next() * 6.28;
  const trail = findTrail(land, heart, 40), walks: { path: [number, number][]; lit: boolean }[] = [];
  if (trail) walks.push({ path: walk(land, sites, door(heart, trail[0], trail[1]), trail), lit: true });
  let turn = 0;
  // Os portais por ultimo: ficam em cima do caminho mais comprido que os outros abriram.
  const members = [...place.members].sort((a, b) => +(a.seat === 'gate') - +(b.seat === 'gate'));
  for (const m of members) for (let k = 0; k < (m.n ?? 1); k++) {
    const site = findSeat(land, m, k, heart, sites, home, d, first + (turn += 2.4), walks.reduce<[number, number][]>((a, w) => (w.path.length > a.length ? w.path : a), []));
    if (!site) continue;
    site.heart = heart;
    sites.push(site);
    if (m.lost || m.seat === 'gate') { if (m.lost) strew(land, d, site, sites); continue; }
    // As casas do miolo dividem a praca: caminho so ate a beirada dela.
    const from = door(heart, site.x, site.z), to = door(site, heart.x, heart.z);
    walks.push({ path: walk(land, sites, to, from), lit: m.near[1] > 16 });
  }
  for (const [i, { path, lit }] of walks.entries()) {
    lay(path, out.roads);
    if (!lit) continue;
    let run = place.every * 0.6;
    for (let k = 1; k < path.length; k++) {
      const [ax, az] = path[k - 1], [bx, bz] = path[k], step = Math.hypot(bx - ax, bz - az);
      const last = i === 0 && trail && k === path.length - 1;
      if ((run += step) < place.every && !last) continue;
      const side = last || k % 2 ? 1 : -1, off = 1.25;
      const mark = markAt(land, last ? sign : place.marks, bx - ((bz - az) / step) * off * side, bz + ((bx - ax) / step) * off * side, bx, bz, sites, out.roads, d, place);
      if (mark) { sites.push(mark); run = 0; }
    }
  }
  return out;
}

/** Uma coisa isolada, com um caminho ate a trilha se houver uma perto. */
export function settleLone(land: Land, cx: number, cz: number, size: number, taken: (def: StructureDef, x: number, z: number) => boolean): Settled {
  const d = new Dice(cx, cz, land.sow(202)), out: Settled = { sites: [], roads: [] };
  if (!d.chance(0.55)) return out;
  const roll = d.next();
  let best: Site | null = null, least = Infinity, lost = false;
  for (let i = 0; i < 9; i++) {
    const x = (cx + d.range(0.25, 0.75)) * size, z = (cz + d.range(0.25, 0.75)) * size, { index, weight } = land.dominant(x, z), { lone } = plotOf(BIOMES[index].id);
    // O tipo gira com a celula e com a tentativa: a vizinha comeca no seguinte da lista.
    const { def, seat } = lone[(((cx + cz * 2 + Math.floor(roll * 1.6) + (i >> 2)) % lone.length) + lone.length) % lone.length];
    if (weight < 0.6 || taken(def, x, z)) continue;
    const j = judge(land, seat, def, x, z);
    if (!j || (seat === 'shore' && j.score > 4) || (seat === 'water' && j.score > 0) || (seat === 'gate' && j.score > 1.2)) continue;
    const site = sit(land, def, seat, x, z, j.dx, j.dz, land.sow(cx * 13 + cz * 37));
    if (!site || site.slope > steepest(def, seat)) continue;
    const score = j.score + site.slope * 0.7 + site.bad * 0.6;
    if (score < least) { least = score; best = site; lost = seat === 'hidden' || seat === 'water' || seat === 'gate'; }
  }
  if (!best) return out;
  out.sites.push(best);
  const trail = lost ? null : findTrail(land, best, 20);
  if (trail) lay(walk(land, out.sites, door(best, trail[0], trail[1]), trail), out.roads);
  return out;
}

function sit(land: Land, def: StructureDef, seat: Seat, x: number, z: number, dx: number, dz: number, salt: number, place?: Place) {
  const wet = def.wades || seat === 'water' ? land.ponds(x, z, 24).find((p) => near(p, x, z) < p.r + def.r * 0.6) ?? null : null;
  if (seat === 'gate') {
    // De lado a lado do caminho: a frente segue a trilha.
    let best = -Infinity;
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI, s = land.trail(x + Math.cos(a) * 3, z + Math.sin(a) * 3) + land.trail(x - Math.cos(a) * 3, z - Math.sin(a) * 3); if (s > best) { best = s; dx = Math.cos(a); dz = Math.sin(a); } }
  }
  return seatAt(land, def, x, z, dx, dz, salt, wet, place);
}

function findSeat(land: Land, m: Member, k: number, heart: Site, sites: Site[], home: number, d: Dice, around: number, road: [number, number][] | null): Site | null {
  const { def, seat, near: [from, to] } = m, ring = (m.n ?? 1) > 2;
  let best: Site | null = null, least = Infinity;
  const lakes = seat === 'water' || seat === 'shore' ? land.ponds(heart.x, heart.z, to).filter((p) => near(p, heart.x, heart.z) > from - 4) : [];
  for (let i = 0; i < 16; i++) {
    // Quem vem em grupo fica em roda; os outros procuram a volta inteira.
    let a = ring ? around + d.range(-0.35, 0.35) : d.next() * 6.283, far = d.range(from, to);
    if (ring) a = ((k + d.range(-0.25, 0.25)) / m.n!) * 6.283 + heart.turn * 1.571 + 1.571 + Math.PI / m.n!;
    let x = heart.x + Math.cos(a) * far, z = heart.z + Math.sin(a) * far;
    if (seat === 'gate' && road && road.length > 3) {
      // Ao longo da subida, um depois do outro.
      const at = clamp(Math.round(((k + 0.5 + d.range(-0.3, 0.3)) / (m.n ?? 1)) * (road.length - 1)), 1, road.length - 2);
      [x, z] = road[at];
    } else if (lakes.length && i < 13) {
      const p = lakes[i % lakes.length], b = d.next() * 6.283, off = seat === 'water' ? d.range(0, p.r * 0.5) : p.r * 1.75 + def.r + d.range(0.8, 2.2);
      x = p.x + Math.cos(b) * off; z = p.z + Math.sin(b) * off;
    }
    const span = Math.hypot(x - heart.x, z - heart.z);
    if (span > 39 || span < heart.r * 0.8 + def.r * 0.8 || land.dominant(x, z).index !== home) continue;
    if (sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + def.r + 0.8)) continue;
    const j = judge(land, seat, def, x, z);
    if (!j) continue;
    if (m.inward) { j.dx = heart.x - x; j.dz = heart.z - z; }
    let site = null;
    if (seat === 'gate' && road && road.length > 3) {
      const at = road.findIndex(([rx, rz]) => rx === x && rz === z), [px, pz] = road[at - 1], [qx, qz] = road[at + 1];
      site = seatAt(land, def, x, z, qx - px, qz - pz, land.sow(k), null, heart.place);
      j.score = 0;
    } else site = sit(land, def, seat, x, z, j.dx, j.dz, land.sow(Math.round(x * 13 + z * 37)), heart.place);
    if (!site || site.slope > steepest(def, seat)) continue;
    const score = j.score + site.slope * (seat === 'slope' ? 0.1 : 0.8) + site.bad * 0.6 + (seat === 'water' || seat === 'shore' ? 0 : span * 0.03);
    if (score < least) { least = score; best = site; }
  }
  return best;
}

/** Um marco pequeno, se couber ali. */
function markAt(land: Land, def: StructureDef, x: number, z: number, lookX: number, lookZ: number, sites: Site[], roads: Road[], d: Dice, place?: Place): Site | null {
  if (sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + def.r + 0.3) || roads.some((g) => segment(g, x, z) < 0.85) || land.blocked(x, z, 2)) return null;
  if (land.ponds(x, z, 16).some((p) => near(p, x, z) < p.r * 1.5 + 0.8)) return null;
  return seatAt(land, def, x, z, lookX - x, lookZ - z, land.sow(Math.floor(d.next() * 99999)), null, place);
}

/** O que caiu de uma ruina e rolou para longe dela. */
function strew(land: Land, d: Dice, from: Site, sites: Site[]): void {
  if (from.def.id !== 'tower' && from.def.id !== 'wall') return;
  const [dx, dz] = downhill(land, from.x, from.z, 4), a = Math.atan2(dz, dx);
  for (let i = 0; i < 5; i++) {
    const b = a + d.range(-0.7, 0.7), far = from.r + 1.2 + i * 1.6, x = from.x + Math.cos(b) * far, z = from.z + Math.sin(b) * far;
    const mark = markAt(land, fallenStones, x, z, x + Math.cos(i), z + Math.sin(i), sites, [], d, from.place);
    if (mark) sites.push(mark);
  }
}

// ─── Caminhos ────────────────────────────────────────────────────────────────

/** Um passo a frente da porta, ou a beirada do lado do destino. */
function door(s: Site, x: number, z: number): [number, number] {
  if (s.def.door) return toWorld(s, s.def.door[0], s.def.door[1] + 0.6);
  const d = Math.hypot(x - s.x, z - s.z) || 1, r = s.r * 0.85;
  return [s.x + ((x - s.x) / d) * r, s.z + ((z - s.z) / d) * r];
}

function findTrail(land: Land, s: Site, reach: number): [number, number] | null {
  for (let r = s.r + 2; r <= reach; r += 2.5) {
    let best: [number, number] | null = null, least = 0.75;
    for (let i = 0; i < 20; i++) {
      const x = s.x + Math.cos(i * 0.314) * r, z = s.z + Math.sin(i * 0.314) * r, t = land.trail(x, z);
      if (t > least && !land.ponds(x, z, 16).some((p) => near(p, x, z) < p.r * 1.4)) { least = t; best = [x, z]; }
    }
    if (best) return best;
  }
  return null;
}

/** Um caminho entre dois pontos: o menos ingreme de algumas curvas, sem entrar na agua nem atravessar casa. Vazio se nao ha. */
function walk(land: Land, sites: Site[], a: [number, number], b: [number, number]): [number, number][] {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.round(length / 1.8)), px = -(b[1] - a[1]) / length, pz = (b[0] - a[0]) / length;
  if (length < 1.2) return [];
  const ponds = land.ponds((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, length / 2 + 14);
  let best: [number, number][] = [], least = 60;
  for (const bend of [0.12, -0.12, 0.32, -0.32, 0.55, -0.55]) {
    const pts: [number, number][] = [];
    let cost = Math.abs(bend) * length * 0.25, before = land.natural(...a);
    for (let i = 0; i <= n; i++) {
      const t = i / n, hold = Math.sin(t * Math.PI), off = hold * bend * length + hold * (value2(i / 3, bend * 9, land.sow(88)) - 0.5) * 2.4;
      const x = lerp(a[0], b[0], t) + px * off, z = lerp(a[1], b[1], t) + pz * off, h = land.natural(x, z);
      cost += Math.max(0, Math.abs(h - before) - 0.5) * 3;
      before = h;
      if (ponds.some((p) => near(p, x, z) < p.r * 1.35)) cost += 60;
      if (i > 0 && i < n && sites.some((s) => s.def.foot && Math.abs(s.x - x) + Math.abs(s.z - z) < s.r * 3 && footDistance(s.def, ...toLocal(s, x, z)) < 0.7)) cost += 12;
      pts.push([x, z]);
    }
    if (cost < least) { least = cost; best = pts; }
  }
  return best;
}

function lay(path: [number, number][], roads: Road[]): void {
  for (let i = 1; i < path.length; i++) roads.push({ ax: path[i - 1][0], az: path[i - 1][1], bx: path[i][0], bz: path[i][1] });
}

export function segment(g: Road, x: number, z: number): number {
  const dx = g.bx - g.ax, dz = g.bz - g.az, t = clamp(((x - g.ax) * dx + (z - g.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(x - g.ax - dx * t, z - g.az - dz * t);
}

/** Quanto a coluna e caminho batido: a beirada falha aqui e ali. */
export function roadAt(roads: readonly Road[], x: number, z: number, salt: number): number {
  let d = Infinity;
  for (const g of roads) d = Math.min(d, segment(g, x, z));
  return d > 1.5 ? 0 : 1 - smoothstep(0.45, 1.05, d + (value2(x / 0.8, z / 0.8, salt + 14) - 0.5) * 0.5);
}
