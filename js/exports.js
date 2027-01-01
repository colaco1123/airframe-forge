// Files made from finished parts: STL, 3MF plates, parts list and build guide. No kernel needed here.
import { M } from './matrix.js';
import { MATERIALS, CONFIGS, LIB } from './schema.js';
import { printMass, foamMass } from './design.js';
import { panels, path, minutes } from './foam.js';
import { PLY } from './sheet.js';

const enc = new TextEncoder();
export const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'aircraft';
export const partMass = (q, p) => q.mat === 'S' ? q.vol * p.shRho * 1e-6 : q.mat === 'Y' ? q.vol * PLY * 1e-6 : q.mat === 'F' ? foamMass(q.vol, q.area, p) : q.mat === 'W' ? printMass(q.vol, q.area, MATERIALS[p.matW][1], p.line, p.per, p.inf) : printMass(q.vol, q.area, MATERIALS[p.matP][1], p.line, max(p.per, 3), p.infP);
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
  const M_ = D.M.filter(i => i.group !== 'Printed').map(i => ({ ...i })); let vol = 0, grams = { W: 0, P: 0, F: 0, S: 0, Y: 0 };
  for (const q of parts) { const m = partMass(q, D.p) * q.qty; vol += q.vol * q.qty; grams[q.mat] += m; M_.push({ name: q.name, m, x: q.c[0], z: q.c[2], group: q.mat === 'F' || q.mat === 'S' ? 'Foam' : q.mat === 'Y' ? 'Plywood' : 'Printed' }); }
  const mass = M_.reduce((a, i) => a + i.m, 0), cg = M_.reduce((a, i) => a + i.m * i.x, 0) / mass, g = grams.W + grams.P;
  const dens = { W: MATERIALS[D.p.matW][1], P: MATERIALS[D.p.matP][1] };
  return { M: M_, mass, cg, cgz: M_.reduce((a, i) => a + i.m * i.z, 0) / mass, margin: (D.np - cg) / D.wing.mac * 100, printed: g, foam: grams.F + grams.S, grams, hours: (grams.W / dens.W + grams.P / dens.P) * 1000 / D.p.flow / 3600 * 1.15, cost: g / 1000 * D.p.kg };
}

export function shopping(D, parts) {
  const p = D.p, r = [], add = (qty, item, detail, g) => r.push({ qty, item, detail, g }), s = D.spar, f = v => v.toFixed(0);
  if (D.wing.h) { if (s.straight) add(1, 'Carbon tube, wing spar', `${s.OD} x ${s.ID} mm, ${f(2 * s.end)} mm long`); else { add(1, 'Carbon tube, centre spar', `${s.OD} x ${s.ID} mm, ${f(2 * s.inEnd)} mm long`); if (s.end > s.outA + 15) add(2, 'Carbon tube, outer spar', `${s.OD} x ${s.ID} mm, ${f(s.end - s.outA)} mm long`); } }
  if (p.cfg === 'boom') add(1, 'Carbon tube, tail boom', `${p.bmOD} x ${p.bmID} mm, ${f(D.tail.boomB - D.tail.boomA)} mm long`);
  if (D.fw) {
    const qs = panels(D), name = LIB.foam[p.foamSel]?.[0].split(',')[0] || 'Foam', up = v => Math.ceil(v / 5) * 5;
    for (const q of qs) { const b = path(D, q).block; add(q.pair ? 2 : 1, `${name} blank, ${q.name.toLowerCase()}`, `${up(b[0])} x ${up(b[1])} x ${p.blkT} mm, ${p.foamRho} kg/m³`); }
    if (p.covG) add(1, `Covering, ${(LIB.cover[p.covSel]?.[0] || 'your choice').toLowerCase()}`, `${(D.wing.S * 2.2 * (D.ft ? 1.25 : 1) / 1e6).toFixed(2)} m² with waste, ${p.covG} g/m²`); add(1, 'Foam safe glue', 'Contact glue or epoxy for EPP. Test any spray or CA on a scrap of EPS or XPS first, many melt it');
  }
  if (D.sh) {
    for (const [mat, n, d] of [['S', LIB.sheet[p.shSel]?.[0] || 'Foam sheet', `${p.shL} x ${p.shW} x ${p.shT} mm`], ['Y', 'Birch plywood', `${p.plyL} x ${p.plyW} x ${p.plyT} mm`]]) { const k = D.sheets.filter(s => s.mat === mat).length; if (k) add(k, n, d); }
    add(1, 'Foam safe glue', 'Foam safe CA, epoxy or hot glue at low heat. Test on a scrap first'); add(1, 'Clear tape', 'For hinges, folds and the leading edge'); if (D.bands) { add(2, 'Wooden or carbon dowel, 4 mm', `${Math.ceil(D.pod.W + 30)} mm long, for the wing bands`); add(6, 'Rubber bands', 'Size 64 or similar. Use fresh ones'); } if (D.pod.hx1 > D.pod.hx0 + 10) add(4, 'Small magnets or tape', 'To hold the hatch'); if (p.cfg === 'boom') add(4, 'Cable ties', '3 mm wide, for the tail plate');
  } else if (!D.fw || D.tail) add(1, 'Carbon or steel rod, alignment pins', `${p.pinD} mm, about 1 m, cut into 22 mm lengths`);
  if (p.hinge === 'pin' && !D.sh && (!D.fw || (D.tail && !D.ft))) add(1, 'Straight music wire, hinge pins', `${p.wireD} mm, about ${(p.span * 1.2 / 1000).toFixed(1)} m`);
  if (!D.sh) add(D.boltX.length, 'Nylon wing bolt', `M${p.boltD}`); if (!D.sh) add(D.boltX.length, 'Threaded insert', `M${p.boltD}, for a ${p.insD} mm hole`); if (!D.sh && D.pod.hx1 > D.pod.hx0 + 10) add(1, 'Hatch screw', 'M2 self tapping, 8 mm');
  add(1, 'Pushrod wire and horns', '1 mm wire, one run per servo'); if (p.fcL && p.fcHx) add(4, 'Flight controller screws', `M${p.fcD}, with soft washers`);
  for (const i of D.M) if (['Electronics', 'Power'].includes(i.group)) add(1, i.name, `${i.m.toFixed(0)} g`, i.m);
  return r;
}
const q_ = s => `"${String(s).replace(/"/g, '""')}"`;
export function bom(D, parts) {
  const p = D.p, L = [['Type', 'Qty', 'Item', 'Detail', 'Material', 'Grams each', 'Print size mm']];
  for (const q of parts) L.push(q.mat === 'S' || q.mat === 'Y' ? [q.mat === 'S' ? 'Foam sheet' : 'Plywood', q.qty, q.name, 'flat part, see the DXF', q.mat === 'S' ? `${p.shT} mm sheet` : `${p.plyT} mm plywood`, partMass(q, p).toFixed(1), q.size.map(v => v.toFixed(0)).join(' x ')] : q.mat === 'F' ? ['Foam', q.qty, q.name, 'cut with a hot wire, weight includes covering', LIB.foam[p.foamSel]?.[0] || `Foam, ${p.foamRho} kg/m³`, partMass(q, p).toFixed(1), q.size.map(v => v.toFixed(0)).join(' x ')] : ['Printed', q.qty, q.name, q.bodies > 1 ? 'moving hinge, prints as one' : '', MATERIALS[q.mat === 'W' ? p.matW : p.matP][0], partMass(q, p).toFixed(1), q.size.map(v => v.toFixed(0)).join(' x ')]);
  for (const s of shopping(D, parts)) L.push(['Buy', s.qty, s.item, s.detail, '', s.g?.toFixed(1) ?? '', '']);
  return L.map(r => r.map(q_).join(',')).join('\n');
}
function sheetGuide(D, f, tl, A) {
  const p = D.p, n = m => D.sheets.filter(s => s.mat === m).length, L = [], go = t => L.push(`${L.length + 1}. ${t}`), J = D.joint, s = D.spar, bend = v => `${f(v, 1)} degrees`, ct = tl ? 0 : D.tail.h.hf * D.tail.h.cr, pack = ct * Math.sin(Math.abs(D.tail?.it || 0));
  go(`Cut ${n('S')} foam sheet${n('S') > 1 ? 's' : ''} of ${p.shT} mm${n('Y') ? ` and ${n('Y')} plywood sheet${n('Y') > 1 ? 's' : ''} of ${p.plyT} mm` : ''} from the files in \`sheets\`. Red lines (layer CUT) go right through. Blue lines (layer FOLD) are scored half way or pressed in with a ruler. Green lines (layer MARK) only show where things go.`);
  go('No machine? Print `print-at-home-a4.pdf` at 100 %, check that the frame on a page measures right, tape the pages together, stick them lightly to the foam and cut with a new blade against a steel ruler. Cut in several light passes.');
  go('Laser cutting: ask the maker first whether the foam is safe to cut. Never cut PVC foam, it gives off chlorine, and never leave a laser alone with foam.');
  go(`Fuselage: score the sides, top and bottom at the fold lines and tape the outside of each fold. Glue the equipment tray to the bottom first, then the formers, then both sides. The top goes between the sides.${D.under ? ' It is left open under the wing, so you can reach the battery with the wing off.' : ''}`); if (D.pod.cuts.length) go('Long fuselage pieces are split. Butt them together with a side joint plate inside.');
  if (D.pod.mNose || D.pod.mRear) go(`Glue the plywood motor mount over the ${D.pod.mNose ? 'nose' : 'tail'} end with epoxy.`); if (D.pod.twin) go('Wing motors: glue each plywood motor plate to its two cheeks with epoxy, then glue the cheeks to the top of the wing and tape over them.'); if (p.cfg === 'boom') go('Slide the carbon boom through the three plywood formers, glue it, then tie and glue the tail plate on top of its rear end.');
  if (p.depW === 'fold') go(`Wing: glue the web${D.flat.some(q => /rib/.test(q.name)) ? ' and ribs' : ''} to the bottom sheet, glue the carbon tube tight behind the web, then score the top sheet along the fold, tape the fold and wrap it over. Glue the front edge first, let it set, then pull the top down to the bottom sheet. Sand the front edge round.`);
  else go(`Wing: glue the carbon tube into its slot${p.depW === 'flat' ? ' and cover both sides of the slot with tape' : ', then glue the stepped sheets on with the front edges level'}. Sand only the front edge round${p.depW === 'flat' ? '' : ', and leave the step square because it is what makes this wing work'}.`);
  if (J) go(`At the panel break, glue the plywood braces in on both sides of the tube${D.wing.delta > .001 ? `. Sand the joining edges to ${bend(D.wing.delta * 90 / Math.PI)} each so the tips rise ${p.dih} degrees` : ''}. Add glass tape over the joint.`);
  if (D.cs || !tl) go(`Control surfaces: slant the front edge of each one by 45 degrees on the underside, then hinge it along the top with tape. Leave ${f(.4, 1)} mm free.`);
  if (!tl) go(`Tail: glue the stabiliser on flat and square to the wing, and stand the fin on its centre line.${pack > .6 ? ` Pack its ${D.tail.it > 0 ? 'front' : 'rear'} edge up by ${f(pack, 1)} mm to get the ${f(A.it, 1)} degrees it needs.` : ''}`); else if (p.tf) go('Glue the tip fins on, with the marked line level with the underside of the wing.');
  go(D.bands ? 'Push the dowels through the holes in the sides and glue them. Hold the wing in its seat with at least four rubber bands, two of them crossed.' : 'Glue the wing into its seat in the fuselage.'); go('Fit servos, linkages and electronics, centre every servo, then set the throws.');
  return [`- Wing incidence ${f(A.iw, 1)} deg, cut into the sides${tl ? `. Elevon trim for level flight ${A.trimText}` : ''}`, `- Predicted stall ${f(A.vs, 1)} m/s, best glide ${f(A.best.ld, 1)} to 1 at ${f(A.best.v, 1)} m/s. Flat sheet wings vary more than smooth ones, so treat these as rough`, `- Carbon tube ${s.OD} x ${s.ID} mm`, '\n## Cutting and building\n', ...L];
}
function foamSteps(D, f) {
  const p = D.p, qs = panels(D), J = D.joint, s = D.servo, cs = D.cs, n = qs.reduce((a, q) => a + (q.pair ? 2 : 1), 0), L = ['\n## Cutting the foam\n'], go = t => L.push(`${L.length}. ${t}`);
  const bevel = D.wing.delta > .001 ? D.wing.delta * 90 / Math.PI : 0;
  go(`Cut ${n} blanks to the sizes in the parts list. Keep the grain or skin of the foam running along the span, and weigh one blank to confirm the density.`);
  if (p.cutM === 'cnc') go(`Load a file from \`foam/gcode\`. Read the notes at its top: where the blank sits, where the wire is zeroed and how far the towers travel. Tower spacing must really be ${p.twD} mm, or every taper comes out wrong. Files ending in l are the left half.`);
  else go('Make the templates in `foam/templates`: print the STL files, or glue the SVG at 100 % on 3 mm plywood. Pin one on each end of the blank, level with each other. Two people call out the numbers from 10 to 0 over the top, then 0 to 10 underneath, so both ends of the wire pass the same number together.');
  go(`Cut a scrap first, measure it, and change the melt allowance (now ${p.kerf} mm) until the thickness is right. Use the lowest heat that still cuts, because a hot wire makes fine hairs, not smoke. Work with strong ventilation: melting foam gives off harmful fumes. Never cut PVC or unknown foam.`);
  go(`Total cutting time is about ${f(qs.reduce((a, q) => a + minutes(D, q) * (q.pair ? 2 : 1), 0))} minutes at ${p.cutF} mm/min. Keep the offcuts: they are perfect cradles for gluing and covering.`);
  if (bevel) go(`Sand the faces that meet at the panel break to ${f(bevel, 1)} degrees each, so the outer panels rise ${p.dih} degrees.`);
  go(`${p.slot === 'wire' ? 'The spar slot is already cut' : `Cut the spar slot with a knife and a straight edge, ${f(D.spar.OD + p.fit, 1)} mm wide, up from the underside`}. Glue the carbon tube at the top of the slot, then close the slot with a strip of foam.`);
  if (J) go(`Cut a pocket ${f(J.L + 1)} mm long and ${f(J.w)} mm wide on both sides of the panel break, from the underside, and glue in the printed joiner. Both tubes slide into it.`);
  go('Glue the two wing halves together at the centre, straight on a flat table, then glue the printed sleeves into the bolt holes. The sleeves stop the bolts from crushing the foam.');
  if (s) go(`Cut a pocket for each wing servo ${f(s.s)} mm out from the centre line, ${f(s.x0 - D.wing.P.xle(s.s))} mm behind the leading edge, and press a 4 mm groove along the underside for the lead.`);
  if (cs) go(`Cut the ${D.tail ? 'ailerons' : 'elevons'} free from ${f(cs.a)} to ${f(cs.b)} mm out, at ${f(cs.hf * 100)} % of the chord. Bevel the lower edge ${p.defl} degrees and hinge them along the top with tape or the covering itself.`);
  if (D.pod.twin) go('Slip the printed motor pods over the leading edge and glue them with epoxy.'); if (D.ft) go('Glue the foam tail onto its printed mounts with the alignment pins, and tape or glue a 3 mm carbon strip along each tail panel.');
  if (!D.tail && p.tf) go('Epoxy the printed tip fins onto the wing tips.'); go(p.covG ? 'Cover the wing, underside first, and keep it flat on its offcuts while it cools or cures.' : 'Bare foam dents easily. Put at least a strip of tape on the leading edge.');
  return L;
}
export function guide(D, parts, R, pl, checks) {
  const p = D.p, A = D.aero, f = (v, n = 0) => v.toFixed(n), tl = !D.tail, out = [];
  out.push(`# ${p.name}\n`, `${CONFIGS.find(c => c[0] === p.cfg)[1]}, ${p.span} mm span, ${f(D.wing.S / 1e4, 1)} dm2 wing area.\n`, '## Key numbers\n',
    `- Flying weight: ${f(R.mass)} g, of which ${f(R.printed)} g is printed${D.fw ? ` and ${f(R.foam)} g is covered foam` : ''}`.replace(D.sh ? /of which.*/ : /$^/, `of which ${f(R.foam)} g is foam sheet`), `- Balance point: **${f(D.cg - D.xw)} mm behind the wing root leading edge** (${f(D.cg)} mm from the nose)`, `- Neutral point: ${f(D.np)} mm from the nose, target static margin ${p.sm} %`,
    ...(D.sh ? sheetGuide(D, f, tl, A) : [`- Wing incidence ${f(A.iw, 1)} deg${tl ? `, elevon trim for level flight ${A.trimText}` : `, tail incidence ${f(A.it, 1)} deg. Both are built into the parts`}`, `- Predicted stall ${f(A.vs, 1)} m/s, best glide ${f(A.best.ld, 1)} to 1 at ${f(A.best.v, 1)} m/s`, `- Print time about ${f(R.hours)} h, filament about ${R.grams.W ? `${f(R.grams.W)} g ${MATERIALS[p.matW][0]} and ` : ''}${f(R.grams.P)} g ${MATERIALS[p.matP][0]}\n`,
    '## Printing\n', `1. Open the files in \`plates\`. Every part already stands the right way up, on ${pl.length} plates for a ${p.bedX} x ${p.bedY} x ${p.bedZ} mm printer.`,
    D.fw && !R.grams.W ? '2. The wing and tail are foam, so only fuselage parts and mounts are printed.' : `2. ${D.fw ? D.tail ? 'Tail' : 'Tip fins' : 'Wing and tail'}: ${p.per} perimeter${p.per > 1 ? 's' : ''}, ${p.build === 'hollow' && !D.fw ? '0 % infill, the ribs are modelled' : p.inf + ' % infill, gyroid'}, no supports, 5 mm brim.`, `3. Fuselage parts: 3 perimeters, ${p.infP} % infill, supports only where the slicer shows long overhangs.`,
    ...(p.hinge === 'pip' && (!D.fw || (D.tail && !D.ft)) ? ['4. Print one short control surface first. Print in place hinges depend on a well tuned machine. Work the surface free by hand, gently, and raise the hinge clearance by 0.05 mm if it stays stuck.'] : []),
    ...(D.fw ? foamSteps(D, f) : []),
    '\n## Assembly\n', '1. Dry fit everything before any glue. Ream the spar holes by hand if a tube is tight.', D.fw ? '2. Build the foam wing as described above.' : `2. Glue the alignment pins and wing panels, then slide in the spar${D.joint ? ' and the two printed joiners. The joiners set the dihedral' : ''}.`, '3. Press the threaded inserts into the fuselage bosses with a soldering iron.', '4. Join the fuselage sections over their glue sleeves.', ...(p.cfg === 'boom' ? ['5. Glue the boom into the pod, then the tail mount onto the boom. Sight the tail level with the wing before the glue sets.'] : []), '6. Fit servos, linkages and electronics, centre every servo, then set the throws.']),
    '\n## Before the first flight\n', `- Balance the finished aircraft at ${f(D.cg - D.xw)} mm behind the root leading edge. Trust this over any calculated weight.`, `- Start with ${f(p.defl * .5)} deg of throw and 30 % expo.`, '- Pull on both wing tips and check the spar and joiners.', '- Check every surface moves the correct way, and that the motor is safe without a propeller first.', '- Test glide over soft ground, and follow your local flying rules.');
  if (checks.length) out.push('\n## Warnings from the design check\n', ...checks.map(c => `- ${c.text} ${c.fix || ''}`));
  out.push('\nAll performance figures are estimates. This design has not been flown.\n'); return out.join('\n');
}
