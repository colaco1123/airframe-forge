// Turns the inputs into a full design: geometry numbers, equipment layout, mass, balance, aerodynamics, checks.
// Aircraft axes: x aft from the nose, y right, z up. Millimetres, grams.
import { naca, fromLibrary, blend, at, props, X } from './airfoil.js';
import { polar, cdAt } from './neuralfoil.js';
import { MATERIALS, isTailless, foamWing, foamTail, sheetMade } from './schema.js';
import { sheetFoil, proxyFoil, secArea, plateSpar, coreZ, stack, sheetParts, nest, foldT, foldB, PLY } from './sheet.js';

const { min, max, sqrt, PI, hypot, abs, cos, sin, tan, atan2 } = Math;
export const rad = d => d * PI / 180;
export const clamp = (v, a, b) => max(a, min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const TUBES = [[3, 2], [4, 3], [5, 3], [6, 4], [8, 6], [10, 8], [12, 10], [14, 12], [16, 14], [18, 16], [20, 18], [25, 23], [30, 28]];

export function getFoil(name, lib, custom) {
  if (custom?.[name]) return custom[name];
  const m = /^naca\s*(\d{4,5})$/i.exec(name || '');
  return (m && naca(m[1])) || fromLibrary(name || '', lib);
}

// A panel is any lifting surface piece: it knows its chord, position, twist and airfoil along local span s.
export function panel(o) {
  const P = { twist: () => 0, te: 0.8, ...o };
  P.th = (s, xn) => { const [u, l] = at(P.foil(s), xn); return (u - l) * P.chord(s) + extraTe(P, s) * xn; };
  P.pt = (s, xn, side) => { // side: 1 upper, -1 lower, 0 mean line. Returns local [x, z].
    const f = P.foil(s), c = P.chord(s), [u, l] = at(f, xn), y = (side > 0 ? u : side < 0 ? l : (u + l) / 2) * c + side * extraTe(P, s) * xn / 2;
    return P.place(s, xn, y);
  };
  P.place = (s, xn, y) => { const c = P.chord(s), a = rad(P.twist(s)), dx = (xn - .25) * c; return [P.xle(s) + .25 * c + dx * cos(a) + y * sin(a), y * cos(a) - dx * sin(a)]; };
  return P;
}
const extraTe = (P, s) => { const f = P.foil(s), n = X.length - 1; return max(0, P.te - (f.yu[n] - f.yl[n]) * P.chord(s)); };
export function outline(P, s, shear = 0) { // closed section as upper and lower 3D point rows
  const row = side => X.map(x => { const [a, z] = P.pt(s, x, side); return [a, s + shear * z, z]; });
  return { up: row(1), lo: row(-1) };
}

// Cut a span range into printable lengths.
const divide = (a, b, L) => { const k = max(1, Math.ceil((b - a) / L - 1e-6)); return Array.from({ length: k }, (_, i) => [lerp(a, b, i / k), lerp(a, b, (i + 1) / k)]); };

function strips(P, a, b, n = 24) {
  let vol = 0, area = 0, mx = 0, ms = 0;
  for (let i = 0; i < n; i++) { const s = a + (b - a) * (i + .5) / n, ds = (b - a) / n, c = P.chord(s), q = props(P.foil(s)), A = q.A * c * c + extraTe(P, s) * c / 2; vol += A * ds; area += q.P * c * ds; mx += A * ds * (P.xle(s) + q.xc * c); ms += A * ds * s; }
  return { vol, area, x: mx / vol, s: ms / vol };
}
export const foamMass = (vol, area, p) => vol * 1e-6 * p.foamRho + area * 1e-6 * p.covG;
// The slot for a spar tube, open on the underside so a wire can reach it: centre, top and half width at a span station.
export function slotAt(D, P, s) {
  const { spar, p } = D, [x, z] = spar.line(s), xn = clamp((x - P.xle(s)) / P.chord(s), .03, .9), up = P.pt(s, xn, 1)[1], lo = P.pt(s, xn, -1)[1], R = (spar.OD + p.fit) / 2;
  return { x, z, half: R, lo, top: max(lo + 1, min(z + R, up - 1.2)) };
}
// Does this stretch of wing carry a tube?
export const hasSpar = (D, a, b) => { const S = D.spar, sb = D.wing.sb; return S.straight ? a < S.end - 5 : b <= sb + .01 ? true : S.end > S.outA + 15 && a < S.end - 5; };
function foamChecks(D, { segsIn, segsOut, foot, say }) {
  const p = D.p, P = D.wing.P, J = D.joint, all = [...segsIn, ...segsOut], span = (s, f) => X.map(x => f * P.pt(s, x, f)[1]);
  const wide = max(...all.map(q => foot(...q))) + 2 * p.lead; if (wide > p.blkW) say('bad', `A wing panel needs a foam block ${wide.toFixed(0)} mm wide and yours is ${p.blkW} mm.`, 'Use a wider block, a shorter panel, or less sweep.');
  const tall = max(...all.map(([a, b]) => max(...span(a, 1), ...span(b, 1)) + max(...span(a, -1), ...span(b, -1)))) + 2 * p.kerf + 4; if (tall > p.blkT) say('bad', `The wing needs a foam block ${tall.toFixed(0)} mm thick and yours is ${p.blkT} mm.`, 'Use thicker foam or a thinner airfoil.');
  const long = max(...all.map(([a, b]) => b - a)); if (p.cutM === 'cnc' && p.twO + long > p.twD - 5) say('bad', `The towers are ${p.twD} mm apart, too close for a ${long.toFixed(0)} mm panel that starts ${p.twO} mm from the left tower.`, 'Move the towers apart, move the block closer, or lower the longest panel you can cut.');
  if (P.th(D.wing.h, .3) < 5) say('warn', 'The wing tip is under 5 mm thick, which melts easily under a hot wire.', 'Use a longer tip chord or a thicker tip airfoil, and cut a little faster.');
  if (J && !J.fits) say('bad', `The wing is too thin at the panel break for a ${D.spar.OD} mm tube in its joiner.`, 'Use a smaller tube, more chord or a thicker airfoil, or set the dihedral to 0.');
  if (!hasSpar(D, ...segsOut[0])) say('warn', 'The outer foam panel has no carbon tube, so it relies on the covering alone.', 'Use a thicker airfoil, or tape a flat carbon strip along it.');
  const press = p.gLim * D.mass / 1000 * 9.81 / 2 / (D.spar.OD * max(20, D.spar.end)); if (press > p.foamSig / 1.5) say('warn', `The spar presses on the foam with ${press.toFixed(2)} MPa at ${p.gLim} g, close to the ${p.foamSig} MPa it can take.`, 'Use denser foam or a bigger tube.');
}
export const printMass = (vol, area, rho, line, per, inf) => { const shell = min(vol, area * line * per); return rho * (shell + (vol - shell) * inf / 100) / 1000; };

// corr is an optional weight correction { m, dx } measured from finished solids, with dx counted from the wing leading edge.
export function design(p, lib, custom, corr) {
  // Flat sheet mode: no twist, square corners, one sheet thickness everywhere, and the sheet takes the place of the print bed.
  const sh = sheetMade(p), T0 = p.tail; if (sh) p = { ...p, wash: 0, round: 0, wall: p.shT, te: p.shT, hinge: 'bevel', build: 'solid', gear: 'none', tail: 'conv', bedX: p.shL, bedY: p.shL, bedZ: p.shL, bedM: p.shGap };
  const D = { p, checks: [], notes: [] }, tl = isTailless(p), say = (lvl, text, fix) => D.checks.push({ lvl, text, fix });
  const L = min(p.bedZ, 1e4) - p.bedM;
  const [, rhoW, sigW] = MATERIALS[p.matW], [, rhoP, sigP] = MATERIALS[p.matP];
  const pmW = (v, a) => printMass(v, a, rhoW, p.line, p.per, p.inf);
  // Foam mode: the wing, and the tail if asked, are cut with a hot wire, so block and cutter sizes set the panel length instead of the print bed.
  const fw = foamWing(p), ft = foamTail(p), Lc = min(p.wireL, p.blkL), teF = max(p.te, 1.5), fm = (v, a) => foamMass(v, a, p);

  // ---- Wing planform
  let fR = getFoil(p.foilR, lib, custom), fT = getFoil(p.foilT, lib, custom);
  if (!fR || !fT) { say('bad', `Airfoil "${fR ? p.foilT : p.foilR}" was not found, so Clark Y is used instead.`); fR ??= fromLibrary('clarky', lib) ?? naca('2412'); fT ??= fR; }
  if (sh) { fR = proxyFoil(p, p.rootC, naca); fT = proxyFoil(p, p.tipC, naca); if (!tl && T0 !== 'conv') say('warn', 'Flat sheet tails are always a stabiliser with a fin, so your T or V tail was swapped for one.'); }
  const h = p.span / 2, sb = clamp(h * p.breakPct / 100, 30, h - 30), tsw = tan(rad(p.sweep));
  const chord = s => { s = abs(s); return s <= sb ? lerp(p.rootC, p.breakC, s / sb) : lerp(p.breakC, p.tipC, (s - sb) / (h - sb)); };
  const foilC = new Map(), foil = s => { if (sh) return sheetFoil(p, chord(s)); const t = Math.round(clamp((abs(s) - sb) / (h - sb), 0, 1) * 64) / 64; if (!foilC.has(t)) foilC.set(t, blend(fR, fT, t)); return foilC.get(t); };
  const wingP = panel({ chord, xle: s => abs(s) * tsw, twist: s => -p.wash * clamp((abs(s) - sb) / (h - sb), 0, 1), foil: s => sh ? sheetFoil(p, chord(s)) : blend(fR, fT, clamp((abs(s) - sb) / (h - sb), 0, 1)), te: fw ? teF : p.te, kind: 'wing' });
  let S = 0, mac = 0, xac = 0, yac = 0;
  for (let i = 0; i < 200; i++) { const s = (i + .5) * h / 200, c = chord(s), ds = h / 200; S += 2 * c * ds; mac += 2 * c * c * ds; xac += 2 * c * ds * (s * tsw + .25 * c); yac += 2 * c * ds * s; }
  mac /= S; xac /= S; yac /= S;
  const AR = p.span ** 2 / S, delta = rad(p.dih), split = p.dih > 0.05;
  D.wing = { P: wingP, h, sb, S, mac, xac, yac, AR, delta, chord, foil };
  if (AR > 18) say('warn', `Aspect ratio ${AR.toFixed(1)} is very high for a printed wing. Expect it to flex.`, 'Shorten the span or add chord.');

  // ---- Printable span pieces. The centre piece straddles the fuselage.
  const longest = th => { let b = 0; for (let a = 0; a <= 90; a += 2) { const c = cos(rad(a)), s = sin(rad(a)), X_ = p.bedX - 2 * p.bedM, Y_ = p.bedY - 2 * p.bedM; b = max(b, min(c > .01 ? (X_ - th * s) / c : 1e9, s > .01 ? (Y_ - th * c) / s : 1e9)); } return b; };
  const foot = (a, b) => { const e = [a, b, max(a, 0)].map(s => [wingP.xle(s), wingP.xle(s) + chord(s)]); return max(...e.map(q => q[1])) - min(...e.map(q => q[0])); }, room = longest(wingP.th(0, .3) * .12 + 2); // the ends of a wing section are thin, so they reach into the corners
  const fitsBed = segs => segs.every(([a, b]) => foot(a, b) <= room), widen = make => { let k = 1, s = make(k); while (!fitsBed(s) && k < 6 && s.every(([a, b]) => b - a > 60)) s = make(++k); return s; };
  const cutIn = k => { let n = max(1, Math.ceil(2 * sb / (L / k) - 1e-6)); if (n % 2 === 0) n++; const w = 2 * sb / n; return Array.from({ length: (n + 1) / 2 }, (_, i) => i ? [(i - .5) * w, (i + .5) * w] : [-w / 2, w / 2]); };
  // A wire cuts straight lines between two ends, so a foam wing is cut as halves from the centre line.
  const segsIn = fw ? divide(0, sb, Lc) : widen(cutIn), wIn = fw ? 0 : segsIn[0][1] * 2;
  const segsOut = fw ? divide(sb, h, Lc) : widen(k => divide(sb, h, L / k));
  D.segs = { inner: segsIn, outer: segsOut };
  const worst = max(...[...segsIn, ...segsOut].map(q => foot(...q)));
  if (!fw && !sh && worst > room) say('bad', `A wing piece needs ${worst.toFixed(0)} mm of bed and yours has ${room.toFixed(0)} mm, even on the diagonal.`, 'Reduce the root chord or the sweep, or pick a bigger printer.');

  // ---- Control surfaces on the wing
  const hasAil = p.ail || tl, hf = 1 - p.ailC / 100;
  let cs = null;
  if (hasAil) {
    let a = h * min(p.ailA, p.ailB - 5) / 100, b = h * p.ailB / 100;
    const edges = [...segsIn.map(e => e[1]), ...segsOut.slice(0, -1).map(e => e[1]), ...(fw ? [] : [wIn / 2])];
    a = max(a, wIn / 2 * .35 > 45 ? 45 : a);
    for (const e of edges) { if (abs(a - e) < 18) a = e; if (abs(b - e) < 18) b = e; }
    cs = { a, b, hf };
    if (p.tf && tl) cs.b = min(cs.b, h - 8);
    cs.a = max(1, min(cs.a, cs.b - 25));
  }
  D.cs = cs;

  // ---- Spar
  // The centre tube runs straight across, so on a swept wing it has to start far enough aft to stay inside at the panel break.
  const xsLo = wingP.xle(sb) + .2 * chord(sb), xsRoot = max(p.rootC * p.spPos / 100, min(xsLo, p.rootC * .55));
  if (xsLo > p.rootC * .55 + 1) say('bad', 'With this much sweep the centre spar leaves the wing before the panel break.', 'Move the panel break inboard, reduce the sweep or lengthen the root chord.');
  const thAt = (s, x) => { const c = chord(s), xn = (x - wingP.xle(s)) / c; return xn > .05 && xn < .85 ? wingP.th(s, xn) : 0; };
  // How much height a spar tube may use
  const tubeRoom = (s, x) => !sh ? thAt(s, x) : plateSpar(p) ? p.shT + 1.6 : thAt(s, x) - 2 * p.shT + 1.4;
  const straight = !split && [...Array(21).keys()].every(i => { const s = h * .7 * i / 20, xn = (xsRoot - wingP.xle(s)) / chord(s); return xn > .15 && xn < .55; });
  const xsAt = s => abs(s) <= sb || straight ? xsRoot : lerp(xsRoot, wingP.xle(h) + chord(h) * clamp(p.spPos / 100, .2, .4), (abs(s) - sb) / (h - sb));

  // ---- Fuselage cross section from the equipment
  const w = p.wall, clr = 1.5, items = [], add = (name, L_, W, H, m, o = {}) => { if (L_ > 0 && W > 0 && H > 0) items.push({ name, L: L_, W, H, m, ...o }); };
  add('Battery', p.batL, p.batW, p.batH, p.batM, { bat: true });
  if (p.motor !== 'none') add('ESC', p.escL, p.escW, p.escH, p.escM);
  if (p.fcL) add('Flight controller', p.fcL, p.fcW, p.fcH + 5, p.fcM, { fc: true });
  add('Payload', p.payL, p.payW, p.payH, p.payM);
  add('Receiver', p.rxL, p.rxW, p.rxH, p.rxM);
  add('GPS', p.gpsL, p.gpsW, p.gpsH, p.gpsM);
  if (p.cam === 'belly') add('Camera', p.camW, p.camH, p.camD, p.camM, { belly: true });
  if (!tl) { const k = p.tail === 'v' ? 2 : 2; for (let i = 0; i < k; i++) add(`Tail servo ${i + 1}`, p.svLug, p.svH, p.svW, p.svM, { servo: true }); }
  const frame = 1.6, inW = max(16, ...items.map(i => i.W + 2 * (clr + frame)));
  const low = p.wingPos === 'low', boss = 6, trayT = sh ? p.shT : 2.4, trayZ = sh ? 0 : low ? boss + 1.5 : 2;
  const tall = max(8, ...items.map(i => i.H));
  let W = inW + 2 * w, H, rin = 0, inset = 0;
  for (let i = 0; i < 6; i++) { H = max(trayZ + trayT + tall + (low ? 3 : 4) + 2 * w, p.podH, p.cfg === 'plane' ? W * 1.15 : 0); rin = p.round / 100 * min(W - 2 * w, H - 2 * w) / 2; inset = rin > trayZ ? rin - sqrt(rin ** 2 - (rin - trayZ) ** 2) : 0; W = max(p.podW, inW + 2 * inset + 2 * w); }
  // Side by side where it fits, then nose to tail.
  const rows = []; for (const it of items) { const r = rows.find(r => !r.items[0].bat && !it.bat && r.W + it.W + 5 <= inW - 2 && abs(r.L - it.L) < 25); if (r) { r.items.push(it); r.W += it.W + 5; r.L = max(r.L, it.L); } else rows.push({ items: [it], W: it.W, L: it.L }); }
  const camNose = p.cam === 'nose', mNose = p.motor === 'nose', mRear = p.motor === 'rear' && tl, twin = p.motor === 'wing';
  if (p.motor === 'rear' && !tl) say('warn', 'A rear motor only works on the delta and flying wing, because the tail is in the way. No motor is modelled.', 'Move the motor to the nose or the wing.');
  if (camNose && mNose) say('warn', 'The nose camera sits behind the propeller. The camera opening is left out.', 'Use the belly position or a wing motor.');
  const camOn = camNose && !mNose;
  const w0 = mNose ? max(p.mD + 4, 20) : camOn ? p.camW + 2 * w + 1 : W * .3, h0 = mNose ? max(p.mD + 4, 20) : camOn ? p.camH + 2 * w + 1 : H * .3;
  const flat = camOn ? p.camD * .8 + 2 : 2;
  const xN = flat + (mNose ? max(22, (max(W, H) - w0) * .9) : max(W, H) * (camOn ? .7 : 1)) + p.noseX;
  let x = sh ? xN + 2 : xN * .8 + 2;
  for (const r of rows) { let y = -r.W / 2; for (const it of r.items) { it.x = x + r.L / 2; it.y = y + it.W / 2; it.z = -H / 2 + w + trayZ + trayT + it.H / 2 + (it.fc ? 0 : 0); y += it.W + 5; } x += r.L + 2 * frame + 3; }
  const equipEnd = max(x, xN + 30);
  D.items = items; D.pod = { W, H, w, inW, trayW: inW - .6, trayZ, trayT, xN, w0, h0, flat, equipEnd, frame, clr, low, camOn, mNose, mRear, twin, boss };

  // ---- Tail sizing
  const T = {}; D.tail = tl ? null : T;
  if (!tl) {
    const lt = p.arm, Sh = p.vh * S * mac / lt, Sv = p.vv * S * p.span / lt;
    if (p.tail === 'v') {
      if (p.tailAuto) { const A = Sh + Sv, ar = 2.6, len = sqrt(A / 2 * ar); T.v = { len, cr: len / ar * 1.15, ct: len / ar * .85 }; } else T.v = { len: p.vS, cr: p.vR, ct: p.vT };
      T.v.ang = rad(p.vA); T.Sh = 2 * T.v.len * (T.v.cr + T.v.ct) / 2 * cos(T.v.ang) ** 2; T.Sv = T.Sh * tan(T.v.ang) ** 2; T.bh = 2 * T.v.len * cos(T.v.ang);
    } else {
      if (p.tailAuto) { const b = sqrt(Sh * 4.4), c = Sh / b, ar = p.tail === 't' ? 1.5 : 1.4, fh = sqrt(Sv * ar), fc = Sv / fh; T.h = { len: b / 2, cr: c * 1.12, ct: c * .88 }; T.f = { len: fh, cr: fc * 1.22, ct: fc * .78 }; if (p.tail === 't') T.f.ct = max(T.f.ct, T.h.cr); }
      else { T.h = { len: p.stS / 2, cr: p.stR, ct: p.stT }; T.f = { len: p.fnS, cr: p.fnR, ct: p.fnT }; }
      T.Sh = T.h.len * (T.h.cr + T.h.ct); T.Sv = T.f.len * (T.f.cr + T.f.ct) / 2; T.bh = 2 * T.h.len;
    }
    const tf = naca('00' + String(Math.round(p.tlT)).padStart(2, '0')), flat = c => ({ yu: X.map(() => p.shT / 2 / c), yl: X.map(() => -p.shT / 2 / c) });
    const mk = (q, cf, kind) => { const hx = 1 - cf / 100; q.hf = hx; const c = s => lerp(q.cr, q.ct, clamp(s / q.len, 0, 1)); q.P = panel({ chord: c, xle: s => hx * (q.cr - c(s)), foil: s => sh ? flat(c(s)) : tf, te: ft ? teF : p.te, kind }); q.cbar = (q.cr + q.ct) / 2; q.sm = q.len * (q.cr + 2 * q.ct) / (3 * (q.cr + q.ct)); q.xq = q.P.xle(q.sm) + .25 * c(q.sm); };
    if (T.v) mk(T.v, p.elC, 'V-tail'); else { mk(T.h, p.elC, 'Stabiliser'); mk(T.f, p.ruC, 'Fin'); }
    if (sh) { p = { ...p, tlT: p.shT / (T.h.cr) * 100 }; D.p = p; }
    const main = T.v || T.h; T.main = main; T.lt = lt; T.Vh = T.Sh * lt / (S * mac); T.Vv = T.Sv * lt / (S * p.span);
    const c0 = (T.v || (p.tail === 't' ? T.f : T.h)); T.hubC = c0;
    T.d0 = p.cfg === 'boom' ? max(16, p.bmOD / 2 + (T.v || p.tail === 't' ? 15 : 8)) : 16;
    if (main.ct < 35 || (T.f && T.f.ct < 35)) say('warn', 'A tail tip chord is under 35 mm, which prints flimsy.', 'Shorten the tail arm or raise the tail volume.');
  }

  // ---- Aerodynamic slopes
  const lift = (ar, sw = 0) => 2 * PI * ar / (2 + sqrt(4 + ar * ar * (1 + tan(sw) ** 2) / .95 ** 2));
  const swHalf = atan2(h * tsw + .5 * (p.tipC - p.rootC), h), aw = lift(AR, swHalf), eta = p.tail === 't' ? .95 : .9;
  const deda = 2 * aw / (PI * AR) * .9, at_ = tl ? 0 : lift(T.bh ** 2 / T.Sh);
  const k = tl ? 0 : eta * at_ / aw * T.Sh / S * (1 - deda);

  // ---- Everything below depends on where the wing sits, so it is a function of xw.
  const sock = max(30, 3.5 * p.bmOD), sm = p.sm / 100, cr = p.rootC;
  const layout = xw => {
    let end, w1, h1, zc1 = 0, xF;
    const xt = tl ? 0 : xw + xac + T.lt - T.main.xq, xh = !tl && p.tail === 't' ? xt - T.f.P.xle(T.f.len) : xt;
    if (p.cfg === 'boom') { end = max(equipEnd + .7 * H + sock * .5, xw + cr * .9); xF = max(equipEnd, min(end - sock - .8 * H, xw + .4 * cr)); w1 = p.bmOD + 14; h1 = p.bmOD + 9; zc1 = low ? 0 : (H - h1) * .22; }
    else if (tl) { end = max(equipEnd + .6 * H, mRear ? xw + cr + 6 : 0); xF = max(equipEnd - 6, min(end - .8 * H, xw + cr * .6)); w1 = mRear ? p.mD + 4 : W * .35; h1 = mRear ? p.mD + 4 : H * .35; zc1 = (low ? -1 : 1) * (H - h1) / 2 * (mRear ? .55 : .8); }
    else { end = xh + T.hubC.hf * T.hubC.cr - 1.5; xF = clamp(xw + cr * .75, equipEnd, end - 60); const tt = p.tlT / 100 * T.hubC.cr; w1 = max(16, tt + 7); h1 = max(20, tt + 9); zc1 = (H - h1) * .3; }
    if (sh) { const t = p.shT; if (p.cfg === 'boom') { w1 = h1 = p.bmOD + 2 * t + 8; end = max(end, xw + cr + 22, xF + sock); zc1 = low ? 0 : (H - h1) * .22; } else if (!tl) { w1 = h1 = 2 * t + 12; zc1 = (H - h1) / 2; } }
    return { end, xF, w1, h1, zc1, xt, xh };
  };
  const sizeAt = (G, x) => {
    if (sh) { const e = tl && low ? -.3 : -.12, t = x < xN ? max(0, x) / xN : x <= G.xF ? 1 : clamp((x - G.xF) / (G.end - G.xF), 0, 1); return x < xN ? { w: lerp(w0, W, t), h: lerp(h0, H, t), z: (H - lerp(h0, H, t)) * e } : x <= G.xF ? { w: W, h: H, z: 0 } : { w: lerp(W, G.w1, t), h: lerp(H, G.h1, t), z: G.zc1 * t }; }
    if (x < xN) { const t = clamp((x - flat) / (xN - flat), 0, 1), e = sqrt(1 - (1 - t) ** 2); return { w: lerp(w0, W, e), h: lerp(h0, H, e), z: tl && low ? -(H - lerp(h0, H, e)) * .3 : -(H - lerp(h0, H, e)) * .12 }; }
    if (x <= G.xF) return { w: W, h: H, z: 0 };
    const t = clamp((x - G.xF) / (G.end - G.xF), 0, 1), long = p.cfg === 'fuse' || p.cfg === 'plane', e = long ? t ** 1.15 * (1 - .25 * t * (1 - t)) : (1 - cos(PI * t)) / 2;
    return { w: lerp(W, G.w1, e), h: lerp(H, G.h1, e), z: G.zc1 * e };
  };
  const mWing = (() => { // whole wing, both sides, from strips. The hollow build is counted as solid skin plus ribs.
    const f = (a, b) => { const q = strips(wingP, a, b); if (sh) { let v = 0; for (let j = 0; j < 12; j++) v += secArea(p, chord(a + (b - a) * (j + .5) / 12)) * (b - a) / 12; q.m = v * p.shRho * 1e-6; } else if (fw) q.m = fm(q.vol, q.area); else if (p.build === 'hollow') { const webV = (b - a) * 1.5 * wingP.th((a + b) / 2, p.spPos / 100); q.m = rhoW * min(q.vol, q.area * p.skin * .98 + q.vol * 1.6 / p.ribP + webV) / 1000; } else q.m = pmW(q.vol, q.area); return q; };
    const i = f(0, sb), o = f(sb, h); return { m: 2 * (i.m + o.m), x: (i.m * i.x + o.m * o.x) / (i.m + o.m), z: o.m * sin(delta) * (o.s - sb) / (i.m + o.m) };
  })();
  const mTail = tl ? [] : (T.v ? [['V-tail', T.v, 2]] : [['Stabiliser', T.h, 2], ['Fin', T.f, 1]]).map(([name, q, n]) => { const r = strips(q.P, 0, q.len); return { name, m: sh ? n * r.vol * 1.15 * p.shRho * 1e-6 : n * (ft ? fm : pmW)(r.vol, r.area), x: r.x, s: r.s }; });

  const masses = (xw, spar) => {
    const G = layout(xw), M = [], put = (name, m, x, z = 0, group = 'Printed') => m > 0 && M.push({ name, m, x, z, group });
    // Walls are counted as walls. The nose cap, boom socket and tail block print solid, so they count as filled sections.
    let pv = 0, px = 0, pz = 0, bm = 0, bx = 0; const N = 80, in0 = mNose ? 4 : camOn ? 2 : flat + 1.5, in1 = p.cfg === 'boom' ? G.end - sock : mRear ? G.end - 4 : tl ? G.end - 3 : max(G.xF + 5, G.xh - 2);
    for (let i = 0; i < N; i++) {
      const x = (i + .5) * G.end / N, q = sizeAt(G, x), rr = p.round / 200 * min(q.w, q.h), per = 2 * (q.w + q.h) - 1.72 * rr, dx = G.end / N;
      if (x > in0 && x < in1) { const v = per * w * dx; pv += v; px += v * x; pz += v * q.z; } else { const A = q.w * q.h - .86 * rr * rr - (p.cfg === 'boom' && x > in1 ? PI * p.bmOD ** 2 / 4 : 0), m = rhoP / 1000 * dx * min(A, per * p.line * 3 + max(0, A - per * p.line * 3) * p.infP / 100); bm += m; bx += m * x; }
    }
    if (sh) {
      let a = 0, ax = 0; for (let i = 0; i < 40; i++) { const x = (i + .5) * G.end / 40, q = sizeAt(G, x), v = 2 * (q.w + q.h - 2 * w) * G.end / 40; a += v; ax += v * x; }
      const r = p.shT * p.shRho * 1e-6; put('Fuselage box', a * r, ax / a); put('Tray, formers, joints', (inW * (equipEnd - xN * .8) + 4 * W * H) * r, (xN + equipEnd) / 2); if (mNose || mRear) put('Motor mount', w0 * h0 * p.plyT * PLY * 1e-6, mNose ? 0 : G.end); if (p.cfg === 'boom') put('Boom formers and tail plate', (3 * W * H * .5 + 30 * T.h.cr * .6) * p.plyT * PLY * 1e-6, G.end);
    }
    const qm = sizeAt(G, (in0 + in1) / 2), nJ = max(0, Math.ceil(G.end / (L - 12)) - 1), sleeve = nJ * 2 * (qm.w + qm.h) * 22 * 1.7;
    const zw = low ? -H / 2 - 4 : H / 2 + 6;
    if (!sh) { put('Fuselage shell', pv * rhoP / 1000, px / pv, pz / pv); put('Fuselage solid ends', bm, bx / (bm || 1), G.zc1 * .7); put('Hatch frame, rails, bosses', 26 * rhoP, xw + cr * .5); put('Joint sleeves', sleeve * rhoP / 1000, G.end / 2);
    const sid = low ? 1 : -1, hgt = Array.from({ length: 20 }, (_, i) => { const x = (i + .5) / 20 * .95; return sid * wingP.pt(0, x, sid)[1] - sid * x * cr * (tl ? 0 : .08); }), pk = max(...hgt), crn = p.round / 200 * min(W, H), gapA = hgt.reduce((a, v) => a + pk - v + 2, 0) / 20 * W * .8 + .43 * crn * crn;
    put('Wing fairing and rails', (gapA * max(0, min(cr * .95, G.end - xw - 4)) * .5 + 2000) * rhoP / 1000, xw + cr * .5, zw * .8);
    put('Equipment tray', (equipEnd - xN * .6) * inW * trayT * 1.05 * rhoP / 1000, (equipEnd + xN * .6) / 2, -H / 2 + w + trayZ); }
    put('Wing', mWing.m, xw + mWing.x, zw + mWing.z);
    for (const t of mTail) put(t.name, t.m, (t.name === 'Fin' ? G.xh : G.xt) + t.x, t.name === 'Fin' ? t.s : T.v ? t.s * sin(T.v.ang) : p.tail === 't' ? T.f.len : 0);
    if (!tl && !sh) put('Tail mount', (p.cfg === 'boom' ? PI * (p.bmOD + 4) * 2.2 * T.hubC.cr * .6 : 0) * rhoP / 1000 + (T.v ? 2 : 3) * T.d0 * T.hubC.cr ** 2 * p.tlT / 100 * .5 * rhoP * .6 / 1000, G.xh + T.hubC.cr * .35, 0);
    if (tl && p.tf) put('Tip fins', sh ? 2 * (p.tfU + p.tfD) * p.tipC * .78 * p.shT * p.shRho * 1e-6 : 2 * pmW((p.tfU + p.tfD) * (p.tipC * .8) ** 2 * .055, (p.tfU + p.tfD) * p.tipC * 1.6), xw + h * tsw + p.tipC * .55, zw + (p.tfU - p.tfD) / 2);
    if (p.cfg === 'boom') put('Carbon boom', PI / 4 * (p.bmOD ** 2 - p.bmID ** 2) * (G.xh + T.hubC.cr * .6 - G.end + sock) * .0016, (G.xh + T.hubC.cr * .6 + G.end - sock) / 2, G.zc1, 'Carbon');
    if (twin && sh) { const s = h * p.twinY / 100, w = max(p.mA, p.mB, p.mSh) + 2 * p.plyT + 10; put('Wing motor mounts', 2 * (w * w + 2 * (max(18, p.mD * .7) * w + .3 * chord(s) * 11)) * p.plyT * PLY * 1e-6, xw + s * tsw, zw); }
    if (D.joint && sh) put('Wing braces', 8 * D.joint.L * D.joint.h * p.plyT * PLY * 1e-6, xw + xsRoot, zw); else if (D.joint) put('Wing joiners', 4 * D.joint.L * D.joint.w * D.joint.h * .8 * rhoP / 1000, xw + xsRoot, zw);
    if (spar) put('Carbon spar', PI / 4 * (spar.OD ** 2 - spar.ID ** 2) * 2 * spar.end * .0016, xw + (xsRoot + xsAt(spar.end)) / 2, zw, 'Carbon');
    for (const i of items) put(i.name, i.m, i.x, i.z, 'Electronics');
    if (camOn) put('Camera', p.camM, flat / 2, sizeAt(G, 1).z, 'Electronics');
    if (hasAil) { const s = (cs.a + cs.b) / 2; put('Wing servos', 2 * p.swM, xw + s * tsw + chord(s) * .55, zw, 'Electronics'); }
    if (mNose) put('Motor and propeller', p.mM + p.propM, -p.mL * .55, sizeAt(G, 0).z, 'Power'); if (mRear) put('Motor and propeller', p.mM + p.propM, G.end + p.mL * .55, G.zc1, 'Power');
    if (twin) { const s = h * p.twinY / 100; put('Motors and propellers', 2 * (p.mM + p.propM), xw + s * tsw - max(18, p.mD * .7) - p.mL * .55, zw, 'Power'); }
    put('Wiring', p.wireM, (xN + equipEnd) / 2, 0, 'Electronics'); put('Hardware and glue', p.hwM, xw + cr * .45, zw * .8, 'Hardware');
    if (corr && abs(corr.m) > .05) M.push({ name: 'Correction from the solids', m: corr.m, x: xw + corr.dx, z: 0, group: 'Printed' });
    return { G, M, zw };
  };
  const total = M => { const m = M.reduce((a, i) => a + i.m, 0); return { m, x: M.reduce((a, i) => a + i.m * i.x, 0) / m, z: M.reduce((a, i) => a + i.m * i.z, 0) / m }; };
  const npAt = (xw, G) => { const vol = W * H * G.end * .7, mf = 1.8 * vol / (S * mac) / aw; return xw + xac + (tl ? 0 : k * T.lt / (1 + k)) - (tl ? .3 : 1) * mf * mac * .5; };
  const goal = xw => { const r = masses(xw, D.spar), t = total(r.M); return t.x - (npAt(xw, r.G) - sm * mac); };

  // ---- Spar choice needs the weight, weight needs the spar: two passes settle it.
  const loMin = tl ? 12 : max(xN * .8, mNose ? 30 : 45), hiMax = max(700, p.span * .6);
  let xw = p.xwAuto ? 100 : p.xw, tot;
  const spanLimit = OD => { let s = 0; for (let i = 0; i <= 60; i++) { const q = h * i / 60 * .97; if (tubeRoom(q, xsAt(q)) < OD + 1.6) break; s = q; } return s; };
  for (let pass = 0; pass < 3; pass++) {
    if (p.xwAuto) { let a = loMin, b = hiMax; if (goal(a) <= 0) xw = a; else if (goal(b) >= 0) xw = b; else { for (let i = 0; i < 26; i++) { const c = (a + b) / 2; goal(c) > 0 ? a = c : b = c; } xw = (a + b) / 2; } }
    tot = total(masses(xw, D.spar).M);
    const Mroot = p.gLim * tot.m / 1000 * 9.81 / 2 * (2 * p.span / (3 * PI)) * .85; // N mm, wing weight relieves a little
    const sig = (o, i) => Mroot * o / 2 / (PI / 64 * (o ** 4 - i ** 4));
    let od = p.spOD, id = min(p.spID, p.spOD - .5);
    if (p.spAuto) { const room = TUBES.filter(t => (!sh || !plateSpar(p) || t[0] <= p.shT) && (!fw || straight || t[0] + 3.6 <= thAt(sb, xsAt(sb))) && spanLimit(t[0]) > max(sb * 1.02, h * .35)); const okT = room.find(t => sig(...t) < 260); [od, id] = okT || room.at(-1) || TUBES[0]; }
    D.spar = { OD: od, ID: id, x: xsAt, xRoot: xsRoot, straight, end: min(spanLimit(od), h * .93), sig: sig(od, id), Mroot, SF: 700 / sig(od, id) };
    if (!straight) {
      const J = D.joint = {};
      const share = (1 - sb / h) ** 2, Mb = D.spar.Mroot * share, t = thAt(sb, xsAt(sb));
      J.h = clamp(t - 2.6, 3, D.spar.OD * 1.8); J.w = clamp(6 * Mb / (J.h ** 2 * sigP / 1.6), D.spar.OD + 1, max(D.spar.OD + 1, min(26, p.breakC * .16))); J.L = clamp(3.2 * J.w, 24, min(55, sb - 12, (h - sb) * .4));
      if (fw) { // foam crushes around a bare tongue, so the joiner is a bent socket that both carbon tubes slide into
        const od = D.spar.OD; J.socket = true; J.h = clamp(t - 1.6, od + 2, od + 8); J.w = clamp(6 * Mb / (J.h ** 2 * sigP / 2), od + 5, max(od + 5, 34)); J.L = clamp(3 * od + 6, 24, min(70, sb - 12, (h - sb) * .4)); J.fits = t >= od + 3.6;
      }
      if (sh) { J.h = plateSpar(p) ? stack(p) : max(2, t - 2 * p.shT - .5); J.w = 2 * p.plyT; J.L = clamp(8 * J.h, 40, min(140, sb - 12, (h - sb) * .4)); J.sf = 40 * J.w * J.h ** 2 / 6 / Mb; } else // plywood at 40 MPa
      J.sf = sigP * J.w * J.h ** 2 / 6 / Mb;
    } else D.joint = null;
    D.spar.tipDefl = Mroot / p.gLim * h * h / (110000 * PI / 64 * (od ** 4 - id ** 4)) * .3;
  }
  const R = masses(xw, D.spar), G = R.G;
  D.xwLimited = p.xwAuto && (abs(xw - loMin) < .5 || abs(xw - hiMax) < .5);
  D.np = npAt(xw, G); D.cgT = D.np - sm * mac; D.G = G; D.size = x => sizeAt(G, x); D.sock = sock; D.xw = xw;
  const err = tot.x - D.cgT; D.ballast = 0;
  if (abs(err) > .5) { const bx = err > 0 ? max(6, flat / 2) : G.end - 15, mb = tot.m * err / (D.cgT - bx); if (mb > 0.5 && mb < tot.m) { D.ballast = mb; D.ballastX = bx; R.M.push({ name: 'Ballast', m: mb, x: bx, z: 0, group: 'Hardware' }); tot = total(R.M); } }
  D.M = R.M; D.mass = tot.m; D.cg = tot.x; D.cgz = tot.z; D.margin = (D.np - D.cg) / mac * 100; D.cgPct = (D.cg - xw - (xac - .25 * mac)) / mac * 100; D.cgFromLE = D.cg - xw;

  // ---- Aerodynamics
  const Wt = tot.m / 1000 * 9.81, Sm = S * 1e-6, rho = 1.225, cm = mac / 1000;
  let V = sqrt(2 * Wt / (rho * Sm * .6)), A;
  for (let i = 0; i < 2; i++) {
    const Re = V * cm / 1.46e-5, pr = polar(fR, Re), pt = polar(fT, max(15000, Re * p.tipC / mac)), e = (tl ? .82 : .88) * (p.tipC / p.rootC > .9 ? .97 : 1);
    let wet = 0; for (let j = 0; j < 30; j++) { const q = sizeAt(G, (j + .5) * G.end / 30); wet += 2 * (q.w + q.h) * .92 * G.end / 30; }
    const cd0 = wet / S * .0075 * 1.25 + (tl ? (p.tf ? 2 * (p.tfU + p.tfD) * p.tipC * .8 / S * .014 : 0) : (T.Sh + T.Sv) / S * .014) + (p.cfg === 'boom' ? .001 : 0) + (p.gear === 'wire' ? .012 : .0015) + (mNose || mRear ? .002 : twin ? .008 : 0) + (sh ? { fold: .004, kf2: .006, kf4: .008, flat: .006 }[p.depW] : 0); // folds, steps and square edges
    const clmax = min(pr.clmax, pt.clmax + .15) * .9 * (tl ? .88 : .96) * cos(rad(p.sweep)) * (sh ? { fold: .92, kf2: .92, kf4: .9, flat: .8 }[p.depW] : 1), pts = [];
    for (let cl = min(.12, clmax * .5); cl <= clmax; cl += .02) { const cd = (cdAt(pr, cl) * .6 + cdAt(pt, cl) * .4) + cd0 + cl * cl / (PI * AR * e), v = sqrt(2 * Wt / (rho * Sm * cl)); pts.push({ cl, cd, v, ld: cl / cd, sink: v * cd / cl }); }
    const best = pts.reduce((a, b) => b.ld > a.ld ? b : a), msk = pts.reduce((a, b) => b.sink < a.sink ? b : a);
    A = { Re, pr, pt, cd0, clmax, pts, best, msk, vs: sqrt(2 * Wt / (rho * Sm * clmax)), a: aw, aw3: aw * PI / 180, WL: tot.m / (S / 1e4), WCL: tot.m / 28.35 / (S / 92903) ** 1.5, e }; V = best.v;
  }
  A.clC = clamp(A.best.cl * .72, .2, .6); A.vC = sqrt(2 * Wt / (rho * Sm * A.clC));
  const a0 = A.pr.a0 * .6 + A.pt.a0 * .4 + p.wash * .4, cmac = A.pr.cm0 * .6 + A.pt.cm0 * .4;
  // Washout on a swept wing pushes the tips down, which adds a nose up moment.
  let twM = 0, thM = 0; for (let i = 0; i < 100; i++) { const s = (i + .5) * h / 100; thM += 2 * wingP.twist(s) * chord(s) * h / 100 / S; }
  for (let i = 0; i < 100; i++) { const s = (i + .5) * h / 100, c = chord(s); twM -= A.aw3 * (wingP.twist(s) - thM) * c * (s * tsw + .25 * c - xac) * 2 * h / 100 / (S * mac); }
  A.cmac = cmac + twM; A.iw = p.incAuto ? tl ? 0 : clamp(A.clC / A.aw3 + a0, -2, 7) : p.inc;
  if (tl) {
    const need = A.cmac - A.clC * D.margin / 100, sA = (cs.b - cs.a) * 2 * chord((cs.a + cs.b) / 2) / S, sM = (cs.a + cs.b) / 2, xe = sM * tsw + .3 * chord(sM) - xac;
    const tau = .9 * sqrt(p.ailC / 100), per = A.aw3 * tau * sA * xe / mac + .009 * sA; A.trimDefl = need / per; // positive means trailing edge down
    A.trimText = abs(A.trimDefl) < .5 ? 'none' : `${abs(A.trimDefl).toFixed(1)} deg ${A.trimDefl < 0 ? 'up' : 'down'}`; A.it = 0;
  } else {
    const clt = (A.cmac + A.clC * (D.cg - xw - xac) / mac) / (eta * T.Vh), eps = 1.7 * A.clC / (PI * AR) * 180 / PI, att = at_ * PI / 180;
    A.it = clamp(clt / att + eps, -5, 5);
    A.incT = A.it; if (abs(clt) > .55) say('warn', 'The tail has to work hard to trim this aircraft.', 'Move the CG aft a little, or enlarge the tail.');
  }
  if (p.motor !== 'none' && !(p.motor === 'rear' && !tl)) {
    const n = twin ? 2 : 1; A.twr = n * p.mT / tot.m; const P = Wt * A.msk.sink / .4, wh = p.batV * p.batMah / 1000;
    A.P = P; A.wh = wh; A.tCruise = wh * .8 / (P + 4) * 60; A.range = wh * .8 / (Wt / A.best.ld * A.best.v / .4 + 4) * A.best.v * 3.6;
    if (A.twr < .35) say('bad', `Thrust to weight is ${A.twr.toFixed(2)}. That may not get airborne from a hand launch.`, 'Pick a stronger motor or cut weight.'); else if (A.twr < .5) say('warn', `Thrust to weight is ${A.twr.toFixed(2)}, so climb will be gentle.`);
  }
  D.aero = A;

  // ---- Dihedral joiner. The outer tube never lines up with the inner one, so a printed tongue carries the break.
  const J = D.joint;
  if (J) {
    if (sh && J.sf < 1.5) say(J.sf < 1 ? 'bad' : 'warn', `The plywood wing braces have a safety factor of ${J.sf.toFixed(1)}.`, 'Use thicker plywood, a thicker wing, no dihedral, or glass tape over the joint.'); else if (J.sf < 1) say('bad', `The printed wing joiner would break at about ${(J.sf * p.gLim).toFixed(1)} g, below your ${p.gLim} g design load.`, 'Print it in PA-CF, thicken the wing at the break, or move the break outboard.');
    else if (J.sf < 1.5) say('warn', `The wing joiner has a safety factor of only ${J.sf.toFixed(1)}.`, 'PA-CF for the fuselage parts raises it.');
  }
  const zm = s => wingP.pt(s, (xsAt(s) - wingP.xle(s)) / chord(s), 0)[1], zsb = straight ? (zm(0) + zm(D.spar.end)) / 2 : (zm(0) + zm(sb)) / 2, ztip = zm(h * .96);
  const zs = s => plateSpar(p) ? coreZ(p) + p.shT / 2 : (thAt(s, xsAt(s)) || foldT(p, chord(s))) / 2;
  if (sh) D.spar.line = s => abs(s) <= sb || straight ? [xsRoot, zs(0)] : [lerp(xsRoot, xsAt(h), (abs(s) - sb) / (h - sb)), zs(s)]; else D.spar.line = s => abs(s) <= sb || straight ? [xsRoot, zsb] : [lerp(xsRoot, xsAt(h), (abs(s) - sb) / (h - sb)), lerp(zsb, ztip, (abs(s) - sb) / (h - sb))];
  let lim = 0; for (let i = 0; i <= 120; i++) { const s = h * .95 * i / 120, [x, z] = D.spar.line(s), xn = (x - wingP.xle(s)) / chord(s); if (z + D.spar.OD / 2 > wingP.pt(s, xn, 1)[1] - .6 || z - D.spar.OD / 2 < wingP.pt(s, xn, -1)[1] + .6) break; lim = s; }
  if (!sh) D.spar.end = min(D.spar.end, lim);
  D.spar.inEnd = straight ? D.spar.end : fw || sh ? sb - 3 : sb - J.L - 1; D.spar.outA = straight ? 0 : fw || sh ? sb + 3 : sb + J.L + 1;
  if (fw) foamChecks(D, { segsIn, segsOut, foot, ft, say });

  // ---- Checks
  if (D.spar.SF < 1.5) say(D.spar.SF < 1 ? 'bad' : 'warn', `The ${D.spar.OD} mm spar has a safety factor of ${D.spar.SF.toFixed(1)} at ${p.gLim} g.`, 'Use a thicker airfoil, a bigger tube or a lower design load.');
  if (sh ? tubeRoom(0, xsRoot) < D.spar.OD + 1.5 : thAt(0, xsRoot) < D.spar.OD + 2) say('bad', `The spar does not fit: the root is ${thAt(0, xsRoot).toFixed(1)} mm thick at the spar.`, 'Use a smaller tube or a thicker airfoil.');
  if (D.ballast > 1) say(D.ballast > tot.m * .06 ? 'bad' : 'warn', `Needs ${D.ballast.toFixed(0)} g of ballast in the ${D.ballastX < D.cg ? 'nose' : 'tail'} to balance.`, D.ballastX < D.cg ? 'Add nose length or a heavier battery instead of dead weight.' : 'Move the wing forward or use a lighter battery.');
  if (tl && abs(A.trimDefl) > 6) say('warn', `Level flight needs ${A.trimText} elevon trim.`, 'Add washout, choose a more reflexed airfoil, or lower the static margin.');
  if (!tl && (T.Vh < .35 || T.Vv < .015)) say('warn', `Tail volumes are small (${T.Vh.toFixed(2)} and ${T.Vv.toFixed(3)}).`, 'Lengthen the tail arm or enlarge the tail.');
  if (!hasAil && p.dih < 4) say('warn', 'Without ailerons, rudder turns need at least 5 degrees of dihedral.', 'Raise the dihedral or turn on ailerons.');
  if (A.vs > 12) say('warn', `Stall speed is ${A.vs.toFixed(1)} m/s, which is fast for a hand launch.`, 'More wing area or less weight.');
  if (hasAil) {
    // Wing servo pocket, kept inside one printed piece
    const all = [...segsIn, ...segsOut], ln = p.swH + 7, want = cs.a + 14 + ln / 2;
    let ys = want; const sg = all.find(e => want >= e[0] && want < e[1]) || all.at(-1); ys = clamp(want, sg[0] + 14 + ln / 2, max(sg[0] + 14 + ln / 2, sg[1] - 14 - ln / 2));
    if (!fw && sg === segsIn[0] || ys < W / 2 + ln / 2 + 4) ys = max(ys, W / 2 + ln / 2 + 4);
    const c = chord(ys), xh = wingP.pt(ys, hf, 0)[0], x1 = sh && p.depW === 'fold' ? min(xh - 7, ...[ys - ln / 2, ys + ln / 2].map(s => wingP.xle(s) + min(foldB(p, chord(s)), hf) * chord(s) - 6)) : xh - 7, x0 = x1 - p.swLug - 1, xl = clamp(((x0 + x1) / 2 - wingP.xle(ys)) / c, .05, .9), z0 = wingP.pt(ys, xl, -1)[1], t = min(...[x0, (x0 + x1) / 2, x1].map(x => thAt(ys, x)));
    D.servo = { s: ys, ln, x0, x1, z0, t, ok: t > p.swW + .8 };
    if (t <= p.swW + .8) say('warn', `The wing is ${t.toFixed(1)} mm thick at the servo and the servo is ${p.swW} mm. It will stick out underneath by ${max(0, p.swW + .8 - t).toFixed(1)} mm.`, 'Pick a slimmer servo or a thicker airfoil.');
    if (x0 < xsAt(ys) + D.spar.OD / 2 + 1) say('warn', 'The servo pocket reaches the spar.', 'Move the spar forward, shorten the aileron chord, or pick a smaller servo.');
  }
  const hingeT = [hasAil && ['wing', wingP.th(cs.b, hf)], !tl && ['tail', min(...[T.v, T.h, T.f].filter(Boolean).map(q => q.P.th(q.len * .9, q.hf)))]].filter(Boolean);
  D.hingeOK = {}; for (const [n, t] of hingeT) { D.hingeOK[n] = t >= 3.4; if (sh || (n === 'wing' ? fw : ft)) continue; if (p.hinge !== 'bevel' && t < 3.4) say('warn', `The ${n} is only ${t.toFixed(1)} mm thick at the hinge, too thin for knuckles. Those surfaces use a bevel hinge.`, n === 'tail' ? 'A thicker tail airfoil fixes this.' : 'A larger aileron chord fixes this.'); }
  if (twin && p.twinY / 100 * h - p.prop / 2 < W / 2 + 8) say('bad', 'The wing propellers hit the fuselage.', 'Move the motors outboard or use smaller propellers.');
  if (max(W, H) > min(p.bedX, p.bedY)) say('bad', 'The fuselage is too fat for the print bed.');
  if (p.cfg === 'boom' && G.xh - G.end < 30) say('bad', 'The tail arm is so short that the tail runs into the pod.', 'Lengthen the tail arm.');
  if (p.cfg === 'boom' && p.bmOD < D.spar.OD * .7) say('warn', 'The tail boom looks thin next to the spar.', 'Go up one tube size.');
  if (A.Re < 60000) say('warn', `Reynolds number is only ${Math.round(A.Re / 1000)},000, so real drag will be worse than predicted.`, 'More chord helps.');
  if (!D.checks.length) say('ok', 'No problems found. Balance, spar, joiner, fits and trim all check out.');

  // ---- Fixed positions the CAD needs
  const iw = rad(A.iw), rootPts = [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1].flatMap(x => [1, -1].map(sd => { const [a, z] = wingP.pt(0, x, sd); return z * cos(iw) - a * sin(iw); }));
  const lift_ = sh ? 0 : 2; D.zw = low ? -H / 2 - lift_ - max(...rootPts) : H / 2 + lift_ - min(...rootPts); D.iw = iw;
  D.boltX = [cr * .11, cr * (hasAil && cs.a < 10 ? .6 : .66)].map(x => x); if (D.boltX[0] + p.boltD > xsRoot - D.spar.OD / 2 - 2) D.boltX[0] = max(cr * .06, 5);
  if (fw) D.boltR = p.boltD / 2 + 3; // printed sleeves carry the bolts, because foam alone would crush
  if (!tl) {
    const th = p.tlT / 100 * T.hubC.cr; T.xt = G.xt; T.xh = G.xh; T.zb = G.zc1;
    T.zt = p.cfg === 'boom' ? (T.v || p.tail === 't' ? T.zb : T.zb + p.bmOD / 2 + 2.2 + th / 2) : T.v || p.tail === 't' ? G.zc1 : G.zc1 + G.h1 / 2 - th / 2 - 1;
    const it_ = Math.max(0, sin(rad(A.it))) * T.h?.hf * T.h?.cr; if (sh) T.zt = it_ + p.shT * .01 + (p.cfg === 'boom' ? T.zb + p.bmOD / 2 + p.plyT + p.shT / 2 : G.zc1 + G.h1 / 2 + p.shT / 2);
    T.it = rad(A.it); T.boomA = G.end - sock; T.boomB = G.xh + T.hubC.hf * T.hubC.cr - 2; T.finTop = p.tail === 't' ? T.f.len : 0;
  }
  // Wing tip to aircraft coordinates
  D.toAir = (s, x, z) => { let y = abs(s), Y = y, Z = z; if (y > sb) { Y = sb + (y - sb) * cos(delta) - z * sin(delta); Z = (y - sb) * sin(delta) + z * cos(delta); } return [xw + x * cos(iw) + Z * sin(iw), Math.sign(s || 1) * Y, D.zw + Z * cos(iw) - x * sin(iw)]; };
  D.L = L; D.Lt = ft ? Lc : L; D.fw = fw; D.ft = ft;
  // Hatch over the battery
  const P_ = D.pod; P_.hx0 = sh ? xN : xN * .8; P_.hx1 = low ? equipEnd + 6 : min(xw - 9, equipEnd + 6); P_.hx1 = min(P_.hx1, P_.hx0 + longest(W + 2) - 12);
  P_.zs = H * .12; if (P_.hx1 - P_.hx0 < 45) { P_.hx1 = P_.hx0; if (!sh || tl) say('warn', 'There is no room for a hatch ahead of the wing, so the pod is closed.', 'Add nose length or use a low wing.'); } else if (P_.hx1 - P_.hx0 < p.batL * .7) say('warn', `The hatch is ${(P_.hx1 - P_.hx0).toFixed(0)} mm long and the battery is ${p.batL} mm, so it has to slide in at an angle.`, 'Add nose length or use a low wing.');
  // Fairing between the body and the wing: half width along the length, as wide as the body and rounded at both ends
  { const q = sizeAt(G, xw), gapLE = low ? q.z - q.h / 2 - D.zw : D.zw - q.z - q.h / 2, a = max(low ? xN * .25 : P_.hx1 > P_.hx0 + 10 ? P_.hx1 + 2 : xN * .6, xw - gapLE * 2.6, 2), b = min(xw + cr * cos(iw) * .96, G.end - 3), fl = min(W * .7, (b - a) * .3), rl = min(W * 1.1, (b - a) * .42), xs = [0, .035, .13, .29, .5, .74, 1].map(t => a + fl * t).concat([.3, .7].map(t => lerp(a + fl, b - rl, t)), [1, .74, .5, .29, .13, .035, 0].map(t => b - rl * t));
    D.ramp = a < xw - 3 ? a : null; D.fair = b - a > 24 ? xs.map(x => { const u = clamp((x - a) / fl, 0, 1), v = clamp((b - x) / rl, 0, 1); return [x, max(.6, .492 * sizeAt(G, x).w * sqrt(max(0, 1 - (1 - u) ** 2)) * sqrt(max(0, 1 - (1 - v) ** 2)))]; }) : null; }
  // Fuselage joints, kept clear of hatch edges and wing bolts
  const Lp = L - 12, nP = Math.ceil(G.end / Lp), keep = [[P_.hx0, 18], [P_.hx1, 18], ...D.boltX.map(b => [xw + b, 14])]; P_.cuts = [];
  for (let i = 1; i < nP; i++) { const lo = max((P_.cuts.at(-1) || 0) + 30, G.end - (nP - i) * Lp), hi = min((P_.cuts.at(-1) || 0) + Lp, G.end - 25), mid = clamp(G.end * i / nP, lo, hi); let b = mid, bs = -1; for (let q = lo; q <= hi; q += 2) { const c = min(20, ...keep.map(([k, r]) => abs(q - k) - r)) - abs(q - mid) * .05; if (c > bs || bs === -1) { bs = c; b = q; } } P_.cuts.push(b); }
  D.sh = sh; if (sh) {
    D.flat = sheetParts(D); D.sheets = nest(D.flat, p); D.cs && (D.hingeOK = {});
    for (const s of D.sheets) for (const i of s.items) if (!i.fits) say('bad', `${i.name} is ${i.w.toFixed(0)} x ${i.h.toFixed(0)} mm, bigger than your ${s.mat === 'S' ? 'foam' : 'plywood'} sheet.`, s.mat === 'S' ? 'Use a bigger sheet, less chord or less sweep.' : 'Use a bigger plywood sheet.');
    if (D.checks.length > 1) D.checks = D.checks.filter(c => c.lvl !== 'ok');
  }
  return D;
}
