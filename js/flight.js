// Flight physics for the simulator, built from the design itself. The wing and tail are cut into strips, and every strip makes its own lift, drag and moment,
// so stalls, tip stalls, adverse yaw and damping come out of the shape and are not scripted. SI units.
// Body axes as in the design: x aft, y right, z up. World: z up, and an aircraft at rest attitude points to -x.
import { toMatrix, M } from './matrix.js';

const { min, max, abs, sin, cos, tan, sqrt, atan2, asin, exp, PI, hypot, sign, floor } = Math, RAD = PI / 180, RHO = 1.225, GR = 9.81;
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = a => { const l = hypot(...a) || 1; return a.map(v => v / l); };
const slopeOf = (ar, sw = 0) => 2 * PI * ar / (2 + sqrt(4 + ar * ar * (1 + tan(sw) ** 2) / .95 ** 2));
// Quaternions [w, x, y, z], body to world.
export const qMul = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2], a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
export const qAxis = (ax, a) => { const s = sin(a / 2); return [cos(a / 2), ax[0] * s, ax[1] * s, ax[2] * s]; };
export const rot = (q, v) => { const [w, x, y, z] = q, a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0]); return [v[0] + w * a + y * c - z * b, v[1] + w * b + z * a - x * c, v[2] + w * c + x * b - y * a]; };
export const unrot = (q, v) => rot([q[0], -q[1], -q[2], -q[3]], v);

// ---- Section data over the full circle: NeuralFoil up to the stall, a flat plate beyond it. Angles are those of the finite wing, so induced angle and drag are built in.
const STEP = .5, NT = 721;
function section(pol, aw, AR, e, stallK = 1) {
  const P = pol.pts, a2 = pol.slope, k = clamp(aw / a2, .2, 1), a0 = pol.a0, cl = new Float64Array(NT), cd = new Float64Array(NT), cm = new Float64Array(NT), flow = new Float64Array(NT);
  let lo = P.findIndex(p => p.a >= -1); while (lo > 0 && P[lo - 1].cl < P[lo].cl) lo--; const up = a0 + (pol.aStall - a0) * stallK / k, dn = a0 + (P[lo].a - 2 - a0) / k;
  const at = a => { const i = clamp(floor(a - P[0].a), 0, P.length - 2), t = clamp(a - P[i].a, 0, 1); return ['cl', 'cd', 'cm'].map(q => P[i][q] + (P[i + 1][q] - P[i][q]) * t); };
  for (let i = 0; i < NT; i++) {
    const a = -180 + i * STEP, r = a * RAD, over = a > up ? a - up : a < dn ? dn - a : 0, f0 = clamp(over / 7, 0, 1), f = f0 * f0 * (3 - 2 * f0), ai = a0 + (clamp(a, dn - 2, up + 2) - a0) * k, [c, d, m] = at(ai), L = a < ai && ai < P[0].a ? pol.slope * (ai - a0) * RAD : ai < P[0].a ? P[0].cl + (ai - P[0].a) * a2 * RAD * .6 : c;
    cl[i] = L * (1 - f) + 1.05 * sin(2 * r) * f; cd[i] = (max(.006, d) + L * L / (PI * AR * e)) * (1 - f) + (.03 + 1.75 * sin(r) ** 2) * f; cm[i] = m * (1 - f) - .42 * sin(r) * f; flow[i] = f;
  }
  return { cl, cd, cm, flow, up };
}
// A plain symmetric tail section when there is no polar for it.
const tailPolar = () => { const pts = Array.from({ length: 25 }, (_, i) => { const a = i - 8, l = a * .1, c = abs(a) > 10 ? sign(a) * (1 - (abs(a) - 10) * .05) : l; return { a, cl: c, cd: .014 + .01 * c * c + max(0, abs(a) - 9) ** 2 * .003, cm: 0 }; }); return { pts, slope: 5.73, a0: 0, aStall: 10, cm0: 0 }; };

// ---- The aircraft as strips, masses and contact points
export function craft(D, solid) { // solid: { mass, cg } measured from the finished CAD, when there is one
  const { p, wing: W, cs, tail: T, G, aero: A } = D, { P, h, sb } = W, mm = .001, mass = max(.02, (solid?.mass ?? D.mass) / 1000), cg = [(solid?.cg ?? D.cg) * mm, 0, D.cgz * mm], rel = v => [v[0] * mm - cg[0], v[1] * mm - cg[1], v[2] * mm - cg[2]];
  const S = W.S * 1e-6, AR = W.AR, e = A.e, tl = !T, strips = [], smooth = min(A.pr.clmax, A.pt.clmax + .15) * .9 * (tl ? .88 : .96) * cos(p.sweep * RAD), sk = clamp(A.clmax / smooth, .6, 1);
  const secs = Array.from({ length: 5 }, (_, i) => { const t = i / 4, a = A.pr, b = A.pt, L = (u, v) => u + (v - u) * t; return section({ pts: a.pts.map((q, j) => ({ a: q.a, cl: L(q.cl, b.pts[j].cl), cd: L(q.cd, b.pts[j].cd), cm: L(q.cm, b.pts[j].cm) })), slope: L(a.slope, b.slope), a0: L(a.a0, b.a0), aStall: L(a.aStall, b.aStall) }, A.a, AR, e, sk); });
  const add = (le, te, t, ds, sec, o) => { const c = norm(te.map((v, i) => v - le[i])), n = norm(cross(c, t)), ch = hypot(...te.map((v, i) => v - le[i])); strips.push({ c, n, t: cross(n, c), ch, A: ch * ds, r: le.map((v, i) => v + (te[i] - v) * .25), sec, kind: o.kind, side: o.side || 0, tau: o.tau || 0, wash: 0, q: o.q || 1, mid: le.map((v, i) => (v + te[i]) / 2), ...o }); };
  const cut = (a, b, n) => Array.from({ length: n }, (_, i) => [a + (b - a) * i / n, a + (b - a) * (i + 1) / n]), marks = [...new Set([0, sb, ...(cs ? [cs.a, cs.b] : []), h])].sort((a, b) => a - b), tau = f => .9 * sqrt(clamp(f, 0, 1));
  for (let i = 0; i < marks.length - 1; i++) { const a = marks[i], b = marks[i + 1]; if (b - a < 1) continue; for (const [u, v] of cut(a, b, max(1, Math.round((b - a) / h * 9)))) { const s = (u + v) / 2, ctl = cs && s > cs.a && s < cs.b; for (const k of [1, -1]) { const q = f => { const [x, z] = P.pt(s, f, 0); return rel(D.toAir(k * s, x, z)); }, [x, z] = P.pt(s, .25, 0), t = norm(D.toAir(k * min(h, s + 2), x, z).map((c, i) => (c - D.toAir(k * max(.01, s - 2), x, z)[i]) * k)); t[0] = 0; add(q(0), q(1), norm(t), (v - u) * mm, secs[Math.round(clamp((s - sb) / (h - sb), 0, 1) * 4)], { kind: 'wing', side: k, tau: ctl ? tau(1 - cs.hf) : 0 }); } } }
  let tailCd = 0;
  if (T) {
    const eta = p.tail === 't' ? .95 : .9, d0 = ['move', 0, T.d0, 0], surf = (q, steps, mir, kind, ar, both) => { const m = toMatrix([...steps, ...(mir ? [['mirY']] : [])]), sc = section(tailPolar(), slopeOf(ar), ar, .8), side = mir ? -1 : 1, off = both ? T.d0 : 0; for (const [u, v] of cut(-off, q.len, 4)) { const s = (u + v) / 2, c = max(0, s), g = (x, y) => rel(M.pt(m, [x, y, 0])), le = g(q.P.xle(c), s), te = g(q.P.xle(c) + q.P.chord(c), s), a = g(0, s - 1), b = g(0, s + 1); add(le, te, norm(b.map((v, i) => (v - a[i]) * (kind === 'fin' ? 1 : side))), (v - u) * mm, sc, { kind, side, tau: tau(1 - q.hf), q: eta }); } };
    if (T.v) for (const k of [0, 1]) surf(T.v, [d0, ['rx', T.v.ang], ['ry', T.it], ['move', T.xt, 0, T.zt]], k, 'vee', T.bh ** 2 / T.Sh, true);
    else { surf(T.f, [d0, ['rx', PI / 2], ['move', T.xh, 0, T.zt]], 0, 'fin', 1.55 * T.f.len ** 2 / T.Sv); const zs = p.tail === 't' ? T.zt + T.d0 + T.f.len + 14 : T.zt; for (const k of [0, 1]) surf(T.h, [d0, ['ry', T.it], ['move', T.xt, 0, zs]], k, 'stab', T.bh ** 2 / T.Sh, true); }
    tailCd = (T.Sh + T.Sv) / W.S * .014;
  } else if (p.tf) { const c = P.chord(h), x = P.xle(h), sc = section(tailPolar(), slopeOf(2), 2, .8); for (const k of [1, -1]) for (const [a, b] of [[0, p.tfU], [-p.tfD, 0]]) if (b - a > 2) { const z = (a + b) / 2, f = abs(z) / max(1, a < 0 ? p.tfD * 2 : p.tfU), ch = c * (1 - .42 * f), x0 = x + (c - ch) * .92; add(rel(D.toAir(k * h, x0, z)), rel(D.toAir(k * h, x0 + ch, z)), [0, 0, 1], (b - a) * mm, sc, { kind: 'tip', side: k }); } tailCd = 2 * (p.tfU + p.tfD) * p.tipC * .8 / W.S * .014; }
  // Fuselage and boom: drag along the flight path, and the sideways push of the air on a few stations
  const body = []; for (let i = 0; i < 8; i++) { const x = (i + .5) * G.end / 8, q = D.size(x); body.push({ r: rel([x, 0, q.z]), h: q.h * mm * G.end * mm / 8, w: q.w * mm * G.end * mm / 8 }); }
  if (p.cfg === 'boom') { const L = T.boomB - T.boomA; body.push({ r: rel([(T.boomA + T.boomB) / 2, 0, G.zc1]), h: p.bmOD * L * 1e-6, w: p.bmOD * L * 1e-6 }); }
  // Inertia: the listed items where they sit, with the wing and tail spread over their strips
  let Ix = 0, Iy = 0, Iz = 0; const put = (m, [x, y, z]) => { Ix += m * (y * y + z * z); Iy += m * (x * x + z * z); Iz += m * (x * x + y * y); }, spread = (m, L) => { const V = L.reduce((a, s) => a + s.A * s.ch, 0); for (const s of L) put(m * s.A * s.ch / V, s.mid); };
  for (const i of D.M) { const m = i.m / 1000, w = strips.filter(s => s.kind === 'wing'); if (/^(Wing|Carbon spar)$/.test(i.name)) spread(m, w); else if (i.name === 'V-tail') spread(m, strips.filter(s => s.kind === 'vee')); else if (i.name === 'Stabiliser') spread(m, strips.filter(s => s.kind === 'stab')); else if (i.name === 'Fin') spread(m, strips.filter(s => s.kind === 'fin')); else if (i.name === 'Tip fins') spread(m, strips.filter(s => s.kind === 'tip')); else { const y = i.name === 'Wing servos' && cs ? (cs.a + cs.b) / 2 : i.name === 'Motors and propellers' ? h * p.twinY / 100 : /shell/.test(i.name) ? p.batW * .6 : 0; put(m, [i.x * mm - cg[0], y * mm, (i.z || 0) * mm - cg[2]]); if (/shell|box/.test(i.name)) put(m, [G.end * mm * .29, 0, 0]); } }
  const I = [max(Ix, mass * (h * mm) ** 2 * .012), max(Iy, mass * (G.end * mm) ** 2 * .02), max(Iz, mass * (h * mm) ** 2 * .02)];
  // Motors
  const mot = [], dia = p.prop * mm, disc = PI / 4 * dia * dia, T1 = p.mT / 1000 * GR, top = D.pod; if (top.mNose) mot.push({ r: rel([-p.mL - 6, 0, D.size(0).z]), spin: 1 }); if (top.mRear) mot.push({ r: rel([G.end + p.mL + 6, 0, G.zc1]), spin: 1, rear: true }); if (top.twin) { const s = h * p.twinY / 100; for (const k of [1, -1]) mot.push({ r: rel(D.toAir(k * s, P.xle(s) - max(18, p.mD * .7), P.pt(s, .12, 0)[1])), spin: k }); }
  const ve = mot.length ? 2 * sqrt(T1 / (2 * RHO * disc)) : 0, vMax = 1.2 * ve; for (const s of strips) for (const m of mot) if (!m.rear && s.r[0] > m.r[0] && hypot(s.r[1] - m.r[1], s.r[2] - m.r[2]) < dia / 2 + .01) s.wash = s.kind === 'wing' ? .5 : .75;
  // Contact points: nose, belly, tail, wing tips, fin tip, wheels
  const pts = [], point = (v, o = {}) => { const r = rel(v), lever = (r[1] ** 2) / I[0] + (r[0] ** 2) / I[1], me = 1 / (1 / mass + lever); pts.push({ r, k: me * 1700, d: me * 46, me, ...o }); }, bottom = x => { const q = D.size(x); return q.z - q.h / 2; }, wheels = p.gear === 'wire', wr = 24 * mm;
  point([0, 0, D.size(0).z], { nose: true }); for (const x of [G.end * .12, min(D.cg, G.end * .8), G.end]) for (const y of [-1, 1]) point([x, y * D.size(x).w / 2, bottom(x)], { belly: true });
  for (const k of [1, -1]) for (const f of [0, 1]) { const [x, z] = P.pt(h, f, 0); point(D.toAir(k * h, x, z), { tip: true }); } if (!T && p.tf) for (const k of [1, -1]) point(D.toAir(k * h, P.xle(h) + P.chord(h) * .6, -p.tfD), { tip: true });
  if (T) { const q = T.main, s = T.v ? q.len : 0; for (const k of T.v ? [1, -1] : [1]) point([T.xt + q.cr, k * s * .8, T.zt + (T.v ? s * sin(T.v.ang) : -T.d0)], { tail: true }); if (T.f) point([T.xh + T.f.cr * .7, 0, T.zt + T.d0 + T.f.len], { tail: true }); }
  const gear = []; if (wheels) { const drop = max(45, top.mNose ? p.prop / 2 + 22 : 45), zW = -top.H / 2 - drop, tr = max(60, p.span * .11), nose = !T || top.mRear, off = (nose ? .11 : -.34) * (D.cgz - zW) + (nose ? 4 : 0), nx = max(10, G.end * .12); gear.push([D.cg + off, tr, zW], [D.cg + off, -tr, zW], nose ? [nx, 0, zW - .1 * max(0, D.cg + off - nx)] : [T.boomA ? T.xt + T.main.cr : G.end, 0, bottom(G.end) - 18]); for (const [i, v] of gear.entries()) point([v[0], v[1], v[2]], { wheel: true, steer: i === 2 }); }
  const C = { D, mass, cg, S, mac: W.mac * mm, span: p.span * mm, strips, body, I, mot, T1, dia, disc, ve, vMax, pts, gear: gear.map(rel), wr, tl, cdA: max(.002, A.cd0 - tailCd) * S, defl: p.defl * RAD, AR, vs: A.vs, wh: p.batV * p.batMah / 1000, cells: max(1, Math.round(p.batV / 3.7)), yawOk: strips.some(s => s.kind === 'fin' || s.kind === 'vee'), rollOk: !!cs, ld: A.best.ld, vBest: A.best.v, rel };
  C.trim = trim(C, max(A.vC, A.vs * 1.25)); C.gain = gains(C); return C;
}

// ---- Forces. u: air velocity past the aircraft in body axes. w: body turn rate. d: surface angles { roll, pitch, yaw } in radians. th: thrust per motor in newtons.
export const deflect = (s, d) => s.tau ? s.kind === 'wing' ? -s.side * d.roll - (d.tl ? d.pitch : 0) : s.kind === 'stab' ? -d.pitch : s.kind === 'fin' ? d.yaw : -d.pitch + s.side * d.yaw : 0;
export function forces(C, u, w, d, th, mem, lim = C.defl) {
  let fx = 0, fy = 0, fz = 0, mx = 0, my = 0, mz = 0, lw = 0, st = 0; const V = hypot(u[0], u[1], u[2]), q0 = .5 * RHO * max(V, .5) ** 2, eps = mem?.eps ?? 0, jet = th > 0 ? sqrt(V * V + 2 * th / (RHO * C.disc)) - V : 0;
  for (const s of C.strips) {
    const r = s.r, tail = s.kind === 'stab' || s.kind === 'vee', ax = u[0] - (w[1] * r[2] - w[2] * r[1]) + s.wash * jet, ay = u[1] - (w[2] * r[0] - w[0] * r[2]), az = u[2] - (w[0] * r[1] - w[1] * r[0]), a = ax * s.c[0] + ay * s.c[1] + az * s.c[2]; let b = ax * s.n[0] + ay * s.n[1] + az * s.n[2]; if (tail) b -= abs(a) * eps * s.n[2];
    const vv = a * a + b * b; if (vv < 1e-4) continue; const vq = .5 * RHO * vv * s.A * s.q, de = clamp(deflect(s, d), -lim, lim), al = atan2(b, a), lk = al + s.tau * de * (abs(al) < .6 ? 1 : max(0, 1.6 - abs(al))), i = clamp((lk / RAD + 180) / STEP, 0, NT - 1.001), j = floor(i), f = i - j, K = s.sec, g = A => A[j] + (A[j + 1] - A[j]) * f;
    const cl = g(K.cl), cd = g(K.cd) + (s.tau ? .045 * de * de / .1 * .3 : 0), cm = g(K.cm) - (s.tau ? .5 * de * (1 - g(K.flow)) : 0), ca = a / sqrt(vv), sa = b / sqrt(vv), N = vq * (cl * ca + cd * sa), X = vq * (cd * ca - cl * sa), Mm = vq * cm * s.ch;
    const x = s.n[0] * N + s.c[0] * X, y = s.n[1] * N + s.c[1] * X, z = s.n[2] * N + s.c[2] * X; fx += x; fy += y; fz += z; mx += r[1] * z - r[2] * y + Mm * s.t[0]; my += r[2] * x - r[0] * z + Mm * s.t[1]; mz += r[0] * y - r[1] * x + Mm * s.t[2];
    if (s.kind === 'wing') { lw += N; st += g(K.flow) * s.A; }
  }
  for (const b of C.body) { const ay = u[1] - (w[2] * b.r[0] - w[0] * b.r[2]), az = u[2] - (w[0] * b.r[1] - w[1] * b.r[0]), y = .5 * RHO * b.h * ay * (abs(ay) + .12 * V), z = .5 * RHO * b.w * az * (abs(az) + .12 * V); fy += y; fz += z; mx += -b.r[2] * y; my += -b.r[0] * z; mz += b.r[0] * y; }
  const k = .5 * RHO * C.cdA * V; fx += k * u[0]; fy += k * u[1]; fz += k * u[2];
  for (const m of C.mot) { fx -= th; my += -m.r[2] * th; mz += m.r[1] * th; if (!d.noTorque && C.mot.length === 1) mx += .075 * th * C.dia; } // a right hand propeller rolls the aircraft left
  if (mem) { mem.eps += (clamp(1.75 * lw / (q0 * C.S) / (PI * C.AR), -.25, .25) - mem.eps) * .04; mem.stall = st / C.S; mem.lift = lw; }
  return { f: [fx, fy, fz], m: [mx, my, mz] };
}
// Thrust fades with speed and is gone at the speed the propeller can keep up with.
export const thrustAt = (C, thr, V) => C.mot.length ? max(-.06 * C.T1, C.T1 * thr * (thr - clamp(V / C.vMax, 0, 1.3))) * (thr > .02 ? 1 : 0) : 0;
function throttleFor(C, T, V) { let a = 0, b = 1; for (let i = 0; i < 24; i++) { const c = (a + b) / 2; thrustAt(C, c, V) < T ? a = c : b = c; } return (a + b) / 2; }

// Steady straight flight at speed V: angle of attack, elevator and thrust, or the glide angle without a motor.
export function trim(C, V) {
  let al = .05, el = 0, T = 0, g = 0; const W = C.mass * GR, run = (a, e) => { const mem = { eps: 0 }, u = [V * cos(a), 0, V * sin(a)], d = { roll: 0, pitch: e, yaw: 0, tl: C.tl, noTorque: true }; for (let i = 0; i < 90; i++) forces(C, u, [0, 0, 0], d, T, mem); return forces(C, u, [0, 0, 0], d, T, mem); };
  for (let k = 0; k < 14; k++) {
    const lift = r => r.f[2] * cos(al) - r.f[0] * sin(al), h = .004, r0 = run(al, el), L0 = r0.f[2] * cos(al) - r0.f[0] * sin(al), ra = run(al + h, el), La = ra.f[2] * cos(al + h) - ra.f[0] * sin(al + h); al = clamp(al + clamp((W * cos(g) - L0) / ((La - L0) / h || 1), -.05, .05), -.15, .3);
    const r1 = run(al, el), r2 = run(al, el + h); el = clamp(el + clamp(-r1.m[1] / ((r2.m[1] - r1.m[1]) / h || 1), -.1, .1), -C.defl * .8, C.defl * .8);
    const r3 = run(al, el), drag = r3.f[0] * cos(al) + r3.f[2] * sin(al); if (C.mot.length) T = clamp(T + drag / C.mot.length, 0, C.T1); else g = clamp(atan2(drag, max(.1, lift(r3))), 0, .6);
  }
  const r = run(al, el); return { V, al, el, T, g, thr: C.mot.length ? throttleFor(C, T, V) : 0, ok: abs(r.m[1]) < .02 * W * C.mac && abs(r.f[2] * cos(al) - r.f[0] * sin(al) - W * cos(g)) < .04 * W };
}
// How strongly each control turns the aircraft, so the flight controller tunes itself to any design.
function gains(C) {
  const V = C.trim.V, a = C.trim.al, u = [V * cos(a), 0, V * sin(a)], mem = () => ({ eps: .03 }), F = (w, d) => forces(C, u, w, { roll: 0, pitch: C.trim.el, yaw: 0, tl: C.tl, noTorque: true, ...d }, 0, mem()).m, d = .12, w = .6, z = F([0, 0, 0], {});
  const ctl = [-(F([0, 0, 0], { roll: d })[0] - z[0]) / d, (F([0, 0, 0], { pitch: C.trim.el + d })[1] - z[1]) / d, -(F([0, 0, 0], { yaw: d })[2] - z[2]) / d], damp = [-(F([w, 0, 0], {})[0] - z[0]) / w, -(F([0, w, 0], {})[1] - z[1]) / w, -(F([0, 0, w], {})[2] - z[2]) / w];
  return { V, ctl: ctl.map((c, i) => max(c, C.I[i] * 4)), damp: damp.map(v => max(0, v)) };
}

// ---- The flight itself
export const MODES = ['manual', 'acro', 'horizon', 'angle', 'cruise'];
export const euler = q => { const f = rot(q, [-1, 0, 0]), r = rot(q, [0, 1, 0]), u = rot(q, [0, 0, 1]); return { pitch: asin(clamp(f[2], -1, 1)), roll: atan2(-r[2], u[2]), head: atan2(f[1], -f[0]) }; }; // pitch nose up, roll right, heading turning right, all in radians
const wrap = a => atan2(sin(a), cos(a)), expo = (v, e) => v * (1 - e) + v * v * v * e;
export class Flight {
  constructor(C, env, o = {}) { this.C = C; this.env = env; this.o = { mode: 'angle', maxRoll: 50, maxPitch: 35, rateR: 280, rateP: 160, rateY: 80, expo: .3, trim: true, torque: true, crash: 'real', battery: true, ...o }; this.reset({ pos: [0, 0, 50], speed: C.trim.V }); }
  reset({ pos, speed, pitch = null, head = 0, ground = false }) {
    const C = this.C, t = C.trim, th = pitch ?? t.al - t.g; this.pos = [...pos]; this.q = qMul(qAxis([0, 0, 1], -head), qAxis([0, 1, 0], th)); const g = pitch == null ? -t.g : 0; this.v = [-cos(head) * cos(g) * speed, sin(head) * cos(g) * speed, sin(g) * speed]; const a = this.env.air(pos, 0); if (!ground) this.v = this.v.map((c, i) => c + a[i]);
    this.w = [0, 0, 0]; this.t = 0; this.acc = 0; this.thr = 0; this.s = { roll: 0, pitch: this.o.trim ? t.el : 0, yaw: 0 }; this.mem = { eps: .03, stall: 0 }; this.i = [0, 0, 0]; this.crashed = null; this.used = 0; this.ias = speed; this.hold = null; this.load = 1; this.onGround = ground; this.rest = 0; this.maxV = this.maxH = this.maxG = 0; this.gust = 0; this.out = { roll: 0, pitch: 0, yaw: 0 }; this.hits = 0;
    if (ground) { const e = C.pts.filter(p => p.wheel); this.q = qAxis([0, 0, 1], -head); const pts = e.length ? e : C.pts.filter(p => p.belly), g0 = this.env.ground(pos[0], pos[1]), lo = L => min(...L.map(p => p.r[2])); if (e.length === 3) { const a = e[0].r, b = e[2].r; this.q = qMul(qAxis([0, 0, 1], -head), qAxis([0, 1, 0], Math.atan((b[2] - a[2]) / (b[0] - a[0])))); } this.pos[2] = g0 - min(...pts.map(p => rot(this.q, p.r)[2])) + .002; if (lo(pts) > 0) this.pos[2] = g0 + .1; }
  }
  // Sticks: roll right, pitch up (stick pulled back) and yaw right are +1. Throttle 0 to 1.
  control(st, h) {
    const { C, o } = this, E = euler(this.q), V = max(this.ias, C.vs * .6), g = C.gain, k = clamp(g.V / V, .25, 2.2), ex = o.expo, R = expo(clamp(st.roll, -1, 1), ex), P = expo(clamp(st.pitch, -1, 1), ex), Y = expo(clamp(st.yaw, -1, 1), ex), T = clamp(st.thr, 0, 1), t0 = o.trim ? C.trim.el : 0; this.cmdThr = T;
    if (o.mode === 'manual') { this.i = [0, 0, 0]; this.out = { roll: R * C.defl, pitch: P * C.defl + t0, yaw: Y * C.defl }; return; }
    const rate = [-this.w[0], this.w[1], -this.w[2]], mr = o.rateR * RAD, mp = o.rateP * RAD, my = o.rateY * RAD, acro = [R * mr, P * mp, Y * my], th0 = C.trim.al - C.trim.g * (1 - min(1, this.thr / (C.trim.thr || 1)) * (C.mot.length ? 1 : 0)) - (C.mot.length && this.thr < C.trim.thr ? (1 - this.thr / (C.trim.thr || 1)) / C.ld : 0); let tgt = acro;
    const flat = (phi, theta) => { const slow = max(0, C.vs * 1.18 - this.ias) * .09, pt = clamp(theta - slow, -1.2, 1.2), ph = E.roll, tn = GR / V * tan(clamp(ph, -1.1, 1.1)); return [clamp(5 * wrap(phi - ph), -mr, mr), clamp(4.5 * (pt - E.pitch) * cos(ph) + tn * sin(ph) * cos(E.pitch), -mp, mp), clamp(tn * cos(ph) + Y * my, -my * 1.5, my * 1.5)]; };
    if (o.mode === 'cruise') {
      const air = this.env.air(this.pos, this.t), vz = this.v[2]; if (!this.hold) this.hold = { h: this.pos[2], head: E.head }; const H = this.hold; if (abs(R) > .04) H.head = E.head + clamp(E.roll * .5, -.5, .5); if (abs(P) > .04) H.h = this.pos[2];
      const want = abs(P) > .04 ? P * 4 : clamp((H.h - this.pos[2]) * .5, -3, 3), phi = abs(R) > .04 ? R * 45 * RAD : clamp(1.6 * wrap(H.head - E.head), -.6, .6), goal = max(C.vBest, C.vs * 1.3); let th; if (C.mot.length) { th = C.trim.al + clamp((want - vz) / V * .9 + (this.hi = clamp((this.hi || 0) + (want - vz) * h * .03, -.25, .25)), -.45, .4) + abs(E.roll) * .06; this.cmdThr = clamp(C.trim.thr + (goal * 1.05 - this.ias) * .12 + want * .1 + abs(E.roll) * .15, 0, 1); } else th = C.trim.al - C.trim.g + (this.ias - goal) * .05 + P * .25; tgt = flat(phi, th); void air;
    } else { this.hold = null; if (o.mode !== 'acro') { const lv = flat(R * o.maxRoll * RAD, th0 + P * o.maxPitch * RAD); if (o.mode === 'angle') tgt = lv; else { const m = clamp(max(abs(st.roll), abs(st.pitch)) * 1.25 - .15, 0, 1); tgt = lv.map((v, i) => i === 2 ? acro[2] + v * (1 - m) * .6 : v * (1 - m) + acro[i] * m); } } }
    const bw = [11, 9, 5], u = [0, 1, 2].map(i => { const er = tgt[i] - rate[i], kp = bw[i] * C.I[i] / g.ctl[i], ff = g.damp[i] / g.ctl[i]; let x = k * ff * tgt[i] + k * k * kp * er + this.i[i]; const sat = abs(x + (i === 1 ? t0 : 0)) > C.defl; if (!sat || x * er < 0) this.i[i] = clamp(this.i[i] + k * k * kp * er * h * (i === 1 ? 5 : 3), -C.defl * .7, C.defl * .7); return x; });
    if (this.onGround && C.gear.length && E.pitch < .5) { this.i = [0, 0, 0]; u[1] = clamp(P * C.defl + clamp(-rate[1] * .25, -.15, .15) + clamp((.05 - E.pitch) * 2.5, 0, C.defl), -C.defl, C.defl); u[2] = Y * C.defl; } // rolling on wheels: the stick moves the elevator directly, with a little help to stay off the nose
    else if (this.onGround) this.i = this.i.map(v => v * .98); this.out = { roll: u[0], pitch: u[1] + t0, yaw: C.yawOk ? u[2] : 0 };
  }
  step(dt, st) { // advance by dt seconds of real time in steps of one millisecond
    this.acc = min(this.acc + dt, .1); let n = 0; while (this.acc >= .001) { this.acc -= .001; if (!this.crashed) { if (n % 4 === 0) this.control(st, .004); this.tick(.001); } n++; } return this;
  }
  tick(h) {
    const { C, o, s, env } = this, lim = C.defl, sp = 8.7 * h; for (const k of ['roll', 'pitch', 'yaw']) { const e = clamp(this.out[k], -lim, lim) - s[k]; s[k] += clamp(e * min(1, h / .02), -sp, sp); }
    const full = o.battery && C.wh > 0 ? clamp(1 - this.used / (C.wh * .95), 0, 1) : 1; this.full = full; const volt = full > .1 ? .9 + .1 * full : full * 9.1; this.thr += (this.cmdThr * volt - this.thr) * min(1, h / .09);
    const wind = env.air(this.pos, this.t), ua = [wind[0] - this.v[0], wind[1] - this.v[1], wind[2] - this.v[2]], u = unrot(this.q, ua); this.ias = max(0, u[0]); this.V = hypot(...u); this.alpha = atan2(u[2], u[0]); const th = thrustAt(C, this.thr, max(0, u[0])); if (C.mot.length) this.used += C.mot.length * max(0, th) * (max(0, u[0]) * .8 + C.ve * .5 * sqrt(max(0, th) / C.T1)) / .55 * h / 3600 + .5 * h / 3600;
    const R = forces(C, u, this.w, { ...s, tl: C.tl, noTorque: !o.torque }, th, this.mem, lim), g = this.gust = this.gust * (1 - h * 3) + (env.rough || 0) * (Math.random() - .5) * sqrt(h) * 9; R.m[0] += g * .5 * RHO * this.V * C.S * C.span * .12; const f = rot(this.q, R.f); let up = R.f[2] / (C.mass * GR); this.power = th; this.thrust = th;
    // Ground contact: springs with friction
    let touch = false; const near = this.pos[2] - env.ground(this.pos[0], this.pos[1]) < C.span + 1.2; if (near) for (const p of C.pts) {
      const r = rot(this.q, p.r), x = this.pos[0] + r[0], y = this.pos[1] + r[1], gz = env.ground(x, y), dz = gz - this.pos[2] - r[2]; if (dz <= 0) continue; const nx = env.normal(x, y), wv = rot(this.q, cross(this.w, p.r)), v = [this.v[0] + wv[0], this.v[1] + wv[1], this.v[2] + wv[2]], vn = v[0] * nx[0] + v[1] * nx[1] + v[2] * nx[2]; touch = true;
      const limV = p.wheel ? 6 : p.nose ? 3.6 : 5; if (o.crash === 'real' && -vn > limV) { this.crash(p.nose ? 'The nose hit the ground.' : p.tip ? 'A wing tip hit the ground.' : 'That landing was too hard.', -vn); return; }
      const N = clamp(p.k * dz * nx[2] - p.d * vn, 0, p.me * 900), vt = [v[0] - vn * nx[0], v[1] - vn * nx[1], v[2] - vn * nx[2]], F = [nx[0] * N, nx[1] * N, nx[2] * N]; let fric;
      if (p.wheel) { const a = p.steer ? -s.yaw * .6 : 0, dir = rot(this.q, [-cos(a), -sin(a) * -1, 0]), roll = vt[0] * dir[0] + vt[1] * dir[1] + vt[2] * dir[2], side = vt.map((c, i) => c - roll * dir[i]), sl = hypot(...side); fric = dir.map((c, i) => -c * .035 * N * Math.tanh(roll / .2) - side[i] / (sl || 1) * .7 * N * Math.tanh(sl / .25)); } else { const sl = hypot(...vt), mu = env.water?.(x, y) ? .15 : p.belly ? .42 : .5; fric = vt.map(c => -c / (sl || 1) * mu * N * Math.tanh(sl / .15)); }
      for (let i = 0; i < 3; i++) { F[i] += fric[i]; f[i] += F[i]; } const m = cross(p.r, unrot(this.q, F)); for (let i = 0; i < 3; i++) R.m[i] += m[i];
    }
    if (!touch && env.hit?.(this.pos, C.span / 2)) { if (o.crash === 'real') return this.crash('You hit a tree.', this.V); this.v = this.v.map(v => v * -.3); }
    if (env.water?.(this.pos[0], this.pos[1]) && this.pos[2] < .05 && o.crash === 'real') return this.crash('It landed in the sea.', this.V);
    this.onGround = touch; for (let i = 0; i < 3; i++) this.v[i] += (f[i] / C.mass - (i === 2 ? GR : 0)) * h; const w = this.w, I = C.I, a = [(R.m[0] - (I[2] - I[1]) * w[1] * w[2]) / I[0], (R.m[1] - (I[0] - I[2]) * w[2] * w[0]) / I[1], (R.m[2] - (I[1] - I[0]) * w[0] * w[1]) / I[2]];
    for (let i = 0; i < 3; i++) { w[i] = clamp(w[i] + a[i] * h, -60, 60); this.pos[i] += this.v[i] * h; } const dq = qMul(this.q, [0, w[0] * h / 2, w[1] * h / 2, w[2] * h / 2]); this.q = this.q.map((c, i) => c + dq[i]); const l = hypot(...this.q); this.q = this.q.map(c => c / l);
    this.load += (up - this.load) * .01; this.t += h; const agl = this.pos[2] - env.ground(this.pos[0], this.pos[1]); this.agl = agl; this.maxV = max(this.maxV, hypot(...this.v)); this.maxH = max(this.maxH, agl); this.maxG = max(this.maxG, abs(this.load)); if (agl < -1.5) this.pos[2] += -agl + .2;
    this.rest = touch && hypot(...this.v) < .25 ? this.rest + h : 0; if (!Number.isFinite(this.pos[0] + this.v[2] + this.q[0] + w[0])) this.crash('The simulation lost track of the aircraft.', 0);
  }
  crash(why, v) { this.crashed = { why, v }; if (!Number.isFinite(this.pos[0] + this.pos[1] + this.pos[2])) this.pos = [0, 0, 1]; if (!this.q.every(Number.isFinite)) this.q = [1, 0, 0, 0]; }
}
