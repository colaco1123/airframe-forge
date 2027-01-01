// node tests/run.mjs [part/of] : builds every preset plus harder option mixes, several at a time, and checks every solid.
import { spawn } from 'node:child_process'; import { availableParallelism } from 'node:os';
const all = [['mini'], ['thermal'], ['mapper'], ['smooth'], ['trainer'], ['delta'], ['wing'],
  ['mini', { hinge: 'bevel' }], ['mini', { hinge: 'pip', tail: 't' }], ['mini', { build: 'hollow' }], ['mini', { motor: 'wing' }],
  ['thermal', { gear: 'skid', hinge: 'bevel' }], ['thermal', { build: 'hollow', ail: false }], ['thermal', { tail: 't', wingPos: 'low' }],
  ['smooth', { tail: 'v', cam: 'nose' }], ['smooth', { bedX: 180, bedY: 180, bedZ: 180, round: 90 }], ['trainer', { tail: 'v', motor: 'wing' }], ['trainer', { wingPos: 'low', hinge: 'pin' }], ['trainer', { build: 'hollow', round: 10 }],
  ['trainer', { span: 2400, rootC: 320, breakC: 320, tipC: 280, arm: 1050, bedX: 350, bedY: 350, bedZ: 350 }], ['mapper', { cam: 'nose', bedX: 180, bedY: 180, bedZ: 180 }],
  ['delta', { motor: 'nose', cam: 'belly' }], ['delta', { build: 'hollow', hinge: 'bevel' }], ['delta', { tf: false, motor: 'none' }], ['wing', { motor: 'wing', hinge: 'pin' }], ['wing', { wingPos: 'high', motor: 'none' }], ['wing', { span: 1500, rootC: 190, breakC: 180, tipC: 120, bedX: 180, bedY: 180, bedZ: 180 }],
  ['foam'], ['foam', { motor: 'wing', cam: 'none', wingPos: 'high' }], ['thermal', { make: 'foamall' }], ['mini', { make: 'foam', hinge: 'pip' }], ['smooth', { make: 'foamall', wireL: 300 }], ['trainer', { make: 'foamall', dih: 0, motor: 'wing' }], ['mapper', { make: 'foam', kerf: 2, slot: 'hand' }], ['delta', { make: 'foam' }]];
const [k, n] = (process.argv[2] || '1/1').split('/').map(Number), todo = all.filter((_, i) => i % n === k - 1); let bad = 0; const count = todo.length;
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => { for (let t; (t = todo.shift());) await new Promise(done => { const c = spawn('node', [new URL('one.mjs', import.meta.url).pathname, t[0], JSON.stringify(t[1] || {})], { stdio: ['ignore', 'pipe', 'inherit'] }); c.stdout.pipe(process.stdout, { end: false }); c.on('close', s => { if (s) bad++; done(); }); }); }));
console.log(bad ? `${bad} of ${count} failed` : `All ${count} passed`); process.exitCode = bad ? 1 : 0;
