// Every input the designer accepts, the component library, and the starting presets. Lengths in mm, masses in g.
const n = (k, label, def, min, max, step = 1, unit = 'mm', o = {}) => ({ k, label, def, min, max, step, unit, type: 'num', ...o });
const s = (k, label, def, opts, o = {}) => ({ k, label, def, opts, type: 'sel', ...o });
const b = (k, label, def, o = {}) => ({ k, label, def, type: 'bool', ...o });

export const isTailless = p => p.cfg === 'delta' || p.cfg === 'wing';
const tailed = p => !isTailless(p), motor = p => p.motor !== 'none';

export const CONFIGS = [
  ['boom', 'Glider, pod and boom', 'Small pod, carbon tail boom'],
  ['fuse', 'Glider, full fuselage', 'No boom, printed all the way back'],
  ['plane', 'RC plane', 'Classic fuselage, motor up front'],
  ['delta', 'Delta wing', 'Short span, long root, elevons'],
  ['wing', 'Flying wing', 'Swept, tip fins, elevons'],
];

export const MATERIALS = {
  lwpla: ['LW-PLA, foamed', 0.62, 14], pla: ['PLA', 1.24, 45], petg: ['PETG', 1.27, 42], asa: ['ASA / ABS', 1.07, 36],
  pacf: ['PA-CF', 1.12, 70], petgcf: ['PETG-CF', 1.25, 45], tpu: ['TPU', 1.21, 10],
};
const mats = Object.entries(MATERIALS).map(([k, v]) => [k, v[0]]);

// Sizes are typical catalogue values. The page tells people to measure their own parts.
export const LIB = {
  servo: {
    sg90: ['SG90 9 g', { L: 23, lug: 32.5, W: 12.5, H: 27, m: 9 }], mg90: ['MG90S 13 g', { L: 23, lug: 32.5, W: 12.5, H: 28.5, m: 13.4 }],
    es08: ['EMAX ES08MA II 12 g', { L: 23, lug: 32, W: 11.5, H: 24, m: 12 }], s37: ['3.7 g micro', { L: 20, lug: 27, W: 8.8, H: 21, m: 3.7 }],
    s5: ['5 g digital micro', { L: 20, lug: 27.5, W: 8.6, H: 22, m: 5 }], slim: ['8 mm slim wing servo', { L: 23.5, lug: 31, W: 8, H: 18, m: 8 }],
    std: ['Standard 40 g', { L: 40.5, lug: 54, W: 20, H: 43, m: 40 }],
  },
  fc: {
    slim36: ['30.5 stack board, 36 x 36', { L: 36, W: 36, H: 8, hx: 30.5, hy: 30.5, d: 3, m: 9 }], s20: ['20 x 20 mini board', { L: 27, W: 27, H: 8, hx: 20, hy: 20, d: 2, m: 6 }],
    aio: ['25.5 whoop AIO', { L: 33, W: 33, H: 8, hx: 25.5, hy: 25.5, d: 2, m: 8 }], mat405: ['Matek F405-WING-V2', { L: 54, W: 36, H: 13, hx: 30.5, hy: 30.5, d: 3, m: 25 }],
    wmn: ['Matek F405-WMN', { L: 31, W: 26, H: 16.5, hx: 22, hy: 22, d: 2, m: 10 }], h743: ['Matek H743-SLIM', { L: 36, W: 36, H: 8, hx: 30.5, hy: 30.5, d: 3, m: 7 }],
    sbw: ['SpeedyBee F405 WING (check holes)', { L: 52, W: 32, H: 19, hx: 25, hy: 25, d: 2, m: 35 }], sbm: ['SpeedyBee F405 WING Mini (check holes)', { L: 37, W: 26, H: 14, hx: 20, hy: 20, d: 2, m: 19 }],
    pix: ['Pixhawk style box', { L: 85, W: 50, H: 16, hx: 0, hy: 0, d: 3, m: 40 }], none: ['None', { L: 0, W: 0, H: 0, hx: 0, hy: 0, d: 2, m: 0 }],
  },
  gps: { m10: ['Matek M10Q-5883', { L: 20, W: 20, H: 12.4, m: 8 }], bn: ['18 x 18 micro GPS', { L: 18, W: 18, H: 7, m: 4 }], g25: ['25 x 25 with compass', { L: 25, W: 25, H: 9, m: 12 }], none: ['None', { L: 0, W: 0, H: 0, m: 0 }] },
  rx: { nano: ['ELRS nano', { L: 19, W: 12, H: 4, m: 1.5 }], big: ['PWM receiver', { L: 47, W: 25, H: 14, m: 12 }], none: ['None', { L: 0, W: 0, H: 0, m: 0 }] },
  cam: { micro: ['Micro, 19 mm', { W: 19, H: 19, D: 20, lens: 13, m: 8 }], nano: ['Nano, 14 mm', { W: 14, H: 14, D: 16, lens: 10, m: 4 }], dji: ['HD unit, 20 mm', { W: 20, H: 20, D: 24, lens: 15, m: 12 }], act: ['Action camera, 60 x 40', { W: 60, H: 41, D: 25, lens: 24, m: 90 }] },
  bat: {
    s2: ['2S 450 mAh LiPo', { L: 55, W: 30, H: 13, m: 28, v: 7.4, mah: 450 }], s3s: ['3S 850 mAh LiPo', { L: 58, W: 31, H: 24, m: 75, v: 11.1, mah: 850 }],
    s3: ['3S 2200 mAh LiPo', { L: 106, W: 34, H: 25, m: 180, v: 11.1, mah: 2200 }], i2: ['2S1P 18650 Li-ion', { L: 70, W: 37, H: 19, m: 98, v: 7.2, mah: 3500 }],
    i3: ['3S1P 18650 Li-ion', { L: 70, W: 56, H: 19, m: 147, v: 10.8, mah: 3500 }], i4: ['4S2P 21700 Li-ion', { L: 144, W: 43, H: 43, m: 560, v: 14.4, mah: 10000 }], rx1: ['1S 500 mAh', { L: 50, W: 20, H: 8, m: 13, v: 3.7, mah: 500 }],
  },
  mot: {
    m14: ['1404 class', { D: 18, L: 14, m: 9, A: 9, B: 9, scr: 2, sh: 5, T: 300, prop: 100 }], m22: ['2205 / 2207 class', { D: 28, L: 20, m: 32, A: 16, B: 19, scr: 3, sh: 7, T: 1000, prop: 150 }],
    m2212: ['2212 class', { D: 28, L: 26, m: 52, A: 16, B: 19, scr: 3, sh: 8, T: 850, prop: 230 }], m28: ['2814 class', { D: 35, L: 36, m: 108, A: 19, B: 25, scr: 3, sh: 9, T: 2000, prop: 279 }],
  },
  esc: { e12: ['12 A', { L: 26, W: 13, H: 6, m: 7 }], e30: ['30 A', { L: 52, W: 26, H: 8, m: 26 }], e60: ['60 A', { L: 65, W: 30, H: 12, m: 55 }], none: ['Built into the FC', { L: 0, W: 0, H: 0, m: 0 }] },
  bed: { a1m: ['Bambu A1 mini', { x: 180, y: 180, z: 180 }], x1: ['Bambu A1 / P1 / X1', { x: 256, y: 256, z: 256 }], e3: ['Ender 3 class', { x: 220, y: 220, z: 250 }], mk4: ['Prusa MK4', { x: 250, y: 210, z: 220 }], mini: ['Prusa MINI', { x: 180, y: 180, z: 180 }], k1: ['Creality K1 Max', { x: 300, y: 300, z: 300 }], big: ['350 mm cube', { x: 350, y: 350, z: 350 }] },
};
const part = (id, lib, label, def, map, show) => ({ k: id, label, def, type: 'part', lib, map, opts: Object.entries(LIB[lib]).map(([k, v]) => [k, v[0]]), show });
const dims = (pre, d, show, m = 400) => [n(pre + 'L', 'Length', d[0], 0, m, .5, 'mm', { show }), n(pre + 'W', 'Width', d[1], 0, m, .5, 'mm', { show }), n(pre + 'H', 'Height', d[2], 0, m, .5, 'mm', { show }), n(pre + 'M', 'Weight', d[3], 0, 5000, .1, 'g', { show })];
const map3 = pre => ({ L: pre + 'L', W: pre + 'W', H: pre + 'H', m: pre + 'M' });
const servo = (pre, d, show) => [n(pre + 'L', 'Body length', d[0], 8, 80, .1, 'mm', { show }), n(pre + 'Lug', 'Length over tabs', d[1], 8, 100, .1, 'mm', { show }), n(pre + 'W', 'Body thickness', d[2], 4, 40, .1, 'mm', { show }), n(pre + 'H', 'Height with spline', d[3], 8, 70, .1, 'mm', { show }), n(pre + 'M', 'Weight, each', d[4], 1, 200, .1, 'g', { show })];
const smap = pre => ({ L: pre + 'L', lug: pre + 'Lug', W: pre + 'W', H: pre + 'H', m: pre + 'M' });
const hasAil = p => p.ail || isTailless(p), manualTail = p => tailed(p) && !p.tailAuto;

export const STEPS = [
  { id: 'aircraft', title: 'Aircraft', groups: [
    { title: 'Layout', fields: [{ k: 'cfg', type: 'cfg', def: 'boom', label: 'Configuration' }] },
    { title: 'Balance', fields: [
      n('sm', 'Static margin', 10, 2, 30, .5, '%', { help: 'How far the CG sits ahead of the neutral point. 8 to 15 suits a tailed aircraft, 5 to 8 a flying wing.' }),
      b('xwAuto', 'Place the wing so it balances', true), n('xw', 'Wing leading edge from nose', 120, 0, 900, 1, 'mm', { show: p => !p.xwAuto })] },
  ] },
  { id: 'wing', title: 'Wing', groups: [
    { title: 'Planform', fields: [
      n('span', 'Wingspan', 1200, 300, 4000, 1), n('rootC', 'Root chord', 170, 60, 900, 1), n('breakC', 'Chord at panel break', 160, 40, 900, 1), n('tipC', 'Tip chord', 105, 30, 700, 1),
      n('breakPct', 'Panel break position', 45, 5, 90, 1, '% semispan', { help: 'Dihedral and the second taper start here.' }), n('sweep', 'Leading edge sweep', 2, -10, 65, .5, 'deg'),
      n('dih', 'Outer panel dihedral', 6, 0, 25, .5, 'deg'), n('wash', 'Tip washout', 1, -2, 8, .25, 'deg', { help: 'Tip twisted nose down. Delays tip stall.' })] },
    { title: 'Airfoil', fields: [{ k: 'foilR', type: 'foil', label: 'Root airfoil', def: 'sd7037' }, { k: 'foilT', type: 'foil', label: 'Tip airfoil', def: 'sd7037' }, n('te', 'Trailing edge thickness', .8, .4, 3, .1)] },
    { title: 'Mounting', fields: [s('wingPos', 'Wing position', 'high', [['high', 'High'], ['low', 'Low']]), b('incAuto', 'Set incidence for level cruise', true), n('inc', 'Wing incidence', 2, -5, 10, .25, 'deg', { show: p => !p.incAuto })] },
  ] },
  { id: 'controls', title: 'Controls', groups: [
    { title: 'Ailerons and elevons', fields: [
      b('ail', 'Ailerons', true, { show: tailed }), n('ailA', 'Start', 50, 5, 90, 1, '% semispan', { show: hasAil }), n('ailB', 'End', 94, 15, 98, 1, '% semispan', { show: hasAil }), n('ailC', 'Chord', 25, 12, 45, 1, '% wing chord', { show: hasAil })] },
    { title: 'Hinges', fields: [
      s('hinge', 'Hinge type', 'pip', [['pip', 'Print in place'], ['pin', 'Wire pin through knuckles'], ['bevel', 'Bevel for tape or CA']], { help: 'Print in place comes off the bed already moving. It needs about 4 mm of thickness at the hinge.' }),
      n('hgap', 'Hinge clearance', .35, .15, .8, .05), n('defl', 'Maximum deflection', 25, 10, 40, 1, 'deg'), n('wireD', 'Hinge wire diameter', 1, .6, 2, .1, 'mm', { show: p => p.hinge === 'pin' })] },
    { title: 'Tail', show: tailed, fields: [
      s('tail', 'Tail type', 'conv', [['conv', 'Conventional'], ['t', 'T-tail'], ['v', 'V-tail']]), b('tailAuto', 'Size the tail for me', true),
      n('vh', 'Horizontal tail volume', .5, .25, 1, .01, '', { show: p => tailed(p) && p.tailAuto }), n('vv', 'Vertical tail volume', .028, .01, .08, .001, '', { show: p => tailed(p) && p.tailAuto }),
      n('arm', 'Tail arm', 560, 100, 2500, 5, 'mm', { help: 'Quarter chord of the wing to quarter chord of the tail.' }),
      n('stS', 'Stabiliser span', 340, 80, 1500, 1, 'mm', { show: p => manualTail(p) && p.tail !== 'v' }), n('stR', 'Stabiliser root chord', 85, 30, 500, 1, 'mm', { show: p => manualTail(p) && p.tail !== 'v' }), n('stT', 'Stabiliser tip chord', 62, 25, 500, 1, 'mm', { show: p => manualTail(p) && p.tail !== 'v' }),
      n('fnS', 'Fin height', 140, 40, 700, 1, 'mm', { show: p => manualTail(p) && p.tail !== 'v' }), n('fnR', 'Fin root chord', 100, 30, 500, 1, 'mm', { show: p => manualTail(p) && p.tail !== 'v' }), n('fnT', 'Fin tip chord', 65, 25, 500, 1, 'mm', { show: p => manualTail(p) && p.tail !== 'v' }),
      n('vS', 'V panel length', 200, 60, 900, 1, 'mm', { show: p => manualTail(p) && p.tail === 'v' }), n('vR', 'V panel root chord', 95, 30, 500, 1, 'mm', { show: p => manualTail(p) && p.tail === 'v' }), n('vT', 'V panel tip chord', 65, 25, 500, 1, 'mm', { show: p => manualTail(p) && p.tail === 'v' }),
      n('vA', 'V panel angle above level', 37, 20, 55, 1, 'deg', { show: p => tailed(p) && p.tail === 'v' }),
      n('tlT', 'Tail airfoil thickness', 10, 7, 16, .5, '%'), n('elC', 'Elevator chord', 34, 20, 50, 1, '%'), n('ruC', 'Rudder chord', 38, 20, 50, 1, '%', { show: p => tailed(p) && p.tail !== 'v' })] },
    { title: 'Tip fins', show: isTailless, fields: [b('tf', 'Tip fins', true), n('tfU', 'Height above wing', 90, 10, 400, 1, 'mm', { show: p => p.tf }), n('tfD', 'Depth below wing', 25, 0, 200, 1, 'mm', { show: p => p.tf })] },
  ] },
  { id: 'electronics', title: 'Electronics', note: 'Pick the closest part, then overwrite any number with what your calipers say.', groups: [
    { title: 'Battery', fields: [part('batSel', 'bat', 'Battery', 's3s', { ...map3('bat'), v: 'batV', mah: 'batMah' }), ...dims('bat', [58, 31, 24, 75]), n('batV', 'Voltage', 11.1, 1, 60, .1, 'V'), n('batMah', 'Capacity', 850, 50, 50000, 10, 'mAh')] },
    { title: 'Flight controller', fields: [part('fcSel', 'fc', 'Board', 'slim36', { ...map3('fc'), hx: 'fcHx', hy: 'fcHy', d: 'fcD' }), ...dims('fc', [36, 36, 8, 9]), n('fcHx', 'Hole spacing, lengthwise', 30.5, 0, 120, .1), n('fcHy', 'Hole spacing, across', 30.5, 0, 120, .1), n('fcD', 'Screw size', 3, 1.4, 5, .1)] },
    { title: 'GPS', fields: [part('gpsSel', 'gps', 'Module', 'm10', map3('gps')), ...dims('gps', [20, 20, 12.4, 8])] },
    { title: 'Receiver', fields: [part('rxSel', 'rx', 'Receiver', 'nano', map3('rx')), ...dims('rx', [19, 12, 4, 1.5])] },
    { title: 'Camera', fields: [s('cam', 'Camera position', 'nose', [['none', 'None'], ['nose', 'Nose, looking forward'], ['belly', 'Belly, looking down']]), part('camSel', 'cam', 'Camera', 'micro', { W: 'camW', H: 'camH', D: 'camD', lens: 'camLens', m: 'camM' }, p => p.cam !== 'none'),
      ...[['camW', 'Body width', 19, 5, 90], ['camH', 'Body height', 19, 5, 90], ['camD', 'Body depth', 20, 5, 90], ['camLens', 'Lens diameter', 13, 3, 60]].map(a => n(...a, .5, 'mm', { show: p => p.cam !== 'none' })), n('camM', 'Weight', 8, 0, 1000, .5, 'g', { show: p => p.cam !== 'none' })] },
    { title: 'Wing servos', show: hasAil, fields: [part('swSel', 'servo', 'Servo', 'slim', smap('sw')), ...servo('sw', [23.5, 31, 8, 18, 8])] },
    { title: 'Tail servos', show: tailed, fields: [part('stSel', 'servo', 'Servo', 'sg90', smap('sv')), ...servo('sv', [23, 32.5, 12.5, 27, 9])] },
    { title: 'Payload and wiring', fields: [...dims('pay', [0, 0, 0, 0]).map(f => ({ ...f, label: 'Payload ' + f.label.toLowerCase() })), n('wireM', 'Wiring and connectors', 18, 0, 500, 1, 'g'), n('hwM', 'Screws, horns, glue', 14, 0, 500, 1, 'g')] },
  ] },
  { id: 'power', title: 'Power', groups: [
    { title: 'Motor', fields: [s('motor', 'Motor position', 'none', [['none', 'None, pure glider'], ['nose', 'Nose'], ['rear', 'Rear pusher (delta and flying wing)'], ['wing', 'Two on the wing']]),
      part('motSel', 'mot', 'Motor', 'm22', { D: 'mD', L: 'mL', m: 'mM', A: 'mA', B: 'mB', scr: 'mScr', sh: 'mSh', T: 'mT', prop: 'prop' }, motor),
      ...[['mD', 'Diameter', 28, 8, 90, .5, 'mm'], ['mL', 'Length', 20, 5, 120, .5, 'mm'], ['mM', 'Weight, each', 32, 1, 1500, .5, 'g'], ['mA', 'Mount hole circle 1', 16, 5, 60, .5, 'mm'], ['mB', 'Mount hole circle 2', 19, 5, 60, .5, 'mm'], ['mScr', 'Mount screw', 3, 1.4, 5, .1, 'mm'], ['mSh', 'Shaft clearance hole', 7, 2, 30, .5, 'mm'], ['mT', 'Static thrust, each', 1000, 10, 20000, 10, 'g'], ['prop', 'Propeller diameter', 150, 40, 600, 1, 'mm']].map(a => n(...a, { show: motor })),
      n('propM', 'Propeller weight, each', 6, 0, 200, .5, 'g', { show: motor }), n('twinY', 'Motor position on wing', 38, 15, 80, 1, '% semispan', { show: p => p.motor === 'wing' })] },
    { title: 'Speed controller', show: motor, fields: [part('escSel', 'esc', 'ESC', 'e30', map3('esc')), ...dims('esc', [52, 26, 8, 26])] },
  ] },
  { id: 'structure', title: 'Structure', groups: [
    { title: 'Wing spar', fields: [b('spAuto', 'Pick the carbon tube for me', true), n('gLim', 'Design load', 6, 2, 20, .5, 'g'), n('spOD', 'Tube outer diameter', 8, 2, 30, .5, 'mm', { show: p => !p.spAuto }), n('spID', 'Tube inner diameter', 6, 0, 28, .5, 'mm', { show: p => !p.spAuto }), n('spPos', 'Spar position', 30, 15, 50, 1, '% root chord'), n('fit', 'Tube and joint clearance', .2, 0, .6, .05), n('pinD', 'Alignment pin diameter', 2, 1, 5, .5)] },
    { title: 'Wing build', fields: [s('build', 'Wing interior', 'solid', [['solid', 'Solid body, slicer adds the infill'], ['hollow', 'Hollow skin with printed ribs']], { help: 'Solid body with 2 to 5 percent infill is the usual way to print foamed PLA wings.' }), n('skin', 'Skin thickness', .9, .4, 3, .1, 'mm', { show: p => p.build === 'hollow' }), n('ribP', 'Rib spacing', 45, 15, 200, 5, 'mm', { show: p => p.build === 'hollow' })] },
    { title: 'Fuselage', fields: [n('wall', 'Wall thickness', 1.6, .8, 5, .1), n('round', 'Corner roundness', 55, 10, 90, 5, '%'), n('podW', 'Minimum outside width', 0, 0, 300, 1), n('podH', 'Minimum outside height', 0, 0, 300, 1), n('noseX', 'Extra nose length', 0, 0, 400, 1), n('boltD', 'Wing bolt', 4, 2, 8, .5), n('insD', 'Threaded insert hole', 5.2, 2, 10, .1), s('gear', 'Belly', 'none', [['none', 'Plain'], ['skid', 'Landing skid'], ['wire', 'Wire landing gear block']])] },
    { title: 'Tail boom', show: p => p.cfg === 'boom', fields: [n('bmOD', 'Boom outer diameter', 10, 4, 40, .5), n('bmID', 'Boom inner diameter', 8, 0, 38, .5)] },
  ] },
  { id: 'printer', title: 'Printer', groups: [
    { title: 'Print volume', fields: [{ ...part('bedSel', 'bed', 'Printer', 'x1', { x: 'bedX', y: 'bedY', z: 'bedZ' }) }, n('bedX', 'Bed width', 256, 80, 1200), n('bedY', 'Bed depth', 256, 80, 1200), n('bedZ', 'Height', 256, 80, 1200), n('bedM', 'Safety margin', 6, 0, 30)] },
    { title: 'Material and slicer', fields: [s('matW', 'Wing and tail', 'lwpla', mats), s('matP', 'Fuselage and mounts', 'petg', mats), n('line', 'Line width', .42, .2, 1.2, .01), n('per', 'Perimeters', 1, 1, 6, 1, ''), n('inf', 'Infill, wing and tail', 4, 0, 100, 1, '%'), n('infP', 'Infill, fuselage parts', 25, 0, 100, 1, '%'), n('flow', 'Average print flow', 6, .5, 40, .5, 'mm³/s', { help: 'Used for the time estimate only.' }), n('kg', 'Filament price', 30, 0, 500, 1, 'per kg')] },
  ] },
];
export const FIELDS = STEPS.flatMap(t => t.groups.flatMap(g => g.fields.map(f => ({ ...f, step: t.id, gshow: g.show }))));
export const DEFAULTS = { name: 'My aircraft', ...Object.fromEntries(FIELDS.map(f => [f.k, f.def])) };

const pick = (lib, key, map) => Object.fromEntries(Object.entries(map).map(([a, k]) => [k, LIB[lib][key][1][a]]));
export function applyPart(field, key) { return { [field.k]: key, ...pick(field.lib, key, field.map) }; }
const parts = o => Object.assign({}, ...Object.entries(o).map(([k, v]) => applyPart(FIELDS.find(f => f.k === k), v)));

export const PRESETS = {
  mini: ['Mini motor glider, 882 mm', { cfg: 'boom', span: 882, rootC: 119, breakC: 113, tipC: 88, breakPct: 66, dih: 8, sweep: 1.5, wash: 1, foilR: 's3021', foilT: 's3021', arm: 400, ailA: 24, ailB: 64, hinge: 'pin', motor: 'nose', pinD: 2, bmOD: 8, bmID: 6, cam: 'none', ...parts({ batSel: 's2', fcSel: 'wmn', gpsSel: 'bn', motSel: 'm14', escSel: 'e12', stSel: 's37', swSel: 's37', bedSel: 'a1m' }) }],
  thermal: ['Thermal glider, 1.5 m', { cfg: 'boom', span: 1500, rootC: 180, breakC: 170, tipC: 110, breakPct: 50, dih: 7, foilR: 'sd7037', foilT: 'sd7037', arm: 680, tail: 'v', cam: 'none', ...parts({ batSel: 's2', fcSel: 'none', gpsSel: 'none', rxSel: 'big' }) }],
  mapper: ['Mapping glider, 1.8 m', { cfg: 'boom', span: 1800, rootC: 230, breakC: 220, tipC: 140, breakPct: 45, dih: 5, foilR: 'clarky', foilT: 'clarky', arm: 760, motor: 'nose', cam: 'belly', bmOD: 16, bmID: 14, ailA: 52, boltD: 5, insD: 6.4, wall: 2, ...parts({ batSel: 'i4', fcSel: 'mat405', gpsSel: 'g25', motSel: 'm28', escSel: 'e60', camSel: 'act', swSel: 'mg90', stSel: 'mg90' }) }],
  smooth: ['Boomless glider, 1.2 m', { cfg: 'fuse', span: 1200, rootC: 165, breakC: 155, tipC: 100, arm: 520, tail: 't', foilR: 'ag35', foilT: 'ag35', cam: 'none', motor: 'none' }],
  trainer: ['RC trainer, 1.2 m', { cfg: 'plane', span: 1200, rootC: 200, breakC: 200, tipC: 180, breakPct: 12, dih: 3, sweep: 0, foilR: 'clarky', foilT: 'clarky', arm: 560, vh: .55, vv: .04, motor: 'nose', gear: 'wire', cam: 'none', ailA: 45, ailC: 25, round: 45, ...parts({ batSel: 's3', motSel: 'm2212', swSel: 'sg90' }) }],
  delta: ['Delta, 700 mm', { cfg: 'delta', span: 700, rootC: 335, breakC: 300, tipC: 95, breakPct: 16, sweep: 38, dih: 0, wash: 0, foilR: 'mh45', foilT: 'mh45', wingPos: 'low', sm: 7, motor: 'rear', cam: 'nose', ailA: 28, ailB: 92, ailC: 20, tfU: 90, tfD: 15, tf: true, ...parts({ batSel: 's3s', motSel: 'm22', swSel: 'slim', fcSel: 'sbm' }) }],
  wing: ['Flying wing, 1 m', { cfg: 'wing', span: 1000, rootC: 240, breakC: 225, tipC: 140, breakPct: 14, sweep: 27, dih: 0, wash: 1.5, foilR: 'mh45', foilT: 'mh45', wingPos: 'low', sm: 7, motor: 'rear', cam: 'nose', ailA: 45, ailB: 95, ailC: 22, tfU: 110, tfD: 20, ...parts({ batSel: 's3s', motSel: 'm22', swSel: 'slim', fcSel: 'sbm' }) }],
};
