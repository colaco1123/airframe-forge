// NeuralFoil (Peter Sharpe, MIT) in plain JavaScript: CL, CD and CM of any airfoil, in the browser.
import { X, N } from './airfoil.js';
import { shapes, b64 } from './nf-weights.js';
import { loadCore } from './nf-native.js';

const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), F = new Float32Array(raw.buffer);
const layers = []; { let o = 0; for (const [r, c] of shapes) { layers.push({ r, c, w: F.subarray(o, o + r * c), b: F.subarray(o + r * c, o + r * c + r) }); o += r * c + r; } }
const comb = [1, 7, 21, 35, 35, 21, 7, 1];

// Least squares fit of 8 + 8 CST weights, a leading edge weight and the trailing edge thickness.
export function kulfan(f) {
  const n = 18, A = Array.from({ length: n }, () => new Float64Array(n + 1));
  const add = (x, y, up) => {
    const row = new Float64Array(n), s = Math.sqrt(x) * (1 - x);
    for (let i = 0; i < 8; i++) row[up ? i : i + 8] = s * comb[i] * x ** i * (1 - x) ** (7 - i);
    row[16] = x * (1 - x) ** 8.5; row[17] = up ? x / 2 : -x / 2;
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += row[i] * row[j]; A[i][n] += row[i] * y; }
  };
  for (let i = 0; i < N; i++) { add(X[i], f.yu[i], true); if (i) add(X[i], f.yl[i], false); }
  for (let i = 0; i < n; i++) A[i][i] += 1e-6;
  for (let i = 0; i < n; i++) {
    let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
    [A[i], A[p]] = [A[p], A[i]];
    for (let k = 0; k < n; k++) if (k !== i) { const m = A[k][i] / A[i][i]; if (m) for (let j = i; j <= n; j++) A[k][j] -= m * A[i][j]; }
  }
  return A.map((r, i) => r[n] / r[i]);
}

const sq = v => { for (let i = 0; i < v.length; i++) { const x = v[i], r = Math.sqrt(1 + x * x); v[i] = x >= 0 ? 0.5 * (x + r) : 0.5 / (r - x); } return v; };
const lin = (L, x) => { const y = new Float64Array(L.r); for (let i = 0, k = 0; i < L.r; i++) { let s = L.b[i]; for (let j = 0; j < L.c; j++, k++) s += L.w[k] * x[j]; y[i] = s; } return y; };
function net(x) {
  let h = sq(lin(layers[0], x));
  for (let b = 1; b < layers.length - 1; b += 2) {
    const y = lin(layers[b + 1], sq(lin(layers[b], b === 1 ? h : sq(Float64Array.from(h)))));
    for (let i = 0; i < h.length; i++) h[i] += y[i];
  }
  return lin(layers.at(-1), h);
}

// The same network compiled from C++ to WebAssembly (native/src/nf_core.cpp). It evaluates whole
// batches and gives bit for bit the same numbers as net(), so it is used whenever it has loaded,
// and net() remains the reference and the fallback. Loading never blocks: until it finishes, or if
// it fails, everything runs in JavaScript.
let core = null, wantCore = true;
export const nativeReady = loadCore(shapes, F).then(c => {
  if (!c) return false;
  const x = Float64Array.from({ length: c.nin }, (_, i) => Math.sin(i + 1)), a = net(x), b = c.run(x, 1);
  if (b.length !== a.length || a.some((v, i) => !Object.is(v, b[i]))) { console.warn('nf-core.wasm does not match neuralfoil.js, using JavaScript'); return false; }
  core = c; return true;
}).catch(() => false);
export const useNative = on => { wantCore = !!on; };
export const nativeActive = () => !!core && wantCore;
// n input rows (row major in X) to n output rows.
export function netBatch(X, n) {
  if (core && wantCore) return core.run(X, n);
  const w = layers[0].c, o = layers.at(-1).r, out = new Float64Array(n * o);
  for (let i = 0; i < n; i++) out.set(net(X.subarray(i * w, i * w + w)), i * o);
  return out;
}

// CL, CD and CM at each angle of attack in alphas (degrees). Every angle needs the airfoil and its
// mirror image, so the network sees 2 x alphas.length rows in one batch.
export function aeroMany(k, alphas, Re, ncrit = 9) {
  const n = alphas.length, w = 26, rows = new Float64Array(2 * n * w);
  for (let i = 0; i < n; i++) {
    const a = alphas[i] * Math.PI / 180, c = Math.cos(a);
    const tail = [50 * Math.max(0, k[17]), 0, c, 1 - c * c, (Math.log(Re) - 12.5) / 3.5, 0, (ncrit - 9) / 4.5, 1, 1];
    const x = [...k.slice(0, 17), ...tail]; x[18] = Math.sin(2 * a);
    const xf = [...k.slice(8, 16).map(v => -v), ...k.slice(0, 8).map(v => -v), -k[16], ...tail]; xf[18] = -x[18];
    rows.set(x, i * w); rows.set(xf, (n + i) * w);
  }
  const Y = netBatch(rows, 2 * n), o = layers.at(-1).r;
  return alphas.map((_, i) => { const p = Y.subarray(i * o), q = Y.subarray((n + i) * o); return { cl: (p[1] - q[1]) / 4, cd: Math.exp(((p[2] + q[2]) / 2 - 2) * 2), cm: (p[3] - q[3]) / 40 }; });
}
export const aero = (k, alpha, Re, ncrit = 9) => aeroMany(k, [alpha], Re, ncrit)[0];

// Sweep and the few numbers that aircraft sizing needs.
export function polar(f, Re) {
  const k = f._k ??= kulfan(f), al = Array.from({ length: 25 }, (_, i) => i - 8), pts = aeroMany(k, al, Re).map((r, i) => ({ a: al[i], ...r }));
  let m = pts.findIndex(p => p.a >= 2); while (m < pts.length - 1 && pts[m + 1].cl > pts[m].cl) m++;
  const lo = pts.find(p => p.a === -1), hi = pts.find(p => p.a === 4), slope = (hi.cl - lo.cl) / 5;
  const mid = pts.filter(p => p.a >= -2 && p.a <= 6);
  // Moment about the quarter chord at zero lift.
  const a0 = lo.a - lo.cl / slope, i0 = Math.min(pts.length - 2, Math.max(0, Math.floor(a0 + 8))), t = a0 - pts[i0].a;
  return { pts, clmax: pts[m].cl, aStall: pts[m].a, slope: slope * 180 / Math.PI, a0, cm0: pts[i0].cm + (pts[i0 + 1].cm - pts[i0].cm) * t, cmMid: mid.reduce((s, p) => s + p.cm, 0) / mid.length };
}
export function cdAt(pol, cl) {
  const p = pol.pts; let i = 0; while (i < p.length - 2 && p[i + 1].cl < cl) i++;
  const t = Math.min(1.5, Math.max(-.5, (cl - p[i].cl) / (p[i + 1].cl - p[i].cl || 1)));
  return Math.max(0.005, p[i].cd + (p[i + 1].cd - p[i].cd) * t);
}
