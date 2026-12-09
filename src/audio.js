// audio.js — lazy AudioContext + procedural SFX (all original: industrial hits, beeps, sweeps).
// Voice clips share the same context and master bus (voice.js).

const Snd = {
  ctx: null,
  master: null,
  sfxBus: null,
  drone: null,

  ensure() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createDynamicsCompressor();
    this.master.threshold.value = -10;
    this.master.ratio.value = 4;
    // Brick-wall-ish limiter + a little headroom, so nothing reaches the speakers above about -2 dBFS.
    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -6;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.001;
    this.limiter.release.value = 0.12;
    this.out = this.ctx.createGain();
    this.out.gain.value = CONFIG.OUTPUT_GAIN;
    this.master.connect(this.limiter).connect(this.out).connect(this.ctx.destination);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.55;
    this.sfxBus.connect(this.master);
    return this.ctx;
  },

  setMuted(m) {
    if (!this.ensure()) return;
    this.out.disconnect();
    if (!m) this.out.connect(this.ctx.destination);
  },

  noiseBuffer(sec) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  },

  tone(type, f0, f1, t0, dur, vol, dest) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(dest || this.sfxBus);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  },

  noise(t0, dur, vol, type, freq, q) {
    const ctx = this.ctx, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noiseBuffer(dur + 0.05);
    f.type = type; f.frequency.value = freq; f.Q.value = q || 1;
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f).connect(g).connect(this.sfxBus);
    s.start(t0);
  },

  // One heavy industrial hit: sub drop + metal clank.
  hit(t0, vol) {
    this.tone('sawtooth', 70, 38, t0, 0.9, 0.5 * vol);
    this.tone('square', 55, 30, t0, 0.6, 0.25 * vol);
    this.noise(t0, 0.35, 0.6 * vol, 'bandpass', 1800, 6);
    this.noise(t0, 0.12, 0.5 * vol, 'highpass', 4000, 1);
  },
};

const SFX = {
  // Scene change: two hits, a beat apart.
  stinger() {
    if (!Snd.ensure()) return;
    const t = Snd.ctx.currentTime + 0.02;
    Snd.hit(t, 1);
    Snd.hit(t + 0.42, 0.8);
  },
  // Lock-on seek beeps, rising.
  seekBeep(i) {
    if (!Snd.ensure()) return;
    Snd.tone('square', 880 + i * 140, 880 + i * 140, Snd.ctx.currentTime, 0.07, 0.12);
  },
  locked() {
    if (!Snd.ensure()) return;
    const t = Snd.ctx.currentTime;
    Snd.tone('square', 1760, 1760, t, 0.5, 0.14);
    Snd.tone('sine', 220, 110, t, 0.4, 0.3);
  },
  sweep() {
    if (!Snd.ensure()) return;
    const ctx = Snd.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = Snd.noiseBuffer(1.3);
    f.type = 'bandpass'; f.Q.value = 8;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(5000, t + 1.2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
    s.connect(f).connect(g).connect(Snd.sfxBus);
    s.start(t);
  },
  tick(urgent) {
    if (!Snd.ensure()) return;
    Snd.tone('square', urgent ? 1320 : 990, urgent ? 1320 : 990, Snd.ctx.currentTime, 0.05, urgent ? 0.16 : 0.08);
  },
  buzzer() {
    if (!Snd.ensure()) return;
    const t = Snd.ctx.currentTime;
    Snd.tone('sawtooth', 160, 150, t, 1.1, 0.4);
    Snd.tone('sawtooth', 163, 152, t, 1.1, 0.4);
  },
  type() {
    if (!Snd.ensure()) return;
    Snd.noise(Snd.ctx.currentTime, 0.03, 0.15, 'highpass', 3000, 1);
  },
  boom() {
    if (!Snd.ensure()) return;
    const t = Snd.ctx.currentTime;
    Snd.noise(t, 4.5, 1.0, 'lowpass', 400, 0.7);
    Snd.tone('sine', 60, 25, t, 4, 0.7);
  },
  // One step of the Christmas bar: a bright blip that climbs with the percentage.
  ding(pct) {
    if (!Snd.ensure()) return;
    const f = 520 * Math.pow(2, (pct || 0) / 50);
    Snd.tone('triangle', f, f, Snd.ctx.currentTime, 0.06, 0.07);
  },
  // Bar finished: sleigh bells + a bright major arpeggio.
  jingle() {
    if (!Snd.ensure()) return;
    const t = Snd.ctx.currentTime + 0.02;
    for (let i = 0; i < 8; i++) Snd.noise(t + i * 0.11 + (i % 2) * 0.02, 0.09, 0.22, 'bandpass', 7200 + (i % 3) * 900, 4);
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      Snd.tone('triangle', f, f, t + i * 0.09, 0.5, 0.12);
      Snd.tone('sine', f * 2, f * 2, t + i * 0.09, 0.3, 0.04);
    });
  },
  blip() {
    if (!Snd.ensure()) return;
    Snd.tone('triangle', 660, 990, Snd.ctx.currentTime, 0.12, 0.15);
  },
};

// ---- Music: foreboding Christmas under the round timers ----------------------------------------
// A music box in G minor (the four-note "Shchedryk" ostinato behind Carol of the Bells; Leontovych,
// 1916, public domain) over a low drone, a descending bass, a heartbeat and sleigh bells. Procedural,
// arrangement original. setIntensity(0..1) speeds it up and adds layers; urgent = the last 10 s.
const Music = {
  want: false,       // the timer wants music (kept even with no AudioContext, so tests can see it)
  on: false,
  x: 0, urgent: false,
  nodes: [], out: null, echo: null, timer: null, next: 0, n: 0,

  start() {
    this.want = true;
    const c = Snd.ensure();
    if (!c || this.on) return;
    this.on = true;
    this.out = c.createGain();
    this.out.gain.setValueAtTime(0.0001, c.currentTime);
    this.out.gain.exponentialRampToValueAtTime(CONFIG.MUSIC_GAIN || 0.3, c.currentTime + 2);
    this.out.connect(Snd.master);
    // Echo for the music box: a cold, empty-room feel.
    this.echo = c.createDelay(1); this.echo.delayTime.value = 0.36;
    const fb = c.createGain(); fb.gain.value = 0.32;
    const wet = c.createGain(); wet.gain.value = 0.45;
    this.echo.connect(fb).connect(this.echo); this.echo.connect(wet).connect(this.out);
    // Drone: G + D, detuned saws through a slowly breathing low-pass.
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 240; lp.Q.value = 3;
    const lfo = c.createOscillator(), lfoG = c.createGain();
    lfo.frequency.value = 0.08; lfoG.gain.value = 110; lfo.connect(lfoG).connect(lp.frequency);
    const dg = c.createGain(); dg.gain.value = 0.16; lp.connect(dg).connect(this.out);
    for (const f of [49, 49.4, 73.42]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(); this.nodes.push(o);
    }
    lfo.start(); this.nodes.push(lfo);
    this.n = 0; this.next = c.currentTime + 0.25;
    this.timer = setInterval(() => this.schedule(), 25);
  },

  stop() {
    this.want = false;
    if (!this.on) return;
    this.on = false;
    clearInterval(this.timer);
    const c = Snd.ctx, out = this.out, nodes = this.nodes;
    out.gain.cancelScheduledValues(c.currentTime);
    out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), c.currentTime);
    out.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.7);
    setTimeout(() => { nodes.forEach(o => { try { o.stop(); } catch (e) { /* done */ } }); out.disconnect(); }, 900);
    this.nodes = [];
  },

  setIntensity(x, urgent) { this.x = Math.max(0, Math.min(1, x)); this.urgent = !!urgent; },

  // Eighth-note steps, 6 per bar of 3/4.
  step() { return this.urgent ? 0.15 : 0.24 - 0.06 * this.x; },

  schedule() {
    const c = Snd.ctx;
    while (this.next < c.currentTime + 0.12) {
      this.play(this.next, this.n);
      this.n++;
      this.next += this.step();
    }
  },

  play(t, n) {
    const c = Snd.ctx, e = n % 6, bar = Math.floor(n / 6);
    const box = (f, vol) => {   // music-box note: sine + a bright partial, fast decay, into the echo too
      for (const [m, g, d] of [[1, 1, 1.1], [3.01, 0.18, 0.35], [2, 0.25, 0.6]]) {
        const o = c.createOscillator(), a = c.createGain();
        o.type = 'sine'; o.frequency.value = f * m;
        a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(vol * g, t + 0.005);
        a.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(a); a.connect(this.out); a.connect(this.echo);
        o.start(t); o.stop(t + d + 0.05);
      }
    };
    const tone = (type, f0, f1, dur, vol) => {
      const o = c.createOscillator(), a = c.createGain(), lp = c.createBiquadFilter();
      o.type = type; o.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      lp.type = 'lowpass'; lp.frequency.value = 600;
      a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(lp).connect(a).connect(this.out); o.start(t); o.stop(t + dur + 0.05);
    };
    const bells = vol => {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain();
      s.buffer = Snd.noiseBuffer(0.12); f.type = 'bandpass'; f.frequency.value = 7600; f.Q.value = 3;
      a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      s.connect(f).connect(a).connect(this.out); s.start(t);
    };
    // Ostinato: Bb . A Bb G . (G minor), every bar.
    const ost = { 0: 932.33, 2: 880, 3: 932.33, 4: 783.99 };
    const layer = this.urgent ? 2 : this.x > 0.5 ? 1 : 0;
    // The music box swells with the timer like the bells (user: it started too loud): quiet at the
    // start, full only in the last stretch.
    if (ost[e]) {
      const k = this.urgent ? 1 : 0.25 + 0.6 * this.x;
      box(ost[e], 0.13 * k);
      if (layer >= 1) box(ost[e] / 2, 0.08 * k);
      if (layer >= 2) box(ost[e] * 2, 0.05 * k);
    }
    // Bass falls G F Eb D, two bars each.
    if (e === 0) {
      const bass = [98, 87.31, 77.78, 73.42][Math.floor(bar / 2) % 4];
      tone('sawtooth', bass, bass, this.step() * 6, 0.22);
      tone('sine', 70, 36, 0.25, 0.5);                       // heartbeat
    }
    if (e === 1 && (this.x > 0.3 || this.urgent)) tone('sine', 62, 36, 0.18, 0.3);
    if (e % 2 === 1) bells(0.05 + 0.12 * this.x + (this.urgent ? 0.1 : 0));
  },
};
