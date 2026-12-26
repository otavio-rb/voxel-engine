# Dados geográficos

Baixados uma vez, preparados e guardados aqui. Nenhum deles é buscado na rede quando a página abre, e nenhum vem do Google.

| Arquivo | Lugar | Fonte | Licença |
| --- | --- | --- | --- |
| `paulista.voxels.gz` | Avenida Paulista, 400 × 400 m, colunas de 50 cm | [Prefeitura Municipal de São Paulo (PMSP) LiDAR Point Cloud](https://registry.opendata.aws/pmsp-lidar), 2017, acessado em 26/12/2026 | GPL-3.0 |
| | nomes, ruas, faixas e ciclovia | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), pelo Overture Maps 2026-12-16 | ODbL |
| `palace-of-fine-arts.las.gz` | Palácio de Belas-Artes, São Francisco, um ponto por voxel de 25 cm | [USGS 3DEP](https://registry.opendata.aws/usgs-lidar/), `CA_SanFrancisco_1_B23`, 2023 | domínio público |
| | separação entre construção e árvore | plantas do © OpenStreetMap contributors | ODbL |
| `paulista.json` | plantas de prédios e ruas em volta do MASP | © OpenStreetMap contributors | ODbL |

As licenças acima valem para os dados, e não para o código do repositório.

Para refazer os arquivos, ou preparar outro lugar:

```bash
pip install -r scripts/geo/requirements.txt
python scripts/geo/paulista.py
python scripts/geo/palace.py
```
