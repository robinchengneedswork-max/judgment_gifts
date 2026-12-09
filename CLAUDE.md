# Judgment Day

Projector "show runner" for a Terminator-themed Christmas gift exchange (30 people, ~50 min, a
Christian fellowship; party Thu 2026-12-03). Not a game the crowd plays on devices: the laptop drives
the projector, the host steps through screens with the keyboard or a presentation clicker.

Format (reordered 2026-12-01 per user): squads (**cell = last digit of your phone number**, 0–9 split by `digitRanges`, user 2026-12-03; number cards retired; **T = team setup**: head count,
2–8 squads, names, saved in localStorage; default count = `CONFIG.SQUAD_COUNT` = 3) → R1 **Carol Decoder** (sing to score) → scoreboard →
**snake draft in carol order** → **unwrap, keep the paper** → R2 **Reprogram a Terminator** (was "Super Soldier"; dress a member in
the gift wrapping + catchphrase, 3-min timer, parade, judges; winner gets the Nerf gun) → R3 **Liquid
Metal** (chopsticks only: move Kisses to the cup, then a second timer to unwrap + eat them; most empty foils) → R4 **Human Identification** (a target steps forward, the room picks their baby photo from A–D) → R5 **Judgment Day Sim** (was Last Stand; user 2026-12-03: the finale = our simulation of which cell survives Judgment Day; boot no longer shows "JUDGMENT DAY IN 50:00")
(cup towers: build 60 s, attack 60 s) → scoreboard → steals → final. Skynet Says + Stare-Down were cut.
Carol/photo points go straight onto the scoreboard; R2/R3/R5 points are entered on the scoreboard.
User asked for **much less text**: round screens = title + ≤3 rules (≤60 chars, a test enforces it) +
one prize line; no key hints on the projector (the phone remote has the buttons). Round labels on the
live screens come from SCENES (`roundLabel`), so reordering in config.js is enough.

Audio: everything ends in `Snd.master` (compressor) → `Snd.limiter` (−6 dB, 20:1, 1 ms) → `Snd.out`
(`CONFIG.OUTPUT_GAIN` 0.8) → speakers. The user heard clipping; the voice chain's out gain was 1.4
(peaks over 0 dBFS). Measured offline after the fix: voice peaks ≤ −3.5 dBFS.

**Story** (user, 2026-12-02): Skynet took over and sends Terminators back in time to destroy **the last Christmas** (to demoralize humanity); the
squads are **resistance cells** escaping Skynet, competing to build the best reprogrammed Terminator to
send back to defend. **The narrator is not Skynet** (user, 2026-12-03, to fix "why is Skynet watching the
resistance?"): it's a **captured Terminator's chip** wired into the projector (the red HUD = its eyes).
The cells build it a body (R2 "CHRISTMAS CAMOUFLAGE" (was BUILD ITS BODY, then BUILD THE BEST ROBOT; gift wrap + foil, judged festivity + function)) and the rounds teach it the meaning of Christmas; it
stays snarky until the final line ("Body: selected. Christmas: understood. Reprogramming complete.").
Told by: boot terminal (uplink severed / captured / body not found / Christmas: meaning unknown) →
~~THE WAR~~ and the host break both cut 2026-12-03 per user: the host narrates the backstory live over Spotify music on the blank lobby screen, then "boots up" the chip) → YOUR MISSION (cell / build
its body / teach it Christmas) → FIND YOUR CELL → R2 = the build, parade + judges "choose my body" → final. Curly apostrophes in lines are fine now (render-voice folds them for PowerShell).

## Run

`start.bat` → http://localhost:8072/ (needs `serve.js`: camera + MediaPipe wasm + voice clips can't
load from file://). `?scene=N` jumps to screen N. `PORT=8079 node serve.js` runs a second copy (the
user often has start.bat running — don't kill it). `node test/headless.js` (85 checks).
Custom squad names are spoken via `/tts` (serve.js renders them in the David voice, `Voice.loadSquads`).

## Pieces

- `src/config.js` — everything editable: the run of show (`SCENES`, timers take `sec`/`goVoice`), squads,
  `CAROLS` (clue + answer, voice reads the clue), HUD flavour text, **every voice line**.
- `src/tracker.js` — ES module, webcam + BlazeFace short-range (vendored from sky-ace). Short-range
  is selfie-distance, so each frame is cut into overlapping tiles (G cycles 1×1 … 5×3) and results
  merged with NMS. Expect the front rows, not the back rows; the show never depends on it.
- `src/hud.js` — canvas: mirrored camera as red machine vision, a bracket + label per face, lock-on
  (reticle seeks a random face, TARGET ACQUIRED, ENHANCE inset crop). Ambient scenes auto-lock.
- `src/voice.js` — plays `voice/<id>.wav` through a live robot chain (pitch down, ring mod, drive,
  slapback); missing clip → speechSynthesis. **Clips are the Windows "David" voice**, rendered by
  `node tools/render-voice.js` (add `--force` after editing lines). Deliberately not a celebrity
  voice clone — the user asked for Schwarzenegger and that was declined.
- `src/scenes.js` — one handler per scene type: enter / update / action (Enter) / key.
- `src/audio.js` — `Snd` (not `Audio`: that's a browser built-in) + original procedural SFX.

- `src/remote.js` + `remote.html` — **phone remote**. Q on the projector shows a QR (Q again = next
  network address, picked like Endor: routed Wi-Fi first, hotspot last; `HOST_IP` pins one). The phone
  POSTs whitelisted key codes to `/key?t=TOKEN`; `serve.js` relays them over SSE (`/events`, localhost
  only) into `Input.onKey` with `e.remote`. Projector POSTs `/state` (scene names, scoreboard) so the
  phone shows context buttons. Token is random per server start (restart = rescan). LAN clients can
  reach only the remote page + its endpoints. Remote presses are not a user gesture, so **sound still
  needs one real key on the laptop**; fullscreen likewise (no F on the phone).
- **Host as Skynet** (phone remote, bottom): a type box (POST `/say`, text ≤300 chars) — `serve.js` keeps one
  PowerShell System.Speech worker running (warmed at start; ~0.1 s per line) that writes
  %TEMP%/judgment-day-say/say-N.wav, then SSE `{say:url}` → `Voice.playUrl` through the same robot chain;
  and a QUIPS grid (`QUIPS` in config.js, ids `q_*`, pre-rendered like every line) → SSE `{quip:id}`.
  User rejected a live LLM Skynet (latency, unvetted lines); the host is the brain (Wizard of Oz).
- **The host's own voice** (their Arnold impression; their voice, so fine — unlike a Schwarzenegger clone):
  `localhost:8072/record` (`record.html`, laptop only) lists every line; SPACE records, the take is
  trimmed + peak-normalised in the browser and POSTed as WAV to `/voice-me?id=` → `voice/me/<id>.wav`
  (replaced/removed takes move to `voice/me/.old/`). `Voice.preload` asks `/voice-me` and prefers those;
  `CONFIG.MY_VOICE` = rate + robot on/off for them. Typed lines stay David. Reload the projector after
  recording (clips load once).

Scores + current screen persist in localStorage (Shift+0 resets scores).

## No Wi-Fi at the venue

Nothing needs the internet (MediaPipe, model, wasm, voice clips, fonts are all local; Node's firewall
rule allows Public + Private). Options for the phone remote, best first:

1. **A phone hotspot** (anyone's): laptop + remote phone both join it, Q on the projector. The server
   ranks phone-hotspot subnets (172.20.10.x iPhone, 192.168.43.x Android) high. Phones may warn
   "no internet": choose stay connected.
2. **The laptop's own Mobile Hotspot**: `hotspot.bat` / `hotspot.bat off` (`tools/hotspot.ps1`)
   starts it through the WinRT tethering API from any saved profile, so it doesn't need internet the
   way the Settings toggle does. **Tested 2026-12-01: it FAILS on this laptop** with `WiFiDeviceOff`
   from every profile, while online too. Cause: the Intel AC 8265 driver (20.70.18.2, 2020) reports no
   Wi-Fi Direct (`netsh wlan show drivers` → Wireless Display "Wi-Fi Driver: No"; the Wi-Fi Direct
   Virtual Adapters are phantom). A newer Intel driver might restore it; not attempted.
3. Keyboard / presentation clicker on the laptop: the show never needs the phone.

Q re-scans networks every time it opens, so switching networks after the page is up is fine.

## Baby photos (Round 4, reworked 2026-12-02)

Flow per guest: Enter → **TARGET: NAME** over the live camera, HUD locks onto the *biggest* face
(the person who stepped forward; L re-locks) → Enter → **A–D** baby photos, all in red machine vision
(grayscale × red, square cover-crop) so colour/film age give nothing away → number key = that squad
got it (reveal + point), Enter = reveal, no point → the right one turns full colour.

- Answers: `photos/<order>-<name>.jpg|png|webp` → name part is the answer ("03-josh.jpg" → JOSH).
- Wrong choices (user, 2026-12-03): only guests NOT yet identified (later in the order) + `photos/decoys/*`
  (never answers), least-used first with decoys saved for the last subjects (each decoy ≤3 uses with 8
  guests + 5-6 decoys). `CONFIG.PHOTO.choices` = 4. Guests now 8 (+ jackson, jin, yumi): jackson cropped
  out of a cartoon frame, yumi = left kid of a two-kid shot (right kid = decoys/old-yumi-group-right.jpg);
  originals in photos/originals/.
  Decoys now: 4 Pexels photos (free licence, downloaded with the user's OK) + the middle baby cropped
  from Sarah's group shot.
- Sarah's and Cristine's photos were group shots: cropped to the user-named kid; untouched originals in
  `photos/originals/` (subfolders are ignored by `/photos-list`).
- **Equal age** (user asked "make sure photos look equally old"): every choice goes through
  `agedPhoto` in scenes.js: squared, squashed to `CONFIG.PHOTO.aged.res` (170 px) and smoothed back up
  so sharpness matches, the same grain + vignette for all, and decoys in `photos/decoys/` also get
  `decoyFilter` (faded, softened) because they're crisp modern stock. A decoy named `old-*.jpg` is
  already an old print and skips the fade. The drum stock photo was cropped tighter to the baby.
- The phone remote shows the host "B · CHARLIE" before the reveal. R re-reads the folder and re-deals.
  iPhone HEIC won't display: convert to JPG.

## Christmas understanding bar (user, 2026-12-03)

A tacky `xmas` scene after each round (candy-cane bar, blinking bulbs, snow): the captured chip's
"Christmas understanding" counts `from` → `to`, then a LESSON LEARNED line + its voice line (`say`,
ids `x1`–`x5`) + `SFX.jingle`. 0→21 carols, →44 body, →58 liquid metal, →86 baby photos ("Christmas
started with a baby"), →99 last stand (stalls + glitches: "giving things away: does not compute");
the final screen shows CHRISTMAS: 100%. Enter replays a bar. Edit the steps in SCENES.

## Timer music (user, 2026-12-03: "ambient Christmas foreboding music… like the field strip games")

`Music` in audio.js (same shape as Field Strip's): G-minor music box playing the Shchedryk / Carol of
the Bells ostinato (public domain; arrangement original) over a detuned drone, falling bass, heartbeat
and sleigh bells, into `Snd.master` (so the limiter + M mute cover it). The timer scene starts it while
the clock runs and stops it on pause / TIME / leaving; it speeds up and adds octaves as time runs out,
fastest in the last 10 s. Volume = `CONFIG.MUSIC_GAIN` (0.3). Never heard by a human yet.

## Host break + no fixed head count (user, 2026-12-03)

- `host` scene (no longer in SCENES, handler kept) between boot and YOUR MISSION: the chip says "Human commander detected… I am
  listening. For now." then goes quiet; screen = live camera + THE HUMAN SPEAKS. The host explains the
  human side of the story. Enter locks onto the biggest face. Remote label HOST TALKS (YOU).
- The boot line no longer says "thirty humans" ("Humans detected. Count: too many."). T setup's head
  count is hidden (the old number-card ranges are unused); it shows each cell's phone digits instead.

## Cells name themselves + blank lobby (user, 2026-12-03)

- **FIND YOUR CELL** (`squads` scene) is also where cells get their names: the host presses 1–8 on the
  laptop, types into that card, Enter accepts (Esc cancels), or uses the phone remote, which shows a
  name box per cell on that screen (POST `/name?t=&i=` → SSE `{name:{i,text}}` →
  `Scenes.squads.rename`). Renaming keeps the cell count, so scores stay; the unit says the new name
  (`/tts`) + "Designation accepted." T setup still works for the count.
- **Lobby** has two faces: CAMERA TEST (title over the live camera, for checking the setup) and BLANK
  (black screen, one blinking cursor, `body.blank` hides camera/banner/status). Enter or C toggles; the
  phone's action button does too. The lobby no longer speaks or auto-locks.

## Secret names + reveal (user, 2026-12-03)

Cells tell the host their designation; the host types it on FIND YOUR CELL (key 1-8 → a masked
password box, or the phone). The projector shows only PENDING / RECEIVED ██████ and says "Designation
received. Encrypted." The next screen, **reveal** ("THE CELLS"), decrypts one cell per Enter: the
letters scramble for 1.2 s, settle, and the unit says the name. A cell counts as named when its name
is not the default (`cellNamed`). The phone remote still shows the real names (it's the host's).

## Perks revealed per game (user, 2026-12-03)

The PERKS table screen is gone. Round prize lines say "+ a classified perk"; after each game a
**perk** scene (`say`, `eyebrow`, `title`, `line`) shows CLASSIFIED, scrambles into the perk and the
unit announces it (p1-p5). The host says who won. Last place gets TIME TRAVEL (p6) after the final
scoreboard, before the steal. Enter replays a reveal.

## Baby photos: everyone answers at once (user, 2026-12-03)

R4 per subject: Enter = target steps forward → Enter = A-D → Enter = spoken 3-2-1 + "Show me." (every
cell holds up 1-4 fingers) → Enter = reveal → number keys toggle a point for each cell that got it right
(tap again or Backspace = undo) → Enter = next subject. Number keys before the reveal do nothing.

## Judgment Day defense + defenders (user, 2026-12-03)

R5 = JUDGMENT DAY DEFENSE. After its rules screen, the `armory` scene (display only; the fan + points
shop was cut): each cell's defender sits in front of its tower with a pool noodle; the cell(s) with
the most points get a second noodle (ties share it). Enter says the leader's name.

## Faster voice + bar, draft by cell (user, 2026-12-03)

- Voice clips are rendered at System.Speech Rate 0 (was -2): ~22% faster, same pitch (playback rate
  is untouched so the robot depth stays). Typed lines (serve.js) match. Christmas bar fills 25% faster.
- Draft: no snake. Cells are called once each in points order; the whole cell goes up and takes one
  gift per person.

## Host script on the phone (user, 2026-12-03)

`host-script.md` (project root) = the host's own script. The phone remote's SCRIPT button opens it
full-screen (GET `/script?t=TOKEN`, re-read on every open, so edits need no restart; `#` lines = red
headings, blank lines = paragraphs) with BACK / ACTION / NEXT along the top so the show can be driven
while reading. Needs a serve.js restart once (the /script route is new).

## Perk set (user, 2026-12-03, final)

R1 PICK FIRST (draft) · R2 NON-LETHAL PROJECTILE ACCELERATOR + steal a gift now · R3 LOCKED IN (lock one
gift, nobody can steal it) · R4 IDENTITY SCRAMBLE (winners go around switching other people’s gifts; locked gifts stay) · R5 THE FINAL STEAL (take any gift now). Winners
steal right away at the perk reveal (victim gets the thief's gift). Terminate, Time Travel and the end
steal screen are gone: R5's perk → 99% bar → scoreboard → final.

User, 2026-12-03: "cells" are called **teams** in everything shown or spoken (code still says squads/cells).
