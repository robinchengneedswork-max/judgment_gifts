// main.js — wiring, scene changes and the loop.

const App = {
  awake: false,
  showStatus: true,
  lastTime: 0,
  autoLockIn: CONFIG.AUTO_LOCK_SEC,
  voiceTimer: 0,

  sceneHandler() { return Scenes[SCENES[Show.scene].type]; },

  // First key/click: browsers only allow audio after a gesture.
  // Phone-remote presses aren't gestures, so they don't count: the banner stays until a real key.
  wake(remote) {
    if (remote) return;
    if (!this.awake) { this.awake = true; Snd.ensure(); Voice.preload(); }
    if (Snd.ctx && Snd.ctx.state === 'suspended') Snd.ctx.resume().then(() => Remote.push()).catch(() => {});
    document.getElementById('wake').classList.add('hidden');
    Remote.push();
  },

  go(i, silent) {
    if (i < 0 || i >= SCENES.length) return;
    const old = this.sceneHandler();
    if (old && old.exit) old.exit();
    Voice.stop();
    clearTimeout(this.voiceTimer);
    HUD.clearLock();
    Show.scene = i;
    saveShow();
    const sc = SCENES[i];
    const h = this.sceneHandler();
    h.enter(sc);
    this.autoLockIn = CONFIG.AUTO_LOCK_SEC * 0.5;
    Remote.push();
    if (!silent && this.awake) {
      if (sc.type !== 'final') SFX.stinger();
      this.voiceTimer = setTimeout(() => this.sayScene(), sc.type === 'final' ? 1800 : 700);
    }
  },

  sayScene() {
    const sc = SCENES[Show.scene];
    if (sc.voice) Voice.say(sc.voice);
  },

  toggleHelp(force) {
    const el = document.getElementById('help');
    const show = force === undefined ? el.classList.contains('hidden') : force;
    el.classList.toggle('hidden', !show);
  },

  fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  },

  photo() {
    const shot = HUD.snapshot('JUDGMENT DAY // ' + new Date().toLocaleDateString() + ' // ALL GIFTS ARE FINAL');
    SFX.locked();
    const fl = document.getElementById('flash');
    fl.classList.remove('snap'); void fl.offsetWidth; fl.classList.add('snap');
    shot.toBlob(blob => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'judgment-day-' + Date.now() + '.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/png');
  },

  status() {
    const el = document.getElementById('status');
    if (!this.showStatus) { el.textContent = ''; return; }
    const F = window.Faces;
    const cam = !F ? 'LOADING' : F.error ? F.error : !F.camOk ? 'CAMERA…' : !F.ready ? 'TRACKER…' : 'CAM OK';
    const grid = F ? CONFIG.FACE.grids[F.gridIdx].join('×') : '-';
    const voices = Object.keys(Voice.buffers).length;
    el.textContent = 'SCREEN ' + (Show.scene + 1) + '/' + SCENES.length + ' ' + SCENES[Show.scene].type.toUpperCase() +
      ' · ' + cam + ' · FACES ' + HUD.tracks.length + ' · GRID ' + grid + (F && F.ready ? ' · ' + Math.round(F.passMs) + 'ms' : '') +
      ' · VOICE ' + (this.awake ? voices + '/' + Object.keys(VOICE_LINES).length : 'PRESS ANY KEY') + (Show.muted ? ' · MUTED' : '') + ' · H = KEYS';
  },

  frame(ts) {
    const dt = Math.min(0.1, (ts - this.lastTime) / 1000 || 0);
    this.lastTime = ts;
    const sc = SCENES[Show.scene];
    const h = this.sceneHandler();
    if (h.update) h.update(dt, sc);
    if (sc.ambient && !HUD.lock && HUD.tracks.length) {
      this.autoLockIn -= dt;
      if (this.autoLockIn <= 0) { HUD.lockOn(false); this.autoLockIn = CONFIG.AUTO_LOCK_SEC; }
    }
    HUD.update(dt, ts);
    HUD.draw(ts);
    this.status();
    requestAnimationFrame(t => this.frame(t));
  },

  init() {
    loadShow();
    // ?scene=N jumps straight to a screen (1-based), for rehearsing and screenshots.
    const q = Number(new URLSearchParams(location.search).get('scene'));
    if (q >= 1 && q <= SCENES.length) Show.scene = q - 1;
    HUD.init(document.getElementById('hud'));
    Input.init();
    Setup.init();
    Remote.init();
    document.getElementById('help-list').innerHTML = KEYS_HELP.map(k => '<div class="k">' + k[0] + '</div><div>' + k[1] + '</div>').join('');
    this.go(Show.scene, true);
    requestAnimationFrame(t => { this.lastTime = t; this.frame(t); });
  },
};

App.init();
