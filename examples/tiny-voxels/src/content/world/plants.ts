import { VoxelSculpt } from '@voxel/engine/chunk-worker';

// As plantas por dentro do voxel, em 8x8x8 voxels de 1 cm. A haste passa sempre pelo meio (3 e 4), para um voxel
// continuar no de cima. Quem poe cada uma no lugar sao `props.ts` (as do mato) e `structures/crops.ts` (as da lavoura).

const STEM = 0x4f8f2c, STEM_DARK = 0x3f7a26, LEAF = 0x6fae3a;
const stalk = (top = 7, color = STEM) => new VoxelSculpt().box(3, 0, 3, 4, top, 4, color);
/** Sorteio fixo por desenho: o mesmo modelo em todo worker. */
const dice = (seed: number) => () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 16) / 65536; };

/** Cada voxel de uma camada, com a distancia e o angulo ate o eixo da haste. */
function ring(y: number, visit: (x: number, y: number, z: number, d: number, a: number) => void): void {
  for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) visit(x, y, z, Math.hypot(x - 3.5, z - 3.5), Math.atan2(z - 3.5, x - 3.5));
}

/** Flor aberta: `arms` petalas em volta de um miolo. `cup` levanta a ponta delas. */
function open(petal: number, shade: number, heart: number, arms: number, cup: number, wide = 0.2): VoxelSculpt {
  const s = stalk(3);
  s.box(2, 3, 3, 5, 3, 4, STEM_DARK).box(3, 3, 2, 4, 3, 5, STEM_DARK);
  ring(4, (x, y, z, d, a) => {
    if (d > 4.1) return;
    if (d > 1.6 && Math.cos(a * arms) < -wide) return;
    s.set(x, y + (d > 2.6 ? cup : 0), z, d > 2.6 ? petal : shade);
    if (cup > 1 && d > 2.6) s.set(x, y + 1, z, shade);
  });
  return s.box(3, 5, 3, 4, 5, 4, heart);
}

/** Flor de copo, como a papoula: a borda sobe em volta do miolo escuro. */
function cup(petal: number, shade: number, heart: number, gap: number): VoxelSculpt {
  const s = stalk(2);
  ring(3, (x, y, z, d) => { if (d < 2.2) s.set(x, y, z, shade); });
  for (const y of [4, 5, 6]) ring(y, (x, _y, z, d, a) => {
    const r = y === 4 ? 3 : 3.8;
    if (d < r && d > r - 1.4 && (y < 6 || Math.cos(a * 4 + gap) > -0.1)) s.set(x, y, z, y === 4 ? shade : petal);
  });
  return s.box(3, 4, 3, 4, 5, 4, heart);
}

/** Flor cheia, em bola. */
function pompom(petal: number, shade: number, seed: number): VoxelSculpt {
  const s = stalk(2), roll = dice(seed);
  for (let y = 2; y < 8; y++) ring(y, (x, _y, z, d) => { if (Math.hypot(d, (y - 4.6) * 1.15) < 3.3 && roll() < 0.86) s.set(x, y, z, roll() < 0.35 || y < 4 ? shade : petal); });
  return s;
}

function tulip(petal: number, shade: number, light: number): VoxelSculpt {
  const s = stalk(1);
  for (let y = 1; y < 8; y++) ring(y, (x, _y, z, d, a) => {
    const r = [0, 1.6, 2.6, 3, 3, 2.9, 2.7, 2.6][y];
    if (d > r || (y > 5 && d < 1.2) || (y === 7 && Math.cos(a * 3) < 0.1)) return;
    s.set(x, y, z, y < 3 ? shade : Math.cos(a * 3) > 0.75 ? light : petal);
  });
  return s;
}

/** Haste com folhas estreitas, em lados diferentes. */
function leafyStem(side: number, up: number): VoxelSculpt {
  const s = stalk(), d = side ? 1 : -1, x = side ? 5 : 2;
  return s.set(x, up, 3, LEAF).set(x + d, up + 1, 3, LEAF).set(x + 2 * d, up + 2, 3, LEAF).set(x + 2 * d, up + 1, 3, STEM_DARK);
}

/** Espiga de lavanda: verticilos de florzinhas em volta da haste. */
function spike(petal: number, shade: number, light: number, seed: number): VoxelSculpt {
  const s = stalk(7, 0x6f8f5a), roll = dice(seed);
  for (let y = 0; y < 8; y++) if (y % 4 !== 3) ring(y, (x, _y, z, d) => {
    if (d < (y % 4 === 1 ? 2.6 : 1.8) && roll() < 0.85) s.set(x, y, z, roll() < 0.3 ? shade : roll() < 0.3 ? light : petal);
  });
  return s;
}

function frond(color: number, light: number): VoxelSculpt {
  const s = new VoxelSculpt().box(0, 4, 3, 7, 4, 4, light);
  for (let x = 0; x < 8; x++) if (x % 2 === 0) s.box(x, 4, 0, x, 4, 2, color).box(x, 4, 5, x, 4, 7, color).set(x, 3, 0, color).set(x, 3, 7, color);
  return s;
}

function pad(color: number, light: number): VoxelSculpt {
  return new VoxelSculpt().box(0, 0, 0, 7, 0, 7, color).box(0, 0, 3, 7, 0, 3, light).box(3, 0, 0, 3, 0, 7, light);
}

// ─── Lavoura ─────────────────────────────────────────────────────────────────

const WHEAT = [0xa88a2c, 0xbf9a34, 0xcfa83c], GRAIN = [0xc89426, 0xdba93a, 0xe8bd55];
/** Os pes de trigo que cabem num voxel; os mesmos em toda a altura. */
const TILLERS = [[1, 1], [5, 2], [3, 5], [6, 6]] as const;
const straw = (colors: readonly number[], blade: number) => {
  const s = new VoxelSculpt();
  TILLERS.forEach(([x, z], i) => s.box(x, 0, z, x, 7, z, colors[(i + blade) % colors.length]));
  const [x, z] = TILLERS[blade % 4], d = x > 3 ? -1 : 1;
  return s.set(x + d, 2, z, colors[0]).set(x + 2 * d, 3, z, colors[0]).set(x + 3 * d, 3, z, colors[0]).set(x + 3 * d, 2, z, colors[1]);
};
function ears(shift: number): VoxelSculpt {
  const s = new VoxelSculpt();
  TILLERS.forEach(([x, z], i) => {
    const low = (i + shift) % 3;
    s.box(x, 0, z, x, low, z, WHEAT[2]);
    for (let y = low; y < low + 5; y++) {
      // Graos em zigue-zague, e a barba na ponta.
      s.set(x, y, z, GRAIN[(y + i) % 3]).set(x + (y % 2 ? 1 : -1), y, z, GRAIN[(y + i + 1) % 3]).set(x, y, z + (y % 2 ? -1 : 1), GRAIN[(y + i + 2) % 3]);
    }
    s.set(x, Math.min(7, low + 5), z, GRAIN[2]);
  });
  return s;
}

const CANE = 0x6f9f3c, CANE_LIGHT = 0x8cb84c, BLADE = 0x4f8f2e, RIB = 0x9cc65a;
const cane = (knot: number) => stalk(7, CANE).box(2, knot, 2, 5, knot, 5, CANE_LIGHT);
/**
 * Meia folha em arco: sobe ou desce no sentido do eixo. A de um lado do pe e a que sobe e depois a que desce;
 * a do outro lado e a mesma, ao contrario. Sozinha, a que sobe para longe do pe e a folha curta do girassol.
 */
function blade(alongX: boolean, up: boolean): VoxelSculpt {
  const s = new VoxelSculpt(), rise = up ? [0, 2, 3, 4, 5, 6, 6, 7] : [7, 6, 6, 5, 4, 3, 2, 0];
  for (let u = 0; u < 8; u++) for (let w = 2; w < 6; w++) {
    if (u === (up ? 0 : 7) && (w === 2 || w === 5)) continue;
    const y = rise[u] - (w === 2 || w === 5 ? 1 : 0), color = w === 3 || w === 4 ? RIB : BLADE;
    if (y < 0) continue;
    if (alongX) s.set(u, y, w, color); else s.set(w, y, u, color);
    // Um degrau de dois voxels miudos deixava a folha partida.
    if (y > 0 && (w === 3 || w === 4)) { if (alongX) s.set(u, y - 1, w, BLADE); else s.set(w, y - 1, u, BLADE); }
  }
  return s;
}
function cob(): VoxelSculpt {
  const s = cane(0);
  for (let y = 1; y < 8; y++) for (let x = 5; x < 8; x++) for (let z = 2; z < 6; z++) {
    if ((x === 7 && (z === 2 || z === 5)) || (y === 7 && x !== 6)) continue;
    s.set(x, y, z, y < 4 || z === 2 ? 0x86b04a : (y + z) % 2 ? 0xf0cf46 : 0xe2b52f);
  }
  return s.box(6, 7, 3, 6, 7, 4, 0x8a5a2c);
}
function tassel(): VoxelSculpt {
  const s = stalk(3, CANE_LIGHT).box(3, 4, 3, 3, 7, 3, 0xe0c67c);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let k = 1; k < 4; k++) s.set(3 + dx * k, 3 + k + (k > 2 ? 0 : 1), 3 + dz * k, k % 2 ? 0xd9bd72 : 0xc7a45a);
  return s;
}

/** Um quarto do girassol, que tem 16 voxels miudos de lado e olha para +X. `right` e +Z, `up` e o de cima. */
function sunflower(right: boolean, up: boolean): VoxelSculpt {
  const s = new VoxelSculpt();
  for (let z = 0; z < 8; z++) for (let y = 0; y < 8; y++) {
    const dz = z + (right ? 8 : 0) - 7.5, dy = y + (up ? 8 : 0) - 7.5, d = Math.hypot(dz, dy), a = Math.atan2(dy, dz);
    if (d < 4) { s.box(4, y, z, 5, y, z, d < 1.8 ? 0x6b4a22 : (y + z) % 2 ? 0x4a2f18 : 0x5b3a1c); if (d < 3.2) s.set(3, y, z, STEM_DARK); }
    else if (d < 6.2 + 1.7 * Math.cos(a * 11)) s.set(d > 5.8 ? 5 : 4, y, z, d < 5 ? 0xe89a14 : Math.cos(a * 11) > 0.5 ? 0xffd23c : 0xf6b81e);
  }
  return s;
}

function vine(seed: number): VoxelSculpt {
  const s = new VoxelSculpt().box(0, 0, 3, 7, 0, 3, 0x5a7d33), roll = dice(seed);
  for (let i = 0; i < 3; i++) {
    const cx = 1 + Math.floor(roll() * 5), cz = 1 + Math.floor(roll() * 5), y = 2 + i * 2;
    s.box(cx, 0, cz, cx, y - 1, cz, 0x6f9440);
    for (let x = cx - 1; x <= cx + 2; x++) for (let z = cz - 1; z <= cz + 2; z++) if ((x > cx - 1 && x < cx + 2) || (z > cz - 1 && z < cz + 2)) s.set(x, y, z, roll() < 0.25 ? 0x74aa46 : roll() < 0.5 ? 0x3f7a2a : 0x4f8f34);
  }
  return s;
}
function lettuce(seed: number): VoxelSculpt {
  const s = new VoxelSculpt(), roll = dice(seed);
  for (let y = 0; y < 7; y++) ring(y, (x, _y, z, d, a) => {
    const r = 2.2 + y * 0.32 + 0.6 * Math.sin(a * 5 + y);
    if (d < r && (d > r - 1.5 || y < 3)) s.set(x, y, z, d > r - 0.9 ? (roll() < 0.5 ? 0x96cc4c : 0x78b43c) : 0x568f2e);
  });
  return s;
}
/** Rama de cenoura, com o ombro laranja aparecendo na terra. */
function greens(seed: number): VoxelSculpt {
  const s = new VoxelSculpt().box(2, 0, 2, 5, 0, 5, 0xee7a22).box(3, 1, 3, 4, 1, 4, 0xe06a18), roll = dice(seed);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, r = 1 + roll() * 2.4, top = 4 + Math.floor(roll() * 4);
    for (let y = 1; y <= top; y++) s.set(Math.round(3.5 + Math.cos(a) * r * (y / 7)), y, Math.round(3.5 + Math.sin(a) * r * (y / 7)), y > top - 2 ? 0x74b848 : 0x4f9a35);
  }
  return s;
}
function tomato(seed: number): VoxelSculpt {
  const s = new VoxelSculpt().box(3, 0, 3, 3, 7, 3, 0x9c8867), roll = dice(seed);
  for (let i = 0; i < 46; i++) { const x = Math.floor(roll() * 8), y = Math.floor(roll() * 8), z = Math.floor(roll() * 8); s.set(x, y, z, roll() < 0.4 ? 0x3f7a2a : 0x5a9a3a); }
  for (let i = 0; i < 2; i++) { const x = i * 4 + Math.floor(roll() * 2), y = 1 + Math.floor(roll() * 4), z = i ? 1 : 5; s.box(x, y, z, x + 1, y + 1, z + 1, roll() < 0.75 ? 0xd8301f : 0xe88a2a); }
  return s;
}

/** O desenho de cada tom da paleta que tem um. */
export const FINE: Record<string, readonly VoxelSculpt[] | undefined> = {
  stem: [stalk(), stalk(), leafyStem(0, 1), leafyStem(1, 3)],
  flowerRed: [cup(0xe2322f, 0xb81f22, 0x2a1a1c, 0), cup(0xee4a34, 0xc42a22, 0x2a1a1c, 1.5)],
  flowerBlue: [open(0x5072ea, 0x3a55c4, 0x2c2f7a, 6, 1), open(0x6a8cf4, 0x4660d0, 0x2c2f7a, 6, 2)],
  flowerYellow: [pompom(0xf8d53e, 0xe6a81e, 7), pompom(0xffdf55, 0xeeb428, 19)],
  flowerWhite: [open(0xf9f7f0, 0xe4e2dc, 0xf2b61c, 8, 0), open(0xf9f7f0, 0xe4e2dc, 0xf2b61c, 8, 1)],
  flowerPink: [open(0xf7a3cc, 0xe070a8, 0xf4cf3a, 5, 1), open(0xf190c1, 0xd8609c, 0xf4cf3a, 5, 0)],
  flowerPurple: [open(0xa86ae4, 0x7f45bd, 0xf4cf3a, 5, 2), pompom(0xa86ae4, 0x7f45bd, 31)],
  flowerLavender: [spike(0xa78bec, 0x7f63cc, 0xc6b2fa, 3), spike(0x9f82e6, 0x7558c2, 0xbda6f6, 9)],
  flowerViolet: [spike(0x7a5bc7, 0x5a3fa4, 0x977ae0, 5), spike(0x8465d0, 0x6247ae, 0xa085e6, 13)],
  fernDark: [frond(0x3a8436, 0x4c9a40)], fernLight: [frond(0x6fb24b, 0x8ccb60)],
  lilyDark: [pad(0x4a953c, 0x62ab4c)], lilyLight: [pad(0x7fbb50, 0x97cd64)],
  reed: [new VoxelSculpt().box(3, 0, 3, 3, 7, 4, 0x93ac4a).box(5, 0, 5, 5, 7, 5, 0x7f9a3e)],
  reedTip: [new VoxelSculpt().box(3, 0, 3, 3, 1, 4, 0x93ac4a).box(2, 1, 2, 4, 6, 5, 0x6b4426).box(3, 7, 3, 3, 7, 4, 0xa98a54)],
  tulipRed: [tulip(0xd8262c, 0xa8191f, 0xf0503c)], tulipYellow: [tulip(0xf6c62e, 0xdb9c1c, 0xffe05e)],
  tulipPink: [tulip(0xee7fae, 0xd05a90, 0xfab0cf)], tulipWhite: [tulip(0xf5efe2, 0xd8dcb8, 0xffffff)],
  cropWheatFoot: [straw([0x7f8a35, 0x988c38, 0xa88a2c], 0), straw([0x7f8a35, 0x988c38, 0xa88a2c], 1)],
  cropWheatStalk: [straw(WHEAT, 0), straw(WHEAT, 1), straw(WHEAT, 2)], cropWheatHigh: [straw(WHEAT, 1), straw(WHEAT, 3)],
  cropWheatEar: [ears(0), ears(1), ears(2)],
  cropFoot: [cane(0)], cropStalk: [cane(3), stalk(7, CANE), stalk(7, CANE)], cropCob: [cob()], cropTassel: [tassel()],
  cropLeafUpX: [blade(true, true)], cropLeafDownX: [blade(true, false)], cropLeafUpZ: [blade(false, true)], cropLeafDownZ: [blade(false, false)],
  cropSunA: [sunflower(false, false)], cropSunB: [sunflower(true, false)], cropSunC: [sunflower(false, true)], cropSunD: [sunflower(true, true)],
  cropVine: [vine(3), vine(11), vine(27)], cropLettuce: [lettuce(5), lettuce(17)], cropGreens: [greens(7), greens(29)], cropTomato: [tomato(3), tomato(21), tomato(41)]
};

/** Os que encostam no voxel vizinho num lado certo, e por isso nao giram. */
export const FIXED: ReadonlySet<string> = new Set(['cropLeafUpX', 'cropLeafDownX', 'cropLeafUpZ', 'cropLeafDownZ', 'cropSunA', 'cropSunB', 'cropSunC', 'cropSunD', 'lilyDark', 'lilyLight']);
