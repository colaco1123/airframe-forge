// The 3D view: live preview, finished CAD, exploded parts and print plates.
import * as T from '../vendor/three/three.module.js';
import { OrbitControls } from '../vendor/three/OrbitControls.js';

const COL = { skin: 0xeceff0, move: 0xf06a2a, part: 0x6b808d, carbon: 0x23292d, elec: 0x2f8f6b, bat: 0xc9a227, motor: 0x49545c, prop: 0x8b979e };
const mat4 = m => new T.Matrix4().set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11], 0, 0, 0, 1);

export class View {
  constructor(el) {
    this.el = el; this.r = new T.WebGLRenderer({ antialias: true, alpha: true }); this.r.setPixelRatio(Math.min(devicePixelRatio, 2)); el.prepend(this.r.domElement); this.r.domElement.setAttribute('aria-hidden', 'true');
    this.scene = new T.Scene(); this.cam = new T.PerspectiveCamera(32, 1, 5, 40000); this.cam.up.set(0, 0, 1);
    this.ctl = new OrbitControls(this.cam, this.r.domElement); this.ctl.enableDamping = false; this.ctl.addEventListener('change', () => this.draw());
    this.scene.add(new T.HemisphereLight(0xffffff, 0x8a979c, 2.1)); const k = new T.DirectionalLight(0xffffff, 2.2); k.position.set(-3, -4, 8); const f = new T.DirectionalLight(0xffffff, .7); f.position.set(4, 5, -2); this.scene.add(k, f);
    this.air = new T.Group(); this.marks = new T.Group(); this.plate = new T.Group(); this.inside = new T.Group(); this.scene.add(this.air, this.inside, this.marks, this.plate);
    this.mode = 'air'; this.xray = false; this.stick = { roll: 0, pitch: 0, yaw: 0 }; this.boom = 0; this.first = true; this.mats = {};
    new ResizeObserver(() => this.size()).observe(el); this.size();
  }
  size() { const { clientWidth: w, clientHeight: h } = this.el; if (!w || !h) return; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); if (this.span) this.frame(this.lastDir); else this.draw(); }
  draw() { if (this.q) return; this.q = requestAnimationFrame(() => { this.q = 0; this.r.render(this.scene, this.cam); }); }
  mat(k) { return this.mats[k] ??= new T.MeshStandardMaterial({ color: COL[k], roughness: k === 'carbon' ? .35 : .72, metalness: 0, side: T.DoubleSide, transparent: k === 'prop', opacity: k === 'prop' ? .18 : 1, depthWrite: k !== 'prop' }); }
  clear(g) { g.traverse(o => o.geometry?.dispose()); g.clear(); }
  look(on) { this.xray = on; for (const k of ['skin', 'move', 'part']) { const m = this.mat(k); m.transparent = on; m.opacity = on ? (k === 'part' ? .28 : .2) : 1; m.depthWrite = !on; m.needsUpdate = true; } this.vis(); }
  vis() { const a = this.mode === 'air'; this.air.visible = a; this.plate.visible = !a; this.marks.visible = a && this.xray; this.inside.visible = a; this.inside.children.forEach(o => { o.visible = o.userData.out ? !this.boom : this.xray && !this.boom; }); this.draw(); }
  preview(list) {
    this.clear(this.air); this.parts = null;
    for (const { kind, pos, idx } of list) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); this.air.add(new T.Mesh(g, this.mat(kind))); }
    this.vis();
  }
  innards(list, D) {
    this.clear(this.inside); this.clear(this.marks);
    for (const o of list) {
      let m;
      if (o.box) { const [x, y, z, l, w, h] = o.box; m = new T.Mesh(new T.BoxGeometry(l, w, h), this.mat(o.kind)); m.position.set(x, y, z); }
      else if (o.rod) { const [a, b, r] = o.rod, A = new T.Vector3(...a), B = new T.Vector3(...b), d = B.clone().sub(A); m = new T.Mesh(new T.CylinderGeometry(r, r, d.length(), 20), this.mat(o.kind)); m.position.copy(A).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()); }
      else { const [x, y, z, r] = o.disc; m = new T.Mesh(new T.CircleGeometry(r, 48), this.mat('prop')); m.position.set(x, y, z); m.rotation.y = Math.PI / 2; }
      m.userData.out = o.out || ['motor', 'prop'].includes(o.kind); this.inside.add(m);
    }
    const r = Math.max(5, D.p.span * .009), ball = (x, c) => { const m = new T.Mesh(new T.SphereGeometry(r, 24, 16), new T.MeshBasicMaterial({ color: c, depthTest: false })); m.position.set(x, 0, D.cgz); m.renderOrder = 5; this.marks.add(m); }; ball(D.cg, 0xd4304a); ball(D.np, 0x2b6cd4);
    this.span = D.p.span; this.box = new T.Box3(new T.Vector3(-20, -D.p.span / 2, -D.pod.H), new T.Vector3(D.tail ? D.tail.boomB : Math.max(D.G.end, D.xw + D.wing.P.xle(D.wing.h) + D.wing.P.chord(D.wing.h)), D.p.span / 2, D.pod.H * 1.6)); this.D = D;
    if (this.first) { this.first = false; this.frame(); } this.vis();
  }
  cad(parts) {
    this.clear(this.air); this.parts = [];
    for (const q of parts) {
      if (q.hidden) continue; const g = new T.Group(), base = mat4(q.air), k = q.mat === 'P' || q.mat === 'Y' ? 'part' : 'skin', c = new T.Vector3(...q.c); g.matrixAutoUpdate = false;
      for (const b of q.meshes) { const e = new T.BufferGeometry(); e.setAttribute('position', new T.BufferAttribute(b.v, 3)); e.setAttribute('normal', new T.BufferAttribute(b.n, 3)); e.setIndex(new T.BufferAttribute(b.t, 1)); const m = new T.Mesh(e, this.mat(b.axis ? 'move' : k)); m.matrixAutoUpdate = false; m.userData = { ...b, v: 0, n: 0, t: 0, mir: q.mirrored }; g.add(m); }
      this.air.add(g); this.parts.push({ g, base, c, q });
    }
    this.pose(); this.vis();
  }
  pose() { // exploded offset and control movement
    if (!this.parts) return; const D = this.D, C = new T.Vector3(D.xw + D.p.rootC * .4, 0, 0), tl = !D.tail, v = !!D.tail?.v;
    for (const { g, base, c, q } of this.parts) {
      const d = c.clone().sub(C).multiplyScalar(this.boom * .6); if (q.group === 'Wing') d.z += this.boom * D.p.span * .07 * (D.pod.low ? -1 : 1); if (/Hatch/.test(q.name)) d.z += this.boom * D.p.span * .1; if (/tray/.test(q.name)) d.z -= this.boom * D.p.span * .1; if (/joiner/i.test(q.name)) d.z += this.boom * D.p.span * .05;
      g.matrix.makeTranslation(d.x, d.y, d.z).multiply(base); g.matrixWorldNeedsUpdate = true;
      for (const m of g.children) { const u = m.userData; if (!u.axis) continue; const s = this.stick, side = u.mir || u.left ? -1 : 1, a = (u.kind === 'ail' ? side * s.roll + (tl ? s.pitch : 0) : u.kind === 'elev' ? s.pitch + (v ? side * s.yaw : 0) : s.yaw), k = Math.max(-1, Math.min(1, a)) * D.p.defl * Math.PI / 180, A = new T.Vector3(...u.axis[0]), ax = new T.Vector3(...u.axis[1]).sub(A).normalize(); m.matrix.makeTranslation(A.x, A.y, A.z).multiply(new T.Matrix4().makeRotationAxis(ax, k)).multiply(new T.Matrix4().makeTranslation(-A.x, -A.y, -A.z)); m.matrixWorldNeedsUpdate = true; }
    }
    this.draw();
  }
  plates(list, p) {
    this.clear(this.plate); const n = Math.ceil(Math.sqrt(list.length)), gx = p.bedX + 40, gy = p.bedY + 40;
    list.forEach((pl, i) => { const g = new T.Group(); g.position.set((i % n) * gx, -Math.floor(i / n) * gy, 0); const bed = new T.Mesh(new T.BoxGeometry(p.bedX, p.bedY, 3), new T.MeshStandardMaterial({ color: 0x77858c, roughness: .9 })); bed.position.set(p.bedX / 2, p.bedY / 2, -1.6); const e = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(p.bedX, p.bedY, p.bedZ)), new T.LineBasicMaterial({ color: 0x9aa7ad, transparent: true, opacity: .5 })); e.position.set(p.bedX / 2, p.bedY / 2, p.bedZ / 2); g.add(bed, e);
      for (const it of pl.items) for (const b of it.q.meshes) { const q = new T.BufferGeometry(); q.setAttribute('position', new T.BufferAttribute(b.v, 3)); q.setAttribute('normal', new T.BufferAttribute(b.n, 3)); q.setIndex(new T.BufferAttribute(b.t, 1)); const m = new T.Mesh(q, this.mat(b.axis ? 'move' : it.q.mat === 'P' ? 'part' : 'skin')); m.matrixAutoUpdate = false; m.matrix.copy(mat4(it.m)).multiply(mat4(it.q.printM)); g.add(m); } this.plate.add(g); });
    this.pbox = new T.Box3(new T.Vector3(0, -(Math.ceil(list.length / n) - 1) * gy, 0), new T.Vector3((n - 1) * gx + p.bedX, p.bedY, p.bedZ));
  }
  frame(dir = [-.72, -.95, .62]) {
    this.lastDir = dir; const b = this.mode === 'air' ? this.box : this.pbox; if (!b) return; const c = b.getCenter(new T.Vector3()), d = new T.Vector3(...dir).normalize(), up = Math.abs(d.z) > .99 ? new T.Vector3(-1, 0, 0) : new T.Vector3(0, 0, 1), rt = new T.Vector3().crossVectors(d, up).normalize(), u = new T.Vector3().crossVectors(rt, d), t = Math.tan(this.cam.fov * Math.PI / 360); let k = 0;
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) { const q = new T.Vector3(x, y, z).sub(c); k = Math.max(k, Math.max(Math.abs(q.dot(rt)) / this.cam.aspect, Math.abs(q.dot(u))) / t + q.dot(d)); }
    k *= this.boom ? 1.45 : 1.06; this.cam.position.copy(c).addScaledVector(d, k); if (Math.abs(d.z) > .99) this.cam.position.x += k * .001; this.ctl.target.copy(c); this.ctl.update(); this.draw();
  }
}
