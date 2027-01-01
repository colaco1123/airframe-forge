// The page: asks for the numbers, keeps the design live, runs the CAD workers and hands over the files.
import { STEPS, FIELDS, DEFAULTS, PRESETS, LIB, CONFIGS, applyPart } from './schema.js';
import { design, getFoil } from './design.js';
import { parseDat, props } from './airfoil.js';
import { preview, innards } from './preview.js';
import { View } from './view.js';
import { stl, plates, threeMF, measure, shopping, bom, guide, partMass, slug } from './exports.js';
import { save, inClaude } from './files.js';
import { panels, path, minutes, cutFiles } from './foam.js';
import { sheetFiles, sheetPaths, sheetDxf, partDxf } from './sheet.js';
import { TIPS, CHOICES, CFGTIPS, UI } from './tips.js';

const $ = id => document.getElementById(id), KEY = 'airframe-forge';
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k in e && k !== 'list' ? e[k] = v : e.setAttribute(k, v); e.append(...kids.filter(k => k != null)); return e; };
const svg = (d, box) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', box); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); s.append(p); return s; };
const toast = (t, ms = 5000) => { $('toast').textContent = t; $('toast').classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').classList.remove('on'), ms); };

// ---- Descriptions: hover with a mouse, Tab to a field, or tap its question mark
const tips = new WeakMap(), describe = (e, text, list) => { if (text) { tips.set(e, { text, list }); e.dataset.tip = ''; } return e; };
let tipFor = null, tipTimer, tabbed = false;
function showTip(e) {
  const t = tips.get(e), b = $('tip'); if (!t) return; tipFor = e; const list = t.list?.() || [];
  b.replaceChildren(el('p', {}, t.text), ...(list.length ? [el('dl', {}, ...list.flatMap(([k, v, on]) => [el('dt', { className: on ? 'on' : '' }, k), el('dd', {}, v)]))] : [])); b.hidden = false;
  const r = e.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight, side = r.right + 12 + w < innerWidth && e.closest('#fields') && !matchMedia('(max-width: 860px)').matches, low = r.bottom + 8 + h > innerHeight;
  b.style.left = `${side ? $('fields').getBoundingClientRect().right + 8 : Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`; b.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, side ? r.top : low ? r.top - h - 8 : r.bottom + 8))}px`;
}
function hideTip() { clearTimeout(tipTimer); tipFor = null; $('tip').hidden = true; }
function wireTips() {
  const at = t => t instanceof Element ? t.closest('[data-tip]') : null;
  document.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse') return; if ($('tip').contains(e.target)) return clearTimeout(tipTimer); const t = at(e.target); clearTimeout(tipTimer); if (t === tipFor && t) return; tipTimer = setTimeout(() => t ? showTip(t) : hideTip(), t ? (tipFor ? 80 : 300) : 150); });
  document.addEventListener('keydown', e => { tabbed = e.key === 'Tab'; if (e.key === 'Escape') hideTip(); }); document.addEventListener('pointerdown', e => { tabbed = false; if (!$('tip').contains(e.target) && !e.target.closest?.('.q')) hideTip(); });
  document.addEventListener('focusin', e => { if (!tabbed) return; const t = at(e.target); t ? showTip(t) : hideTip(); }); document.addEventListener('scroll', e => { if (e.target !== $('tip')) hideTip(); }, true);
}
const choices = f => () => f.type === 'sel' ? f.opts.map(([v, t]) => [t, CHOICES[f.k]?.[v] || '', S.p[f.k] === v]) : [];
const mark = (wrap, text) => el('button', { type: 'button', className: 'q', tabIndex: -1, 'aria-label': `What is ${text.toLowerCase()}?`, onclick: () => tipFor === wrap && !$('tip').hidden && !matchMedia('(hover: hover)').matches ? hideTip() : (clearTimeout(tipTimer), showTip(wrap)) }, '?');
function label(f, id, wrap) { // a field's name with its question mark, and the same words for screen readers
  const q = mark(wrap, f.label);
  describe(wrap, TIPS[f.k], choices(f)); return [el('label', { htmlFor: id }, f.label), q];
}
const PF = FIELDS.filter(f => f.type === 'part');

// ---- State
const fresh = () => ({ p: { ...DEFAULTS, ...PRESETS.mini[1], name: 'My aircraft' }, step: 0, foils: {}, mine: {}, tab: 'checks', corr: null });
let S = fresh(), D = null, lib = {}, view, built = null, busy = null, errs = {};
function accept(o) { // take in a saved design, keeping only values this version understands
  if (!o || typeof o.p !== 'object') throw Error('That file is not an Airframe Forge design.');
  const s = fresh(); s.p = { ...DEFAULTS };
  for (const f of FIELDS) { const v = o.p[f.k]; if (v === undefined) continue; if (f.type === 'num' && Number.isFinite(v)) s.p[f.k] = Math.min(f.max, Math.max(f.min, v)); else if (f.type === 'bool') s.p[f.k] = !!v; else if ((f.type === 'sel' && f.opts.some(q => q[0] === v)) || (f.type === 'cfg' && CONFIGS.some(q => q[0] === v)) || ((f.type === 'part' || f.type === 'foil') && typeof v === 'string')) s.p[f.k] = v; }
  s.p.name = String(o.p.name || 'My aircraft').slice(0, 60);
  for (const [k, f] of Object.entries(o.foils || {})) if (f?.yu?.length === 41 && f?.yl?.length === 41 && [...f.yu, ...f.yl].every(Number.isFinite)) s.foils[k] = { name: k, yu: f.yu, yl: f.yl };
  for (const [l, m] of Object.entries(o.mine || {})) if (LIB[l] && m && typeof m === 'object') { s.mine[l] = {}; for (const [n, v] of Object.entries(m)) if (v && typeof v === 'object') s.mine[l][n] = Object.fromEntries(Object.entries(v).filter(([, x]) => Number.isFinite(x))); }
  if (Number.isInteger(o.step)) s.step = Math.min(STEPS.length - 1, Math.max(0, o.step)); return s;
}
const pack = () => ({ app: 'airframe-forge', version: 1, p: S.p, foils: S.foils, mine: S.mine, step: S.step });
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(pack())); } catch { /* private mode */ } };

// ---- Live design
let timer;
function changed(fast) { S.corr = null; stale(); keep(); clearTimeout(timer); timer = setTimeout(refresh, fast ? 0 : 70); }
function refresh() {
  try { D = design(S.p, lib, S.foils, S.corr); } catch (e) { console.error(e); $('viewnote').textContent = 'These numbers do not make a workable shape. Undo the last change.'; $('build').disabled = true; return; }
  $('build').disabled = !!busy; const mk = `${D.fw}${D.sh}`; if (mk !== refresh.mk) { refresh.mk = mk; tabs(); } sync(); if (!built) { view?.preview(preview(D)); view?.innards(innards(D), D); } metrics(); panel(); note();
}
function stale() { if (!built) return; built = null; $('downloads').hidden = true; $('sliders').hidden = true; if (view) { view.boom = 0; setMode('air'); } document.querySelector('[data-mode=plates]').disabled = true; if (S.tab === 'parts') S.tab = 'checks'; tabs(); }
function note() { $('viewnote').textContent = !view ? 'This browser cannot show 3D, but the files still work.' : view.mode === 'plates' ? `${built.pl.length} print plates` : view.xray ? 'Red ball: balance point. Blue ball: neutral point.' : built ? 'Finished CAD. Drag to turn, pinch or scroll to zoom.' : 'Live preview. Generate CAD for the real parts.'; }

function metrics() {
  const A = D.aero, R = built?.R, mass = R?.mass ?? D.mass, cg = R?.cg ?? D.cg, mg = R?.margin ?? D.margin, f = (v, n = 0) => v.toFixed(n);
  const rows = [['Weight', f(mass), 'g'], ['CG behind LE', f(cg - D.xw), 'mm'], ['Static margin', f(mg, 1), '%'], ['Stall', f(A.vs, 1), 'm/s'], ['Best glide', f(A.best.ld, 1), `at ${f(A.best.v, 1)} m/s`, 1], ['Wing loading', f(mass / (D.wing.S / 1e4)), 'g/dm²', 1], ['CG from nose', f(cg), 'mm', 1], A.twr ? ['Thrust to weight', f(A.twr, 2), '', 1] : ['Min sink', f(A.msk.sink, 2), 'm/s', 1], ...(A.twr ? [['Cruise time', f(Math.min(999, A.tCruise)), 'min', 1]] : [])];
  $('metrics').replaceChildren(...rows.map(([a, b, c, m]) => describe(el('div', { className: m ? 'more' : '' }, el('dt', {}, a), el('dd', {}, b + ' ', el('small', {}, c))), UI[a])));
}

// ---- Result tabs
const TABS = () => [['checks', 'Checks'], ['weight', 'Weights'], ['flight', 'Flight numbers'], ['shop', 'Shopping list'], ...(D?.fw ? [['foam', 'Foam cutting']] : []), ...(D?.sh ? [['sheets', 'Sheets and DXF']] : []), ...(built ? [['parts', D?.fw || D?.sh ? 'Finished parts' : 'Printed parts']] : [])];
function tabs() { if (!TABS().some(t => t[0] === S.tab)) S.tab = 'checks'; $('tabs').replaceChildren(...TABS().map(([k, t]) => describe(el('button', { type: 'button', role: 'tab', id: 'tab-' + k, 'aria-selected': String(S.tab === k), tabIndex: S.tab === k ? 0 : -1, onclick: () => { S.tab = k; tabs(); panel(); $('tab-' + k).focus(); }, onkeydown: e => { const L = TABS().map(t => t[0]), d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { S.tab = L[(L.indexOf(k) + d + L.length) % L.length]; tabs(); panel(); $('tab-' + S.tab).focus(); } } }, t), UI[k]))); $('panel').setAttribute('aria-labelledby', 'tab-' + S.tab); }
const table = (head, rows, foot) => el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ...head.map(([h, n]) => el('th', { className: n ? 'num' : '', scope: 'col' }, h)))), el('tbody', {}, ...rows.map(r => el('tr', {}, ...r.map((c, i) => el('td', { className: head[i][1] ? 'num' : '' }, c))))), foot ? el('tfoot', {}, el('tr', {}, ...foot.map((c, i) => el('td', { className: head[i][1] ? 'num' : '' }, c)))) : null));
function checks() {
  const c = [...D.checks]; if (built) { const { R, warn } = built; for (const w of warn) c.unshift({ lvl: 'bad', text: `Part not built. ${w}`, fix: 'Change a nearby dimension slightly and generate again.' }); if (!D.sh && built.pl.some(q => !q.fits)) c.unshift({ lvl: 'bad', text: 'At least one part is bigger than the bed.', fix: 'Look at the print plates.' }); if (Math.abs(R.margin - S.p.sm) > 1.2) c.unshift({ lvl: 'warn', text: `The finished solids put the static margin at ${R.margin.toFixed(1)} %, not the ${S.p.sm} % you asked for.`, fix: 'Use "Rebalance and rebuild" to move the wing for the real weights.' }); }
  return built ? c.filter((q, i) => q.lvl !== 'ok' || c.length === 1) : c;
}
function panel() {
  const P = $('panel'), f = (v, n = 0) => Number(v).toFixed(n), A = D.aero;
  if (S.tab === 'checks') P.replaceChildren(el('ul', { className: 'checks' }, ...checks().map(c => el('li', { className: c.lvl }, el('b', {}, { bad: 'Problem', warn: 'Check', ok: 'Good' }[c.lvl]), el('span', {}, c.text, c.fix ? el('span', {}, ' ' + c.fix) : null)))));
  if (S.tab === 'weight') { const R = built?.R, M = R ? R.M : D.M, m = R?.mass ?? D.mass; P.replaceChildren(el('p', { className: 'hint' }, D.sh ? built ? 'Foam and plywood weights come from the finished solids.' : 'Foam and plywood weights are estimated now, and replaced by measured solids once you generate the CAD.' : built ? 'Printed weights come from the finished solids and your slicer settings.' : 'Printed weights are estimated now, and replaced by measured solids once you generate the CAD.'), table([['Item'], ['Grams', 1], ['From nose, mm', 1]], [...M].sort((a, b) => b.m - a.m).map(i => [i.name, f(i.m, 1), f(i.x)]), ['Total', f(m, 1), f(R?.cg ?? D.cg)])); }
  if (S.tab === 'flight') { const r = [['Stall', A.vs, A.clmax], ['Lowest sink', A.msk.v, A.msk.cl, A.msk.ld, A.msk.sink], ['Best glide', A.best.v, A.best.cl, A.best.ld, A.best.sink], ['Trimmed cruise', A.vC, A.clC]]; const T = D.tail;
    P.replaceChildren(table([['Condition'], ['Speed, m/s', 1], ['Lift coefficient', 1], ['Glide ratio', 1], ['Sink, m/s', 1]], r.map(([a, v, cl, ld, s]) => [a, f(v, 1), f(cl, 2), ld ? f(ld, 1) : '', s ? f(s, 2) : ''])), table([['Geometry'], ['', 1]], [['Wing area', `${f(D.wing.S / 1e4, 1)} dm²`], ['Mean chord', `${f(D.wing.mac)} mm`], ['Aspect ratio', f(D.wing.AR, 1)], ['Neutral point from nose', `${f(D.np)} mm`], ['Wing incidence', `${f(A.iw, 1)} deg`], ...(T ? [['Tail incidence', `${f(A.it, 1)} deg`], ['Horizontal tail volume', f(T.Vh, 2)], ['Vertical tail volume', f(T.Vv, 3)]] : [['Elevon trim at cruise', A.trimText]]), ['Spar', `${D.spar.OD} x ${D.spar.ID} mm, safety factor ${f(D.spar.SF, 1)}`], ...(D.joint ? [['Wing joiner safety factor', f(D.joint.sf, 1)]] : []), ['Reynolds number', `${Math.round(A.Re / 1000)}k`]]), el('p', { className: 'hint' }, D.sh ? 'Flat sheet wings have folds and steps that no quick method predicts well. These figures come from the nearest smooth airfoil with extra drag, so treat them as rough.' : 'Airfoil drag comes from NeuralFoil. Treat every figure as an estimate, printed surfaces are rougher than the model.')); }
  if (S.tab === 'shop') P.replaceChildren(table([['Qty', 1], ['Item'], ['Detail']], shopping(D, []).map(r => [String(r.qty), r.item, r.detail || ''])));
  if (S.tab === 'foam' && D.fw) foamPanel(P, f);
  if (S.tab === 'sheets' && D.sh) sheetPanel(P, f);
  if (S.tab === 'parts' && built) P.replaceChildren(el('p', { className: 'hint' }, D.sh ? `${f(built.R.foam)} g of foam sheet. Nothing is printed. The flat outlines are in the Sheets and DXF tab.` : `${D.fw ? `${f(built.R.foam)} g of covered foam. ` : ''}About ${f(built.R.hours)} hours of printing and ${f(built.R.printed)} g of filament, roughly ${f(built.R.cost, 2)} at your filament price.`), table([['Part'], ['Qty', 1], ['Grams each', 1], [D.fw || D.sh ? 'Size, mm' : 'Size on the bed, mm', 1], ['Download']], built.parts.map(q => [q.name, String(q.qty), f(partMass(q, S.p), 1), q.size.map(v => f(v)).join(' x '), D.sh ? el('button', { type: 'button', onclick: () => give(`${slug(q.name)}.dxf`, () => partDxf(D.flat.find(v => q.name === v.name || q.name.replace(/ [LR]$/, '') === v.name)), 'application/dxf') }, 'DXF') : el('button', { type: 'button', onclick: () => give(`${slug(q.name)}.stl`, () => stl(q)) }, 'STL')])));
}

function foamPanel(P, f) {
  const cnc = S.p.cutM === 'cnc', qs = panels(D), d = e => 'M' + e.map(([x, z]) => `${x.toFixed(1)} ${(S.p.blkT - z).toFixed(1)}`).join('L');
  P.replaceChildren(el('p', { className: 'hint' }, `${qs.reduce((a, q) => a + (q.pair ? 2 : 1), 0)} panels, about ${f(qs.reduce((a, q) => a + minutes(D, q) * (q.pair ? 2 : 1), 0))} minutes of cutting. The lines show the path of the wire at both ends, seen in the foam block. Cut a scrap piece first, and keep the room well aired.`),
    el('div', { className: 'downloads inline' }, describe(el('button', { type: 'button', className: 'go', onclick: () => give(`${slug(S.p.name)}-foam-cutting.zip`, cutZip) }, cnc ? 'G-code and templates, ZIP' : 'Templates, ZIP'), UI.cut)),
    ...qs.map(q => { const t = path(D, q), W = t.block[1], s = svg(d(t.ends[0]), `-2 -2 ${W + 4} ${S.p.blkT + 4}`), b = document.createElementNS(s.namespaceURI, 'path'), r = document.createElementNS(s.namespaceURI, 'rect'); b.setAttribute('d', d(t.ends[1])); b.setAttribute('class', 'far'); for (const [k, v] of [['width', W], ['height', S.p.blkT]]) r.setAttribute(k, v); s.prepend(r); s.append(b); return el('div', { className: 'panelcut' }, el('h3', {}, q.name + (q.pair ? ', cut two' : ', cut one')), el('p', { className: 'hint' }, `Foam blank ${Math.ceil(t.block[0])} x ${Math.ceil(W)} x ${S.p.blkT} mm, ${f(minutes(D, q), 1)} minutes each`), s); }));
}
function sheetPanel(P, f) {
  const n = slug(S.p.name); P.replaceChildren(el('p', { className: 'hint' }, `${D.flat.reduce((a, q) => a + q.qty * (q.pair ? 2 : 1), 0)} flat parts on ${D.sheets.length} sheets. Solid lines are cut through, dashed lines are scored and folded, dotted lines only show where things go.`),
    el('div', { className: 'downloads inline' }, describe(el('button', { type: 'button', className: 'go', onclick: () => give(`${n}-dxf.zip`, sheetZip) }, 'All DXF files, ZIP'), UI.dxf)),
    ...D.sheets.map((s, i) => { const q = sheetPaths(s), g = svg(q.cut, `-2 -2 ${s.W + 4} ${s.H + 4}`), ns = g.namespaceURI, r = document.createElementNS(ns, 'rect'), name = `${n}-${slug(s.name)}.dxf`; r.setAttribute('width', s.W); r.setAttribute('height', s.H); g.prepend(r); for (const [d, c] of [[q.fold, 'fold'], [q.mark, 'mark']]) if (d) { const b = document.createElementNS(ns, 'path'); b.setAttribute('d', d); b.setAttribute('class', c); g.append(b); }
      for (const [x, y, h, t] of q.text) { const b = document.createElementNS(ns, 'text'); b.setAttribute('x', x); b.setAttribute('y', y); b.setAttribute('font-size', h * s.W / 620); b.textContent = t; if (h > 4 || s.W < 500) g.append(b); } return el('div', { className: 'panelcut sheet' }, el('h3', {}, s.name), el('p', { className: 'hint' }, `${s.W} x ${s.H} x ${s.t} mm, ${s.items.length} parts`), g, describe(el('button', { type: 'button', onclick: () => give(name, () => sheetDxf(s), 'application/dxf') }, `${s.name}, DXF`), UI.onedxf)); }));
}
async function sheetZip() { const z = new JSZip(); for (const [n, data] of sheetFiles(D)) z.file(n, data); return zipIt(z); }
async function cutZip() { const z = new JSZip(); for (const [n, data] of cutFiles(D, slug)) z.file(n.replace(/^foam\//, ''), data); return zipIt(z); }

// ---- Form
const CFGART = { boom: 'M8 27h30v6H8c-4 0-6-1-6-3s2-3 6-3zM38 29h58v2H38zM22 2h11v56H22zM88 18h7v24h-7z', fuse: 'M4 28c8-3 20-4 40-3l52 4v2l-52 4c-20 1-32 0-40-3-2-1-2-3 0-4zM26 2h11v56H26zM88 17h7v26h-7z', plane: 'M5 25h40l48 4v2l-48 4H5zM3 20h2v20H3zM24 3h17v54H24zM84 16h10v28H84z', delta: 'M14 27 62 2h12v56H62L14 33zM74 27h10v6H74zM86 21h2v18h-2z', wing: 'M20 24 70 2h16v5L58 26v8l28 19v5H70L20 36zM58 27h8v6h-8zM68 21h2v18h-2z' };
const foilPath = f => { const x = f.yu.map((_, i) => (1 - Math.cos(Math.PI * i / 40)) / 2 * 100); return 'M' + [...x.map((v, i) => `${v.toFixed(1)} ${(-f.yu[i] * 100).toFixed(2)}`), ...x.map((v, i) => `${v.toFixed(1)} ${(-f.yl[i] * 100).toFixed(2)}`).reverse()].join('L') + 'Z'; };
let widgets = [];
function form() {
  const st = STEPS[S.step]; widgets = []; hideTip();
  $('steps').replaceChildren(...STEPS.map((s, i) => describe(el('button', { type: 'button', ...(i === S.step ? { 'aria-current': 'step' } : {}), onclick: () => go(i) }, s.title), UI['step_' + s.id])));
  const box = $('fields'); box.replaceChildren();
  if (S.step === 0) box.append(el('fieldset', {}, el('legend', {}, 'Start from'), el('p', { className: 'hint' }, 'Pick the closest aircraft, then change any number in the steps that follow.'), presetBox()));
  if (st.note) box.append(el('p', { className: 'hint', style: 'margin-top:14px' }, st.note));
  for (const g of st.groups) { const grid = el('div', { className: 'grid' }), fs = el('fieldset', {}, el('legend', {}, g.title), grid); for (const f of g.fields) grid.append(field(f)); box.append(fs); widgets.push({ el: fs, show: g.show, f: g }); }
  $('back').disabled = S.step === 0; $('next').textContent = S.step === STEPS.length - 1 ? 'Generate CAD' : `Next: ${STEPS[S.step + 1].title}`; sync();
}
function presetBox() { return describe(el('select', { id: 'preset', 'aria-label': 'Starting aircraft', onchange: e => { if (!e.target.value) return; const before = pack(); S.p = { ...DEFAULTS, ...PRESETS[e.target.value][1], name: S.p.name }; errs = {}; changed(true); form(); view && (view.first = true); toast('Loaded. Your previous numbers are one tap away: '); $('toast').append(el('button', { type: 'button', style: 'pointer-events:auto;color:var(--ink)', onclick: () => { S = accept(before); changed(true); form(); } }, 'Undo')); } }, el('option', { value: '' }, 'Choose an aircraft'), ...Object.entries(PRESETS).map(([k, v]) => el('option', { value: k }, v[0]))), UI.preset); }
function go(i) { S.step = i; keep(); form(); if (matchMedia('(max-width: 860px)').matches) $('steps').scrollIntoView({ block: 'start' }); else $('fields').scrollTop = 0; $('steps').children[i].focus({ preventScroll: true }); $('steps').children[i].scrollIntoView({ inline: 'center', block: 'nearest' }); }
function set(k, v) { S.p[k] = v; const cust = PF.find(f => Object.values(f.map).includes(k)); if (cust && S.p[cust.k] !== 'custom') { S.p[cust.k] = 'custom'; } changed(); }
function sync() { // show, hide and refresh fields without rebuilding them, so typing is never interrupted
  for (const w of widgets) { w.el.hidden = !!(w.show && !w.show(S.p)); if (!w.el.hidden) w.pull?.(); }
}
function field(f) {
  const id = 'f-' + f.k, wrap = el('div', { className: 'f' }), hint = f.help ? el('p', { className: 'hint', id: id + '-h' }, f.help) : null, w = { el: wrap, show: f.show, f };
  widgets.push(w);
  if (f.type === 'num') {
    const er = el('p', { className: 'err', id: id + '-e', role: 'alert' }), i = el('input', { id, type: 'number', inputMode: 'decimal', step: 'any', min: f.min, max: f.max, 'aria-describedby': [f.help && id + '-h', id + '-e'].filter(Boolean).join(' ') });
    i.oninput = () => { const v = i.valueAsNumber, bad = !Number.isFinite(v) || v < f.min || v > f.max; er.textContent = bad ? `Use ${f.min} to ${f.max}${f.unit ? ' ' + f.unit : ''}` : ''; i.setAttribute('aria-invalid', bad); if (!bad) set(f.k, v); };
    i.onblur = () => { if (er.textContent) { er.textContent = ''; i.setAttribute('aria-invalid', false); i.value = S.p[f.k]; } };
    w.pull = () => { if (document.activeElement !== i) i.value = +(+S.p[f.k]).toFixed(3); };
    wrap.append(...label(f, id, wrap), el('div', { className: 'inp' }, i, el('span', {}, f.unit || '')), er); if (hint) { wrap.classList.add('wide'); wrap.append(hint); }
  } else if (f.type === 'bool') { const i = el('input', { id, type: 'checkbox', onchange: () => set(f.k, i.checked) }); w.pull = () => { i.checked = S.p[f.k]; }; wrap.className = 'f wide'; { const [, q] = label(f, id, wrap); wrap.append(el('label', { className: 'tick', htmlFor: id }, i, f.label), q); } if (hint) wrap.append(hint); }
  else if (f.type === 'sel') { const i = el('select', { id, onchange: () => set(f.k, i.value) }, ...f.opts.map(([v, t]) => el('option', { value: v }, t))); w.pull = () => { i.value = S.p[f.k]; }; wrap.className = 'f wide'; wrap.append(...label(f, id, wrap), i); if (hint) wrap.append(hint); }
  else if (f.type === 'cfg') { wrap.className = 'f wide'; const bs = CONFIGS.map(([k, t, d]) => el('button', { type: 'button', onclick: () => pickCfg(k) }, svg(CFGART[k], '0 0 100 60'), el('b', {}, t), el('small', {}, d))); bs.forEach((b, i) => describe(b, CFGTIPS[CONFIGS[i][0]])); w.pull = () => bs.forEach((b, i) => b.setAttribute('aria-pressed', S.p.cfg === CONFIGS[i][0])); wrap.append(el('div', { className: 'cards', role: 'group', 'aria-label': f.label }, ...bs)); }
  else if (f.type === 'part') partField(f, wrap, w, id); else if (f.type === 'foil') foilField(f, wrap, w, id);
  wrap.querySelector('input:not([type=file]), select')?.setAttribute('aria-description', [TIPS[f.k], ...(f.type === 'sel' ? f.opts.map(([v, t]) => `${t}: ${CHOICES[f.k]?.[v]}`) : [])].join(' '));
  return wrap;
}
const BASE = { boom: 'thermal', fuse: 'smooth', plane: 'trainer', delta: 'delta', wing: 'wing' };
function pickCfg(k) { // changing the kind of aircraft needs sensible proportions, so geometry comes from the matching preset and parts stay
  if (k === S.p.cfg) return; const q = PRESETS[BASE[k]][1], geo = ['span', 'rootC', 'breakC', 'tipC', 'breakPct', 'sweep', 'dih', 'wash', 'foilR', 'foilT', 'arm', 'ailA', 'ailB', 'ailC', 'sm', 'tail', 'wingPos', 'motor', 'cam', 'vh', 'vv', 'tfU', 'tfD', 'tf', 'gear', 'round', 'bmOD', 'bmID']; for (const g of geo) S.p[g] = q[g] ?? DEFAULTS[g]; S.p.cfg = k; if (view) view.first = true; changed(true); toast('Shape and proportions updated for this layout. Your electronics are kept.');
}
function partField(f, wrap, w, id) {
  const i = el('select', { id }), nm = el('input', { className: 'txt', placeholder: 'Name this part', maxLength: 40, 'aria-label': `Name for your ${f.label.toLowerCase()}` }), row = el('div', { className: 'saver', hidden: true }, nm, el('button', { type: 'button', onclick: () => { const n = nm.value.trim(); if (!n) return nm.focus(); (S.mine[f.lib] ??= {})[n] = Object.fromEntries(Object.entries(f.map).map(([a, k]) => [a, S.p[k]])); S.p[f.k] = 'my:' + n; row.hidden = true; nm.value = ''; keep(); fill(); w.pull(); toast(`Saved "${n}" to your parts. It is stored in this browser and in your design file.`); } }, 'Save'));
  const mk = el('button', { type: 'button', className: 'link', onclick: () => { row.hidden = !row.hidden; if (!row.hidden) nm.focus(); } }, 'Save these numbers as my own part');
  const fill = () => { const mine = Object.keys(S.mine[f.lib] || {}); i.replaceChildren(el('option', { value: 'custom' }, 'Custom, my measurements'), ...(mine.length ? [el('optgroup', { label: 'My parts' }, ...mine.map(n => el('option', { value: 'my:' + n }, n)))] : []), ...f.opts.map(([v, t]) => el('option', { value: v }, t))); };
  i.onchange = () => { const v = i.value; if (v.startsWith('my:')) { const m = S.mine[f.lib][v.slice(3)]; for (const [a, k] of Object.entries(f.map)) if (a in m) S.p[k] = m[a]; S.p[f.k] = v; } else if (v === 'custom') S.p[f.k] = v; else Object.assign(S.p, applyPart(f, v)); changed(true); };
  w.pull = () => { i.value = S.p[f.k]; if (!i.value) i.value = 'custom'; }; fill(); wrap.className = 'f wide'; wrap.append(...label(f, id, wrap), i, mk, row);
}
function foilField(f, wrap, w, id) {
  const i = el('input', { id, className: 'txt', autocomplete: 'off', spellcheck: false, placeholder: 'Search, or type naca 2412' }), list = el('div', { className: 'found', hidden: true }), pic = el('div', { className: 'foil' }), info = el('p', { className: 'hint' }), up = el('input', { type: 'file', accept: '.dat,.txt', hidden: true });
  const choose = n => { list.hidden = true; i.value = n; set(f.k, n); };
  const find = () => { const q = i.value.trim().toLowerCase().replace(/[\s-]+/g, ''); const names = [...Object.keys(S.foils), ...Object.keys(lib)], hit = names.filter(n => n.toLowerCase().includes(q)).sort((a, b) => a.toLowerCase().indexOf(q) - b.toLowerCase().indexOf(q) || a.length - b.length).slice(0, 40); if (/^naca\d{4,5}$/.test(q)) hit.unshift('naca ' + q.slice(4)); list.replaceChildren(...hit.map(n => { const a = getFoil(n, lib, S.foils); return a ? el('button', { type: 'button', onclick: () => choose(n) }, n, svg(foilPath(a), '-1 -20 102 32'), el('small', {}, `${(props(a).th * 100).toFixed(1)} %`)) : null; }).filter(Boolean)); if (!list.children.length) list.append(el('p', { className: 'hint', style: 'padding:10px' }, 'No match. Upload a .dat file instead.')); list.hidden = false; };
  i.oninput = find; i.onfocus = () => { i.select(); find(); }; i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('button')?.click(); } if (e.key === 'Escape') { list.hidden = true; i.value = S.p[f.k]; } }; wrap.onfocusout = e => { if (!wrap.contains(e.relatedTarget)) setTimeout(() => { list.hidden = true; i.value = S.p[f.k]; }, 150); };
  up.onchange = async () => { const file = up.files[0]; up.value = ''; if (!file) return; try { const n = file.name.replace(/\.\w+$/, '').slice(0, 40); S.foils[n] = parseDat(await file.text(), n); choose(n); toast(`Loaded ${n}.`); } catch (e) { toast(`${file.name}: ${e.message}`); } };
  w.pull = () => { if (document.activeElement !== i) i.value = S.p[f.k]; const a = getFoil(S.p[f.k], lib, S.foils); pic.replaceChildren(...(a ? [svg(foilPath(a), '-1 -14 102 24')] : [])); if (a) { const q = props(a); info.textContent = `${(q.th * 100).toFixed(1)} % thick, ${(q.cam * 100).toFixed(1)} % camber`; } else info.textContent = 'Not found'; };
  wrap.className = 'f wide'; wrap.append(...label(f, id, wrap), i, list, pic, info, el('button', { type: 'button', className: 'link', onclick: () => up.click() }, 'Upload a .dat file'), up);
}

// ---- CAD workers
let pool, mod;
async function kernel(say) {
  if (pool) return pool;
  if (!mod) { const r = await fetch('vendor/replicad_single.wasm'); if (!r.ok) throw Error('The CAD kernel did not download. Check your connection and try again.'); const total = 22942327, rd = r.body.getReader(), buf = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; buf.push(value); n += value.length; say(`Downloading the CAD kernel, ${(n / 1e6).toFixed(0)} of 23 MB, first time only`, Math.min(1, n / total) * .15); } say('Starting the CAD kernel', .16); mod = await WebAssembly.compile(await new Blob(buf).arrayBuffer()); }
  const two = (navigator.hardwareConcurrency || 2) >= 4 && (navigator.deviceMemory || 8) >= 4;
  pool = Array.from({ length: two ? 2 : 1 }, () => { const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), wait = new Map(); let id = 0; w.onmessage = ({ data: d }) => { const q = wait.get(d.id); if (!q) return; if (d.step) return q.step?.(d.step); wait.delete(d.id); d.error ? q.no(Error(d.error)) : q.yes(d.result); }; w.onerror = e => { for (const q of wait.values()) q.no(Error(e.message || 'The CAD worker could not start.')); wait.clear(); }; return { w, wait, run: (job, args, step, move = []) => new Promise((yes, no) => { wait.set(++id, { yes, no, step }); w.postMessage({ id, job, args }, move); }) }; });
  await Promise.all(pool.map(w => w.run('start', { module: mod }))); return pool;
}
function working(text, frac) { $('busy').hidden = false; $('busytext').textContent = text; if (frac != null) $('prog').value = frac; }
function idle() { busy = null; $('busy').hidden = true; $('build').disabled = false; $('next').disabled = false; }
function stop() { if (!busy) return; const b = busy; for (const { w, wait } of pool || []) { w.terminate(); for (const q of wait.values()) q.no(Object.assign(Error('stopped'), { quiet: true })); } pool = null; b.off = true; idle(); }
async function generate() {
  if (busy) return; const run = busy = {}; stale(); $('build').disabled = $('next').disabled = true; working('Getting ready', 0); $('busy').scrollIntoView({ block: 'nearest' });
  try {
    clearTimeout(timer); refresh(); const W = await kernel(working); if (run.off) return;
    const p = JSON.parse(JSON.stringify(S.p)), used = {}; for (const k of [p.foilR, p.foilT, 'clarky']) if (lib[k.toLowerCase()]) used[k.toLowerCase()] = lib[k.toLowerCase()];
    const nW = D.segs.inner.length + D.segs.outer.length, total = nW + 12, t0 = performance.now(); let n = 0; const tick = s => { n++; working(s === 'Measuring' ? 'Measuring the parts' : s, .18 + .8 * Math.min(1, n / (total + 14))); };
    const what = W.length > 1 ? ['wing', 'tail fuselage'] : ['wing tail fuselage'], snap = D, res = await Promise.all(what.map((q, i) => W[i].run('build', { p, lib: used, custom: S.foils, corr: S.corr, what: q }, tick)));
    if (run.off) return; const parts = res.flatMap(r => r.parts), R = measure(snap, parts), pl = snap.sh ? [] : plates(parts, p); built = { parts, R, pl, warn: res.flatMap(r => r.warn), secs: (performance.now() - t0) / 1000 };
    if (view) { view.innards(innards(snap), snap); view.cad(parts); view.plates(pl, p); } document.querySelector('[data-mode=plates]').disabled = !view || snap.sh; sliders(); offer(); S.tab = checks().some(c => c.lvl === 'bad') ? 'checks' : snap.sh ? 'sheets' : 'parts'; tabs(); metrics(); panel(); note(); idle();
    toast(`${parts.length} parts ready in ${built.secs.toFixed(0)} s.`);
  } catch (e) { if (e.quiet) return; console.error(e); idle(); toast(e.message || 'The CAD did not finish. Try again.', 9000); }
}
function rebalance() { const { R } = built, dm = R.mass - D.mass, dx = (R.mass * R.cg - D.mass * D.cg) / (Math.abs(dm) > .05 ? dm : .05); const old = S.corr, m = dm + (old?.m || 0); S.corr = Math.abs(m) < .06 ? { m: .06, dx: (R.mass * R.cg - D.mass * D.cg) / .06 - D.xw } : { m, dx: ((dx - D.xw) * dm + (old ? old.m * old.dx : 0)) / m }; generate(); }

// ---- Files
async function give(name, make, type) { try { await save(name, await make(), type); } catch (e) { if (e?.code === 'declined') return; toast(e?.message || 'That file could not be saved.', 8000); } }
const step = { type: 'application/step' };
async function assembly() { const W = pool; const more = W.length > 1 ? await W[1].run('shapes') : []; return W[0].run('assembly', { more }); }
async function long(text, job) { if (busy) return; busy = {}; $('build').disabled = true; working(text, .1); try { const r = await job(); idle(); return r; } catch (e) { idle(); if (!e.quiet) toast(e.message, 8000); } }
let ready = {}; // a file that took a while is offered as a second tap, because saving has to follow a tap
async function heavy(btn, key, name, text, make) {
  if (!ready[key]) { const r = await long(text, make); if (!r) return; ready[key] = r; if (!navigator.userActivation?.isActive) { btn.textContent = `Save ${name}`; btn.classList.add('go'); btn.focus(); return; } }
  give(name, () => ready[key]);
}
function offer() {
  ready = {}; const n = slug(S.p.name), b = (t, f, c = '') => { const x = el('button', { type: 'button', className: c, onclick: () => f(x) }, t); return x; }, off = Math.abs(built.R.margin - S.p.sm) > 1.2;
  $('downloads').replaceChildren(el('p', {}, el('b', {}, D.sh ? `${D.flat.reduce((a, q) => a + q.qty * (q.pair ? 2 : 1), 0)} flat parts on ${D.sheets.length} sheets. ` : D.fw ? `${built.parts.filter(q => q.mat === 'F').length} foam pieces, and ${built.parts.filter(q => q.mat !== 'F').length} printed parts on ${built.pl.length} plate${built.pl.length > 1 ? 's' : ''}. ` : `${built.parts.length} printable parts on ${built.pl.length} plate${built.pl.length > 1 ? 's' : ''}. `), `${built.R.mass.toFixed(0)} g ready to fly.`),
    b('Everything, ZIP', x => heavy(x, 'zip', `${n}.zip`, 'Packing every file', everything), 'go'), b('Whole aircraft, STEP', x => heavy(x, 'step', `${n}.step`, 'Writing the STEP assembly', async () => new Blob([await assembly()], step))), D.sh ? b('DXF cutting files', () => give(`${n}-dxf.zip`, sheetZip)) : b('Print plates, 3MF', x => heavy(x, '3mf', `${n}-plates.zip`, 'Writing print plates', plateZip)), ...(D.fw ? [b('Foam cutting files', () => give(`${n}-foam-cutting.zip`, cutZip))] : []), b('Parts list, CSV', () => give(`${n}-parts.csv`, () => bom(D, built.parts), 'text/csv')), b('Build guide', () => give(`${n}-build-guide.md`, () => guide(D, built.parts, built.R, built.pl, checks().filter(c => c.lvl !== 'ok')), 'text/markdown')),
    ...(off ? [b('Rebalance and rebuild', rebalance)] : [])); [...$('downloads').querySelectorAll('button')].forEach(x => describe(x, UI[{ E: 'zip', W: 'step', F: 'cut', D: 'dxf', B: 'guide', R: 'rebalance' }[x.textContent[0]] || (/CSV/.test(x.textContent) ? 'csv' : '3mf')]));
  $('downloads').hidden = false;
}
const zipIt = z => z.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } });
async function plateZip(z = new JSZip(), done = true) { for (const [i, pl] of built.pl.entries()) { working(`Writing ${pl.name}`, .1 + .8 * i / built.pl.length); await new Promise(r => setTimeout(r)); z.file(`plates/${String(i + 1).padStart(2, '0')}-${pl.mat === 'W' ? 'wing-and-tail' : 'fuselage'}.3mf`, await threeMF(pl, JSZip), { compression: 'STORE' }); } return done ? zipIt(z) : z; }
async function everything() {
  const z = new JSZip(), n = slug(S.p.name); await plateZip(z, false); working('Writing STEP files', .5);
  for (const w of pool) for (const { name, data } of await w.run('steps', {}, s => working(`Writing STEP, ${s}`, .6))) z.file(`parts-step/${slug(name)}.step`, data);
  working('Writing the STEP assembly', .75); z.file(`${n}-assembly.step`, await assembly()); if (!D.sh) working('Writing STL files', .85); if (!D.sh) for (const q of built.parts) { z.file(`parts-stl/${slug(q.name)}${q.qty > 1 ? `-x${q.qty}` : ''}.stl`, stl(q)); await new Promise(r => setTimeout(r)); }
  for (const [f, data] of cutFiles(D, slug)) z.file(f, data); if (D.sh) for (const [f, data] of sheetFiles(D)) z.file(f, data);
  z.file('parts-list.csv', bom(D, built.parts)); z.file('build-guide.md', guide(D, built.parts, built.R, built.pl, checks().filter(c => c.lvl !== 'ok'))); z.file(`${n}.json`, JSON.stringify(pack(), null, 1)); working('Compressing', .93); return zipIt(z);
}

// ---- Simulator, loaded when it is first opened
async function fly() { if (!D || fly.on) return; fly.on = true; $('fly').disabled = true; hideTip(); $('toast').classList.remove('on'); try { const { simulate } = await import('./simulator.js'); simulate(D, built ? { mass: built.R.mass, cg: built.R.cg } : null, { el, describe, mark, closed: hideTip }); } catch (e) { console.warn(e); toast('The simulator could not start. It needs a browser with 3D graphics.', 8000); } fly.on = false; $('fly').disabled = false; }

// ---- View controls
function setMode(m) { if (!view) return; view.mode = m; for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === m); $('sliders').hidden = m !== 'air' || !built; view.vis(); view.frame(m === 'plates' ? [-.35, -.9, .8] : undefined); note(); }
function sliders() { const tl = !D.tail, mk = (t, k, lo) => el('label', {}, t, el('input', { type: 'range', min: lo, max: 1, step: .01, value: k === 'boom' ? view.boom : view.stick[k], oninput: e => { const v = +e.target.value; if (k === 'boom') { view.boom = v; view.vis(); } else view.stick[k] = v; view.pose(); }, onchange: () => k === 'boom' && view.frame(view.lastDir) })); if (!view) return; view.stick = { roll: 0, pitch: 0, yaw: 0 }; view.boom = 0; $('sliders').replaceChildren(mk('Explode', 'boom', 0), ...(D.cs ? [mk('Roll', 'roll', -1)] : []), mk('Pitch', 'pitch', -1), ...(tl ? [] : [mk('Yaw', 'yaw', -1)])); $('sliders').hidden = false; view.pose(); }

// ---- Start
function wire() {
  wireTips(); for (const k of ['open', 'saveDesign', 'share', 'fly', 'build', 'back', 'next', 'xray', 'name']) describe($(k), UI[k]); for (const b of document.querySelectorAll('[data-mode], [data-dir]')) describe(b, UI[b.dataset.mode || b.dataset.dir]);
  $('name').oninput = () => { S.p.name = $('name').value || 'My aircraft'; keep(); }; $('build').onclick = generate; $('cancel').onclick = stop; $('back').onclick = () => go(S.step - 1); $('next').onclick = () => S.step === STEPS.length - 1 ? generate() : go(S.step + 1);
  $('open').onclick = () => $('file').click(); $('file').onchange = async () => { const f = $('file').files[0]; $('file').value = ''; if (!f) return; try { S = accept(JSON.parse(await f.text())); $('name').value = S.p.name; if (view) view.first = true; changed(true); form(); tabs(); toast('Design opened.'); } catch (e) { toast(e instanceof SyntaxError ? 'That file is not an Airframe Forge design.' : e.message); } };
  $('saveDesign').onclick = () => give(`${slug(S.p.name)}.json`, () => JSON.stringify(pack(), null, 1), 'application/json');
  $('share').hidden = inClaude(); $('share').onclick = async () => { const diff = Object.fromEntries(Object.entries(S.p).filter(([k, v]) => DEFAULTS[k] !== v)), used = Object.fromEntries(Object.entries(S.foils).filter(([k]) => k === S.p.foilR || k === S.p.foilT)), h = btoa(unescape(encodeURIComponent(JSON.stringify({ p: diff, foils: used })))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); const u = location.href.split('#')[0] + '#d=' + h; try { await navigator.clipboard.writeText(u); toast('Link copied. It opens this exact design.'); } catch { location.hash = 'd=' + h; toast('The address bar now holds the link to this design.'); } };
  $('fly').onclick = fly;
  $('xray').onclick = () => { if (!view) return; const on = !view.xray; $('xray').setAttribute('aria-pressed', on); view.look(on); note(); };
  for (const b of document.querySelectorAll('[data-mode]')) b.onclick = () => setMode(b.dataset.mode);
  for (const b of document.querySelectorAll('[data-dir]')) b.onclick = () => view?.frame({ iso: undefined, top: [0, 0, 1], side: [0, -1, .02], front: [-1, 0, .02] }[b.dataset.dir]);
}
async function start(hot) {
  try { const h = /#d=([\w-]+)/.exec(location.hash); if (h) { const o = JSON.parse(decodeURIComponent(escape(atob(h[1].replace(/-/g, '+').replace(/_/g, '/'))))); S = accept({ ...o, p: { ...DEFAULTS, ...o.p } }); history.replaceState(null, '', location.pathname + location.search); } else if (hot?.p) S = accept(hot); else { const o = localStorage.getItem(KEY); if (o) S = accept(JSON.parse(o)); } } catch (e) { console.warn(e); }
  wire(); $('name').value = S.p.name; try { view = new View($('view')); } catch (e) { console.warn(e); }
  form(); tabs(); try { const r = await fetch('data/airfoils.json'); if (!r.ok) throw Error(r.status); lib = await r.json(); } catch (e) { console.warn(e); toast('The airfoil library did not load. NACA codes and uploads still work.', 9000); } refresh();
}
window.claude?.hot?.snapshot?.(() => pack());
if (window.claude?.hot?.ready) window.claude.hot.ready(s => start(s)); else start();
