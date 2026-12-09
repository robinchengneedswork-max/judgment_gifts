// setup.js — T on the projector: how many people, how many squads (2-8), and their names.
// Saved in localStorage (state.js setSquads). Typing goes to the form; Enter saves, Esc cancels.

const Setup = {
  open: false,
  count: 6,

  toggle() { if (this.open) this.close(); else this.show(); },

  show() {
    this.open = true;
    this.count = SQUADS.length;
    this.names = SQUADS.map(s => s.name);
    this.render();
    document.getElementById('setup').classList.remove('hidden');
    const first = document.querySelector('#setup input[data-i="0"]');
    if (first) first.focus();
  },

  close() {
    this.open = false;
    const el = document.getElementById('setup');
    if (el) el.classList.add('hidden');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  },

  // Keep what's typed when the count changes.
  read() {
    document.querySelectorAll('#setup input[data-i]').forEach(inp => { this.names[+inp.dataset.i] = inp.value; });
    const p = document.getElementById('su-people');
    if (p) this.people = p.value;
  },

  render() {
    const box = document.getElementById('setup');
    if (!box) return;
    const people = this.people || Show.people || CONFIG.PEOPLE;
    const ranges = digitRanges(this.count);   // cells = last digit of your phone number
    let rows = '';
    for (let i = 0; i < this.count; i++) {
      rows += '<label>' + (i + 1) + '<input data-i="' + i + '" maxlength="24" value="' + esc(this.names[i] || DEFAULT_SQUADS[i]) + '"><small>PHONE ' + ranges[i] + '</small></label>';
    }
    box.innerHTML = '<div class="box"><div class="eyebrow">LOBBY SETUP</div><h2>SQUADS</h2>' +
      '<div class="row"><input id="su-people" type="hidden" value="' + esc(people) + '">' +
      'SQUADS <button data-su="minus">−</button><b style="color:var(--bone);font-size:3vh">' + this.count + '</b><button data-su="plus">+</button>' +
      '<button data-su="defaults">DEFAULT NAMES</button></div>' +
      '<div class="names">' + rows + '</div>' +
      '<div class="row"><button class="go" data-su="save">SAVE (ENTER)</button><button data-su="cancel">CANCEL (ESC)</button>' +
      '<span>Same number of squads keeps the scores; a new number resets them.</span></div></div>';
  },

  click(a) {
    this.read();
    if (a === 'plus' && this.count < SQUAD_LIMITS.max) this.count++;
    if (a === 'minus' && this.count > SQUAD_LIMITS.min) this.count--;
    if (a === 'defaults') this.names = DEFAULT_SQUADS.slice();
    if (a === 'save') return this.save();
    if (a === 'cancel') return this.close();
    this.render();
  },

  save() {
    this.read();
    setSquads(this.names.slice(0, this.count), this.people);
    for (const k of ['carols', 'photos']) if (Scenes[k]) Scenes[k].tally = null;   // per-squad tallies restart
    if (Voice.loadSquads) Voice.loadSquads();
    this.close();
    App.go(Show.scene, true);
    Remote.push();
  },

  // From Input.onKey while open: only Enter / Escape are ours; everything else types.
  key(e) {
    if (e.remote) return;
    if (e.code === 'Escape') { e.preventDefault(); this.close(); }
    if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); this.save(); }
  },

  init() {
    const box = document.getElementById('setup');
    if (!box || !box.addEventListener) return;
    box.addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('button[data-su]');
      if (b) this.click(b.dataset.su);
    });
    // Head count typed: refresh the number-card ranges beside each name without re-rendering the form.
    box.addEventListener('input', e => {
      if (e.target.id !== 'su-people') return;
      const n = Number(e.target.value) || CONFIG.PEOPLE;
      const r = squadRanges(this.count, Math.max(this.count, n));
      box.querySelectorAll('.names small').forEach((sm, i) => { sm.textContent = '#' + r[i]; });
    });
  },
};
