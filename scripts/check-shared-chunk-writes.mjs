// Chunks uniformes (ar puro, solido puro) compartilham um unico array por valor entre
// todos os chunks do mundo, com copy-on-write na escrita. Isso derruba a memoria em ~6x e
// e o que permite carregar longe nos tres eixos.
//
// O modo de falha e silencioso e catastrofico: uma escrita que nao materialize primeiro
// aparece em TODO chunk uniforme daquele valor, espalhando blocos pelo mundo inteiro. Tipos
// nao pegam isso, e um teste de runtime pegaria so o caminho exercitado.
//
// Este verificador exige que todo metodo que escreve nos arrays compartilhados tambem
// chame o materializador correspondente.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

/** Divide o corpo de uma classe em metodos, por indentacao de dois espacos. */
const splitMethods = (source) => {
  const lines = source.split('\n');
  const methods = [];
  let current = { name: '<arquivo>', lines: [], start: 1 };
  const signature = /^ {2}(?:public |private |protected |static |readonly |async |get |set )*([A-Za-z_$][\w$]*)\s*[(<]/;

  lines.forEach((line, i) => {
    const m = signature.exec(line);
    if (m && !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*')) {
      methods.push(current);
      current = { name: m[1], lines: [], start: i + 1 };
    }
    current.lines.push(line);
  });
  methods.push(current);
  return methods.map((mt) => ({ ...mt, body: mt.lines.join('\n') }));
};

// O mundo se divide em ChunkStore (dono dos arrays), WorldEditor (toda edicao) e quem desenha.
const worldFiles = ['ChunkStore', 'WorldEditor', 'VolumeFluids', 'MeshChunks', 'RaymarchChunks', 'ProceduralWorld']
  .map((name) => `engine/world/${name}.ts`);

const checks = [
  ...worldFiles.flatMap((file) => [
    {
      file,
      // Escritas indexadas em blocks / fatias de fronteira. `stepChunk` recebe chunk.data e guarda
      // o array numa local, entao conta como escrita.
      writes: [
        /\.blocks\[[^\]]*\]\s*=[^=]/,
        /\bborders\.(?:negX|posX|negY|posY|negZ|posZ)\[[^\]]*\]\s*=[^=]/,
        /WaterSimulator\.stepChunk\s*\(/
      ],
      requires: 'materializeBlocks(',
      exempt: []
    },
    {
      file,
      // Os niveis de agua tem copia-na-escrita propria: todo chunk sem fluido usa o mesmo array.
      writes: [/\.waterLevels\[[^\]]*\]\s*=[^=]/, /WaterSimulator\.stepChunk\s*\(/],
      requires: 'materializeWater(',
      exempt: []
    },
    {
      file,
      // Quem desenha so sabe do que mudou se for avisado: no raymarch, escrita sem aviso nunca
      // chega as texturas.
      writes: [/\bstore\.write\s*\(/],
      // `voxelWritten`, do WorldEditor, avisa o desenho e a simulacao de fluido.
      requires: /renderer\.voxelChanged\(|this\.voxelWritten\(/,
      exempt: []
    },
    {
      file,
      writes: [/WaterSimulator\.stepChunk\s*\(/],
      requires: 'renderer.chunkRewritten(',
      exempt: []
    }
  ]),
  {
    file: 'engine/world/LightEngine.ts',
    writes: [/\.light\[[^\]]*\]\s*=[^=]/],
    requires: 'beforeLightWrite',
    // computeLocal escreve num array novo que ele mesmo alocou, nao no de um chunk.
    exempt: ['computeLocal']
  }
];

const violations = [];
for (const check of checks) {
  const source = readFileSync(join(root, check.file), 'utf8');
  for (const method of splitMethods(source)) {
    if (check.exempt.includes(method.name)) continue;
    const writesHere = check.writes.some((re) => re.test(method.body));
    if (!writesHere) continue;
    const { requires } = check;
    if (!(requires instanceof RegExp ? requires.test(method.body) : method.body.includes(requires))) {
      violations.push(
        `${check.file}:${method.start} metodo \`${method.name}\` escreve num chunk ` +
        `sem chamar \`${check.requires}\``
      );
    }
  }
}

if (violations.length > 0) {
  console.error(
    'Escrita em chunk sem copy-on-write ou sem avisar quem desenha:\n  ' + violations.join('\n  ') +
    '\n\nAdicione a chamada que falta no metodo, ou registre a isencao ' +
    'neste script se o array for comprovadamente privado.'
  );
  process.exit(1);
}
console.log('copy-on-write de chunks compartilhados OK');
