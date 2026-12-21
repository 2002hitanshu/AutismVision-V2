import { $, loadMesh } from './core.js';
import './detect.js';
import './network.js';
import './gaze.js';

/* ---------- theme ---------- */
const root = document.documentElement, themeBtn = $('#theme');
function setTheme(t, save) {
  root.dataset.theme = t;
  themeBtn.textContent = t === 'dark' ? 'Light mode' : 'Dark mode';
  if (save) try { localStorage.setItem('av-theme', t); } catch {}
}
setTheme(root.dataset.theme || 'light');
themeBtn.addEventListener('click', () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true));

/* ---------- hero: the 468-point face mesh used by the detector ---------- */
const hero = $('#mesh'), ctx = hero.getContext('2d');
const still = matchMedia('(prefers-reduced-motion: reduce)');
let visible = true, aim = 0, turn = 0;
addEventListener('pointermove', (e) => { aim = (e.clientX / innerWidth - 0.5) * 0.9; }, { passive: true });
loadMesh().then(({ v, e }) => {
  const n = v.length / 3, px = new Float32Array(n), py = new Float32Array(n), pz = new Float32Array(n);
  function draw(t) {
    const dpr = Math.min(devicePixelRatio, 2), w = hero.clientWidth * dpr, h = hero.clientHeight * dpr;
    if (hero.width !== Math.round(w) || hero.height !== Math.round(h)) { hero.width = w; hero.height = h; }
    ctx.clearRect(0, 0, w, h);
    turn += (aim - turn) * 0.05;
    const a = turn + Math.sin(t / 2600) * 0.38, b = Math.sin(t / 3700) * 0.08, k = Math.min(w, h) / 20.5;
    const scan = ((t / 3400) % 1) * 24 - 13;
    for (let i = 0; i < n; i++) {
      const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2] - 1;
      const X = x * Math.cos(a) + z * Math.sin(a), Z = z * Math.cos(a) - x * Math.sin(a);
      px[i] = w / 2 + X * k; py[i] = h / 2 - (y * Math.cos(b) - Z * Math.sin(b) + 0.3) * k; pz[i] = Z;
    }
    ctx.lineWidth = dpr;
    for (const lit of [false, true]) {
      ctx.strokeStyle = lit ? '#fff4d6' : 'rgba(122,178,255,.55)';
      ctx.beginPath();
      for (let i = 0; i < e.length; i += 2) {
        const p = e[i], q = e[i + 1];
        if ((Math.abs(-v[p * 3 + 1] - scan) < 0.7) !== lit) continue;
        ctx.moveTo(px[p], py[p]); ctx.lineTo(px[q], py[q]);
      }
      ctx.stroke();
    }
    ctx.fillStyle = '#d4e7ff';
    for (let i = 0; i < n; i++) if (pz[i] > 0) ctx.fillRect(px[i] - dpr, py[i] - dpr, 2 * dpr, 2 * dpr);
  }
  const loop = (t) => { if (visible && !document.hidden) draw(t); requestAnimationFrame(loop); };
  if (still.matches) { draw(900); addEventListener('resize', () => draw(900)); } else requestAnimationFrame(loop);
  new IntersectionObserver(([x]) => { visible = x.isIntersecting; }).observe(hero);
});
