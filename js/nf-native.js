// Loads js/nf-core.wasm, the C++ build of the NeuralFoil network (source in native/), and wraps it.
// Resolves to null when WebAssembly or the file is not available; callers then stay on JavaScript.
const MAX = 256; // rows per call, NF_MAX_BATCH in native/include/nf_core.h

async function bytes(url) {
  if (url.protocol === 'file:') { const fs = await import('node:fs'); return fs.readFileSync(url); }
  const r = await fetch(url); if (!r.ok) throw Error(`${url.pathname}: HTTP ${r.status}`); return r.arrayBuffer();
}

// shapes: [[rows, cols], ...] per layer. weights: Float32Array, each layer's weights then biases.
export async function loadCore(shapes, weights, url = new URL('./nf-core.wasm', import.meta.url)) {
  if (typeof WebAssembly !== 'object') return null;
  const { instance } = await WebAssembly.instantiate(await bytes(url), {}), e = instance.exports;
  e.nf_reset();
  const sp = e.nf_alloc(shapes.length * 8), wp = e.nf_alloc(weights.byteLength);
  if (!sp || !wp) return null;
  new Int32Array(e.memory.buffer, sp, shapes.length * 2).set(shapes.flat());
  new Float32Array(e.memory.buffer, wp, weights.length).set(weights);
  if (e.nf_load(sp, shapes.length, wp) !== 0) return null;
  const nin = e.nf_inputs(), nout = e.nf_outputs(), ip = e.nf_alloc(MAX * nin * 8), op = e.nf_alloc(MAX * nout * 8);
  if (!ip || !op) return null;
  // The module never grows its memory, so these views stay valid.
  const I = new Float64Array(e.memory.buffer, ip, MAX * nin), O = new Float64Array(e.memory.buffer, op, MAX * nout);
  return {
    nin, nout,
    run(X, n) { // X: n x nin row major. Returns n x nout row major.
      const out = new Float64Array(n * nout);
      for (let d = 0; d < n; d += MAX) {
        const m = Math.min(MAX, n - d); I.set(X.subarray(d * nin, (d + m) * nin));
        if (e.nf_run(ip, op, m) !== 0) throw Error('nf_run failed');
        out.set(O.subarray(0, m * nout), d * nout);
      }
      return out;
    },
  };
}
