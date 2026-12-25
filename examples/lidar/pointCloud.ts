/**
 * Leitura de nuvens de pontos. Nao conhece a engine: recebe bytes e devolve pontos no sistema do
 * arquivo (x = leste, y = norte, z = altitude), em metros.
 */

export interface PointCloud {
  readonly count: number;
  /** Coordenadas intercaladas: x, y, z. Em 64 bits porque UTM passa dos 7 digitos. */
  readonly positions: Float64Array;
  /** Classe ASPRS por ponto (2 = solo, 3 a 5 = vegetacao, 6 = edificacao, 9 = agua). */
  readonly classes: Uint8Array;
}

/** Escolhe o leitor pela assinatura do arquivo, e nao pela extensao. */
export function parsePointCloud(buffer: ArrayBuffer): PointCloud {
  const head = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  if (String.fromCharCode(...head) === 'LASF') return parseLas(buffer);
  return parseXyz(new TextDecoder().decode(buffer));
}

/**
 * LAS 1.0 a 1.4, sem compressao, formatos de ponto 0 a 10. So le o que o exemplo usa: posicao e
 * classe. LAZ e o mesmo cabecalho com os pontos comprimidos, e precisa ser descomprimido antes.
 */
export function parseLas(buffer: ArrayBuffer): PointCloud {
  const view = new DataView(buffer);
  if (buffer.byteLength < 227) throw new Error('Arquivo LAS incompleto: o cabeçalho não cabe nele.');

  const minorVersion = view.getUint8(25);
  const pointsAt = view.getUint32(96, true);
  const rawFormat = view.getUint8(104);
  const recordLength = view.getUint16(105, true);
  // Os dois bits altos do formato sao a marca que o compressor LAZ deixa.
  if (rawFormat & 0xc0) throw new Error('Este arquivo é LAZ (LAS comprimido). Converta para LAS antes de abrir.');
  if (rawFormat > 10) throw new Error(`Formato de ponto LAS ${rawFormat} não é suportado.`);

  let count = view.getUint32(107, true);
  // O 1.4 guarda a contagem em 64 bits, e zera o campo antigo nos formatos novos.
  if (count === 0 && minorVersion >= 4 && buffer.byteLength >= 255) count = Number(view.getBigUint64(247, true));
  if (recordLength < 20) throw new Error('Cabeçalho LAS inválido: registro de ponto menor que 20 bytes.');
  if (pointsAt + count * recordLength > buffer.byteLength) {
    throw new Error('Arquivo LAS truncado: há menos pontos do que o cabeçalho declara.');
  }

  const scale = [131, 139, 147].map((at) => view.getFloat64(at, true));
  const offset = [155, 163, 171].map((at) => view.getFloat64(at, true));
  const classAt = rawFormat >= 6 ? 16 : 15;
  const classMask = rawFormat >= 6 ? 0xff : 0x1f;

  const positions = new Float64Array(count * 3);
  const classes = new Uint8Array(count);
  for (let i = 0, at = pointsAt; i < count; i++, at += recordLength) {
    for (let axis = 0; axis < 3; axis++) {
      positions[i * 3 + axis] = view.getInt32(at + axis * 4, true) * scale[axis] + offset[axis];
    }
    classes[i] = view.getUint8(at + classAt) & classMask;
  }
  return { count, positions, classes };
}

/**
 * Texto com um ponto por linha: `x y z [classe]`, separado por espaco, virgula, ponto e virgula ou
 * tab. Linhas que nao comecam com tres numeros (cabecalho, comentario) sao puladas.
 */
export function parseXyz(text: string): PointCloud {
  const positions: number[] = [];
  const classes: number[] = [];
  for (const line of text.split('\n')) {
    const fields = line.trim().split(/[\s,;]+/);
    if (fields.length < 3) continue;
    const x = Number(fields[0]), y = Number(fields[1]), z = Number(fields[2]);
    if (fields[0] === '' || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    positions.push(x, y, z);
    const kind = Number(fields[3]);
    classes.push(Number.isInteger(kind) && kind >= 0 && kind <= 255 ? kind : 0);
  }
  return { count: classes.length, positions: Float64Array.from(positions), classes: Uint8Array.from(classes) };
}

/**
 * Levantamento ficticio de 220 x 220 m, com a densidade de um voo de drone: relevo, um corrego,
 * predios, arvores e uma linha de energia. Serve para abrir o exemplo sem ter um arquivo.
 */
export function sampleSurvey(): PointCloud {
  const positions: number[] = [];
  const classes: number[] = [];
  // Origem parecida com UTM, para a amostra ter coordenadas grandes como as de um arquivo real.
  const east = 333_000, north = 7_395_000, altitude = 740;
  let state = 7;
  const random = () => {
    state = Math.imul(state, 1664525) + 1013904223;
    return (state >>> 0) / 4294967296;
  };
  const add = (x: number, y: number, z: number, kind: number) => {
    positions.push(east + x, north + y, altitude + z);
    classes.push(kind);
  };
  const stream = (x: number) => 78 + Math.sin(x / 26) * 14;
  const ground = (x: number, y: number) => {
    const relief = 14 + Math.sin(x / 37) * 5 + Math.cos(y / 45) * 6 + Math.sin((x + y) / 19) * 1.5;
    const bank = Math.min(1, Math.abs(y - stream(x)) / 16);
    return 3 + (relief - 3) * bank * bank;
  };

  const buildings = [
    { x: 30, y: 130, w: 26, d: 18, h: 22 }, { x: 72, y: 140, w: 18, d: 30, h: 34 },
    { x: 110, y: 128, w: 34, d: 16, h: 12 }, { x: 158, y: 150, w: 22, d: 22, h: 46 },
    { x: 40, y: 176, w: 40, d: 20, h: 9 }, { x: 120, y: 182, w: 24, d: 20, h: 18 }
  ];
  const inBuilding = (x: number, y: number) =>
    buildings.find((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.d);

  for (let x = 0; x < 220; x += 0.5) {
    for (let y = 0; y < 220; y += 0.5) {
      const px = x + random() * 0.5, py = y + random() * 0.5;
      if (inBuilding(px, py)) continue;
      const wet = Math.abs(py - stream(px)) < 4;
      add(px, py, wet ? 3.6 : ground(px, py) + random() * 0.1, wet ? 9 : 2);
    }
  }
  for (const b of buildings) {
    const base = ground(b.x + b.w / 2, b.y + b.d / 2);
    for (let x = 0; x < b.w; x += 0.5) for (let y = 0; y < b.d; y += 0.5) add(b.x + x, b.y + y, base + b.h, 6);
    for (let z = -4; z < b.h; z += 0.5) {
      for (let x = 0; x < b.w; x += 0.5) { add(b.x + x, b.y, base + z, 6); add(b.x + x, b.y + b.d - 0.1, base + z, 6); }
      for (let y = 0; y < b.d; y += 0.5) { add(b.x, b.y + y, base + z, 6); add(b.x + b.w - 0.1, b.y + y, base + z, 6); }
    }
  }
  for (let t = 0; t < 150; t++) {
    const x = 6 + random() * 208, y = random() * 118;
    if (Math.abs(y - stream(x)) < 9) continue;
    const base = ground(x, y), height = 6 + random() * 9, radius = 2 + random() * 2.5;
    for (let z = 0; z < height - radius; z += 0.4) add(x, y, base + z, 4);
    for (let i = 0; i < 700; i++) {
      const a = random() * Math.PI * 2, c = random() * 2 - 1, s = Math.sqrt(1 - c * c);
      const r = radius * Math.cbrt(random());
      add(x + Math.cos(a) * s * r, y + Math.sin(a) * s * r, base + height - radius + c * r, 5);
    }
  }
  for (let x = 0; x < 220; x += 0.25) {
    const sag = ((x % 55) / 55 - 0.5) ** 2 * 14;
    add(x, 112, 36 + sag, 14);
  }
  for (let x = 0; x < 220; x += 55) for (let z = ground(x, 112); z < 40; z += 0.25) add(x, 112, z, 15);

  return { count: classes.length, positions: Float64Array.from(positions), classes: Uint8Array.from(classes) };
}
