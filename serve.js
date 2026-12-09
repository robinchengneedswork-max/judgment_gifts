// serve.js — static server + the phone remote relay. Camera access needs a secure context
// (localhost counts), and MediaPipe and the voice clips are fetched, which file:// can't do.
//
// Phone remote: the projector page (on localhost) listens on /events (Server-Sent Events). A phone on
// the same Wi-Fi opens /remote?t=TOKEN (the QR code, Q on the projector) and POSTs key codes to /key;
// the server relays them to the projector, which runs them through the normal key handler. The
// projector POSTs a small /state after every change so the phone can label its buttons.
// LAN clients may only reach the remote page and its two endpoints, and only with the token.

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const dgram = require('dgram');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PORT = Number(process.env.PORT) || 8072;   // PORT=8079 node serve.js runs a second copy
const ROOT = __dirname;
const TOKEN = crypto.randomBytes(3).toString('hex');
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.json': 'application/json',
  '.wav': 'audio/wav', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
};
const ALLOWED_KEYS = /^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Enter|Escape|Backspace|Key[LVMPGSREB]|Digit[0-9])$/;

// ---- which address the phones should use (from Endor: skip the Windows hotspot adapter, prefer the
// interface the OS routes outward through, i.e. the house Wi-Fi). HOST_IP pins one by hand.
const VIRTUAL = /vethernet|vmware|virtualbox|hyper-v|docker|loopback|bluetooth|zerotier|tailscale|wsl|tap-|npcap/i;
const HOTSPOT_PREFIX = '192.168.137.';
const PHONE_HOTSPOT = ['172.20.10.', '192.168.43.', '192.168.49.'];
function ipCandidates(routed) {
  const out = [];
  for (const [name, ifaces] of Object.entries(os.networkInterfaces())) {
    for (const i of ifaces || []) {
      if ((i.family !== 'IPv4' && i.family !== 4) || i.internal || i.address.startsWith('169.254.')) continue;
      const a = i.address;
      let score = PHONE_HOTSPOT.some(p => a.startsWith(p)) ? 80 : a.startsWith(HOTSPOT_PREFIX) ? 60
        : /^(10\.|192\.168\.)/.test(a) ? 50 : /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 45 : 10;
      if (VIRTUAL.test(name)) score -= 30;
      if (a === routed) score += 100;
      out.push({ address: a, name: a === routed ? 'Wi-Fi / network' : a.startsWith(HOTSPOT_PREFIX) ? 'this laptop’s hotspot' : name, score });
    }
  }
  out.sort((x, y) => y.score - x.score);
  if (process.env.HOST_IP) out.unshift({ address: process.env.HOST_IP.trim(), name: 'pinned (HOST_IP)', score: 999 });
  return out;
}
function routedAddress() {
  return new Promise(resolve => {
    let done = false;
    const sock = dgram.createSocket('udp4');
    const finish = v => { if (done) return; done = true; try { sock.close(); } catch (e) {} resolve(v); };
    sock.on('error', () => finish(null));
    try { sock.connect(53, '8.8.8.8', () => { try { finish(sock.address().address); } catch (e) { finish(null); } }); } catch (e) { finish(null); }
    setTimeout(() => finish(null), 800);
  });
}
let ROUTED = null;
const remoteUrls = () => ipCandidates(ROUTED).map(c => ({ url: 'http://' + c.address + ':' + PORT + '/remote?t=' + TOKEN, label: c.name }));

// ---- typed lines: the host types on the phone, Windows "David" renders a wav, the projector plays it
// through the same robot chain. One PowerShell stays running so each line takes ~1 s, not ~3.
const SAY_DIR = path.join(os.tmpdir(), 'judgment-day-say');
let speaker = null, sayQueue = [], sayN = 0;
function startSpeaker() {
  if (process.platform !== 'win32') return null;
  fs.mkdirSync(SAY_DIR, { recursive: true });
  const script = path.join(SAY_DIR, 'speaker.ps1');
  fs.writeFileSync(script, [
    'Add-Type -AssemblyName System.Speech',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    "try { $s.SelectVoice('Microsoft David Desktop') } catch { }",
    '$s.Rate = 0',   // was -2; user 2026-12-03: 25% faster
    '$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
    "[Console]::Out.WriteLine('ready')",
    'while ($null -ne ($l = [Console]::In.ReadLine())) {',
    "  $p = $l.Split('|')",
    '  try {',
    '    $s.SetOutputToWaveFile($p[0], $fmt)',
    '    $s.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p[1])))',
    '    $s.SetOutputToNull()',
    "    [Console]::Out.WriteLine('ok')",
    "  } catch { $s.SetOutputToNull(); [Console]::Out.WriteLine('err') }",
    '}',
  ].join('\r\n'));
  const p = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '';
  p.stdout.on('data', d => {
    buf += d;
    let k;
    while ((k = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, k).trim(); buf = buf.slice(k + 1);
      if (line !== 'ok' && line !== 'err') continue;
      const job = sayQueue.shift();
      if (job) job(line === 'ok');
    }
  });
  p.on('exit', () => { speaker = null; sayQueue.splice(0).forEach(fn => fn(false)); });
  p.on('error', () => { speaker = null; sayQueue.splice(0).forEach(fn => fn(false)); });
  return p;
}
function renderSay(text) {
  return new Promise(resolve => {
    if (!speaker) speaker = startSpeaker();
    if (!speaker) { resolve(null); return; }
    const n = ++sayN;
    const file = path.join(SAY_DIR, 'say-' + (n % 20) + '.wav');
    sayQueue.push(ok => resolve(ok ? '/said/' + (n % 20) + '.wav?n=' + n : null));
    speaker.stdin.write(file + '|' + Buffer.from(text, 'utf8').toString('base64') + '\n');
  });
}

// ---- relay ------------------------------------------------------------------------------------
const listeners = new Set();
let state = { scene: 0, total: 0, title: 'PROJECTOR NOT OPEN', type: 'none' };
let lastSeen = 0;

const isLocal = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); }
function body(req) {
  return new Promise(resolve => { let s = ''; req.on('data', d => { s += d; if (s.length > 1e5) req.destroy(); }); req.on('end', () => resolve(s)); });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  const local = isLocal(req);
  const tokenOk = url.searchParams.get('t') === TOKEN;

  if (p === '/events' && local) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(': hello\n\n');
    listeners.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => { clearInterval(ping); listeners.delete(res); });
    return;
  }
  if (p === '/state' && req.method === 'POST' && local) {
    try { state = JSON.parse(await body(req)); lastSeen = Date.now(); } catch (e) {}
    res.writeHead(204); res.end(); return;
  }
  // Re-scanned on every Q, so a hotspot switched on (or Wi-Fi lost) after start is picked up.
  // Round 4's baby photos: photos/<order>-<name>.<ext>, sorted by file name. Name = the answer.
  if (p === '/photos-list' && local) {
    let files = [];
    try { files = fs.readdirSync(path.join(ROOT, 'photos')).filter(f => /\.(jpe?g|png|webp|gif)$/i.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); } catch (e) {}
    // Wrong choices only: photos/decoys/* (never an answer).
    let decoys = [];
    try { decoys = fs.readdirSync(path.join(ROOT, 'photos', 'decoys')).filter(f => /\.(jpe?g|png|webp|gif)$/i.test(f)).sort(); } catch (e) {}
    json(res, 200, {
      photos: files.map(f => ({ src: 'photos/' + encodeURIComponent(f), name: f.replace(/\.[^.]+$/, '').replace(/^\d+[\s._-]*/, '').replace(/[_-]+/g, ' ').trim().toUpperCase() || f })),
      decoys: decoys.map(f => ({ src: 'photos/decoys/' + encodeURIComponent(f), name: '' })),
    });
    return;
  }
  // The host's own recordings (record.html): voice/me/<id>.wav. List, save (raw WAV body), remove
  // (moved into voice/me/.old/, never deleted). This computer only.
  if (p === '/voice-me' && local) {
    const dir = path.join(ROOT, 'voice', 'me');
    const id = url.searchParams.get('id') || '';
    if (req.method === 'GET') {
      let ids = [];
      try { ids = fs.readdirSync(dir).filter(f => /\.wav$/.test(f)).map(f => f.slice(0, -4)); } catch (e) {}
      json(res, 200, { ids });
      return;
    }
    if (!/^[a-z0-9_]+$/i.test(id)) { json(res, 400, { error: 'id' }); return; }
    const file = path.join(dir, id + '.wav');
    if (req.method === 'POST') {
      const chunks = []; let size = 0;
      req.on('data', d => { size += d.length; if (size > 20e6) req.destroy(); else chunks.push(d); });
      req.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (buf.slice(0, 4).toString() !== 'RIFF') { json(res, 400, { error: 'not a wav' }); return; }
        fs.mkdirSync(dir, { recursive: true });
        if (fs.existsSync(file)) { fs.mkdirSync(path.join(dir, '.old'), { recursive: true }); fs.renameSync(file, path.join(dir, '.old', id + '-' + Date.now() + '.wav')); }
        fs.writeFileSync(file, buf);
        json(res, 200, { ok: true, bytes: buf.length });
      });
      return;
    }
    if (req.method === 'DELETE') {
      if (fs.existsSync(file)) { fs.mkdirSync(path.join(dir, '.old'), { recursive: true }); fs.renameSync(file, path.join(dir, '.old', id + '-' + Date.now() + '.wav')); }
      json(res, 200, { ok: true });
      return;
    }
  }
  if (p === '/record' && local) {
    fs.readFile(path.join(ROOT, 'record.html'), (err, data) => {
      if (err) { res.writeHead(500); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); res.end(data);
    });
    return;
  }
  if (p === '/remote-info' && local) { ROUTED = await routedAddress(); json(res, 200, { urls: remoteUrls() }); return; }

  if (p === '/remote' || p === '/remote.html') {
    if (!tokenOk) { res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Scan the QR code on the projector (press Q there).'); return; }
    fs.readFile(path.join(ROOT, 'remote.html'), (err, data) => {
      if (err) { res.writeHead(500); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); res.end(data);
    });
    return;
  }
  // The host's own script (host-script.md), read fresh each time so edits show up on the phone.
  if (p === '/script') {
    if (!tokenOk && !local) { res.writeHead(403); res.end(); return; }
    fs.readFile(path.join(ROOT, 'host-script.md'), 'utf8', (err, text) => {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(err ? '# NO SCRIPT\n\nPut it in judgment-day/host-script.md' : text);
    });
    return;
  }
  if (p === '/key' && req.method === 'POST') {
    if (!tokenOk) { json(res, 403, { error: 'bad token' }); return; }
    const code = url.searchParams.get('code') || '';
    if (!ALLOWED_KEYS.test(code)) { json(res, 400, { error: 'key' }); return; }
    const msg = 'data: ' + JSON.stringify({ code, shift: url.searchParams.get('shift') === '1' }) + '\n\n';
    for (const l of listeners) l.write(msg);
    json(res, 200, { delivered: listeners.size });
    return;
  }
  // Phone → projector voice: a quip id (pre-rendered) or typed text (rendered here, then played).
  if (p === '/quip' && req.method === 'POST') {
    if (!tokenOk) { json(res, 403, { error: 'bad token' }); return; }
    const id = url.searchParams.get('id') || '';
    if (!/^q_[a-z0-9_]+$/.test(id)) { json(res, 400, { error: 'id' }); return; }
    const msg = 'data: ' + JSON.stringify({ quip: id }) + '\n\n';
    for (const l of listeners) l.write(msg);
    json(res, 200, { delivered: listeners.size });
    return;
  }
  if (p === '/say' && req.method === 'POST') {
    if (!tokenOk) { json(res, 403, { error: 'bad token' }); return; }
    const text = (await body(req)).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 300);
    if (!text) { json(res, 400, { error: 'empty' }); return; }
    const src = await renderSay(text);
    if (!src) { json(res, 500, { error: 'voice' }); return; }
    const msg = 'data: ' + JSON.stringify({ say: src }) + '\n\n';
    for (const l of listeners) l.write(msg);
    json(res, 200, { delivered: listeners.size });
    return;
  }
  // Phone → projector: a cell's new name (the cells name themselves on the FIND YOUR CELL screen).
  if (p === '/name' && req.method === 'POST') {
    if (!tokenOk) { json(res, 403, { error: 'bad token' }); return; }
    const i = Number(url.searchParams.get('i'));
    const name = (await body(req)).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 24);
    if (!Number.isInteger(i) || i < 0 || i > 7 || !name) { json(res, 400, { error: 'name' }); return; }
    const msg = 'data: ' + JSON.stringify({ name: { i, text: name } }) + '\n\n';
    for (const l of listeners) l.write(msg);
    json(res, 200, { delivered: listeners.size });
    return;
  }
  // Custom squad names from the team setup: render in the David voice, no broadcast.
  if (p === '/tts' && req.method === 'POST' && local) {
    const text = (await body(req)).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 120);
    if (!text) { json(res, 400, { error: 'empty' }); return; }
    const src = await renderSay(text);
    json(res, src ? 200 : 500, src ? { src } : { error: 'voice' });
    return;
  }
  if (p.startsWith('/said/') && local) {
    const m = /^\/said\/(\d+)\.wav$/.exec(p);
    if (!m) { res.writeHead(404); res.end(); return; }
    fs.readFile(path.join(SAY_DIR, 'say-' + m[1] + '.wav'), (err, data) => {
      if (err) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' }); res.end(data);
    });
    return;
  }
  if (p === '/state') {
    if (!tokenOk) { json(res, 403, { error: 'bad token' }); return; }
    json(res, 200, Object.assign({}, state, { connected: listeners.size > 0, age: Date.now() - lastSeen }));
    return;
  }

  // Everything else is the projector's own files: this computer only.
  if (!local) { res.writeHead(403); res.end(); return; }
  const file = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, '0.0.0.0', () => {
  console.log('Judgment Day → http://localhost:' + PORT + '/');
  speaker = startSpeaker();   // warm up, so the first typed line is quick too
  routedAddress().then(r => {
    ROUTED = r;
    const urls = remoteUrls();
    console.log('Phone remote (same Wi-Fi; or press Q on the projector for a QR code):');
    for (const u of urls) console.log('  ' + u.url + '   [' + u.label + ']');
    if (!urls.length) console.log('  no network found: the phone remote needs the laptop on Wi-Fi');
  });
});
