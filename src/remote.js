// remote.js — the phone remote, projector side. serve.js relays the phone's button presses here as
// Server-Sent Events; each becomes a fake keydown through the normal Input.onKey. After every change
// the projector posts a small state so the phone can label its buttons. Q shows the join QR code.

const SCENE_NAMES = {
  lobby: 'LOBBY (CAMERA TEST / BLANK)', host: 'HOST TALKS (YOU)', boot: 'SKYNET BOOT', squads: 'SQUADS (NAMES HIDDEN)', reveal: 'TEAM REVEAL (ENTER = NEXT)', perk: 'PERK REVEAL', armory: 'DEFENDERS + NOODLES', score: 'SCOREBOARD', draft: 'THE DRAFT',
  unwrap: 'UNWRAP COUNTDOWN', final: 'FINAL / NUKE', parade: 'CAMO PARADE', carols: 'CAROL DECODER (LIVE)', photos: 'BABY PHOTOS (LIVE)',
};

function sceneName(i) {
  const sc = SCENES[i];
  if (!sc) return '';
  if (sc.type === 'timer') return sc.title + ' TIMER: ' + sc.sub;
  if (sc.type === 'round') return 'ROUND ' + sc.n + ' RULES: ' + sc.title;
  if (sc.type === 'perk') return 'PERK REVEAL: ' + sc.title;
  return SCENE_NAMES[sc.type] || sc.title || sc.type.toUpperCase();
}

const Remote = {
  urls: [],
  qrIdx: -1,           // -1 = QR hidden
  pushTimer: 0,

  init() {
    if (typeof EventSource === 'undefined' || location.protocol === 'file:') return;
    const es = new EventSource('/events');
    es.onmessage = ev => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      this.onMessage(m);
    };
    es.onopen = () => this.push();
    fetch('/remote-info').then(r => r.json()).then(j => { this.urls = j.urls || []; }).catch(() => {});
  },

  // From the phone: a key press, a quip (pre-rendered clip id) or a typed line (a rendered wav's URL).
  onMessage(m) {
    if (m.quip) { if (VOICE_LINES[m.quip]) Voice.say(m.quip); return; }
    if (m.say) { Voice.playUrl(m.say); return; }
    if (m.name) { Scenes.squads.rename(Number(m.name.i), m.name.text); return; }
    if (m.code) Input.onKey({ code: m.code, shiftKey: !!m.shift, repeat: false, remote: true, preventDefault() {} });
  },

  // Debounced: several changes in one tick post once.
  push() {
    if (location.protocol === 'file:' || typeof fetch === 'undefined') return;
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => {
      const sc = SCENES[Show.scene];
      const s = {
        scene: Show.scene, total: SCENES.length, type: sc.type, blank: !!Scenes.lobby.blank,
        title: sceneName(Show.scene), next: sceneName(Show.scene + 1),
        awake: App.awake && !!Snd.ctx && Snd.ctx.state === 'running', muted: !!Show.muted,
        quips: QUIPS.map(q => [q.id, q.text]),
      };
      if (sc.type === 'score') {
        s.squads = SQUADS.map(q => q.name); s.scores = Show.scores.slice();
        s.sel = Scenes.score.sel; s.ranked = !!Scenes.score.ranked;
      }
      if (sc.type === 'carols' || sc.type === 'photos') {
        const h = Scenes[sc.type];
        const cur = h.current ? h.current() : null;
        s.squads = SQUADS.map(q => q.name); s.tally = (h.tally || []).slice();
        s.answer = cur ? (cur.answer || cur.name) : ''; s.revealed = !!h.revealed; s.winner = h.winner; s.right = (h.right || []).slice();
      }
      if (sc.type === 'squads' || sc.type === 'reveal') s.squads = SQUADS.map(q => q.name);
      if (sc.type === 'parade') s.unit = Scenes.parade.i;
      fetch('/state', { method: 'POST', body: JSON.stringify(s) }).catch(() => {});
    }, 30);
  },

  // Q: off → first address → next address … → off.
  toggleQR() {
    const box = document.getElementById('qr');
    // Opening: re-scan the networks first (the hotspot may have been switched on since).
    if (this.qrIdx < 0 && !this.scanning && typeof fetch !== 'undefined' && location.protocol !== 'file:') {
      this.scanning = true;
      fetch('/remote-info').then(res => res.json()).then(j => { if (j.urls && j.urls.length) this.urls = j.urls; })
        .catch(() => {}).then(() => { this.scanning = false; this.showQR(box); });
      return;
    }
    this.showQR(box);
  },

  showQR(box) {
    if (!this.urls.length) {
      box.innerHTML = '<div class="eyebrow">PHONE REMOTE</div><p>No network found. The laptop needs to be on Wi-Fi.</p>';
      box.classList.remove('hidden');
      return;
    }
    this.qrIdx = this.qrIdx + 1 >= this.urls.length ? -1 : this.qrIdx + 1;
    if (this.qrIdx < 0) { box.classList.add('hidden'); return; }
    const u = this.urls[this.qrIdx];
    let svg = '';
    if (typeof qrcode === 'function') { const q = qrcode(0, 'M'); q.addData(u.url); q.make(); svg = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); }
    box.innerHTML = '<div class="eyebrow">PHONE REMOTE // SAME WI-FI AS THIS LAPTOP</div><div class="qr-img">' + svg + '</div>' +
      '<div class="qr-url">' + u.url + '</div><div class="qr-net">' + u.label +
      (this.urls.length > 1 ? ' · Q = TRY ANOTHER NETWORK (' + (this.qrIdx + 1) + '/' + this.urls.length + ')' : ' · Q = HIDE') + '</div>';
    box.classList.remove('hidden');
  },

  hideQR() { this.qrIdx = -1; const b = document.getElementById('qr'); if (b) b.classList.add('hidden'); },
};
