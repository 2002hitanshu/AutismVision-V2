# AutismVision V2

Autism detection from facial images with deep learning. A Bennett University college project.
The original 2024 version and the training notebooks are in [AutismVision](https://github.com/2002hitanshu/AutismVision).

Live site: https://2002hitanshu.github.io/AutismVision-V2/

**A picture cannot predict autism. This is a research project, not a diagnostic tool.**

## Run it

Double-click `start.cmd` (needs Python), or run `python tools/serve.py` and open http://localhost:8080/.
Opening `index.html` directly does not work, because browsers block modules and models on `file://`.
It also runs on GitHub Pages with no build step: Settings, Pages, deploy from the `main` branch.

## What it does

1. **Detection demo.** Photo or webcam, then face detection (MediaPipe, 468 points), then a CNN score averaged over eight versions of the face. For adults the result is "Nothing unusual", "Too close to call" or "Higher score than most adults", based on a rank against 300 ordinary adults (`js/reference.js`), because the raw model calls about 70% of adults autistic. For children it is the raw score, which cannot be calibrated without verified photos.
2. **Heatmap.** Hides 81 patches of the face in turn and records how the score moves.
3. **Cover-the-face test.** Scores the photo again with the face hidden, after Molchanova et al. (2026).
4. **Gaze lab.** Webcam gaze tracking on social and geometric scenes, after Pierce et al. (2011).
5. **Inside VGG16 and VGG19.** Shows the strongest filters at five stages of the two networks the project compared.

Photos and webcam video are processed in the browser and never uploaded.

## Whose model is it?

The live score comes from a MobileNet published at [0525hhgus/Detect-Autism-from-Facial-Images](https://github.com/0525hhgus/Detect-Autism-from-Facial-Images), because the project's own VGG weights were never saved.
That repository has no licence, so the weights are not copied here. The browser downloads them from a pinned commit and checks their SHA-256 hash.
The results table on the page is for the project's own VGG16 and VGG19.

## Files

| Path | Purpose |
|---|---|
| `js/detect.js` | Photo, webcam, face crop, score, heatmap, report |
| `js/gaze.js`, `js/gaze-math.js` | Gaze experiment and its calibration |
| `js/network.js` | VGG16 and VGG19 viewer |
| `js/worker.js` | Runs the networks off the main thread |
| `js/core.js`, `js/main.js` | Shared helpers, theme, hero |
| `models/` | VGG16 and VGG19 with 8-bit weights, the face landmark model, and the classifier's graph without weights |
| `vendor/` | ONNX Runtime Web 1.20.1 (MIT) and MediaPipe Tasks Vision 0.10.21 (Apache 2.0) |
| `tools/build_models.py` | Rebuilds the ONNX files (needs numpy, h5py, onnx) |

## Credits

VGG weights: Visual Geometry Group, Oxford, CC BY 4.0, via Keras. Poppins: SIL Open Font License.
Cat photo: Stefan van der Walt, CC0.
