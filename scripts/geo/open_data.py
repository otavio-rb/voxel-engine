"""Leitura das fontes abertas: nuvens de pontos EPT e mapas do Overture (OpenStreetMap)."""
import io
import json
import math
import os
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import laspy
import numpy as np
import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs

USGS = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/{}/'
SAO_PAULO = 'https://ept-m3dc-pmsp.s3.sa-east-1.amazonaws.com/'
OVERTURE = 'overturemaps-us-west-2/release/2026-12-16.0/theme={}/type={}/'

# Colunas da tabela de pontos.
X, Y, Z, CLASS, INTENSITY, TIME, ANGLE, RETURNS = range(8)


def read_points(base, center, half, scale=1.0):
    """Pontos num quadrado de `2 * half` metros. X e Y saem em metros, a partir do canto sudoeste.

    `center` esta no sistema da nuvem, e `scale` e quantas unidades dele ha em um metro.
    """
    get = lambda path: urllib.request.urlopen(base + path, timeout=60).read()
    bounds = json.loads(get('ept.json'))['bounds']
    span, reach = bounds[3] - bounds[0], half * scale

    def touches(key):
        depth, *cell = map(int, key.split('-'))
        side = span / 2 ** depth
        return all(bounds[a] + cell[a] * side < center[a] + reach and bounds[a] + (cell[a] + 1) * side > center[a] - reach
                   for a in (0, 1))

    nodes, pending, seen = set(), ['0-0-0-0'], set()
    while pending:
        root = pending.pop()
        seen.add(root)
        for key, count in json.loads(get(f'ept-hierarchy/{root}.json')).items():
            if not touches(key):
                continue
            if count > 0:
                nodes.add(key)
            elif count == -1 and key not in seen:
                pending.append(key)

    def load(key):
        las = laspy.read(io.BytesIO(get(f'ept-data/{key}.laz')))
        x, y = np.asarray(las.x), np.asarray(las.y)
        keep = (abs(x - center[0]) < reach) & (abs(y - center[1]) < reach)
        new = 'scan_angle' in set(las.point_format.dimension_names)
        columns = (las.z, las.classification, las.intensity, las.gps_time,
                   las.scan_angle if new else las.scan_angle_rank, las.number_of_returns)
        return np.column_stack([(x[keep] - center[0]) / scale + half, (y[keep] - center[1]) / scale + half,
                                *(np.asarray(c)[keep] for c in columns)])

    with ThreadPoolExecutor(16) as pool:
        return np.concatenate(list(pool.map(load, sorted(nodes))))


def read_map(theme, kind, west, south, east, north):
    """Elementos do Overture que tocam o retangulo, em graus."""
    options = dict(anonymous=True, region='us-west-2')
    if os.environ.get('HTTPS_PROXY'):
        options.update(proxy_options=os.environ['HTTPS_PROXY'], tls_ca_file_path=os.environ.get('SSL_CERT_FILE', ''))
    box = lambda side: pc.field('bbox', side)
    inside = (box('xmin') < east) & (box('xmax') > west) & (box('ymin') < north) & (box('ymax') > south)
    return ds.dataset(OVERTURE.format(theme, kind), filesystem=fs.S3FileSystem(**options)).to_table(filter=inside).to_pylist()


def web_mercator(lat, lon):
    """Centro em EPSG:3857, usado pela USGS, e quantas unidades dele ha em um metro ali."""
    radius = 6378137
    return ((math.radians(lon) * radius, radius * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))),
            1 / math.cos(math.radians(lat)))
