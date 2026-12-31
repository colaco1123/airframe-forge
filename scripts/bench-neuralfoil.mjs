// node scripts/bench-neuralfoil.mjs : NeuralFoil in JavaScript against the WebAssembly core, and what
// that does to design(), which the page runs after every change to an input.
// Each figure is the median of 9 timed runs after a warm up; a run repeats the call enough times to
// last about 100 ms. Both paths give identical numbers (tests/native.mjs checks that).
import fs from 'node:fs';
import os from 'node:os';
import { netBatch, polar, nativeReady, useNative } from '../js/neuralfoil.js';
import { design, getFoil } from '../js/design.js';
import { DEFAULTS, PRESETS } from '../js/schema.js';

if (!await nativeReady) { console.log('js/nf-core.wasm did not load, nothing to compare'); process.exit(1); }
const lib = JSON.parse(fs.readFileSync(new URL('../data/airfoils.json', import.meta.url)));
function per(f) { // milliseconds per call
  for (let i = 0; i < 20; i++) f();
  let n = 1; for (let t = 0; (t = time(f, n)) < 100; n = Math.ceil(n * Math.min(10, 120 / Math.max(t, 1))));
  const runs = Array.from({ length: 9 }, () => time(f, n) / n).sort((a, b) => a - b); return runs[4];
}
function time(f, n) { const t = performance.now(); for (let i = 0; i < n; i++) f(); return performance.now() - t; }
const both = f => { useNative(false); const js = per(f); useNative(true); const wasm = per(f); return [js, wasm]; };

let seed = 3; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const X1 = Float64Array.from({ length: 26 }, () => R() - .5), X50 = Float64Array.from({ length: 50 * 26 }, () => R() - .5), X256 = Float64Array.from({ length: 256 * 26 }, () => R() - .5);
const foil = getFoil('clarky', lib), rows = [
  ['network, 1 row', () => netBatch(X1, 1)],
  ['network, 50 rows (one polar)', () => netBatch(X50, 50)],
  ['network, 256 rows', () => netBatch(X256, 256)],
  ['polar(), 25 angles', () => { delete foil._k; polar(foil, 2e5); }],
  ...Object.entries(PRESETS).map(([k, [name, q]]) => [`design(), ${name}`, () => design({ ...DEFAULTS, ...q }, lib)]),
];
console.log(`node ${process.version}, ${os.cpus()[0].model}\n`);
console.log('| Call | JavaScript, ms | WebAssembly, ms | Speedup |\n| --- | ---: | ---: | ---: |');
for (const [label, f] of rows) { const [a, b] = both(f); console.log(`| ${label} | ${a.toFixed(3)} | ${b.toFixed(3)} | ${(a / b).toFixed(1)}x |`); }
