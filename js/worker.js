// Runs the CAD kernel away from the page, so the page never freezes.
import init from '../vendor/replicad_single.js';
import * as R from '../vendor/replicad.js';
import { design } from './design.js';
import { build, meshPart, inAir, onBed } from './cad.js';

let ready, parts = [], extra = [];
const COL = { Wing: '#e9ecea', Tail: '#e9ecea', Fuselage: '#5f7280', Hardware: '#3a4448', move: '#f06a2a' };
const jobs = {
  async start({ module }) {
    ready ??= init({ instantiateWasm(imports, done) { WebAssembly.instantiate(module, imports).then(i => done(i, module)); return {}; }, print() {}, printErr() {} }).then(oc => R.setOC(oc));
    await ready;
  },
  async build({ p, lib, custom, corr, what }, tell) {
    parts = []; extra = []; const D = design(p, lib, custom, corr), r = build(D, s => tell(s), what); parts = r.parts;
    const buf = [], out = parts.map(q => { tell('Measuring'); meshPart(q); for (const m of q.meshes) buf.push(m.v.buffer, m.n.buffer, m.t.buffer); const { bodies, steps, print, ...rest } = q; return { ...rest, bodies: bodies.length }; });
    return [{ parts: out, warn: r.warn }, buf];
  },
  // Hand the solids over as text, so one worker can write the whole aircraft into a single file.
  shapes() { return [parts.filter(q => !q.hidden).flatMap(q => q.bodies.map((b, i) => ({ name: i ? `${q.name} moving ${i}` : q.name, color: i || b.axis ? COL.move : COL[q.group], brep: inAir(q, b).serialize() })))]; },
  async assembly({ more }) {
    const all = [...jobs.shapes()[0], ...more].map(s => ({ name: s.name, color: s.color, shape: R.deserializeShape(s.brep) })), a = await R.exportSTEP(all, { unit: 'MM', modelUnit: 'MM' }).arrayBuffer(); return [a, [a]];
  },
  async steps(_, tell) {
    const out = []; for (const q of parts) { tell(q.name); const a = await R.exportSTEP(q.bodies.map((b, i) => ({ name: i ? `${q.name} moving ${i}` : q.name, color: i || b.axis ? COL.move : COL[q.group], shape: onBed(q, b) })), { unit: 'MM', modelUnit: 'MM' }).arrayBuffer(); out.push({ name: q.name, data: a }); }
    return [out, out.map(o => o.data)];
  },
};
onmessage = async ({ data: { id, job, args } }) => {
  try { const [result, transfer = []] = await jobs[job](args || {}, s => postMessage({ id, step: s })) || []; postMessage({ id, result, done: true }, transfer); }
  catch (e) { postMessage({ id, error: typeof e === 'number' ? 'The CAD kernel stopped on this shape.' : e?.message || String(e) }); }
};
