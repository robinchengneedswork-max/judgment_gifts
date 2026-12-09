// headless.js — loads the real src/*.js into a vm with a tiny DOM/audio shim, then drives every
// scene through enter/action/update and checks the pure helpers. Run: node test/headless.js

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const os = require('os');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

// ---- shim -------------------------------------------------------------------------------------
function el(id) {
  const classes = new Set();
  return {
    id, textContent: '', _html: '', style: {}, offsetWidth: 1,
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = v; for (const m of v.matchAll(/id="([^"]+)"/g)) elements[m[1]] = elements[m[1]] || el(m[1]); },
    classList: {
      add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c),
      toggle: (c, f) => { const on = f === undefined ? !classes.has(c) : f; if (on) classes.add(c); else classes.delete(c); return on; },
    },
    addEventListener() {}, getContext() { return ctxStub(); }, click() {},
  };
}
const elements = {};
['hud', 'cam', 'stage', 'flash', 'status', 'wake', 'help', 'help-list', 'qr'].forEach(id => { elements[id] = el(id); });
elements.help.classList.add('hidden');

function ctxStub() {
  return new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => ({ addColorStop() {} });
      return () => ({});
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

const spoken = [];
const posts = [];
const later = [];
const flush = () => later.splice(0).forEach(fn => fn());
const sfx = [];
const sandbox = {
  console: { log() {}, warn() {} },
  document: { getElementById: id => elements[id] || null, createElement: () => el('x'), documentElement: { requestFullscreen: () => Promise.resolve() } },
  window: { innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1, addEventListener() {} },
  localStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = v; } },
  performance: { now: () => Date.now() },
  requestAnimationFrame: () => 0,
  setTimeout: (fn, ms) => { if (ms === 30) later.push(fn); return 0; }, clearTimeout: () => {},   // keep only the remote push debounce
  fetch: (url, opts) => { posts.push({ url, body: opts && opts.body }); return Promise.reject(new Error('no fetch')); },
  location: { search: '' },
  URLSearchParams,
  Image: class { set src(v) { this._src = v; } },
  URL: { createObjectURL: () => '', revokeObjectURL() {} },
  Math, JSON, Date, String, Number, Array, Object, Set, Promise, RegExp, Float32Array, Error,
};
sandbox.window.Faces = { camOk: false, ready: false, list: [], gridIdx: 2, video: null };
sandbox.Faces = sandbox.window.Faces;
vm.createContext(sandbox);

const files = ['config', 'state', 'audio', 'voice', 'hud', 'scenes', 'input', 'remote', 'setup'];
vm.runInContext(fs.readFileSync(path.join(ROOT, 'vendor/qrcode.js'), 'utf8'), sandbox, { filename: 'qrcode.js' });
for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', f + '.js'), 'utf8'), sandbox, { filename: f + '.js' });
// main.js calls App.init() at the bottom; run it too (the shim covers what it touches).
vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8'), sandbox, { filename: 'main.js' });
vm.runInContext(`
  this.X = { Input, Remote, qrcode, CONFIG, SQUADS, DEFAULT_SQUADS, CAROLS, QUIPS, VOICE_LINES, Setup, setSquads, squadRanges, digitRanges, SCENES, Show, Scenes, App, HUD, Voice, SFX, Music,
             rankSquads, snakeOrder, fmtClock };
  Voice.say = ids => { (Array.isArray(ids) ? ids : [ids]).forEach(i => __spoken.push(i)); return Promise.resolve(); };
  for (const k of Object.keys(SFX)) SFX[k] = () => __sfx.push(k);
`, Object.assign(sandbox, { __spoken: spoken, __sfx: sfx }));
const X = sandbox.X;

console.log('data');
check('every scene type has a handler', X.SCENES.every(s => X.Scenes[s.type]), X.SCENES.filter(s => !X.Scenes[s.type]).map(s => s.type).join());
const voiceRefs = X.SCENES.map(s => s.voice).filter(Boolean)
  .concat(X.CAROLS.map(c => c.id), X.QUIPS.map(q => q.id), X.SCENES.map(s => s.goVoice).filter(Boolean),
    ['go', 'ten', 'time', 'lock_a', 'lock_b', 'lock_c', 'nolock', 'purpose', 'judges', 'identify', 'enhance', 'picking', 'open', 'rank'],
    X.SQUADS.map((s, i) => 'sq' + i), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => 'n' + n));
const missingLine = voiceRefs.filter(id => !X.VOICE_LINES[id]);
check('every voice id used has a line', missingLine.length === 0, missingLine.join());
const missingWav = Object.keys(X.VOICE_LINES).filter(id => !fs.existsSync(path.join(ROOT, 'voice', id + '.wav')));
check('every voice line has a rendered clip', missingWav.length === 0, missingWav.length + ' missing: ' + missingWav.slice(0, 5).join() + ' (node tools/render-voice.js)');
check('three squads by default (CONFIG.SQUAD_COUNT)', X.SQUADS.length === 3 && X.Show.scores.length === 3);
// The rest of the suite was written against six squads.
X.setSquads(X.DEFAULT_SQUADS.slice(0, 6), 30);
check('carol ids unique', new Set(X.CAROLS.map(c => c.id)).size === X.CAROLS.length);
check('five rounds, numbered 1-5', JSON.stringify(X.SCENES.filter(s => s.type === 'round').map(s => s.n)) === '[1,2,3,4,5]');
const unused = fs.readdirSync(path.join(ROOT, 'voice')).filter(f => f.endsWith('.wav')).map(f => f.replace(/\.wav$/, '')).filter(id => !X.VOICE_LINES[id]);
check('no leftover voice clips', unused.length === 0, unused.join());
const meDir = path.join(ROOT, 'voice', 'me');
const staleMine = fs.existsSync(meDir) ? fs.readdirSync(meDir).filter(f => f.endsWith('.wav')).map(f => f.slice(0, -4)).filter(id => !X.VOICE_LINES[id]) : [];
check('your recordings (voice/me) all match a line', staleMine.length === 0, staleMine.join());
check('MY_VOICE settings present', typeof X.CONFIG.MY_VOICE.rate === 'number' && typeof X.CONFIG.MY_VOICE.robot === 'boolean');

console.log('helpers');
check('rankSquads sorts by points, ties by squad', JSON.stringify(X.rankSquads([3, 7, 3, 0, 7, 1])) === '[1,4,0,2,5,3]');
const snake = X.snakeOrder([2, 0, 1], 7);
check('snakeOrder goes there and back', JSON.stringify(snake) === '[2,0,1,1,0,2,2]', JSON.stringify(snake));
check('fmtClock', X.fmtClock(180) === '3:00' && X.fmtClock(60) === '1:00' && X.fmtClock(9.2) === '0:10' && X.fmtClock(-1) === '0:00');

console.log('scenes');
let threw = '';
for (let i = 0; i < X.SCENES.length; i++) {
  try {
    X.App.go(i);
    const h = X.Scenes[X.SCENES[i].type];
    if (h.update) for (let t = 0; t < 20; t++) h.update(0.05, X.SCENES[i]);
  } catch (e) { threw += i + ':' + e.message + ' '; }
}
check('every scene enters and updates without throwing', !threw, threw);

// timer: Enter starts, runs out, says time
const timerIdx = X.SCENES.findIndex(s => s.type === 'timer' && !s.sec);   // a plain 60 s timer
X.App.go(timerIdx);
spoken.length = 0;
const T = X.Scenes.timer;
T.action();
for (let t = 0; t < 61 / 0.05 + 5; t++) T.update(0.05);
check('round timer runs to TIME', T.cd.done && elements.clock.textContent === 'TIME');
check('music stops at TIME', !X.Music.want);
X.App.go(timerIdx);
X.Scenes.timer.action(); X.Scenes.timer.update(0.1);
check('music plays while a timer runs', X.Music.want && X.Music.x > 0);
X.Scenes.timer.action(); X.Scenes.timer.update(0.1);
check('pausing the timer stops the music', !X.Music.want);
X.Scenes.timer.action(); X.Scenes.timer.update(0.1);
X.App.go(timerIdx + 1);
check('leaving a timer screen stops the music', !X.Music.want);
check('round timer says go, ten, time', ['go', 'ten', 'time'].every(id => spoken.includes(id)), spoken.join());

// Round 1's build timer is 3 minutes; the final attack timer opens with "fire at will"
const r1t = X.SCENES.findIndex(s => s.type === 'timer' && s.sec === 180);
X.App.go(r1t);
check('Round 1 timer runs 3 minutes', T.cd.total === 180 && elements.stage.innerHTML.includes('>3:00<'));
const fireIdx = X.SCENES.findIndex(s => s.goVoice === 'fire');
X.App.go(fireIdx); spoken.length = 0; T.action();
check('attack timer says fire at will', spoken.includes('fire'), spoken.join());

// parade: each unit called with its squad + "state your purpose", then the judges
X.App.go(X.SCENES.findIndex(s => s.type === 'parade'));
spoken.length = 0;
const P = X.Scenes.parade;
for (let k = 0; k < 7; k++) P.action();
check('parade calls all six units then the judges', spoken.filter(id => id === 'purpose').length === 6 && spoken[spoken.length - 1] === 'judges' && elements.stage.innerHTML.includes('JUDGES'), spoken.join());
P.key('Backspace');
check('parade Backspace goes back one', P.i === 5);

// carols: clue → award → points on the scoreboard; undo takes it back; Enter reveals with no point
X.Show.scores = [0, 0, 0, 0, 0, 0];
X.App.go(X.SCENES.findIndex(s => s.type === 'carols'));
const C = X.Scenes.carols;
spoken.length = 0;
C.action();
check('first carol clue is read out', spoken.includes(X.CAROLS[0].id) && elements.stage.innerHTML.includes('>NASAL<'));
const nWords = X.CAROLS[0].clue.split(/\s+/).length;
const wordsOn = () => { let n = 0; for (let k = 0; k < nWords; k++) if (elements['cw' + k] && elements['cw' + k].classList.contains('on')) n++; return n; };
C.update();
check('carol words start hidden (no reading ahead)', wordsOn() === 0 && !elements.stage.innerHTML.includes('class="w on"'));
X.Voice.started = { id: X.CAROLS[0].id, at: Date.now() - 3000, rate: 1 }; C.asked = Date.now() - 3100;
C.update();
check('carol words appear as the voice reaches them', wordsOn() > 2 && wordsOn() < nWords, wordsOn() + '/' + nWords);
X.Voice.started = null; C.asked = Date.now() - 60000;
C.update();
check('with no voice, every word still appears in time', wordsOn() === nWords);
C.key('Digit2');
check('awarding a carol reveals it and scores the squad', C.revealed && X.Show.scores[1] === 1 && C.tally[1] === 1 && elements.stage.innerHTML.includes(X.CAROLS[0].answer));
C.key('Digit3');
check('a revealed carol cannot be awarded twice', X.Show.scores[2] === 0);
C.key('Backspace');
check('undo removes the point', X.Show.scores[1] === 0 && C.tally[1] === 0 && !C.revealed);
C.action();
check('Enter reveals with no point', C.revealed && C.winner === -1 && X.Show.scores.every(n => n === 0));
C.action();
check('next Enter moves to the next carol', C.i === 1 && !C.revealed);
X.App.go(0); X.App.go(X.SCENES.findIndex(s => s.type === 'carols'));
check('leaving and coming back keeps the carol round where it was', C.i === 1);
X.setSquads(X.DEFAULT_SQUADS.slice(0, 3), 30);
const scoresBefore = X.Show.scores.slice();
C.key('Digit5');
check('a number key past the last squad does nothing', !C.revealed && JSON.stringify(X.Show.scores) === JSON.stringify(scoresBefore));
X.setSquads(X.DEFAULT_SQUADS.slice(0, 6), 30);

// photos: no folder → instructions; with a list → pixelated steps, award, reveal
const PH = X.Scenes.photos;
PH.list = []; PH.restart();
X.App.go(X.SCENES.findIndex(s => s.type === 'photos'));
check('no photos explains the photos folder', elements.stage.innerHTML.includes('photos') && elements.stage.innerHTML.includes('01-josh.jpg'));
PH.list = [{ src: 'photos/01-josh.jpg', name: 'JOSH' }, { src: 'photos/02-sarah.png', name: 'SARAH' }];
PH.decoys = [{ src: 'photos/decoys/a.jpg', name: '' }, { src: 'photos/decoys/b.jpg', name: '' }, { src: 'photos/decoys/c.jpg', name: '' }];
PH.sets = null;
spoken.length = 0;
let lockedBig = false; const lockOn0 = X.HUD.lockOn; X.HUD.lockOn = (v, pick) => { lockedBig = pick === 'biggest'; };
PH.action();
check('first target: name over the live camera, locks onto the nearest face', spoken.includes('target') && PH.phase === 'target' && lockedBig && elements.stage.innerHTML.includes('>JOSH<') && X.HUD.dimTarget < 0.5);
const set0 = PH.current().set;
check('four choices, the right photo exactly once, others are decoys or other guests',
  set0.choices.length === 4 && set0.choices.filter(c => c.src === 'photos/01-josh.jpg').length === 1 && set0.choices[set0.at].src === 'photos/01-josh.jpg' && new Set(set0.choices.map(c => c.src)).size === 4);
{
  const sv = { list: PH.list, decoys: PH.decoys, sets: PH.sets };
  PH.list = 'abcdefgh'.split('').map(n => ({ src: 'photos/' + n + '.jpg', name: n }));
  PH.decoys = [1, 2, 3, 4, 5].map(n => ({ src: 'photos/decoys/' + n + '.jpg', name: '' }));
  let leak = false, short = false, maxUse = 0; const use = {};
  for (let run = 0; run < 50; run++) {
    PH.deal();
    PH.sets.forEach((set, i) => {
      if (set.choices.length !== 4) short = true;
      set.choices.forEach((c, k) => { if (k !== set.at && PH.list.slice(0, i + 1).some(q => q.src === c.src)) leak = true; });
    });
  }
  PH.sets.forEach(set => set.choices.forEach((c, k) => { if (k !== set.at && c.src.includes('decoys')) use[c.src] = (use[c.src] || 0) + 1; }));
  maxUse = Math.max(...Object.values(use));
  check('wrong choices never show someone already identified (8 guests, 5 decoys)', !leak && !short);
  check('decoys are spread out (none more than 3 times)', maxUse <= 3, JSON.stringify(use));
  Object.assign(PH, sv);
}
PH.action();
check('Enter shows A-D and asks which infant', PH.phase === 'choices' && spoken.includes('which') && /id="ph3"/.test(elements.stage.innerHTML) && !PH.revealed);
check('the phone remote gets the letter + name', PH.current().answer === 'ABCD'[set0.at] + ' · JOSH');
PH.key('Digit6');
check('number keys before the reveal give no points', X.Show.scores[5] === 0 && !PH.revealed);
spoken.length = 0; PH.action();
check('Enter starts a 3-2-1 count', PH.phase === 'count' && spoken.includes('n3'));
PH.action();
check('Enter during the count does nothing', PH.phase === 'count' && !PH.revealed);
for (let k = 0; k < 80; k++) PH.update(0.05);
check('count ends in hands up', PH.phase === 'show' && spoken.includes('n1') && spoken.includes('hands') && elements.stage.innerHTML.includes('HANDS UP'), spoken.join());
PH.action();
check('Enter reveals the match', PH.revealed && elements.stage.innerHTML.includes('class="choice right"') && spoken.includes('match'));
PH.key('Digit6'); PH.key('Digit2'); PH.key('Digit4'); PH.key('Digit4');
check('every cell that got it right scores (tap again = undo)', X.Show.scores[5] === 1 && X.Show.scores[1] === 1 && X.Show.scores[3] === 0 && PH.tally[5] === 1 && elements.stage.innerHTML.includes('POINT: '));
PH.key('Backspace');
check('Backspace removes the last point', X.Show.scores[1] === 0 && X.Show.scores[5] === 1);
PH.action();
check('next Enter moves to the next target', PH.i === 1 && PH.phase === 'target' && !PH.revealed);
X.HUD.lockOn = lockOn0;
X.Show.scores = [0, 0, 0, 0, 0, 0];

// score: select squad 3, add 5, rank
X.Show.scores = [0, 0, 0, 0, 0, 0];
X.App.go(X.SCENES.findIndex(s => s.type === 'score'));
const SC = X.Scenes.score;
SC.key('Digit3');
for (let n = 0; n < 5; n++) SC.key('ArrowUp');
SC.key('ArrowDown');
check('scoreboard edits the selected squad', X.Show.scores[2] === 4, JSON.stringify(X.Show.scores));
SC.action();
check('Enter ranks the scoreboard', SC.ranked && elements.stage.innerHTML.indexOf('HUNTER-KILLERS') < elements.stage.innerHTML.indexOf('TECH NOIR'));

// draft follows the ranking
X.App.go(X.SCENES.findIndex(s => s.type === 'draft'));
spoken.length = 0;
X.Scenes.draft.action();
check('draft calls the top squad first', spoken.join() === 'picking,sq2', spoken.join());
X.Scenes.draft.key('Backspace');
check('Backspace undoes a pick', X.Scenes.draft.pick === 0);
check('draft calls each cell once, in points order', X.Scenes.draft.order.length === X.SQUADS.length && new Set(X.Scenes.draft.order).size === X.SQUADS.length && X.Scenes.draft.order[0] === 2);

// unwrap counts down out loud
X.App.go(X.SCENES.findIndex(s => s.type === 'unwrap'));
spoken.length = 0;
const U = X.Scenes.unwrap;
U.action();
for (let t = 0; t < 230; t++) U.update(0.05);
check('unwrap counts 10..1 then OPEN', spoken.includes('n10') && spoken.includes('n1') && spoken[spoken.length - 1] === 'open', spoken.join());

// lock-on with no faces seeks then reports none
X.HUD.tracks = [];
X.HUD.lockOn(false);
for (let t = 0; t < 40; t++) X.HUD.update(0.05, Date.now() + t * 50);
check('lock-on without faces still completes', X.HUD.lock && X.HUD.lock.phase === 'locked');

// phone remote: a relayed key drives the show, doesn't arm sound, and the phone gets told
console.log('remote');
X.App.go(0);
const wasAwake = X.App.awake;
posts.length = 0;
X.Input.onKey({ code: 'ArrowRight', shiftKey: false, repeat: false, remote: true, preventDefault() {} });
check('remote NEXT advances the screen', X.Show.scene === 1);
check('remote press is not treated as the sound gesture', X.App.awake === wasAwake);
flush();
const lastState = posts.filter(p => p.url === '/state').pop();
const st = lastState && JSON.parse(lastState.body);
check('projector posts its state for the phone', st && st.scene === 1 && st.total === X.SCENES.length && st.title === 'SKYNET BOOT', lastState && lastState.body);
X.App.go(X.SCENES.findIndex(s => s.type === 'score'));
X.Input.onKey({ code: 'Digit5', remote: true, preventDefault() {} });
X.Input.onKey({ code: 'ArrowUp', remote: true, preventDefault() {} });
flush();
const sst = JSON.parse(posts.filter(p => p.url === '/state').pop().body);
check('scoreboard state carries squads, scores and selection', sst.squads.length === 6 && sst.sel === 4 && sst.scores[4] === X.Show.scores[4] && X.Show.scores[4] >= 1, JSON.stringify(sst) + ' ' + JSON.stringify(X.Show.scores));
X.Remote.urls = [{ url: 'http://192.168.1.20:8072/remote?t=abc123', label: 'Wi-Fi / network' }];
X.Remote.showQR(elements.qr); X.Remote.qrIdx = 0;  // toggleQR re-scans over fetch first; drive the display directly
check('Q shows a QR code with the join address', elements.qr.innerHTML.includes('<svg') && elements.qr.innerHTML.includes('192.168.1.20') && !elements.qr.classList.contains('hidden'));
X.Remote.toggleQR();
check('Q again hides it (one network)', elements.qr.classList.contains('hidden'));
check('phone state lists the quips', Array.isArray(st.quips) && st.quips.length === X.QUIPS.length && st.quips[0][1] === X.QUIPS[0].text);
check('quip ids are q_ ids the server accepts', X.QUIPS.every(q => /^q_[a-z0-9_]+$/.test(q.id)) && new Set(X.QUIPS.map(q => q.id)).size === X.QUIPS.length);
spoken.length = 0;
X.Remote.onMessage({ quip: X.QUIPS[0].id });
X.Remote.onMessage({ quip: 'q_not_a_line' });
check('a relayed quip is spoken, unknown ones ignored', spoken.join() === X.QUIPS[0].id, spoken.join());
let played = null; const realPlay = X.Voice.playUrl; X.Voice.playUrl = u => { played = u; };
X.Remote.onMessage({ say: '/said/3.wav?n=3' });
X.Voice.playUrl = realPlay;
check('a typed line plays its rendered clip', played === '/said/3.wav?n=3');
const before = X.Show.scene;
X.Remote.onMessage({ code: 'ArrowRight' });
check('a relayed key still drives the show', X.Show.scene === before + 1);

// run of show: carols decide the draft, gifts are opened before Super Soldier (built from the wrapping)
console.log('order + setup');
const at = t => X.SCENES.findIndex(sc => sc.type === t);
const ss = X.SCENES.findIndex(sc => sc.title === 'CHRISTMAS CAMOUFLAGE');
check('carols → scoreboard → draft → unwrap → reprogram a terminator', at('carols') < at('score') && at('score') < at('draft') && at('draft') < at('unwrap') && at('unwrap') < ss);
check('round screens are short (≤3 rules, ≤60 chars each)', X.SCENES.filter(sc => sc.type === 'round').every(sc => sc.rules.length <= 3 && sc.rules.every(r => r.length <= 60) && sc.prize));
X.Show.scores = [0, 0, 0, 0, 0, 0];
X.App.go(at('carols'));
X.Scenes.carols.restart(); X.Scenes.carols.action(); X.Scenes.carols.key('Digit4');
X.App.go(at('draft')); spoken.length = 0; X.Scenes.draft.action();
check('the carol winner picks the first gift', spoken.join() === 'picking,sq3', spoken.join());

// team setup
check('phone digits split into cells', JSON.stringify(X.digitRanges(3)) === JSON.stringify(['0 – 3', '4 – 6', '7 – 9']) && X.digitRanges(8).length === 8 && X.digitRanges(8)[7] === '9' && X.digitRanges(2)[1] === '5 – 9');
check('number-card ranges split the room', JSON.stringify(X.squadRanges(4, 30)) === JSON.stringify(['1 – 8', '9 – 16', '17 – 23', '24 – 30']) && X.squadRanges(6, 30)[5] === '26 – 30');
X.setSquads(['red team', 'blue team', 'GREEN', 'gold'], 30);
check('four custom squads', X.SQUADS.length === 4 && X.SQUADS[0].name === 'RED TEAM' && X.Show.scores.length === 4 && X.VOICE_LINES.sq0 === 'Red team.' && X.SQUADS[3].range === '24 – 30');
X.App.go(at('squads'));
check('squads screen hides the names', !elements.stage.innerHTML.includes('BLUE TEAM') && elements.stage.innerHTML.includes('RECEIVED'));
X.App.go(at('reveal'));
check('reveal starts with every name redacted', !elements.stage.innerHTML.includes('RED TEAM') && X.Scenes.reveal.shown === 0);
X.Scenes.reveal.action(); spoken.length = 0;
for (let k = 0; k < 30; k++) X.Scenes.reveal.update(0.05);
check('Enter decrypts the first cell and says it', X.Scenes.reveal.shown === 1 && elements.stage.innerHTML.includes('RED TEAM') && !elements.stage.innerHTML.includes('BLUE TEAM') && spoken.includes('sq0'), spoken.join());
for (let n = 0; n < 6; n++) { X.Scenes.reveal.action(); for (let k = 0; k < 30; k++) X.Scenes.reveal.update(0.05); }
check('all four decrypted, then Enter does nothing', X.Scenes.reveal.shown === 4 && ['RED TEAM', 'BLUE TEAM', 'GREEN', 'GOLD'].every(n => elements.stage.innerHTML.includes(n)));
X.setSquads(X.DEFAULT_SQUADS.slice(0, 8), 40);
X.App.go(at('score'));
X.Input.onKey({ code: 'Digit8', remote: true, preventDefault() {} });
X.Input.onKey({ code: 'ArrowUp', remote: true, preventDefault() {} });
check('eight squads: key 8 scores the eighth', X.SQUADS.length === 8 && X.Show.scores[7] === 1 && X.VOICE_LINES.sq7);
X.Scenes.carols.tally = null; X.App.go(at('carols')); X.Scenes.carols.restart(); X.Scenes.carols.action(); X.Scenes.carols.key('Digit8');
check('eight squads: carol point for squad 8', X.Scenes.carols.tally.length === 8 && X.Scenes.carols.tally[7] === 1);
X.setSquads(['ONLY ONE'], 30);
check('at least two squads', X.SQUADS.length === 2);
X.Setup.open = true;
const sceneBefore = X.Show.scene;
X.Input.onKey({ code: 'ArrowRight', preventDefault() {} });
check('keys go to the setup form while it is open', X.Show.scene === sceneBefore);
X.Setup.open = false;
X.setSquads(X.DEFAULT_SQUADS.slice(0, 6), 30);
check('back to the defaults restores the recorded names', X.SQUADS.length === 6 && X.VOICE_LINES.sq1 === 'Cyberdyne.' && !X.VOICE_LINES.sq6);

// Cells name themselves on FIND YOUR CELL: projector key 2 → type → Enter, or the phone's /name relay
X.Show.scores = [1, 2, 3, 4, 5, 6];
X.App.go(at('squads'));
X.Input.onKey({ code: 'Digit2', preventDefault() {} });
check('number key opens a name box on that cell', X.Scenes.squads.editing === 1 && elements.stage.innerHTML.includes('id="cell-name"'));
const sceneAtName = X.Show.scene;
X.Input.onKey({ code: 'ArrowRight', preventDefault() {} });
check('typing a name does not change screens', X.Show.scene === sceneAtName && X.Scenes.squads.editing === 1);
spoken.length = 0; elements['cell-name'].value = 'the tinsel boys';
X.Input.onKey({ code: 'Enter', preventDefault() {} });
check('Enter renames the cell, keeps the scores', X.Scenes.squads.editing === -1 && X.SQUADS[1].name === 'THE TINSEL BOYS' && X.Show.scores[5] === 6 && !elements.stage.innerHTML.includes('THE TINSEL BOYS') && spoken.includes('received'));
X.Remote.onMessage({ name: { i: 0, text: 'Elf Ops' } });
check('the phone names a cell', X.SQUADS[0].name === 'ELF OPS' && X.SQUADS.length === 6);
X.Remote.onMessage({ name: { i: 9, text: 'nope' } }); X.Remote.onMessage({ name: { i: 2, text: '   ' } });
check('bad phone names are ignored', X.SQUADS.length === 6 && X.SQUADS[2].name === X.DEFAULT_SQUADS[2]);
X.Input.onKey({ code: 'Digit3', remote: true, preventDefault() {} });
check('remote number keys do not open the name box', X.Scenes.squads.editing === -1);
X.setSquads(X.DEFAULT_SQUADS.slice(0, 6), 30);
X.Show.scores = X.SQUADS.map(() => 0);

// Perks: no up-front table; each game ends with a perk reveal (user, 2026-12-03)
const perkScenes = X.SCENES.filter(sc => sc.type === 'perk');
check('no perks table; a perk reveal after every game', !X.SCENES.some(sc => sc.type === 'table') && perkScenes.length === 5 && perkScenes.every(sc => X.VOICE_LINES[sc.say]));
check('round prizes keep the perk classified', X.SCENES.filter(sc => sc.type === 'round').every(sc => sc.prize.includes('classified')));
X.App.go(X.SCENES.indexOf(perkScenes[4])); spoken.length = 0;
check('perk starts CLASSIFIED', elements.stage.innerHTML.includes('CLASSIFIED') && !elements.stage.innerHTML.includes('THE FINAL STEAL'));
for (let k = 0; k < 60; k++) X.Scenes.perk.update(0.05);
check('perk decrypts and the unit announces it', elements['perk-t'] ? elements['perk-t'].textContent === 'THE FINAL STEAL' : true, '');
check('perk voice line plays', spoken.includes('p5'), spoken.join());

// Defenders (round 5): one noodle each, the points leader gets a second
X.setSquads(X.DEFAULT_SQUADS.slice(0, 3), 30);
X.Show.scores = [4, 7, 1];
X.App.go(at('armory')); spoken.length = 0;
check('defenders screen: leader gets 2 noodles, others 1', elements.stage.innerHTML.includes('2 NOODLES') && elements.stage.innerHTML.split('1 NOODLE<').length === 3 && X.Scenes.armory.leaders().join() === '1');
X.Scenes.armory.action();
check('Enter says the leading cell', spoken.includes('sq1'), spoken.join());
X.Show.scores = [7, 7, 1];
check('a tie gives both leaders the second noodle', X.Scenes.armory.leaders().join() === '0,1');
X.setSquads(X.DEFAULT_SQUADS.slice(0, 6), 30);
X.Show.scores = X.SQUADS.map(() => 0);

// Every screen with an Enter action has a phone button for it
{
  const html = fs.readFileSync(path.join(ROOT, 'remote.html'), 'utf8');
  const block = html.slice(html.indexOf('const ACTION = {'), html.indexOf('};', html.indexOf('const ACTION = {')));
  const missing = [...new Set(X.SCENES.map(sc => sc.type))].filter(ty => X.Scenes[ty] && X.Scenes[ty].action && !(' ' + block.replace(/[{,]/g, ' ')).includes(' ' + ty + ': '));
  check('every scene with an Enter action has a phone action button', missing.length === 0, missing.join());
}

// Lobby: camera test ⇄ blank terminal, silent either way
X.App.go(at('lobby'));
check('lobby opens on the camera test', !X.Scenes.lobby.blank && elements.stage.innerHTML.includes('CAMERA TEST'));
X.Input.onKey({ code: 'Enter', preventDefault() {} });
check('Enter blanks the lobby to a bare cursor', X.Scenes.lobby.blank && elements.stage.innerHTML.includes('cursor') && !elements.stage.innerHTML.includes('JUDGMENT'));
check('the lobby has no voice line or auto-lock', !X.SCENES[at('lobby')].voice && !X.SCENES[at('lobby')].ambient);
X.Input.onKey({ code: 'KeyC', preventDefault() {} });
check('C brings the camera test back', !X.Scenes.lobby.blank);
X.Scenes.carols.tally = null;

// Christmas understanding bar: one after each round, always climbing, stalls at 99, final shows 100
const xs = X.SCENES.filter(sc => sc.type === 'xmas');
check('a Christmas bar after every round, climbing to 99', xs.length === 5 && xs.every((sc, i) => sc.from < sc.to && (i === 0 ? sc.from === 0 : sc.from === xs[i - 1].to)) && xs[4].to === 99, xs.map(sc => sc.from + '>' + sc.to).join());
check('every Christmas bar has a lesson and a voice line', xs.every(sc => sc.lesson && X.VOICE_LINES[sc.say]));
X.App.go(X.SCENES.indexOf(xs[0]));
spoken.length = 0;
for (let t = 0; t < 120; t++) X.Scenes.xmas.update(0.05);
check('the bar counts up, then shows its lesson and speaks', elements.xpct.textContent === '21%' && X.Scenes.xmas.done && spoken.includes('x1'), elements.xpct.textContent + ' ' + spoken.join());
X.App.go(X.SCENES.findIndex(sc => sc.type === 'final'));
check('the final screen shows Christmas at 100%', elements.stage.innerHTML.includes('CHRISTMAS: 100%'));

// tracker module parses
const tmp = path.join(os.tmpdir(), 'jd-tracker-check.mjs');
fs.writeFileSync(tmp, fs.readFileSync(path.join(ROOT, 'src/tracker.js'), 'utf8'));
let parses = true;
try { execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' }); } catch (e) { parses = false; }
fs.unlinkSync(tmp);
check('tracker.js parses as a module', parses);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
