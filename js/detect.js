import { $, SIZE, ask, faceTracker, loadMesh, openCamera } from './core.js';
import { adultRank, CLOSE, HIGH } from './reference.js';

const status = $('#status'), bar = $('#bar'), stage = $('#stage'), view = $('#view'), video = $('#cam');
const camBtn = $('#cam-btn'), out = $('#result');
let job = 0, stopCam = null;

const say = (text, bad) => { status.textContent = text; status.classList.toggle('error', !!bad); };
const progress = (v) => { bar.hidden = v === null; if (v !== null) bar.value = v; };

/* ---------- getting a picture ---------- */
async function load(blob) {
  if (!blob) return;
  if (blob.type && !blob.type.startsWith('image/')) return say('That file is not an image. Choose a JPG, PNG or WebP.', true);
  if (blob.size > 30e6) return say('That image is over 30 MB. Choose a smaller one.', true);
  let bmp;
  try { bmp = await createImageBitmap(blob); }
  catch { return say('Your browser cannot open that image. Save it as JPG or PNG and try again.', true); }
  closeCam();
  analyse(bmp, bmp.width, bmp.height);
}
function closeCam() {
  stopCam?.(); stopCam = null;
  video.hidden = true; stage.classList.remove('live');
  camBtn.textContent = 'Use the webcam';
}
camBtn.addEventListener('click', async () => {
  if (stopCam) {
    const c = document.createElement('canvas');
    c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext('2d').drawImage(video, 0, 0);
    closeCam();
    return analyse(c, c.width, c.height);
  }
  camBtn.disabled = true;
  try {
    job++; progress(null);
    stopCam = await openCamera(video);
    video.hidden = false; stage.classList.add('live');
    camBtn.textContent = 'Take the photo';
    say('Face the camera in even light, then take the photo.');
  } catch (e) { say(e.message, true); }
  camBtn.disabled = false;
});
$('#file').addEventListener('change', (e) => { load(e.target.files[0]); e.target.value = ''; });
const drop = $('#drop');
for (const e of ['dragenter', 'dragover']) drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); });
for (const e of ['dragleave', 'drop']) drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.remove('over'); });
drop.addEventListener('drop', (e) => load(e.dataTransfer.files[0]));
document.addEventListener('paste', (e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) load(f); });

/* ---------- preparing the face ---------- */
export function crop(src, box, { zoom = 1, flip = false, light = 1 } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const side = box.side / zoom, x = box.x + (box.side - side) / 2, y = box.y + (box.side - side) / 2;
  if (flip) { ctx.translate(SIZE, 0); ctx.scale(-1, 1); }
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.imageSmoothingQuality = 'high';
  if (light !== 1) ctx.filter = `brightness(${light})`;
  ctx.drawImage(src, x, y, side, side, 0, 0, SIZE, SIZE);
  return c;
}
export const bytes = (c) => c.getContext('2d').getImageData(0, 0, SIZE, SIZE).data;

export function faceBox(points, w, h) {
  const xs = points.map((p) => p.x * w), ys = points.map((p) => p.y * h);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const side = Math.min(1.4 * Math.max(x1 - x0, y1 - y0), w, h);
  const at = (mid, max) => Math.max(0, Math.min(max - side, mid - side / 2));
  return { x: at((x0 + x1) / 2, w), y: at((y0 + y1) / 2 - side * 0.05, h), side, height: y1 - y0 };
}

/* Hides the face itself and leaves hair, clothes and background. */
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
function coverFace(src, box, points, w, h) {
  const c = crop(src, box), ctx = c.getContext('2d'), k = SIZE / box.side;
  ctx.fillStyle = '#808080'; ctx.beginPath();
  for (const i of OVAL) ctx.lineTo((points[i].x * w - box.x) * k, (points[i].y * h - box.y) * k);
  ctx.fill();
  return c;
}

async function drawFace(src, w, h, points) {
  const k = Math.min(1, 900 / Math.max(w, h));
  view.width = Math.round(w * k); view.height = Math.round(h * k);
  const ctx = view.getContext('2d');
  ctx.drawImage(src, 0, 0, view.width, view.height);
  stage.classList.add('has-photo');
  if (!points) return;
  const { e } = await loadMesh();
  ctx.strokeStyle = 'rgba(212,231,255,.75)'; ctx.lineWidth = Math.max(0.6, view.width / 900);
  ctx.beginPath();
  for (let i = 0; i < e.length; i += 2) {
    const a = points[e[i]], b = points[e[i + 1]];
    ctx.moveTo(a.x * view.width, a.y * view.height); ctx.lineTo(b.x * view.width, b.y * view.height);
  }
  ctx.stroke();
}

/* ---------- the pipeline ---------- */
export const VERSIONS = [
  {}, { flip: true }, { zoom: 1.12 }, { zoom: 1.12, flip: true },
  { light: 1.2 }, { light: 1.2, flip: true }, { light: 0.8 }, { light: 0.8, flip: true },
];
const pct = (v) => Math.round(v * 100);

async function analyse(src, w, h) {
  const mine = ++job, live = () => mine === job;
  out.hidden = true; $('#waiting').hidden = false;
  try {
    await drawFace(src, w, h);
    say('Looking for a face'); progress(0);
    const faces = (await faceTracker('IMAGE')).detect(src).faceLandmarks;
    if (!live()) return;
    if (!faces.length) {
      const side = Math.min(w, h);
      publish(crop(src, { x: (w - side) / 2, y: (h - side) / 2, side }));
      progress(null);
      return say('No face found, so the classifier did not run. Try a clear, front-facing photo.', true);
    }
    const all = faces.map((p) => ({ p, box: faceBox(p, w, h) })).sort((a, b) => b.box.side - a.box.side);
    const { p, box } = all[0];
    await drawFace(src, w, h, p);
    const face = crop(src, box);
    publish(face);

    say('Loading the classifier');
    const { scores } = await ask('face', { crops: [...VERSIONS.map((v) => bytes(crop(src, box, v))), bytes(coverFace(src, box, p, w, h))] }, ({ download: d }) => {
      if (!live()) return;
      progress(d); say(d < 1 ? `Downloading the classifier, ${pct(d)}%` : 'Scoring eight versions of the face');
    });
    if (!live()) return;
    say('Finding which regions drove the score');
    const { map } = await ask('explain', { pixels: bytes(face) }, ({ step }) => live() && progress(step));
    if (!live()) return;

    show({ face, map, covered: scores.pop(), scores });
    progress(null);
    say(`Analysis complete.${faces.length > 1 ? ' Several faces were found, so the largest was used.' : ''}${box.height < 90 ? ' The face is small in this photo, so the result is less stable.' : ''}`);
  } catch (e) {
    if (live()) { progress(null); say(`The analysis stopped: ${e.message}. Check your connection and try again.`, true); }
  }
}

/* ---------- the headline ---------- */
let last = null;
const who = $('#who');
function headline() {
  if (!last) return;
  const adult = who.value === 'adult', mean = last.reduce((a, b) => a + b) / last.length, raw = pct(mean);
  const agree = Math.max(last.filter((s) => s > 0.5).length, last.filter((s) => s <= 0.5).length);
  const rank = adultRank(mean), below = Math.min(99, Math.round(rank));
  let title, meaning, answer;
  if (adult) {
    title = rank > HIGH ? 'Higher score than most adults' : rank >= CLOSE ? 'Too close to call' : 'Nothing unusual';
    meaning = rank > HIGH ? `This photo scored higher than ${below} of every 100 ordinary adults we compared it with.`
      : rank >= CLOSE ? `This photo scored higher than about ${below} of every 100 ordinary adults. That is near the edge of the usual range, and our comparison group is too small to say which side it falls on.`
        : 'This photo scored within the usual range for ordinary adults.';
    answer = rank >= CLOSE ? 'No. Some ordinary adults always score this high. Lighting, blur, hair and background can raise the score too, so another photo may give a different result.'
      : 'No, and a usual score does not rule it out either. The model cannot tell from a photo.';
  } else {
    // One stray version is tolerated; two or more means the answer is not stable.
    title = agree < 7 ? 'No clear answer' : mean > 0.5 ? 'The model leans towards “autistic”' : 'The model leans towards “non-autistic”';
    meaning = agree < 7 ? 'Small edits to the photo changed the model’s answer, so it cannot be relied on.'
      : `The model gave this photo ${raw} out of 100, where 100 is its “autistic” label.`;
    answer = 'No. We have not been able to check this model on children, and it wrongly labelled 70% of ordinary adults as autistic.';
  }
  $('#verdict').textContent = title;
  $('#meaning').textContent = meaning;
  $('#answer').textContent = answer;
  const at = Math.min(99, Math.max(1, adult ? rank : raw));
  $('#needle').style.left = `${at}%`;
  $('#needle').classList.toggle('low', at < 50); // keeps the label inside the card
  $('#gauge').classList.toggle('adult', adult);
  $('#end-lo').textContent = adult ? 'Lowest adult score' : 'Non-autistic label'; $('#end-hi').textContent = adult ? 'Highest adult score' : 'Autistic label';
  $('#numbers').textContent = `Raw model score: ${raw} out of 100, averaged over eight versions of the face that ranged from ${pct(Math.min(...last))} to ${pct(Math.max(...last))}.`
    + (adult ? ` Rank among 300 adults: percentile ${rank.toFixed(1)}. Above ${HIGH.toFixed(1)} is reported as higher than most, and ${CLOSE.toFixed(1)} to ${HIGH.toFixed(1)} as too close to call.` : ` ${agree} of the eight gave the same answer.`);
}
who.addEventListener('change', headline);

/* Hands the 224 px crop to the "inside the network" section. */
const publish = (canvas) => document.dispatchEvent(new CustomEvent('face-ready', { detail: canvas }));

function show({ face, map, covered, scores }) {
  last = scores; headline();

  const input = $('#input'); input.width = input.height = SIZE;
  input.getContext('2d').drawImage(face, 0, 0);
  const heat = $('#why'); heat.width = heat.height = SIZE;
  const ctx = heat.getContext('2d');
  ctx.filter = 'grayscale(1)'; ctx.drawImage(face, 0, 0); ctx.filter = 'none';
  const img = ctx.getImageData(0, 0, SIZE, SIZE), top = Math.max(...map.map(Math.abs), 1e-6);
  map.forEach((v, i) => {
    const a = Math.min(1, Math.abs(v) / top) * 0.75, c = v > 0 ? [255, 138, 61] : [1, 77, 213];
    for (let k = 0; k < 3; k++) img.data[i * 4 + k] = img.data[i * 4 + k] * (1 - a) + c[k] * a;
  });
  ctx.putImageData(img, 0, 0);

  const flips = (covered > 0.5) !== (scores[0] > 0.5), near = Math.abs(covered - scores[0]) < 0.2;
  $('#covered').textContent = `The original crop scores ${pct(scores[0])}. With the face covered it scores ${pct(covered)}. ` + (flips
    ? 'The answer changes without the face, so here the face region did affect the output.'
    : near ? 'The score barely moves without the face, so here the model may be reading hair, clothes or background.'
      : 'The score moves but stays on the same side, so here the face is only part of what the model uses.');
  $('#stamp').textContent = `AutismVision analysis, ${new Date().toLocaleString()}`;
  $('#waiting').hidden = true; out.hidden = false;
}
// The saved report includes the technical details.
addEventListener('beforeprint', () => { $('#details').open = true; });
$('#report').addEventListener('click', () => window.print());
