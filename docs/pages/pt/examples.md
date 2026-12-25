Todos rodam com `npm run dev`, na porta 5173.

| Exemplo | Endereço | O que ensina |
| --- | --- | --- |
| Lidar | `/examples/lidar/` | Dados reais, medidas e volume enviado aos workers |
| Laboratório de fluidos | `/examples/fluid-lab/` | Simulação fora de um mundo, com câmera orbital |
| Geo-voxels | `/examples/geo-voxels/` | Carregamento assíncrono a partir do Google 3D Tiles |
| Tiny-voxels | `/examples/tiny-voxels/` | Voxels de 4 cm, raymarch, escultura e fluidos |
| Jogo | `/` | Dimensões, clima, criaturas, interface e multiplayer |

## Lidar

Aplicação pequena, em um arquivo por responsabilidade. É o melhor ponto de partida para mostrar dados seus. Ver [Aplicações práticas](practical#lidar-de-drone).

## Laboratório de fluidos

Usa o simulador e o Three.js, sem engine worker. Ver [Simulação de fluidos](fluid-simulation).

## Geo-voxels

Avenida Paulista, Parque Trianon, Cristo Redentor e Congresso Nacional em voxels de 1 m. Precisa de uma chave do Google Maps com a Map Tiles API ativa, em um arquivo `.env`:

```
VITE_GOOGLE_MAPS_API_KEY=sua-chave
```

Ver [Carregamento assíncrono](async-loading#area-inteira-o-geo-voxels).

## Tiny-voxels

Mundo procedural com 25 voxels por metro. A variável `VITE_VOXELS_PER_METER` troca a resolução. As decisões de memória e de alcance estão explicadas em `examples/tiny-voxels/README.md`.

## Jogo

Usa quase tudo da engine: dimensões, geradores, entidades, efeitos e comandos próprios. O servidor de multiplayer é separado:

```
npm run server
```

Ele retransmite posições e edições por WebSocket. É parte do exemplo, e não da engine.
