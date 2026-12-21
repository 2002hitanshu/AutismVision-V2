import { $, SIZE, ask, drawMap } from './core.js';

const NOTES = {
  1: 'Early stages typically respond to edges and colour changes. The picture is still easy to recognise.',
  2: 'Edges start combining into corners and simple textures.',
  3: 'Patterns get larger. Fine detail begins to drop away.',
  4: 'Filters respond to bigger shapes and parts. Only 28 by 28 positions are left.',
  5: 'The last stage keeps a coarse 14 by 14 grid. After one more pooling step, this is what our project fed into its classifier.',
};
const btn = $('#vgg-run'), msg = $('#vgg-msg'), thumb = $('#vgg-input');
let image = null, job = 0, results = null;

function use(canvas) {
  job++; image = canvas; results = null;
  thumb.width = thumb.height = SIZE;
  thumb.getContext('2d').drawImage(canvas, 0, 0, SIZE, SIZE);
  thumb.hidden = false; $('#layers').hidden = true; btn.disabled = false;
  msg.textContent = ''; msg.classList.remove('error');
}
document.addEventListener('face-ready', (e) => use(e.detail));
$('#cat').addEventListener('click', async () => {
  try {
    const bmp = await createImageBitmap(await (await fetch('assets/samples/cat.jpg')).blob());
    const c = document.createElement('canvas'); c.width = c.height = SIZE;
    c.getContext('2d').drawImage(bmp, 0, 0, SIZE, SIZE);
    use(c);
  } catch { msg.textContent = 'The sample could not be loaded. Check your connection and try again.'; }
});

function show(stage) {
  document.querySelectorAll('[data-block]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.block == stage));
  $('#note').textContent = NOTES[stage];
  for (const name of ['vgg16', 'vgg19']) {
    const r = results[name].blocks[stage - 1];
    $(`#${name}`).replaceChildren(...r.filters.map((f) => {
      const c = document.createElement('canvas');
      drawMap(c, f.map, r.size);
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', `${name.toUpperCase()} stage ${stage}, filter ${f.id}`);
      return c;
    }));
    $(`#${name}-meta`).textContent = `${r.channels} filters, ${r.size} × ${r.size} each, ran in ${(results[name].ms / 1000).toFixed(1)} s`;
  }
}
document.querySelectorAll('[data-block]').forEach((b) => b.addEventListener('click', () => show(+b.dataset.block)));

btn.addEventListener('click', async () => {
  const mine = ++job, live = () => mine === job, got = {};
  btn.disabled = true; msg.classList.remove('error');
  const pixels = image.getContext('2d').getImageData(0, 0, SIZE, SIZE).data;
  try {
    for (const name of ['vgg16', 'vgg19']) {
      const label = name.toUpperCase();
      msg.textContent = `Running ${label}`;
      got[name] = await ask('vgg', { model: name, pixels }, (v) => {
        if (live()) msg.textContent = v < 1 ? `Downloading ${label}, ${Math.round(v * 100)}%` : `Running ${label}`;
      });
      if (!live()) return;
    }
    results = got; msg.textContent = '';
    $('#layers').hidden = false; show(3);
  } catch (e) {
    if (live()) { msg.textContent = `The networks could not run: ${e.message}. Check your connection and try again.`; msg.classList.add('error'); }
  } finally { if (live()) btn.disabled = false; }
});
