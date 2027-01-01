// Whole aircraft from flat foam sheet and plywood: every part as a flat outline, laid out on sheets, as DXF, SVG and printable pages.
// A part has `faces` (flat plates in the aircraft, for the 3D model) and `flat` (the outline to cut, unfolded where it bends).
import { X } from './airfoil.js';
import { slug } from './exports.js';

const { min, max, hypot, abs, cos, sin, tan, PI, ceil } = Math, lerp = (a, b, t) => a + (b - a) * t;
export const PLY = 680, PK = .3, STEP = .5; // plywood kg/m3, chord position of the fold, chord position of the step
const circle = (x, y, r, n = 28) => Array.from({ length: n }, (_, i) => [x + r * cos(2 * PI * i / n), y + r * sin(2 * PI * i / n)]);
const rect = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const split = (a, b, L) => { const k = max(1, ceil((b - a) / L - 1e-6)); return Array.from({ length: k }, (_, i) => [lerp(a, b, i / k), lerp(a, b, (i + 1) / k)]); };
// Keep the part of an outline between two x values.
function clip(pts, lo, hi) { for (const [v, s] of [[lo, 1], [hi, -1]]) { const o = []; pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length], ia = (a[0] - v) * s >= -1e-9, ib = (b[0] - v) * s >= -1e-9; if (ia) o.push(a); if (ia !== ib) { const t = (v - a[0]) / (b[0] - a[0]); o.push([v, lerp(a[1], b[1], t)]); } }); pts = o; } return pts.filter((a, i, l) => { const b = l[(i + 1) % l.length]; return hypot(a[0] - b[0], a[1] - b[1]) > .01; }); }

// ---- Wing sections that flat sheet can make, as height over the chord c. Bottom of the lowest sheet is 0.
export const foldT = (p, c) => max(p.depH / 100 * c, 3.2 * p.shT);
export const foldB = (p, c) => 1 - (1 - PK) * p.shT / (foldT(p, c) - p.shT); // where the bottom sheet ends and the top sheet carries on alone
export function section(p, c, x) { // [top, bottom] in mm
  const t = p.shT; if (p.depW === 'flat') return [t, 0]; if (p.depW === 'kf2') return [x <= STEP ? 2 * t : t, 0]; if (p.depW === 'kf4') return x <= STEP ? [3 * t, 0] : [2 * t, t];
  const T = foldT(p, c), up = x < PK ? lerp(2 * t, T, x / PK) : lerp(T, t, (x - PK) / (1 - PK)); return [up, x <= foldB(p, c) ? 0 : max(0, up - t)];
}
const cache = new Map();
export function sheetFoil(p, c) { const k = [p.depW, p.shT, p.depH, c.toFixed(1)].join(); if (!cache.has(k)) { if (cache.size > 4000) cache.clear(); const s = X.map(x => section(p, c, x)); cache.set(k, { name: 'sheet', yu: s.map(v => v[0] / c), yl: s.map(v => v[1] / c) }); } return cache.get(k); }
// Nearest smooth section for the lift and drag estimate. NeuralFoil cannot judge steps and folds.
export function proxyFoil(p, c, naca) { const t2 = v => String(Math.round(min(21, max(5, v)))).padStart(2, '0'); if (p.depW === 'fold') { const T = foldT(p, c) / c * 100; return naca(`${Math.round(min(6, max(2, T / 3)))}3${t2(T)}`); } return p.depW === 'kf2' ? naca(`14${t2(150 * p.shT / c)}`) : naca(`00${t2((p.depW === 'kf4' ? 250 : 100) * p.shT / c)}`); }
// Sheet area of a wing section, in mm2, with a little for webs and ribs.
export const secArea = (p, c) => { const t = p.shT; return c * t * { flat: 1, kf2: 1 + STEP, kf4: 1 + 2 * STEP, fold: 1.04 + foldB(p, c) }[p.depW] + (p.depW === 'fold' ? t * (foldT(p, c) - 2 * t) * 1.9 : 0); };
export const plateSpar = p => p.depW !== 'fold'; // the tube sits in a slot in one sheet
export const coreZ = p => p.depW === 'kf4' ? p.shT : 0;
export const stack = p => p.shT * { flat: 1, kf2: 2, kf4: 3 }[p.depW];

export function sheetParts(D) {
  const p = D.p, t = p.shT, pl = p.plyT, g = .4, out = [], { P, h, sb, delta, chord } = D.wing, { spar, joint: J, cs, servo, pod: Q, G } = D, Lm = p.shL - 2 * p.shGap;
  const innerSt = [['ry', D.iw], ['move', D.xw, 0, D.zw]], outerSt = [['move', 0, -sb, 0], ['rx', delta], ['move', 0, sb, 0], ...innerSt], stepsAt = s => delta > .0005 && s > sb ? outerSt : innerSt;
  const tidy = l => l.filter((v, i) => { const w = l[(i + 1) % l.length]; return hypot(...v.map((c, k) => c - w[k])) > .02; }); // no zero length edges
  const push = (name, group, mat, faces, flat, o = {}) => out.push({ name, group, mat, t: mat === 'Y' ? pl : t, faces: faces.map(f => ({ ...f, poly: tidy(f.poly), holes: f.holes.map(tidy) })), flat: { score: [], mark: [], ...flat, out: tidy(flat.out), holes: (flat.holes || []).map(tidy) }, steps: [], qty: 1, ...o });
  // A flat plate lying in one of the main planes
  const plate = (name, group, mat, pts, to, vec, o = {}) => { const { holes = [], axis, kind, score = [], mark = [], ...r } = o; push(name, group, mat, [{ poly: pts.map(to), holes: holes.map(q => q.map(to)), vec, axis, kind }], { out: pts, holes, score, mark }, r); };
  const xy = z => ([x, y]) => [x, y, z], xz = y => ([x, z]) => [x, y, z], yz = x => ([y, z]) => [x, y, z];

  // ---- Wing
  const fr = (s, f) => P.xle(s) + f * chord(s), inP = (a, b, l) => [a, ...l.filter(v => v > a + .01 && v < b - .01), b], hf = cs ? cs.hf : 1;
  const planf = (a, b, f0, f1, notch, e = 0) => { // plate outline between two chord fractions, with the aileron cut away
    const st = inP(a, b, [sb]), front = st.map(s => [fr(s, f0), s]); if (!notch || !cs || cs.b <= a + 5 || cs.a >= b - 5) return [...front, ...[...st].reverse().map(s => [fr(s, f1), s])];
    const u = max(a, cs.a), v = min(b, cs.b), back = []; if (v < b - .01) back.push([fr(b, f1), b], [fr(v, f1), v], [fr(v, hf), v]); else back.push([fr(b, hf), b]); for (const s of [...inP(u, v, [sb])].reverse().slice(1, -1)) back.push([fr(s, hf), s]); if (u > a + .01) back.push([fr(u, hf), u], [fr(u, f1), u], ...inP(a, u, [sb]).reverse().slice(1, -1).map(s => [fr(s, f1), s]), [fr(a, f1), a]); else back.push([fr(a, hf), a]); return [...front, ...back];
  };
  const moving = (a, b) => cs && cs.b > a + 5 && cs.a < b - 5 && min(b, cs.b) - max(a, cs.a) > 14 ? [max(a, cs.a) + (cs.a > a ? g : 0), min(b, cs.b) - (cs.b < b ? g : 0)] : null, sn = D.tail ? 'Aileron' : 'Elevon';
  const channel = (a, b, parts) => { // stepped slot along the spar: parts are [from, to, half width]
    const q = parts.map(([u, v, w]) => [max(a, u), min(b, v), w]).filter(([u, v]) => v - u > .5), L = [], R = []; for (const [u, v, w] of q) for (const s of inP(u, v, [sb])) { const x = spar.line(s)[0]; L.push([x - w, s]); R.push([x + w, s]); } return q.length ? [[...L, ...R.reverse()]] : []; };
  const Rs = (spar.OD + p.fit) / 2, wide = Rs + pl + .2, runs = spar.straight ? [[0, spar.end]] : [[0, sb], ...(spar.end > sb + 15 ? [[sb, spar.end]] : [])], brace = J ? [sb - J.L - .5, sb + J.L + .5] : null;
  const tubeSlot = (a, b) => channel(a, b, runs.flatMap(([u, v]) => brace ? [[u, min(v, brace[0]), Rs], [max(u, brace[0]), min(v, brace[1]), wide], [max(u, brace[1]), v, Rs]] : [[u, v, Rs]]).concat(brace && spar.end < brace[1] ? [[max(sb, spar.end), brace[1], wide]] : []).sort((m, n) => m[0] - n[0]));
  const braceSlot = (a, b) => brace ? channel(a, b, [[brace[0], brace[1], wide]]) : [], servoHole = (a, b) => servo && servo.s > a && servo.s < b ? [rect(servo.x0, servo.x1, servo.s - servo.ln / 2, servo.s + servo.ln / 2)] : [];
  const spans = delta > .0005 || p.depW === 'fold' ? [...split(0, sb, Lm), ...split(sb, h, Lm)] : split(0, h, Lm);
  spans.forEach(([a, b], i) => {
    const o = { steps: stepsAt((a + b) / 2), pair: true }, n = spans.length > 1 ? ` ${i + 1}` : '', mv = moving(a, b), W = (nm, pts, z, q = {}) => plate(nm + n, 'Wing', 'S', pts, xy(z), [0, 0, t], { ...o, ...q });
    if (p.depW !== 'fold') {
      const z = coreZ(p); W('Wing plate', planf(a, b, 0, 1, true), z, { holes: [...tubeSlot(a, b), ...servoHole(a, b)] });
      if (p.depW !== 'flat') W('Wing upper step', planf(a, b, 0, STEP), z + t, { holes: braceSlot(a, b) }); if (p.depW === 'kf4') W('Wing lower step', planf(a, b, 0, STEP), 0, { holes: braceSlot(a, b) });
      if (mv) W(sn, [[fr(mv[0], hf) + g, mv[0]], ...inP(...mv, [sb]).slice(1).map(s => [fr(s, hf) + g, s]), ...inP(...mv, [sb]).reverse().map(s => [fr(s, 1), s])], z, { kind: 'ail', axis: [[fr(mv[0], hf), mv[0], z + t], [fr(mv[1], hf), mv[1], z + t]] }); return;
    }
    const fb = s => min(foldB(p, chord(s)), hf - .01), Bp = [[fr(a, 0), a], [fr(b, 0), b], [fr(b, fb(b)), b], [fr(a, fb(a)), a]]; W('Wing bottom', Bp, 0, { holes: servoHole(a, b) });
    // Top skin: two flat faces folded along the spar line, drawn unfolded
    const top = (s, f) => [fr(s, f), s, section(p, chord(s), f)[0]], M0 = top(a, PK), M1 = top(b, PK), d = M1.map((v, k) => v - M0[k]), dl = hypot(...d), e = d.map(v => v / dl), flat = (q, sd) => { const r = q.map((v, k) => v - M0[k]), y = r[0] * e[0] + r[1] * e[1] + r[2] * e[2]; return [sd * hypot(...r.map((v, k) => v - y * e[k])), y]; };
    const face = (pts, ex = {}) => { const q = pts, nn = [0, 0, 0]; for (const v of q) { const l = abs(flat(v, 1)[0]); if (l < 5) continue; const u = v.map((c, k) => c - M0[k]), w = [e[1] * u[2] - e[2] * u[1], e[2] * u[0] - e[0] * u[2], e[0] * u[1] - e[1] * u[0]], k = (w[2] > 0 ? 1 : -1) / hypot(...w); w.forEach((c, j) => nn[j] += c * k); } const nl = hypot(...nn); nn.forEach((c, j) => nn[j] = c / nl); // the flat plane nearest to all corners
      return { poly: q.map(v => { const k = (v[0] - M0[0]) * nn[0] + (v[1] - M0[1]) * nn[1] + (v[2] - M0[2]) * nn[2]; return v.map((c, j) => c - k * nn[j]); }), holes: [], vec: nn.map(v => -v * t), ...ex }; };
    const F = [top(a, 0), top(b, 0)], rear = []; if (mv) { const u = max(a, cs.a), v = min(b, cs.b); if (v < b - .01) rear.push(top(b, 1), top(v, 1), top(v, hf)); else rear.push(top(b, hf)); if (u > a + .01) rear.push(top(u, hf), top(u, 1), top(a, 1)); else rear.push(top(a, hf)); } else rear.push(top(b, 1), top(a, 1));
    push('Wing top, folded' + n, 'Wing', 'S', [face([M0, F[0], F[1], M1]), face([M0, M1, ...rear])], { out: [flat(M0, 1), flat(F[0], -1), flat(F[1], -1), flat(M1, 1), ...rear.map(q => flat(q, 1))], score: [[[0, 0], [0, dl]]] }, o);
    if (mv) { const q = [top(mv[0], hf + .004), top(mv[1], hf + .004), top(mv[1], 1), top(mv[0], 1)]; push(sn + n, 'Wing', 'S', [face(q, { kind: 'ail', axis: [top(mv[0], hf), top(mv[1], hf)] })], { out: q.map(v => flat(v, 1)) }, o); }
    const hole = (s, x) => section(p, chord(s), (x - P.xle(s)) / chord(s))[0] - t, extra = J ? pl : 0, wx = s => spar.line(s)[0] - Rs - extra - t, wl = hypot(b - a, wx(b) - wx(a));
    push('Wing web' + n, 'Wing', 'S', [{ poly: [[wx(a), a, t], [wx(b), b, t], [wx(b), b, hole(b, wx(b)) - .2], [wx(a), a, hole(a, wx(a)) - .2]], holes: [], vec: [(b - a) / wl * t, -(wx(b) - wx(a)) / wl * t, 0] }], { out: [[0, 0], [wl, 0], [wl, hole(b, wx(b)) - .2 - t], [0, hole(a, wx(a)) - .2 - t]] }, o);
    const k = max(1, ceil((b - a) / 170)); for (let j = 0; j <= k; j++) { const s = j === 0 ? a : j === k ? b - t : lerp(a, b, j / k); if (servo && abs(s + t / 2 - servo.s) < servo.ln / 2 + t) continue; const x0 = spar.line(s)[0] + Rs + extra + .3, x1 = fr(s, min(fb(s), 1 - (1 - PK) * (2 * t + 1.5) / (foldT(p, chord(s)) - t))); if (x1 - x0 < 15) continue; const pts = [[x0, t], [x1, t], [x1, hole(s, x1)], ...(fr(s, PK) > x0 + 1 ? [[fr(s, PK), hole(s, fr(s, PK))]] : []), [x0, hole(s, x0)]]; plate(`Wing rib${n}.${j + 1}`, 'Wing', 'S', pts, xz(s), [0, t, 0], o); }
  });
  if (J) { const L = J.L, zb = plateSpar(p) ? 0 : t + .2, zt = zb + J.h, c = cos(delta), s_ = sin(delta), k = tan(delta / 2), o = z => [sb + L * c - z * s_, L * s_ + z * c], pts = [[sb - L, zb], [sb - zb * k, zb], o(zb), o(zt), [sb - zt * k, zt], [sb - L, zt]].filter((v, i) => delta > .0005 || (i !== 1 && i !== 4)), x = spar.line(sb)[0];
    for (const [nm, x0] of [['front', x - Rs - pl], ['rear', x + Rs]]) plate(`Wing brace ${nm}`, 'Wing', 'Y', pts, yz(x0), [pl, 0, 0], { steps: innerSt, pair: true }); }
  if (Q.twin) { // plywood motor plate in front of the wing, carried by two cheeks glued to the top of it
    const s = h * p.twinY / 100, xl = P.xle(s), c = chord(s), x0 = xl - max(18, p.mD * .7), zc = P.pt(s, .12, 0)[1], w = max(p.mA, p.mB, p.mSh) + 2 * pl + 10, o = { steps: stepsAt(s), pair: true }, tz = f => section(p, c, f)[0];
    plate('Wing motor mount', 'Wing', 'Y', rect(s - w / 2, s + w / 2, zc - w / 2, zc + w / 2), yz(x0), [pl, 0, 0], { ...o, holes: [circle(s, zc, p.mSh / 2), ...[[p.mA, 1, 0], [p.mB, 0, 1]].flatMap(([d, u, v]) => [-1, 1].map(k => circle(s + k * u * d / 2, zc + k * v * d / 2, p.mScr / 2 + .15, 16)))] });
    const ch = [[x0 + pl, zc - w / 2], [xl - .5, zc - w / 2], [xl - .5, tz(0) + .1], [xl + PK * c, tz(PK) + .1], [xl + PK * c, tz(PK) + 5], [xl, max(tz(0) + 10, zc + w / 2)], [x0 + pl, zc + w / 2]];
    for (const [n, y] of [['inner', s - w / 2], ['outer', s + w / 2 - pl]]) plate(`Motor cheek ${n}`, 'Wing', 'Y', ch, xz(y), [0, pl, 0], o);
  }
  if (!D.tail && p.tf) { const c0 = chord(h), x0 = P.xle(h), at = (z, m) => { const q = m ? z / max(1, p.tfD) * .5 : z / p.tfU, c = c0 * (1 - .42 * q); return [x0 + (c0 - c) * .92, c]; }, [ux, uc] = at(p.tfU), [dx, dc] = at(p.tfD, 1), base = [x0, x0 + c0], pts = [[base[0], 0], [ux, p.tfU], [ux + uc, p.tfU], [base[1], 0], ...(p.tfD > 1 ? [[dx + dc, -p.tfD], [dx, -p.tfD]] : [])]; plate('Tip fin', 'Tail', 'S', pts, xz(h), [0, t, 0], { steps: stepsAt(h), pair: true, mark: [[[base[0], 0], [base[1], 0]]] }); }

  // ---- Fuselage: a box with straight sides that bend only at the nose and behind the wing
  const end = G.end, size = D.size, xs = [0, Q.xN, G.xF, end].filter((v, i, a) => !i || v > a[i - 1] + 2), tp = x => size(x).z + size(x).h / 2, bt = x => size(x).z - size(x).h / 2, low = Q.low, half = x => size(x).w / 2, cuts = Q.cuts;
  const U = (f, z = () => 0) => { const u = [0]; for (let i = 1; i < xs.length; i++) u.push(u[i - 1] + hypot(xs[i] - xs[i - 1], f(xs[i]) - f(xs[i - 1]), z(xs[i]) - z(xs[i - 1]))); return x => { let i = 1; while (i < xs.length - 1 && x > xs[i]) i++; return lerp(u[i - 1], u[i], (x - xs[i - 1]) / (xs[i] - xs[i - 1])); }; }; // distance along the bent sheet
  const sec = (x, sd) => { const s = half(min(end, D.xw + chord(0) * .4)); return D.toAir(s, fr(s, x), section(p, chord(s), x)[sd > 0 ? 0 : 1]); }, steps = [0, .002, .1, .2, PK, .4, STEP - .003, STEP + .003, .6, .7, .8, .9, 1];
  const base = (f) => xs.map(x => [x, f(x)]), seat = steps.map(x => sec(x, low ? 1 : -1)).map(v => [v[0], v[2]]).filter((v, i, a) => v[0] > 1 && v[0] < end - 1 && (!i || v[0] > a[i - 1][0] + .05)), f0 = low ? bt : tp;
  const edge = f => { const b = base(f); if (f !== f0 || seat.length < 2) return b; const [l, r] = [seat[0][0], seat.at(-1)[0]]; return [...b.filter(v => v[0] < l - .1), [l - .05, f(l)], ...seat, [min(end, r + .05), f(r)], ...b.filter(v => v[0] > r + .1)]; }, outline = [...edge(tp), ...edge(bt).reverse()];
  const belly = Q.camOn ? null : D.items.find(i => i.belly), ranges = list => list.flatMap(([a, b, n]) => { const e = [a, ...cuts.filter(c => c > a + 20 && c < b - 20), b]; return e.slice(0, -1).map((v, i) => [v, e[i + 1], e.length > 2 ? `${n} ${i + 1}` : n]); });
  const dow = D.tail && seat.length > 1 ? [seat[0][0] - 8, seat.at(-1)[0] + 8].filter(x => x > 6 && x < end - 6) : []; D.bands = dow.length === 2;
  const sideHoles = [...(D.bands ? dow.map(x => circle(x, f0(x) + (low ? 1 : -1) * (t + 5), 2.1)) : []), ...(Q.mNose || Q.mRear ? [rect(Q.xN * .45, Q.xN * .45 + 14, size(Q.xN * .5).z - 2.5, size(Q.xN * .5).z + 2.5)] : []), ...(D.tail && p.cfg !== 'boom' ? [rect(end - 46, end - 32, tp(end) - t - 7, tp(end) - t - 4)] : [])];
  const uS = U(half), mid = q => q.reduce((m, v) => m + v[0], 0) / q.length;
  const facets = (pts, holes, a, b, make) => { const e = [a, ...xs.filter(x => x > a + .5 && x < b - .5), b]; return e.slice(0, -1).map((v, i) => make(clip(pts, v, e[i + 1]), holes.filter(q => mid(q) > v && mid(q) < e[i + 1]), v, e[i + 1])).filter(f => f.poly.length > 2); };
  for (const [a, b, n] of ranges([[0, end, 'Fuselage side']])) { const pts = clip(outline, a, b), hs = sideHoles.filter(q => min(...q.map(v => v[0])) > a + 2 && max(...q.map(v => v[0])) < b - 2), fl = q => q.map(([x, z]) => [uS(x), z]);
    push(n, 'Fuselage', 'S', facets(pts, hs, a, b, (q, H, u, v) => { const k = (half(v) - half(u)) / (v - u), l = hypot(1, k), to = ([x, z]) => [x, half(u) + k * (x - u), z]; return { poly: q.map(to), holes: H.map(r => r.map(to)), vec: [k / l * t, -t / l, 0] }; }), { out: fl(pts), holes: hs.map(fl), score: xs.filter(x => x > a + 1 && x < b - 1).map(x => [[uS(x), bt(x)], [uS(x), tp(x)]]) }, { pair: true }); }
  const inW = x => max(3, half(x) - t), deck = (f, dir, a, b, n, hs = []) => { const e = [a, ...xs.filter(x => x > a + .5 && x < b - .5), b], u = U(f), pts = [...e.map(x => [x, inW(x)]), ...[...e].reverse().map(x => [x, -inW(x)])], fl = q => q.map(([x, y]) => [u(x), y]);
    push(n, 'Fuselage', 'S', facets(pts, hs, a, b, (q, H, c, d) => { const k = (f(d) - f(c)) / (d - c), l = hypot(1, k), to = ([x, y]) => [x, y, f(c) + k * (x - c)]; return { poly: q.map(to), holes: H.map(r => r.map(to)), vec: [dir * k / l * t, 0, -dir * t / l] }; }), { out: fl(pts), holes: hs.map(fl), score: xs.filter(x => x > a + 1 && x < b - 1).map(x => [[u(x), -inW(x)], [u(x), inW(x)]]) }); };
  const hatch = Q.hx1 > Q.hx0 + 10; const open = D.bands && !low ? [seat[0][0] + 6, seat.at(-1)[0] - 6] : null, rear = a => open && open[0] > a ? [[a, open[0], a ? 'Top, middle' : 'Top, nose'], [open[1], end, 'Top, rear']] : [[a, end, a ? 'Top, rear' : 'Top']]; D.under = !!open; // open under the wing, to reach the battery
  for (const [a, b, n] of ranges(hatch ? [[0, Q.hx0, 'Top, nose'], [Q.hx0 + .4, Q.hx1 - .4, 'Hatch'], ...rear(Q.hx1)] : rear(0))) if (b - a > 5) deck(tp, 1, a, b, n);
  for (const [a, b, n] of ranges([[0, end, 'Bottom']])) deck(bt, -1, a, b, n, belly && belly.x > a && belly.x < b ? [circle(belly.x, belly.y, p.camLens / 2 + 1)] : []);
  for (const c of cuts) { const s = size(c), y = half(c) - t; plate('Side joint plate', 'Fuselage', 'S', rect(c - 28, c + 28, s.z - s.h / 2 + t + 1, s.z + s.h / 2 - t - 1), xz(0), [0, -t, 0], { steps: [['move', 0, y, 0]], pair: true }); }
  const former = (n, x, mat, holes = [], full) => { const T_ = mat === 'Y' ? pl : t, a = size(x), b = size(min(end, x + T_)), e = full ? 0 : t, w = max(4, min(a.w, b.w) / 2 - e), z1 = min(a.z + a.h / 2, b.z + b.h / 2) - e, z0 = max(a.z - a.h / 2, b.z - b.h / 2) + e; if (z1 - z0 < 4) return; plate(n, 'Fuselage', mat, rect(-w, w, z0, z1), yz(x), [T_, 0, 0], { holes }); };
  const mount = z => [circle(0, z, p.mSh / 2), ...[[p.mA, 1, 0], [p.mB, 0, 1]].flatMap(([d, u, v]) => [-1, 1].map(k => circle(k * u * d / 2, z + k * v * d / 2, p.mScr / 2 + .15, 16)))];
  if (Q.mNose) former('Motor mount', -pl, 'Y', mount(size(0).z), true); else former('Nose former', 0, 'S', Q.camOn ? [circle(0, size(0).z, p.camLens / 2 + .5)] : []); if (Q.mRear) plate('Motor mount', 'Fuselage', 'Y', rect(-half(end), half(end), bt(end), tp(end)), yz(end), [pl, 0, 0], { holes: mount(G.zc1) }); // motor plates close the ends of the box
  const wireHole = x => { const s = size(x), r = min(6, (s.w / 2 - t) * .5, (s.h / 2 - t) * .5); return r > 1.5 ? [circle(0, s.z, r)] : []; };
  const boomX = p.cfg === 'boom' ? [end - D.sock, end - D.sock / 2, end - pl] : []; let c = 0; for (const x of boomX) former(`Boom former ${++c}`, x, 'Y', [circle(0, G.zc1, (p.bmOD + p.fit) / 2)]);
  const b0 = Q.equipEnd + 1, b1 = (boomX[0] ?? end) - t - 1, nf = max(1, ceil((b1 - b0) / 140)); c = 0; for (let i = 0; i <= nf; i++) { let x = lerp(b0, b1, i / nf); for (const c of cuts) if (x > c - 29 - t && x < c + 29) x = c + 29; if (i && b1 - b0 < 25) break; if (x > 1 && x < end - t) former(`Former ${++c}`, x, 'S', wireHole(x)); }
  { const x0 = Q.xN, x1 = Q.equipEnd, z = -Q.H / 2 + t, e = [x0, x1], hs = [], mk = []; for (const i of D.items) { const r = rect(i.x - i.L / 2, i.x + i.L / 2, i.y - i.W / 2, i.y + i.W / 2); r.forEach((v, k) => mk.push([v, r[(k + 1) % 4]])); if (i.fc && p.fcHx && p.fcHy) for (const a of [-1, 1]) for (const b of [-1, 1]) hs.push(circle(i.x + a * p.fcHx / 2, i.y + b * p.fcHy / 2, p.fcD / 2 + .1, 16)); if (i.belly) hs.push(circle(i.x, i.y, p.camLens / 2 + 1)); }
    plate('Equipment tray', 'Fuselage', 'S', [...e.map(x => [x, inW(x) - .3]), ...[...e].reverse().map(x => [x, .3 - inW(x)])], xy(z), [0, 0, t], { holes: hs, mark: mk }); }

  // ---- Tail: one flat stabiliser with a fin standing on it
  if (D.tail) {
    const T = D.tail, H = T.h, F = T.f, d0 = T.d0, full = d0 + H.len, xh = H.hf * H.cr, lim = 2 * full <= Lm, E = s => H.P.xle(s) + H.P.chord(s), sides = lim ? [1, -1] : [1], st = [['ry', T.it], ['move', T.xt, 0, T.zt]], ax = s => [xh, s * full, t / 2];
    const sPts = lim ? [[H.P.xle(H.len), -full], [0, -d0], [0, d0], [H.P.xle(H.len), full], [xh, full], [xh, -full]] : [[0, 0], [0, d0], [H.P.xle(H.len), full], [xh, full], [xh, 0]], ePts = lim ? [[xh + g, -full], [xh + g, full], [E(H.len), full], [E(0), d0], [E(0), -d0], [E(H.len), -full]] : [[xh + g, 0], [xh + g, full], [E(H.len), full], [E(0), d0], [E(0), 0]];
    plate('Stabiliser', 'Tail', 'S', sPts, xy(-t / 2), [0, 0, t], { steps: st, pair: !lim }); plate('Elevator', 'Tail', 'S', ePts, xy(-t / 2), [0, 0, t], { steps: st, pair: !lim, kind: 'elev', axis: [ax(lim ? -1 : 0), ax(1)] });
    const fx = F.hf * F.cr, FE = s => F.P.xle(s) + F.P.chord(s), zb = t / 2 - d0 + .2, fst = [['move', T.xh, 0, T.zt + d0]], clr = 3; plate('Fin', 'Tail', 'S', [[0, zb], [0, 0], [F.P.xle(F.len), F.len], [fx, F.len], [fx, zb]], xz(t / 2), [0, -t, 0], { steps: fst });
    plate('Rudder', 'Tail', 'S', [[fx + g, clr], [fx + g, F.len], [FE(F.len), F.len], [FE(0), clr]], xz(t / 2), [0, -t, 0], { steps: fst, kind: 'rud', axis: [[fx, t / 2, 0], [fx, t / 2, F.len]] });
    if (p.cfg === 'boom') { const w = max(12, p.bmOD), x1 = T.boomB - T.xh, y = p.bmOD / 2 + .5; plate('Tail plate', 'Tail', 'Y', rect(2, x1, -w, w), xy(0), [0, 0, pl], { steps: [['move', T.xh, 0, T.zb + p.bmOD / 2]], holes: [8, x1 - 12].flatMap(x => [-1, 1].map(s => rect(x, x + 4, min(s * y, s * (y + 2)), max(s * y, s * (y + 2))))) }); }
  }
  const horns = (cs ? 2 : 0) + (D.tail ? 2 : 0); if (horns) plate('Control horn', 'Hardware', 'Y', [[0, 0], [10, 0], [10, 4], [12, 5], [4.5, 21], [1.5, 21], [-2, 5], [0, 4]], xz(0), [0, pl, 0], { steps: [['move', D.xw + 40, 0, D.zw + 70]], qty: horns, hidden: true, holes: [10, 14, 18].map(z => circle(2.7, z, .65, 12)) });
  return out;
}

// ---- Lay the flat parts out on sheets: turn each to lie flat, then fill rows, tallest first.
export function nest(parts, p) {
  const sheets = []; for (const mat of ['S', 'Y']) {
    const W = (mat === 'S' ? p.shL : p.plyL) - 2 * p.shGap, H = (mat === 'S' ? p.shW : p.plyW) - 2 * p.shGap, gap = p.shGap, items = [];
    for (const q of parts.filter(q => q.mat === mat)) for (let k = 0; k < q.qty * (q.pair ? 2 : 1); k++) {
      const mir = q.pair && k % 2, pts = q.flat.out.map(([x, y]) => [mir ? -x : x, y]); let best = null;
      const angles = new Set([0, PI / 2]); pts.forEach((v, i) => { const n = pts[(i + 1) % pts.length]; if (hypot(n[0] - v[0], n[1] - v[1]) > 30) { const a = -Math.atan2(n[1] - v[1], n[0] - v[0]); angles.add(a).add(a + PI / 2); } });
      for (const a of angles) { const c = cos(a), s = sin(a), r = pts.map(([x, y]) => [x * c - y * s, x * s + y * c]), x0 = min(...r.map(v => v[0])), y0 = min(...r.map(v => v[1])), w = max(...r.map(v => v[0])) - x0, h = max(...r.map(v => v[1])) - y0, fits = w <= W && h <= H, score = h * W * .6 + w * h * 1.4 + (fits ? 0 : 1e9 + max(0, w - W) + max(0, h - H)); if (!best || score < best.score) best = { a, x0, y0, w, h, fits, score }; }
      items.push({ q, mir, name: q.name + (q.pair ? mir ? ' L' : ' R' : ''), ...best });
    }
    items.sort((a, b) => b.h - a.h); const mine = [];
    for (const it of items) { let ok = false; for (const s of mine) { const r = s.rows.filter(r => it.h <= r.h + .01 && r.x + it.w <= W).sort((a, b) => a.h - b.h)[0]; if (r) { it.x = r.x; it.y = r.y; r.x += it.w + gap; ok = true; } else if (s.y + it.h <= H) { s.rows.push({ y: s.y, h: it.h, x: it.w + gap }); it.x = 0; it.y = s.y; s.y += it.h + gap; ok = true; } if (ok) { s.items.push(it); break; } } if (!ok) { it.x = it.y = 0; mine.push({ mat, items: [it], rows: [{ y: 0, h: it.h, x: it.w + gap }], y: it.h + gap }); } }
    mine.forEach((s, i) => { s.W = W + 2 * p.shGap; s.H = H + 2 * p.shGap; s.fits = s.items.every(q => q.fits); s.name = `${mat === 'S' ? 'Foam' : 'Plywood'} sheet ${i + 1}`; s.t = mat === 'S' ? p.shT : p.plyT; for (const it of s.items) { const c = cos(it.a), k = sin(it.a); it.at = ([x, y]) => { const u = it.mir ? -x : x; return [u * c - y * k - it.x0 + it.x + p.shGap, u * k + y * c - it.y0 + it.y + p.shGap]; }; } sheets.push(s); });
  } return sheets;
}

// ---- Files
const n3 = v => (abs(v) < 5e-4 ? 0 : v).toFixed(3);
function drawing(items) { // items: { at, q, name }
  const o = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$MEASUREMENT', '70', '1', '0', 'ENDSEC', '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '70', '4', ...[['CUT', 1], ['FOLD', 5], ['MARK', 3], ['TEXT', 8]].flatMap(([n, c]) => ['0', 'LAYER', '2', n, '70', '0', '62', String(c), '6', 'CONTINUOUS']), '0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  const loop = (pts, l) => { o.push('0', 'POLYLINE', '8', l, '66', '1', '10', '0', '20', '0', '30', '0', '70', '1'); for (const [x, y] of pts) o.push('0', 'VERTEX', '8', l, '10', n3(x), '20', n3(y), '30', '0'); o.push('0', 'SEQEND', '8', l); }, line = ([a, b], l) => o.push('0', 'LINE', '8', l, '10', n3(a[0]), '20', n3(a[1]), '30', '0', '11', n3(b[0]), '21', n3(b[1]), '31', '0');
  for (const { at, q, name } of items) { for (const h of q.flat.holes) loop(h.map(at), 'CUT'); loop(q.flat.out.map(at), 'CUT'); for (const s of q.flat.score) line(s.map(at), 'FOLD'); for (const s of q.flat.mark) line(s.map(at), 'MARK'); const [x, y, h] = textAt(q, at); o.push('0', 'TEXT', '8', 'TEXT', '10', n3(x), '20', n3(y), '30', '0', '40', n3(h), '1', name); }
  o.push('0', 'ENDSEC', '0', 'EOF'); return o.join('\n') + '\n';
}
const textAt = (q, at) => { const r = q.flat.out.map(at), x0 = min(...r.map(v => v[0])), x1 = max(...r.map(v => v[0])), y0 = min(...r.map(v => v[1])), y1 = max(...r.map(v => v[1])); return [lerp(x0, x1, .12), (y0 + y1) / 2, max(1.5, min(6, (y1 - y0) * .25, (x1 - x0) * .8 / q.name.length / .7))]; };
export const sheetDxf = s => drawing(s.items);
export const partDxf = q => { const x0 = min(...q.flat.out.map(v => v[0])), y0 = min(...q.flat.out.map(v => v[1])); return drawing([{ q, name: q.name, at: ([x, y]) => [x - x0, y - y0] }]); };
const d = (pts, H, z = 'Z') => 'M' + pts.map(([x, y]) => `${x.toFixed(2)} ${(H - y).toFixed(2)}`).join('L') + z;
export function sheetPaths(s) { const c = [], f = [], m = []; for (const { at, q } of s.items) { c.push(d(q.flat.out.map(at), s.H), ...q.flat.holes.map(h => d(h.map(at), s.H))); f.push(...q.flat.score.map(l => d(l.map(at), s.H, ''))); m.push(...q.flat.mark.map(l => d(l.map(at), s.H, ''))); } return { cut: c.join(''), fold: f.join(''), mark: m.join(''), text: s.items.map(i => { const [x, y, h] = textAt(i.q, i.at); return [x, s.H - y, h, i.name]; }) }; }
const esc = t => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
export function sheetSvg(s) { const q = sheetPaths(s); return `<svg xmlns="http://www.w3.org/2000/svg" width="${s.W}mm" height="${s.H}mm" viewBox="0 0 ${s.W} ${s.H}"><g fill="none" stroke-width=".2"><path id="cut" stroke="#f00" d="${q.cut}"/><path id="fold" stroke="#00f" d="${q.fold}"/><path id="mark" stroke="#090" d="${q.mark}"/></g><g font-family="Arial" fill="#666">${q.text.map(([x, y, h, t]) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${h.toFixed(1)}">${esc(t)}</text>`).join('')}</g></svg>\n`; }
// Full size pages for an ordinary printer, to tape together, glue on the sheet and cut round with a knife.
export function sheetPdf(sheets, [pw, ph] = [210, 297]) {
  const K = 72 / 25.4, mg = 10, w = pw - 2 * mg, h = ph - 2 * mg - 6, f = v => (v * K).toFixed(2), pages = [], L = (a, b) => `${f(a[0])} ${f(a[1])} m ${f(b[0])} ${f(b[1])} l S\n`, loop = p => p.map((v, i) => `${f(v[0])} ${f(v[1])} ${i ? 'l' : 'm'}`).join(' ') + ' h S\n';
  for (const s of sheets) { const xs = s.items.flatMap(i => i.q.flat.out.map(i.at)), W = max(...xs.map(v => v[0])), H = max(...xs.map(v => v[1])), nx = ceil(W / w), ny = ceil(H / h);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const ox = i * w, oy = j * h, hit = s.items.filter(q => { const r = q.q.flat.out.map(q.at); return min(...r.map(v => v[0])) < ox + w && max(...r.map(v => v[0])) > ox && min(...r.map(v => v[1])) < oy + h && max(...r.map(v => v[1])) > oy; }); if (!hit.length) continue;
      let c = `q ${f(mg)} ${f(mg)} ${f(w)} ${f(h)} re W n 1 0 0 1 ${f(mg - ox)} ${f(mg - oy)} cm 0.6 w\n`; for (const q of hit) { c += '0 G [] 0 d\n' + [q.q.flat.out, ...q.q.flat.holes].map(r => loop(r.map(q.at))).join('') + '[6 4] 0 d\n' + q.q.flat.score.map(r => L(...r.map(q.at))).join('') + '[1 3] 0 d\n' + q.q.flat.mark.map(r => L(...r.map(q.at))).join(''); const [x, y, z] = textAt(q.q, q.at); c += `BT /F ${f(z)} Tf ${f(x)} ${f(y)} Td (${q.name.replace(/[()\\]/g, '')}) Tj ET\n`; }
      c += `Q 0.6 G 0.3 w [] 0 d ${f(mg)} ${f(mg)} ${f(w)} ${f(h)} re S\nBT /F 9 Tf ${f(mg)} ${f(ph - 11)} Td (${s.name}, row ${j + 1} of ${ny} from the bottom, column ${i + 1} of ${nx}. Print at 100 %. The frame must measure ${w} x ${h} mm.) Tj ET\n`; pages.push(c); } }
  const o = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']; for (const [i, c] of pages.entries()) o.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${f(pw)} ${f(ph)}]/Resources<</Font<</F 3 0 R>>>>/Contents ${5 + 2 * i} 0 R>>`, `<</Length ${c.length}>>stream\n${c}endstream`);
  let b = '%PDF-1.4\n'; const at = o.map((v, i) => { const k = b.length; b += `${i + 1} 0 obj\n${v}\nendobj\n`; return k; }), x = b.length; return b + `xref\n0 ${o.length + 1}\n0000000000 65535 f \n${at.map(v => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`;
}
export function sheetFiles(D) { const out = D.sheets.flatMap(s => [[`sheets/${slug(s.name)}.dxf`, sheetDxf(s)], [`sheets/${slug(s.name)}.svg`, sheetSvg(s)]]); for (const q of D.flat) out.push([`parts-dxf/${slug(q.name)}${q.qty * (q.pair ? 2 : 1) > 1 ? `-x${q.qty * (q.pair ? 2 : 1)}` : ''}.dxf`, partDxf(q)]); out.push(['sheets/print-at-home-a4.pdf', sheetPdf(D.sheets)]); return out; }
