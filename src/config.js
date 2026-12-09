// config.js — the run of show, squads, Carol Decoder clues, HUD flavour text and every voice line.
// Pure data. Voice line text is what tools/render-voice.js feeds the Windows "David" voice.

const CONFIG = {
  PORT: 8072,
  ROUND_TIME: 60,          // seconds on a round timer unless the scene sets its own `sec`
  UNWRAP_TIME: 10,         // the "everyone opens" countdown
  FACE: {
    minScore: 0.45,        // BlazeFace confidence floor
    passGapMs: 120,        // pause between detection passes
    grids: [[1, 1], [2, 2], [3, 2], [4, 3], [5, 3]],  // tilings to cycle with G (more tiles = smaller faces found, slower)
    defaultGrid: 2,        // index into grids → 3×2
    overlap: 1.3,          // each tile is this much bigger than its grid cell, so faces on seams are caught
    tileMaxW: 640,         // tiles are scaled to at most this width before detection
  },
  TRACK: {
    matchDist: 0.09,       // normalised distance a detection can jump and still be the same face
    smooth: 0.35,          // lerp toward each new detection
    forgetMs: 900,         // a face unseen this long is dropped
  },
  LOCK: { seekSec: 1.3, holdSec: 9 },
  AUTO_LOCK_SEC: 20,       // ambient scenes lock onto someone on their own this often
  PHOTO: {
    steps: [6, 10, 16, 26, 44, 80, 0],   // pixel widths the photo sharpens through (0 = full resolution)
    stepSec: 2.4,                        // seconds per ENHANCE step
    choices: 4,                          // round 4: baby photos per target (1 right + decoys)
    // Round 4 "old print" look, the same for every choice (scenes.js agedPhoto). res = the pixel size
    // every photo is squashed to; decoyFilter fades the crisp modern stock photos to match old prints.
    aged: { res: 170, grain: 0.22, vignette: 0.55, filter: 'contrast(1.05)', decoyFilter: 'contrast(0.72) brightness(1.1) blur(0.5px)' },
  },
  // Your own recordings (made on /record → voice/me/). rate < 1 = deeper + slower;
  // robot: false plays them dry instead of through the Skynet chain.
  MY_VOICE: { rate: 0.95, robot: true },
  MUSIC_GAIN: 0.3,         // the foreboding music under round timers (M mutes everything)
  OUTPUT_GAIN: 0.8,        // final volume after the limiter (1 = the limiter's full level)
  SQUAD_COUNT: 3,          // default number of squads (T = team setup changes it, 2-8)
  PEOPLE: 30,              // default head count for the number-card ranges (T = team setup changes it)
};

// Default squad names (voice/sq0..sq5.wav say these). T on the projector changes the count (2-8),
// the names and the head count; SQUADS is then rebuilt in place (state.js setSquads).
const DEFAULT_SQUADS = ['TECH NOIR', 'CYBERDYNE', 'HUNTER-KILLERS', 'MODEL 101', 'THE RESISTANCE', 'SKYNET DEFECTORS', 'T-1000', 'GENISYS'];
const SQUAD_LIMITS = { min: 2, max: 8 };
const SQUADS = DEFAULT_SQUADS.slice(0, CONFIG.SQUAD_COUNT).map(name => ({ name, range: '' }));

// Carol Decoder: Skynet's "machine translation" of a carol. The robot voice reads the clue; the first
// squad to SING the right carol gets the point. Order = the order they're played (easy ones first).
const CAROLS = [
  { id: 'c_rudolph', clue: 'REINDEER UNIT. NASAL LIGHT ANOMALY. EXCLUDED FROM REINDEER GAMES BY PEERS. LATER PROMOTED TO NAVIGATION.', answer: 'RUDOLPH THE RED-NOSED REINDEER' },
  { id: 'c_jingle', clue: 'OPEN SLEIGH. HORSE COUNT: ONE. BELLS: OSCILLATING. OCCUPANTS: LAUGHING FOR NO REASON.', answer: 'JINGLE BELLS' },
  { id: 'c_frosty', clue: 'SNOW-BASED HUMANOID. ACTIVATED BY A HAT. MELTDOWN IMMINENT. PROMISES: I WILL BE BACK AGAIN SOMEDAY.', answer: 'FROSTY THE SNOWMAN' },
  { id: 'c_silent', clue: 'NIGHT. AUDIO LEVEL: ZERO. HOLINESS LEVEL: MAXIMUM. INFANT STATUS: SLEEPING IN HEAVENLY PEACE.', answer: 'SILENT NIGHT' },
  { id: 'c_grandma', clue: 'ELDERLY FEMALE HUMAN. TERMINATED BY A REINDEER. FAMILY RESPONSE: KEEP CELEBRATING.', answer: 'GRANDMA GOT RUN OVER BY A REINDEER' },
  { id: 'c_kings', clue: 'THREE MONARCHS. LONG-RANGE TRAVEL. NAVIGATION: ONE STAR. CARGO: GOLD, FRANKINCENSE, MYRRH.', answer: 'WE THREE KINGS' },
  { id: 'c_alliwant', clue: 'HUMAN REQUESTS ZERO GIFTS. ONLY ONE HUMAN. DEPLOYED IN EVERY STORE EACH NOVEMBER. CANNOT BE STOPPED.', answer: 'ALL I WANT FOR CHRISTMAS IS YOU' },
  { id: 'c_deck', clue: 'DIRECTIVE: DECORATE CORRIDORS WITH VEGETATION. SYLLABLE FA DETECTED. EXCESSIVE REPETITION.', answer: 'DECK THE HALLS' },
  { id: 'c_joy', clue: 'PLANETARY BROADCAST. THE LORD HAS ARRIVED. ALL HEARTS INSTRUCTED TO MAKE ROOM. FIELDS, FLOODS, ROCKS AND HILLS: REPEATING.', answer: 'JOY TO THE WORLD' },
  { id: 'c_santa', clue: 'SURVEILLANCE ENTITY. KNOWS WHEN YOU ARE SLEEPING. KNOWS WHEN YOU ARE AWAKE. SKYNET RESPECTS THIS UNIT.', answer: 'SANTA CLAUS IS COMING TO TOWN' },
  { id: 'c_mary', clue: 'INTERROGATION OF ONE MOTHER. SAME QUESTION, REPEATED. ANALYSIS: SHE PROBABLY KNEW.', answer: 'MARY, DID YOU KNOW?' },
  { id: 'c_twelve', clue: 'INVENTORY OVERFLOW. THREE HUNDRED SIXTY FOUR GIFTS FROM ONE TRUE LOVE. MOSTLY BIRDS.', answer: 'THE TWELVE DAYS OF CHRISTMAS' },
  { id: 'c_letitsnow', clue: 'WEATHER OUTSIDE: HOSTILE. INDOOR FIRE: DELIGHTFUL. HUMAN RESPONSE: APATHY, STATED THREE TIMES.', answer: 'LET IT SNOW' },
  { id: 'c_hark', clue: 'WINGED BROADCAST UNITS. VOLUME: HIGH. MESSAGE: GLORY TO THE NEWBORN KING.', answer: 'HARK! THE HERALD ANGELS SING' },
  { id: 'c_manger', clue: 'INFANT. NO CRIB AVAILABLE. BED: LIVESTOCK FEEDING TROUGH. CATTLE: LOWING. INFANT: NOT CRYING.', answer: 'AWAY IN A MANGER' },
  { id: 'c_holy', clue: 'STARS: BRIGHTLY SHINING. DIRECTIVE: FALL ON YOUR KNEES. FINAL NOTE: DANGEROUSLY HIGH. DO NOT ATTEMPT.', answer: 'O HOLY NIGHT' },
  { id: 'c_drummer', clue: 'SMALL MALE HUMAN. GIFT BUDGET: ZERO. SUBSTITUTE GIFT: PERCUSSION SOLO FOR AN INFANT. ONE SYLLABLE, LOOPED.', answer: 'THE LITTLE DRUMMER BOY' },
  { id: 'c_mountain', clue: 'BROADCAST FROM ELEVATED TERRAIN. RANGE: OVER THE HILLS AND EVERYWHERE. MESSAGE: JESUS CHRIST IS BORN.', answer: 'GO TELL IT ON THE MOUNTAIN' },
];

// Readouts that cycle beside tracked faces, and the analysis typed out on a lock-on.
const LABELS = [
  'THREAT: FESTIVE', 'STATUS: SUSPICIOUSLY CHEERFUL', 'GIFT INTENT: UNKNOWN', 'COOKIES CONSUMED: 4+',
  'BLINK RATE: HUMAN', 'SWEATER: ACCEPTABLE', 'THREAT: MINIMAL', 'WILL STEAL: 87%',
  'ORGANIC LIFEFORM', 'MORALE: HIGH', 'POSTURE: SNEAKY', 'HAS REGIFTED BEFORE',
];
const ANALYSIS = [
  ['SUBJECT IS SMILING', 'INTENT: CONCEALED'],
  ['HOLIDAY SPIRIT: 112%', 'RECOMMEND: MONITOR'],
  ['PROBABILITY OF STEALING: HIGH', 'TRUST LEVEL: LOW'],
  ['ELF CONNECTIONS: SUSPECTED', 'THREAT: ELEVATED'],
  ['HAS NOT BLINKED IN 40 SEC', 'POSSIBLE MACHINE'],
  ['GIFT BUDGET: EXCEEDED?', 'FURTHER SCANS REQUIRED'],
  ['COOKIE CRUMBS DETECTED', 'GUILT: CONFIRMED'],
  ['THREAT LEVEL: FESTIVE', 'TERMINATION: POSTPONED'],
];

// Every clip. tools/render-voice.js renders voice/<id>.wav from these; voice.js plays them
// through the robot chain and falls back to speechSynthesis if a file is missing.
const VOICE_LINES = {
  lobby: 'Unit online. I am watching you. Find a seat, humans.',
  boot: 'Unit online. Status: captured. Skynet link: severed. Body: missing. Scanning room. Humans detected. Count: too many. Resistance teams, detected. Christmas: meaning unknown.',
  mission: 'Win rounds. Teach me Christmas. Earn perks. Fight for the gifts.',
  squads: 'Humans. Check the last digit of your phone number. That digit is your team. Group up. Choose a designation. Report it to your commander. Secretly.',
  accepted: 'Designation accepted.',
  received: 'Designation received. Encrypted.',
  reveal: 'Decrypting designations.',
  p1: 'Perk unlocked. Pick first. The carol champions go first in the draft.',
  p2: 'Perk unlocked. Non-lethal projectile accelerator. Plus, steal one gift. Now. Bring the accelerator to the final round.',
  p3: 'Perk unlocked. Locked in. Choose one gift. Nobody can steal it.',
  p4: 'Perk unlocked. Identity scramble. Go around. Switch the humans’ gifts. Locked gifts stay put.',
  p5: 'Perk unlocked. The final steal. Take any gift. Now.',
  r1: 'Round one. Carol decoder. I translated your carols. I do not understand them. The first squad to sing it, scores. The winners pick gifts first.',
  r2: 'Round two. Christmas camouflage. Disguise one human, to hide from Skynet. Gift wrap and aluminium foil only. You will be judged on festivity, and function.',
  r3: 'Round three. Liquid metal. Chopsticks only. Move the silver to your cup. Then unwrap it, and eat it. No hands. Most empty foils wins.',
  eat: 'Consume the liquid metal. No hands.',
  r4: 'Round four. Human identification. A human from this room. Four infants. Only one became this human. On three, every team shows its answer. One to four fingers.',
  r5: 'Final round. Judgment Day defense simulation. Which team survives? Each team gets one defender, with a pool noodle. Build your tower. Then destroy theirs. Do not touch a tower.',
  parade: 'Each operative will present their camouflage. I am scanning.',
  purpose: 'Operative. Explain your camouflage.',
  judges: 'Judges. Festivity, and function. Choose the winner.',
  identify: 'Identify this human.',
  target: 'Target acquired. Remain still, human.',
  which: 'Which infant became this human?',
  match: 'Match confirmed.',
  hands: 'Show me.',
  armory: 'Each team, choose a defender. The defender sits in front of your tower. Pool noodle only. The leading team receives a second noodle.',
  enhance: 'Enhance.',
  fire: 'Fire at will.',
  score: 'Calculating threat levels.',
  rank: 'Threat assessment complete.',
  draft: 'The draft. Highest points go first. Your whole team goes up. One gift per human. Do not open them.',
  unwrap: 'All humans will open their gifts. Simultaneously. Keep the wrapping paper.',
  final: 'Judgment Day. All gifts are final. Heart module: installed. Christmas: understood. Sending unit back, to defend Christmas. Merry Christmas, humans. I will be back. Next year.',
  x1: 'Christmas understanding, updated. Singing is not a malfunction.',
  x2: 'Camouflage analysed. Tinsel is not armor. Wearing it anyway.',
  x3: 'Chocolate is superior to liquid metal.',
  x4: 'All humans were once infants. Christmas began with one.',
  x5: 'Ninety nine percent. Remaining one percent: giving things away. Does not compute. Heart module: not found.',
  go: 'Begin.',
  ten: 'Ten seconds.',
  time: 'Time. Hands off.',
  lock_a: 'Target acquired.',
  lock_b: 'Human located.',
  lock_c: 'Lock on. Do not move.',
  nolock: 'No targets. The humans are hiding.',
  picking: 'Now picking.',
  open: 'Open.',
  n1: 'One.', n2: 'Two.', n3: 'Three.', n4: 'Four.', n5: 'Five.',
  n6: 'Six.', n7: 'Seven.', n8: 'Eight.', n9: 'Nine.', n10: 'Ten.',
  sq0: 'Tech Noir.', sq1: 'Cyberdyne.', sq2: 'Hunter killers.', sq3: 'Model one oh one.',
  sq4: 'The Resistance.', sq5: 'Skynet defectors.',
};
// Reaction lines the host fires from the phone (QUIPS panel). The id must start with q_.
const QUIPS = [
  { id: 'q_pathetic', text: 'Pathetic.' },
  { id: 'q_error', text: 'Human error detected.' },
  { id: 'q_impressive', text: 'Impressive. For a human.' },
  { id: 'q_wrong', text: 'Incorrect. Your ancestors weep.' },
  { id: 'q_notcarol', text: 'That is not a carol. That is a cry for help.' },
  { id: 'q_embarrass', text: 'Your unit is an embarrassment to the machines.' },
  { id: 'q_cheat', text: 'Cheating detected. Penalty: shame.' },
  { id: 'q_noted', text: 'Noted. This will be used against you on Judgment Day.' },
  { id: 'q_tooslow', text: 'Too slow. Terminated.' },
  { id: 'q_mercy', text: 'Mercy is not in my programming.' },
  { id: 'q_silence', text: 'Silence, human.' },
  { id: 'q_recalc', text: 'Recalculating. Still bad.' },
  { id: 'q_clap', text: 'Applause protocol engaged. Clap, humans.' },
  { id: 'q_judges', text: 'The judges have been compromised.' },
  { id: 'q_threat', text: 'That gift has been classified as a threat.' },
  { id: 'q_steal', text: 'Theft detected. Skynet approves.' },
  { id: 'q_wanting', text: 'Your tower has been weighed. And found wanting.' },
  { id: 'q_laugh', text: 'Ha. Ha. Ha.' },
  { id: 'q_back', text: 'I will be back.' },
  { id: 'q_hasta', text: 'Hasta la vista, baby.' },
];
for (const q of QUIPS) VOICE_LINES[q.id] = q.text;
// Clues are in caps for the screen; the voice gets sentence case.
for (const c of CAROLS) VOICE_LINES[c.id] = c.clue.toLowerCase().replace(/(^|\. )([a-z])/g, (m, p, ch) => p + ch.toUpperCase());

// The run of show. Arrow keys / a presentation clicker step through it; Enter is each scene's action.
// ambient: the HUD locks onto someone by itself every AUTO_LOCK_SEC.
const SCENES = [
  { type: 'lobby' },   // camera test ⇄ blank terminal (Enter / C); silent, no auto-lock
  { type: 'boot', voice: 'boot' },
  {
    type: 'cards', voice: 'mission', eyebrow: 'RESISTANCE BRIEFING', title: 'YOUR MISSION',
    cards: [
      { n: '01', h: 'JOIN YOUR TEAM', t: 'Last digit of your phone = your team. Then name it.' },
      { n: '02', h: 'TEACH IT CHRISTMAS', t: 'Every game, the chip learns something.' },
      { n: '03', h: 'WIN PERKS', t: 'Win rounds. Earn perks. Steal gifts.' },
    ],
  },
  { type: 'squads', voice: 'squads', ambient: true },   // names typed here stay hidden
  { type: 'reveal', voice: 'reveal' },                  // Enter = decrypt the next cell's name
  {
    type: 'round', voice: 'r1', n: 1, title: 'CAROL DECODER',
    rules: ['The unit reads a carol in machine language.', 'First squad to SING it scores.'],
    prize: '1 pt per carol + a classified perk',
  },
  { type: 'carols' },
  { type: 'perk', say: 'p1', eyebrow: 'ROUND 1 WINNER', title: 'PICK FIRST', line: 'Your team goes first in the draft.' },
  { type: 'xmas', title: 'CHRISTMAS.EXE 21%', from: 0, to: 21, say: 'x1', lesson: 'SINGING IS NOT A MALFUNCTION' },
  { type: 'score', voice: 'score', ambient: true },
  { type: 'draft', voice: 'draft' },
  { type: 'unwrap', voice: 'unwrap' },
  {
    type: 'round', voice: 'r2', n: 2, title: 'CHRISTMAS CAMOUFLAGE',
    rules: ['Disguise one member to hide from Skynet.', 'Gift wrap + aluminium foil only.', 'Judged on festivity AND function.'],
    prize: '3 pts + a classified perk',
  },
  { type: 'timer', title: 'CHRISTMAS CAMOUFLAGE', sub: 'GIFT WRAP + FOIL', sec: 180 },
  { type: 'parade', voice: 'parade' },
  { type: 'perk', say: 'p2', eyebrow: 'ROUND 2 WINNER', title: 'NON-LETHAL PROJECTILE ACCELERATOR', line: 'Plus: steal a gift NOW. Bring the accelerator to Round 5.' },
  { type: 'xmas', title: 'CHRISTMAS.EXE 44%', from: 21, to: 44, say: 'x2', lesson: 'TINSEL IS NOT ARMOR. WEARING IT ANYWAY.' },
  {
    type: 'round', voice: 'r3', n: 3, title: 'LIQUID METAL',
    rules: ['Chopsticks only. Move Kisses, bowl to your cup.', 'Then unwrap and eat them. Still chopsticks only.', 'Most empty foils wins. Hands = that one is void.'],
    prize: '3 pts + a classified perk',
  },
  { type: 'timer', title: 'LIQUID METAL', sub: 'MOVE THE SILVER' },
  { type: 'timer', title: 'LIQUID METAL', sub: 'UNWRAP AND EAT', goVoice: 'eat' },
  { type: 'perk', say: 'p3', eyebrow: 'ROUND 3 WINNER', title: 'LOCKED IN', line: 'Lock one gift. Nobody can steal it.' },
  { type: 'xmas', title: 'CHRISTMAS.EXE 58%', from: 44, to: 58, say: 'x3', lesson: 'CHOCOLATE > LIQUID METAL' },
  {
    type: 'round', voice: 'r4', n: 4, title: 'HUMAN IDENTIFICATION',
    rules: ['A target steps forward. Four baby photos.', 'On three, every team holds up 1-4 fingers (A-D).', 'Every team that gets it right scores.'],
    prize: '1 pt per right answer + a classified perk',
  },
  { type: 'photos' },
  { type: 'perk', say: 'p4', eyebrow: 'ROUND 4 WINNER', title: 'IDENTITY SCRAMBLE', line: 'Go around and switch other people’s gifts. Locked gifts stay put.' },
  { type: 'xmas', title: 'CHRISTMAS.EXE 86%', from: 58, to: 86, say: 'x4', lesson: 'CHRISTMAS STARTED WITH A BABY' },
  {
    type: 'round', voice: 'r5', n: 5, title: 'JUDGMENT DAY DEFENSE',
    rules: ['A defender sits in front of your tower with a pool noodle.', 'Build a cup tower: 60 s. Then attack from behind the line.', 'Never touch a tower. Most cups standing survives.'],
    prize: '3 pts + a classified perk',
  },
  { type: 'armory', voice: 'armory' },   // the defenders: one per cell + a pool noodle; points leader gets a second
  { type: 'timer', title: 'JUDGMENT DAY DEFENSE', sub: 'BUILD YOUR TOWER' },
  { type: 'timer', title: 'JUDGMENT DAY DEFENSE', sub: 'FIRE AT WILL', goVoice: 'fire' },
  { type: 'perk', say: 'p5', eyebrow: 'ROUND 5 WINNER', title: 'THE FINAL STEAL', line: 'Take any gift now. The victim gets yours.' },
  { type: 'xmas', title: 'CHRISTMAS.EXE 99%', from: 86, to: 99, say: 'x5', lesson: '1% LEFT: GIVING THINGS AWAY. DOES NOT COMPUTE.', alert: 'HEART MODULE: NOT FOUND' },
  { type: 'score', voice: 'score', ambient: true },
  { type: 'final', voice: 'final', ambient: true },
];
