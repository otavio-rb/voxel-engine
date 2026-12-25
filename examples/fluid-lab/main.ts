import {
  AmbientLight, BoxGeometry, Color, DirectionalLight, InstancedMesh, Matrix4, MeshLambertMaterial, Scene,
  WebGLRenderer
} from 'three';
import { createOrbitCameraRig } from '@voxel/engine';
import { CELL_METERS, DEPTH, FloodModel, HEIGHT, WIDTH } from './floodModel';

/** Quanto do quadro a simulacao pode gastar, em ms, na velocidade maxima. */
const STEP_BUDGET_MS = 8;
const MAX_WATER_CELLS = 48_000;
/** Lamina que recebe a cor mais escura, em celulas. */
const DEEP = 12;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('scene');
const breakButton = $<HTMLButtonElement>('break');
const inflow = $<HTMLInputElement>('inflow');
const speed = $<HTMLSelectElement>('speed');

const renderer = new WebGLRenderer({ canvas, antialias: true });
const scene = new Scene();
scene.background = new Color(0x10161f);
const rig = createOrbitCameraRig(canvas, {
  target: [WIDTH * 0.5, 8, DEPTH / 2], distance: 105, minDistance: 25, maxDistance: 260
});
scene.add(new AmbientLight(0xffffff, 1.3));
const sun = new DirectionalLight(0xffffff, 2.4);
sun.position.set(-60, 120, 40);
scene.add(sun);

const box = new BoxGeometry(1, 1, 1);
const matrix = new Matrix4();
const tint = new Color();

/** Uma caixa por coluna de terreno: o relevo nao muda, entao isto e montado uma vez. */
const terrain = new InstancedMesh(box, new MeshLambertMaterial(), WIDTH * DEPTH);
const dam = new InstancedMesh(box, new MeshLambertMaterial({ color: 0xc3c9d1 }), 2 * DEPTH * HEIGHT);
const water = new InstancedMesh(box, new MeshLambertMaterial(), MAX_WATER_CELLS);
// As instancias mudam a cada passo, e o volume que as contem nao: o corte por camera so erraria.
water.frustumCulled = dam.frustumCulled = false;
scene.add(terrain, dam, water);

const depth = new Float32Array(WIDTH * DEPTH);
const shallowColor = new Color(0xa8d8ff), deepColor = new Color(0x0b3f8a);
const lowColor = new Color(0x6f8f55), highColor = new Color(0xb9a77e);
const format = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

let model = new FloodModel();
let stepMs = 0;

function place(mesh: InstancedMesh, i: number, x: number, y: number, z: number, height: number): void {
  matrix.makeScale(1, height, 1).setPosition(x + 0.5, y + height / 2, z + 0.5);
  mesh.setMatrixAt(i, matrix);
}

function drawTerrain(): void {
  model.ground.forEach((height, i) => {
    place(terrain, i, i % WIDTH, 0, Math.floor(i / WIDTH), height);
    terrain.setColorAt(i, tint.lerpColors(lowColor, highColor, height / HEIGHT));
  });
}

function drawDam(): void {
  let n = 0;
  for (let z = 0; z < DEPTH; z++) for (let x = 0; x < WIDTH; x++) for (let y = 0; y < HEIGHT; y++) {
    if (model.isDam(x, y, z)) place(dam, n++, x, y, z, 1);
  }
  dam.count = n;
  dam.instanceMatrix.needsUpdate = true;
}

/** Um cubo por celula de agua que alguem pode ver, com a altura do nivel dela. */
function drawWater(): void {
  const { fluid, ground } = model;
  let n = 0;
  for (let z = 0; z < DEPTH; z++) for (let x = 0; x < WIDTH; x++) {
    const at = z * WIDTH + x;
    if (depth[at] === 0) continue;
    tint.lerpColors(shallowColor, deepColor, Math.min(1, depth[at] / DEEP));
    for (let y = ground[at]; y < HEIGHT && n < MAX_WATER_CELLS; y++) {
      const level = fluid.levelAt(x, y, z);
      if (level <= 0) continue;
      const hidden = [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]
        .every(([dx, dy, dz]) => fluid.levelAt(x + dx, y + dy, z + dz) !== 0 || fluid.idAt(x + dx, y + dy, z + dz) >= 0);
      if (hidden) continue;
      const covered = fluid.levelAt(x, y + 1, z) > 0;
      place(water, n, x, y, z, covered ? 1 : Math.max(0.08, level / 255));
      water.setColorAt(n++, tint);
    }
  }
  water.count = n;
  water.instanceMatrix.needsUpdate = true;
  if (water.instanceColor) water.instanceColor.needsUpdate = true;
}

function showMeasures(): void {
  const m = model.measure(depth);
  $('volume').textContent = `${format.format(m.volume)} m³`;
  $('area').textContent = `${format.format(m.floodedArea)} m²`;
  $('depth').textContent = `${format.format(m.maxDepth)} m`;
  $('drained').textContent = `${format.format(m.drained)} m³`;
  $('emitted').textContent = `${format.format(m.emitted)} m³`;
  $('balance').textContent = `${format.format(Math.abs(m.balance))} m³`;
  $('cost').textContent = `Passo ${format.format(model.steps)}, ${stepMs.toFixed(1)} ms cada, ${model.fluid.activeCount} blocos de 8³ acordados.`;
}

function advance(): void {
  const steps = Number(speed.value);
  if (steps === 0) return;
  const started = performance.now();
  let done = 0;
  while (done < steps && performance.now() - started < STEP_BUDGET_MS) { model.step(); done++; }
  stepMs += ((performance.now() - started) / done - stepMs) * 0.05;
}

function reset(): void {
  model = new FloodModel();
  breakButton.disabled = false;
  inflow.checked = false;
  refresh();
  drawDam();
}

function refresh(): void {
  model.depths(depth);
  drawWater();
  showMeasures();
}

breakButton.addEventListener('click', () => {
  model.breakDam();
  breakButton.disabled = true;
  drawDam();
});
inflow.addEventListener('change', () => model.setInflow(inflow.checked));
$('reset').addEventListener('click', reset);

function resize(): void {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  rig.setAspect(innerWidth, innerHeight);
}
addEventListener('resize', resize);

let frame = 0;
renderer.setAnimationLoop(() => {
  advance();
  // O desenho le milhares de celulas; a simulacao continua em todo quadro.
  if (frame++ % 3 === 0) refresh();
  rig.update();
  renderer.render(scene, rig.camera);
});

resize();
drawTerrain();
reset();
