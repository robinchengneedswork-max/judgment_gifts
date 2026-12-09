// render-voice.js — renders every VOICE_LINES entry in src/config.js to voice/<id>.wav with the
// Windows "Microsoft David" voice (System.Speech, no install). The robot effect is added live
// by src/voice.js, so these stay clean. Usage: node tools/render-voice.js [--force]

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'src/config.js'), 'utf8') + '\nthis.VOICE_LINES = VOICE_LINES;', ctx);
const lines = ctx.VOICE_LINES;

const force = process.argv.includes('--force');
const outDir = path.join(ROOT, 'voice');
fs.mkdirSync(outDir, { recursive: true });

const todo = Object.keys(lines).filter(id => force || !fs.existsSync(path.join(outDir, id + '.wav')));
if (!todo.length) { console.log('all ' + Object.keys(lines).length + ' clips present (use --force to redo)'); process.exit(0); }

// PowerShell also ends a single-quoted string at curly quotes, so fold them into ' before doubling.
const q = s => "'" + String(s).replace(/[‘’‚‛]/g, "'").replace(/'/g, "''") + "'";
const ps = [
  'Add-Type -AssemblyName System.Speech',
  '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
  "try { $s.SelectVoice('Microsoft David Desktop') } catch { }",
  '$s.Rate = 0',   // was -2; user 2026-12-03: 25% faster
  '$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
];
for (const id of todo) {
  ps.push('$s.SetOutputToWaveFile(' + q(path.join(outDir, id + '.wav')) + ', $fmt)');
  ps.push('$s.Speak(' + q(lines[id]) + ')');
}
ps.push('$s.SetOutputToNull()', '$s.Dispose()');

const script = path.join(os.tmpdir(), 'judgment-voice-' + process.pid + '.ps1');
fs.writeFileSync(script, '﻿' + ps.join('\r\n'), 'utf8');
try {
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { stdio: 'inherit' });
} finally {
  fs.unlinkSync(script);
}
console.log('rendered ' + todo.length + ' clip(s) → voice/');
