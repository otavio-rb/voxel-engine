import { blockRegistry } from '../blocks/BlockRegistry';

/** Faces do chunk na ordem -X, +X, -Y, +Y, -Z, +Z. A oposta de `f` e `f ^ 1`. */
const ALL = 0b111111;

/** So o cubo opaco inteiro tapa a vista. Fluido e modelo de micro voxels deixam frestas. */
export function blocksSight(id: number): boolean {
  return blockRegistry.isOpaque(id) && !blockRegistry.isTransparent(id)
    && !blockRegistry.isFluid(id) && !blockRegistry.isMicrovoxel(id);
}

let stack = new Int32Array(0);
let closed = new Uint8Array(0);

/**
 * Por onde se enxerga atraves de um chunk: para cada face de entrada, um bit por face de saida
 * alcancada por espaco aberto. Duas galerias que nao se encontram dentro do chunk nao se ligam.
 */
export function sightThrough(blocks: ArrayLike<number>, size: number): Uint8Array {
  const area = size * size, volume = area * size;
  const out = new Uint8Array(6);
  if (stack.length < volume) {
    stack = new Int32Array(volume);
    closed = new Uint8Array(volume);
  }

  let open = 0;
  for (let i = 0; i < volume; i++) {
    const id = blocks[i];
    closed[i] = blocksSight(id) ? 1 : 0;
    open += 1 - closed[i];
  }
  if (open === volume) return out.fill(ALL);
  if (open === 0) return out;

  const last = size - 1;
  for (let seed = 0; seed < volume; seed++) {
    if (closed[seed]) continue;
    // So interessa o vazio que encosta em alguma face.
    const sx = seed % size, sz = ((seed / size) | 0) % size, sy = (seed / area) | 0;
    if (sx > 0 && sx < last && sy > 0 && sy < last && sz > 0 && sz < last) continue;

    let faces = 0, top = 0;
    stack[top++] = seed;
    closed[seed] = 1;
    while (top > 0) {
      const i = stack[--top];
      const x = i % size, z = ((i / size) | 0) % size, y = (i / area) | 0;
      if (x === 0) faces |= 1; else if (!closed[i - 1]) { closed[i - 1] = 1; stack[top++] = i - 1; }
      if (x === last) faces |= 2; else if (!closed[i + 1]) { closed[i + 1] = 1; stack[top++] = i + 1; }
      if (y === 0) faces |= 4; else if (!closed[i - area]) { closed[i - area] = 1; stack[top++] = i - area; }
      if (y === last) faces |= 8; else if (!closed[i + area]) { closed[i + area] = 1; stack[top++] = i + area; }
      if (z === 0) faces |= 16; else if (!closed[i - size]) { closed[i - size] = 1; stack[top++] = i - size; }
      if (z === last) faces |= 32; else if (!closed[i + size]) { closed[i + size] = 1; stack[top++] = i + size; }
    }
    for (let f = 0; f < 6; f++) if (faces & (1 << f)) out[f] |= faces;
  }
  return out;
}
