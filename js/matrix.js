// ---- 3x4 matrices, so each part is meshed once and placed many times
export const M = {
  id: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
  mul(a, b) { const o = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) o.push(a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + (j === 3 ? a[i * 4 + 3] : 0)); return o; },
  move: (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z],
  rx(a) { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]; },
  ry(a) { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]; },
  mirX: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
  mirY: [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0],
  pt: (m, [x, y, z]) => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]],
  chain: (...ms) => ms.reduce((a, b) => M.mul(b, a)),
};
// Steps are ['rx', angle], ['ry', angle], ['move', x, y, z], ['mirY'] or ['mirX'].
export const toMatrix = st => M.chain(M.id, ...st.map(([k, ...a]) => k === 'mirY' ? M.mirY : k === 'mirX' ? M.mirX : M[k](...a)));
