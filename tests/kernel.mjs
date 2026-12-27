import fs from 'node:fs';
import init from '../vendor/replicad_single.js';
import { setOC } from '../vendor/replicad.js';
const root = new URL('..', import.meta.url).pathname;
export const oc = await init({ wasmBinary: fs.readFileSync(root + 'vendor/replicad_single.wasm'), print() {} });
setOC(oc);
export const lib = JSON.parse(fs.readFileSync(root + 'data/airfoils.json'));
export const valid = s => { const a = new oc.BRepCheck_Analyzer(s.wrapped, true, false), v = a.IsValid(); a.delete(); return v; };
