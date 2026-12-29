import { Group, type Material, type Mesh, type Object3D } from 'three';

/** Libera a geometria e os materiais de um objeto e de tudo que esta dentro dele. As texturas ficam. */
export function releaseObject(root: Object3D): void {
  root.traverse((child) => {
    const { geometry, material } = child as Partial<Mesh>;
    geometry?.dispose();
    for (const m of ([] as Array<Material | undefined>).concat(material)) m?.dispose();
  });
}

/**
 * Algo com geometria propria que vive ao lado dos voxels: um `Group` do Three.js com ciclo de vida.
 * A profundidade e a mesma do terreno, por malha ou por raymarch, entao um cobre o outro.
 *
 * Para algo que colide com o mundo, use `Entity`.
 */
export abstract class SceneObject extends Group {
  public isDisposed = false;

  /** Uma vez por tick. Pode chamar `dispose` para sair de cena. */
  public abstract update(dtSeconds: number): void;

  /** Sai de cena e libera a memoria da placa de video. Chamar de novo nao faz nada. */
  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.removeFromParent();
    releaseObject(this);
    this.release();
  }

  /** O que `dispose` nao alcanca por nao estar dentro do objeto: materiais guardados, linhas soltas. */
  protected release(): void {}
}

/** Os objetos de um tipo. Percorrer da so os que ainda estao em cena. */
export class SceneObjects<T extends SceneObject> implements Iterable<T> {
  private readonly items = new Set<T>();

  constructor(private readonly parent: Object3D) {}

  public add(object: T): T {
    this.items.add(object);
    this.parent.add(object);
    return object;
  }

  public update(dtSeconds: number): void {
    for (const item of this.items) {
      if (!item.isDisposed) item.update(dtSeconds);
      if (item.isDisposed) this.items.delete(item);
    }
  }

  public clear(): void {
    for (const item of this.items) item.dispose();
    this.items.clear();
  }

  public get size(): number {
    return [...this].length;
  }

  public *[Symbol.iterator](): Iterator<T> {
    for (const item of this.items) if (!item.isDisposed) yield item;
  }
}
