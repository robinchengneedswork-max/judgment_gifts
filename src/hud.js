// hud.js — the canvas behind everything: the camera as a red machine-vision feed, a tracking box on
// every face, and the lock-on (reticle seeks a person, ENHANCE inset, analysis readout).

const RED = '#FF4A4A';
const MONO = 'Consolas, "Cascadia Mono", "Courier New", monospace';

const HUD = {
  canvas: null,
  ctx: null,
  W: 0, H: 0, S: 1,
  tracks: [],
  nextId: 1,
  lock: null,
  dim: 0,            // 0..1 darkening behind scene panels (eased toward dimTarget)
  dimTarget: 0,
  scan: 0,           // sweep line phase
  vignette: null,
  scanlines: null,

  init(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    const sl = document.createElement('canvas');
    sl.width = 4; sl.height = 4;
    const sc = sl.getContext('2d');
    sc.fillStyle = 'rgba(0,0,0,0.35)';
    sc.fillRect(0, 0, 4, 1);
    this.scanlines = this.ctx.createPattern(sl, 'repeat');
    this.resize();
    window.addEventListener('resize', () => this.resize());
  },

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = Math.round(window.innerWidth * dpr);
    this.H = Math.round(window.innerHeight * dpr);
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.S = this.H / 1080;
    const g = this.ctx.createRadialGradient(this.W / 2, this.H / 2, this.H * 0.35, this.W / 2, this.H / 2, this.H * 0.95);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.75)');
    this.vignette = g;
  },

  // Where the (un-mirrored, normalised) video point lands on screen, with cover-fit and a mirror.
  fit() {
    const v = window.Faces && Faces.video;
    const vw = (v && v.videoWidth) || 1920, vh = (v && v.videoHeight) || 1080;
    const scale = Math.max(this.W / vw, this.H / vh);
    const dw = vw * scale, dh = vh * scale;
    return { vw, vh, dw, dh, ox: (this.W - dw) / 2, oy: (this.H - dh) / 2 };
  },
  toScreen(nx, ny, f) {
    return { x: f.ox + (1 - nx) * f.dw, y: f.oy + ny * f.dh };
  },

  update(dt, now) {
    this.dim += (this.dimTarget - this.dim) * Math.min(1, dt * 4);
    this.scan = (this.scan + dt * 0.18) % 1;
    const dets = (window.Faces && Faces.list) || [];
    const T = CONFIG.TRACK;
    const used = new Set();
    for (const d of dets) {
      const cx = d.x + d.w / 2, cy = d.y + d.h / 2;
      let best = null, bestD = T.matchDist;
      for (const t of this.tracks) {
        if (used.has(t)) continue;
        const dd = Math.hypot(t.x + t.w / 2 - cx, t.y + t.h / 2 - cy);
        if (dd < bestD) { best = t; bestD = dd; }
      }
      if (best) {
        best.x += (d.x - best.x) * T.smooth; best.y += (d.y - best.y) * T.smooth;
        best.w += (d.w - best.w) * T.smooth; best.h += (d.h - best.h) * T.smooth;
        best.seen = now;
        used.add(best);
      } else {
        const t = { id: this.nextId++, x: d.x, y: d.y, w: d.w, h: d.h, seen: now, born: now,
          label: LABELS[Math.floor(Math.random() * LABELS.length)], labelAt: now };
        this.tracks.push(t);
        used.add(t);
      }
    }
    this.tracks = this.tracks.filter(t => now - t.seen < T.forgetMs);
    for (const t of this.tracks) {
      if (now - t.labelAt > 4000 + (t.id % 5) * 700) { t.label = LABELS[Math.floor(Math.random() * LABELS.length)]; t.labelAt = now; }
    }
    if (this.lock) this.updateLock(dt, now);
  },

  // ---- lock-on --------------------------------------------------------------------------
  // pick 'biggest' = the face nearest the camera (the person who just stepped forward).
  lockOn(withVoice, pick) {
    const now = performance.now();
    const pool = this.tracks.filter(t => now - t.born > 400);
    const target = !pool.length ? null
      : pick === 'biggest' ? pool.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a))
      : pool[Math.floor(Math.random() * pool.length)];
    this.lock = {
      trackId: target ? target.id : null,
      t0: now, phase: 'seek', beeps: 0, voice: withVoice,
      x: this.W / 2, y: this.H / 2,
      wander: { x: this.W * (0.25 + Math.random() * 0.5), y: this.H * (0.3 + Math.random() * 0.4) },
      analysis: ANALYSIS[Math.floor(Math.random() * ANALYSIS.length)],
      tag: 'HUMAN #' + String(target ? target.id : 0).padStart(2, '0'),
    };
    SFX.sweep();
  },
  clearLock() { this.lock = null; },

  lockTarget() {
    const L = this.lock;
    const t = L.trackId != null ? this.tracks.find(k => k.id === L.trackId) : null;
    if (t) { L.last = { x: t.x, y: t.y, w: t.w, h: t.h }; }
    return L.last || null;
  },

  updateLock(dt, now) {
    const L = this.lock;
    const age = (now - L.t0) / 1000;
    const f = this.fit();
    const box = this.lockTarget();
    let tx = L.wander.x, ty = L.wander.y;
    if (box) { const p = this.toScreen(box.x + box.w / 2, box.y + box.h / 2, f); tx = p.x; ty = p.y; }
    const k = Math.min(1, dt * (L.phase === 'seek' ? 3.5 : 10));
    L.x += (tx - L.x) * k; L.y += (ty - L.y) * k;
    if (L.phase === 'seek') {
      const n = Math.floor(age / 0.16);
      if (n > L.beeps) { L.beeps = n; SFX.seekBeep(n % 8); }
      if (age >= CONFIG.LOCK.seekSec) {
        L.phase = 'locked';
        L.lockedAt = now;
        SFX.locked();
        if (L.voice) Voice.say(box ? ['lock_a', 'lock_b', 'lock_c'][Math.floor(Math.random() * 3)] : 'nolock');
      }
    } else if (age > CONFIG.LOCK.seekSec + CONFIG.LOCK.holdSec) {
      this.lock = null;
    }
  },

  // ---- drawing --------------------------------------------------------------------------
  draw(now) {
    const c = this.ctx, W = this.W, H = this.H, S = this.S;
    c.fillStyle = '#07080A';
    c.fillRect(0, 0, W, H);
    const f = this.fit();
    const v = window.Faces && Faces.video;
    const live = window.Faces && Faces.camOk && v && v.readyState >= 2;

    if (live) {
      c.save();
      c.filter = 'grayscale(1) contrast(1.3) brightness(0.9)';
      c.translate(f.ox + f.dw, f.oy);
      c.scale(-1, 1);
      c.drawImage(v, 0, 0, f.dw, f.dh);
      c.restore();
      c.save();
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = '#FF2B2B';
      c.fillRect(0, 0, W, H);
      c.restore();
    } else {
      this.drawNoSignal(now);
    }

    // sweep line
    const sy = this.scan * H;
    const g = c.createLinearGradient(0, sy - 80 * S, 0, sy);
    g.addColorStop(0, 'rgba(255,74,74,0)');
    g.addColorStop(1, 'rgba(255,74,74,0.16)');
    c.fillStyle = g;
    c.fillRect(0, sy - 80 * S, W, 80 * S);

    for (const t of this.tracks) this.drawTrack(t, f, now);
    if (this.lock) this.drawLock(f, now);

    c.fillStyle = this.scanlines;
    c.fillRect(0, 0, W, H);
    c.fillStyle = this.vignette;
    c.fillRect(0, 0, W, H);
    if (this.dim > 0.01) {
      c.fillStyle = 'rgba(6,7,9,' + (this.dim * 0.78).toFixed(3) + ')';
      c.fillRect(0, 0, W, H);
    }
    this.drawFrame();
  },

  drawNoSignal(now) {
    const c = this.ctx, W = this.W, H = this.H, S = this.S;
    c.strokeStyle = 'rgba(255,74,74,0.10)';
    c.lineWidth = 1;
    const step = 80 * S, off = (now / 40) % step;
    c.beginPath();
    for (let x = -step + off; x < W; x += step) { c.moveTo(x, 0); c.lineTo(x, H); }
    for (let y = -step + off; y < H; y += step) { c.moveTo(0, y); c.lineTo(W, y); }
    c.stroke();
  },

  bracket(x, y, w, h, len, color, lw) {
    const c = this.ctx;
    c.strokeStyle = color;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(x, y + len); c.lineTo(x, y); c.lineTo(x + len, y);
    c.moveTo(x + w - len, y); c.lineTo(x + w, y); c.lineTo(x + w, y + len);
    c.moveTo(x, y + h - len); c.lineTo(x, y + h); c.lineTo(x + len, y + h);
    c.moveTo(x + w - len, y + h); c.lineTo(x + w, y + h); c.lineTo(x + w, y + h - len);
    c.stroke();
  },

  drawTrack(t, f, now) {
    const c = this.ctx, S = this.S;
    const a = this.toScreen(t.x + t.w, t.y, f);       // mirrored: right edge lands on the left
    const w = t.w * f.dw, h = t.h * f.dh;
    const pad = w * 0.18;
    const x = a.x - pad, y = a.y - pad, bw = w + pad * 2, bh = h + pad * 2;
    const fadeIn = Math.min(1, (now - t.born) / 300);
    c.globalAlpha = fadeIn * (this.lock && this.lock.trackId === t.id ? 0.35 : 0.9);
    this.bracket(x, y, bw, bh, Math.max(8 * S, bw * 0.22), RED, Math.max(1.5, 2.5 * S));
    const fs = Math.max(12, Math.min(22 * S, bw * 0.16));
    c.font = fs + 'px ' + MONO;
    c.fillStyle = RED;
    c.textBaseline = 'bottom';
    c.fillText('HUMAN #' + String(t.id).padStart(2, '0'), x, y - 4 * S);
    c.textBaseline = 'top';
    c.fillStyle = '#F2D6D6';
    const text = t.label;
    const shown = text.slice(0, Math.floor((now - t.labelAt) / 35) + 1);
    c.fillText(shown, x, y + bh + 4 * S);
    c.globalAlpha = 1;
  },

  drawLock(f, now) {
    const c = this.ctx, S = this.S, L = this.lock, W = this.W, H = this.H;
    const age = (now - L.t0) / 1000;
    const seek = L.phase === 'seek';
    const box = this.lockTarget();
    const size = box ? Math.max(box.w * f.dw, box.h * f.dh) : 160 * S;
    const p = Math.min(1, age / CONFIG.LOCK.seekSec);
    const r = seek ? (H * 0.42) * (1 - p) + size * 0.95 * p : size * 0.95;
    const fade = L.phase === 'locked' ? Math.min(1, (CONFIG.LOCK.seekSec + CONFIG.LOCK.holdSec - age) / 0.6) : 1;
    c.save();
    c.globalAlpha = Math.max(0, fade);
    c.strokeStyle = RED;
    c.lineWidth = 3 * S;
    c.beginPath(); c.arc(L.x, L.y, r, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 1.5 * S;
    c.beginPath(); c.arc(L.x, L.y, r * 1.25, 0, Math.PI * 2); c.stroke();
    // rotating ticks
    const rot = now / (seek ? 250 : 900);
    c.lineWidth = 4 * S;
    for (let i = 0; i < 4; i++) {
      const ang = rot + i * Math.PI / 2;
      c.beginPath();
      c.moveTo(L.x + Math.cos(ang) * r * 1.1, L.y + Math.sin(ang) * r * 1.1);
      c.lineTo(L.x + Math.cos(ang) * r * 1.4, L.y + Math.sin(ang) * r * 1.4);
      c.stroke();
    }
    // crosshair lines to the screen edges
    c.globalAlpha = Math.max(0, fade) * 0.35;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(0, L.y); c.lineTo(L.x - r * 1.3, L.y); c.moveTo(L.x + r * 1.3, L.y); c.lineTo(W, L.y);
    c.moveTo(L.x, 0); c.lineTo(L.x, L.y - r * 1.3); c.moveTo(L.x, L.y + r * 1.3); c.lineTo(L.x, H);
    c.stroke();
    c.globalAlpha = Math.max(0, fade);

    c.font = 'bold ' + Math.round(28 * S) + 'px ' + MONO;
    c.fillStyle = RED;
    c.textBaseline = 'middle';
    const right = L.x < W * 0.62;
    const tx = right ? L.x + r * 1.5 : L.x - r * 1.5;
    c.textAlign = right ? 'left' : 'right';
    if (seek) {
      c.fillText('ACQUIRING' + '.'.repeat(1 + Math.floor(age * 4) % 3), tx, L.y);
    } else {
      const la = (now - L.lockedAt) / 1000;
      c.font = 'bold ' + Math.round(44 * S) + 'px ' + MONO;
      c.fillText(box ? 'TARGET ACQUIRED' : 'NO TARGET FOUND', tx, L.y - 40 * S);
      c.font = Math.round(26 * S) + 'px ' + MONO;
      c.fillStyle = '#F2D6D6';
      const lines = box ? [L.tag].concat(L.analysis) : ['THE HUMANS ARE HIDING'];
      lines.forEach((line, i) => {
        const shown = line.slice(0, Math.max(0, Math.floor((la - i * 0.45) * 30)));
        c.fillText(shown, tx, L.y + 10 * S + i * 36 * S);
      });
      if (box && window.Faces && Faces.camOk) this.drawInset(box, f, right, la);
    }
    c.restore();
  },

  // ENHANCE: a zoomed crop of the locked face, on the far side of the screen.
  drawInset(box, f, targetOnLeft, la) {
    const c = this.ctx, S = this.S, v = Faces.video;
    if (!v || v.readyState < 2) return;
    const size = Math.round(360 * S);
    const ix = targetOnLeft ? this.W - size - 96 * S : 96 * S;
    const iy = this.H * 0.5 - size / 2;
    const side = Math.max(box.w * f.vw, box.h * f.vh) * 2.2;
    const sx = (box.x + box.w / 2) * f.vw - side / 2, sy = (box.y + box.h / 2) * f.vh - side / 2;
    const open = Math.min(1, la / 0.35);
    c.save();
    c.beginPath();
    c.rect(ix, iy + size * (1 - open) / 2, size, size * open);
    c.clip();
    c.filter = 'grayscale(1) contrast(1.4)';
    c.translate(ix + size, iy);
    c.scale(-1, 1);
    c.drawImage(v, sx, sy, side, side, 0, 0, size, size);
    c.restore();
    c.save();
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = '#FF3A3A';
    c.fillRect(ix, iy, size, size);
    c.restore();
    c.strokeStyle = RED;
    c.lineWidth = 3 * S;
    c.strokeRect(ix, iy, size, size);
    c.font = Math.round(22 * S) + 'px ' + MONO;
    c.fillStyle = RED;
    c.textAlign = 'left';
    c.textBaseline = 'top';
    c.fillText('ENHANCE ×4', ix, iy + size + 8 * S);
  },

  drawFrame() {
    const c = this.ctx, W = this.W, H = this.H, S = this.S;
    const m = 40 * S, len = 90 * S;
    c.globalAlpha = 0.75;
    this.bracket(m, m, W - m * 2, H - m * 2, len, RED, 3 * S);
    c.globalAlpha = 1;
  },

  // A still of the HUD with a caption burned in, for the group photo.
  snapshot(caption) {
    const out = document.createElement('canvas');
    out.width = this.W; out.height = this.H;
    const c = out.getContext('2d');
    c.drawImage(this.canvas, 0, 0);
    const S = this.S;
    c.fillStyle = 'rgba(7,8,10,0.75)';
    c.fillRect(0, this.H - 120 * S, this.W, 120 * S);
    c.fillStyle = RED;
    c.font = 'bold ' + Math.round(40 * S) + 'px ' + MONO;
    c.textBaseline = 'middle';
    c.fillText(caption, 64 * S, this.H - 60 * S);
    return out;
  },
};
