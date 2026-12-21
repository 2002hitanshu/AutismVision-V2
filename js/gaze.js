import { $, faceTracker, openCamera } from './core.js';
import { features, calibrate, summarise } from './gaze-math.js';

const LENGTH = 24000, SWAP = 12000, EVERY = 50;
const room = $('#room'), canvas = $('#scene'), video = $('#gaze-cam'), prompt = $('#prompt'), msg = $('#gaze-msg');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let running = false, cancelled = false, stopCam = null, pointer = 'away';

/* ---------- the two scenes ---------- */
function social(ctx, w, h, t) {
  ctx.fillStyle = '#d4e7ff'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#bfe8cb'; ctx.fillRect(0, h * 0.72, w, h * 0.28);
  const u = Math.min(w / 3.4, h / 3.2);
  [['#014dd5', '#8d5a3b', '#1b1b1b'], ['#e4572e', '#e8b98f', '#5a3218'], ['#7a3fb8', '#c98b5e', '#2b1a10']].forEach(([shirt, skin, hair], i) => {
    const beat = t / 260 + i * 2.1, hop = Math.abs(Math.sin(beat)) * u * 0.22, tilt = Math.sin(beat) * 0.12;
    ctx.save();
    ctx.translate(w * (0.2 + i * 0.3), h * 0.8 - hop); ctx.rotate(tilt);
    ctx.lineCap = 'round'; ctx.lineWidth = u * 0.13;
    ctx.strokeStyle = '#122853';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * u * 0.13, -u * 0.5); ctx.lineTo(s * u * (0.17 + 0.1 * Math.sin(beat)), hop); ctx.stroke(); }
    ctx.strokeStyle = skin;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * u * 0.24, -u * 1.05); ctx.lineTo(s * u * 0.62, -u * (1.2 + 0.4 * Math.sin(beat * 1.5 + s))); ctx.stroke(); }
    ctx.fillStyle = shirt; ctx.beginPath(); ctx.roundRect(-u * 0.29, -u * 1.18, u * 0.58, u * 0.74, u * 0.16); ctx.fill();
    ctx.translate(0, -u * 1.55);
    ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(0, -u * 0.06, u * 0.41, 0, 7); ctx.fill();
    ctx.fillStyle = skin; ctx.beginPath(); ctx.arc(0, u * 0.03, u * 0.36, 0, 7); ctx.fill();
    const glance = Math.sin(t / 900 + i) * u * 0.035, blink = (t + i * 700) % 2900 < 120 ? 0.15 : 1;
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(s * u * 0.13, 0, u * 0.075, u * 0.085 * blink, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#16181d'; ctx.beginPath(); ctx.ellipse(s * u * 0.13 + glance, 0, u * 0.038, u * 0.045 * blink, 0, 0, 7); ctx.fill();
    }
    ctx.fillStyle = '#7d2230'; ctx.beginPath(); ctx.arc(0, u * 0.13, u * (0.1 + 0.03 * Math.sin(beat * 2)), 0, Math.PI); ctx.fill();
    ctx.restore();
  });
}
function geometric(ctx, w, h, t) {
  ctx.fillStyle = '#0b183a'; ctx.fillRect(0, 0, w, h);
  ctx.save(); ctx.translate(w / 2, h / 2);
  const colours = ['#014dd5', '#7ab2ff', '#fff4d6', '#e4572e'], n = 13, big = Math.hypot(w, h) * 0.55;
  for (let i = n; i > 0; i--) {
    const r = ((i + (t / 900) % 1) / n) * big, a = (i % 2 ? 1 : -1) * t / 2600 + i * 0.2;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) ctx.lineTo(Math.cos(a + k * Math.PI / 3) * r, Math.sin(a + k * Math.PI / 3) * r);
    ctx.closePath(); ctx.lineWidth = big / n * 0.42; ctx.strokeStyle = colours[i % 4]; ctx.stroke();
  }
  ctx.restore();
}
function paint(canvas, t, socialLeft) {
  const w = canvas.width = canvas.clientWidth, h = canvas.height = canvas.clientHeight, gap = w * 0.08, pw = (w - gap) / 2;
  const ctx = canvas.getContext('2d');
  [socialLeft ? social : geometric, socialLeft ? geometric : social].forEach((scene, i) => {
    ctx.save(); ctx.translate(i * (pw + gap), 0);
    ctx.beginPath(); ctx.rect(0, 0, pw, h); ctx.clip();
    scene(ctx, pw, h, t); ctx.restore();
  });
}

/* A still of both scenes fills the result area until there is a result. */
const preview = $('#gaze-preview');
new ResizeObserver(() => { if (preview.clientWidth) paint(preview, 5200, true); }).observe(preview);

canvas.addEventListener('pointermove', (e) => {
  const x = e.offsetX / canvas.clientWidth;
  pointer = x < 0.46 ? 'left' : x > 0.54 ? 'right' : 'away';
});
canvas.addEventListener('pointerleave', () => { pointer = 'away'; });

/* ---------- running it ---------- */
const read = (tracker) => features(tracker.detectForVideo(video, performance.now()).faceLandmarks[0]);

async function target(tracker, side) {
  prompt.innerHTML = `<i class="dot ${side}"></i><p></p>`;
  prompt.lastChild.textContent = `Look at the dot on the ${side}`;
  await wait(1100);
  const rows = [];
  for (const end = performance.now() + 1900; performance.now() < end && !cancelled;) { const f = read(tracker); if (f) rows.push(f); await wait(40); }
  return rows;
}

async function start(useCamera) {
  if (running) return;
  running = true; cancelled = false; msg.textContent = ''; msg.classList.remove('error'); $('#gaze-out').hidden = true; preview.hidden = false;
  let side = () => pointer;
  try {
    if (useCamera) {
      msg.textContent = 'Starting the webcam and eye tracker';
      stopCam = await openCamera(video);
      const tracker = await faceTracker('VIDEO');
      msg.textContent = '';
      open();
      const L = await target(tracker, 'left'), R = cancelled ? [] : await target(tracker, 'right');
      if (cancelled) return;
      const cal = calibrate(L, R);
      if (!cal.ok) throw new Error(cal.reason === 'face'
        ? 'Your eyes were not visible for long enough. Face the camera in better light and try again.'
        : 'Left and right looked too similar to tell apart. Sit closer to the screen, move your eyes fully to each dot and try again.');
      side = () => { const f = read(tracker); return f ? cal.side(f) : 'away'; };
    } else open();

    for (const n of [3, 2, 1]) { if (cancelled) return; prompt.innerHTML = '<p></p>'; prompt.lastChild.textContent = `${useCamera ? 'Look' : 'Point the mouse'} wherever you like. Starting in ${n}`; await wait(800); }
    prompt.hidden = true; canvas.hidden = false;
    const samples = await trial(side);
    if (!cancelled) show(samples, useCamera);
  } catch (e) {
    msg.textContent = e.message; msg.classList.add('error');
  } finally { close(); }
}
function trial(side) {
  return new Promise((done) => {
    const socialFirst = Math.random() < 0.5, samples = [], t0 = performance.now();
    let next = 0;
    const frame = () => {
      const t = performance.now() - t0;
      if (cancelled || t >= LENGTH) return done(samples);
      const socialLeft = t < SWAP ? socialFirst : !socialFirst;
      paint(canvas, t, socialLeft);
      if (t >= next) {
        const s = side();
        samples.push({ t, look: s === 'away' ? 'away' : (s === 'left') === socialLeft ? 'social' : 'geometric' });
        next = t + EVERY;
      }
      requestAnimationFrame(frame);
    };
    frame();
  });
}
function open() { room.hidden = false; prompt.hidden = false; canvas.hidden = true; document.body.style.overflow = 'hidden'; $('#stop').focus(); }
function close() {
  stopCam?.(); stopCam = null; running = false;
  if (!room.hidden) { room.hidden = true; document.body.style.overflow = ''; $('#gaze-start').focus({ preventScroll: true }); }
}
const cancel = () => { cancelled = true; };
$('#stop').addEventListener('click', cancel);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && running) cancel(); });
$('#gaze-start').addEventListener('click', () => start(true));
$('#gaze-mouse').addEventListener('click', () => start(false));

function show(samples, useCamera) {
  const r = summarise(samples), p = (v) => Math.round(v * 100);
  if (!r.enough) { msg.textContent = `You were tracked on a scene for only ${p(r.tracked)}% of the time, which is too little to report. Try again.`; msg.classList.add('error'); return; }
  $('#g-social').style.width = `${r.social * 100}%`; $('#g-geo').style.width = `${r.geometric * 100}%`;
  $('#g-social-n').textContent = `${p(r.social)}% people`; $('#g-geo-n').textContent = `${100 - p(r.social)}% shapes`;
  $('#g-facts').textContent = `${useCamera ? 'Gaze' : 'Mouse pointer'} moved between scenes ${r.shifts} ${r.shifts === 1 ? 'time' : 'times'} and was on a scene for ${p(r.tracked)}% of the 24 seconds.`;
  const c = $('#g-time'), ctx = c.getContext('2d');
  c.width = 960; c.height = 40;
  samples.forEach((s, i) => {
    const x0 = (s.t / LENGTH) * c.width, x1 = ((samples[i + 1]?.t ?? LENGTH) / LENGTH) * c.width;
    ctx.fillStyle = { social: '#014dd5', geometric: '#ff8a3d', away: '#9aa6c0' }[s.look];
    ctx.fillRect(Math.round(x0), 0, Math.round(x1) - Math.round(x0), c.height);
  });
  preview.hidden = true; $('#gaze-out').hidden = false;
  $('#gaze-out').scrollIntoView({ block: 'center' });
}
