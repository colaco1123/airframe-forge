// Files made from finished parts: STL, 3MF plates, parts list and build guide. No kernel needed here.
import { M } from './matrix.js';
import { MATERIALS, CONFIGS } from './schema.js';
import { printMass } from './design.js';

const enc = new TextEncoder();
export const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'aircraft';
export const partMass = (q, p) => q.mat === 'W' ? printMass(q.vol, q.area, MATERIALS[p.matW][1], p.line, p.per, p.inf) : printMass(q.vol, q.area, MATERIALS[p.matP][1], p.line, max(p.per, 3), p.infP);
const { max, min, ceil, PI, cos, sin } = Math;

// One closed mesh per part, in the print pose, with shared corners joined.
export function printMesh(q, turn = M.id) {
  const m = M.mul(turn, q.printM), pos = [], tri = [], ids = new Map();
  for (const { v, t } of q.meshes) {
    const own = new Int32Array(v.length / 3);
    for (let i = 0; i < own.length; i++) { const k = `${Math.round(v[3 * i] * 2e3)},${Math.round(v[3 * i + 1] * 2e3)},${Math.round(v[3 * i + 2] * 2e3)}`; let id = ids.get(k); if (id === undefined) { ids.set(k, id = pos.length / 3); pos.push(...M.pt(m, [v[3 * i], v[3 * i + 1], v[3 * i + 2]])); } own[i] = id; }
    for (let i = 0; i < t.length; i += 3) { const a = own[t[i]], b = own[t[i + 1]], c = own[t[i + 2]]; if (a !== b && b !== c && a !== c) q.flip ? tri.push(a, c, b) : tri.push(a, b, c); }
    ids.clear();
  }
  return { pos, tri };
}
export function stl(q) {
  const { pos, tri } = printMesh(q), n = tri.length / 3, buf = new ArrayBuffer(84 + n * 50), d = new DataView(buf); new Uint8Array(buf, 0, 80).set(enc.encode('Airframe Forge ' + q.name).slice(0, 80)); d.setUint32(80, n, true);
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [0, 1, 2].map(k => pos.slice(tri[3 * i + k] * 3, tri[3 * i + k] * 3 + 3)), u = b.map((x, k) => x - a[k]), w = c.map((x, k) => x - a[k]), o = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...o) || 1;
    [...o.map(x => x / l), ...a, ...b, ...c].forEach((x, k) => d.setFloat32(84 + i * 50 + k * 4, x, true));
  }
  return new Uint8Array(buf);
}

// Lay the parts out on as many beds as it takes: turn each to its smallest footprint, then fill in rows.
export function plates(parts, p) {
  const bx = p.bedX - 2 * p.bedM, by = p.bedY - 2 * p.bedM, gap = 6, out = [];
  for (const mat of ['W', 'P']) {
    const items = parts.filter(q => q.mat === mat).flatMap(q => {
      const pts = []; for (const { v } of q.meshes) for (let i = 0; i < v.length; i += 9) { const [x, y] = M.pt(q.printM, [v[i], v[i + 1], v[i + 2]]); pts.push(x, y); }
      let best = null;
      for (let a = 0; a < 180; a += 5) { const c = cos(a * PI / 180), s = sin(a * PI / 180); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let i = 0; i < pts.length; i += 2) { const x = pts[i] * c - pts[i + 1] * s, y = pts[i] * s + pts[i + 1] * c; x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y); }
        const w = x1 - x0 + .6, h = y1 - y0 + .6, fits = w <= bx && h <= by, score = w * h * (w < h ? 1.02 : 1) + (fits ? 0 : 1e9 + max(w - bx, h - by) * 1e6); if (!best || score < best.score) best = { a: a * PI / 180, w, h, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, fits, score }; }
      return Array.from({ length: q.qty }, () => ({ q, ...best }));
    }).sort((a, b) => b.h - a.h);
    const mine = [];
    for (const it of items) {
      let put = false;
      for (const pl of mine) { for (const r of pl.rows) if (it.h <= r.h && r.x + it.w <= bx) { r.items.push(it); it.x = r.x; it.y = r.y; r.x += it.w + gap; put = true; break; }
        if (!put && pl.y + it.h <= by) { pl.rows.push({ y: pl.y, h: it.h, x: it.w + gap, items: [it] }); it.x = 0; it.y = pl.y; pl.y += it.h + gap; put = true; } if (put) { pl.items.push(it); break; } }
      if (!put) { it.x = it.y = 0; mine.push({ mat, items: [it], y: it.h + gap, rows: [{ y: 0, h: it.h, x: it.w + gap, items: [it] }] }); }
    }
    for (const pl of mine) { const W = max(...pl.items.map(i => i.x + i.w)), H = max(...pl.items.map(i => i.y + i.h)); for (const i of pl.items) i.m = M.chain(M.id, [cos(i.a), -sin(i.a), 0, 0, sin(i.a), cos(i.a), 0, 0, 0, 0, 1, 0], M.move(p.bedX / 2 - W / 2 + i.x + i.w / 2 - i.cx, p.bedY / 2 - H / 2 + i.y + i.h / 2 - i.cy, 0)); pl.fits = pl.items.every(i => i.fits); pl.name = `Plate ${out.length + 1}, ${mat === 'W' ? 'wing and tail' : 'fuselage'} material`; out.push(pl); }
  }
  return out;
}
const xml = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export async function threeMF(plate, JSZip) {
  const o = ['<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>'], items = [], ids = new Map();
  for (const it of plate.items) {
    if (!ids.has(it.q)) { const id = ids.size + 1; ids.set(it.q, id); const { pos, tri } = printMesh(it.q); o.push(`<object id="${id}" type="model" name="${xml(it.q.name)}"><mesh><vertices>`); for (let i = 0; i < pos.length; i += 3) o.push(`<vertex x="${pos[i].toFixed(4)}" y="${pos[i + 1].toFixed(4)}" z="${pos[i + 2].toFixed(4)}"/>`); o.push('</vertices><triangles>'); for (let i = 0; i < tri.length; i += 3) o.push(`<triangle v1="${tri[i]}" v2="${tri[i + 1]}" v3="${tri[i + 2]}"/>`); o.push('</triangles></mesh></object>'); }
    const m = it.m; items.push(`<item objectid="${ids.get(it.q)}" transform="${[m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10], m[3], m[7], m[11]].map(v => v.toFixed(5)).join(' ')}"/>`);
  }
  o.push('</resources><build>', ...items, '</build></model>');
  const z = new JSZip(); z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>');
  z.file('3D/3dmodel.model', o.join('')); return z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 5 } });
}

// Weight and balance again, this time from the real solids instead of the strip estimate.
export function measure(D, parts) {
  const M_ = D.M.filter(i => i.group !== 'Printed').map(i => ({ ...i })); let vol = 0, grams = { W: 0, P: 0 };
  for (const q of parts) { const m = partMass(q, D.p) * q.qty; vol += q.vol * q.qty; grams[q.mat] += m; M_.push({ name: q.name, m, x: q.c[0], z: q.c[2], group: 'Printed' }); }
  const mass = M_.reduce((a, i) => a + i.m, 0), cg = M_.reduce((a, i) => a + i.m * i.x, 0) / mass, g = grams.W + grams.P;
  const dens = { W: MATERIALS[D.p.matW][1], P: MATERIALS[D.p.matP][1] };
  return { M: M_, mass, cg, cgz: M_.reduce((a, i) => a + i.m * i.z, 0) / mass, margin: (D.np - cg) / D.wing.mac * 100, printed: g, grams, hours: (grams.W / dens.W + grams.P / dens.P) * 1000 / D.p.flow / 3600 * 1.15, cost: g / 1000 * D.p.kg };
}

export function shopping(D, parts) {
  const p = D.p, r = [], add = (qty, item, detail, g) => r.push({ qty, item, detail, g }), s = D.spar, f = v => v.toFixed(0);
  if (D.wing.h) { if (s.straight) add(1, 'Carbon tube, wing spar', `${s.OD} x ${s.ID} mm, ${f(2 * s.end)} mm long`); else { add(1, 'Carbon tube, centre spar', `${s.OD} x ${s.ID} mm, ${f(2 * s.inEnd)} mm long`); if (s.end > s.outA + 15) add(2, 'Carbon tube, outer spar', `${s.OD} x ${s.ID} mm, ${f(s.end - s.outA)} mm long`); } }
  if (p.cfg === 'boom') add(1, 'Carbon tube, tail boom', `${p.bmOD} x ${p.bmID} mm, ${f(D.tail.boomB - D.tail.boomA)} mm long`);
  add(1, 'Carbon or steel rod, alignment pins', `${p.pinD} mm, about 1 m, cut into 22 mm lengths`);
  if (p.hinge === 'pin') add(1, 'Straight music wire, hinge pins', `${p.wireD} mm, about ${(p.span * 1.2 / 1000).toFixed(1)} m`);
  add(D.boltX.length, 'Nylon wing bolt', `M${p.boltD}`); add(D.boltX.length, 'Threaded insert', `M${p.boltD}, for a ${p.insD} mm hole`); if (D.pod.hx1 > D.pod.hx0 + 10) add(1, 'Hatch screw', 'M2 self tapping, 8 mm');
  add(1, 'Pushrod wire and horns', '1 mm wire, one run per servo'); if (p.fcL && p.fcHx) add(4, 'Flight controller screws', `M${p.fcD}, with soft washers`);
  for (const i of D.M) if (['Electronics', 'Power'].includes(i.group)) add(1, i.name, `${i.m.toFixed(0)} g`, i.m);
  return r;
}
const q_ = s => `"${String(s).replace(/"/g, '""')}"`;
export function bom(D, parts) {
  const p = D.p, L = [['Type', 'Qty', 'Item', 'Detail', 'Material', 'Grams each', 'Print size mm']];
  for (const q of parts) L.push(['Printed', q.qty, q.name, q.bodies > 1 ? 'moving hinge, prints as one' : '', MATERIALS[q.mat === 'W' ? p.matW : p.matP][0], partMass(q, p).toFixed(1), q.size.map(v => v.toFixed(0)).join(' x ')]);
  for (const s of shopping(D, parts)) L.push(['Buy', s.qty, s.item, s.detail, '', s.g?.toFixed(1) ?? '', '']);
  return L.map(r => r.map(q_).join(',')).join('\n');
}
export function guide(D, parts, R, pl, checks) {
  const p = D.p, A = D.aero, f = (v, n = 0) => v.toFixed(n), tl = !D.tail, out = [];
  out.push(`# ${p.name}\n`, `${CONFIGS.find(c => c[0] === p.cfg)[1]}, ${p.span} mm span, ${f(D.wing.S / 1e4, 1)} dm2 wing area.\n`, '## Key numbers\n',
    `- Flying weight: ${f(R.mass)} g, of which ${f(R.printed)} g is printed`, `- Balance point: **${f(D.cg - D.xw)} mm behind the wing root leading edge** (${f(D.cg)} mm from the nose)`, `- Neutral point: ${f(D.np)} mm from the nose, target static margin ${p.sm} %`,
    `- Wing incidence ${f(A.iw, 1)} deg${tl ? `, elevon trim for level flight ${A.trimText}` : `, tail incidence ${f(A.it, 1)} deg. Both are built into the parts`}`, `- Predicted stall ${f(A.vs, 1)} m/s, best glide ${f(A.best.ld, 1)} to 1 at ${f(A.best.v, 1)} m/s`, `- Print time about ${f(R.hours)} h, filament about ${f(R.grams.W)} g ${MATERIALS[p.matW][0]} and ${f(R.grams.P)} g ${MATERIALS[p.matP][0]}\n`,
    '## Printing\n', `1. Open the files in \`plates\`. Every part already stands the right way up, on ${pl.length} plates for a ${p.bedX} x ${p.bedY} x ${p.bedZ} mm printer.`,
    `2. Wing and tail: ${p.per} perimeter${p.per > 1 ? 's' : ''}, ${p.build === 'hollow' ? '0 % infill, the ribs are modelled' : p.inf + ' % infill, gyroid'}, no supports, 5 mm brim.`, `3. Fuselage parts: 3 perimeters, ${p.infP} % infill, supports only where the slicer shows long overhangs.`,
    ...(p.hinge === 'pip' ? ['4. Print one short control surface first. Print in place hinges depend on a well tuned machine. Work the surface free by hand, gently, and raise the hinge clearance by 0.05 mm if it stays stuck.'] : []),
    '\n## Assembly\n', '1. Dry fit everything before any glue. Ream the spar holes by hand if a tube is tight.', `2. Glue the alignment pins and wing panels, then slide in the spar${D.joint ? ' and the two printed joiners. The joiners set the dihedral' : ''}.`, '3. Press the threaded inserts into the fuselage bosses with a soldering iron.', '4. Join the fuselage sections over their glue sleeves.', ...(p.cfg === 'boom' ? ['5. Glue the boom into the pod, then the tail mount onto the boom. Sight the tail level with the wing before the glue sets.'] : []), '6. Fit servos, linkages and electronics, centre every servo, then set the throws.',
    '\n## Before the first flight\n', `- Balance the finished aircraft at ${f(D.cg - D.xw)} mm behind the root leading edge. Trust this over any calculated weight.`, `- Start with ${f(p.defl * .5)} deg of throw and 30 % expo.`, '- Pull on both wing tips and check the spar and joiners.', '- Check every surface moves the correct way, and that the motor is safe without a propeller first.', '- Test glide over soft ground, and follow your local flying rules.');
  if (checks.length) out.push('\n## Warnings from the design check\n', ...checks.map(c => `- ${c.text} ${c.fix || ''}`));
  out.push('\nAll performance figures are estimates. This design has not been flown.\n'); return out.join('\n');
}
