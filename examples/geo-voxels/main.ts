import EngineWorker from './workers/engine.worker.ts?worker';
import { WORLD_DESCRIPTIONS } from '../shared/content/worldDescriptions';
import { GamePage } from '../shared/ui/GamePage';
import { registerBlocks } from './content/blocks';
import { clearGeoCache, type GeoStatusPayload } from './content/generators/Google3DTilesVoxelizer';
import { WorldType } from './types';
import { GEO_UI } from './ui/options';

registerBlocks();

const page = new GamePage({
  worker: new EngineWorker(),
  defaultWorld: WorldType.PaulistaMasp,
  descriptions: {
    ...WORLD_DESCRIPTIONS,
    [WorldType.PaulistaMasp]: 'Av. Paulista / MASP (Google 3D Tiles): Reconstrução 3D fotogramétrica real dos pórticos vermelhos e Vão Livre do MASP, árvores do Parque Trianon e arranha-céus da Avenida Paulista.',
    [WorldType.Trianon]: 'Parque Trianon & Paulista (Google 3D Tiles): Mata Atlântica preservada do Parque Tenente Siqueira Campos cercada pelas torres da Avenida Paulista.',
    [WorldType.Cristo]: 'Cristo Redentor • Corcovado (Google 3D Tiles): Topo do Morro do Corcovado e monumento do Cristo Redentor no Rio de Janeiro.',
    [WorldType.Congresso]: 'Congresso Nacional • Brasília (Google 3D Tiles): Eixo Monumental, cúpulas e torres gêmeas de Oscar Niemeyer em Brasília.',
    [WorldType.Standard]: 'Mundo padrão: 17 biomas que se misturam sem degrau: florestas de carvalho, bétula, outono e cerejeiras, taiga, selva, savana, pântano, campos de flores, deserto com oásis, cânion de terracota, tundra, geleira, montanhas e vulcões.'
  },
  ui: GEO_UI,
  labels: {
    flight: 'Criativo (Voo)',
    flightHint: 'Voo livre e blocos infinitos',
    shaders: 'Sombras: ',
    stats: 'HUD Desempenho: '
  }
});
(window as any).game = page;

const bannerEl = document.getElementById('geo-status-banner');
const textEl = document.getElementById('geo-status-text');
const fillEl = document.getElementById('geo-status-fill');

if (typeof BroadcastChannel !== 'undefined') {
  const ch = new BroadcastChannel('geo-voxels-status');
  ch.onmessage = (e: MessageEvent<GeoStatusPayload>) => {
    const msg = e.data;
    if (!msg) return;
    if (bannerEl) bannerEl.style.display = 'block';
    if (textEl) textEl.textContent = msg.text;
    if (fillEl) fillEl.style.width = `${Math.max(5, Math.min(100, msg.progress))}%`;
    if (msg.phase === 'ready' || msg.phase === 'error') {
      page.ui.addChatMessage(`[Google 3D Tiles] ${msg.text}`);
      if (msg.phase === 'ready' && bannerEl) {
        setTimeout(() => {
          bannerEl.style.display = 'none';
        }, 3500);
      }
    }
  };
}

document.getElementById('btn-clear-geo-cache')?.addEventListener('click', async () => {
  await clearGeoCache();
  window.location.reload();
});
