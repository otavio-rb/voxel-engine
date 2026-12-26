"""Gera public/geo/palace-of-fine-arts.las.gz: o Palacio de Belas-Artes de Sao Francisco.

Um ponto por mini voxel de 25 cm, na ordem em que o laser mediu.

    pip install -r scripts/geo/requirements.txt && python scripts/geo/palace.py
"""
import gzip
import math
import struct
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree
from shapely import contains_xy, wkb
from shapely.affinity import affine_transform

from open_data import ANGLE, CLASS, INTENSITY, RETURNS, TIME, USGS, X, Y, Z, read_map, read_points, web_mercator

LAT, LON, HALF, CELL = 37.80290, -122.44840, 85, 0.25
WEST, EAST, SOUTH, NORTH = 22, 150, 2, 168  # recorte, em metros
GROUND, TREE, BUILDING, WATER = 2, 5, 6, 9
STEP = 0.05  # precisao gravada
OUT = Path(__file__).resolve().parents[2] / 'public/geo/palace-of-fine-arts.las.gz'

points = read_points(USGS.format('CA_SanFrancisco_1_B23'), *(lambda c, s: (c, HALF, s))(*web_mercator(LAT, LON)))
points = points[~np.isin(points[:, CLASS], (7, 18)) & (points[:, Z] < 60)]  # 7 e 18: ruido
points = points[np.argsort(points[:, TIME], kind='stable')]
places = points[:, :3]

# O levantamento so marca chao e agua. O resto e construcao quando cai na planta de um predio, e
# planta quando os 24 vizinhos se espalham e devolvem varios ecos.
kind = points[:, CLASS].astype(int)
ground = kind == GROUND
_, near = cKDTree(places[ground][:, :2]).query(places[:, :2], k=4, workers=-1)
height = places[:, 2] - places[ground][near, 2].mean(1)

degree = (111320 * math.cos(math.radians(LAT)), 110990)
to_metres = [degree[0], 0, 0, degree[1], HALF - LON * degree[0], HALF - LAT * degree[1]]
inside = np.zeros(len(points), bool)
for building in read_map('buildings', 'building', -122.4496, 37.8018, -122.4472, 37.8040):
    outline = affine_transform(wkb.loads(building['geometry']), to_metres).buffer(0.6)
    inside |= contains_xy(outline, places[:, 0], places[:, 1])

_, near = cKDTree(places).query(places, k=24, workers=-1)
cloud = places[near] - places[near].mean(1, keepdims=True)
spread = np.linalg.eigvalsh(np.einsum('nki,nkj->nij', cloud, cloud))
leafy = spread[:, 0] / spread.sum(1) / 0.06 + (points[near, RETURNS] > 1).mean(1) / 0.5 > 1
guess = np.where(height < 0.3, GROUND, np.where(inside | (~leafy & (height > 2)), BUILDING, TREE))
kind = np.where(np.isin(kind, (1, 20)), guess, kind)

crop = (places[:, 0] > WEST) & (places[:, 0] < EAST) & (places[:, 1] > SOUTH) & (places[:, 1] < NORTH)
points, kind = points[crop], kind[crop]
origin = np.array([WEST, SOUTH, math.floor(points[:, Z].min() / STEP) * STEP])
cells = np.floor((points[:, :3] - origin) / STEP + 1e-9).astype(int)
_, first = np.unique((cells // round(CELL / STEP)) @ [1, 2000, 4_000_000], return_index=True)
first.sort()
points, kind, cells = points[first], kind[first], cells[first]

time = points[:, TIME]
record = np.zeros(len(points), dtype=[('x', '<i4'), ('y', '<i4'), ('z', '<i4'), ('intensity', '<u2'), ('flags', 'u1'),
                                     ('kind', 'u1'), ('angle', 'i1'), ('user', 'u1'), ('line', '<u2')])
record['x'], record['y'], record['z'] = cells.T
record['intensity'] = np.round(points[:, INTENSITY] / np.percentile(points[:, INTENSITY], 99) * 15).clip(0, 15) * 4369
record['kind'] = kind
record['angle'] = points[:, ANGLE].clip(-90, 90)
record['line'] = 1 + np.searchsorted(time[1:][np.diff(time) > 5], time, side='right')  # uma pausa separa as passadas

# LAS 1.2, formato de ponto 0. O deslocamento poe cada ponto no meio do seu passo de 5 cm.
offset = origin + STEP / 2
header = bytearray(227)
header[0:4], header[24], header[25] = b'LASF', 1, 2
header[26:58] = b'USGS 3DEP CA_SanFrancisco_1_B23'.ljust(32, b'\0')
header[58:90] = b'voxel-engine'.ljust(32, b'\0')
struct.pack_into('<HHHII', header, 90, 1, 2023, 227, 227, 0)
struct.pack_into('<BHI5I', header, 104, 0, record.itemsize, len(record), len(record), 0, 0, 0, 0)
struct.pack_into('<6d', header, 131, STEP, STEP, STEP, *offset)
limits = [value for axis in range(3) for value in (cells[:, axis].max() * STEP + offset[axis], cells[:, axis].min() * STEP + offset[axis])]
struct.pack_into('<6d', header, 179, *limits)

OUT.write_bytes(gzip.compress(bytes(header) + record.tobytes(), 9, mtime=0))
print(f'{len(record)} pontos, {OUT.stat().st_size / 1e6:.1f} MB, passadas {np.unique(record["line"]).size}, z a partir de {origin[2]:.2f}')
