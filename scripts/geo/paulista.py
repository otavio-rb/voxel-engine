"""Gera public/geo/paulista.voxels.gz: 400 x 400 m da Avenida Paulista, em colunas de 50 cm.

A forma vem do lidar da Prefeitura de Sao Paulo; nomes, ruas e faixas, do OpenStreetMap.

    pip install -r scripts/geo/requirements.txt && python scripts/geo/paulista.py
"""
import gzip
import json
import struct
from pathlib import Path

import numpy as np
import pyproj
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from shapely import wkb
from shapely.geometry import Polygon

from open_data import CLASS, INTENSITY, SAO_PAULO, X, Y, Z, read_map, read_points

LAT, LON, HALF, CELL = -23.561414, -46.655882, 200, 0.5
AREA = (-46.6580, -23.5634, -46.6538, -23.5594)
N = int(2 * HALF / CELL)
OUT = Path(__file__).resolve().parents[2] / 'public/geo/paulista.voxels.gz'

utm = pyproj.Transformer.from_crs(4326, 31983, always_xy=True).transform
CENTER = utm(LON, LAT)
points = read_points(SAO_PAULO, CENTER, HALF)
column = (points[:, X] / CELL).astype(int).clip(0, N - 1)
row = (N - 1 - (points[:, Y] / CELL).astype(int)).clip(0, N - 1)
height, kind = points[:, Z], points[:, CLASS].astype(int)


# --- Ferramentas de grade
def extreme(kinds, ufunc):
    """A maior ou a menor altura por coluna, e onde houve medida."""
    grid, chosen = np.full((N, N), -1e9 if ufunc is np.maximum else 1e9), np.isin(kind, kinds)
    ufunc.at(grid, (row[chosen], column[chosen]), height[chosen])
    return grid, abs(grid) < 1e8


def fill(grid, known):
    """Copia a medida mais proxima para as colunas sem medida."""
    return grid[tuple(nd.distance_transform_edt(~known, return_distances=False, return_indices=True))]


def raster(shapes, values=None):
    image = Image.new('I', (N, N), 0)
    draw = ImageDraw.Draw(image)
    for i, shape in enumerate(shapes):
        for part in getattr(shape, 'geoms', [shape]):
            draw.polygon([((x - CENTER[0] + HALF) / CELL, (HALF - y + CENTER[1]) / CELL) for x, y in part.exterior.coords],
                         fill=values[i] if values else 1)
    return np.array(image)


def project(feature):
    shape = wkb.loads(feature['geometry'])
    line = lambda ring: [utm(x, y) for x, y in ring.coords]
    if shape.geom_type == 'LineString':
        return type(shape)(line(shape))
    return type(shape)([Polygon(line(p.exterior)) for p in shape.geoms]) if shape.geom_type == 'MultiPolygon' else Polygon(line(shape.exterior))


# --- Mapa
buildings = [b for b in read_map('buildings', 'building', *AREA) if not b['is_underground']]
outlines = [project(b) for b in buildings]
order = sorted(range(len(buildings)), key=lambda i: (-outlines[i].area, buildings[i]['id']))
names = [(buildings[i]['names'] or {}).get('primary') or '' for i in order]
building = raster([outlines[i] for i in order], list(range(1, len(order) + 1)))

segments = [s for s in read_map('transportation', 'segment', *AREA) if s['subtype'] == 'road']
surface = lambda s: min([r['value'] for r in s['level_rules'] or []] + [0]) >= 0  # fora os tuneis
widths = {'primary': 15, 'secondary': 10, 'tertiary': 9, 'residential': 7, 'unknown': 6, 'service': 4}
road = raster([project(s).buffer(widths[s['class']] / 2) for s in segments if s['class'] in widths and surface(s)]) > 0
cycleway = raster([project(s).buffer(1.25) for s in segments if s['class'] == 'cycleway']) > 0
crosswalk = raster([project(s).buffer(2) for s in segments if s['subclass'] == 'crosswalk']) > 0

# --- Lidar: o que ha em cada coluna
GROUND, TREE, BUILDING, BRIDGE, OTHER = (2, 20), (5,), (6,), (9,), (19,)
grid, known = extreme(GROUND, np.minimum)
ground = nd.gaussian_filter(nd.median_filter(fill(grid, known), 5), 1)

grid, known = extreme(BUILDING, np.maximum)
trees, has_tree = extreme(TREE, np.maximum)
other, has_other = extreme(OTHER, np.maximum)
hole = (building > 0) & (nd.distance_transform_edt(~known) < 6) & ~has_tree
is_building = nd.binary_opening(nd.binary_closing(known, iterations=3) | hole)
roof = nd.median_filter(fill(grid, known), 3)
antenna = is_building & has_other & (other > roof + 0.5)
roof[antenna] = other[antenna]

canopy = nd.median_filter(fill(trees, has_tree), 3)
is_tree = nd.binary_closing(has_tree) & (canopy - ground > 1) & ~(is_building & (canopy < roof + 1))
canopy_base = nd.minimum_filter(extreme(TREE, np.minimum)[0], 5)

grid, known = extreme(BRIDGE, np.maximum)
is_bridge, deck = nd.binary_closing(known, iterations=2), nd.median_filter(fill(grid, known), 5)

above = other - ground
is_car = has_other & (above > 0.4) & (above < 4.5) & ~is_building & ~is_tree & nd.binary_dilation(road, iterations=3)
is_car = nd.binary_opening(nd.binary_closing(is_car))

# --- Colunas: o chao, onde o objeto comeca e onde termina
floor_level = np.floor(ground.min()) - 2
level = lambda metres: np.round((metres - floor_level) / CELL).astype(int).clip(1, 65535)
base, top, thing = level(ground), level(ground), np.zeros((N, N), int)
# Quem vem depois fica por cima: arvore cobre predio, que cobre carro, que cobre viaduto.
for code, mask, low, high in (
        (4, is_bridge, deck - 1.5, deck), (3, is_car, ground, other), (1, is_building, ground, roof),
        (2, is_tree, np.maximum(np.minimum(canopy_base, canopy - 1.5), ground), canopy)):
    thing[mask], base[mask], top[mask] = code, level(low)[mask], level(high)[mask]

# MASP: a caixa comeca 8,5 m acima da avenida, e as duas vigas descem ate o chao nas pontas.
avenue, museum = level(np.array(817.0)), names.index('Museu de Arte de São Paulo') + 1
site = nd.binary_dilation(building == museum, iterations=2) & is_building
building[site] = museum
box = site & (top > avenue + 30) & (nd.uniform_filter(site.astype(float), 9) > 0.4)
beam = nd.binary_opening(nd.binary_closing(box & (top >= avenue + 47), iterations=2))
along = np.add.outer(np.arange(N), np.arange(N)) * 0.7071
first, last = np.percentile(along[box], [0.5, 99.5])
leg = beam & ((along < first + 5.5) | (along > last - 5.5))
base[box], thing[box], thing[beam] = avenue + 17, 5, 6
base[leg] = level(ground)[leg]
top[box & ~beam] = np.median(top[box & ~beam])
thing[top <= base] = 0

# --- Tons: a forca do eco, em quatro faixas
total, count = np.zeros((N, N)), np.zeros((N, N))
measured = np.isin(kind, GROUND + BUILDING + BRIDGE)
np.add.at(total, (row[measured], column[measured]), points[measured, INTENSITY])
np.add.at(count, (row[measured], column[measured]), 1)
echo = nd.median_filter(fill(total / np.maximum(count, 1), count > 0), 3)

park = nd.uniform_filter((is_tree & ~is_building).astype(float), 41) > 0.62
cover = np.select([park & ~road & ~cycleway, crosswalk & road, cycleway, road], [5, 3, 4, 1], 2)
quartiles = lambda mask: np.digitize(echo, np.percentile(echo[mask], [25, 50, 75]))
tone = np.where(thing == 1, quartiles(thing == 1), quartiles((thing == 0) & (cover == 2)))

# --- Blocos. As cores sao escolha nossa: o laser nao mede cor.
blocks = []


def block(name, rgb, light=1.0):
    channels = (min(255, round((rgb >> shift & 255) * light)) for shift in (16, 8, 0))
    blocks.append([name, int(''.join(f'{c:02x}' for c in channels), 16)])
    return len(blocks)


floor, body, cap = (np.zeros((N, N), int) for _ in range(3))
block('soil', 0x6F6153)
for code, (name, rgb) in enumerate((('road', 0x50535A), ('sidewalk', 0xA8A297), ('crosswalk', 0xDEDCD4),
                                    ('cycleway', 0xA04A3C), ('green', 0x7C8C58)), 1):
    for t in range(4):
        floor[(cover == code) & (tone == t)] = block(name, rgb, 0.82 + 0.1 * t)

family = np.where(building > 0, building * 7, nd.label(thing == 1)[0] * 3) % 8
for i, rgb in enumerate((0xCFC6B6, 0xB3AFA7, 0xC2AB94, 0x8D969D, 0xDCD8CF, 0xA39184, 0x9AA8AD, 0xC6BDA9)):
    mask = (thing == 1) & (family == i)
    body[mask] = block('building', rgb)
    block('window', rgb, 0.74)  # sempre logo depois da parede: o gerador usa `body + 1`
    dark, light = block('roof', rgb, 0.9), block('roof', rgb, 1.05)
    cap[mask] = np.where(tone > 1, light, dark)[mask]
for t, rgb in enumerate((0x3F5F3A, 0x4A6E41, 0x587D49, 0x688C54)):
    mask = (thing == 2) & (tone == t)
    body[mask] = cap[mask] = block('tree', rgb)
cars = nd.label(nd.binary_closing(thing == 3))[0] % 5
for i, rgb in enumerate((0xB9BCC0, 0xE6E6E4, 0x3A3D44, 0x9C4038, 0x6F7780)):
    mask = (thing == 3) & (cars == i)
    body[mask] = cap[mask] = block('car', rgb)
body[thing == 4] = cap[thing == 4] = block('bridge', 0x8B8D92)
body[thing == 5] = block('masp', 0xC9C5BB)
block('window', 0x59666E)
cap[thing == 5] = block('roof', 0xBDB9B0)
body[thing == 6] = cap[thing == 6] = block('masp', 0xB5322A)

# --- Arquivo: tamanho do cabecalho, cabecalho em JSON e uma tabela por camada
layers = dict(ground=(level(ground), 'u16'), base=(base, 'u16'), top=(top, 'u16'), floor=(floor, 'u8'), body=(body, 'u8'),
              roof=(cap, 'u8'), building=(np.where(np.isin(thing, (1, 5, 6)), building, 0), 'u8'))
header = json.dumps(dict(
    size=[N, N], cell=CELL, altitude=float(floor_level), east=round(CENTER[0] - HALF, 2), north=round(CENTER[1] + HALF, 2),
    blocks=blocks, layers=[f'{name}:{kind}' for name, (_, kind) in layers.items()], names=['', *names],
    sources=['Prefeitura Municipal de São Paulo (PMSP) LiDAR Point Cloud, 2017, GPL-3.0',
             '© OpenStreetMap contributors, ODbL (Overture Maps 2026-12-16)']), ensure_ascii=False).encode()
header += b' ' * (-(len(header) + 4) % 4)
tables = b''.join(grid.astype('<u2' if kind == 'u16' else 'u1').tobytes() for grid, kind in layers.values())
OUT.write_bytes(gzip.compress(struct.pack('<I', len(header)) + header + tables, 9, mtime=0))
print(f'{N} x {N} colunas, {len(blocks)} blocos, {OUT.stat().st_size / 1e6:.2f} MB')
