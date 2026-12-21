/* Shared helpers: worker calls, face landmarks, drawing. */
export const $ = (s, el = document) => el.querySelector(s);
export const SIZE = 224;

let worker, nextId = 0;
const pending = new Map();
export function ask(job, payload, onProgress = () => {}) {
  if (!worker) {
    worker = new Worker(new URL('worker.js', import.meta.url));
    worker.onmessage = ({ data }) => {
      const p = pending.get(data.id);
      if (!p) return;
      if (data.progress !== undefined) return p.onProgress(data.progress);
      pending.delete(data.id);
      data.error ? p.reject(new Error(data.error)) : p.resolve(data.result);
    };
    worker.onerror = (e) => {
      for (const p of pending.values()) p.reject(new Error(e.message || 'the model runner could not start'));
      pending.clear(); worker.terminate(); worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject, onProgress });
    worker.postMessage({ id, job, ...payload });
  });
}

const trackers = {};
/* mode is IMAGE for photos and VIDEO for the webcam. */
export function faceTracker(mode) {
  trackers[mode] ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import('../vendor/mediapipe/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe', import.meta.url).href);
    return FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: new URL('../models/face_landmarker.task', import.meta.url).href, delegate: 'CPU' },
      runningMode: mode, numFaces: mode === 'IMAGE' ? 4 : 1,
    });
  })().catch((e) => { delete trackers[mode]; throw e; });
  return trackers[mode];
}

let mesh;
export const loadMesh = () => (mesh ??= fetch(new URL('../assets/face-mesh.json', import.meta.url)).then((r) => r.json()));

export async function openCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the webcam here. Open the page on localhost or https.');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false }); }
  catch (e) {
    throw new Error(e.name === 'NotAllowedError' ? 'Webcam access is blocked. Allow it in the address bar and try again.'
      : e.name === 'NotFoundError' ? 'No webcam was found.' : 'The webcam could not start. Close other apps that use it and try again.');
  }
  video.srcObject = stream;
  await video.play();
  return () => { stream.getTracks().forEach((t) => t.stop()); video.srcObject = null; };
}

const STOPS = [[11, 24, 58], [1, 77, 213], [122, 178, 255], [255, 244, 214]];
const RAMP = Array.from({ length: 256 }, (_, i) => {
  const p = (i / 255) * (STOPS.length - 1), k = Math.min(Math.floor(p), STOPS.length - 2), f = p - k;
  return STOPS[k].map((v, c) => Math.round(v + (STOPS[k + 1][c] - v) * f));
});
export function drawMap(canvas, map, size) {
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(size, size);
  map.forEach((v, i) => img.data.set([...RAMP[v], 255], i * 4));
  ctx.putImageData(img, 0, 0);
}
