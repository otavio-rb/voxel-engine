/** Por thread: cada chunk worker tem a sua copia, entregue por `ProceduralWorld.setGeneratorData`. */
const entries = new Map<string, unknown>();

/** O ultimo dado entregue com este nome, ou `undefined` se ainda nao chegou nenhum. */
export function generatorData<T = unknown>(name: string): T | undefined {
  return entries.get(name) as T | undefined;
}

export function receiveGeneratorData(name: string, data: unknown): void {
  entries.set(name, data);
}
