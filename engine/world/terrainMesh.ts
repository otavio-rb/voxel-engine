import { BufferAttribute, BufferGeometry, Mesh, Sphere, type ShaderMaterial } from 'three';
import type { PackedGeometry } from '../types';

/**
 * A malha de um chunk, para um material de `createTerrainMaterials`. Ela nasce na origem: quem
 * chama poe `position` no canto do chunk. A escala e o que desfaz a unidade dos vertices.
 */
export function terrainMesh(data: PackedGeometry, material: ShaderMaterial): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(data.positions, 4));
  geometry.setAttribute('tint', new BufferAttribute(data.tint, 4, true));
  geometry.setAttribute('shade', new BufferAttribute(data.shade, 4, true));
  geometry.setIndex(new BufferAttribute(data.indices, 1));

  // A caixa ja veio pronta. Uma unidade de folga cobre as ondas da agua.
  const { min, max, unit } = data;
  const sphere = geometry.boundingSphere = new Sphere();
  sphere.center.set(min[0] + max[0], min[1] + max[1], min[2] + max[2]).multiplyScalar(unit / 2);
  sphere.radius = (Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2 + 1) * unit;

  const mesh = new Mesh(geometry, material);
  mesh.scale.setScalar(1 / unit);
  return mesh;
}
