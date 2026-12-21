/* Left/right gaze from face landmarks. Kept free of the DOM so it can be tested alone. */

/* Two numbers per frame: where the irises sit between the eye corners, and how far the head is turned. */
export function features(p) {
  if (!p || p.length < 478) return null;
  const open = (top, bottom, a, b) => Math.hypot(p[top].x - p[bottom].x, p[top].y - p[bottom].y) / Math.hypot(p[a].x - p[b].x, p[a].y - p[b].y);
  if (open(159, 145, 33, 133) < 0.1 && open(386, 374, 362, 263) < 0.1) return null; // blink
  const between = (i, a, b) => (p[i].x - p[a].x) / (p[b].x - p[a].x);
  return [(between(468, 33, 133) + between(473, 362, 263)) / 2, between(1, 234, 454)];
}

const mean = (rows, k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
const variance = (rows, k, m) => rows.reduce((s, r) => s + (r[k] - m) ** 2, 0) / rows.length;

/* Weighs each feature by how cleanly it separated the two calibration targets. */
export function calibrate(left, right) {
  if (left.length < 10 || right.length < 10) return { ok: false, reason: 'face' };
  const w = [], mid = [];
  let gap = 0, noise = 0;
  for (const k of [0, 1]) {
    const a = mean(left, k), b = mean(right, k);
    const v = (variance(left, k, a) + variance(right, k, b)) / 2 + 1e-5;
    w[k] = (b - a) / v; mid[k] = (a + b) / 2;
    gap += w[k] * (b - a); noise += w[k] ** 2 * v;
  }
  const quality = noise ? gap / Math.sqrt(noise) : 0;
  return { ok: quality >= 2, reason: 'separation', quality, side: (f) => (w[0] * (f[0] - mid[0]) + w[1] * (f[1] - mid[1]) > 0 ? 'right' : 'left') };
}

/* samples: [{ t, look: 'social' | 'geometric' | 'away' }] at a steady rate. */
export function summarise(samples) {
  const count = (k) => samples.filter((s) => s.look === k).length;
  const social = count('social'), geometric = count('geometric'), on = social + geometric;
  let shifts = 0, last = null;
  for (const s of samples) if (s.look !== 'away') { if (last && last !== s.look) shifts++; last = s.look; }
  return {
    enough: samples.length > 0 && on / samples.length >= 0.5,
    social: on ? social / on : 0, geometric: on ? geometric / on : 0,
    tracked: samples.length ? on / samples.length : 0, shifts,
  };
}
