import { customGenerator } from '@voxel/engine/chunk-worker';

export interface Scan {
  size: [number, number, number];
  data: Int16Array;
}

export const scanGenerator = (scan: Scan) => customGenerator({
  id: 'scan',
  materials: { soft: 1, bone: 2 },
  sample({ x, y, z }) {
    const [width, height, depth] = scan.size;
    if (x < 0 || y < 0 || z < 0 || x >= width || y >= height || z >= depth) return null;
    const value = scan.data[(y * depth + z) * width + x];
    if (value < -200) return null;
    return { density: 1, material: value > 300 ? 'bone' : 'soft' };
  }
});
