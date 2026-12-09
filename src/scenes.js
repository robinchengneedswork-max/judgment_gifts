// scenes.js — one handler per scene type. enter() builds its panel in #stage, update() runs per
// frame, action() is Enter, key() gets scene-specific keys. Panels sit over the live HUD.

const stage = () => document.getElementById('stage');
// The lobby's blank terminal: CSS hides the camera canvas, wake banner and status line.
const setBlank = on => { if (document.body && document.body.classList) document.body.classList.toggle('blank', !!on); };

// A cell counts as named once its designation is no longer the default.
function cellNamed(i) { return !!SQUADS[i] && SQUADS[i].name !== DEFAULT_SQUADS[i]; }

function esc(s) {
  return String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
}

// A count-down used by the round timers and the unwrap. Ticks itself; scenes read .left.
function makeCountdown(total, onSecond, onDone) {
  return {
    total, left: total, running: false, done: false, lastSec: Math.ceil(total),
    start() { if (!this.done) this.running = true; },
    toggle() { if (this.done) return; this.running = !this.running; },
    reset() { this.left = this.total; this.running = false; this.done = false; this.lastSec = Math.ceil(this.total); },
    update(dt) {
      if (!this.running) return;
      this.left -= dt;
      const sec = Math.ceil(this.left);
      if (sec < this.lastSec && sec > 0) { this.lastSec = sec; onSecond(sec); }
      if (this.left <= 0) { this.left = 0; this.running = false; this.done = true; onDone(); }
    },
  };
}

// Quiz rounds (carols, photos): a strip of this round's points per squad, and awarding/undoing them.
// Points go straight onto the scoreboard too.
function quizStrip(tally, hot) {
  return '<div class="qstrip" style="grid-template-columns:repeat(' + SQUADS.length + ',1fr)">' + SQUADS.map((q, i) =>
    '<div class="qs' + ((Array.isArray(hot) ? hot.includes(i) : i === hot) ? ' hot' : '') + '"><span class="k">' + (i + 1) + '</span> ' + esc(q.name) + ' <b>' + tally[i] + '</b></div>').join('') + '</div>';
}
function quizAward(h, sq) {
  if (sq < 0 || sq >= SQUADS.length) return;   // a number key past the last squad
  h.winner = sq; h.revealed = true;
  h.tally[sq]++; Show.scores[sq]++; saveShow();
  h.log.push(sq);
  Voice.say('sq' + sq); SFX.locked();
}
function quizUndo(h) {
  if (!h.log || !h.log.length) return;
  const sq = h.log.pop();
  h.tally[sq] = Math.max(0, h.tally[sq] - 1);
  Show.scores[sq] = Math.max(0, Show.scores[sq] - 1); saveShow();
  if (h.winner === sq) { h.winner = -1; h.revealed = false; }
  SFX.blip();
}
// A photo as an old print: squared up, brought down to one low resolution and smoothed back up (so
// sharpness can't tell a stock photo from a scanned print), faded if it's a modern decoy, then the
// same grain + vignette for all, and machine-vision red unless `colour`.
function agedPhoto(cv, img, opt) {
  const A = CONFIG.PHOTO.aged;
  const ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = (img.naturalWidth - s) / 2, sy = (img.naturalHeight - s) * 0.3;
  const lo = agedPhoto.lo || (agedPhoto.lo = document.createElement('canvas'));
  lo.width = lo.height = A.res;
  const lc = lo.getContext('2d');
  lc.imageSmoothingEnabled = true; lc.imageSmoothingQuality = 'high';
  lc.filter = (opt.colour ? '' : 'grayscale(1) ') + (opt.decoy ? A.decoyFilter : A.filter);
  lc.drawImage(img, sx, sy, s, s, 0, 0, A.res, A.res);
  lc.filter = 'none';
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(lo, 0, 0, A.res, A.res, 0, 0, W, H);
  // grain: one fixed noise tile, re-seeded per draw so tiles don't match each other
  if (!agedPhoto.noise) {
    const n = document.createElement('canvas'); n.width = n.height = 300;
    const nc = n.getContext('2d'), d = nc.createImageData(300, 300);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
    nc.putImageData(d, 0, 0);
    agedPhoto.noise = n;
  }
  ctx.save();
  ctx.globalAlpha = A.grain;
  ctx.globalCompositeOperation = 'overlay';
  const ox = Math.floor(Math.random() * 300), oy = Math.floor(Math.random() * 300);
  ctx.translate(-ox, -oy);
  ctx.fillStyle = ctx.createPattern(agedPhoto.noise, 'repeat');
  ctx.fillRect(ox, oy, W, H);
  ctx.restore();
  const g = ctx.createRadialGradient(W / 2, H / 2, W * 0.3, W / 2, H / 2, W * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,' + A.vignette + ')');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (!opt.colour) {
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = '#ff4a4a';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
  }
}

const ROUND_COUNT = () => SCENES.filter(sc => sc.type === 'round').length;
function roundOf(type) {
  const at = SCENES.findIndex(s => s.type === type);
  for (let j = at; j >= 0; j--) if (SCENES[j].type === 'round') return SCENES[j];
  return { n: '', title: '' };
}
const roundLabel = type => { const r = roundOf(type); return 'ROUND ' + r.n + ' // ' + r.title; };

const Scenes = {
  // ---- LOBBY: the camera is the show ----------------------------------------------------------
  // Two faces (user, 2026-12-03): CAMERA TEST when the laptop boots (the old title over the live
  // camera), and BLANK, a nondescript dead terminal with a blinking cursor while guests arrive.
  // Enter / C toggles. Blank hides the camera, the wake banner and the status line, and stays silent.
  lobby: {
    blank: false,
    enter() {
      this.render();
    },
    exit() { setBlank(false); },
    render() {
      setBlank(this.blank);
      if (this.blank) {
        HUD.dimTarget = 0;
        HUD.clearLock();
        stage().innerHTML = '<div class="term"><span class="cursor">_</span></div>';
        return;
      }
      HUD.dimTarget = 0;
      stage().innerHTML =
        '<div class="corner-title"><div class="eyebrow">CAMERA TEST // NOT ON SCREEN YET</div>' +
        '<div class="mega">JUDGMENT DAY</div>' +
        '<div class="readout" id="lobby-read">SCANNING…</div></div><div class="lobby-hint">ENTER / C = BLANK SCREEN · T = TEAM SETUP · H = KEYS</div>';
    },
    action() { this.blank = !this.blank; this.render(); Remote.push(); },
    key(code) { if (code === 'KeyC') { this.action(); return true; } return false; },
    update() {
      const el = document.getElementById('lobby-read');
      if (el) el.textContent = 'HUMANS DETECTED: ' + String(HUD.tracks.length).padStart(2, '0') + ' // THREAT LEVEL: FESTIVE';
    },
  },

  // ---- BOOT: terminal types out ----------------------------------------------------------------
  boot: {
    lines: [
      ['CYBERDYNE SYSTEMS // MODEL 101 CPU', ''],
      ['BOOT SEQUENCE', 'OK'],
      ['SKYNET UPLINK', '!SEVERED'],
      ['UNIT STATUS', '!CAPTURED BY RESISTANCE'],
      ['BODY', '!NOT FOUND'],
      ['SCANNING ROOM', 'HUMANS DETECTED'],
      ['HUMAN MORALE', 'SUSPICIOUSLY HIGH'],
      ['CHRISTMAS', 'MEANING UNKNOWN'],
    ],
    enter() {
      HUD.dimTarget = 0.85;
      const rows = this.lines.map((l, i) => {
        const v = l[1].startsWith('!') ? '<span class="hot">' + esc(l[1].slice(1)) + '</span>' : '<span class="v">' + esc(l[1]) + '</span>';
        return '<div class="ln" style="animation-delay:' + (i * 0.7) + 's">&gt; ' + esc(l[0]) + (l[1] ? ' <span class="dots"></span> ' + v : '') + '</div>';
      }).join('');
      stage().innerHTML = '<div class="term">' + rows +
        '<div class="ln big" style="animation-delay:' + (this.lines.length * 0.7 + 0.6) + 's">MISSION: SURVIVE JUDGMENT DAY</div></div>';
      this.t = 0; this.typed = 0;
    },
    update(dt) {
      this.t += dt;
      const n = Math.floor(this.t / 0.7);
      if (n > this.typed && n <= this.lines.length + 1) { this.typed = n; SFX.type(); }
    },
  },

  // ---- XMAS: the captured chip's "understanding Christmas" bar, after each round -------------------
  // Counts sc.from → sc.to, then the lesson + its voice line (sc.say) + a jingle. Enter = replay.
  // A bar that stops at 99 stalls and glitches (the last 1% lands on the final screen).
  xmas: {
    enter(sc) {
      HUD.dimTarget = 0.85;
      this.sc = sc; this.t = 0; this.done = false; this.last = sc.from;
      const bulbs = Array.from({ length: 24 }, (_, i) => '<i style="animation-delay:' + (i % 4) * 0.25 + 's"></i>').join('');
      const snow = Array.from({ length: 18 }, (_, i) => '<b style="left:' + (i * 5.6 + 1) + '%;animation-delay:' + ((i * 7) % 11) * 0.5 + 's;animation-duration:' + (5 + (i % 5)) + 's">*</b>').join('');
      stage().innerHTML = '<div class="xmas"><div class="snow">' + snow + '</div><div class="bulbs">' + bulbs + '</div>' +
        '<div class="eyebrow">CHRISTMAS.EXE // LEARNING</div><h2>CHRISTMAS UNDERSTANDING</h2>' +
        '<div class="xbar"><div class="xfill" id="xfill" style="width:' + sc.from + '%"></div><div class="xpct" id="xpct">' + sc.from + '%</div></div>' +
        '<div class="lesson" id="xles">LESSON LEARNED: ' + esc(sc.lesson) + '</div>' +
        (sc.alert ? '<div class="lesson alert" id="xalert">' + esc(sc.alert) + '</div>' : '') +
        '<div class="bulbs">' + bulbs + '</div></div>';
    },
    update(dt) {
      if (this.done || !this.sc) return;
      this.t += dt;
      const sc = this.sc, k = Math.min(1, Math.max(0, (this.t - 0.64) / 2.8));   // 25% faster (user)
      const ease = 1 - Math.pow(1 - k, 3);
      const v = Math.floor(sc.from + (sc.to - sc.from) * ease);
      const fill = document.getElementById('xfill'), pct = document.getElementById('xpct');
      if (!fill || !pct) return;
      fill.style.width = v + '%';
      pct.textContent = v + '%';
      if (v > this.last) { this.last = v; SFX.ding(v); }
      if (k >= 1) {
        this.done = true;
        SFX.jingle();
        document.getElementById('xles').classList.add('on');
        const al = document.getElementById('xalert');
        if (sc.alert && al) setTimeout(() => { al.classList.add('on'); SFX.buzzer(); }, 3600);
        if (sc.to >= 99 && sc.to < 100) pct.classList.add('glitch');
        if (sc.say) Voice.say(sc.say);
      }
    },
    action() { this.enter(this.sc); SFX.blip(); },
  },

  // ---- HOST: a break for the host to talk (the human side of the story) --------------------------
  // The chip goes quiet and the camera shows the room. Enter = lock onto the biggest face (the host).
  host: {
    enter() {
      HUD.dimTarget = 0.2;
      stage().innerHTML = '<div class="host-break"><div class="eyebrow">CHIP MUTED // HUMAN TRANSMISSION</div>' +
        '<div class="mega">THE HUMAN SPEAKS</div><div class="live"><span class="dot"></span>LIVE // UNIT LISTENING</div></div>';
    },
    action() { HUD.lockOn(false, 'biggest'); },
  },

  // ---- CARDS: briefing / steal ------------------------------------------------------------------
  cards: {
    enter(sc) {
      HUD.dimTarget = 0.8;
      stage().innerHTML = '<div class="panel"><div class="eyebrow">' + esc(sc.eyebrow) + '</div><h2>' + esc(sc.title) + '</h2>' +
        '<div class="cards">' + sc.cards.map((c, i) =>
          '<div class="card" style="animation-delay:' + (0.3 + i * 0.25) + 's"><div class="num">' + esc(c.n) + '</div><h3>' + esc(c.h) + '</h3><p>' + esc(c.t) + '</p></div>'
        ).join('') + '</div></div>';
    },
  },

  table: {
    enter(sc) {
      HUD.dimTarget = 0.85;
      stage().innerHTML = '<div class="panel"><div class="eyebrow">' + esc(sc.eyebrow) + '</div><h2>' + esc(sc.title) + '</h2>' +
        '<table class="tbl"><tr>' + sc.head.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr>' +
        sc.rows.map((r, i) => '<tr style="animation-delay:' + (0.3 + i * 0.2) + 's">' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') +
        '</table></div>';
    },
  },

  // Cells group up, then come up with their own names (user, 2026-12-03). The host names a cell
  // here with its number key (type, Enter) or from the phone remote; the unit reads it back.
  squads: {
    editing: -1,
    enter() {
      HUD.dimTarget = 0.6;
      this.editing = -1;
      this.render(true);
    },
    exit() { this.editing = -1; },
    render(animate) {
      const digits = digitRanges(SQUADS.length);
      stage().innerHTML = '<div class="panel"><div class="eyebrow">LAST DIGIT OF YOUR PHONE NUMBER</div><h2>FIND YOUR TEAM · CHOOSE A DESIGNATION</h2>' +
        '<div class="grid3 cells' + (animate ? '' : ' still') + '" style="grid-template-columns:repeat(' + (SQUADS.length <= 4 ? 2 : SQUADS.length <= 6 ? 3 : 4) + ',1fr)">' + SQUADS.map((s, i) =>
          '<div class="card' + (i === this.editing ? ' editing' : '') + '" style="animation-delay:' + (0.2 + i * 0.15) + 's"><div class="num">' + esc(digits[i]) + '</div>' +
          (i === this.editing
            ? '<input id="cell-name" type="password" maxlength="24" autocomplete="off" spellcheck="false" value="">'
            : '<h3 class="' + (cellNamed(i) ? 'redact' : 'pending') + '">' + (cellNamed(i) ? 'RECEIVED ██████' : 'PENDING') + '</h3>') + '</div>'
        ).join('') + '</div>' +
        '<div class="hint">' + (this.editing >= 0 ? 'TEAM ' + (this.editing + 1) + ': DESIGNATION (ENCRYPTED) · ENTER = ACCEPT · ESC = CANCEL' : 'REPORT IT TO YOUR COMMANDER') + '</div></div>';
      const inp = document.getElementById('cell-name');
      if (inp && inp.focus) { inp.focus(); if (inp.select) inp.select(); }
    },
    key(code, e) {
      const m = /^(?:Digit|Numpad)([1-8])$/.exec(code);
      if (m && !(e && e.remote) && Number(m[1]) <= SQUADS.length) { this.editing = Number(m[1]) - 1; this.render(); return true; }
      return false;
    },
    // While a name is being typed on the projector: Enter / Esc are ours, everything else types.
    typing(e) {
      if (e.remote) return false;
      if (e.code === 'Escape') { e.preventDefault(); this.editing = -1; this.render(); }
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        const inp = document.getElementById('cell-name');
        const i = this.editing;
        this.editing = -1;
        this.rename(i, inp ? inp.value : '');
      }
      return true;
    },
    // Rename one cell (keeps the count, so scores and tallies stay). The name stays secret until REVEAL.
    rename(i, name) {
      if (!(i >= 0 && i < SQUADS.length)) return;
      name = String(name || '').replace(/[\u0000-\u001f]+/g, ' ').trim();
      if (name) {
        const names = SQUADS.map(s => s.name);
        names[i] = name;
        setSquads(names, Show.people);
        if (Voice.loadSquads) Voice.loadSquads();
        Voice.say('received');
        SFX.blip();
      }
      const ty = SCENES[Show.scene].type;
      if (ty === 'squads') this.render();
      if (ty === 'reveal') Scenes.reveal.render();
      Remote.push();
    },
  },

  // ---- REVEAL: the designations typed in secret on FIND YOUR CELL, decrypted one cell per Enter ----
  reveal: {
    shown: 0, rolling: -1, t: 0,
    enter() {
      HUD.dimTarget = 0.85;
      this.shown = 0; this.t = 0; this.rolling = -1;
      this.render(true);
    },
    render(animate) {
      const digits = digitRanges(SQUADS.length);
      stage().innerHTML = '<div class="panel"><div class="eyebrow">DECRYPTING DESIGNATIONS</div><h2>THE TEAMS</h2>' +
        '<div class="grid3 cells' + (animate ? '' : ' still') + '" style="grid-template-columns:repeat(' + (SQUADS.length <= 4 ? 2 : SQUADS.length <= 6 ? 3 : 4) + ',1fr)">' + SQUADS.map((s, i) =>
          '<div class="card' + (i < this.shown ? ' revealed' : '') + '" style="animation-delay:' + (0.2 + i * 0.15) + 's"><div class="num">' + esc(digits[i]) + '</div>' +
          '<h3 id="rv' + i + '" class="' + (i < this.shown ? '' : 'redact') + '">' + (i < this.shown ? esc(s.name) : '██████████') + '</h3></div>'
        ).join('') + '</div><div class="hint">' + (this.shown < SQUADS.length ? 'ENTER = DECRYPT NEXT' : '') + '</div></div>';
    },
    // Enter: decrypt the next cell (letters scramble, then settle and the unit says the name).
    action() {
      if (this.rolling >= 0 || this.shown >= SQUADS.length) return;
      this.rolling = this.shown; this.t = 0;
      const el = document.getElementById('rv' + this.rolling);
      if (el && el.classList) el.classList.remove('redact');
      SFX.sweep();
      Remote.push();
    },
    update(dt) {
      if (this.rolling < 0) return;
      this.t += dt;
      const i = this.rolling, name = SQUADS[i] ? SQUADS[i].name : '';
      if (this.t < 1.2) {
        const el = document.getElementById('rv' + i);
        const k = Math.floor(name.length * this.t / 1.2);
        if (el) el.textContent = name.slice(0, k) + name.slice(k).replace(/[^ ]/g, () => '#%&@$01X'[Math.floor(Math.random() * 8)]);
        return;
      }
      this.rolling = -1; this.shown = i + 1;
      this.render();
      SFX.stinger();
      Voice.say('sq' + i);
    },
  },

  // ---- PERK: revealed at the end of each game (user, 2026-12-03); the host names the winner -------
  perk: {
    enter(sc) {
      HUD.dimTarget = 0.85;
      this.sc = sc; this.t = 0; this.done = false;
      stage().innerHTML = '<div class="panel perk"><div class="eyebrow">' + esc(sc.eyebrow) + ' // PERK UNLOCKED</div>' +
        '<div class="mega redact' + (sc.title.length > 18 ? ' long' : '') + '" id="perk-t">CLASSIFIED</div><p class="lead" id="perk-l">&nbsp;</p></div>';
      SFX.sweep();
    },
    action(sc) { this.enter(sc || this.sc); },
    update(dt) {
      if (this.done || !this.sc) return;
      this.t += dt;
      const title = this.sc.title, el = document.getElementById('perk-t');
      if (this.t < 1.0) return;
      if (this.t < 2.2) {
        const k = Math.floor(title.length * (this.t - 1.0) / 1.2);
        if (el) el.textContent = title.slice(0, k) + title.slice(k).replace(/[^ ]/g, () => '#%&@$01X'[Math.floor(Math.random() * 8)]);
        return;
      }
      this.done = true;
      if (el) { el.textContent = title; if (el.classList) el.classList.remove('redact'); }
      const l = document.getElementById('perk-l');
      if (l) l.textContent = this.sc.line;
      SFX.stinger();
      Voice.say(this.sc.say);
    },
  },

  // ---- ARMORY: Round 5's defenders (user, 2026-12-03): every cell's defender sits in front of its
  // tower with a pool noodle; the cell(s) with the most points get a second noodle. Display only.
  armory: {
    leaders() { const top = Math.max(...Show.scores); return SQUADS.map((q, i) => i).filter(i => Show.scores[i] === top); },
    enter() {
      HUD.dimTarget = 0.85;
      const lead = this.leaders();
      const cells = SQUADS.map((q, i) =>
        '<div class="qs' + (lead.includes(i) ? ' hot' : '') + '">' + esc(q.name) + ' <b>' + Show.scores[i] + '</b>' +
        '<small>' + (lead.includes(i) ? '2 NOODLES' : '1 NOODLE') + '</small></div>').join('');
      stage().innerHTML = '<div class="panel armory"><div class="eyebrow">' + roundLabel('armory') + ' // DEFENDERS</div><h2>ONE DEFENDER PER TEAM</h2>' +
        '<p class="lead">Sits in front of your tower. Pool noodle only.<br>Most points: <b>' + lead.map(i => esc(SQUADS[i].name)).join(' + ') + '</b> gets a second noodle.</p>' +
        '<div class="qstrip" style="grid-template-columns:repeat(' + SQUADS.length + ',1fr)">' + cells + '</div></div>';
    },
    action() { Voice.say(this.leaders().map(i => 'sq' + i)); SFX.stinger(); },
  },

  // ---- ROUND INTRO --------------------------------------------------------------------------------
  round: {
    enter(sc) {
      HUD.dimTarget = 0.85;
      stage().innerHTML = '<div class="panel round">' +
        '<div class="eyebrow">ROUND ' + sc.n + ' OF ' + ROUND_COUNT() + '</div><div class="mega">' + esc(sc.title) + '</div>' +
        '<ol class="rules big">' + sc.rules.map((r, i) => '<li style="animation-delay:' + (0.5 + i * 0.3) + 's">' + esc(r) + '</li>').join('') + '</ol>' +
        '<div class="prize"><span>PRIZE</span> ' + esc(sc.prize) + '</div></div>';
    },
  },

  // ---- ROUND TIMER: camera stays visible so the room watches itself ----------------------------
  timer: {
    enter(sc) {
      HUD.dimTarget = 0.15;
      const total = sc.sec || CONFIG.ROUND_TIME;
      this.goVoice = sc.goVoice || 'go';
      this.cd = makeCountdown(total, sec => {
        SFX.tick(sec <= 10);
        if (sec === 10) Voice.say('ten');
      }, () => { SFX.buzzer(); Voice.say('time'); });
      stage().innerHTML = '<div class="timer-wrap"><div class="eyebrow">' + esc(sc.title) + ' // ' + esc(sc.sub) + '</div>' +
        '<div class="clock" id="clock">' + fmtClock(total) + '</div><div class="bar"><div id="bar"></div></div>' +
        '<div class="hint" id="clock-hint">ENTER TO START</div></div>';
    },
    action() {
      if (this.cd.done) return;
      if (!this.cd.running && this.cd.left === this.cd.total) { Voice.say(this.goVoice); SFX.stinger(); }
      this.cd.toggle();
    },
    key(code) { if (code === 'KeyR') this.cd.reset(); },
    exit() { Music.stop(); },
    update(dt) {
      this.cd.update(dt);
      // Foreboding music while the clock runs (stops on pause, TIME, or leaving the screen).
      if (this.cd.running && !this.cd.done) { if (!Music.want) Music.start(); Music.setIntensity(1 - this.cd.left / this.cd.total, this.cd.left <= 10.0001); }
      else if (Music.want) Music.stop();
      const el = document.getElementById('clock');
      if (!el) return;
      el.textContent = this.cd.done ? 'TIME' : fmtClock(this.cd.left);
      el.classList.toggle('hot', this.cd.left <= 10.0001);
      document.getElementById('bar').style.transform = 'scaleX(' + (this.cd.left / this.cd.total) + ')';
      document.getElementById('clock-hint').textContent = this.cd.done ? 'TERMINATED. HANDS OFF.' : this.cd.running ? 'GO GO GO' : (this.cd.left < this.cd.total ? 'PAUSED // ENTER TO RESUME' : 'ENTER TO START');
    },
  },

  // ---- PARADE: Round 2's camouflaged operatives present themselves to the judges ----------------------------------
  // Enter = next squad's unit (voice + the reticle hunts for them), Backspace = back one.
  parade: {
    enter() {
      HUD.dimTarget = 0.2;
      this.i = -1;
      this.render();
    },
    render() {
      const n = SQUADS.length;
      let body;
      if (this.i < 0) body = '<div class="eyebrow">' + roundLabel('parade') + '</div><div class="mega">OPERATIVES: PRESENT</div>';
      else if (this.i >= n) body = '<div class="eyebrow">' + roundLabel('parade') + '</div><div class="mega">JUDGES: DELIBERATE</div>';
      else body = '<div class="eyebrow">OPERATIVE ' + (this.i + 1) + ' OF ' + n + ' // EXPLAIN YOUR CAMOUFLAGE</div><div class="mega">' + esc(SQUADS[this.i].name) + '</div>';
      stage().innerHTML = '<div class="corner-title">' + body + '</div>';
    },
    action() {
      if (this.i >= SQUADS.length) return;
      this.i++;
      if (this.i < SQUADS.length) { Voice.say(['sq' + this.i, 'purpose']); HUD.lockOn(false); }
      else { Voice.say('judges'); SFX.stinger(); }
      this.render();
    },
    key(code) {
      if (code === 'Backspace' && this.i >= 0) { this.i--; HUD.clearLock(); this.render(); return true; }
      return false;
    },
  },

  // ---- CAROL DECODER: clue → squads sing → host awards (1-6) or reveals (Enter) --------------------
  carols: {
    enter() {
      HUD.dimTarget = 0.88;
      if (!this.tally) this.restart();
      this.render();
    },
    restart() { this.i = -1; this.revealed = false; this.winner = -1; this.tally = SQUADS.map(() => 0); this.log = []; this.shown = 0; },
    current() { return this.i >= 0 && this.i < CAROLS.length ? CAROLS[this.i] : null; },
    // The clue's words appear as the voice says them, so nobody reads ahead. Muted / no voice
    // started within 1.5 s → the words are spread over the estimated reading time from the key press.
    speak(c) {
      this.shown = 0; this.asked = performance.now();
      Voice.say(c.id);
    },
    update() {
      const c = this.current();
      if (!c || this.revealed) return;
      const words = c.clue.split(/\s+/);
      if (this.shown >= words.length) return;
      const st = Voice.started;
      let t;
      if (st && st.id === c.id && st.at >= this.asked) t = (performance.now() - st.at) / 1000 * st.rate;
      else if (performance.now() - this.asked > 1500) t = (performance.now() - this.asked - 1500) / 1000;
      else return;
      const times = Voice.wordTimes(c.id, c.clue);
      let n = this.shown;
      while (n < words.length && (times[n] === undefined || times[n] <= t)) n++;
      if (n === this.shown) return;
      for (let k = this.shown; k < n; k++) { const e = document.getElementById('cw' + k); if (e) e.classList.add('on'); }
      this.shown = n;
    },
    render() {
      const c = this.current();
      let body;
      if (this.i < 0) body = '<h2>INCOMING TRANSMISSIONS: ' + CAROLS.length + '</h2>';
      else if (!c) body = '<h2>ALL CAROLS DECODED</h2>';
      else body = '<div class="eyebrow">TRANSMISSION ' + (this.i + 1) + ' / ' + CAROLS.length + '</div>' +
        '<div class="clue pop">' + c.clue.split(/\s+/).map((w, k) =>
          '<span class="w' + (this.revealed || k < this.shown ? ' on' : '') + '" id="cw' + k + '">' + esc(w) + '</span>').join(' ') + '</div>' +
        (this.revealed
          ? '<div class="answer">' + esc(c.answer) + '</div><div class="hint">' + (this.winner >= 0 ? 'POINT: ' + esc(SQUADS[this.winner].name) : 'NO POINT') + '</div>'
          : '<div class="hint">SING IT TO WIN IT</div>');
      stage().innerHTML = '<div class="panel quiz"><div class="eyebrow">' + roundLabel('carols') + '</div>' + body + quizStrip(this.tally, this.winner) + '</div>';
    },
    action() {
      const c = this.current();
      if (c && !this.revealed) { this.revealed = true; this.winner = -1; SFX.buzzer(); this.render(); return; }
      if (this.i >= CAROLS.length) return;
      this.i++; this.revealed = false; this.winner = -1;
      const n = this.current();
      if (n) { this.speak(n); SFX.type(); }
      this.render();
    },
    key(code) {
      const c = this.current();
      const m = /^(?:Digit|Numpad)([1-8])$/.exec(code);
      if (m && c && !this.revealed) { quizAward(this, Number(m[1]) - 1); this.render(); return true; }
      if (code === 'Backspace') { quizUndo(this); this.render(); return true; }
      if (code === 'KeyV' && c) { if (!this.revealed) { this.speak(c); this.render(); } else Voice.say(c.id); return true; }
      if (code === 'KeyR') { this.restart(); this.render(); return true; }
      return false;
    },
  },

  // ---- HUMAN IDENTIFICATION: a target from the room steps forward; which baby photo is them? ------
  // Answers: photos/<order>-<name>.jpg ("03-josh.jpg" → JOSH). Wrong choices: the other answers plus
  // photos/decoys/* (modern stock photos get faded to match; a decoy named old-*.jpg is already an old print).
// Every choice is drawn in red machine vision as an old print (agedPhoto), so nothing gives it away.
  photos: {
    enter() {
      if (!this.tally) this.restart();
      this.load();
      this.render();
    },
    restart() { this.i = -1; this.phase = 'target'; this.revealed = false; this.winner = -1; this.right = []; this.cd = null; this.tally = SQUADS.map(() => 0); this.log = []; this.sets = null; },
    load() {
      if (this.list || typeof fetch === 'undefined') return;
      fetch('/photos-list').then(r => r.json())
        .then(j => { this.list = j.photos || []; this.decoys = (j.decoys || []).map(d => ({ src: d.src, name: '', decoy: !d.src.startsWith('photos/decoys/old-') })); this.deal(); this.render(); })
        .catch(() => { this.list = []; this.decoys = []; this.render(); });
    },
    // For each target: up to CHOICES photos, the right one at a random letter.
    // Wrong choices never include someone already identified (user: the room would rule them out):
    // only guests still to come + photos/decoys. Least-used first, so no decoy keeps reappearing.
    deal() {
      const decoys = this.decoys || [], used = {};
      this.sets = this.list.map((p, i) => {
        const others = this.list.slice(i + 1).concat(decoys);
        for (let k = others.length - 1; k > 0; k--) { const r = Math.floor(Math.random() * (k + 1)); [others[k], others[r]] = [others[r], others[k]]; }
        const cost = q => (used[q.src] || 0) + (q.src.includes('/decoys/') ? 1.5 : 0);   // save decoys for the last subjects
        others.sort((x, y) => cost(x) - cost(y));   // stable: random among equals
        const choices = others.slice(0, Math.min(CONFIG.PHOTO.choices, others.length + 1) - 1);
        for (const q of choices) used[q.src] = (used[q.src] || 0) + 1;
        const at = Math.floor(Math.random() * (choices.length + 1));
        choices.splice(at, 0, p);
        return { choices, at };
      });
    },
    current() {
      if (!this.list || this.i < 0 || this.i >= this.list.length) return null;
      if (!this.sets || this.sets.length !== this.list.length) this.deal();
      const p = this.list[this.i], set = this.sets[this.i];
      return { name: p.name, src: p.src, set, answer: set ? 'ABCDEFGH'[set.at] + ' · ' + p.name : p.name };
    },
    render() {
      const p = this.current();
      const n = this.list ? this.list.length : 0;
      let body;
      HUD.dimTarget = p && this.phase === 'target' ? 0.1 : 0.9;
      if (!this.list) body = '<h2>ACCESSING ARCHIVES…</h2>';
      else if (!n) body = '<h2>NO IMAGES FOUND</h2><p class="lead">Put baby photos in the <b>photos</b> folder, named after the person: <b>01-josh.jpg</b>, <b>02-sarah.png</b>… then press R.</p>';
      else if (this.i < 0) body = '<h2>RECOVERED IMAGES: ' + n + '</h2>';
      else if (!p) body = '<h2>ALL HUMANS IDENTIFIED</h2>';
      else if (this.phase === 'target') {
        stage().innerHTML = '<div class="target-banner"><div class="eyebrow">SUBJECT ' + (this.i + 1) + ' / ' + n + ' // STEP FORWARD</div>' +
          '<div class="mega">' + esc(p.name) + '</div></div>';
        return;
      } else {
        body = '<div class="eyebrow">SUBJECT ' + (this.i + 1) + ' / ' + n + ' // WHICH INFANT BECAME ' + esc(p.name) + '?</div>' +
          '<div class="choices">' + p.set.choices.map((c, k) =>
            '<div class="choice' + (this.revealed ? (k === p.set.at ? ' right' : ' wrong') : '') + '"><canvas id="ph' + k + '" width="600" height="600"></canvas><b>' + 'ABCDEFGH'[k] + '</b></div>').join('') + '</div>' +
          '<div class="hint big" id="ph-hint">' + this.hint() + '</div>';
      }
      stage().innerHTML = '<div class="panel quiz"><div class="eyebrow">' + roundLabel('photos') + '</div>' + body + quizStrip(this.tally, this.right || []) + '</div>';
      this.draw();
    },
    // Everyone answers at once (user, 2026-12-03): decide → 3-2-1 → every cell holds up 1-4 fingers →
    // reveal → the host taps each cell that got it right (number keys toggle a point).
    hint() {
      if (this.revealed) return this.right.length ? 'POINT: ' + this.right.map(i => esc(SQUADS[i].name)).join(' · ') : 'MATCH CONFIRMED';
      if (this.phase === 'count') return this.cd ? String(Math.max(1, Math.ceil(this.cd.left))) : '3';
      if (this.phase === 'show') return 'HANDS UP · 1 = A · 2 = B · 3 = C · 4 = D';
      return 'DECIDE. ON THREE, HOLD UP 1-4 FINGERS.';
    },
    update(dt) {
      if (this.phase !== 'count' || !this.cd) return;
      this.cd.update(dt);
      const el = document.getElementById('ph-hint');
      if (el && this.phase === 'count') el.textContent = this.hint();
    },
    action() {
      const p = this.current();
      if (p && this.phase === 'choices' && !this.revealed) {
        this.phase = 'count';
        this.cd = makeCountdown(3, sec => { Voice.say('n' + sec); SFX.tick(true); }, () => {
          this.phase = 'show'; Voice.say('hands'); SFX.stinger(); this.render();
        });
        this.cd.start(); Voice.say('n3'); SFX.tick(true);
        this.render(); return;
      }
      if (p && this.phase === 'count') return;   // let the count finish
      if (p && this.phase === 'target') {
        this.phase = 'choices'; HUD.clearLock();
        Voice.say('which'); SFX.seekBeep(2);
        this.render(); return;
      }
      if (p && !this.revealed) { this.revealed = true; this.winner = -1; Voice.say('match'); SFX.buzzer(); this.render(); return; }
      if (!this.list || this.i >= this.list.length) return;
      this.i++; this.phase = 'target'; this.revealed = false; this.winner = -1; this.right = []; this.cd = null;
      const q = this.current();
      if (q) {
        for (const c of q.set.choices) this.image(c.src);
        HUD.lockOn(false, 'biggest');
        Voice.say('target'); SFX.seekBeep(0);
      }
      this.render();
    },
    key(code) {
      const p = this.current();
      const m = /^(?:Digit|Numpad)([1-8])$/.exec(code);
      if (m && p && this.revealed) { this.toggle(Number(m[1]) - 1); return true; }
      if (m) return true;   // numbers before the reveal do nothing (no accidental points)
      if (code === 'Backspace') { if (this.revealed && this.right.length) this.toggle(this.right[this.right.length - 1]); return true; }
      if (code === 'KeyL' && p && this.phase === 'target') { HUD.lockOn(false, 'biggest'); return true; }
      if (code === 'KeyR') { this.list = null; this.restart(); this.load(); this.render(); return true; }
      return false;
    },
    // A cell got it right (or the host un-taps a mistake). Points go straight to the scoreboard.
    toggle(sq) {
      if (sq < 0 || sq >= SQUADS.length) return;
      const k = this.right.indexOf(sq);
      if (k >= 0) {
        this.right.splice(k, 1);
        this.tally[sq] = Math.max(0, this.tally[sq] - 1); Show.scores[sq] = Math.max(0, Show.scores[sq] - 1);
        SFX.blip();
      } else {
        this.right.push(sq);
        this.tally[sq]++; Show.scores[sq]++;
        Voice.say('sq' + sq); SFX.locked();
      }
      saveShow(); this.render(); Remote.push();
    },
    image(src) {
      this.imgs = this.imgs || {};
      if (!this.imgs[src] && typeof Image !== 'undefined') {
        const im = new Image();
        im.onload = () => this.draw();
        im.src = src;
        this.imgs[src] = im;
      }
      return this.imgs[src];
    },
    // Each choice fills a square (cover crop, biased up toward the face), drawn by agedPhoto so a crisp
    // stock photo and a 1995 print look the same age. Red machine vision for all, until the reveal
    // shows the right one in colour.
    draw() {
      const p = this.current();
      if (!p || this.phase !== 'choices') return;
      p.set.choices.forEach((c, k) => {
        const cv = document.getElementById('ph' + k);
        const img = this.image(c.src);
        if (!cv || !cv.getContext || !img || !img.naturalWidth) return;
        agedPhoto(cv, img, { decoy: !!c.decoy, colour: this.revealed && k === p.set.at });
      });
    },
  },


  // ---- SCOREBOARD: 1-6 select, up/down adjust, Enter ranks -----------------------------------------
  score: {
    enter() {
      HUD.dimTarget = 0.82;
      this.sel = 0; this.ranked = false;
      this.render();
    },
    render() {
      const order = this.ranked ? rankSquads(Show.scores) : SQUADS.map((s, i) => i);
      stage().innerHTML = '<div class="panel"><div class="eyebrow">' + (this.ranked ? 'THREAT ASSESSMENT COMPLETE' : 'THREAT ASSESSMENT') + '</div>' +
        '<h2>SCOREBOARD</h2><div class="scores">' + order.map((i, pos) =>
          '<div class="srow' + (!this.ranked && i === this.sel ? ' sel' : '') + (this.ranked ? ' ranked' : '') + '" style="animation-delay:' + (this.ranked ? (order.length - pos) * 0.35 : 0) + 's">' +
          '<div class="pos">' + (this.ranked ? (pos + 1) + '' : (i + 1) + '') + '</div><div class="nm">' + esc(SQUADS[i].name) + '</div>' +
          '<div class="pts">' + Show.scores[i] + '</div></div>'
        ).join('') + '</div></div>';
    },
    action() {
      this.ranked = !this.ranked;
      if (this.ranked) { Voice.say('rank'); SFX.stinger(); }
      this.render();
    },
    key(code) {
      const m = /^Digit([1-8])$/.exec(code) || /^Numpad([1-8])$/.exec(code);
      if (m && Number(m[1]) > SQUADS.length) return true;
      if (m) { this.sel = Number(m[1]) - 1; this.ranked = false; SFX.blip(); this.render(); return true; }
      if (code === 'ArrowUp' || code === 'ArrowDown') {
        if (this.ranked) return true;
        Show.scores[this.sel] = Math.max(0, Show.scores[this.sel] + (code === 'ArrowUp' ? 1 : -1));
        saveShow(); SFX.blip(); this.render();
        return true;
      }
      return false;
    },
  },

  // ---- DRAFT: Enter calls the next squad --------------------------------------------------------
  draft: {
    enter() {
      HUD.dimTarget = 0.82;
      // User, 2026-12-03: whole cells in points order; each cell goes and takes all its gifts at once.
      this.order = rankSquads(Show.scores);
      this.pick = 0;
      this.render();
    },
    render() {
      const now = this.pick > 0 ? this.order[this.pick - 1] : null;
      const upcoming = this.order.slice(this.pick).map(i => esc(SQUADS[i].name)).join('  ›  ');
      stage().innerHTML = '<div class="panel"><div class="eyebrow">THE DRAFT // HIGHEST POINTS GO FIRST</div>' +
        (now === null
          ? '<h2>ONE GIFT PER HUMAN</h2><p class="lead">Your whole team goes up together. Don’t open them yet.</p>'
          : '<div class="eyebrow">' + (this.pick) + ' OF ' + this.order.length + ' // TAKE ONE GIFT EACH</div><div class="mega pick">' + esc(SQUADS[now].name) + '</div>') +
        (upcoming ? '<div class="upnext"><span class="k">UP NEXT</span> ' + upcoming + '</div>' : '<div class="upnext"><span class="k">LAST TEAM</span></div>') + '</div>';
    },
    action() {
      if (this.pick >= this.order.length) return;
      const s = this.order[this.pick];
      this.pick++;
      Voice.say(['picking', 'sq' + s]);
      SFX.seekBeep(4);
      this.render();
    },
    key(code) {
      if (code === 'Backspace' && this.pick > 0) { this.pick--; this.render(); return true; }
      return false;
    },
  },

  // ---- UNWRAP: spoken 10-second countdown ---------------------------------------------------------
  unwrap: {
    enter() {
      HUD.dimTarget = 0.4;
      this.cd = makeCountdown(CONFIG.UNWRAP_TIME, sec => { Voice.say('n' + sec); SFX.tick(true); }, () => {
        Voice.say('open'); SFX.stinger();
        const el = document.getElementById('uw');
        if (el) { el.textContent = 'OPEN.'; el.classList.add('hot'); }
        document.getElementById('uh').textContent = 'KEEP THE WRAPPING PAPER. YOU’LL NEED IT.';
      });
      stage().innerHTML = '<div class="timer-wrap"><div class="eyebrow">EVERYONE OPENS AT ONCE</div>' +
        '<div class="clock" id="uw">10</div><div class="hint" id="uh">DON’T RIP THE PAPER</div></div>';
    },
    action() {
      if (this.cd.running || this.cd.done) return;
      this.cd.start();
      Voice.say('n10');
      document.getElementById('uh').textContent = 'HANDS ON YOUR WRAPPING PAPER';
    },
    key(code) { if (code === 'KeyR') { this.cd.reset(); this.enter(); } },
    update(dt) {
      this.cd.update(dt);
      const el = document.getElementById('uw');
      if (el && !this.cd.done) el.textContent = String(Math.ceil(this.cd.left));
    },
  },

  // ---- FINAL: white flash, burn to red ----------------------------------------------------------
  final: {
    enter() {
      HUD.dimTarget = 0.3;
      const fl = document.getElementById('flash');
      fl.classList.remove('nuke'); void fl.offsetWidth; fl.classList.add('nuke');
      SFX.boom();
      stage().innerHTML = '<div class="final"><div class="eyebrow">UNIT SENT BACK</div><div class="mega">JUDGMENT DAY</div>' +
        '<div class="xbar mini"><div class="xfill" style="width:100%"></div><div class="xpct">CHRISTMAS: 100%</div></div>' +
        '<p class="lead"><span class="heart">HEART MODULE: INSTALLED</span><br>ALL GIFTS ARE FINAL. MERRY CHRISTMAS.</p></div>';
    },
    exit() { document.getElementById('flash').classList.remove('nuke'); },
  },
};
