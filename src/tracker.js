// tracker.js — webcam + MediaPipe BlazeFace, ES module (MediaPipe ships as one); exposes window.Faces.
// BlazeFace short-range is built for selfie distance, so a room full of small faces is found by
// cutting each frame into overlapping tiles and detecting in each one (G cycles the tiling).

import { FilesetResolver, FaceDetector } from '../vendor/mediapipe/vision_bundle.mjs';

const Faces = {
  camOk: false,
  ready: false,
  error: '',
  video: null,
  list: [],          // [{ x, y, w, h, score }] normalised to the (un-mirrored) video frame
  gridIdx: CONFIG.FACE.defaultGrid,
  passMs: 0,
  passes: 0,
};
window.Faces = Faces;

let detector = null;
const tile = document.createElement('canvas');
const tctx = tile.getContext('2d');

function iou(a, b) {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return inter / (a.w * a.h + b.w * b.h - inter || 1);
}

// The same face found in two overlapping tiles → keep the more confident one.
function nms(dets) {
  dets.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const d of dets) {
    if (keep.every(k => iou(k, d) < 0.3 && !(d.x > k.x && d.x + d.w < k.x + k.w && d.y > k.y && d.y + d.h < k.y + k.h))) keep.push(d);
  }
  return keep;
}

function tilesFor(W, H) {
  const [cols, rows] = CONFIG.FACE.grids[Faces.gridIdx];
  if (cols === 1 && rows === 1) return [{ x: 0, y: 0, w: W, h: H }];
  const tw = Math.min(W, (W / cols) * CONFIG.FACE.overlap);
  const th = Math.min(H, (H / rows) * CONFIG.FACE.overlap);
  const out = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = cols === 1 ? 0 : (W - tw) * c / (cols - 1);
      const y = rows === 1 ? 0 : (H - th) * r / (rows - 1);
      out.push({ x, y, w: tw, h: th });
    }
  }
  return out;
}

function pass() {
  const v = Faces.video;
  const W = v.videoWidth, H = v.videoHeight;
  if (!W || !H || v.readyState < 2) return;
  const t0 = performance.now();
  const dets = [];
  for (const t of tilesFor(W, H)) {
    const scale = Math.min(1, CONFIG.FACE.tileMaxW / t.w);
    const cw = Math.round(t.w * scale), ch = Math.round(t.h * scale);
    if (tile.width !== cw || tile.height !== ch) { tile.width = cw; tile.height = ch; }
    tctx.drawImage(v, t.x, t.y, t.w, t.h, 0, 0, cw, ch);
    const res = detector.detect(tile);
    for (const d of res.detections || []) {
      const b = d.boundingBox;
      if (!b) continue;
      const score = d.categories && d.categories[0] ? d.categories[0].score : 0.5;
      dets.push({
        x: (t.x + b.originX / scale) / W,
        y: (t.y + b.originY / scale) / H,
        w: b.width / scale / W,
        h: b.height / scale / H,
        score,
      });
    }
  }
  Faces.list = nms(dets);
  Faces.passMs = performance.now() - t0;
  Faces.passes++;
}

function loop() {
  try { pass(); } catch (err) { console.warn('[faces] pass failed', err); }
  setTimeout(loop, CONFIG.FACE.passGapMs);
}

async function init() {
  const video = document.getElementById('cam');
  Faces.video = video;
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
    await video.play();
    Faces.camOk = true;
  } catch (err) {
    Faces.error = 'NO CAMERA (' + err.name + ')';
    console.warn('[faces] camera failed', err);
    return;
  }
  try {
    const fileset = await FilesetResolver.forVisionTasks('vendor/mediapipe/wasm');
    for (const delegate of ['GPU', 'CPU']) {
      try {
        detector = await FaceDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: 'vendor/mediapipe/blaze_face_short_range.tflite', delegate },
          runningMode: 'IMAGE',
          minDetectionConfidence: CONFIG.FACE.minScore,
        });
        break;
      } catch (err) {
        console.warn('[faces] ' + delegate + ' failed', err);
      }
    }
    if (!detector) throw new Error('face detector would not start');
    Faces.ready = true;
    loop();
  } catch (err) {
    Faces.error = 'NO FACE TRACKING';
    console.warn('[faces]', err);
  }
}

init();
