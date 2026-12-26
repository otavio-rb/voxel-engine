# Geo-voxels

Lugares reais em voxels de 1 m, a partir do **Google Photorealistic 3D Tiles**. É o exemplo de carregamento assíncrono da engine: os voxels vêm da rede, e a página mostra o progresso enquanto isso.

## Rodar

1. Crie uma chave da Map Tiles API no console do Google Cloud.
2. Na raiz do repositório, crie um arquivo `.env` com ela:

   ```
   VITE_GOOGLE_MAPS_API_KEY=sua-chave
   ```

3. Rode `npm run dev` e abra `http://localhost:5173/examples/geo-voxels/`.

Sem a chave, o exemplo mostra um volume simples de reserva.

A chave vai para o código que o navegador baixa. Restrinja-a aos seus domínios, defina um limite de uso e não envie o `.env` ao repositório. Confira também os termos do Google sobre guardar tiles em cache.

## Como funciona

1. O chunk worker espera o volume do lugar escolhido antes de passar o trabalho à engine.
2. O código desce a árvore de tiles, baixa até 16 arquivos por vez e converte os triângulos em voxels, com a cor da foto.
3. O volume, de 300 × 300 m por 160 m de altura, fica guardado no IndexedDB. Na próxima visita ele abre sem rede.
4. O gerador lê o volume pronto.

A área é baixada inteira. O exemplo não busca regiões novas enquanto o usuário anda. A página **Carregamento assíncrono** da documentação, em `/docs/async-voxels/`, mostra como fazer isso.

## Outros lugares

Os lugares ficam em `GEO_PRESETS`, em `content/generators/Google3DTilesVoxelizer.ts`: Avenida Paulista e MASP, Parque Trianon, Cristo Redentor e Congresso Nacional. Para somar outro, adicione uma entrada com `id`, nome e coordenadas.

| Arquivo | Papel |
| --- | --- |
| `content/generators/Google3DTilesVoxelizer.ts` | Download, conversão em voxels e cache |
| `workers/chunk.worker.ts` | Espera os dados antes de gerar cada chunk |
| `content/geoPalette.ts` | Cores das fotos traduzidas em blocos |
