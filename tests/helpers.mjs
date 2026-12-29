// Carrega os modulos TypeScript da engine com o Vite do projeto, e finge a parte da GPU que o
// brickmap usa: as texturas viram arrays comuns, que o teste pode ler de volta.
import { createServer } from 'vite';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

export async function loadEngine(t, ...paths) {
  const server = await createServer({
    root, configFile: false,
    resolve: { alias: [
      { find: /^@voxel\/engine\/(chunk-)?worker$/, replacement: `${root.replace(/\\/g, '/')}/engine/$1worker.ts` },
      { find: /^@voxel\/engine$/, replacement: `${root.replace(/\\/g, '/')}/engine/index.ts` }
    ] }, appType: 'custom', logLevel: 'error',
    server: { middlewareMode: true, hmr: false, watch: null, ws: false }, optimizeDeps: { noDiscovery: true }
  });
  t.after(() => server.close());
  return Promise.all(paths.map((path) => server.ssrLoadModule(path)));
}

const CHANNELS = { R8UI: 1, R32UI: 1, RG32UI: 2, RGBA32UI: 4 };

/** Um "renderer" cujas texturas 3D ficam na memoria. `writes` conta os envios. */
export function fakeRenderer() {
  let bound = null;
  const properties = new Map();
  const gl = new Proxy({
    writes: [],
    createTexture: () => ({}),
    deleteTexture() {},
    getParameter: () => 2048,
    getError: () => 0,
    texStorage3D(_target, _levels, format, w, h, d) {
      const n = CHANNELS[format];
      Object.assign(bound, { format, w, h, d, n, data: new Uint32Array(w * h * d * n) });
    },
    texParameteri() {},
    pixelStorei() {},
    texSubImage3D(_target, _level, x, y, z, w, h, d, _format, _type, src) {
      const t = bound;
      if (x < 0 || y < 0 || z < 0 || x + w > t.w || y + h > t.h || z + d > t.d) {
        throw new Error(`escrita fora da textura ${t.format}: ${[x, y, z, w, h, d]}`);
      }
      if (src.length !== w * h * d * t.n) throw new Error('tamanho errado');
      let i = 0;
      for (let c = 0; c < d; c++) for (let b = 0; b < h; b++) {
        const at = (((z + c) * t.h + y + b) * t.w + x) * t.n;
        for (let a = 0; a < w * t.n; a++) t.data[at + a] = src[i++];
      }
      gl.writes.push(t.format);
    }
  }, { get: (o, k) => k in o ? o[k] : k });
  return {
    gl,
    getContext: () => gl,
    state: { bindTexture: (_type, tex) => { bound = tex; } },
    properties: { get: (key) => {
      if (!properties.has(key)) properties.set(key, {});
      return properties.get(key);
    } }
  };
}

/** Le o mundo como o shader le: indirecao, mascara, regiao e atlas, com o toro. */
export function gpuReader(renderer, map, isWet = () => false) {
  const tex = (t) => renderer.properties.get(t.texture).__webglTexture;
  const ind = tex(map.indirection), atlas = tex(map.atlas), masks = tex(map.masks), regions = tex(map.regions);
  const mod = (a, n) => ((a % n) + n) % n;
  const at = (t, x, y, z, c = 0) => t.data[((z * t.h + y) * t.w + x) * t.n + c];

  return (x, y, z) => {
    const [bx, by, bz] = [x >> 3, y >> 3, z >> 3];
    const [wx, wy, wz] = [mod(bx, map.nx), mod(by, map.ny), mod(bz, map.nz)];
    const cell = at(ind, wx, wy, wz);
    const bit = ((bz & 3) << 4) | ((by & 3) << 2) | (bx & 3);
    const flag = (c) => (at(regions, wx >> 2, wy >> 2, wz >> 2, c + (bit >> 5)) >>> (bit & 31)) & 1;
    const wet = (cell & 0x20000000) !== 0, noSolid = (cell & 0x10000000) !== 0;
    if (flag(0) !== (cell === 0 || noSolid ? 0 : 1) ||
        flag(2) !== (wet ? 1 : 0)) {
      throw new Error(`regiao discorda do brick ${bx},${by},${bz}`);
    }
    // Ar: vazio, ou a margem para dentro da qual o vento empurra uma folha ou uma planta.
    if (cell === 0 || cell === 0x08000000 || cell === 0x02000000) return -1;
    if (cell >= 0x80000000) {
      if (wet !== isWet(cell & 0xff)) throw new Error('marca de agua errada num brick uniforme');
      return cell & 0xff;
    }

    const [sx, sy, sz] = [cell & 255, (cell >>> 8) & 255, (cell >>> 16) & 127];
    const [vx, vy, vz] = [x & 7, y & 7, z & 7];
    const vbit = ((vz & 3) << 4) | ((vy & 3) << 2) | (vx & 3);
    const word = at(masks, sx * 2 + (vy >> 2), sy * 2 + (vz >> 2), sz, (vx >> 2) * 2 + (vbit >> 5));
    const solid = (word >>> (vbit & 31)) & 1;
    const id = at(atlas, sx * 8 + vx, sy * 8 + vy, sz * 8 + vz);
    if (id !== 255 && !isWet(id) && noSolid) throw new Error(`solido escondido em ${x},${y},${z}`);
    if (isWet(id) && !wet) throw new Error(`agua num brick sem a marca, em ${x},${y},${z}`);
    if (solid !== (id === 255 || isWet(id) ? 0 : 1)) throw new Error(`mascara discorda do atlas em ${x},${y},${z}`);
    return id === 255 ? -1 : id;
  };
}

/** Aleatorio com semente: a falha se repete. */
export function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
