// Instant shape for the screen, drawn straight from the design numbers while the user types. The real CAD replaces it later.
import { X } from './airfoil.js';
import { M, toMatrix } from './matrix.js';

const { min, max, PI, cos, sin, hypot } = Math;
const lin = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
// Skin between two chord fractions, over a list of span stations, closed at both ends.
function skin(P, st, x0, x1, map) {
  const xs = [x0, ...X.filter((x, i) => i % 2 === 0 && x > x0 + .004 && x < x1 - .004), x1], ring = [...xs.map(x => [x, 1]).reverse(), ...xs.map(x => [x, -1])], n = ring.length, pos = [], idx = [];
  st.forEach(s => ring.forEach(([x, sd]) => { const [a, z] = P.pt(s, x, sd); pos.push(...map(s, a, z)); }));
  for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; idx.push(a, a + n, b, b, a + n, b + n); }
  const m = xs.length; for (const [r, f] of [[0, 1], [st.length - 1, 0]]) { const o = pos.length / 3; ring.forEach((_, j) => pos.push(...pos.slice((r * n + j) * 3, (r * n + j) * 3 + 3))); for (let j = 0; j < m - 1; j++) { const a = o + j, b = o + j + 1, c = o + n - 1 - j, d = o + n - 2 - j; f ? idx.push(a, b, c, b, d, c) : idx.push(a, c, b, b, c, d); } }
  return { pos, idx };
}
const flip = g => { for (let i = 0; i < g.idx.length; i += 3) [g.idx[i], g.idx[i + 1]] = [g.idx[i + 1], g.idx[i]]; return g; };
function tube(rings) { const n = rings[0].length, pos = rings.flat(2), idx = []; for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; idx.push(a, b, a + n, b, b + n, a + n); } for (const [r, f] of [[0, 0], [rings.length - 1, 1]]) { const o = pos.length / 3; pos.push(...rings[r].flat()); for (let j = 1; j < n - 1; j++) f ? idx.push(o, o + j, o + j + 1) : idx.push(o, o + j + 1, o + j); } return { pos, idx }; }

export function preview(D) {
  const { p, wing: { P, h, sb }, cs, G, pod: Q } = D, out = [], add = (kind, g) => out.push({ kind, ...g });
  for (const side of [1, -1]) {
    const map = (s, x, z) => D.toAir(side * s, x, z), put = (k, g) => add(k, side > 0 ? g : flip(g)), a0 = cs ? cs.a : h, b0 = cs ? cs.b : h;
    const st = (a, b) => [...new Set([a, ...(sb > a && sb < b ? [sb] : []), b])].flatMap((v, i, r) => i ? lin(r[i - 1], v, 8).slice(1) : [v]);
    if (a0 > 1) put('skin', skin(P, st(0, a0), 0, 1, map));
    if (cs) { put('skin', skin(P, st(a0, b0), 0, cs.hf, map)); { const hx = s => { const [x, z] = P.pt(s, cs.hf, 0); return map(s, x, z); }, ax = [hx(a0 + 1), hx(b0 - 1)]; put('move', { ...skin(P, st(a0 + .6, b0 - .6), cs.hf + .006, 1, map), ctl: 'wing', side, axis: side > 0 ? ax : ax.reverse() }); } if (b0 < h - .5) put('skin', skin(P, st(b0, h), 0, 1, map)); }
    if (!D.tail && p.tf) { const c0 = P.chord(h), x0 = P.xle(h), F = { pt: (z, x, sd) => { const t = z > 0 ? z / p.tfU : -z / max(1, p.tfD) * .5, c = c0 * (1 - .42 * t), y = .45 * (.2969 * Math.sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1036 * x ** 4); return [x0 + (c0 - c) * .92 + x * c, sd * (y * c + p.te / 2 * x)]; } }; const g = skin(F, [-p.tfD, 0, p.tfU], 0, 1, (z, x, y) => map(h + .8, x, z).map((v, i) => i === 1 ? v + side * y : v)); add('skin', side > 0 ? flip(g) : g); }
  }
  if (D.tail) {
    const T = D.tail, surf = (q, steps, mir, t) => { const m = toMatrix([...steps, ...(mir ? [['mirY']] : [])]), map = (s, x, z) => M.pt(m, [x, s, z]), a = 1, b = q.len * (t ? .93 : .95), put = (k, g) => add(k, mir ? flip(g) : g); put('part', skin(q.P, [-T.d0 + 4, 0], 0, q.hf, map)); put('skin', skin(q.P, lin(0, q.len, 4), 0, q.hf, map)); put('skin', skin(q.P, [b, q.len], q.hf, 1, map)); { const hx = s => map(s, q.P.xle(s) + q.hf * q.P.chord(s), 0), ax = [hx(a), hx(b)], ctl = q === T.v ? 'vee' : q === T.f ? 'fin' : 'stab'; put('move', { ...skin(q.P, lin(a, b, 4), q.hf + .01, 1, map), ctl, side: mir ? -1 : 1, axis: mir ? ax.reverse() : ax }); } };
    const d0 = ['move', 0, T.d0, 0];
    if (T.v) for (const k of [0, 1]) surf(T.v, [d0, ['rx', T.v.ang], ['ry', T.it], ['move', T.xt, 0, T.zt]], k);
    else { surf(T.f, [d0, ['rx', PI / 2], ['move', T.xh, 0, T.zt]], 0, p.tail === 't'); const zs = p.tail === 't' ? T.zt + T.d0 + T.f.len + 14 : T.zt; for (const k of [0, 1]) surf(T.h, [d0, ['ry', T.it], ['move', T.xt, 0, zs]], k); }
  }
  const ring = x => { const s = D.size(x), r = max(.4, p.round / 200 * min(s.w, s.h)), a = s.w / 2 - r, b = s.h / 2 - r; return Array.from({ length: 32 }, (_, i) => { const t = (i + .5) / 32 * 2 * PI, u = cos(t), v = sin(t); return [x, Math.sign(u) * a + u * r, s.z + Math.sign(v) * b + v * r]; }); };
  const xs = [...lin(0, 1, 12).map(t => Q.xN * t * t), ...lin(Q.xN, G.xF, 3).slice(1), ...lin(G.xF, G.end, 14).slice(1)]; add('part', tube(xs.map(ring)));
  if (D.fair) { const sd = Q.low ? 1 : -1, z = x => { if (D.ramp != null && x < D.xw + 1) { const q = D.size(D.ramp), e = q.z - sd * (q.h / 2 - .4); return e + (D.zw - e) * (x - D.ramp) / (D.xw - D.ramp); } const f = min(.98, max(.005, (x - D.xw) / p.rootC)), [a, b] = P.pt(0, f, sd); return D.toAir(0, a, b)[2] - sd * .4; }; const g = tube(D.fair.map(([x, y]) => { const t = D.size(x).z, b = z(x), r = [[x, -y, t], [x, y, t], [x, y, b], [x, -y, b]]; return Q.low ? r : r.reverse(); })); add('part', g); } // the fairing that joins body and wing
  if (p.motor === 'wing') { const s = h * p.twinY / 100, xl = P.xle(s), r = p.mD / 2 + 2, z = P.pt(s, .12, 0)[1]; for (const sd of [1, -1]) add('part', tube([xl - max(18, p.mD * .7), xl + .3 * P.chord(s)].map(x => Array.from({ length: 24 }, (_, i) => D.toAir(sd * s, x, z).map((v, k) => v + (k === 1 ? r * cos(i / 12 * PI) : k === 2 ? r * sin(i / 12 * PI) : 0)))))); }
  return out;
}

// Everything that is bought, drawn as simple boxes and tubes: { kind, box | rod | disc }.
export function innards(D) {
  const { p, G, pod: Q, spar, wing: { h, sb, P } } = D, o = [];
  for (const i of D.items) o.push({ kind: i.bat ? 'bat' : 'elec', name: i.name, box: [i.x, i.y, i.z, i.L, i.W, i.H] });
  if (Q.camOn) o.push({ kind: 'elec', name: 'Camera', box: [p.camD / 2 + 3, 0, D.size(0).z, p.camD, p.camW, p.camH] });
  const L = s => { const [x, z] = spar.line(s); return D.toAir(s, x, z); };
  if (spar.straight) o.push({ kind: 'carbon', rod: [L(-spar.end), L(spar.end), spar.OD / 2] }); else { o.push({ kind: 'carbon', rod: [L(-spar.inEnd), L(spar.inEnd), spar.OD / 2] }); if (spar.end > spar.outA + 15) for (const k of [1, -1]) o.push({ kind: 'carbon', rod: [L(k * spar.outA), L(k * spar.end), spar.OD / 2] }); }
  if (D.servo) for (const k of [1, -1]) { const s = D.servo, c = D.toAir(k * s.s, (s.x0 + s.x1) / 2, s.z0 + p.swW / 2 + .3); o.push({ kind: 'elec', name: 'Wing servo', box: [...c, p.swLug, p.swH, p.swW] }); }
  const prop = (x, y, z, d) => { o.push({ kind: 'motor', name: 'Motor', rod: [[x, y, z], [x + d * p.mL, y, z], p.mD / 2] }, { kind: 'prop', disc: [x + d * (p.mL + 6), y, z, p.prop / 2] }); };
  if (Q.mNose) prop(0, 0, D.size(0).z, -1); if (Q.mRear) prop(G.end, 0, G.zc1, 1);
  if (Q.twin) { const s = h * p.twinY / 100; for (const k of [1, -1]) prop(...D.toAir(k * s, P.xle(s) - max(18, p.mD * .7), P.pt(s, .12, 0)[1]), -1); }
  if (p.cfg === 'boom') o.push({ kind: 'carbon', out: true, rod: [[D.tail.boomA, 0, G.zc1], [D.tail.boomB, 0, G.zc1], p.bmOD / 2] });
  return o;
}
