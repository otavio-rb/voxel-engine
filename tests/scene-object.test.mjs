// Objetos com geometria propria ao lado dos voxels: entram, atualizam, saem e liberam a memoria.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Points } from 'three';
import { loadEngine } from './helpers.mjs';

test('objeto de cena: sai uma vez so, libera o que esta dentro e o que guardou', async (t) => {
  const [{ SceneObject, SceneObjects }] = await loadEngine(t, '/engine/entities/SceneObject.ts');
  const freed = [];
  const watch = (name, resource) => { resource.addEventListener('dispose', () => freed.push(name)); return resource; };
  class Probe extends SceneObject {
    seconds = 0;
    spare = watch('guardado', new MeshBasicMaterial());
    constructor(life) {
      super();
      this.life = life;
      const inner = new Group();
      inner.add(new Points(watch('pontos', new BoxGeometry()), watch('mat pontos', new MeshBasicMaterial())));
      this.add(new Mesh(watch('malha', new BoxGeometry()), [watch('mat a', new MeshBasicMaterial()), watch('mat b', new MeshBasicMaterial())]), inner);
    }
    update(dt) { this.seconds += dt; if (this.seconds >= this.life) this.dispose(); }
    release() { this.spare.dispose(); }
  }

  const scene = new Group(), objects = new SceneObjects(scene);
  const short = objects.add(new Probe(1)), long = objects.add(new Probe(9));
  assert.deepEqual(scene.children, [short, long]);
  objects.update(0.5);
  assert.deepEqual([objects.size, freed.length], [2, 0]);

  objects.update(0.5);
  assert.deepEqual([...objects], [long]);
  assert.deepEqual(scene.children, [long]);
  assert.deepEqual(freed.sort(), ['guardado', 'malha', 'mat a', 'mat b', 'mat pontos', 'pontos']);
  short.dispose();
  assert.equal(freed.length, 6, 'descartar de novo nao faz nada');

  long.dispose();
  assert.equal(objects.size, 0, 'quem saiu por conta propria ja nao aparece');
  objects.update(1);
  assert.equal(long.seconds, 1, 'nem atualiza');
  objects.add(new Probe(9));
  objects.clear();
  assert.deepEqual([objects.size, scene.children.length], [0, 0]);
});
