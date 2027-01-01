// node scripts/build-mpm.mjs   -- compila engine/physics/mpm/mpm.c para WASM e grava em base64, para o
// jogo nao precisar de compilador nem buscar outro arquivo. Precisa de clang com wasm-ld.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';

const dir = new URL('../engine/physics/mpm/', import.meta.url).pathname, out = `${dir}mpm.wasm`;
execFileSync('clang', ['--target=wasm32', '-O3', '-msimd128', '-mbulk-memory', '-ffast-math', '-nostdlib', '-fno-builtin-memset',
  '-Wl,--no-entry', '-Wl,-z,stack-size=65536', '-Wl,--strip-all', '-o', out, `${dir}mpm.c`], { stdio: 'inherit' });
const base64 = readFileSync(out).toString('base64');
rmSync(out);
writeFileSync(`${dir}mpmWasm.ts`, `// Gerado por scripts/build-mpm.mjs a partir de mpm.c. Nao editar.\nexport const MPM_WASM = '${base64}';\n`);
console.log(`mpmWasm.ts: ${(base64.length / 1024).toFixed(0)} KB`);
