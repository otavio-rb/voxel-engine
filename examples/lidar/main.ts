import { VoxelEngine } from '@voxel/engine';
import EngineWorker from './workers/engine.worker.ts?worker';
import { CLASSES, type ColorMode } from './settings';
import type { LoadedEvent, LoadRequest, MeasureEvent } from './plugin';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('scene');
const status = $('status');
const cell = $<HTMLSelectElement>('cell');
const color = $<HTMLSelectElement>('color');

const engine = new VoxelEngine({ canvas, worker: new EngineWorker() });
const number = new Intl.NumberFormat('pt-BR');
const meters = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Palacio de Belas-Artes de Sao Francisco, do levantamento publico da USGS. Ver public/geo/README.md. */
const SAMPLE = '/geo/palace-of-fine-arts.las.gz';

let buffer: ArrayBuffer | null = null;

function load(): void {
  if (!buffer) return;
  status.textContent = 'Convertendo pontos em voxels…';
  engine.send<LoadRequest>('lidar:load', { buffer, cell: Number(cell.value) });
}

async function openSample(): Promise<void> {
  $('source').textContent = 'Palácio de Belas-Artes, São Francisco (USGS)';
  status.textContent = 'Baixando o levantamento…';
  const response = await fetch(SAMPLE);
  if (!response.ok) {
    status.textContent = 'Não foi possível baixar o levantamento de exemplo.';
    return;
  }
  const bytes = await response.arrayBuffer();
  // Alguns servidores ja entregam o .gz aberto: decide pela assinatura.
  const zipped = new DataView(bytes).getUint16(0) === 0x1f8b;
  buffer = zipped
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : bytes;
  load();
}

async function open(file: File): Promise<void> {
  buffer = await file.arrayBuffer();
  $('source').textContent = file.name;
  load();
}

engine.on<LoadedEvent>('lidar:loaded', ({ points, voxels, dropped, size, cell: side, ms }) => {
  const [width, height, depth] = size.map((n) => meters(n * side));
  status.textContent =
    `${number.format(points)} pontos viraram ${number.format(voxels)} voxels em ${number.format(Math.round(ms))} ms. ` +
    `Área de ${width} × ${depth} m, com ${height} m de altura.` +
    (dropped ? ` ${number.format(dropped)} pontos passaram da altura máxima e ficaram de fora: use um voxel maior.` : '');
});
engine.on<{ message: string }>('lidar:error', ({ message }) => { status.textContent = message; });
engine.on<MeasureEvent>('lidar:measure', ({ east, north, altitude, distance }) => {
  $('measure').textContent = `E ${meters(east)}  N ${meters(north)}  Alt ${meters(altitude)} m` +
    (distance === null ? '' : `  ·  ${meters(distance)} m do ponto anterior`);
});

$<HTMLInputElement>('file').addEventListener('change', (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) void open(file);
});
$('sample').addEventListener('click', () => void openSample());
cell.addEventListener('change', load);
color.addEventListener('change', () => {
  $('legend').hidden = color.value !== 'class';
  engine.send<ColorMode>('lidar:color', color.value as ColorMode);
});
canvas.addEventListener('click', () => void engine.lockPointer());
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files[0];
  if (file) void open(file);
});

for (const { label, color: rgb } of CLASSES) {
  const item = document.createElement('li');
  item.style.setProperty('--swatch', `#${rgb.toString(16).padStart(6, '0')}`);
  item.textContent = label;
  $('legend').append(item);
}

// Em vez de `engine.start`, que tambem poe o jogador no chao perto do ponto inicial: aqui quem
// posiciona a camera e o plugin, por cima do levantamento.
engine.sendCommand('/start');
engine.sendCommand('/shaders', ['low', '--silent']);
void openSample();
