import type { Vector3 } from 'three';
import { isTrunk } from '../content/world/palette';

interface Section { y: number; x: number; z: number; radius: number; cells: Array<readonly [number, number]> }

/** Quanto do tronco e preciso cortar para o resto ceder. */
const ENOUGH = 0.34;

/**
 * Derruba arvores a golpes. O tronco tem varios voxels de grossura, e um pincel parado na mira so abria um
 * furo nele, com a copa de pe em duas lascas: aqui, cortado um terco da grossura, o resto cede no mesmo golpe.
 */
export class Felling {
  private section: Section | null = null;

  /** `s` = voxels por metro. */
  constructor(private readonly blockAt: (x: number, y: number, z: number) => number, private readonly s: number) {}

  /** Um golpe em `at`, de esfera `center` e `radius`: aumenta a esfera se o tronco cede. Devolve se cedeu. */
  public chop(edit: { center: Vector3; radius: number }, at: { x: number; y: number; z: number }): boolean {
    if (!isTrunk(this.blockAt(at.x, at.y, at.z))) return false;
    const { s } = this;
    let cut = this.section;
    if (!cut || Math.abs(at.y - cut.y) > 0.5 * s || Math.hypot(at.x + 0.5 - cut.x, at.z + 0.5 - cut.z) > cut.radius + 1) cut = this.section = this.measure(at.x, at.y, at.z);
    if (!cut) return false;
    const { center, radius } = edit, dy = (cut.y + 0.5 - center.y) ** 2;
    let left = 0;
    for (const [x, z] of cut.cells) {
      if ((x + 0.5 - center.x) ** 2 + (z + 0.5 - center.z) ** 2 + dy >= radius ** 2 && isTrunk(this.blockAt(x, cut.y, z))) left++;
    }
    if (left > cut.cells.length * (1 - ENOUGH)) return false;
    this.section = null;
    center.set(cut.x, cut.y + 0.5, cut.z);
    edit.radius = Math.max(radius, cut.radius + 1);
    return true;
  }

  /** O corte do tronco na altura `y`, ou `null` se ele se espalha demais para ser um: raizes, ou um tronco deitado. */
  private measure(x0: number, y: number, z0: number): Section | null {
    const cells: Array<readonly [number, number]> = [[x0, z0]], seen = new Set([`${x0},${z0}`]), most = 1.1 * this.s;
    let x = 0, z = 0;
    for (let i = 0; i < cells.length; i++) {
      const [cx, cz] = cells[i];
      if (Math.hypot(cx - x0, cz - z0) > most * 2) return null;
      x += cx + 0.5; z += cz + 0.5;
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const key = `${cx + dx},${cz + dz}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (isTrunk(this.blockAt(cx + dx, y, cz + dz))) cells.push([cx + dx, cz + dz]);
      }
    }
    x /= cells.length; z /= cells.length;
    const radius = Math.max(...cells.map(([cx, cz]) => Math.hypot(cx + 0.5 - x, cz + 0.5 - z))) + 0.5;
    return radius > most ? null : { y, x, z, radius, cells };
  }
}
