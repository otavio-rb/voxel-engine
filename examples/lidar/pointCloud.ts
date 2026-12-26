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
  /** Forca do eco de cada ponto, de 0 a 65535. So o LAS traz. */
  readonly intensities?: Uint16Array;
  /** Angulo do laser em graus e numero da passada, para refazer a varredura. So o LAS traz. */
  readonly angles?: Int8Array;
  readonly passes?: Uint16Array;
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
  if (recordLength < (rawFormat >= 6 ? 30 : 20)) throw new Error('Cabeçalho LAS inválido: registro de ponto curto demais.');
  if (pointsAt + count * recordLength > buffer.byteLength) {
    throw new Error('Arquivo LAS truncado: há menos pontos do que o cabeçalho declara.');
  }

  const scale = [131, 139, 147].map((at) => view.getFloat64(at, true));
  const offset = [155, 163, 171].map((at) => view.getFloat64(at, true));
  const classAt = rawFormat >= 6 ? 16 : 15;
  const classMask = rawFormat >= 6 ? 0xff : 0x1f;

  const positions = new Float64Array(count * 3);
  const classes = new Uint8Array(count);
  const intensities = new Uint16Array(count), angles = new Int8Array(count), passes = new Uint16Array(count);
  for (let i = 0, at = pointsAt; i < count; i++, at += recordLength) {
    for (let axis = 0; axis < 3; axis++) {
      positions[i * 3 + axis] = view.getInt32(at + axis * 4, true) * scale[axis] + offset[axis];
    }
    classes[i] = view.getUint8(at + classAt) & classMask;
    intensities[i] = view.getUint16(at + 12, true);
    // Do formato 6 em diante o angulo tem 16 bits, em passos de 0,006 grau.
    angles[i] = rawFormat >= 6 ? Math.round(view.getInt16(at + 18, true) * 0.006) : view.getInt8(at + 16);
    passes[i] = view.getUint16(at + (rawFormat >= 6 ? 20 : 18), true);
  }
  return { count, positions, classes, intensities, angles, passes };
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
