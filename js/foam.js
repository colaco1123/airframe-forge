// Hot wire cutting: wire paths, 4 axis G-code and templates for every foam panel. Needs only the design, no CAD kernel.
import { ShapeUtils, Vector2 } from '../vendor/three/three.module.js';
import { X } from './airfoil.js';
import { slotAt, hasSpar } from './design.js';

const { min, max, hypot, cos, PI, ceil, tan, abs } = Math, f2 = v => (abs(v) < .0005 ? 0 : v).toFixed(3);

// Every panel to cut. `ends` are the span stations, `hand` says which wing half, `trim` is the dihedral bevel sanded on afterwards.
export function panels(D) {
  if (!D.fw) return [];
  const p = D.p, out = [], { P, sb, delta } = D.wing, bevel = s => abs(s - sb) < .01 && delta > .001 ? delta / 2 : 0;
  const add = (name, P, [a, b], o = {}) => { const trim = [bevel(a) && o.wing ? 1 : 0, bevel(b) && o.wing ? 1 : 0], e = trim.map((t, i) => t ? ceil(tan(delta / 2) * thick(P, i ? b : a) / 2 + 2) : 0); out.push({ name, P, a, b, over: e, slot: !!o.wing && hasSpar(D, a, b), ...o }); };
  D.segs.inner.forEach((q, i) => add(`Wing inner ${i + 1}`, P, q, { wing: true, pair: true }));
  D.segs.outer.forEach((q, i) => add(`Wing outer ${i + 1}`, P, q, { wing: true, pair: true }));
  if (D.ft) { const T = D.tail, L = D.Lt, put = (n, q, pair) => { const k = max(1, ceil(q.len / L - 1e-6)); for (let i = 0; i < k; i++) add(k > 1 ? `${n} ${i + 1}` : n, q.P, [q.len * i / k, q.len * (i + 1) / k], { pair }); }; if (T.v) put('V-tail', T.v, true); else { put('Fin', T.f, false); put('Stabiliser', T.h, true); } }
  return out;
}
const thick = (P, s) => max(...X.map(x => P.th(s, x)));

// Centre line of the wire around one end, in wing coordinates: from the trailing edge over the top, round the nose and back underneath.
function trace(D, q, s, slot) {
  const k = D.p.kerf / 2, P = q.P, c = P.chord(s), up = [...X].reverse().map(x => P.pt(s, x, 1));
  const sl = slot && slotAt(D, P, s), xn = x => min(.97, max(.005, (x - P.xle(s)) / c));
  const nose = (n, e) => Array.from({ length: n }, (_, i) => e * (1 - cos(PI / 2 * (i + 1) / n))), aft = (n, a) => Array.from({ length: n + 1 }, (_, i) => a + (1 - a) * i / n);
  const row = xs => xs.map(x => P.pt(s, x, -1));
  const A = sl ? row(nose(22, xn(sl.x - sl.half))) : row(X.slice(1)), B = sl ? row(aft(24, xn(sl.x + sl.half))) : [];
  const off = pts => pts.map((v, i) => { const a = pts[max(0, i - 1)], b = pts[min(pts.length - 1, i + 1)], l = hypot(b[0] - a[0], b[1] - a[1]) || 1; return [v[0] + (b[1] - a[1]) / l * k, v[1] - (b[0] - a[0]) / l * k]; });
  const all = off([...up, ...A, ...B]), cut = up.length + A.length;
  if (!sl) return all;
  const w = max(.05, sl.half - k), top = sl.top - k, l = all[cut - 1][1], r = all[cut][1];
  return [...all.slice(0, cut - 1), [sl.x - w, l], [sl.x - w, top], [sl.x + w, top], [sl.x + w, r], ...all.slice(cut + 1)];
}

// Both ends in cutter coordinates: across from the block's front edge towards the leading edge, and up from the bench.
export function path(D, q, side = 'R') {
  const p = D.p, ends = [trace(D, q, q.a, q.slot && p.slot === 'wire'), trace(D, q, q.b, q.slot && p.slot === 'wire')], all = ends.flat();
  const te = max(...all.map(v => v[0])), le = min(...all.map(v => v[0])), lo = min(...all.map(v => v[1])), hi = max(...all.map(v => v[1]));
  const map = e => e.map(([x, z]) => [p.lead + te - x, p.blkT / 2 + z - (lo + hi) / 2]), e = ends.map(map), L = q.b - q.a;
  // Seen from the front of the cutter, a right panel has its inboard end on the left. A left panel is the other way round.
  const swap = side === 'L'; return { ends: swap ? [e[1], e[0]] : e, over: swap ? [q.over[1], q.over[0]] : q.over, L, block: [L + q.over[0] + q.over[1], te - le + 2 * p.lead, hi - lo + 2 ] };
}

// The wire is straight, so each tower follows the line through both ends of the panel, carried on to where the tower stands.
export function towers(D, q, side) {
  const p = D.p, { ends: [A, B], over, L, block } = path(D, q, side), d0 = p.twO + over[0], at = t => A.map((a, i) => a.map((v, j) => v + (B[i][j] - v) * (t - d0) / L));
  let l = at(0), r = at(p.twD); const all = [...l, ...r], fx = max(10, ceil(10 - min(...all.map(v => v[0])))), fy = max(0, ceil(-min(...all.map(v => v[1])))), sh = v => [v[0] + fx, v[1] + fy];
  return { l: l.map(sh), r: r.map(sh), A, B, fx, fy, L, over, block, travel: [max(...all.map(v => v[0])) + fx, max(...all.map(v => v[1])) + fy] };
}
const dist = (a, b) => hypot(a[0] - b[0], a[1] - b[1]);
export const minutes = (D, q) => { const { ends: [A, B] } = path(D, q); let t = 2 * D.p.lead; for (let i = 1; i < A.length; i++) t += max(dist(A[i], A[i - 1]), dist(B[i], B[i - 1])); return t / D.p.cutF; };

export function gcode(D, q, side = 'R') {
  const p = D.p, T = towers(D, q, side), [a, b, c, d] = p.axes.split(''), nm = q.pair ? `${q.name} ${side}` : q.name, g93 = p.feedM === 'g93', S = Math.round(p.heat / 100 * p.heatS), g = [];
  const say = s => g.push(`(${s.replace(/[()]/g, '')})`), xy = (u, v) => `${a}${f2(u[0])} ${b}${f2(u[1])} ${c}${f2(v[0])} ${d}${f2(v[1])}`;
  say(`Airframe Forge: ${p.name.replace(/[^\x20-\x7e]/g, '')}, ${nm}`); say(`Foam blank at least ${ceil(T.block[0])} long, ${ceil(T.block[1])} wide, ${p.blkT} thick, mm`);
  say(`Towers ${p.twD} mm apart. Left end of the blank ${p.twO} mm from the left tower`); say(`Zero: both ends of the wire on the bench line, ${T.fx} mm in front of the blank`); if (T.fy) say(`Raise the blank ${T.fy} mm above the zero line`);
  say(`The end nearer the ${q.pair ? 'centre line' : 'fuselage'} goes on the ${side === 'L' && q.pair ? 'right' : 'left'}. Trailing edge faces you. Top of the wing up`); say(`Travel needed: ${ceil(T.travel[0])} mm across, ${ceil(T.travel[1])} mm up`); say(`Melt allowance ${p.kerf} mm, cutting speed ${p.cutF} mm/min at the faster end`); say('Run it once in the air with the wire cold');
  g.push('G21', 'G90', 'G94', `M3 S${S}`, 'G4 P5');
  let pl = [0, 0], pr = [0, 0], fa = null, fb = null;
  const go = (l, r, A, B) => { // the faster end of the foam moves at the chosen speed
    const dl = dist(l, pl), dr = dist(r, pr); if (dl < 5e-4 && dr < 5e-4) return; const foam = max(fa ? max(dist(A, fa), dist(B, fb)) : max(dl, dr), 1e-3), t = foam / p.cutF, all = hypot(dl, dr), base = p.feedM === 'xy' ? (dl > .01 ? dl : dr) : all;
    g.push(`G1 ${xy(l, r)} F${(g93 ? 1 / t : base / t).toFixed(1)}`); pl = l; pr = r; fa = A; fb = B; };
  const y0 = [T.l[0][1], T.r[0][1]], y1 = [T.l.at(-1)[1], T.r.at(-1)[1]], F = [T.A[0], T.B[0]], E = [T.A.at(-1), T.B.at(-1)], edge = -T.fx;
  if (g93) g.push('G93'); go([0, y0[0]], [0, y0[1]], [edge, F[0][1]], [edge, F[1][1]]);
  T.l.forEach((v, i) => go(v, T.r[i], T.A[i], T.B[i]));
  go([0, y1[0]], [0, y1[1]], [edge, E[0][1]], [edge, E[1][1]]);
  if (g93) g.push('G94'); g.push('M5', `G0 ${xy([0, 0], [0, 0])}`, 'M2'); return g.join('\n') + '\n';
}

// Templates for cutting by hand: the wire slides round the outside, so they already carry the melt allowance.
export function template(D, q, end) {
  const s = end ? q.b : q.a, t = trace(D, q, s, q.slot && D.p.slot === 'wire'), P = q.P, c = P.chord(s), le = P.xle(s), r = 1.1;
  const pts = t.map(([x, z]) => [x - le, z]), ticks = Array.from({ length: 11 }, (_, i) => i / 10).flatMap(x => [1, -1].map(sd => { const [a, z] = P.pt(s, x, sd); return { n: i10(x), a: [a - le, z], b: [a - le, z - sd * min(4, P.th(s, x) * .3)], sd }; }));
  const nail = [.14, .6].map(x => { const [a, z] = P.pt(s, x, 0); return [a - le, z, r]; }).filter(([x, , h]) => P.th(s, x / c) > 2 * h + 2); return { name: `${q.name}, ${end ? 'outboard' : 'inboard'} end`, pts, ticks, nail, chord: c };
}
const i10 = x => Math.round(x * 10);
export function dxf(t) {
  const o = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$MEASUREMENT', '70', '1', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'], line = (a, b, l) => o.push('0', 'LINE', '8', l, '10', f2(a[0]), '20', f2(a[1]), '30', '0', '11', f2(b[0]), '21', f2(b[1]), '31', '0');
  o.push('0', 'POLYLINE', '8', 'CUT', '66', '1', '10', '0', '20', '0', '30', '0', '70', '1'); for (const [x, z] of t.pts) o.push('0', 'VERTEX', '8', 'CUT', '10', f2(x), '20', f2(z), '30', '0'); o.push('0', 'SEQEND', '8', 'CUT');
  for (const [x, z, r] of t.nail) o.push('0', 'CIRCLE', '8', 'CUT', '10', f2(x), '20', f2(z), '30', '0', '40', f2(r)); for (const k of t.ticks) line(k.a, k.b, 'MARKS'); line([0, 0], [t.chord, 0], 'MARKS');
  o.push('0', 'TEXT', '8', 'MARKS', '10', '0', '20', f2(min(...t.pts.map(v => v[1])) - 8), '30', '0', '40', '4', '1', t.name); o.push('0', 'ENDSEC', '0', 'EOF'); return o.join('\n') + '\n';
}
export function templateSvg(t) { // prints at true size
  const xs = t.pts.map(v => v[0]), zs = t.pts.map(v => v[1]), x0 = min(...xs) - 6, w = max(...xs) - x0 + 6, top = max(...zs) + 8, h = top - min(...zs) + 16, y = z => f2(top - z), X_ = x => f2(x - x0), L = (a, b) => `<path d="M${X_(a[0])} ${y(a[1])}L${X_(b[0])} ${y(b[1])}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f2(w)}mm" height="${f2(h)}mm" viewBox="0 0 ${f2(w)} ${f2(h)}"><g fill="none" stroke="#000" stroke-width=".25"><path d="M${t.pts.map(v => `${X_(v[0])} ${y(v[1])}`).join('L')}Z"/>${t.ticks.map(k => L(k.a, k.b)).join('')}${L([0, 0], [t.chord, 0])}${t.nail.map(n => `<circle cx="${X_(n[0])}" cy="${y(n[1])}" r="${n[2]}"/>`).join('')}</g><g font-family="Arial" font-size="3">${t.ticks.filter(k => k.sd > 0).map(k => `<text x="${X_(k.a[0] - 1)}" y="${y(k.a[1] + 1.5)}">${k.n}</text>`).join('')}<text x="6" y="${f2(h - 3)}" font-size="4">${t.name}. Chord ${t.chord.toFixed(1)} mm, print at 100 %</text></g></svg>\n`;
}
// A flat plate to print instead of sawing one from plywood.
export function templateStl(t, high = 3) {
  const ring = n => { const a = ShapeUtils.area(n); return a < 0 ? [...n].reverse() : n; }, outer = ring(t.pts.filter((v, i, a) => dist(v, a[(i + 1) % a.length]) > .01).map(v => new Vector2(...v))), holes = t.nail.map(([x, z, r]) => ring(Array.from({ length: 20 }, (_, i) => new Vector2(x + r * cos(i * PI / 10), z + r * Math.sin(i * PI / 10)))).reverse());
  const all = [outer, ...holes].flat(), tri = []; for (const [a, b, c] of ShapeUtils.triangulateShape(outer, holes)) tri.push([a, b, c].map(i => [all[i].x, all[i].y, high]), [c, b, a].map(i => [all[i].x, all[i].y, 0]));
  for (const r of [outer, ...holes]) r.forEach((u, i) => { const v = r[(i + 1) % r.length]; tri.push([[u.x, u.y, 0], [v.x, v.y, 0], [v.x, v.y, high]], [[u.x, u.y, 0], [v.x, v.y, high], [u.x, u.y, high]]); });
  const buf = new ArrayBuffer(84 + tri.length * 50), d = new DataView(buf); d.setUint32(80, tri.length, true);
  tri.forEach(([a, b, c], i) => { const u = b.map((x, k) => x - a[k]), w = c.map((x, k) => x - a[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = hypot(...n) || 1; [...n.map(x => x / l), ...a, ...b, ...c].forEach((x, k) => d.setFloat32(84 + i * 50 + k * 4, x, true)); }); return new Uint8Array(buf);
}
// Every cutting file as [path, contents].
export function cutFiles(D, slug) {
  const out = [], qs = panels(D);
  for (const q of qs) {
    if (D.p.cutM === 'cnc') for (const s of q.pair ? ['R', 'L'] : ['R']) out.push([`foam/gcode/${slug(q.pair ? `${q.name} ${s}` : q.name)}.nc`, gcode(D, q, s)]);
    for (const e of [0, 1]) { const t = template(D, q, e), n = slug(t.name); out.push([`foam/templates/${n}.dxf`, dxf(t)], [`foam/templates/${n}.svg`, templateSvg(t)], [`foam/templates/${n}.stl`, templateStl(t)]); }
  }
  return out;
}
