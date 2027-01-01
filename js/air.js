// The places to fly and the air in them: ground height, wind, slope lift, thermals and trees. No drawing here.
const { sin, cos, exp, hypot, floor, min, max, PI, abs, sqrt } = Math, mix = (a, b, t) => a + (b - a) * t, ease = t => { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
export const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const hash = (x, y) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; n = Math.imul(n ^ n >>> 13, 1274126177); return ((n ^ n >>> 16) >>> 0) / 4294967296; };
export const noise = (x, y) => { const i = floor(x), j = floor(y), u = ease(x - i), v = ease(y - j); return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v) * 2 - 1; };
const fbm = (x, y, n = 4) => { let a = 1, s = 0; for (let i = 0; i < n; i++) { s += a * noise(x, y); x = x * 2.03 + 17; y = y * 2.03 - 9; a *= .5; } return s; };

// Ground height for each place. The pilot stands near the origin, and the aircraft starts towards -x.
export const SITES = {
  field: { h: (x, y) => { const r = hypot(x * .8, y), far = ease((r - 260) / 900); return fbm(x / 130, y / 130, 2) * .5 * ease((r - 60) / 160) + far * (26 + 46 * fbm(x / 520 + 3, y / 520, 4)); }, trees: 1, runway: true },
  ridge: { h: (x, y) => { const e = x + 34 * sin(y / 210) + 12 * fbm(y / 90, 3, 2), up = ease((e + 150) / 155); return 78 * up - 78 + fbm(x / 60, y / 60, 3) * 2.2 * (up > .98 ? .25 : 1) + ease((hypot(x, y) - 700) / 900) * 40 * (1 + fbm(x / 400, y / 400, 3)); }, trees: .45 },
  coast: { h: (x, y) => { const e = x + 18 * sin(y / 140) + 9 * fbm(y / 46, 7, 3), up = ease((e + 52) / 46); return 44 * up - 47 + fbm(x / 40, y / 40, 3) * 1.1 * up + ease((x - 250) / 700) * 30 * (1 + fbm(x / 300, y / 300, 3)); }, sea: -44, trees: .25 },
  alps: { h: (x, y) => { const r = hypot(x, y), pk = 1 - abs(fbm(x / 620 + 1.7, y / 620 - 4.2, 5)) / 1.5, knoll = exp(-((x - 10) ** 2 + y * y) / 9000); return mix(pk * pk * 420 - 250, 96, knoll) - 96 + ease((-x) / 400) * -60 * (1 - knoll) + min(0, 0 * r); }, trees: .6 },
};
export function place(o = {}) {
  const { site = 'field', wind = 3, dir = 'ahead', rough = 'light', thermals = 'none', seed = 11 } = o, Z = SITES[site], z0 = Z.h(0, 0), sea = Z.sea != null ? Z.sea - z0 : null, raw = (x, y) => Z.h(x, y) - z0;
  const ground = (x, y) => { const h = raw(x, y); return sea != null && h < sea ? sea : h; }, normal = (x, y, e = .5) => { const a = (ground(x - e, y) - ground(x + e, y)) / (2 * e), b = (ground(x, y - e) - ground(x, y + e)) / (2 * e), l = hypot(a, b, 1); return [a / l, b / l, 1 / l]; };
  const an = { ahead: 0, left: PI / 2, right: -PI / 2, behind: PI, angled: PI / 4 }[dir] ?? 0, W = [cos(an) * wind, sin(an) * wind], R = rng(seed), lvl = { none: 0, light: .35, bumpy: 1, rough: 2.2 }[rough] ?? 0, sig = lvl * (.25 + wind * .13);
  // Trees, kept clear of the pilot and the flying line
  const trees = [], cell = new Map(), key = (x, y) => `${floor(x / 24)},${floor(y / 24)}`; for (let i = 0; i < 2600 * Z.trees; i++) { const r = 70 + 900 * R() ** .8, a = R() * 2 * PI, x = r * cos(a), y = r * sin(a), h = raw(x, y); if ((sea != null && h < sea + 3) || (abs(y) < 62 && x > -330 && x < 190) || fbm(x / 95, y / 95, 2) < .08 || normal(x, y, 3)[2] < .72) continue; if (site === 'alps' && h > 60) continue; const t = { x, y, z: h, s: 5 + 6 * R(), pine: site === 'alps' ? 1 : R() < .35 ? 1 : 0, a: R() }; trees.push(t); const k = key(x, y); cell.has(k) ? cell.get(k).push(t) : cell.set(k, [t]); }
  // Thermals drift with the wind and are born again upwind
  const top = { none: 0, weak: 1.3, medium: 2.6, strong: 4.5 }[thermals] ?? 0, cores = top ? Array.from({ length: 9 }, () => ({ x: (R() - .5) * 900, y: (R() - .5) * 900, r: 26 + 30 * R(), w: top * (.6 + .6 * R()), t: R() * 300, life: 260 + 200 * R() })) : [];
  const core = (c, t) => { const a = (t + c.t) % c.life, f = Math.sin(PI * a / c.life), wr = v => ((v + 600) % 1200 + 1200) % 1200 - 600; return { x: wr(c.x + W[0] * .7 * t), y: wr(c.y + W[1] * .7 * t), r: c.r, w: c.w * f }; };
  const gust = [0, 0, 0]; let gt = 0;
  const air = (p, t) => {
    const g = ground(p[0], p[1]), agl = max(0, p[2] - g), shear = agl > 30 ? 1 : .55 + .45 * sqrt(agl / 30); while (gt < t) { gt += .01; for (let i = 0; i < 3; i++) gust[i] += -gust[i] * .01 / (i === 2 ? .8 : 1.6) + sig * (Math.random() - .5) * 2 * sqrt(.01) * 1.9; } if (gt > t + 1) gt = t;
    let w = 0; if (wind > 0) { const e = 14, sx = (ground(p[0] + e, p[1]) - ground(p[0] - e, p[1])) / (2 * e), sy = (ground(p[0], p[1] + e) - ground(p[0], p[1] - e)) / (2 * e), s = W[0] * sx + W[1] * sy, lee = s < 0 ? .7 : 1; w += Math.max(-.7 * wind, Math.min(.75 * wind, s)) * lee * exp(-agl / 75) * min(1, .25 + agl / 6); }
    for (const c of cores) { const q = core(c, t), d2 = ((p[0] - q.x) ** 2 + (p[1] - q.y) ** 2) / (q.r * q.r); if (d2 < 9) w += q.w * (1 - d2) * exp(-d2) * min(1, agl / 25) * max(0, 1 - agl / 600); }
    const k = min(1, .3 + agl / 15); return [W[0] * shear + gust[0] * k, W[1] * shear + gust[1] * k, w + gust[2] * k * .7];
  };
  const hit = (p, half) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const t of cell.get(key(p[0] + i * 24, p[1] + j * 24)) || []) { const dz = p[2] - t.z; if (dz > t.s || dz < 0) continue; const r = (dz < t.s * .22 ? .3 : t.s * .24 * (t.pine ? 1.25 * (1 - dz / t.s) : 1)) + half * .25; if (hypot(p[0] - t.x, p[1] - t.y) < r) return t; } return null; };
  return { site, ground, normal, air, hit, trees, sea, wind: W, speed: wind, rough: sig, cores: t => cores.map(c => core(c, t)), water: sea == null ? null : (x, y) => raw(x, y) < sea, runway: !!Z.runway };
}
