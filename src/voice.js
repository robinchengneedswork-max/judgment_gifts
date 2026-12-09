// voice.js — plays the pre-rendered Skynet clips (voice/<id>.wav) through a robot chain:
// pitched down, ring-modulated, a little grit, a bunker slapback. Missing clip → speechSynthesis.

// When each word of `text` starts in a clip, in seconds at playback rate 1. The clip's pauses are
// found from its loudness (20 ms frames); each sentence (". ") is pinned to the end of one of the
// longest pauses, and its words are spread across it by length. No clip → spread over `fallbackSec`.
function speechWordTimes(samples, sampleRate, text, fallbackSec) {
  const sentences = text.split(/(?<=\.)\s+/).filter(Boolean).map(s => s.split(/\s+/).filter(Boolean));
  const spread = (words, a, b, out) => {
    const w = words.map(x => x.replace(/[^A-Za-z0-9]/g, '').length + 1);
    const total = w.reduce((p, q) => p + q, 0);
    let acc = 0;
    for (const x of w) { out.push(a + (b - a) * acc / total); acc += x; }
  };
  const out = [];
  if (!samples || !samples.length) {
    spread(sentences.flat(), 0, fallbackSec || 5, out);
    return out;
  }
  const hop = Math.round(sampleRate * 0.02);
  const rms = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + hop; j++) s += samples[j] * samples[j];
    rms.push(Math.sqrt(s / hop));
  }
  const peak = Math.max(...rms, 1e-9);
  const loud = rms.map(r => r > peak * 0.06);
  const on = loud.indexOf(true), off = loud.lastIndexOf(true) + 1;
  if (on < 0) { spread(sentences.flat(), 0, samples.length / sampleRate, out); return out; }
  const gaps = [];
  for (let i = on, start = -1; i < off; i++) {
    if (!loud[i] && start < 0) start = i;
    if (loud[i] && start >= 0) { if (i - start >= 4) gaps.push({ start, end: i }); start = -1; }
  }
  const need = sentences.length - 1;
  let cuts = [];
  if (need > 0 && gaps.length >= need) {
    cuts = gaps.slice().sort((a, b) => (b.end - b.start) - (a.end - a.start)).slice(0, need).sort((a, b) => a.start - b.start);
  } else if (need > 0) {
    // Too few pauses found: treat the whole clip as one run of words.
    spread(sentences.flat(), on * 0.02, off * 0.02, out);
    return out;
  }
  sentences.forEach((words, k) => {
    const a = k === 0 ? on : cuts[k - 1].end;
    const b = k === sentences.length - 1 ? off : cuts[k].start;
    spread(words, a * 0.02, b * 0.02, out);
  });
  return out;
}

const Voice = {
  buffers: {},
  started: null,     // { id, at: performance.now(), rate } of the clip that last began playing
  input: null,       // head of the robot chain
  current: null,     // playing source
  token: 0,          // bumps on stop() so a queued sequence abandons itself
  loading: null,

  build() {
    const ctx = Snd.ensure();
    if (!ctx || this.input) return;
    const input = ctx.createGain();

    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 110;
    const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 220; low.gain.value = 5;
    const pres = ctx.createBiquadFilter(); pres.type = 'peaking'; pres.frequency.value = 2400; pres.Q.value = 1.2; pres.gain.value = 4;

    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.2); }
    shaper.curve = curve;

    // Ring modulator: the metallic edge.
    const ring = ctx.createGain(); ring.gain.value = 0;
    const osc = ctx.createOscillator(); osc.frequency.value = 55;
    osc.connect(ring.gain); osc.start();
    const ringWet = ctx.createGain(); ringWet.gain.value = 0.45;
    const dry = ctx.createGain(); dry.gain.value = 0.85;

    // Slapback, like a PA in a bunker.
    const delay = ctx.createDelay(1); delay.delayTime.value = 0.085;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const wet = ctx.createGain(); wet.gain.value = 0.3;

    const out = ctx.createGain(); out.gain.value = 0.7;   // was 1.4: dry + ring + slapback summed past 0 dBFS

    input.connect(hp).connect(low).connect(pres).connect(shaper);
    shaper.connect(dry).connect(out);
    shaper.connect(ring).connect(ringWet).connect(out);
    out.connect(delay); delay.connect(fb).connect(delay); delay.connect(wet).connect(Snd.master);
    out.connect(Snd.master);
    this.input = input;
  },

  // Fetch + decode every clip once (needs the AudioContext, so call after the first key press).
  // The host's own recordings (voice/me/<id>.wav, made on /record) win over the David clips.
  preload() {
    if (this.loading) return this.loading;
    this.build();
    if (!Snd.ctx) return Promise.resolve();
    const ids = Object.keys(VOICE_LINES);
    this.loading = fetch('/voice-me').then(r => r.json()).catch(() => ({ ids: [] })).then(j => {
      this.mine = {};
      for (const id of j.ids || []) this.mine[id] = true;
      return Promise.all(ids.map(id =>
      fetch(this.mine[id] ? 'voice/me/' + id + '.wav?v=' + Date.now() : 'voice/' + id + '.wav')
        .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('missing'))))
        .then(b => Snd.ctx.decodeAudioData(b))
        .then(buf => { this.buffers[id] = buf; })
        .catch(() => { /* falls back to speechSynthesis */ })
    )); }).then(() => {
      const n = Object.keys(this.buffers).length;
      console.log('[voice] ' + n + '/' + ids.length + ' clips loaded');
      return this.loadSquads().then(() => n);
    });
    return this.loading;
  },

  stop() {
    this.token++;
    if (this.current) { try { this.current.stop(); } catch (e) { /* already stopped */ } this.current = null; }
    if (window.speechSynthesis) speechSynthesis.cancel();
  },

  // David clips go a little deeper and slower; the host's own take uses CONFIG.MY_VOICE.
  playBuffer(buf, mine, onEnd) {
    this.build();
    const s = Snd.ctx.createBufferSource();
    s.buffer = buf;
    const my = CONFIG.MY_VOICE || { rate: 1, robot: true };
    s.playbackRate.value = mine ? my.rate : 0.9;
    s.connect(mine && !my.robot ? Snd.master : this.input);
    s.onended = () => { if (this.current === s) this.current = null; if (onEnd) onEnd(); };
    this.current = s;
    s.start();
    return s;
  },

  // Play one clip; resolves when it ends (or at once if muted / unknown).
  playOne(id, token) {
    return new Promise(resolve => {
      if (!id || Show.muted || token !== this.token) { resolve(); return; }
      this.build();
      const buf = this.buffers[id];
      if (buf && Snd.ctx) {
        const s = this.playBuffer(buf, !!(this.mine && this.mine[id]), resolve);
        this.started = { id, at: performance.now(), rate: s.playbackRate.value };
        return;
      }
      const text = VOICE_LINES[id];
      if (!text || !window.speechSynthesis) { resolve(); return; }
      const u = new SpeechSynthesisUtterance(text);
      u.pitch = 0.2; u.rate = 1.06;
      u.onstart = () => { this.started = { id, at: performance.now(), rate: 1, tts: true }; };
      u.onend = resolve; u.onerror = resolve;
      speechSynthesis.speak(u);
    });
  },

  // Squad names: default names use their clip (or the host's recording); custom names are rendered
  // by serve.js in the same David voice. No server (file://) → speechSynthesis reads VOICE_LINES.
  loadSquads() {
    if (!Snd.ctx || typeof fetch === 'undefined') return Promise.resolve();
    return Promise.all(SQUADS.map((s, i) => {
      const id = 'sq' + i;
      const isDefault = i < 6 && s.name === DEFAULT_SQUADS[i];
      const src = isDefault
        ? Promise.resolve(this.mine && this.mine[id] ? 'voice/me/' + id + '.wav' : 'voice/' + id + '.wav')
        : fetch('/tts', { method: 'POST', body: VOICE_LINES[id] || s.name }).then(r => r.json()).then(j => j.src);
      return src.then(u => fetch(u)).then(r => r.arrayBuffer()).then(b => Snd.ctx.decodeAudioData(b))
        .then(buf => { this.buffers[id] = buf; if (!isDefault && this.mine) delete this.mine[id]; })
        .catch(() => { delete this.buffers[id]; });
    }));
  },

  // A one-off clip by URL (the host typed it on the phone; serve.js rendered it). Same robot chain.
  async playUrl(url) {
    this.stop();
    const token = this.token;
    if (Show.muted || !Snd.ctx) return;
    this.build();
    try {
      const buf = await fetch(url).then(r => r.arrayBuffer()).then(b => Snd.ctx.decodeAudioData(b));
      if (token !== this.token) return;
      this.playBuffer(buf, false);
    } catch (e) { console.warn('[voice] typed line failed', e); }
  },

  // Word start times (seconds of real playback) for a line, cached per clip.
  wordTimes(id, text) {
    this.timing = this.timing || {};
    const buf = this.buffers[id];
    const key = id + (buf ? ':' + buf.length : ':tts');
    if (!this.timing[key]) {
      this.timing[key] = buf
        ? speechWordTimes(buf.getChannelData(0), buf.sampleRate, text)
        : speechWordTimes(null, 0, text, text.length * 0.075);
    }
    return this.timing[key];
  },

  // Interrupts whatever is speaking. Accepts one id or a list played back to back.
  async say(ids) {
    this.stop();
    const token = this.token;
    const list = Array.isArray(ids) ? ids : [ids];
    for (const id of list) {
      if (token !== this.token) return;
      await this.playOne(id, token);
    }
  },
};
