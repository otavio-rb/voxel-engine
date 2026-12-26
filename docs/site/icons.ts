/**
 * Os desenhos dos capitulos: cubos isometricos com a mesma projecao, luz e cores do logo.
 * Cada voxel e `[x, y, z, cor]`, com `y` para cima e a camera olhando de `+x +y +z`.
 */
type Voxel = [x: number, y: number, z: number, color: keyof typeof COLORS];

/** Topo, lado esquerdo e lado direito. */
const COLORS = {
  grass: ['#7be38a', '#b07a4a', '#7e5232'],
  dirt: ['#c98f5c', '#a06c40', '#70482b'],
  stone: ['#d3cbc2', '#a2988e', '#776e66'],
  water: ['#8fd8ff', '#4fa9de', '#3480b3'],
  light: ['#fff1a8', '#f5cb52', '#cf9c2c'],
  skin: ['#ffd9b8', '#eab58b', '#c48d64'],
  shirt: ['#ff9d85', '#e56f56', '#b84f3a'],
  leaf: ['#7be38a', '#54bd66', '#3a934b']
} as const;

const ICONS: Record<string, Voxel[]> = {
  start: [[0, 0, 0, 'grass']],
  page: [[0, 0, 0, 'stone'], [1, 0, 0, 'stone'], [2, 0, 0, 'stone'], [0, 1, 0, 'water'], [1, 1, 0, 'water'], [2, 1, 0, 'water'], [0, 2, 0, 'stone'], [1, 2, 0, 'stone'], [2, 2, 0, 'stone']],
  engine: [[0, 0, 0, 'stone'], [1, 0, 0, 'stone'], [0, 0, 1, 'stone'], [1, 0, 1, 'stone'], [0, 1, 0, 'light']],
  blocks: [[0, 0, 0, 'water'], [1, 0, 0, 'shirt'], [0, 0, 1, 'light'], [0, 1, 0, 'grass']],
  chunks: [[0, 0, 0, 'dirt'], [1, 0, 0, 'dirt'], [0, 0, 1, 'dirt'], [1, 0, 1, 'grass'], [0, 1, 0, 'grass'], [1, 1, 0, 'grass'], [0, 1, 1, 'grass']],
  world: [[0, 0, 0, 'dirt'], [1, 0, 0, 'grass'], [2, 0, 0, 'grass'], [0, 0, 1, 'grass'], [1, 0, 1, 'grass'], [2, 0, 1, 'water'], [0, 0, 2, 'grass'], [1, 0, 2, 'water'], [2, 0, 2, 'water'], [0, 1, 0, 'grass']],
  player: [[0, 0, 0, 'water'], [0, 1, 0, 'shirt'], [0, 2, 0, 'skin']],
  fluids: [[0, 0, 0, 'stone'], [0, 1, 0, 'water'], [1, 0, 0, 'water'], [0, 0, 1, 'water']],
  rendering: [[0, 0, 0, 'shirt'], [1, 0, 0, 'leaf'], [2, 0, 0, 'water']],
  performance: [[0, 0, 2, 'grass'], [0, 0, 1, 'dirt'], [0, 1, 1, 'grass'], [0, 0, 0, 'dirt'], [0, 1, 0, 'dirt'], [0, 2, 0, 'grass']],
  applications: [[0, 0, 0, 'stone'], [0, 1, 0, 'stone'], [0, 2, 0, 'stone'], [1, 0, 0, 'grass'], [0, 0, 1, 'grass'], [1, 0, 1, 'grass']]
};

export function chapterIcon(name: string): string {
  const voxels = ICONS[name];
  if (!voxels) throw new Error(`capítulo sem desenho: ${name}`);
  const project = (x: number, y: number, z: number) => [(x - z) * 8.66, (x + z) * 5 - y * 10] as const;
  const xs: number[] = [], ys: number[] = [];

  // De tras para a frente: o voxel mais perto da camera cobre os outros.
  const faces = [...voxels].sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2]).flatMap(([x, y, z, color]) => {
    const quad = (corners: number[][], fill: string) => {
      const points = corners.map(([dx, dy, dz]) => project(x + dx, y + dy, z + dz));
      for (const [px, py] of points) xs.push(px), ys.push(py);
      return `<path fill="${fill}" stroke="${fill}" d="M${points.map((p) => p.map((n) => +n.toFixed(2)).join(' ')).join('L')}z"/>`;
    };
    const [top, left, right] = COLORS[color];
    return [
      quad([[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]], top),
      quad([[0, 0, 1], [0, 1, 1], [1, 1, 1], [1, 0, 1]], left),
      quad([[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], right)
    ];
  });
  const left = Math.min(...xs), top = Math.min(...ys), w = Math.max(...xs) - left, h = Math.max(...ys) - top;
  const size = Math.max(w, h);
  const box = [left - (size - w) / 2, top - (size - h) / 2, size, size].map((n) => +n.toFixed(2)).join(' ');
  return `<svg viewBox="${box}" aria-hidden="true" stroke-width=".3" stroke-linejoin="round">${faces.join('')}</svg>`;
}
