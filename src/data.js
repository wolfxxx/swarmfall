'use strict';
// Static game data: weapons, enemies, bosses, upgrades, sectors and the level generator.

const W = 540, H = 960;          // logical screen size
const SQUAD_Y = 820;             // squad line
const MAX_SQUAD = 600;
const MAX_SHOWN = 64;            // troopers drawn individually
const MAX_FIRING = 24;           // troopers that spawn bullets each volley

// volley: how many troopers spawn bullets each volley (default MAX_FIRING); range: max travel in px
const WEAPONS = [
  { id: 'pulse',   name: 'Pulse Rifle',     sfx: 'shoot0', color: '#24dcff', dmg: 1.0, rate: 3.6, speed: 760, shots: [[0, 0]],                         size: 5 },
  { id: 'twin',    name: 'Twin Blaster',    sfx: 'shoot1', color: '#5aff6a', dmg: 1.0, rate: 4.6, speed: 800, shots: [[-5, 0], [5, 0]],                 size: 5 },
  { id: 'flamer',  name: 'Flamer',          sfx: 'flame',  color: '#ff7a1a', dmg: 0.56, rate: 7.0, speed: 560, shots: [[0, -0.16], [0, 0], [0, 0.16]], pierce: 3, range: 520, volley: 10, size: 9, flame: true },
  { id: 'plasma',  name: 'Plasma Spreader', sfx: 'shoot2', color: '#c050ff', dmg: 1.35, rate: 4.2, speed: 700, shots: [[0, -0.13], [0, 0], [0, 0.13]], size: 7, kick: 0.6 },
  { id: 'rockets', name: 'Rocket Pod',      sfx: 'rocket', color: '#ff5030', dmg: 4.4, rate: 2.6, speed: 560, shots: [[0, 0]], splash: 62, volley: 6, size: 7, kick: 0.8, rocket: true },
  { id: 'rail',    name: 'Rail Lance',      sfx: 'shoot3', color: '#ffe040', dmg: 2.8, rate: 3.4, speed: 1150, shots: [[0, 0]], pierce: 3,              size: 6, long: true, kick: 1.1 },
  { id: 'tesla',   name: 'Tesla Arc',       sfx: 'shoot4', color: '#7ab8ff', dmg: 2.4, rate: 4.4, speed: 820, shots: [[-4, -0.04], [4, 0.04]], chain: 2, size: 7, kick: 0.4 },
];

// loss = troopers lost when it reaches the squad; credit = credits per kill
const ENEMIES = {
  skitter: { sprite: 'skitter', frames: 2, hp: 4,   speed: 95, r: 17, size: 46,  loss: 1,  credit: 1,  homing: 28, blood: '#ff2f78' },
  spitter: { sprite: 'spitter', frames: 2, hp: 11,  speed: 55, r: 19, size: 50,  loss: 2,  credit: 3,  homing: 0,  blood: '#7dff3a', shoots: true },
  crawler: { sprite: 'crawler', frames: 2, hp: 34,  speed: 50, r: 26, size: 74,  loss: 3,  credit: 6,  homing: 12, blood: '#ff8a1c' },
  brute:   { sprite: 'brute',   frames: 2, hp: 130, speed: 40, r: 34, size: 100, loss: 8,  credit: 20, homing: 18, blood: '#ff2a2a' },
  // variants: recoloured copies of the models above (see VARIANTS in assets.js) with new behaviour
  dart:      { sprite: 'dart',      frames: 2, hp: 3,  speed: 150, r: 15, size: 42, loss: 1, credit: 2,  homing: 0,  blood: '#40e0ff', zigzag: 170 },
  broodsac:  { sprite: 'broodsac',  frames: 2, hp: 24, speed: 45,  r: 22, size: 58, loss: 2, credit: 5,  homing: 6,  blood: '#9aff40', splits: 3 },
  burrower:  { sprite: 'burrower',  frames: 2, hp: 8,  speed: 120, r: 17, size: 48, loss: 2, credit: 3,  homing: 70, blood: '#c08040' },
  shellback: { sprite: 'shellback', frames: 2, hp: 55, speed: 40,  r: 28, size: 80, loss: 4, credit: 10, homing: 10, blood: '#60c0ff', shield: 0.9 },
};

// Run perks: picked at the mid-level checkpoint or from perk gates. They stack and last for the level.
const PERKS = {
  rapid:    { short: 'RAPID', name: 'RAPID FIRE',   desc: '+25% fire rate',               color: '#5aff6a' },
  heavy:    { short: 'HEAVY', name: 'HEAVY ROUNDS', desc: '+30% damage',                  color: '#ff8a30' },
  pierce:   { short: 'PIERCE', name: 'PIERCING',     desc: 'Shots pass through +1 enemy',  color: '#ffe040' },
  medic:    { short: 'MEDIC', name: 'FIELD MEDIC',  desc: 'Squad regrows over time',      color: '#7dff9a' },
  drones:   { short: 'DRONES', name: 'GUN DRONES',   desc: 'Two drones fire with you',     color: '#24dcff' },
  aegis:    { short: 'AEGIS', name: 'AEGIS',        desc: 'Free shield every 12 seconds', color: '#9ff' },
  magnet:   { short: 'HACK', name: 'GATE HACK',    desc: 'Gates charge 60% faster',      color: '#5ad8ff' },
  shrapnel: { short: 'SHRAPNEL', name: 'SHRAPNEL',     desc: 'Hits splash nearby enemies',   color: '#ff5050' },
};
const PERK_IDS = Object.keys(PERKS);

// perk synergies: owning both perks of a pair unlocks a bonus effect for the rest of the level
const SYNERGIES = [
  { id: 'frag',    a: 'shrapnel', b: 'pierce', name: 'FRAG STORM',     desc: 'Bigger, stronger shrapnel on every pierce' },
  { id: 'hunter',  a: 'drones',   b: 'rapid',  name: 'HUNTER DRONES',  desc: 'Drone shots explode' },
  { id: 'life',    a: 'medic',    b: 'aegis',  name: 'LIFELINE',       desc: 'Blocked hits heal; medics work twice as fast under shield' },
  { id: 'siphon',  a: 'magnet',   b: 'heavy',  name: 'SIPHON',         desc: 'Every gate you pass grants 4s Overdrive' },
  { id: 'chain',   a: 'shrapnel', b: 'heavy',  name: 'CHAIN REACTION', desc: 'Kills explode and hurt nearby enemies' },
];

// squad abilities: one per class, fired with the ability button (or Space); recharges over time and faster with kills
const ABILITIES = {
  frag:       { name: 'FRAG BARRAGE', desc: 'Grenades carpet the lane',          color: '#ff9a40', cd: 22 },
  overcharge: { name: 'OVERCHARGE',   desc: '6s of ×2.5 dmg, +3 pierce',          color: '#ff6a3a', cd: 24 },
  triage:     { name: 'TRIAGE',       desc: '+30% troopers, 2s shield',            color: '#5aff8a', cd: 26 },
  emp:        { name: 'EMP PULSE',    desc: 'Freeze foes, charge gates', color: '#ffd23a', cd: 22 },
  bulwark:    { name: 'BULWARK',      desc: '4s shield + shockwave', color: '#c080ff', cd: 24 },
};

// elite enemies: a glowing champion with a trait, more health and a guaranteed reward
const ELITE_TRAITS = {
  swift:    { name: 'SWIFT',    color: '#40e0ff' },
  regen:    { name: 'REGEN',    color: '#5aff8a' },
  splitter: { name: 'SPLITTER', color: '#ff60d0' },
  warded:   { name: 'WARDED',   color: '#ffd23a' },
};

// Daily Challenge twist, picked from the date
const DAILY_MODS = [
  { id: 'glass',  name: 'GLASS CANNON', desc: '+60% damage, but the squad starts at half size' },
  { id: 'perks',  name: 'PERK RAIN',    desc: 'Start with two random perks' },
  { id: 'surge',  name: 'SWARM SURGE',  desc: 'Enemies have +40% health, kills pay double' },
  { id: 'gates',  name: 'HOT GATES',    desc: 'Gates charge twice as fast' },
  { id: 'armory', name: 'FULL ARMORY',  desc: 'Start with the Rocket Pod' },
  { id: 'blind',  name: 'BLIND RUN',    desc: 'Every gate is hidden: shoot to scan' },
  { id: 'overclock', name: 'OVERCLOCK', desc: 'Permanent overdrive, but enemies +60% health' },
  { id: 'elite',  name: 'ELITE FEW',    desc: 'Start as an Elite squad (×2.5 dmg); + gates give half' },
];

const BOSSES = {
  queen:    { name: 'BROOD QUEEN',    sprite: 'boss_queen',    hp: 5500,   size: 330, r: 120, credit: 400,  color: '#ff2f78' },
  colossus: { name: 'SIEGE COLOSSUS', sprite: 'boss_colossus', hp: 26000,  size: 330, r: 125, credit: 900,  color: '#ff8a1c' },
  overmind: { name: 'THE OVERMIND',   sprite: 'boss_overmind', hp: 62000,  size: 350, r: 130, credit: 2000, color: '#b04dff' },
  // sectors IV-VI: three phases (at 2/3 and 1/3 hp) and a weak point that takes triple damage
  matriarch: { name: 'FROST MATRIARCH', sprite: 'boss_matriarch', hp: 320000, size: 330, r: 120, credit: 3000, color: '#7fe0ff',
               weak: { kind: 'sac', x: 0, y: 40, r: 38 } },         // chest crystal: opens and closes
  titan:     { name: 'FOUNDRY TITAN',   sprite: 'boss_titan',     hp: 700000, size: 330, r: 125, credit: 4500, color: '#ff5a1a',
               weak: { kind: 'vents', x: 110, y: -32, r: 30 } },   // glowing shoulder vents
  devourer:  { name: 'THE DEVOURER',    sprite: 'boss_devourer',  hp: 1000000, size: 350, r: 130, credit: 7000, color: '#40ffb0',
               weak: { kind: 'eye', x: 0, y: -12, r: 34 } },        // the great eye: blinks shut
};

const SECTORS = [
  { name: 'ORBITAL LIFT', sub: 'Sector I', bg: 'bg_deck',   tint: 'rgba(6,10,20,0.55)', accent: '#24dcff', boss: 'queen' },
  { name: 'COLONY WASTES', sub: 'Sector II', bg: 'bg_wastes', tint: 'rgba(14,6,4,0.45)', accent: '#ff8a30', boss: 'colossus' },
  { name: 'HIVE CORE', sub: 'Sector III', bg: 'bg_hive',   tint: 'rgba(10,2,14,0.55)', accent: '#d040ff', boss: 'overmind' },
  { name: 'CRYO DEPTHS', sub: 'Sector IV', bg: 'bg_cryo',  tint: 'rgba(2,10,22,0.5)',  accent: '#7fe0ff', boss: 'matriarch' },
  { name: 'THE FOUNDRY', sub: 'Sector V',  bg: 'bg_foundry', tint: 'rgba(20,6,2,0.5)', accent: '#ff6a20', boss: 'titan' },
  { name: 'VOID SPIRE', sub: 'Sector VI',  bg: 'bg_void',  tint: 'rgba(2,14,12,0.55)', accent: '#40ffb0', boss: 'devourer' },
];

// difficulty setting: enemy and boss health, troopers lost per hit, credits earned
const DIFFICULTIES = [
  { id: 'recruit', name: 'RECRUIT', desc: 'Weaker swarm, for a relaxed run',      hp: 0.7, loss: 0.8,  credits: 0.85, color: '#5aff8a' },
  { id: 'normal',  name: 'NORMAL',  desc: 'The intended challenge',               hp: 1,   loss: 1,    credits: 1,    color: '#24dcff' },
  { id: 'veteran', name: 'VETERAN', desc: 'Tougher swarm, harder hits, +25% credits', hp: 1.4, loss: 1.25, credits: 1.25, color: '#ff6a3a' },
];

const UPGRADES = [
  { id: 'recruits', name: 'Recruits',      desc: '+2 starting troopers',           max: 15, base: 40,  grow: 1.5 },
  { id: 'firepower', name: 'Firepower',    desc: '+12% weapon damage',             max: 25, base: 60,  grow: 1.36 },
  { id: 'cadence',  name: 'Cadence',       desc: '+7% fire rate',                  max: 15, base: 70,  grow: 1.42 },
  { id: 'hacker',   name: 'Gate Hacker',   desc: 'Shots charge gates 25% faster',  max: 10, base: 50,  grow: 1.5 },
  { id: 'barrier',  name: 'Drop Barrier',  desc: '+2s shield at level start',      max: 5,  base: 90,  grow: 1.7 },
  { id: 'arsenal',  name: 'Arsenal',       desc: 'Start with a better weapon',     max: 2,  base: 600, grow: 3.0 },
  // tech tier: opens once Sector III is secured (level 16 unlocked)
  { id: 'optics',   name: 'Boss Optics',   desc: '+10% damage to bosses',          max: 10, base: 400, grow: 1.4,  tier: 2 },
  { id: 'salvage',  name: 'Salvage Crews', desc: '+8% credits from kills',         max: 10, base: 350, grow: 1.4,  tier: 2 },
  { id: 'veterans', name: 'Veterans',      desc: '4% fewer troopers lost per hit', max: 10, base: 500, grow: 1.4,  tier: 2 },
  { id: 'supply',   name: 'Supply Lines',  desc: 'Start every level with a perk',  max: 2,  base: 3000, grow: 3.0, tier: 2 },
];
// upgrade tree tiers: which progress opens each tier
const UPGRADE_TIERS = [
  { name: 'BASIC TRAINING', unlockAt: 1 },
  { name: 'FIELD TECH', unlockAt: 6, note: 'Secure Sector I' },
  { name: 'ADVANCED TECH', unlockAt: 16, note: 'Secure Sector III' },
];
const UPGRADE_TIER = { recruits: 0, firepower: 0, cadence: 0, hacker: 1, barrier: 1, arsenal: 1, optics: 2, salvage: 2, veterans: 2, supply: 2 };

// squad classes: chosen in the Armory, applied at level start
const CLASSES = [
  { id: 'rifle', ability: 'frag',    name: 'Rifle Squad',   color: '#24dcff', cost: 0,
    desc: 'Balanced all-rounders.', perks: [] },
  { id: 'assault', ability: 'overcharge',  name: 'Assault Squad', color: '#ff6a3a', cost: 1500,
    desc: '+30% damage, \u221215% fire rate.', dmg: 1.3, rate: 0.85, perks: [] },
  { id: 'medic', ability: 'triage',    name: 'Medic Corps',   color: '#5aff8a', cost: 2500,
    desc: 'Starts with Field Medic. +4 troopers.', bonusN: 4, perks: ['medic'] },
  { id: 'engineer', ability: 'emp', name: 'Engineers',     color: '#ffd23a', cost: 4000,
    desc: 'Gates charge 50% faster. Starts with a drone.', gate: 1.5, perks: ['drones'] },
  { id: 'vanguard', ability: 'bulwark', name: 'Vanguard',      color: '#c080ff', cost: 7000,
    desc: 'Starts with Aegis and Piercing. \u221220% troopers.', nMult: 0.8, perks: ['aegis', 'pierce'] },
];

// trooper skins: canvas filters over the rendered trooper, unlocked by total stars
const SKINS = [
  { id: 'standard', name: 'Standard Issue', stars: 0,  filter: 'none' },
  { id: 'crimson',  name: 'Crimson Guard',  stars: 15, filter: 'sepia(1) saturate(7) hue-rotate(-55deg) brightness(0.68) contrast(1.25)' },
  { id: 'jungle',   name: 'Jungle Ops',     stars: 30, filter: 'sepia(1) saturate(1.5) hue-rotate(38deg) brightness(0.58) contrast(1.15)' },
  { id: 'shadow',   name: 'Shadow Unit',    stars: 45, filter: 'grayscale(1) brightness(0.5) contrast(1.4)' },
  { id: 'neon',     name: 'Neon Riot',      stars: 60, filter: 'sepia(1) saturate(9) hue-rotate(255deg) brightness(0.85) contrast(1.2)' },
  { id: 'gold',     name: 'Golden Legion',  stars: 80, filter: 'sepia(1) saturate(4) hue-rotate(2deg) brightness(1.0) contrast(1.2)' },
];

function upgradeCost(u, level) { return Math.round(u.base * Math.pow(u.grow, level) / 5) * 5; }

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const LEVEL_COUNT = 30;

// Builds a level script. Events fire when the scrolled distance reaches `at`.
// seed: optional, for Swarm Mode / Daily Challenge chunks (default: a fixed layout per level)
function makeLevel(n, seed) {
  const rng = mulberry32(seed ? seed * 31 + n * 7 : n * 7919 + 13);
  const pick = a => a[Math.floor(rng() * a.length)];
  const ri = (a, b) => a + Math.floor(rng() * (b - a + 1));
  const sector = Math.floor((n - 1) / 5);
  const boss = n % 5 === 0;
  const d = 1 + (n - 1) * 0.33;           // difficulty
  const length = boss ? 3000 + n * 60 : 4200 + n * 200;
  const ev = [];
  const kinds = ['skitter'];
  if (n >= 2) kinds.push('spitter');
  if (n >= 3) kinds.push('crawler');
  if (n >= 3) kinds.push('dart');
  if (n >= 4) kinds.push('broodsac');
  if (n >= 6) kinds.push('brute');
  if (n >= 8) kinds.push('shellback');

  const goodAdd = (k = 1) => ({ op: 'add', v: Math.round((ri(3, 6) + (n < 6 ? 4 : 0) + n * 1.4) * k) });
  const goodMul = () => ({ op: 'mul', v: n >= 12 && rng() < 0.5 ? 1.5 : 2 });
  const badAdd = () => ({ op: 'add', v: -(ri(5, 9) + Math.floor(n * 2.1)) });
  const badMul = () => ({ op: 'mul', v: 0.5 });
  const perkGate = () => ({ op: 'perk', v: 0, perk: pick(PERK_IDS) });
  // special gates (see takeGate in game.js)
  const mystery = () => {
    const r = rng();
    const hidden = r < 0.22 ? { op: 'mul', v: n >= 12 ? 2 : 3 } : r < 0.4 ? { op: 'add', v: Math.round((8 + n * 2.4)) } : r < 0.58 ? perkGate()
      : r < 0.66 ? { op: 'weapon', v: 1 } : r < 0.84 ? badMul() : { op: 'add', v: -Math.round(10 + n * 3) };
    return { op: 'mystery', v: 0, hidden };
  };
  const sacrifice = () => ({ op: 'sac', v: 0.4, reward: pick(['perks2', 'weapon2', 'elite']) });
  const power = (early) => {
    const opts = ['perk', 'perk', 'weapon', 'od'];
    if (!early) opts.push('strike', 'bounty');
    const k = pick(opts);
    return k === 'perk' ? perkGate() : { op: k, v: k === 'od' ? 10 : 1 };
  };
  const troops = () => n >= 4 && rng() < 0.3 ? goodMul() : goodAdd(1.4);
  // every row is a real choice between two (or three) different kinds of reward
  const gateRow = (at, first, safe) => {
    let pair;
    if (first) pair = n === 1 ? [goodAdd(1.6), goodMul()] : [troops(), power(true)];
    else {
      const r = rng();
      if (n >= 7 && r < 0.18) pair = [troops(), power(), rng() < 0.5 ? mystery() : sacrifice()];   // three lanes
      else if (r < 0.32) pair = [troops(), power(n < 4)];                                   // squad or power
      else if (r < 0.5) pair = safe ? [goodAdd(), badMul()] : [badAdd(), badMul()];         // trap: shoot one into the positive
      else if (r < 0.62) pair = [goodAdd(0.6), badMul()];                                   // small sure thing, or charge the ÷2
      else if (r < 0.76 && n >= 2) pair = [goodAdd(), mystery()];                           // safe or gamble
      else if (r < 0.88 && n >= 3) pair = [goodAdd(), sacrifice()];                         // pay troopers for power
      else pair = [goodMul(), badAdd()];
    }
    for (let i = pair.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pair[i], pair[j]] = [pair[j], pair[i]]; }
    // moving gates: the two sides swap every `swap` seconds (numbers only)
    const swap = !first && n >= 4 && pair.length === 2 && pair.every(g => g.op === 'add' || g.op === 'mul') && rng() < 0.35 ? 1.3 + rng() * 0.8 : 0;
    ev.push({ at, type: 'gates', gates: pair, swap });
  };
  const wave = (at, size, force) => {
    let kind = force || pick(kinds);
    if (kind === 'brute' && at < length * 0.4) kind = 'spitter';
    const big = { brute: 0.25, shellback: 0.22, crawler: 0.45, broodsac: 0.45, spitter: 0.6, dart: 0.8 }[kind] || 1;
    const cols = Math.max(2, Math.min(9, Math.round((3 + size * 2.2 + d * 1.2) * big)));
    let rows = Math.max(1, Math.min(12, Math.round((2 + size * 1.8 + d * 1.1) * big)));
    // heavy kinds: keep a single wave from turning into a wall
    const most = { broodsac: 32, spitter: 42, crawler: 36, shellback: 16, brute: 10 }[kind];
    while (most && rows > 1 && rows * cols > most) rows--;
    const sp = ENEMIES[kind].size * 0.78;
    const width = (cols - 1) * sp;
    const x0 = 40 + ENEMIES[kind].size / 2 + rng() * Math.max(0, W - 80 - ENEMIES[kind].size - width);
    ev.push({ at, type: 'wave', kind, rows, cols, x0, sp });
    // mixed escort of skitters in later levels
    if (n >= 4 && kind !== 'skitter' && rng() < 0.6) {
      ev.push({ at: at + 30, type: 'wave', kind: 'skitter', rows: ri(1, 2), cols: ri(4, 8), x0: 50 + rng() * 140, sp: 36 });
    }
  };

  // `at` is the distance at which an event reaches the squad line (Game converts it to a spawn distance)
  let y = 900;
  gateRow(y, true);
  y += 420;
  wave(y, 0.3, 'skitter');
  y += 320;
  // weapon pods per level (7 weapon tiers): sector I ends around Plasma, II around Rail, III on Tesla
  // (Game also starts later sectors on a better base weapon: Twin in II, Flamer in III)
  const podCount = n === 1 ? 2 : n < 6 ? 3 : 4;
  // boss levels get their perk pick right before the boss instead of mid-level
  let perkDone = n < 2 || boss;
  ev.push({ at: y, type: 'pod', x: rng() < 0.5 ? 135 : 405, kind: 'weapon', hp: 30 * d });
  wave(y + 40, 0.3, 'skitter');
  y += 340;
  let podIdx = 1;
  let step = 0;
  while (y < length - 300) {
    const r = rng();
    if (!perkDone && y > length * 0.45) {
      ev.push({ at: y, type: 'perk' });
      perkDone = true;
      y += 260;
    } else if (n >= 6 && !boss && step % 5 === 4) {
      ev.push({ at: y, type: 'burrow', count: Math.min(8, 2 + Math.floor(n / 3)) });
      wave(y + 60, 0.4, 'skitter');
      y += 320;
    } else if (step % 3 === 0) {
      gateRow(y, false, step < 3);
      y += 280;
    } else if (podIdx < podCount && (r < 0.5 || step % 4 === 2)) {
      ev.push({ at: y, type: 'pod', x: rng() < 0.5 ? 135 : 405, kind: 'weapon', hp: 30 * d * (1 + podIdx * 0.5) });
      wave(y + 40, 0.5 + rng());
      podIdx++;
      y += 360;
    } else {
      wave(y, 0.6 + rng() * 1.2 + step * 0.05);
      if (rng() < 0.25 + n * 0.02) ev.push({ at: y + 10, type: 'pod', x: rng() < 0.5 ? 120 : 420, kind: rng() < 0.5 ? 'squad' : 'shield', hp: 22 * d });
      y += 300 + rng() * 120;
    }
    step++;
  }
  if (!boss) wave(length - 200, 1.6);
  else gateRow(length - 250, true);
  if (!perkDone || boss) ev.push({ at: length - 120, type: 'perk' });
  ev.sort((a, b) => a.at - b.at);
  return {
    n, sector, boss: boss ? SECTORS[sector].boss : null, length, events: ev, hpMult: Math.pow(d, 1.6) * (boss ? 1 : Math.pow(1.04, Math.max(0, n - 15))),   // regular levels steepen past sector III, where squads get big
    stars: [Math.round(10 + n * 6), Math.min(560, Math.round(40 + n * 20))],
  };
}

if (typeof module !== 'undefined') {
  module.exports = { DIFFICULTIES, W, H, SQUAD_Y, MAX_SQUAD, MAX_SHOWN, MAX_FIRING, WEAPONS, ENEMIES, PERKS, PERK_IDS, DAILY_MODS, BOSSES, SECTORS, UPGRADES, UPGRADE_TIERS, UPGRADE_TIER, CLASSES, SKINS, upgradeCost, makeLevel, LEVEL_COUNT, mulberry32 };
}
