// Builds every printed part as a true solid with OpenCascade, from the numbers in a design.
import * as R from '../vendor/replicad.js';
import { outline, rad, slotAt, hasSpar } from './design.js';
import { at } from './airfoil.js';
import { M, toMatrix } from './matrix.js';

const { min, max, abs, tan, sqrt, hypot, PI } = Math, deg = 180 / PI, B = 4000;

// The same moves on a solid. Steps are ['rx', angle], ['ry', angle], ['move', x, y, z] or ['mirY'].
export function placeShape(s, steps) {
  for (const [k, ...a] of steps) s = k === 'move' ? s.clone().translate(...a) : k === 'mirY' ? s.clone().mirror('XZ') : k === 'mirX' ? s.clone().mirror('YZ') : s.clone().rotate(a[0] * deg, [0, 0, 0], k === 'rx' ? [1, 0, 0] : [0, 1, 0]);
  return s;
}

// ---- Small kernel helpers
const spline = p => R.makeBSplineApproximation(p, { tolerance: .008, degMin: 3, degMax: 5 });
const poly = pts => R.assembleWire(pts.map((p, i) => R.makeLine(p, pts[(i + 1) % pts.length])));
const foilWire = ({ up, lo }) => R.assembleWire([spline([...up].reverse()), spline(lo), R.makeLine(lo.at(-1), up.at(-1))]);
const loft = (w, ruled = true) => R.loft(w, { ruled });
const box = (x0, x1, y0, y1, z0, z1) => R.makeBox([min(x0, x1), min(y0, y1), min(z0, z1)], [max(x0, x1), max(y0, y1), max(z0, z1)]);
const cyl = (r, a, b) => { const d = b.map((v, i) => v - a[i]), l = hypot(...d); return R.makeCylinder(r, l, a, d.map(v => v / l)); };
function cone(r, h, a, d) { // revolved right triangle, base centre a, pointing along d
  const u = abs(d[2]) < .9 ? [d[1], -d[0], 0] : [1, 0, 0], l = hypot(...u), e = u.map(v => v / l), at_ = (k, m) => a.map((v, i) => v + e[i] * k + d[i] * m);
  return R.revolution(R.makeFace(poly([a, at_(r, 0), at_(0, h)])), a, d);
}
const has = s => { try { return s && [...s.faces].length > 0; } catch { return false; } };
let mergeFaces = true; // off for the fuselage, where merging tapered faces breaks them
// One boolean with many tools is far quicker than one boolean per tool.
function bool(kind, s, tools) {
  tools = tools.flat(3).filter(Boolean); if (!tools.length) return s;
  const oc = R.getOC(), op = new oc[kind](), a = new oc.NCollection_List_TopoDS_Shape(), b = new oc.NCollection_List_TopoDS_Shape();
  a.Append(s.wrapped); for (const t of tools) b.Append(t.wrapped);
  op.SetArguments(a); op.SetTools(b); op.SetRunParallel(false); op.Build();
  const bad = op.HasErrors(); if (!bad && kind !== 'BRepAlgoAPI_Common') op.SimplifyResult(true, mergeFaces, 1e-3);
  const out = bad ? null : R.cast(op.Shape()); a.delete(); b.delete(); op.delete();
  if (bad) throw Error('boolean failed');
  return out;
}
const cut = (s, ...t) => bool('BRepAlgoAPI_Cut', s, t);
const fuse = (s, ...t) => bool('BRepAlgoAPI_Fuse', s, t);
const common = (s, ...t) => bool('BRepAlgoAPI_Common', s, t);
// Prism whose cross section [x, z] polygon changes linearly between two span stations.
const prism = (f, a, b, sa = 0, sb = 0) => loft([[a, sa], [b, sb]].map(([s, sh]) => poly(f(s).map(([x, z]) => [x, s + sh * z, z]))));

// ---- Hinged control surface: splits a body into a fixed part and a moving part
function hinge(p, P, body, seg, u0, u1, hf, free0, free1, type) {
  const A = s => P.pt(s, hf, 0), th = s => P.th(s, hf), g = p.hgap, e = .5, v0 = u0 + (free0 ? e : 0), v1 = u1 - (free1 ? e : 0), t0 = min(th(u0), th(u1));
  const lo = u0 - (free0 ? 0 : 1), hi = u1 + (free1 ? 0 : 1), a3 = s => { const [x, z] = A(s); return [x, s, z]; };
  const axis = [a3(u0), a3(u1)], tn = tan(rad(p.defl));
  if (type === 'bevel') {
    const top = s => P.pt(s, hf, 1), bot = s => P.pt(s, hf, -1);
    const back = common(body, prism(s => { const [x, z] = top(s), d = z - bot(s)[1]; const zb = z - d * 1.6; return [[x + g * .5, z + 9], [x + g * .5, z], [x + g * .5 + d * 1.6 * tn, zb], [x + g * .5 + d * 1.6 * tn, zb - 40], [x + B, zb - 40], [x + B, z + 9]]; }, v0 - (free0 ? 0 : 1), v1 + (free1 ? 0 : 1)));
    const fixed = cut(body, prism(s => { const [x, z] = A(s); return [[x, z - 60], [x + B, z - 60], [x + B, z + 60], [x, z + 60]]; }, lo, hi));
    return { fixed, moving: back, axis: [[top(u0)[0], u0, top(u0)[1]], [top(u1)[0], u1, top(u1)[1]]], R: 1 };
  }
  const r = t0 / 2 - .12, q = r + g;
  const V = s => { const [x, z] = A(s), h = 40; return [[x, z], [x - h * tn, z - h], [x + B, z - h], [x + B, z + h], [x - h * tn, z + h]]; };
  let fixed = cut(body, prism(V, lo, hi), cyl(q, a3(lo), a3(hi)));
  let moving = common(body, prism(s => { const [x, z] = A(s); return [[x, z - 40], [x + B, z - 40], [x + B, z + 40], [x, z + 40]]; }, v0 - (free0 ? 0 : 1), v1 + (free1 ? 0 : 1)));
  moving = fuse(moving, cyl(r, a3(v0), a3(v1)));
  const len = v1 - v0, n = max(2, Math.round(len / 38)), Lk = max(6, r * 3), ks = Array.from({ length: n }, (_, i) => v0 + len * (i + .5) / n);
  moving = cut(moving, ks.map(k => cyl(q, a3(k - Lk / 2 - g), a3(k + Lk / 2 + g))));
  let kn = ks.map(k => cyl(r, a3(k - Lk / 2), a3(k + Lk / 2)).fuse(prism(s => { const [x, z] = A(s), w = r * .72; return [[x - q - 1.6, z - w], [x, z - w], [x, z + w], [x - q - 1.6, z + w]]; }, k - Lk / 2, k + Lk / 2)));
  const d = a3(u1).map((v, i) => v - a3(u0)[i]), L = hypot(...d), D = d.map(v => v / L), N = D.map(v => -v);
  if (type === 'pip') {
    const rc = r * .72, hc = min(rc, Lk / 2 + g - .5), sh = g * 1.42, si = min(.4, r * .15); // si roots the cones inside the arm instead of flush on it
    kn = ks.map((k, i) => cut(kn[i], cone(rc * hc / rc, hc, a3(k - Lk / 2 - g + sh), D), cone(rc * hc / rc, hc, a3(k + Lk / 2 + g - sh), N), sh > g ? null : null));
    // A short collar keeps the socket mouth open where the offset cone starts inside the knuckle.
    if (sh > g) kn = ks.map((k, i) => cut(kn[i], cyl(rc + .02, a3(k - Lk / 2 - .5), a3(k - Lk / 2 - g + sh + .01)), cyl(rc + .02, a3(k + Lk / 2 + .5), a3(k + Lk / 2 + g - sh - .01))));
    moving = fuse(moving, ks.flatMap(k => [cone(rc * (1 + si / hc), hc + si, a3(k - Lk / 2 - g - si), D), cone(rc * (1 + si / hc), hc + si, a3(k + Lk / 2 + g + si), N)]));
  }
  fixed = fuse(fixed, kn);
  if (type === 'pin') { const toA = u0 - seg[0] < seg[1] - u1, w = cyl(p.wireD / 2 + .1, a3(toA ? seg[0] - 1 : u0 - 6), a3(toA ? u1 + 6 : seg[1] + 1)); fixed = cut(fixed, w); moving = cut(moving, w); }
  return { fixed, moving, axis, R: r };
}

// ---- One printable piece of a wing or tail panel, in its own local frame (x aft, y along span, z up)
function piece(D, P, [a, b], o) {
  const p = D.p, tipT = P.th(b, .3), capL = o.cap ? tipT * .5 : 0, b1 = b - capL;
  const secs = [a, ...(a < 0 ? [0] : []), b1].map(s => outline(P, s, s === a ? o.shA || 0 : s === b1 && !o.cap ? o.shB || 0 : 0));
  if (o.cap) for (const [f, k] of [[.45, .965], [.8, .86], [1, .7]]) {
    const { up, lo } = outline(P, b1), c = [(up[0][0] * .6 + up.at(-1)[0] * .4), (up[14][2] + lo[14][2]) / 2], g = q => [c[0] + (q[0] - c[0]) * k, b1 + capL * f, c[1] + (q[2] - c[1]) * k];
    secs.push({ up: up.map(g), lo: lo.map(g) });
  }
  let body = loft(secs.map(foilWire));
  const pinHoles = [], keep = [];
  for (const [s, dir, on] of [[a, 1, o.pinA], [b, -1, o.pinB]]) if (on) for (const xn of o.pinX) {
    const [x, z] = P.pt(s, xn, 0), d = min(12, (b - a) * .4); pinHoles.push(cyl(p.pinD / 2 + .06, [x, s - dir, z], [x, s + dir * d, z])); keep.push(cyl(p.pinD / 2 + 1.6, [x, s - dir, z], [x, s + dir * (d + 1), z]));
  }
  if (o.nacelle) { const N = o.nacelle; body = fuse(body, cyl(N.r, [N.x0, N.s, N.z], [N.x1, N.s, N.z])); }
  const sv = o.servo && { ...o.servo }; let svBox;
  if (sv) { const cx = P.chord(sv.s), roof = min(...[sv.x0, (sv.x0 + sv.x1) / 2, sv.x1].map(x => P.pt(sv.s, (x - P.xle(sv.s)) / cx, 1)[1])) - .7, zt = min(sv.z0 + p.swW + .3, roof); svBox = box(sv.x0, sv.x1, sv.s - sv.ln / 2, sv.s + sv.ln / 2, sv.z0 - 30, zt); keep.push(box(sv.x0 - 1.2, sv.x1 + 1.2, sv.s - sv.ln / 2 - 1.2, sv.s + sv.ln / 2 + 1.2, -60, 60)); }
  for (const t of o.bolts || []) keep.push(cyl(p.boltD / 2 + 4, [t, 0, -60], [t, 0, 60]));
  if (o.hollow) body = cut(body, hollow(D, P, a, b1, o, keep));
  const holes = [...(o.holes || []), ...pinHoles, svBox];
  body = cut(body, holes);
  const out = { body, moving: null };
  if (o.ctrl) {
    const u0 = max(o.ctrl.a, a), u1 = min(o.ctrl.b, b1);
    if (u1 - u0 > 14) {
      const r = hinge(p, P, body, [a, b1], u0, u1, o.ctrl.hf, u0 > a + .01, u1 < b1 - .01 || o.cap, o.ctrl.type);
      let mv = r.moving; const sl = o.ctrl.horn;
      if (sl != null && sl > u0 + 3 && sl < u1 - 3) { const [xh] = P.pt(sl, o.ctrl.hf, 0), x0 = xh + r.R + 2, c = P.chord(sl), up = P.pt(sl, min(.97, (x0 + 5 - P.xle(sl)) / c), 1)[1]; mv = cut(mv, box(x0, x0 + 10.2, sl - .9, sl + .9, up - 1, up - 60)); }
      if (o.ctrl.rod) { const [xh, z] = P.pt(u0, o.ctrl.hf, 0), x = xh + r.R + 2.6; mv = cut(mv, cyl(p.pinD / 2 + .08, [x, u0 - 1, z], [x, u0 + 20, z])); out.rod = [x, z]; }
      Object.assign(out, { body: r.fixed, moving: mv, axis: r.axis });
    }
  }
  return out;
}

function hollow(D, P, a, b, o, keep) {
  const p = D.p, tools = [], sk = p.skin, webAt = s => { const c = P.chord(s), x = (D.spar.line(s)[0] - P.xle(s)) / c, w = (max(D.spar.OD, D.joint?.w || 0) / 2 + sk + .4) / c; return [x - w, x + w]; };
  const parts = a < 0 ? [[a, 0], [0, b]] : [[a, b]];
  for (const [u, v] of parts) {
    const n = max(1, Math.round((v - u) / p.ribP));
    for (let i = 0; i < n; i++) {
      const s0 = u + (v - u) * i / n + (i ? .5 : 1), s1 = u + (v - u) * (i + 1) / n - (i < n - 1 ? .5 : 1); if (s1 - s0 < 4) continue;
      const aftEnd = o.ctrl && s1 > o.ctrl.a - 2 && s0 < o.ctrl.b + 2 ? o.ctrl.hf - 7 / P.chord(s1) : .97;
      const w0 = webAt(s0), w1 = webAt(s1);
      for (const [x0, x1] of [[.015, min(w0[0], w1[0])], [max(w0[1], w1[1]), aftEnd]]) {
        const ok = x => min(P.th(s0, x), P.th(s1, x)) > 2 * sk + 1.2; let l = x0, r = x1; while (l < r && !ok(l)) l += .01; while (r > l && !ok(r)) r -= .01; if (r - l < .05) continue;
        const wire = s => { const row = sd => Array.from({ length: 12 }, (_, k) => { const x = l + (r - l) * (1 - Math.cos(PI * k / 11)) / 2, q = P.pt(s, x, sd), e = P.pt(s, min(1, x + .01), sd), f = P.pt(s, max(0, x - .01), sd), k2 = min(2.2, hypot(1, (e[1] - f[1]) / (e[0] - f[0]))); return [q[0], s, q[1] - sd * sk * k2]; }); const U = row(1), Lw = row(-1); for (let k = 0; k < 12; k++) if (U[k][2] - Lw[k][2] < .4) { const m = (U[k][2] + Lw[k][2]) / 2; U[k][2] = m + .2; Lw[k][2] = m - .2; } return R.assembleWire([spline(U), R.makeLine(U.at(-1), Lw.at(-1)), spline([...Lw].reverse()), R.makeLine(Lw[0], U[0])]); };
        let t = loft([wire(s0), wire(s1)]); const bb = t.boundingBox.bounds;
        for (const k of keep) { const kb = k.boundingBox.bounds; if ([0, 1, 2].every(j => kb[0][j] < bb[1][j] && kb[1][j] > bb[0][j])) t = cut(t, k); }
        if (has(t)) tools.push(t);
      }
    }
  }
  return tools;
}

// ---- Whole aircraft
// Flat sheet aircraft: every face is a plate pushed out to its thickness.
function buildSheet(D, step, what) {
  const out = [], warn = []; mergeFaces = false;
  for (const q of D.flat) {
    if (!what.includes(q.group === 'Hardware' ? 'fuselage' : q.group.toLowerCase())) continue; step(q.name);
    try {
      const bodies = q.faces.map(f => { const face = (pts, v) => R.basicFaceExtrusion(R.makeFace(poly(pts)), new R.Vector(v)), n = f.vec.map(v => v * 2), back = pts => pts.map(w => w.map((c, i) => c - f.vec[i] * .5)); let s = face(f.poly, f.vec); if (f.holes.length) s = cut(s, f.holes.map(h => face(back(h), n))); return { s, axis: f.axis, kind: f.kind }; });
      for (const mir of q.pair ? [0, 1] : [0]) out.push({ name: q.name + (q.pair ? mir ? ' L' : ' R' : ''), group: q.group, mat: q.mat, bodies, steps: [...q.steps, ...(mir ? [['mirY']] : [])], print: mir ? [['mirX']] : [], qty: q.qty, mirrored: !!mir, hidden: q.hidden });
    } catch (e) { warn.push(`${q.name}: ${typeof e === 'number' ? 'kernel error' : e.message}`); console.warn(q.name, e); }
  }
  return { parts: out, warn };
}
export function build(D, step = () => {}, what = 'wing tail fuselage') {
  if (D.sh) return buildSheet(D, step, what);
  const does = k => what.includes(k);
  mergeFaces = true;
  const { p, wing: { P, h, sb, delta }, segs, spar, joint: J } = D, tl = !D.tail, out = [], beta = tan(delta / 2), half = delta / 2, warn = [];
  const inner = [['ry', D.iw], ['move', D.xw, 0, D.zw]], outer = [['move', 0, -sb, 0], ['rx', delta], ['move', 0, sb, 0], ...inner];
  const push = (name, group, mat, bodies, steps, print, o = {}) => out.push({ name, group, mat, bodies, steps, print, qty: 1, ...o });
  const guard = (name, f) => { try { return f(); } catch (e) { const m = typeof e === 'number' ? 'kernel error' : e.message; warn.push(`${name}: ${m}`); console.warn(name, e); return null; } };
  const ctrlType = k => (k === 'tail' ? D.ft : D.fw) ? 'bevel' : p.hinge !== 'bevel' && !D.hingeOK[k] ? 'bevel' : p.hinge;
  const stand = b => [['rx', PI / 2 + b]];
  const pair = (name, group, mat, r, steps, print, kind) => {
    const both = [['', []], [' L', [['mirY']]]];
    for (const [sfx, mir] of both) {
      const nm = name + (sfx || ' R'), st = [...steps, ...mir], pr = [...(mir.length ? [['mirY']] : []), ...print];
      const prL = mir.length ? [...print, ['mirX']] : print;
      if (r.moving && r.type === 'pip') push(nm, group, mat, [{ s: r.body }, { s: r.moving, axis: r.axis, kind }], st, prL, { mirrored: !!mir.length });
      else { push(nm, group, mat, [{ s: r.body }], st, prL, { mirrored: !!mir.length }); if (r.moving) push(`${r.mName}${sfx || ' R'}`, group, mat, [{ s: r.moving, axis: r.axis, kind }], st, prL, { mirrored: !!mir.length }); }
    }
  };

  // Wing tools shared by all pieces
  const Rsp = (spar.OD + p.fit) / 2, line = s => { const [x, z] = spar.line(s); return [x, s, z]; }, cs = D.cs && { ...D.cs, type: ctrlType('wing') };
  const twin = p.motor === 'wing', tunX = D.servo ? Math.max((D.servo.x0 + 7 - P.xle(D.servo.s)) / P.chord(D.servo.s), (spar.xRoot + spar.OD / 2 + 5) / p.rootC) : .45, far = max(D.servo?.s || 0, twin ? h * p.twinY / 100 : 0);
  const tun = s => { const [x, z] = P.pt(s, tunX, 0); return [x, s, z]; }, tunR = min(2.8, P.th(max(1, min(far, h * .8)), tunX) / 2 - .9);
  const sparHoles = (a, b) => {
    const t = [];
    if (D.fw) { // foam: every opening reaches the underside, where a wire or a knife can get in
      if (hasSpar(D, a, b)) t.push(prism(s => { const q = slotAt(D, P, min(b, max(a, s))); return [[q.x - q.half, q.lo - 60], [q.x + q.half, q.lo - 60], [q.x + q.half, q.top], [q.x - q.half, q.top]]; }, a - 4, b + 4));
      if (J) for (const [on, u, v] of [[abs(b - sb) < .01, sb - J.L - 1, sb + 4], [abs(a - sb) < .01, sb - 4, sb + J.L + 1]]) if (on) t.push(prism(s => { const [x, z] = spar.line(a > sb - .01 ? max(s, sb) : min(s, sb)), e = .3; return [[x - J.w / 2 - e, z - 60], [x + J.w / 2 + e, z - 60], [x + J.w / 2 + e, z + J.h / 2 + e], [x - J.w / 2 - e, z + J.h / 2 + e]]; }, u, v));
      if (far && a < far) t.push(prism(s => { const [x, z] = P.pt(s, tunX, -1); return [[x - 2, z - 30], [x + 2, z - 30], [x + 2, z + min(5, tunR + 2)], [x - 2, z + min(5, tunR + 2)]]; }, a - 1, min(b + 1, far))); // groove for the servo leads
      return t;
    }
    if (spar.straight) { if (a < spar.end) t.push(cyl(Rsp, line(max(a - 1, -spar.end)), line(min(b + 1, spar.end)))); }
    else if (b <= sb + .01) { t.push(cyl(Rsp, line(max(a - 1, -spar.inEnd)), line(min(b, spar.inEnd)))); }
    else if (spar.end > spar.outA + 15 && a < spar.end) t.push(cyl(Rsp, line(max(a - 1, spar.outA)), line(min(b + 1, spar.end))));
    if (J) { const f = (s, e = p.fit / 2) => { const [x, z] = spar.line(s); return [[x - J.w / 2 - e, z - J.h / 2 - e], [x + J.w / 2 + e, z - J.h / 2 - e], [x + J.w / 2 + e, z + J.h / 2 + e], [x - J.w / 2 - e, z + J.h / 2 + e]]; };
      if (abs(b - sb) < .01) { t.push(prism(f, max(a + .1, sb - J.L - 1.2), sb + 2)); if (a < 0) t.push(prism(f, -sb - 2, -sb + J.L + 1.2)); }
      if (abs(a - sb) < .01) t.push(prism(s => { const q = max(s, sb), [x, z] = spar.line(q); return f(q); }, sb - 2, sb + J.L + 1.2)); }
    if (far && tunR > .8) { const A = a < 0 ? max(a - 1, -far) : a - 1, E = min(b + 1, far); if (E > max(a, 0)) { if (a < 0) { const [x, z] = P.pt(0, tunX, 0), l = min(-a + 1, far), [xl, , zl] = tun(l); t.push(cyl(tunR, [xl, -l, zl], [x, 0, z]), cyl(tunR, [x, 0, z], tun(E)), R.makeSphere(tunR + .3).translate(x, 0, z)); } else t.push(cyl(tunR, tun(A), tun(E))); } }
    return t;
  };
  let pod; // in foam, a motor pod is a printed part that slips over the leading edge
  const wingPiece = (seg, i, side) => {
    const [a, b] = seg, inn = side === 'in', last = inn ? abs(b - sb) < .01 : i === segs.outer.length - 1, holes = sparHoles(a, b), o = { cap: !D.fw && !inn && last && !(tl && p.tf), pinX: [min(.62, (cs?.hf ?? 1) - .12)], hollow: p.build === 'hollow' };
    o.shA = !inn && i === 0 ? beta : inn && a < 0 && abs(b - sb) < .01 ? beta : 0; o.shB = inn && last ? -beta : 0;
    o.pinA = inn ? !(a < 0 && last && J) : !(i === 0 && J); o.pinB = inn ? !(last && J) : !last; if (D.fw) o.pinA = o.pinB = o.hollow = false;
    if (cs && cs.b > a + 5 && cs.a < b - 5) o.ctrl = { ...cs };
    if (o.ctrl && D.servo && D.servo.s > a && D.servo.s < b) { o.servo = D.servo; o.ctrl.horn = D.servo.s + D.servo.ln / 2 - 4; }
    if (a < 0 || (D.fw && a === 0)) {
      o.bolts = D.boltX; for (const x of D.boltX) holes.push(cyl(D.fw ? D.boltR + .15 : p.boltD / 2 + .2, [x, 0, -80], [x, 0, 80]));
      if (far) { const [x, , z] = tun(0), up = D.pod.low ? 80 : -80; holes.push(cyl(max(3, tunR + 1), [x, 0, D.fw ? -up : z], [x, 0, up])); }
      if (o.ctrl) o.ctrl.a = max(o.ctrl.a, 4);
    }
    if (twin) { const s0 = h * p.twinY / 100, r = p.mD / 2 + 2, all = [...segs.inner, ...segs.outer], sg = all.find(q => s0 >= q[0] && s0 < q[1]) || all.at(-1);
      if (sg === seg && (a >= 0)) { const s = max(a + r + 1, min(b - r - 1, s0)), c = P.chord(s), xl = P.xle(s), z = P.pt(s, .12, 0)[1], x0 = xl - max(18, p.mD * .7); const bore = [cyl(r - 2.4, [x0 + 3.6, s, z], [xl + 1, s, z]), ...motorHoles([x0, s, z], 1)];
        if (D.fw) pod = { s, r, z, x0, x1: xl + .34 * c, bore }; else { o.nacelle = { s, r, z, x0, x1: xl + .34 * c }; holes.push(...bore); } const [tx, , tz] = tun(s), zl = P.pt(s, .3, -1)[1]; holes.push(box(xl - 4, tx + 2, s - 2, s + 2, zl - 12, zl + 1.7), cyl(2, [tx, s, zl - 6], [tx, s, tz])); }
      else if (sg === seg && a < 0) warn.push('Wing motors: move them outboard, the centre piece holds the wing bolts.'); }
    if (tl && p.tf && !inn && last) for (const xn of [.22, .52]) { const [x, z] = P.pt(b, xn, 0); holes.push(cyl(1.2, [x, b + 1, z], [x, b - 16, z])); }
    o.holes = holes; return piece(D, P, seg, o);
  };
  function motorHoles([x, y, z], dir) { const t = [cyl(p.mSh / 2, [x - dir, y, z], [x + dir * 4.5, y, z])], r = p.mScr / 2 + .15; for (const [d, u, v] of [[p.mA, 1, 0], [p.mB, 0, 1]]) for (const k of [-1, 1]) t.push(cyl(r, [x - dir, y + k * u * d / 2, z + k * v * d / 2], [x + dir * 4.5, y + k * u * d / 2, z + k * v * d / 2])); return t; }

  const nW = segs.inner.length + segs.outer.length; let c = 0;
  if (does('wing')) segs.inner.forEach((seg, i) => {
    step(`Wing piece ${++c} of ${nW}`);
    const r = guard('Wing piece ' + c, () => wingPiece(seg, i, 'in')); if (!r) return; r.type = cs?.type;
    if (D.fw) pair(`Wing inner ${i + 1}`, 'Wing', 'F', { ...r, mName: `Aileron inner ${i + 1}` }, inner, stand(0), 'ail');
    else if (i === 0) {
      if (r.moving) { // the centre piece carries one surface each side: mirror the cut across
        const lft = r.moving.clone().mirror('XZ'), other = r.body.clone().mirror('XZ'), hb = p.span; // keep the right half of one and the left half of the other
        const right = common(r.body, box(-B, B, 0, hb, -200, 200)), left = right.clone().mirror('XZ'); r.body = fuse(right, left); r.left = lft;
      }
      const bodies = [{ s: r.body }], st = stand(half && abs(seg[1] - sb) < .01 ? half : 0); const mv = r.moving ? [{ s: r.moving, axis: r.axis, kind: 'ail' }, { s: r.left, axis: r.axis.map(([x, y, z]) => [x, -y, z]), kind: 'ail', left: true }] : [];
      if (cs?.type === 'pip') push('Wing centre', 'Wing', 'W', [...bodies, ...mv], inner, st);
      else { push('Wing centre', 'Wing', 'W', bodies, inner, st); mv.forEach((m, k) => push(`Aileron centre ${k ? 'L' : 'R'}`, 'Wing', 'W', [m], inner, st)); }
    } else pair(`Wing inner ${i}`, 'Wing', 'W', { ...r, mName: `Aileron inner ${i}` }, inner, stand(0), 'ail');
  });
  if (does('wing')) segs.outer.forEach((seg, i) => { step(`Wing piece ${++c} of ${nW}`); const r = guard('Wing piece ' + c, () => wingPiece(seg, i, 'out')); if (r) pair(`Wing outer ${i + 1}`, 'Wing', D.fw ? 'F' : 'W', { ...r, type: cs?.type, mName: `${tl ? 'Elevon' : 'Aileron'} ${i + 1}` }, outer, stand(i ? 0 : half), 'ail'); });
  if (D.fw && does('wing')) {
    guard('Bolt sleeve', () => D.boltX.forEach((x, i) => { const xn = (x - P.xle(0)) / P.chord(0), lo = P.pt(0, xn, -1)[1], up = P.pt(0, xn, 1)[1]; push(`Wing bolt sleeve ${i ? 'rear' : 'front'}`, 'Wing', 'P', [{ s: cut(cyl(D.boltR, [x, 0, lo], [x, 0, up]), cyl(p.boltD / 2 + .2, [x, 0, lo - 1], [x, 0, up + 1])) }], inner, []); }));
    if (pod) guard('Motor pod', () => { const { s, r, z, x0, x1, bore } = pod, w = r + 6, wing = loft([s - w, s + w].map(v => foilWire(outline(P, v)))); let q = cut(cyl(r, [x0, s, z], [x1, s, z]), bore, wing);
      const big = [...q.solids || []]; if (big.length > 1) q = big.reduce((a, b) => R.measureVolume(b) > R.measureVolume(a) ? b : a); pair('Motor pod', 'Wing', 'P', { body: q }, s > sb ? outer : inner, [['ry', -PI / 2]]); });
  }
  if (J && does('wing')) guard('Wing joiner', () => {
    step('Wing joiner'); const f = s => { const [x, z] = spar.line(s); return [[x - J.w / 2, z - J.h / 2], [x + J.w / 2, z - J.h / 2], [x + J.w / 2, z + J.h / 2], [x - J.w / 2, z + J.h / 2]]; };
    const i = prism(f, sb - J.L, sb, 0, -beta), o = placeShape(prism(f, sb, sb + J.L, beta, 0), outer.slice(0, 3));
    let s = fuse(i, o);
    if (J.socket) s = cut(s, cyl(Rsp, line(sb - J.L - 2), line(sb - 2)), placeShape(cyl(Rsp, line(sb + 2), line(sb + J.L + 2)), outer.slice(0, 3)));
    for (const [n, m] of [['R', []], ['L', [['mirY']]]]) push('Wing joiner ' + n, 'Wing', 'P', [{ s }], [...inner, ...m], [['ry', PI / 2]], { mirrored: !!m.length });
  });
  if (tl && p.tf && does('wing')) guard('Tip fins', () => {
    step('Tip fins'); const c0 = P.chord(h), x0 = P.xle(h), hgt = p.tfU, dn = p.tfD, th = .09, W2 = z => { const t = z > 0 ? z / hgt : -z / max(1, dn) * .5, c = c0 * (1 - .42 * t); return { c, x: x0 + (c0 - c) * .92 }; };
    const sec = z => { const { c, x } = W2(z), n = 24, r = sd => Array.from({ length: n + 1 }, (_, i) => { const u = (1 - Math.cos(PI * i / n)) / 2, y = 5 * th * (.2969 * sqrt(u) - .126 * u - .3516 * u * u + .2843 * u ** 3 - .1036 * u ** 4); return [x + u * c, h + .8 + sd * (y * c + p.te / 2 * u), z]; }); return { up: r(1), lo: r(-1) }; };
    let s = loft([-dn, 0, hgt].filter((z, i) => i || dn > 0).map(z => foilWire(sec(z)))).intersect(box(-B, B, h, h + 60, -B, B));
    for (const xn of [.22, .52]) { const [x, z] = P.pt(h, xn, 0); s = cut(s, cyl(1.65, [x, h - 1, z], [x, h + 40, z])); }
    pair('Tip fin', 'Tail', 'W', { body: s }, outer, [['rx', PI / 2]]);
  });

  // Tail
  let hubArms = [];
  if (D.tail) {
    const T = D.tail, d0 = T.d0, tt = ctrlType('tail');
    const arm = (q, ch, len, xcut) => { const f = q.P.foil(0), pr = { ...q.P }; const o = s => { const g = outline({ ...q.P, chord: () => ch, xle: () => 0, pt: (ss, x, sd) => { const [u, l] = at(f, x); return [x * ch, ((sd > 0 ? u : l) * ch) + sd * p.te * x / 2]; } }, s); return g; }; let s = loft([foilWire(o(0)), foilWire(o(len))]); return cut(s, box(xcut, B, -50, len + 50, -80, 80)); };
    const pins = (ch, s0) => [.2, .5].map(x => cyl(p.pinD / 2 + .06, [x * ch, s0 - 12, 0], [x * ch, s0 + 1, 0]));
    const surf = (q, name, steps, o) => { if (!does('tail')) return; const S = divideLen(q.len, D.Lt); S.forEach((seg, i) => { step(`${name} ${i + 1}`); guard(name, () => {
        const last = i === S.length - 1, tipIn = o.t && last, r = piece(D, q.P, seg, { cap: last && !tipIn && !D.ft, pinX: [.2, .5], pinA: true, pinB: !last || tipIn, holes: [], ctrl: { a: i ? 0 : 1, b: q.len * (o.t ? .93 : .95), hf: q.hf, type: tt, horn: i ? null : o.horn ?? 14, rod: o.rod && !i } }), nm = S.length > 1 ? `${name} ${i + 1}` : name, st = [['move', 0, d0, 0], ...steps];
        if (r.rod) T.rod = [r.rod[0], d0 + 20];
        if (o.single) { const mk = (n, b) => push(n, 'Tail', D.ft ? 'F' : 'W', b, st, stand(0)); if (tt === 'pip' && r.moving) mk(nm, [{ s: r.body }, { s: r.moving, axis: r.axis, kind: o.kind }]); else { mk(nm, [{ s: r.body }]); if (r.moving) mk(o.mover + (S.length > 1 ? ` ${i + 1}` : ''), [{ s: r.moving, axis: r.axis, kind: o.kind }]); } }
        else pair(nm, 'Tail', D.ft ? 'F' : 'W', { ...r, type: tt, mName: o.mover + (S.length > 1 ? ` ${i + 1}` : '') }, st, stand(0), o.kind); }); }); };
    const base = [['move', T.xt, 0, T.zt]], armIn = (s, ang, it) => placeShape(s, [['rx', ang], ...(it ? [['ry', it]] : []), ['move', T.xh, 0, T.zt]]);
    guard('Tail mount', () => {
      if (T.v) { const x = T.v.hf * T.v.cr - 1.5; hubArms = [T.v.ang, PI - T.v.ang].map(a => armIn(a > 1.6 ? cut(arm(T.v, T.v.cr, d0, x), pins(T.v.cr, d0)).clone().mirror('XY') : cut(arm(T.v, T.v.cr, d0, x), pins(T.v.cr, d0)), a, T.it)); }
      else if (p.tail === 't') hubArms = [armIn(cut(arm(T.f, T.f.cr, d0, T.f.hf * T.f.cr - 1.5), pins(T.f.cr, d0)), PI / 2, 0)];
      else { const xc = T.h.hf * T.h.cr - 1.5, s = cut(arm(T.h, T.h.cr, d0, xc), pins(T.h.cr, d0)); hubArms = [armIn(s, 0, T.it), armIn(s.clone().mirror('XZ'), 0, T.it), armIn(cut(arm(T.f, T.f.cr, d0, min(xc, T.f.hf * T.f.cr - 1.5)), pins(T.f.cr, d0)), PI / 2, 0)]; }
    });
    if (T.v) surf(T.v, 'V-tail', [['rx', T.v.ang], ['ry', T.it], ['move', T.xt, 0, T.zt]], { mover: 'Ruddervator', kind: 'elev' });
    else {
      surf(T.f, 'Fin', [['rx', PI / 2], ['move', T.xh, 0, T.zt]], { mover: 'Rudder', kind: 'rud', single: true, t: p.tail === 't', horn: 14 });
      const zs = p.tail === 't' ? T.zt + d0 + T.f.len + 14 : T.zt;
      surf(T.h, 'Stabiliser', [['ry', T.it], ['move', T.xt, 0, zs]], { mover: 'Elevator', kind: 'elev', rod: true });
      if (p.tail === 't' && does('tail')) guard('T-tail cap', () => {
        step('T-tail cap'); const xc = T.h.hf * T.h.cr - 1.5, s = cut(arm(T.h, T.h.cr, d0, xc), pins(T.h.cr, d0)), fc = T.f.P.chord(T.f.len), dn = cut(arm(T.f, fc, 14, min(xc, T.f.hf * fc - 1.5)), pins(fc, 14));
        const cap = fuse(placeShape(s, [['ry', T.it]]), placeShape(s.clone().mirror('XZ'), [['ry', T.it]]), placeShape(dn, [['rx', -PI / 2]]));
        push('T-tail cap', 'Tail', 'P', [{ s: cap }], [['move', T.xt, 0, zs]], [['rx', PI]]);
      });
    }
    if (p.cfg === 'boom' && does('tail')) guard('Tail mount', () => {
      step('Tail mount'); const r = p.bmOD / 2, x0 = T.xh - 4, x1 = T.boomB, th = p.tlT / 100 * T.hubC.cr;
      let s = cyl(r + 2.2, [x0, 0, T.zb], [x1, 0, T.zb]); if (!T.v && p.tail !== 't') s = fuse(s, box(T.xh + 2, x1, -min(4.5, r), min(4.5, r), T.zb, T.zt)); s = fuse(s, hubArms);
      s = cut(s, cyl(r + p.fit / 2, [x0 - 1, 0, T.zb], [x1 + 1, 0, T.zb]));
      push('Tail mount', 'Tail', 'P', [{ s }], [], [['ry', -PI / 2]]); hubArms = [];
    });
  }
  mergeFaces = false;
  if (does('fuselage')) guard('Fuselage', () => fuselage(D, step, push, hubArms, motorHoles, inner, tun, far, tunR, guard));

  mergeFaces = true;
  // Control horns
  if (does('fuselage')) guard('Control horn', () => {
    step('Control horns'); let s = prism(z => [[0, 0], [10, 0], [10, 4], [12, 5], [4.5, 21], [1.5, 21], [-2, 5], [0, 4]], 0, 1.6);
    s = cut(s, [10, 14, 18].map(z => cyl(.65, [z > 16 ? 2.9 : 2.6, -1, z], [z > 16 ? 2.9 : 2.6, 3, z])));
    push('Control horn', 'Hardware', 'P', [{ s }], [['move', D.xw + 40, 0, D.zw + 70]], [['rx', PI / 2]], { qty: (D.cs ? 2 : 0) + (D.tail ? (D.tail.v ? 2 : 2) : 0), hidden: true });
  });
  return { parts: out, warn };
}
const divideLen = (len, L) => { const k = max(1, Math.ceil(len / L - 1e-6)); return Array.from({ length: k }, (_, i) => [len * i / k, len * (i + 1) / k]); };

function fuselage(D, step, push, hubArms, motorHoles, inner, tun, far, tunR, guard) {
  const { p, G, pod: Q } = D, { w, H, W } = Q, T = D.tail, end = G.end, low = Q.low, sg = low ? -1 : 1;
  step('Fuselage shell');
  const rr = (x, off) => { const s = D.size(x), ww = max(3, s.w - 2 * off), hh = max(3, s.h - 2 * off), r = max(.4, p.round / 100 * min(s.w, s.h) / 2 - off * .9), a = ww / 2, b = hh / 2, k = r * (1 - Math.SQRT1_2), P = (y, z) => [x, y, s.z + z];
    const e = []; const C = [[1, 1], [-1, 1], [-1, -1], [1, -1]]; C.forEach(([u, v], i) => { const horiz = i % 2 === 0, A = horiz ? P(u * a, v * (b - r)) : P(u * (a - r), v * b), Z = horiz ? P(u * (a - r), v * b) : P(u * a, v * (b - r)); e.push(R.makeThreePointArc(A, P(u * (a - k), v * (b - k)), Z)); const [u2, v2] = C[(i + 1) % 4], N = horiz ? P(u2 * (a - r), v2 * b) : P(u2 * a, v2 * (b - r)); if (a - r > .02 || b - r > .02) e.push(R.makeLine(Z, N)); }); return R.assembleWire(e); };
  const stations = (x0, x1) => { const s = new Set([x0, x1]), add = x => x > x0 + 1.5 && x < x1 - 1.5 && s.add(x); [0, .03, .08, .15, .24, .35, .48, .64, .82, 1].forEach(t => add(Q.flat + (Q.xN - Q.flat) * t)); add(G.xF); const n = p.cfg === 'boom' || !T ? 9 : 8; for (let i = 1; i <= n; i++) add(G.xF + (end - G.xF) * i / n); return [...s].sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 1.2 || v === x1); };
  const shell = (off, x0, x1) => loft(stations(x0, x1).map(x => rr(x, off)));
  const in0 = Q.mNose ? 4 : Q.camOn ? 2 : Q.flat + 1.5, in1 = p.cfg === 'boom' ? end - D.sock : Q.mRear ? end - 4 : T ? max(G.xF + 5, T.xh - 2) : end - 3;
  const wingFrame = s => placeShape(s, inner), cr = p.rootC;
  const cutsAt = Q.cuts, edges = [0, ...cutsAt, end], N = edges.length - 1, y = B;
  const bb = q => q.boundingBox.bounds, touches = (q, i, m = 0) => { const [[a], [b]] = bb(q); return b > edges[i] - m && a < edges[i + 1] + m; };
  let segs = edges.slice(0, -1).map((u, i) => {
    const v = edges[i + 1], a = max(u, in0), b = min(v, in1);
    if (b - a < 8) return shell(0, u, v);
    return cut(shell(0, u, v), shell(w, a === u ? u - 1 : a, b === v ? v + 1 : b));
  });
  // Fairing that fills the space between the body and the wing, cut to the wing so the incidence is already in it
  const wb = W / 2 + 3, Pw = D.wing.P, wingBody = loft([-wb, 0, wb].map(s => foilWire(outline(Pw, s)))), far_ = H * 3 + abs(D.zw);
  const pyl = !D.fair ? null : (() => { const plan = [...D.fair, ...[...D.fair].reverse().map(([x, y]) => [x, -y])], col = loft([sg > 0 ? -1 : -far_, sg > 0 ? far_ : 1].map(z => poly(plan.map(([x, y]) => [x, y, z])))); const tools = [wingFrame(wingBody), wingFrame(sg > 0 ? box(-far_, cr + 60, -W, W, 0, far_ * 2) : box(-far_, cr + 60, -W, W, -far_ * 2, 0)), ...(D.ramp == null ? [] : [prism(() => { const q = D.size(D.ramp), a = [D.ramp, q.z + sg * (q.h / 2 - .4)], b = [D.xw, D.zw], k = 1.2, e = [a[0] - (b[0] - a[0]) * k, a[1] - (b[1] - a[1]) * k]; return [e, b, [b[0], sg * far_ * 2], [e[0], sg * far_ * 2]]; }, -W, W)])];
    // One cut at a time: the kernel can skip a combined cut without an error, so check that the wing and the far side really came off
    const go = order => { let q = col, ok = true; for (const k of order) { const v = R.measureVolume(q); q = cut(q, tools[k].clone()); if (k < 2 && R.measureVolume(q) > v - 1) ok = false; } return { q, ok }; }, all = tools.map((_, k) => k); let r = go(all); if (!r.ok) r = go(all.reverse()); if (!r.ok) throw Error('the fairing between body and wing'); return r.q; })();
  step('Fuselage interior');
  const midWall = shell(w * .5, max(1, in0 - 1), min(end - 1, in1 + 1)), adds = pyl ? [cut(pyl, midWall)] : [], solidAdds = [...hubArms];
  if (p.gear === 'skid') { const L = 2 * min(end * .25, 130, end - D.cg, D.cg - 8); adds.push(cut(R.makeEllipsoid(L / 2, 5, 8).translate(D.cg - 5, 0, -H / 2), midWall)); }
  const gx = D.cg - 18; if (p.gear === 'wire') adds.push(cut(box(gx - 9, gx + 9, -W * .4, W * .4, -H / 2 - 7, -H / 2 + 1), midWall));
  // Tray rails and bolt bosses, rooted in the middle of the wall
  const trayTop = -H / 2 + w + Q.trayZ, tx0 = Q.xN * .74, tx1 = min(Q.equipEnd, in1 - 2), boltAt = x => [[x, 0, sg > 0 ? -60 : 60], [x, 0, 0]];
  const mapPt = ([x, y, z]) => { const m = toMatrix(inner); return M.pt(m, [x, y, z]); };
  const railBox = (e = 0) => [-1, 1].map(s => box(tx0, tx1 + 1, s * (Q.inW / 2 - 3 - e), s * (W / 2 + 5), -H, trayTop + e));
  const bosses = D.boltX.map(x => { const a = mapPt([x, 0, 0]), dz = sg * H / 2 - sg * w - a[2], b = mapPt([x, 0, dz - sg * Q.boss]); return cyl(p.insD / 2 + 2.2, a, b); });
  adds.push(...railBox().map(k => common(k, midWall)));
  D.boltX.forEach((x, i) => { if (D.xw + x > in0 && D.xw + x < in1) adds.push(bosses[i]); });
  const holes = [];
  D.boltX.forEach(x => { const a = mapPt([x, 0, 0]), b = mapPt([x, 0, sg * H / 2 - a[2] - sg * (w + Q.boss + 1)]); holes.push(cyl(p.insD / 2, a, b)); });
  if (far && tunR > .8) { const [x] = tun(0), a = mapPt([x, 0, 0]); if (a[0] < in1 - 6) holes.push(cyl(tunR + 1.2, a, mapPt([x, 0, sg * H / 2 - a[2] - sg * (w + 2)]))); }
  if (p.cfg === 'boom') { holes.push(cyl((p.bmOD + p.fit) / 2, [in1 - 1, 0, G.zc1], [end + 1, 0, G.zc1])); for (const s of [-1, 1]) holes.push(cyl(1.5, [in1 - 1, s * (p.bmOD / 2 + 3.4), G.zc1], [end + 1, s * (p.bmOD / 2 + 3.4), G.zc1])); }
  else if (T) { const e = D.size(end), s1 = D.size(in1); for (const s of [-1, 1]) holes.push(cyl(1.5, [in1 - 2, s * (e.w / 2 - 2.8), e.z - e.h / 2 + 4], [end + 1, s * (e.w / 2 - 2.8), e.z - e.h / 2 + 4])); }
  if (Q.mNose) holes.push(...motorHoles([0, 0, D.size(0).z], 1)); if (Q.mRear) holes.push(...motorHoles([end, 0, G.zc1], -1));
  if (Q.camOn) { const z = D.size(0).z; holes.push(cyl(p.camLens / 2 + .4, [-1, 0, z], [4, 0, z]), cyl(1.1, [2 + p.camD * .45, -W, z], [2 + p.camD * .45, W, z])); }
  const belly = Q.camOn ? null : D.items.find(i => i.belly); if (belly) holes.push(cyl(p.camLens / 2 + 1, [belly.x, belly.y, -H], [belly.x, belly.y, trayTop]));
  if (p.gear === 'wire') { holes.push(box(gx - 1.7, gx + 1.7, -W, W, -H / 2 - 8, -H / 2 - 3.6)); for (const a of [-1, 1]) for (const b of [-1, 1]) holes.push(cyl(1.2, [gx + a * 5.5, b * W * .28, -H / 2 - 8], [gx + a * 5.5, b * W * .28, -H / 2 - .5])); }
  // Cooling when there is a motor
  if (Q.mNose || Q.mRear) { const x = max(in0 + 6, Q.xN * .45); for (const s of [-1, 1]) holes.push(box(x, x + 14, s * W * .2, s * W, D.size(x).z - 2.5, D.size(x).z + 2.5)); }
  segs = segs.map((q, i) => {
    const lim_ = N > 1 ? box(i ? edges[i] : -60, i === N - 1 ? end + 300 : edges[i + 1], -y, y, -y, y) : null, clip = a => a.filter(k => touches(k, i)).map(k => { const [[a0], [b0]] = bb(k); return a0 < edges[i] - 1e-6 || b0 > edges[i + 1] + 1e-6 ? lim_ ? common(k, lim_) : k : k; }).filter(has);
    for (const k of [...clip(adds), ...clip(solidAdds)]) q = fuse(q, k);
    return cut(q, holes.filter(k => touches(k, i, .5)));
  });

  // Hatch: tongue at the front, one screw at the back
  const hatchOn = Q.hx1 > Q.hx0 + 10;
  if (hatchOn) guard('Hatch', () => {
    step('Hatch'); const { hx0, hx1, zs } = Q, top = H / 2 - w, half = Q.inW / 2 - 3.5;
    const inC = shell(w + .3, in0 + .5, in1 - .5), inF = shell(w * .5, in0, in1), lim = box(hx0, hx1, -y, y, zs, H);
    const lid = box(hx0 + .25, hx1 - .25, -y, y, zs + .25, H); let hatch = null;
    segs = segs.map((q, i) => { if (edges[i + 1] < hx0 || edges[i] > hx1) return q; const part = common(q, lid); if (has(part)) hatch = hatch ? fuse(hatch, part) : part; return cut(q, lim); });
    const fx0 = hx1 - 9, fx1 = hx1 - 1, arch = box(fx0 - 1, fx1 + 1, -half, half, -H, top - 5.5);
    const frame = common(inF, box(fx0, fx1, -y, y, zs - 7, zs - .2)).fuse(common(inC, box(fx0, fx1, -y, y, zs - .3, H))).cut(arch), pil = cyl(.9, [hx1 - 5, 0, top - 7], [hx1 - 5, 0, H]);
    const k = max(0, edges.findIndex((e, i) => hx1 - 5 >= e && hx1 - 5 < edges[i + 1])); segs[k] = cut(fuse(segs[k], frame), pil); hatch = cut(hatch, cyl(1.2, [hx1 - 5, 0, top - 7], [hx1 - 5, 0, H]));
    const s = D.size(hx0 - 6), zt = s.z + s.h / 2 - w - 2.6, tw = Q.inW * .3;
    const tongue = common(inC, box(hx0 - 6, hx0 + 4, -tw, tw, zt, H)).fuse(common(inF, box(hx0 + .3, hx0 + 9, -tw, tw, zt, H)));
    hatch = fuse(hatch, tongue);
    push('Hatch', 'Fuselage', 'P', [{ s: hatch }], [], []);
  });

  // Split to the print volume, with a glue sleeve at each joint
  step('Fuselage joints');
  const lim = p.bedZ - p.bedM;
  cutsAt.forEach((x, i) => guard('Fuselage joint', () => {
    const s = D.size(x); if (x > in1 - 12 || min(s.w, s.h) < 2 * w + 12) return;
    const a = x - 11, b = x + 11, bury = min(.7, w * .5), own = x - edges[i] + 11 <= lim ? 0 : 1; // the sleeve goes on whichever piece has height to spare
    const [grip, slip] = own ? [shell(w - bury, x, b), shell(w + .18, a, x)] : [shell(w - bury, a, x), shell(w + .18, x, b)];
    let ring = cut(fuse(grip, slip), shell(w + 1.4, a - 1, b + 1));
    ring = cut(ring, railBox(.5), bosses); if (hatchOn && x > Q.hx0 - 12 && x < Q.hx1 + 12) ring = cut(ring, box(a - 1, b + 1, -B, B, Q.zs - .5, H));
    segs[i + own] = fuse(segs[i + own], ring);
  }));
  segs.forEach((s, i) => push(N === 1 ? 'Fuselage' : i === 0 ? 'Fuselage nose' : i === N - 1 ? 'Fuselage tail' : `Fuselage middle${N > 3 ? ' ' + i : ''}`, 'Fuselage', 'P', [{ s }], [], i === N - 1 && N > 1 ? [['ry', -PI / 2]] : Q.camOn || Q.mNose ? (N === 1 || i ? [['ry', -PI / 2]] : [['ry', -PI / 2]]) : [['ry', PI / 2]]));

  // Equipment tray
  guard('Equipment tray', () => {
    step('Equipment tray'); const z0 = trayTop + .1, z1 = trayTop + Q.trayT, tw = Q.trayW, walls = [], cuts = [], c = Q.clr, f = Q.frame;
    let tray = box(tx0, tx1, -tw / 2, tw / 2, z0, z1);
    for (const i of D.items) {
      if (i.fc && p.fcHx > 4 && p.fcHy > 4) { for (const a of [-1, 1]) for (const b of [-1, 1]) { const at_ = [i.x + a * p.fcHx / 2, i.y + b * p.fcHy / 2]; walls.push(cyl(p.fcD / 2 + 1.7, [...at_, z1 - .2], [...at_, z1 + 5])); cuts.push(cyl(p.fcD * .42, [...at_, z0 - 1], [...at_, z1 + 6])); } continue; }
      const a = i.L / 2 + c, b = i.W / 2 + c, hh = min(5, i.H * .6); let r = box(i.x - a - f, i.x + a + f, i.y - b - f, i.y + b + f, z1 - .2, z1 + hh).cut(box(i.x - a, i.x + a, i.y - b, i.y + b, z1 - 1, z1 + hh + 1));
      r = cut(r, box(i.x - a * .62, i.x + a * .62, i.y - B, i.y + B, z1 - 1, z1 + 20)).cut(box(i.x - B, i.x + B, i.y - b * .5, i.y + b * .5, z1 - 1, z1 + 20)); walls.push(r);
      if (i.L > 24) for (const s of [-1, 1]) for (const k of i.L > 60 ? [-.4, .4] : [0]) cuts.push(box(i.x + k * a - (i.bat ? 8 : 3), i.x + k * a + (i.bat ? 8 : 3), i.y + s * (b - 1.2), i.y + s * (b + 1), z0 - 1, z1 + 1));
      if (i.belly) cuts.push(cyl(p.camLens / 2 + 1, [i.x, i.y, z0 - 1], [i.x, i.y, z1 + 1]));
    }
    tray = cut(fuse(tray, walls), cuts).intersect(shell(w + .35, in0 + .5, in1 - .5));
    const L = hypot(p.bedX, p.bedY) * .8, n = Math.ceil((tx1 - tx0) / min(L, max(p.bedX, p.bedY) - p.bedM));
    for (let i = 0; i < n; i++) { const a = tx0 + (tx1 - tx0) * i / n, b = tx0 + (tx1 - tx0) * (i + 1) / n; push(n > 1 ? `Equipment tray ${i + 1}` : 'Equipment tray', 'Fuselage', 'P', [{ s: n > 1 ? common(tray, box(a, b, -B, B, -B, B)) : tray }], [], []); }
  });
}

// ---- Meshing and measuring
export function meshPart(part, tol = .06) {
  part.meshes = part.bodies.map(b => { const m = b.s.mesh({ tolerance: tol, angularTolerance: .28 }); return { v: Float32Array.from(m.vertices), n: Float32Array.from(m.normals), t: Uint32Array.from(m.triangles), axis: b.axis, kind: b.kind, left: b.left }; });
  let vol = 0, area = 0, cx = 0, cy = 0, cz = 0;
  for (const { v, t } of part.meshes) for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3, ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, d = (v[a] * nx + v[a + 1] * ny + v[a + 2] * nz) / 6;
    vol += d; area += hypot(nx, ny, nz) / 2; cx += d * (v[a] + v[b] + v[c]) / 4; cy += d * (v[a + 1] + v[b + 1] + v[c + 1]) / 4; cz += d * (v[a + 2] + v[b + 2] + v[c + 2]) / 4;
  }
  part.vol = vol; part.area = area; part.air = toMatrix(part.steps); part.c = M.pt(part.air, [cx / vol, cy / vol, cz / vol]);
  // Print pose: orient, mirror for left parts, then drop on the bed at the origin.
  let m = toMatrix(part.print);
  const box_ = mm => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const { v } of part.meshes) for (let i = 0; i < v.length; i += 3) M.pt(mm, [v[i], v[i + 1], v[i + 2]]).forEach((q, k) => { lo[k] = min(lo[k], q); hi[k] = max(hi[k], q); }); return [lo, hi]; };
  let [lo, hi] = box_(m); part.shift = [-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]]; m = M.mul(M.move(...part.shift), m); part.printM = m; part.size = hi.map((v, i) => v - lo[i]); part.flip = part.print.some(s => s[0] === 'mirX');
  return part;
}
// The solid of one body, either in the aircraft or lying on the print bed.
export const inAir = (part, b) => placeShape(b.s, part.steps);
export const onBed = (part, b) => placeShape(b.s, [...part.print, ['move', ...part.shift]]);

