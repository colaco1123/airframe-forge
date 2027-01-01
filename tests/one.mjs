// node tests/one.mjs preset '{"override":1}' : builds one aircraft and checks every solid.
import { lib, valid } from './kernel.mjs';
import { design } from '../js/design.js';
import { DEFAULTS, PRESETS } from '../js/schema.js';
import { build, meshPart } from '../js/cad.js';
import { measure, plates, printMesh } from '../js/exports.js';
const [, , key, extra] = process.argv, p = { ...DEFAULTS, ...PRESETS[key][1], ...JSON.parse(extra || '{}') };
let t = performance.now(); const D = design(p, lib), r = build(D, process.env.V ? (s => { const n = performance.now(); console.log(((n - t) / 1000).toFixed(1).padStart(6), s); }) : undefined); const tb = performance.now() - t; let bad = r.warn.length, ms = 0;
for (const w of r.warn) console.log('  BUILD', w);
for (const q of r.parts) {
  meshPart(q);
  const vs = q.bodies.map(b => valid(b.s)), sol = q.bodies.map(b => [...b.s.wrapped ? [1] : []].length && b.s.constructor.name), n = q.bodies.map(b => { let k = 0; for (const f of b.s.faces) k++; return k; });
  const lumps = q.meshes.map(m => components(m));
  const fits = 'FSY'.includes(q.mat) || q.size[2] <= p.bedZ + .5 && Math.hypot(...q.size.slice(0, 2)) <= Math.hypot(p.bedX, p.bedY) + 1, want = q.vol > 0;
  const ok = vs.every(Boolean) && lumps.every(l => l === 1) && fits && want; if (!ok) bad++;
  if (!ok || process.env.V) console.log(ok ? '  ok ' : '  BAD', q.name.padEnd(20), 'vol', (q.vol / 1000).toFixed(1), 'size', q.size.map(v => v.toFixed(0)).join('x'), 'valid', vs.join(), 'lumps', lumps.join(), sol.join(), n.join());
}
function components(m) { // connected lumps, joining vertices that share a position
  const id = new Map(), par = []; const f = a => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  const k = i => { const s = [0, 1, 2].map(j => Math.round(m.v[i * 3 + j] * 50)).join(); if (!id.has(s)) { id.set(s, par.length); par.push(par.length); } return id.get(s); };
  for (let i = 0; i < m.t.length; i += 3) { const [a, b, c] = [k(m.t[i]), k(m.t[i + 1]), k(m.t[i + 2])]; par[f(a)] = f(b); par[f(b)] = f(c); }
  const sh = new Map(); for (let i = 0; i < m.t.length; i += 3) { const r = f(k(m.t[i])), [a, b, c] = [m.t[i] * 3, m.t[i + 1] * 3, m.t[i + 2] * 3], v = m.v; sh.set(r, (sh.get(r) || 0) + (v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) - v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c])) / 6); }
  return [...sh.values()].filter(v => v > .01).length; // inner voids have negative volume and are fine
}
// Print meshes must be closed, and every part must land on a plate.
for (const q of r.parts) { const { tri } = printMesh(q), E = new Map(); for (let i = 0; i < tri.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const u = tri[i + a], v = tri[i + b], k = u < v ? u * 4e6 + v : v * 4e6 + u; E.set(k, (E.get(k) || 0) + (u < v ? 1 : -1)); } const open = [...E.values()].filter(Boolean).length; if (open) { bad++; console.log('  BAD mesh', q.name, 'open edges', open); } }
for (const q of r.parts) q.bodies = q.bodies.length; const pl = plates(r.parts, p), R = measure(D, r.parts); for (const q of pl) if (!q.fits) { bad++; console.log('  BAD plate too big', q.items.map(i => i.q.name).join()); }
console.log(`   mass ${D.mass.toFixed(0)} g estimated, ${R.mass.toFixed(0)} g from solids, CG ${D.cg.toFixed(1)} vs ${R.cg.toFixed(1)} mm, margin ${D.margin.toFixed(1)} vs ${R.margin.toFixed(1)} %, ${pl.length} plates, ${R.hours.toFixed(0)} h, ${(r.parts.reduce((a, q) => a + q.meshes.reduce((b, m) => b + m.t.length / 3, 0), 0) / 1000).toFixed(0)}k triangles`);
if (Math.abs(R.mass / D.mass - 1) > .12) { bad++; console.log(`  BAD weight is ${((R.mass / D.mass - 1) * 100).toFixed(0)} % away from the estimate`); }
console.log(`${bad ? 'FAIL' : 'PASS'} ${key} ${extra || ''} ${r.parts.length} parts, build ${(tb / 1000).toFixed(1)} s, ${bad} problems`);
process.exitCode = bad ? 1 : 0;
