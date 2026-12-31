// node scripts/profile.mjs [preset] : times each stage of the pipeline on one aircraft, to see where time goes.
// NEURALFOIL_JS=1 keeps NeuralFoil in JavaScript, which is how the page ran before js/nf-core.wasm.
import fs from 'node:fs';
import { lib } from '../tests/kernel.mjs';
import { design } from '../js/design.js';
import { polar, kulfan, aero, nativeReady, useNative } from '../js/neuralfoil.js';
import { getFoil } from '../js/design.js';
import { DEFAULTS, PRESETS } from '../js/schema.js';
import { build, meshPart } from '../js/cad.js';
import { measure, plates, printMesh, stl, threeMF } from '../js/exports.js';
const JSZip = (() => { const m = { exports: {} }; new Function('module', 'exports', fs.readFileSync(new URL('../vendor/jszip.min.js', import.meta.url), 'utf8'))(m, m.exports); return m.exports; })(); // UMD file, loaded the way a CommonJS loader would
const key = process.argv[2] || 'mini', p = { ...DEFAULTS, ...PRESETS[key][1] };
useNative(await nativeReady && !process.env.NEURALFOIL_JS); console.log('NeuralFoil in', process.env.NEURALFOIL_JS ? 'JavaScript' : 'WebAssembly');
const time = (label, f, reps = 1) => { f(); const t = performance.now(); for (let i = 0; i < reps; i++) f(); const ms = (performance.now() - t) / reps; console.log(label.padEnd(34), ms.toFixed(2).padStart(10), 'ms'); return ms; };
const atime = async (label, f, reps = 1) => { await f(); const t = performance.now(); for (let i = 0; i < reps; i++) await f(); const ms = (performance.now() - t) / reps; console.log(label.padEnd(34), ms.toFixed(2).padStart(10), 'ms'); return ms; };

time('design()', () => design(p, lib), 20);
const f = getFoil(p.foilR, lib); time('polar() one airfoil, 25 alphas', () => { delete f._k; polar(f, 2e5); }, 20);
const k = kulfan(f); time('aero() single point', () => aero(k, 3, 2e5), 2000);
let t = performance.now(); const D = design(p, lib), r = build(D); console.log('build() CAD kernel'.padEnd(34), (performance.now() - t).toFixed(0).padStart(10), 'ms');
t = performance.now(); for (const q of r.parts) meshPart(q); console.log('meshPart() total, kernel + JS'.padEnd(34), (performance.now() - t).toFixed(0).padStart(10), 'ms');
const tris = r.parts.reduce((a, q) => a + q.meshes.reduce((b, m) => b + m.t.length / 3, 0), 0); console.log('triangles'.padEnd(34), String(tris).padStart(10));
for (const q of r.parts) q.bodies = q.bodies.length;
time('mass loop in meshPart (JS)', () => { for (const q of r.parts) for (const { v, t } of q.meshes) { let vol = 0; for (let i = 0; i < t.length; i += 3) { const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3, ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2]; vol += (v[a] * (uy * wz - uz * wy) + v[a + 1] * (uz * wx - ux * wz) + v[a + 2] * (ux * wy - uy * wx)) / 6; } } }, 5);
time('printMesh() all parts', () => { for (const q of r.parts) printMesh(q); }, 3);
time('stl() all parts', () => { for (const q of r.parts) stl(q); }, 3);
const pl = plates(r.parts, p);
time('plates()', () => plates(r.parts, p), 5);
time('measure()', () => measure(D, r.parts), 50);
await atime('threeMF() all plates', async () => { for (const q of pl) await threeMF(q, JSZip); }, 1);
time('  of which the XML text', () => { for (const plate of pl) { const o = [], seen = new Set(); for (const it of plate.items) { if (seen.has(it.q)) continue; seen.add(it.q); const { pos, tri } = printMesh(it.q); for (let i = 0; i < pos.length; i += 3) o.push(`<vertex x="${pos[i].toFixed(4)}" y="${pos[i + 1].toFixed(4)}" z="${pos[i + 2].toFixed(4)}"/>`); for (let i = 0; i < tri.length; i += 3) o.push(`<triangle v1="${tri[i]}" v2="${tri[i + 1]}" v3="${tri[i + 2]}"/>`); } o.join(''); } }, 1);
