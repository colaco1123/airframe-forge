// Controls: an RC radio in USB joystick mode, a gamepad, the keyboard or touch sticks. All give roll, pitch, yaw from -1 to 1 and throttle from 0 to 1.
const { abs, max, min, sign } = Math, clamp = (v, a, b) => max(a, min(b, v)), KEY = 'airframe-forge-radio';
export const LAYOUT = { 1: { lx: 'yaw', ly: 'pitch', rx: 'roll', ry: 'thr' }, 2: { lx: 'yaw', ly: 'thr', rx: 'roll', ry: 'pitch' }, 3: { lx: 'roll', ly: 'pitch', rx: 'yaw', ry: 'thr' }, 4: { lx: 'roll', ly: 'thr', rx: 'yaw', ry: 'pitch' } };
const KEYS = { ArrowLeft: ['roll', -1], ArrowRight: ['roll', 1], ArrowDown: ['pitch', 1], ArrowUp: ['pitch', -1], KeyA: ['yaw', -1], KeyD: ['yaw', 1], KeyW: ['thr', 1], KeyS: ['thr', -1] };
const ACTS = { Space: 'launch', KeyR: 'again', KeyC: 'camera', KeyM: 'mode', KeyP: 'pause', Escape: 'leave' };
export const fraction = (m, v) => { const d = (v - m.c) * m.s, r = m.s > 0 ? m.hi - m.c : m.c - m.lo, o = m.s > 0 ? m.c - m.lo : m.hi - m.c; return d >= 0 ? clamp(d / (r || 1), 0, 1) : clamp(d / (o || 1), -1, 0); };
export class Radio {
  constructor(act) { this.act = act; this.v = { roll: 0, pitch: 0, yaw: 0, thr: 0 }; this.keys = new Set(); this.touch = { lx: 0, ly: 0, rx: 0, ry: 0, on: false }; this.src = 'keys'; this.maps = {}; try { this.maps = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* private mode */ } this.prev = []; this.blocked = false;
    this.kd = e => { if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return; if (KEYS[e.code]) { this.keys.add(e.code); this.src = 'keys'; e.preventDefault(); } else if (ACTS[e.code] && !e.repeat && !(e.code === 'Space' && e.target.tagName === 'BUTTON')) { e.preventDefault(); act(ACTS[e.code]); } }; this.ku = e => this.keys.delete(e.code); this.bl = () => this.keys.clear(); }
  on() { addEventListener('keydown', this.kd); addEventListener('keyup', this.ku); addEventListener('blur', this.bl); } off() { removeEventListener('keydown', this.kd); removeEventListener('keyup', this.ku); removeEventListener('blur', this.bl); this.keys.clear(); }
  pads() { try { const l = [...(navigator.getGamepads?.() || [])].filter(g => g && g.connected && g.axes.length >= 2); this.blocked = false; return l; } catch { this.blocked = true; return []; } }
  pad() { const l = this.pads(); return l.find(g => this.maps[g.id]) || l.find(g => g.mapping !== 'standard' && g.axes.length >= 4) || l[0] || null; }
  known(g) { return !!this.maps[g.id] || g.mapping === 'standard'; }
  store(g, m) { this.maps[g.id] = m; try { localStorage.setItem(KEY, JSON.stringify(this.maps)); } catch { /* private mode */ } }
  forget(g) { delete this.maps[g.id]; try { localStorage.setItem(KEY, JSON.stringify(this.maps)); } catch { /* private mode */ } }
  read(dt, o) { // o: { input, sticks }
    const g = o.input === 'auto' || o.input === 'pad' ? this.pad() : null, v = this.v; if (g) { const moved = g.axes.some((a, i) => abs(a - (this.prev[i] ?? a)) > .04) || g.buttons.some(b => b.pressed); if (moved) this.src = 'pad'; this.prev = [...g.axes]; } else if (this.src === 'pad') this.src = 'keys'; if (this.touch.on && o.input !== 'pad') this.src = 'touch';
    const src = o.input === 'auto' ? this.src : o.input, L = LAYOUT[o.sticks] || LAYOUT[2];
    if (src === 'pad' && g) { const m = this.maps[g.id], dz = a => abs(a) < .04 ? 0 : a; if (m) { for (const k of ['roll', 'pitch', 'yaw']) v[k] = m[k] ? dz(fraction(m[k], g.axes[m[k].i])) : 0; if (m.thr) v.thr = max(0, fraction(m.thr, g.axes[m.thr.i])); this.switches(g, m); }
      else if (g.mapping === 'standard') { const a = { lx: g.axes[0], ly: g.axes[1], rx: g.axes[2], ry: g.axes[3] }; for (const [s, k] of Object.entries(L)) { const q = dz(abs(a[s] || 0) < .09 ? 0 : a[s]); if (k === 'thr') v.thr = clamp(v.thr - q * dt * .9, 0, 1); else v[k] = q; } const B = { 0: 'launch', 1: 'mode', 2: 'camera', 3: 'again', 9: 'pause' }; for (const [i, a] of Object.entries(B)) { const d = !!g.buttons[i]?.pressed; if (d && !this['b' + i]) this.act(a); this['b' + i] = d; } }
      else { const at = i => dz(clamp(g.axes[i] || 0, -1, 1)); v.roll = at(0); v.pitch = -at(1); v.thr = (clamp(g.axes[2] ?? -1, -1, 1) + 1) / 2; v.yaw = at(3); } }
    else if (src === 'touch') { const t = this.touch; for (const [s, k] of Object.entries(L)) if (k === 'thr') v.thr = (t[s] + 1) / 2; else v[k] = k === 'pitch' ? -t[s] : t[s]; }
    else { const want = { roll: 0, pitch: 0, yaw: 0, thr: 0 }; for (const c of this.keys) { const [k, d] = KEYS[c]; want[k] += d; } v.thr = clamp(v.thr + want.thr * dt * .7, 0, 1); for (const k of ['roll', 'pitch', 'yaw']) { const e = want[k] - v[k]; v[k] += sign(e) * min(abs(e), dt * (want[k] ? 3.2 : 6)); } }
    this.now = src; return v;
  }
  switches(g, m) { for (const k of ['mode', 'again']) { const q = m[k]; if (!q) continue; if (q.b != null) { const d = !!g.buttons[q.b]?.pressed; if (d && !this['s' + k]) this.act(k); this['s' + k] = d; } else { const a = g.axes[q.i], z = a < q.lo + (q.hi - q.lo) * .25 ? 0 : a > q.lo + (q.hi - q.lo) * .75 ? 2 : 1; if (this['z' + k] !== undefined && this['z' + k] !== z) { if (k === 'mode') this.act('mode:' + (q.s < 0 ? 2 - z : z)); else if (z === (q.s < 0 ? 0 : 2)) this.act(k); } this['z' + k] = z; } } }
}
// Learning a radio, one question at a time. feed() is called with the axes and buttons many times a second and moves on by itself.
export const ASK = [['rest', 'Centre the sticks and pull the throttle all the way down. Then press Next.'], ['range', 'Move both sticks slowly around their edges a few times. Leave the throttle down at the end, then press Next.'], ['thr', 'Push the throttle all the way up.'], ['roll', 'Push the roll stick fully to the right.'], ['pitch', 'Pull the pitch stick fully back, towards you.'], ['yaw', 'Push the yaw stick fully to the right.'], ['mode', 'Put the switch for the flight mode where you want Angle, then flip it to where you want Acro. Or press Skip.'], ['again', 'Flip the switch or press the button you want for starting again, or press Skip.']];
export class Learn {
  constructor() { this.n = 0; this.map = {}; this.held = 0; this.wait = false; this.done = false; } get step() { return ASK[this.n][0]; }
  next() { const k = this.step; if (k === 'rest') { if (!this.last) return; this.c = [...this.last]; this.lo = [...this.last]; this.hi = [...this.last]; } if (k === 'range' && this.hi.filter((h, i) => h - this.lo[i] > .5).length < 3) return 'Only some of the sticks moved. Move both sticks all the way around, then press Next.'; this.go(); }
  go() { this.held = 0; this.wait = true; this.base = [...this.last]; this.btn = this.lastB; if (this.n === ASK.length - 1) this.done = true; else this.n++; }
  skip() { this.go(); }
  feed(axes, buttons, dt) {
    this.last = [...axes]; this.lastB = buttons.map(b => b.pressed ?? b); const k = this.step; if (k === 'rest') return; axes.forEach((a, i) => { this.lo[i] = min(this.lo[i], a); this.hi[i] = max(this.hi[i], a); }); if (k === 'range') return;
    const used = Object.values(this.map).map(m => m.i), sw = k === 'mode' || k === 'again'; if (sw) { const b = this.lastB.findIndex((p, i) => p && !this.btn?.[i]); if (b >= 0) { this.map[k] = { b }; return this.go(); } const i = axes.findIndex((a, i) => !used.includes(i) && abs(a - this.base[i]) > .5); if (i >= 0) { this.map[k] = { i, s: 1, lo: min(-1, this.lo[i]), hi: max(1, this.hi[i]), c: 0 }; if (k === 'mode') this.map[k].s = axes[i] > this.base[i] ? 1 : -1; return this.go(); } return; }
    const d = axes.map((a, i) => used.includes(i) ? 0 : (a - this.c[i]) / max(.3, this.hi[i] - this.c[i], this.c[i] - this.lo[i])); let j = 0; d.forEach((v, i) => { if (abs(v) > abs(d[j])) j = i; }); if (this.wait) { if (abs(d[j]) < .35) this.wait = false; return; }
    if (abs(d[j]) > .75) { this.held = this.hj === j ? this.held + dt : 0; this.hj = j; if (this.held > .35) { this.map[k] = { i: j, s: sign(d[j]), c: this.c[j], lo: this.lo[j], hi: this.hi[j] }; this.go(); } } else this.held = 0;
  }
  result() { const m = {}; for (const [k, q] of Object.entries(this.map)) m[k] = q.b != null ? q : { ...q, lo: k === 'mode' || k === 'again' ? q.lo : this.lo[q.i], hi: k === 'mode' || k === 'again' ? q.hi : this.hi[q.i] }; return m; }
}
