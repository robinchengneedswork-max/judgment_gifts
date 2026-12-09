// input.js — the host's keyboard (and presentation clicker: PageDown/PageUp). e.code throughout.

const KEYS_HELP = [
  ['→ / SPACE / PGDN', 'next screen'],
  ['← / PGUP', 'previous screen'],
  ['ENTER', 'screen action (start timer, next order, next pick…)'],
  ['LOBBY', 'ENTER / C = camera test ⇄ blank terminal'],
  ['L', 'lock on to a random human'],
  ['ESC', 'drop the lock / close this'],
  ['V', 'replay this screen’s voice line'],
  ['M', 'mute / unmute'],
  ['F', 'fullscreen'],
  ['Q', 'phone remote QR code (Q again = other network / hide)'],
  ['T', 'team setup: number of squads, names'],
  ['FIND YOUR CELL', '1–8 = type that cell’s name, ENTER accept (or name them from the phone)'],
  ['P', 'save a photo of the HUD'],
  ['G', 'face-search tiling (more tiles = finds smaller faces, slower)'],
  ['S', 'show / hide the status line'],
  ['R', 'reset this timer'],
  ['SHIFT+0', 'reset all scores'],
  ['SCOREBOARD', '1–8 pick squad · ↑↓ points · ENTER rank'],
  ['UNITS (R1)', 'ENTER next unit · BACKSPACE back'],
  ['CAROLS / PHOTOS', '1–8 award squad · ENTER reveal / next · BACKSPACE undo point · R restart round'],
  ['DRAFT', 'ENTER next pick · BACKSPACE undo'],
];

const Input = {
  init() {
    window.addEventListener('keydown', e => this.onKey(e));
    window.addEventListener('pointerdown', () => App.wake());
  },

  onKey(e) {
    App.wake(e.remote);
    Remote.push();   // debounced, so it reports the state after this key is handled
    if (Setup.open) { Setup.key(e); return; }   // the team form is typing; only Enter / Esc are ours
    if (Scenes.squads.editing >= 0 && SCENES[Show.scene].type === 'squads' && Scenes.squads.typing(e)) return;   // naming a cell
    const code = e.code;
    if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Enter', 'Backspace', 'Slash'].includes(code)) e.preventDefault();
    if (e.repeat && code !== 'ArrowUp' && code !== 'ArrowDown') return;

    const sc = App.sceneHandler();
    if (sc && sc.key && sc.key(code, e) === true) return;

    switch (code) {
      case 'ArrowRight': case 'PageDown': case 'Space': App.go(Show.scene + 1); break;
      case 'ArrowLeft': case 'PageUp': App.go(Show.scene - 1); break;
      case 'Home': App.go(0); break;
      case 'End': App.go(SCENES.length - 1); break;
      case 'Enter': case 'NumpadEnter': if (sc && sc.action) sc.action(SCENES[Show.scene]); break;
      case 'KeyL': HUD.lockOn(true); break;
      case 'Escape': HUD.clearLock(); App.toggleHelp(false); Remote.hideQR(); break;
      case 'KeyQ': Remote.toggleQR(); break;
      case 'KeyT': if (!e.remote) Setup.show(); break;
      case 'KeyV': App.sayScene(); break;
      case 'KeyM': Show.muted = !Show.muted; Snd.setMuted(Show.muted); if (Show.muted) Voice.stop(); Remote.push(); break;
      case 'KeyF': App.fullscreen(); break;
      case 'KeyP': App.photo(); break;
      case 'KeyG': if (window.Faces) { Faces.gridIdx = (Faces.gridIdx + 1) % CONFIG.FACE.grids.length; } break;
      case 'KeyS': App.showStatus = !App.showStatus; break;
      case 'KeyH': case 'Slash': App.toggleHelp(); break;
      case 'Digit0': if (e.shiftKey) { Show.scores = SQUADS.map(() => 0); saveShow(); App.go(Show.scene, true); } break;
      default: break;
    }
  },
};
