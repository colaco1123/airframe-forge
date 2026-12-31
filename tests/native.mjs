// node tests/native.mjs : the WebAssembly NeuralFoil core (js/nf-core.wasm, built from native/) against
// the JavaScript network. Every number must be identical to the last bit, and the fallback must work.
import fs from 'node:fs';
import { netBatch, polar, nativeReady, nativeActive, useNative } from '../js/neuralfoil.js';
import { loadCore } from '../js/nf-native.js';
import { shapes, b64 } from '../js/nf-weights.js';
import { design, getFoil } from '../js/design.js';
import { FIELDS, DEFAULTS, PRESETS } from '../js/schema.js';

const lib = JSON.parse(fs.readFileSync(new URL('../data/airfoils.json', import.meta.url))), names = Object.keys(lib);
let seed = 11, fails = 0, checks = 0; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const check = (ok, what) => { checks++; if (!ok) { fails++; console.log('  FAIL', what); } };
const both = f => { useNative(true); const a = f(); useNative(false); const b = f(); useNative(true); return [a, b]; };
const sameBits = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

check(await nativeReady === true && nativeActive(), 'js/nf-core.wasm loads and passes its self check');
const wasm = new WebAssembly.Module(fs.readFileSync(new URL('../js/nf-core.wasm', import.meta.url)));
check(WebAssembly.Module.imports(wasm).length === 0, 'the module imports nothing');

// 1. Raw network, random inputs, batch sizes around the 4 sample tile and the 256 row chunk.
for (const n of [1, 2, 3, 4, 5, 7, 50, 255, 256, 257, 513]) {
  const X = Float64Array.from({ length: n * 26 }, () => (R() - .5) * (R() < .1 ? 40 : 4)), [a, b] = both(() => netBatch(X, n));
  check(sameBits(a, b), `netBatch with ${n} rows`);
}
// Extreme inputs still agree, including NaN and infinities.
{ const X = Float64Array.from({ length: 6 * 26 }, (_, i) => [0, -0, 1e300, -1e300, NaN, Infinity][i % 6]), [a, b] = both(() => netBatch(X, 6)); check(sameBits(a, b), 'extreme inputs'); }

// 2. Polars: library airfoils, NACA codes and distorted shapes, over the whole Reynolds range.
let nPolar = 0;
const polarSame = (f, Re, what) => { const [a, b] = both(() => polar({ ...f }, Re)); nPolar++; check(JSON.stringify(a) === JSON.stringify(b), what); };
for (let i = 0; i < 250; i++) { const n = names[(R() * names.length) | 0]; polarSame(getFoil(n, lib), 10 ** (4 + 3 * R()), `polar ${n}`); }
for (const c of ['0006', '0012', '2412', '4415', '6409', '23012', '9930']) polarSame(getFoil('naca ' + c, lib), 1e5 + 9e5 * R(), `polar naca ${c}`);
for (let i = 0; i < 40; i++) { const f = getFoil(names[(R() * names.length) | 0], lib), s = 1 + (R() - .5) * 1.5, d = (R() - .5) * .05; polarSame({ yu: f.yu.map(v => v * s + d), yl: f.yl.map(v => v * s + d) }, 10 ** (4 + 3 * R()), `distorted polar ${i}`); }

// 3. Whole designs: every preset, then random inputs as in tests/fuzz.mjs.
const pick = a => a[(R() * a.length) | 0], keyNumbers = D => JSON.stringify({ aero: D.aero, mass: D.mass, cg: D.cg, np: D.np, margin: D.margin, xw: D.xw, checks: D.checks });
let nDesign = 0;
for (const [k, [, q]] of Object.entries(PRESETS)) { const p = { ...DEFAULTS, ...q }, [a, b] = both(() => keyNumbers(design(p, lib))); nDesign++; check(a === b, `design ${k}`); }
for (let i = 0; i < 120; i++) {
  const p = { ...DEFAULTS, ...pick(Object.values(PRESETS))[1] };
  for (const f of FIELDS) if (R() < .3) { if (f.type === 'num') p[f.k] = f.min + (Math.min(f.max, Math.max(f.def * 3, f.min + 1)) - f.min) * R(); if (f.type === 'sel') p[f.k] = pick(f.opts)[0]; if (f.type === 'bool') p[f.k] = R() < .5; if (f.type === 'foil') p[f.k] = pick(names); }
  let a, b; try { [a, b] = both(() => keyNumbers(design(p, lib))); } catch (e) { continue; } nDesign++; check(a === b, `random design ${i}`);
}

// 4. Fallback: a missing or broken module must reject or give null, never throw synchronously.
const F = new Float32Array(Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer);
check(await loadCore(shapes, F, new URL('./missing.wasm', import.meta.url)).then(() => false, () => true), 'missing file rejects');
check(await loadCore(shapes, F, new URL('../index.html', import.meta.url)).then(() => false, () => true), 'a file that is not WebAssembly rejects');
check(await loadCore([[3, 4], [4, 4], [4, 3]], F) === null, 'shapes the core cannot run give null');
{ const c = await loadCore(shapes, F), X = Float64Array.from({ length: 26 * 3 }, () => R() - .5); useNative(false); check(c && sameBits(c.run(X, 3), netBatch(X, 3)), 'a second instance agrees'); useNative(true); }

console.log(`${fails ? 'FAIL' : 'PASS'} native core: ${checks - fails} of ${checks} checks, ${nPolar} polars and ${nDesign} designs identical to JavaScript`);
process.exitCode = fails ? 1 : 0;
