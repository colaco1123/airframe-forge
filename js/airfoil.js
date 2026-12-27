// Airfoil shapes: NACA generator, UIUC library lookup, .dat parsing, and geometry helpers.
export const N = 41;
export const X = Array.from({ length: N }, (_, i) => (1 - Math.cos(Math.PI * i / (N - 1))) / 2);

export function naca(code) {
  const s = String(code).replace(/\D/g, '');
  let m = 0, p = 0.4, t, k1 = 0, r = 0, five = false;
  if (s.length === 5) {
    const tab = { 210: [0.058, 361.4], 220: [0.126, 51.64], 230: [0.2025, 15.957], 240: [0.29, 6.643], 250: [0.391, 3.23] }[s.slice(0, 3)];
    if (!tab) return null;
    [r, k1] = tab; five = true; t = +s.slice(3) / 100;
  } else if (s.length === 4) { m = +s[0] / 100; p = +s[1] / 10 || 0.4; t = +s.slice(2) / 100; } else return null;
  if (t < 0.03 || t > 0.3) return null;
  const M = 120, U = [], L = [];
  for (let i = 0; i <= M; i++) {
    const x = (1 - Math.cos(Math.PI * i / M)) / 2;
    const th = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    let c, g;
    if (five) { c = x < r ? k1 / 6 * (x ** 3 - 3 * r * x * x + r * r * (3 - r) * x) : k1 * r ** 3 / 6 * (1 - x); g = x < r ? k1 / 6 * (3 * x * x - 6 * r * x + r * r * (3 - r)) : -k1 * r ** 3 / 6; }
    else { const q = x < p ? p : 1 - p; c = x < p ? m / p ** 2 * (2 * p * x - x * x) : m / q ** 2 * (1 - 2 * p + 2 * p * x - x * x); g = 2 * m / q ** 2 * (p - x); }
    const h = Math.hypot(1, g);
    U.push([x - th * g / h, c + th / h]); L.push([x + th * g / h, c - th / h]);
  }
  return resample([...U.reverse(), ...L.slice(1)], 'NACA ' + s);
}

export function fromLibrary(name, lib) {
  const a = lib?.[name.toLowerCase()];
  return a ? { name, yu: a.slice(0, N).map(v => v / 1e5), yl: a.slice(N).map(v => v / 1e5) } : null;
}

export function parseDat(text, name = 'custom') {
  let pts = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().split(/[\s,;]+/).map(Number);
    if (t.length === 2 && t.every(Number.isFinite) && Math.abs(t[0]) <= 1.5) pts.push(t);
  }
  if (pts.length < 14) throw Error('Needs at least 14 coordinate pairs, one "x y" pair per line.');
  // Lednicer files list the upper side LE to TE, then the lower side LE to TE.
  if (pts[0][0] < 0.1) {
    let j = 1; while (j < pts.length && pts[j][0] >= pts[j - 1][0]) j++;
    pts = [...pts.slice(0, j).reverse(), ...pts.slice(j + (Math.abs(pts[j]?.[0]) < 1e-6 ? 1 : 0))];
  }
  return resample(pts, name);
}

// Points run around the outline from trailing edge to trailing edge.
function resample(pts, name) {
  const te = [(pts[0][0] + pts.at(-1)[0]) / 2, (pts[0][1] + pts.at(-1)[1]) / 2];
  const d = p => Math.hypot(p[0] - te[0], p[1] - te[1]);
  let i = 0; pts.forEach((p, k) => { if (d(p) > d(pts[i])) i = k; });
  const c = d(pts[i]), co = (te[0] - pts[i][0]) / c, si = (te[1] - pts[i][1]) / c;
  const q = pts.map(p => { const x = p[0] - pts[i][0], y = p[1] - pts[i][1]; return [(x * co + y * si) / c, (y * co - x * si) / c]; });
  let up = q.slice(0, i + 1).reverse(), lo = q.slice(i);
  const avg = a => a.reduce((s, p) => s + p[1], 0) / a.length;
  if (avg(up) < avg(lo)) [up, lo] = [lo, up];
  const res = s => X.map(x => {
    let k = 1; while (k < s.length - 1 && s[k][0] < x) k++;
    const a = s[k - 1], b = s[k], u = Math.sqrt(Math.max(a[0], 0)), v = Math.sqrt(Math.max(b[0], 0));
    return a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, (Math.sqrt(x) - u) / (v - u || 1)));
  });
  const yu = res(up), yl = res(lo); yu[0] = yl[0] = 0;
  const th = Math.max(...yu.map((v, k) => v - yl[k]));
  if (th < 0.03 || th > 0.35 || yu.some((v, k) => v < yl[k] - 0.002)) throw Error('Those points do not form a usable airfoil outline.');
  return { name, yu, yl };
}

export const blend = (a, b, t) => t <= 0 || a === b ? a : { name: a.name, yu: a.yu.map((v, i) => v + (b.yu[i] - v) * t), yl: a.yl.map((v, i) => v + (b.yl[i] - v) * t) };

export function at(f, x) {
  const u = Math.acos(1 - 2 * Math.min(1, Math.max(0, x))) / Math.PI * (N - 1), i = Math.min(N - 2, u | 0), t = (x - X[i]) / (X[i + 1] - X[i]);
  return [f.yu[i] + (f.yu[i + 1] - f.yu[i]) * t, f.yl[i] + (f.yl[i + 1] - f.yl[i]) * t];
}

export function props(f) {
  let A = 0, Mx = 0, P = 0, th = 0, xt = 0, cam = 0;
  for (let i = 0; i < N; i++) {
    const t = f.yu[i] - f.yl[i];
    if (t > th) { th = t; xt = X[i]; }
    if (Math.abs(f.yu[i] + f.yl[i]) / 2 > Math.abs(cam)) cam = (f.yu[i] + f.yl[i]) / 2;
    if (i) {
      const dx = X[i] - X[i - 1], a = dx * (t + f.yu[i - 1] - f.yl[i - 1]) / 2;
      A += a; Mx += a * (X[i] + X[i - 1]) / 2;
      P += Math.hypot(dx, f.yu[i] - f.yu[i - 1]) + Math.hypot(dx, f.yl[i] - f.yl[i - 1]);
    }
  }
  return { A, xc: Mx / A, P, th, xt, cam };
}
