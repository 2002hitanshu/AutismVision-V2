/* Runs every network off the main thread. Photos never leave this browser tab. */
importScripts('../vendor/ort/ort.wasm.min.js');
ort.env.wasm.wasmPaths = new URL('../vendor/ort/', self.location.href).href;
ort.env.wasm.numThreads = 1; // GitHub Pages cannot send the headers threads need

const SIZE = 224;
const FACE = {
  // Pinned to one commit, and checked against the hash below before use.
  url: 'https://raw.githubusercontent.com/0525hhgus/Detect-Autism-from-Facial-Images/916b5fb23a6dcbe8cbb0d04968cb5da86cf3ce71/DetectAutismDataset/autism-S-224-89.33.h5',
  sha256: '4540f94720061e905ffe20d0ae5e52954824fddf9995e2b74d5449179fddc0a3',
  bytes: 40667112,
};
const VGG_BYTES = { vgg16: 14753584, vgg19: 20074616 };
const sessions = {};

async function download(url, total, onProgress) {
  // Give up when no data arrives for 20 seconds, so a dead connection becomes an error the user can retry.
  const stop = new AbortController();
  let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error('the download stalled')), 20000); };
  try {
    alive();
    const res = await fetch(url, { signal: stop.signal });
    if (!res.ok) throw new Error(`download failed (HTTP ${res.status})`);
    const reader = res.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      alive();
      onProgress(Math.min(got / total, 1));
    }
    const out = new Uint8Array(got);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  } finally { clearTimeout(timer); }
}

/* Loads once; a failed load is forgotten so the next click can retry. */
function session(key, make) {
  if (!sessions[key]) sessions[key] = make().catch((e) => { delete sessions[key]; throw e; });
  return sessions[key];
}

const loadVgg = (name, onProgress) => session(name, async () =>
  ort.InferenceSession.create(await download(`../models/${name}.onnx`, VGG_BYTES[name], onProgress)));

async function hash(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/* Kept in the browser after the first download, so later runs work offline. */
async function faceWeights(onProgress) {
  const store = await caches.open('autismvision-models').catch(() => null);
  const kept = await store?.match(FACE.url);
  if (kept) {
    const bytes = new Uint8Array(await kept.arrayBuffer());
    if (await hash(bytes) === FACE.sha256) return bytes;
    await store.delete(FACE.url);
  }
  const bytes = await download(FACE.url, FACE.bytes, onProgress);
  if (await hash(bytes) !== FACE.sha256) throw new Error('the downloaded model is not the version this page expects');
  await store?.put(FACE.url, new Response(bytes)).catch(() => {}); // a full disk should not stop the analysis
  return bytes;
}

const loadFace = (onProgress) => session('face', async () => {
  const [graph, weights] = await Promise.all([
    download('../models/face-classifier.onnx', 25354, () => {}),
    faceWeights(onProgress),
  ]);
  return ort.InferenceSession.create(graph, { externalData: [{ path: 'face.h5', data: weights }] });
});

/* RGBA bytes -> 1x3x224x224 tensor. VGG wants BGR minus the ImageNet mean; MobileNet wants RGB in [-1, 1]. */
function toTensor(rgba, kind) {
  const n = SIZE * SIZE;
  const x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    if (kind === 'vgg') {
      x[i] = b - 103.939; x[n + i] = g - 116.779; x[2 * n + i] = r - 123.68;
    } else {
      x[i] = r / 127.5 - 1; x[n + i] = g / 127.5 - 1; x[2 * n + i] = b / 127.5 - 1;
    }
  }
  return new ort.Tensor('float32', x, [1, 3, SIZE, SIZE]);
}

function toBytes(map) {
  let lo = Infinity, hi = -Infinity;
  for (const v of map) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const k = hi > lo ? 255 / (hi - lo) : 0;
  return Uint8Array.from(map, (v) => (v - lo) * k);
}

/* One layer -> its average activation map plus the filters that responded most. */
function summarise(tensor, top) {
  const [, channels, h, w] = tensor.dims;
  const d = tensor.data, n = h * w;
  const mean = new Float32Array(n), strength = [];
  for (let c = 0; c < channels; c++) {
    let sum = 0;
    for (let i = 0; i < n; i++) { const v = d[c * n + i]; sum += v; mean[i] += v; }
    strength.push([sum / n, c]);
  }
  strength.sort((a, b) => b[0] - a[0]);
  return {
    size: w, channels, mean: toBytes(mean),
    filters: strength.slice(0, top).map(([, c]) => ({ id: c, map: toBytes(d.subarray(c * n, (c + 1) * n)) })),
  };
}

const jobs = {
  async vgg({ model, pixels }, progress) {
    const s = await loadVgg(model, progress);
    const t = performance.now();
    const out = await s.run({ input: toTensor(pixels, 'vgg') });
    const ms = Math.round(performance.now() - t);
    return { ms, blocks: [1, 2, 3, 4, 5].map((b) => summarise(out[`block${b}`], 6)) };
  },
  /* Scores a list of crops. Class 0 is "autistic" in the author's class map. */
  async face({ crops }, progress) {
    const s = await loadFace((v) => progress({ download: v }));
    const scores = [];
    for (const c of crops) scores.push(await score(s, toTensor(c, 'mobilenet')));
    return { scores };
  },
  /* Occlusion map: hide one patch at a time and record how far the score falls. */
  async explain({ pixels }, progress) {
    const s = await loadFace(() => {});
    const PATCH = 48, STEP = 22, N = 9;
    const base = toTensor(pixels, 'mobilenet');
    const full = await score(s, base);
    const sum = new Float32Array(SIZE * SIZE), hits = new Float32Array(SIZE * SIZE);
    for (let k = 0; k < N * N; k++) {
      const x0 = (k % N) * STEP, y0 = Math.floor(k / N) * STEP;
      const d = Float32Array.from(base.data);
      for (let c = 0; c < 3; c++) for (let y = y0; y < y0 + PATCH; y++) {
        const row = c * SIZE * SIZE + y * SIZE;
        d.fill(0, row + x0, row + x0 + PATCH);
      }
      const drop = full - await score(s, new ort.Tensor('float32', d, [1, 3, SIZE, SIZE]));
      for (let y = y0; y < y0 + PATCH; y++) for (let x = x0; x < x0 + PATCH; x++) { sum[y * SIZE + x] += drop; hits[y * SIZE + x]++; }
      progress({ step: (k + 1) / (N * N) });
    }
    return { map: sum.map((v, i) => v / hits[i]) };
  },
};

async function score(s, tensor) {
  const out = await s.run({ input: tensor });
  return out[s.outputNames[0]].data[0];
}

let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    const { id, job } = data;
    try {
      const result = await jobs[job](data, (value) => self.postMessage({ id, progress: value }));
      self.postMessage({ id, result });
    } catch (e) {
      self.postMessage({ id, error: String((e && e.message) || e) });
    }
  });
};
