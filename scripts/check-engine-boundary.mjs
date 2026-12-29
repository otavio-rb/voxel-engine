// Fails if engine/ imports examples or game code, or speaks of a game: the engine must stay reusable.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const engineDir = resolve(process.argv[2] ?? join(root, 'engine'));
const examplesDir = join(root, 'examples');
const importRe = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;

// Rules, content and interface of a game, and the names of the examples. Comments count too, and so do
// pieces of a name (`setHotbar`, `allowPlanets`).
const vocabularyRe = new RegExp([
  'survival', 'sobreviv[eê]ncia', 'creative', 'criativ[oa]', 'game[ _-]?mode', 'hot[ _-]?bar',
  'chat', 'inventory', 'invent[aá]rio', 'portal', 'portais', 'nether', 'planet', 'celestial',
  'black[ _-]?hole', 'buracos? negros?',
  'tiny[ _-]?voxels', 'geo[ _-]?voxels', 'fluid[ _-]?lab', '\\blidar\\b', '(?<!three/)examples/'
].join('|'), 'gi');

const violations = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(ts|js)$/.test(name)) check(path);
  }
};
const check = (file) => {
  const text = readFileSync(file, 'utf8');
  for (const [, spec] of text.matchAll(importRe)) {
    const target = spec.startsWith('.') ? resolve(file, '..', spec) : spec;
    if (target.startsWith(examplesDir) || spec.startsWith('@voxel/game')) {
      violations.push(`${relative(root, file)} -> ${spec}`);
    }
  }
  text.split('\n').forEach((line, i) => {
    for (const [word] of line.matchAll(vocabularyRe)) violations.push(`${relative(root, file)}:${i + 1} "${word}"`);
  });
};

walk(engineDir);
if (violations.length > 0) {
  console.error('engine/ must not import examples/ or game code, nor use game vocabulary:\n  ' + violations.join('\n  '));
  process.exit(1);
}
console.log('engine boundary OK');
