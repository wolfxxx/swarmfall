'use strict';
// One level of play: simulation (update) and drawing (draw). The simulation never touches the DOM,
// so tools/sim.js can run it headless for balancing.

const _sfx = n => { if (typeof Sfx !== 'undefined') Sfx.play(n); };
const _vo = (n, prio) => { if (typeof Sfx !== 'undefined' && Sfx.voice) Sfx.voice(n, prio); };
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

const SAC_REWARD = { perks2: '2 RANDOM PERKS', weapon2: 'WEAPON +2', elite: 'ELITE: ×2.5 DMG' };
// power gates rank up when shot (rank I -> II -> III); what each rank gives
const TIERED = { perk: 1, weapon: 1, od: 1, strike: 1, bounty: 1 };
const ROMAN = ['', ' II', ' III'];
const OD_TIME = [1, 1.6, 2.4], STRIKE_BOSS = [0.05, 0.12, 0.2], STRIKE_SHIELD = [0, 3, 5], BOUNTY_MULT = [2, 2.5, 3];
function gateLabel(g) {
  const t = g.tier || 0;
  switch (g.op) {
    case 'perk': return PERKS[g.perk].name + (t ? ' ×2' : '');
    case 'weapon': return t ? 'WEAPON +2' : 'WEAPON UP';
    case 'mystery': return '?';
    case 'sac': return SAC_REWARD[g.reward];
    case 'od': return 'OVERDRIVE' + ROMAN[t];
    case 'strike': return 'ORBITAL STRIKE' + ROMAN[t];
    case 'bounty': return 'BOUNTY' + ROMAN[t];
  }
  if (g.op === 'add') { const v = Math.round(g.v); return v >= 0 ? '+' + v : '−' + (-v); }
  const f = g.v >= 1 ? g.v : 1 / g.v;
  const s = Math.abs(f - Math.round(f)) < 0.05 ? String(Math.round(f)) : f.toFixed(1);
  return (g.v >= 1 ? '×' : '÷') + s;
}
// small caption above the label of a special gate
function gateTag(g) {
  switch (g.op) {
    case 'perk': return (g.tier || 0) >= 2 ? 'PERK + BONUS PERK' : 'PERK';
    case 'weapon': return ['NEXT WEAPON', 'TWO WEAPONS UP', 'TWO UP + HEAVY'][g.tier || 0];
    case 'mystery': return 'SHOOT TO SCAN';
    case 'sac': return 'SACRIFICE ' + Math.round(g.v * 100) + '% \u2192';
    case 'od': return '2× FIRE RATE ' + Math.round(g.v * OD_TIME[g.tier || 0]) + 's';
    case 'strike': return g.tier ? 'CLEAR + SHIELD ' + STRIKE_SHIELD[g.tier] + 's' : 'CLEAR THE FIELD';
    case 'bounty': return BOUNTY_MULT[g.tier || 0] + '× CREDITS';
  }
  return null;
}
const GATE_COLORS = { perk: [255, 200, 60], weapon: [255, 150, 40], mystery: [190, 90, 255], sac: [255, 120, 40], od: [255, 90, 160], strike: [255, 70, 40], bounty: [120, 255, 120] };
function gateNumeric(g) { return g.op === 'add' || g.op === 'mul'; }
function gateGood(g) { return !gateNumeric(g) || (g.op === 'add' ? g.v >= 0 : g.v >= 1); }
function gateApply(g, n) {
  if (g.op === 'sac') return n - Math.ceil(n * g.v);
  if (!gateNumeric(g)) return n;
  if (g.op === 'add') return n + Math.round(g.v);
  return g.v >= 1 ? Math.round(n * g.v) : Math.ceil(n * g.v);
}

class Game {
  // opts.mode: 'swarm' (endless) or 'daily' (endless with a fixed seed and a twist); opts.seed for both
  constructor(levelN, save, opts = {}) {
    this.mode = opts.mode || 'campaign';
    this.endless = this.mode !== 'campaign' ? { k: 0, end: 0, boss: null, seed: opts.seed || 1 } : null;
    this.L = this.endless
      ? { n: 1, sector: 0, boss: null, length: Infinity, events: [], hpMult: 1, stars: [0, 0], endless: true }
      : makeLevel(levelN);
    this.sector = SECTORS[this.L.sector];
    const u = save.upg, lv = id => u[id] || 0;
    const cls = CLASSES.find(c => c.id === save.squad) || CLASSES[0];
    this.cls = cls; this.skin = save.skin || 'standard'; this.opt = save.settings || {};
    this.N = Math.max(1, Math.round((3 + 2 * u.recruits + (cls.bonusN || 0)) * (cls.nMult || 1)));
    this.startN = this.N;
    // base weapon: the Arsenal upgrade, or the sector's floor (Twin in sector II, Flamer in III)
    this.weapon = Math.min(Math.max(u.arsenal, this.L.sector), WEAPONS.length - 1);
    this.dmgMult = (1 + 0.12 * u.firepower) * (cls.dmg || 1);
    this.rateMult = (1 + 0.07 * u.cadence) * (cls.rate || 1);
    this.gateGain = (1 + 0.25 * u.hacker) * (cls.gate || 1);
    this.bossMult = 1 + 0.1 * lv('optics');
    this.creditMult = 1 + 0.08 * lv('salvage');
    this.lossMult = 1 - 0.04 * lv('veterans');
    this.diff = DIFFICULTIES.find(d => d.id === (save.settings && save.settings.difficulty)) || DIFFICULTIES[1];
    this.L.hpMult *= this.diff.hp; this.lossMult *= this.diff.loss; this.creditMult *= this.diff.credits;
    this.startPerks = cls.perks.slice();
    for (let k = 0; k < lv('supply'); k++) this.startPerks.push(null);   // null = random perk
    this.shield = 1 + 2 * u.barrier;
    this.sx = W / 2; this.targetX = W / 2;
    this.dist = 0; this.scroll = 80; this.evIdx = 0;
    this.enemies = []; this.bullets = []; this.eshots = []; this.rows = []; this.pods = [];
    this.parts = []; this.texts = []; this.decals = []; this.arcs = []; this.strikes = [];
    this.boss = null; this.bossSpawned = false;
    this.state = 'play'; this.endT = 0;
    this.kills = 0; this.credits = 0; this.time = 0; this.shake = 0; this.fireT = 0;
    this.lost = 0; this.peak = this.N; this.anim = 0; this.banner = null;
    this.hitStop = 0; this.muzzle = []; this.muzzleT = 0; this.flyers = [];
    this.perks = {}; this.pierceBonus = 0; this.medicT = 0; this.aegisT = 0; this.choice = null; this.burrows = [];
    this.buffs = {};   // gate effects: od (overdrive seconds left), elite, bounty
    // game feel: slow motion, full-screen flash, shockwave rings, squad-count punch
    this.slow = 0; this.slowK = 1; this.flashFx = null; this.rings = []; this.pop = 0; this.lastN = this.N;
    this.bestAt = opts.best || 0; this.bestHit = false; this.modHp = 1; this.odPerm = false;
    // class ability (charge 0..1), its timed effects, active perk synergies
    this.ab = ABILITIES[cls.ability] ? cls.ability : 'frag'; this.abCharge = 0.5;
    this.overT = 0; this.emp = 0; this.grenades = []; this.syn = {};
    // first-play hints (levels 1-2 until they have been cleared once)
    this.hints = !this.endless && levelN <= 2 && !(save.stars && save.stars[levelN] > 0) ? { steer: 0, gate: 0, pod: 0, shown: {} } : null;
    this.hint = null;
    this._shownCache = -1; this.offsets = [];
    this.uid = 1;
    // convert arrival distances into spawn distances (things fall from the top at different speeds)
    this.events = this.prepEvents(this.L.events, 0);
    this.bossKills = 0; this.mod = null;
    this.voQ = [{ n: 'deploy', t: 0.7 }]; this.said = {};   // commander voice lines
    for (const id of this.startPerks) {
      const pool = PERK_IDS.filter(p => (this.perks[p] || 0) < 3);
      this.addPerk(id || pool[Math.floor(Math.random() * pool.length)]);
    }
    if (this.endless) {
      this.endless.loss0 = this.lossMult;
      this.appendChunk();
      if (this.mode === 'daily') this.applyMod(DAILY_MODS[opts.seed % DAILY_MODS.length]);
    } else this.showBanner(`LEVEL ${levelN}`, this.sector.name, 2.2);
  }

  showBanner(title, sub, t) { this.banner = { title, sub, t, max: t }; }

  // arrival distances -> spawn distances (things fall from the top at different speeds)
  prepEvents(evs, offset) {
    return evs.map(ev => {
      const at = ev.at + offset;
      if (ev.type === 'burrow') return { ...ev, at, spawnAt: at - 330 };
      if (ev.type === 'perk') return { ...ev, at, spawnAt: at - 300 };
      const own = ev.type === 'wave' ? ENEMIES[ev.kind].speed : 0;
      return { ...ev, at, spawnAt: at - (SQUAD_Y + 60) * 80 / (80 + own) };
    }).sort((a, b) => a.spawnAt - b.spawnAt);
  }

  // ------------------------------------------------------------ swarm mode
  // Each chunk is a generated level layout; difficulty climbs two levels per chunk. Every third chunk ends in a
  // boss, cycling through all six; the backdrop moves on a sector after each boss. Contact losses grow every wave.
  appendChunk() {
    const E = this.endless, k = E.k++;
    const nEff = Math.min(29, 1 + k * 2), over = Math.max(0, k - 14);
    const C = makeLevel(nEff, E.seed * 101 + k);
    const offset = Math.max(this.dist, E.end);
    // waves use the first 60% of a generated level, so the pace stays brisk; the perk drop moves to the end
    const cut = C.length * 0.6;
    const evs = C.events.filter(ev => ev.at < cut - 150 && ev.type !== 'perk');
    if (k > 0) evs.push({ at: cut - 120, type: 'perk' });
    this.events = this.events.slice(this.evIdx).concat(this.prepEvents(evs, offset)).sort((a, b) => a.spawnAt - b.spawnAt);
    this.evIdx = 0;
    const sec = Math.floor(k / 3) % SECTORS.length;
    E.end = offset + cut; E.boss = k % 3 === 2 ? SECTORS[sec].boss : null;
    // the squad and weapon carry over between waves, so enemies also toughen every wave
    this.L.n = nEff; this.L.hpMult = this.diff.hp * C.hpMult * Math.pow(1.65, k) * Math.pow(1.18, over) * this.modHp;
    this.lossMult = E.loss0 * (1 + 0.12 * k);
    if (sec !== this.L.sector || k === 0) { this.L.sector = sec; this.sector = SECTORS[sec]; }
    this.showBanner(`WAVE ${k + 1}`, E.boss ? 'BOSS INBOUND: ' + BOSSES[E.boss].name : this.sector.name, 2);
  }
  get score() { return this.kills + Math.floor(this.dist / 10) + this.bossKills * 1000; }
  applyMod(m) {
    this.mod = m;
    if (m.id === 'glass') { this.dmgMult *= 1.6; this.N = Math.max(1, Math.ceil(this.N / 2)); }
    else if (m.id === 'perks') { const ids = PERK_IDS.slice().sort(() => Math.random() - 0.5); this.addPerk(ids[0]); this.addPerk(ids[1]); }
    else if (m.id === 'surge') { this.modHp = 1.4; this.L.hpMult *= 1.4; }
    else if (m.id === 'overclock') { this.modHp = 1.6; this.L.hpMult *= 1.6; this.odPerm = true; }
    else if (m.id === 'elite') { this.dmgMult *= 2.5; this.buffs.elite = 1; }
    else if (m.id === 'gates') this.gateGain *= 2;
    else if (m.id === 'armory') this.weapon = Math.max(this.weapon, 4);
  }

  // ------------------------------------------------------------ class ability
  // the squad's damage per second at the moment (abilities scale with it)
  get dps() { const w = WEAPONS[this.weapon]; return w.dmg * this.dmgMult * this.N * w.shots.length * w.rate * this.rateMult; }
  useAbility() {
    if (this.state !== 'play' || this.choice || this.abCharge < 1) return false;
    this.abCharge = 0;
    const A = ABILITIES[this.ab], dps = this.dps;
    this.text(W / 2, SQUAD_Y - 230, A.name + '!', A.color, 32, 1.4);
    switch (this.ab) {
      case 'frag':
        for (let i = 0; i < 7; i++) this.grenades.push({ x: clamp(this.sx + rand(-50, 50), 40, W - 40), y: SQUAD_Y - 130 - i * 85, t: 0.25 + i * 0.07, dmg: dps * 0.9 });
        _sfx('cannon');
        break;
      case 'overcharge':
        this.overT = 6; this.ring(this.sx, SQUAD_Y, A.color, 220, 0.6, 10); this.flash(A.color, 0.2); _sfx('upgrade');
        break;
      case 'triage': {
        const k = Math.max(6, Math.round(this.N * 0.3));
        this.N = Math.min(MAX_SQUAD, this.N + k); this.shield = Math.max(this.shield, 2);
        this.text(this.sx, SQUAD_Y - this.R - 40, '+' + k, '#7dff9a', 30, 1.2);
        for (let i = 0; i < Math.min(k, 18); i++) this.flyer('join', this.sx, SQUAD_Y);
        this.ring(this.sx, SQUAD_Y, A.color, 200, 0.6, 10); this.flash(A.color, 0.2); _sfx('gateGood');
        break;
      }
      case 'emp':
        this.emp = 3; this.eshots = [];
        for (const row of this.rows) {
          if (row.used) continue;
          for (const g of row.gates) {
            if (g.op === 'mystery') this.revealGate(g);
            else if (TIERED[g.op]) this.chargeTier(g, this.tierCost(g) * 0.6, row);
            else if (gateNumeric(g)) g.v += (g.cap - g.v) * 0.5;
            g.flash = 0.3;
          }
        }
        for (let i = 0; i < 3; i++) this.ring(this.sx, SQUAD_Y, A.color, 500 + i * 160, 0.5 + i * 0.15, 8);
        this.flash('#fff2a0', 0.35, 0.35); this.shake = Math.min(14, this.shake + 6); _sfx('blast');
        break;
      case 'bulwark':
        this.shield = Math.max(this.shield, 4);
        for (const e of this.enemies) {
          const dx = e.x - this.sx, dy = e.y - SQUAD_Y, d = Math.sqrt(dx * dx + dy * dy);
          if (d < 360) { e.y -= 200 * (1 - d / 360) + 30; this.damageEnemy(e, dps * 0.5, null); }
        }
        this.enemies = this.enemies.filter(e => !e.dead);
        this.ring(this.sx, SQUAD_Y, A.color, 360, 0.5, 14); this.flash(A.color, 0.3, 0.35); this.shake = Math.min(16, this.shake + 10); _sfx('blast');
        break;
    }
    return true;
  }
  updateGrenades(dt) {
    for (const g of this.grenades) {
      g.y += this.scroll * dt;
      if ((g.t -= dt) > 0) continue;
      g.done = true;
      this.splashAt(g.x, g.y, g.dmg, 95, null);
      const b = this.boss;
      if (b && !b.dead && b.y > 0 && Math.hypot(b.x - g.x, b.y - g.y) < b.def.r + 95) this.hitBoss(g.dmg * 0.5);
      this.burst(g.x, g.y, '#ff9a40', 16, 300, 5); this.burst(g.x, g.y, '#fff2a0', 6, 160, 4);
      this.ring(g.x, g.y, '#ff9a40', 95, 0.35, 6); this.decal(g.x, g.y, '#40200a', 30);
      this.shake = Math.min(14, this.shake + 3); _sfx('boom');
    }
    this.grenades = this.grenades.filter(g => !g.done);
    if (this.enemies.some(e => e.dead)) this.enemies = this.enemies.filter(e => !e.dead);
  }
  // sim / demo: fire the ability when there is something worth hitting
  botAbility() {
    if (this.abCharge >= 1 && (this.enemies.filter(e => e.y > 100).length > 8 || (this.boss && !this.boss.dead && this.boss.y > 100) || this.N < this.peak * 0.4)) this.useAbility();
  }

  // ------------------------------------------------------------ squad
  get shown() { return Math.min(this.N, MAX_SHOWN); }
  get R() { return 11 * Math.sqrt(Math.max(1, this.shown)) + 12; }
  formation() {
    const n = this.shown;
    if (n !== this._shownCache) {
      this._shownCache = n;
      this.offsets = [];
      for (let i = 0; i < n; i++) {
        const r = 11 * Math.sqrt(i + 0.4), a = i * 2.39996;
        this.offsets.push({ x: Math.cos(a) * r, y: Math.sin(a) * r * 0.75, ph: Math.random() });
      }
      this.offsets.sort((a, b) => a.y - b.y);
    }
    return this.offsets;
  }

  lose(k, x, y) {
    if (this.state !== 'play' || k <= 0) return;
    if (this.shield > 0) {
      this.text(x ?? this.sx, (y ?? SQUAD_Y) - 30, this.syn.life ? 'BLOCKED +1' : 'BLOCKED', '#9ff', 18);
      if (this.syn.life) { this.N = Math.min(MAX_SQUAD, this.N + 1); this.flyer('join', this.sx, SQUAD_Y); }
      return;
    }
    if (k > 1 || this.lossMult > 1) k = Math.max(1, Math.round(k * this.lossMult));
    k = Math.min(k, this.N);
    this.N -= k; this.lost += k;
    this.text(this.sx + rand(-20, 20), SQUAD_Y - this.R - 10, '−' + k, '#ff4a4a', 24);
    const offs = this.formation();
    for (let i = 0; i < Math.min(k, 12); i++) {
      const o = offs[Math.floor(Math.random() * offs.length)] || { x: 0, y: 0 };
      this.burst(this.sx + o.x, SQUAD_Y + o.y, '#24dcff', 6, 140, 3);
      this.flyer('lost', this.sx + o.x, SQUAD_Y + o.y - 10);
      this.decal(this.sx + o.x, SQUAD_Y + o.y, '#1a7090', 10);
    }
    this.shake = Math.min(14, this.shake + 3 + k * 0.4);
    if (k >= 5) { this.freeze(0.05); this.flash('#ff2030', Math.min(0.35, 0.1 + k * 0.01), 0.3); }
    _sfx('hurt');
    if (this.N > 0 && this.peak >= 30 && this.N < this.peak * 0.4 && !this.said.losses) { this.said.losses = 1; _vo('losses'); }
    if (this.N <= 0) { this.state = 'lost'; this.endT = 0; _sfx('lose'); _vo('lose', 2); this.burst(this.sx, SQUAD_Y, '#24dcff', 40, 260, 4); }
  }

  // ------------------------------------------------------------ fx helpers
  burst(x, y, color, n, spd, size, glow = true) {
    if (this.parts.length > 900) n = Math.min(n, 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = spd * (0.3 + Math.random() * 0.7);
      const life = 0.3 + Math.random() * 0.5;
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, color, size: size * (0.6 + Math.random() * 0.8), glow });
    }
  }
  decal(x, y, color, size) {
    if (this.decals.length > 140) this.decals.shift();
    this.decals.push({ x, y, color, size: size * rand(0.7, 1.3), rot: Math.random() * 6, life: 6 });
  }
  text(x, y, s, color, size = 22, life = 0.9) { this.texts.push({ x, y, s, color, size, t: 0, life }); }
  // freeze the action for a few frames on big impacts (the game-feel 'hit-stop')
  freeze(t) { this.hitStop = Math.max(this.hitStop, t); }
  // slow the game clock to k for t real seconds
  slowmo(t, k) { if (t > this.slow) { this.slow = t; this.slowK = k; } }
  flash(color, a, t = 0.3) { if (!this.flashFx || a >= this.flashFx.a * this.flashFx.t / this.flashFx.max) this.flashFx = { color, a, t, max: t }; }
  ring(x, y, color, max, t = 0.45, w = 6) { if (this.rings.length < 24) this.rings.push({ x, y, color, max, t, life: t, w }); }
  // troopers flying into the squad (join) or flung out of it (lost); purely visual
  flyer(mode, x, y) {
    if (this.flyers.length > 60) return;
    if (mode === 'join') {
      const a = rand(-Math.PI, 0), d = rand(120, 220);
      this.flyers.push({ mode, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.7, t: 0, life: rand(0.35, 0.55), sx: 0, sy: 0 });
    } else {
      const a = rand(-Math.PI * 0.9, -Math.PI * 0.1);
      this.flyers.push({ mode, x, y, vx: Math.cos(a) * rand(120, 260), vy: Math.sin(a) * rand(200, 360), rot: 0, vr: rand(-12, 12), t: 0, life: 0.8 });
    }
  }
  // ------------------------------------------------------------ perks
  openChoice() {
    const pool = PERK_IDS.filter(id => (this.perks[id] || 0) < 3);
    if (!pool.length) return this.addPerk(null);   // everything maxed: reinforcements, no menu
    const opts = [];
    while (opts.length < 3 && pool.length) opts.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    this.choice = { opts, t: 0 };
    _sfx('upgrade');
    if (!this.said.supply) { this.said.supply = 1; _vo('supply'); }
  }
  pick(i) {
    if (!this.choice || !this.choice.opts[i]) return;
    this.addPerk(this.choice.opts[i]);
    this.choice = null;
  }
  // bots (sim, title demo): the most generally useful perk on offer
  autoPick() {
    const pref = ['heavy', 'rapid', 'drones', 'shrapnel', 'pierce', 'medic', 'magnet', 'aegis'];
    const o = this.choice.opts;
    this.pick(o.indexOf(pref.find(p => o.includes(p))));
  }
  // id null/undefined or already maxed = a random perk that still has room; with every perk maxed, troopers instead
  addPerk(id) {
    if (!id || (this.perks[id] || 0) >= 3) {
      const pool = PERK_IDS.filter(p => (this.perks[p] || 0) < 3);
      if (!pool.length) {
        const k = Math.max(3, Math.round(this.N * 0.15));
        this.N = Math.min(MAX_SQUAD, this.N + k);
        this.text(W / 2, SQUAD_Y - 190, 'REINFORCEMENTS +' + k, '#5ad8ff', 28, 1.6);
        _sfx('gateGood'); return;
      }
      if (!id || this.perks[id] >= 3) id = pool[Math.floor(Math.random() * pool.length)];
    }
    this.perks[id] = (this.perks[id] || 0) + 1;
    for (const S of SYNERGIES) if (!this.syn[S.id] && this.perks[S.a] && this.perks[S.b]) this.unlockSynergy(S);
    if (id === 'rapid') this.rateMult *= 1.25;
    else if (id === 'heavy') this.dmgMult *= 1.3;
    else if (id === 'pierce') this.pierceBonus++;
    else if (id === 'magnet') this.gateGain *= 1.6;
    else if (id === 'aegis') this.aegisT = 0;
    this.text(W / 2, SQUAD_Y - 190, PERKS[id].name + '!', PERKS[id].color, 30, 1.6);
    this.burst(this.sx, SQUAD_Y, PERKS[id].color, 30, 260, 3);
    _sfx('upgrade');
  }

  unlockSynergy(S) {
    this.syn[S.id] = 1;
    this.showBanner('SYNERGY!', S.name, 2.4);
    this.text(W / 2, 520, S.desc, '#ffe680', 17, 2.6);
    this.flash('#ffd23a', 0.25, 0.4); this.ring(this.sx, SQUAD_Y, '#ffe680', 300, 0.8, 10);
    this.burst(this.sx, SQUAD_Y, '#ffe680', 40, 320, 4);
    _sfx('win');
  }
  // would taking this perk complete a synergy? (for the supply-drop cards)
  synergyFor(id) { return SYNERGIES.find(S => !this.syn[S.id] && ((S.a === id && this.perks[S.b]) || (S.b === id && this.perks[S.a]))); }

  showHint(key, msg, t = 3.2) {
    if (!this.hints || this.hints.shown[key]) return;
    this.hints.shown[key] = true; this.hint = { msg, t, max: t };
  }

  // ------------------------------------------------------------ spawning
  spawn(ev) {
    if (ev.type === 'wave') {
      const def = ENEMIES[ev.kind], first = this.enemies.length;
      for (let r = 0; r < ev.rows; r++) for (let c = 0; c < ev.cols; c++) {
        this.addEnemy(ev.kind, ev.x0 + c * ev.sp + rand(-4, 4), -50 - r * ev.sp * 0.85);
      }
      // from level 3, some waves bring an elite
      const added = this.enemies.length - first;
      if (this.L.n >= 3 && added && Math.random() < Math.min(0.45, 0.16 + 0.01 * this.L.n)) {
        const ids = Object.keys(ELITE_TRAITS);
        this.makeElite(this.enemies[first + Math.floor(added / 2)], ids[Math.floor(Math.random() * ids.length)]);
      }
    } else if (ev.type === 'gates') {
      const k = ev.gates.length, lw = (W - 36) / k;
      const g = ev.gates.map((s, i) => {
        const q = { ...s, x0: 18 + i * lw + (i ? 5 : 0), x1: 18 + (i + 1) * lw - (i < k - 1 ? 5 : 0), flash: 0, scan: 0,
          cap: s.op === 'add' ? Math.abs(s.v) * 0.6 + 4 + this.L.n * 0.6 : Math.max(s.v, 1) + 0.5 };
        if (q.op === 'weapon' && this.weapon >= WEAPONS.length - 1) { q.op = 'perk'; q.perk = 'heavy'; }   // nothing left to unlock
        if (this.mod && this.mod.id === 'blind' && q.op !== 'mystery') {
          q.hidden = { op: q.op, v: q.v, perk: q.perk, reward: q.reward }; q.op = 'mystery'; q.v = 0; delete q.perk; delete q.reward;
        }
        return q;
      });
      const swap = this.mod && this.mod.id === 'blind' ? 0 : ev.swap || 0;
      this.rows.push({ y: -60, gates: g, used: false, swap, swapT: swap });
    } else if (ev.type === 'perk') {
      this.openChoice();
    } else if (ev.type === 'burrow') {
      for (let i = 0; i < ev.count; i++) {
        const x = clamp(this.sx + rand(-170, 170), 40, W - 40);
        this.burrows.push({ x, y: rand(380, 560), t: -i * 0.18, warn: 1.1 });
      }
      this.showHint('burrow', 'BURROWERS! KEEP MOVING');
    } else if (ev.type === 'pod') {
      this.pods.push({ x: ev.x, y: -60, hp: ev.hp, max: ev.hp, kind: ev.kind, r: 34, flash: 0 });
    }
  }
  addEnemy(kind, x, y) {
    const def = ENEMIES[kind];
    const hp = def.hp * this.L.hpMult;
    const e = { id: this.uid++, kind, def, x, y, hp, max: hp, r: def.r, flash: 0, t: Math.random() * 2, shootT: rand(1, 3), dead: false };
    if (def.shield) { e.shMax = e.sh = hp * def.shield; e.shT = 0; }
    this.enemies.push(e);
    return e;
  }
  makeElite(e, trait) {
    e.elite = trait; e.hp = e.max = e.hp * 7; e.r *= 1.2; e.sc = 1.4;
    if (trait === 'swift') e.spdK = 1.8;
    if (trait === 'warded') { e.shMax = e.sh = e.max * 0.8; e.shT = 0; }
    if (!this.said.elite) { this.said.elite = 1; this.showHint('elite', 'ELITE! KILL IT FOR A REWARD'); }
  }
  eliteDown(e) {
    const T = ELITE_TRAITS[e.elite];
    const k = Math.max(3, Math.round(this.N * 0.06));
    this.N = Math.min(MAX_SQUAD, this.N + k);
    this.credits += Math.round(e.def.credit * 8 * this.creditMult);
    this.abCharge = Math.min(1, this.abCharge + 0.35);
    this.text(e.x, e.y - 30, 'ELITE DOWN +' + k, '#ffe680', 22, 1.3);
    this.ring(e.x, e.y, T.color, 140, 0.55, 8); this.burst(e.x, e.y, T.color, 24, 260, 4);
    for (let i = 0; i < Math.min(k, 10); i++) this.flyer('join', e.x, e.y);
    _sfx('buy');
    if (Math.random() < 0.25) this.addPerk(null);
    if (e.elite === 'splitter' && this.state === 'play') for (let i = 0; i < 3; i++) this.addEnemy(e.kind, e.x + (i - 1) * 30, e.y + rand(-8, 8));
  }
  spawnBoss(kind = this.L.boss) {
    const def = BOSSES[kind];
    // swarm mode scales boss health with the current difficulty
    const hp = def.hp * (this.endless ? this.L.hpMult / makeLevel(Object.keys(BOSSES).indexOf(kind) * 5 + 5).hpMult : this.diff.hp);
    this.boss = { kind, def, x: W / 2, y: -220, ty: 215, hp, max: hp, t: 0, flash: 0, a1: 2, a2: 4, a3: 6, a4: 7, dead: false, deadT: 0, phase: 0, spin: 0 };
    this.bossSpawned = true;
    this.showBanner('WARNING', def.name, 2.5);
    _sfx('boss'); _vo('boss', 2);
    if (!this.said.weak) { this.said.weak = 1; this.voQ.push({ n: 'weak', t: 6 }); }
  }

  // ------------------------------------------------------------ main update
  update(dt) {
    if (this.choice) { this.choice.t += dt; return; }
    if (this.flashFx) { this.flashFx.t -= dt; if (this.flashFx.t <= 0) this.flashFx = null; }
    this.pop = Math.max(0, this.pop - dt * 3.5);
    if (this.hitStop > 0) { this.hitStop -= dt; this.updateFlyers(dt); return; }
    if (this.slow > 0) { this.slow -= dt; dt *= this.slowK; }
    if (this.N !== this.lastN) { this.pop = 1; this.popUp = this.N > this.lastN; this.lastN = this.N; }
    if (this.endless && this.bestAt > 0 && !this.bestHit && this.state === 'play' && this.score > this.bestAt) {
      this.bestHit = true;
      this.showBanner('NEW BEST!', 'Every point from here is a record', 2.2);
      this.flash('#ffd23a', 0.35, 0.5); this.ring(this.sx, SQUAD_Y, '#ffd23a', 260, 0.7); _sfx('win');
    }
    this.time += dt; this.anim += dt;
    this.shake = Math.max(0, this.shake - dt * 30);
    this.muzzleT = Math.max(0, this.muzzleT - dt);
    if (this.hint) { this.hint.t -= dt; if (this.hint.t <= 0) this.hint = null; }
    this.updateFlyers(dt);
    if (this.banner) { this.banner.t -= dt; if (this.banner.t <= 0) this.banner = null; }
    for (const q of this.voQ) if ((q.t -= dt) <= 0) _vo(q.n, q.prio);
    this.voQ = this.voQ.filter(q => q.t > 0);
    if (this.N >= 100 && !this.said.army && this.state === 'play') { this.said.army = 1; _vo('army'); }
    this.updateFx(dt);
    if (this.state !== 'play') { this.endT += dt; this.updateBoss(dt); return; }

    this.shield = Math.max(0, this.shield - dt);
    const R = this.R;
    const dx = this.targetX - this.sx;
    this.sx += clamp(dx, -950 * dt, 950 * dt);
    this.sx = clamp(this.sx, 14 + R * 0.6, W - 14 - R * 0.6);

    const bossActive = this.boss && !this.boss.dead;
    this.scroll = bossActive ? 26 : 80;
    this.dist += this.scroll * dt;
    const evs = this.events;
    while (this.evIdx < evs.length && evs[this.evIdx].spawnAt <= this.dist) this.spawn(evs[this.evIdx++]);
    if (this.L.boss && !this.bossSpawned && this.dist >= this.L.length) this.spawnBoss();
    if (this.endless && !this.boss && this.dist >= this.endless.end) {
      if (this.endless.boss) { this.spawnBoss(this.endless.boss); this.endless.boss = null; }
      else this.appendChunk();
    }

    if (this.buffs.od > 0) this.buffs.od = Math.max(0, this.buffs.od - dt);
    this.abCharge = Math.min(1, this.abCharge + dt / ABILITIES[this.ab].cd);
    this.overT = Math.max(0, this.overT - dt); this.emp = Math.max(0, this.emp - dt);
    this.updateGrenades(dt);
    this.updatePerks(dt);
    this.updateBurrows(dt);
    this.fire(dt);
    this.updateBullets(dt);
    this.updateEnemies(dt);
    this.updateEShots(dt);
    this.updateRows(dt);
    this.updatePods(dt);
    this.updateBoss(dt);
    this.updateStrikes(dt);
    this.peak = Math.max(this.peak, this.N);
    this.updateHints();

    if (this.state === 'play') {
      if (!this.L.boss && this.dist >= this.L.length && this.evIdx >= evs.length && this.enemies.length === 0) this.win();
    }
  }

  win() {
    this.state = 'won'; this.endT = 0;
    this.credits += Math.min(this.N, 300);
    _sfx('win');
    if (!this.L.boss) _vo('win', 1);
  }

  fire(dt) {
    const w = WEAPONS[this.weapon];
    this.fireT -= dt;
    if (this.fireT > 0) return;
    this.fireT += 1 / (w.rate * this.rateMult * (this.buffs.od > 0 || this.odPerm ? 2 : 1));
    if (this.fireT < 0) this.fireT = 0;
    const offs = this.formation();
    const firing = Math.min(offs.length, w.volley || MAX_FIRING);
    const dmg = w.dmg * this.dmgMult * (this.overT > 0 ? 2.5 : 1) * this.N / firing;
    const pierce = (w.pierce || 1) + this.pierceBonus + (this.overT > 0 ? 3 : 0);
    const step = offs.length / firing;
    this.muzzle.length = 0; this.muzzleT = 0.05;
    if (w.kick) this.shake = Math.min(w.kick * 3, this.shake + w.kick);
    for (let i = 0; i < firing; i++) {
      const o = offs[Math.floor(i * step + Math.random() * step)] || offs[0];
      const bx = this.sx + o.x + 7, by = SQUAD_Y + o.y - 22;
      this.muzzle.push(bx, by);
      for (const [ox, ang] of w.shots) {
        const a = ang + (w.flame ? rand(-0.06, 0.06) : 0);
        this.bullets.push({ x: bx + ox, y: by, vx: Math.sin(a) * w.speed, vy: -Math.cos(a) * w.speed, dmg, w: this.weapon,
          pierce, hits: null, age: 0 });
      }
    }
    // gun drones hover either side of the squad and fire the current weapon
    const dr = this.perks.drones || 0;
    if (dr) {
      const ddmg = w.dmg * this.dmgMult * Math.max(3, this.N * 0.1) * dr;
      for (const side of [-1, 1]) {
        const p = this.dronePos(side);
        this.bullets.push({ x: p.x, y: p.y - 10, vx: 0, vy: -w.speed, dmg: ddmg * (this.syn.hunter ? 1.5 : 1), w: this.weapon, pierce: (w.pierce || 1) + this.pierceBonus, hits: null, age: 0,
          boom: this.syn.hunter ? 56 : 0 });
      }
    }
    _sfx(w.sfx);
  }

  buildGrid() {
    const g = this._grid || (this._grid = []);
    for (let i = 0; i < 12; i++) g[i] = [];
    for (const e of this.enemies) {
      const c = clamp(Math.floor(e.x / 50), 0, 11);
      g[c].push(e);
    }
    return g;
  }

  damageEnemy(e, dmg, b) {
    if (e.sh > 0) { const a = Math.min(e.sh, dmg); e.sh -= a; dmg -= a; e.shT = 1.6; e.shHit = 0.08; if (dmg <= 0) return; }
    e.hp -= dmg; e.flash = 0.07;
    if (e.max > 30) e.dmgAcc = (e.dmgAcc || 0) + Math.min(dmg, e.hp + dmg);
    if (e.hp <= 0 && !e.dead) this.killEnemy(e, true);
    if (b && WEAPONS[b.w].chain) {
      let n = WEAPONS[b.w].chain;
      for (const o of this.enemies) {
        if (n <= 0) break;
        if (o === e || o.dead) continue;
        const ddx = o.x - e.x, ddy = o.y - e.y;
        if (ddx * ddx + ddy * ddy < 130 * 130) {
          o.hp -= dmg * 0.6; o.flash = 0.07;
          this.arcs.push({ x1: e.x, y1: e.y, x2: o.x, y2: o.y, t: 0.1 });
          if (o.hp <= 0 && !o.dead) this.killEnemy(o, true);
          n--;
        }
      }
    }
  }

  // rocket hit: area damage around the impact
  explode(b, onBoss = false, direct = null) {
    const w = WEAPONS[b.w];
    this.splashAt(b.x, b.y, b.dmg * 0.7, b.boom || w.splash, direct);
    this.burst(b.x, b.y, '#ff7a30', 8, 200, 4); this.burst(b.x, b.y, '#fff2a0', 3, 120, 3);
    this.decal(b.x, b.y, '#40200a', 18);
    this.shake = Math.min(6, this.shake + 0.5);
    _sfx('pop');
  }
  splash(e, dmg, r) { this.splashAt(e.x, e.y, dmg, r, e); }
  splashAt(x, y, dmg, r, skip) {
    for (const o of this.enemies) {
      if (o === skip || o.dead) continue;
      const dx = o.x - x, dy = o.y - y, rr = r + o.r * 0.5;
      if (dx * dx + dy * dy < rr * rr) this.damageEnemy(o, dmg, null);
    }
  }
  dronePos(side) {
    const R = this.R;
    return { x: this.sx + side * (R + 26), y: SQUAD_Y - 24 + Math.sin(this.anim * 3 + side) * 6 };
  }
  updatePerks(dt) {
    const m = this.perks.medic || 0;
    if (m) { this.medicT -= dt; if (this.medicT <= 0) { this.medicT = 3 / m / (this.syn.life && this.shield > 0 ? 2 : 1); const k = Math.max(1, Math.round(this.N * 0.02));
      this.N = Math.min(MAX_SQUAD, this.N + k); this.flyer('join', this.sx, SQUAD_Y); } }
    const a = this.perks.aegis || 0;
    if (a) { this.aegisT -= dt; if (this.aegisT <= 0) { this.aegisT = 12 / a; this.shield = Math.max(this.shield, 2.5); } }
  }
  updateBurrows(dt) {
    for (const u of this.burrows) {
      u.t += dt; u.y += this.scroll * dt;
      if (u.t >= u.warn && !u.done) {
        u.done = true;
        this.addEnemy('burrower', u.x, u.y);
        this.burst(u.x, u.y, '#8a6040', 14, 180, 4);
        this.decal(u.x, u.y, '#3a2a1a', 26);
        _sfx('pop');
      }
    }
    this.burrows = this.burrows.filter(u => !u.done);
  }

  killEnemy(e, credit) {
    if (e.dead) return;
    e.dead = true;
    if (credit && e.elite) this.eliteDown(e);
    if (credit && this.syn.chain && !this._chain) {
      this._chain = true;
      this.splashAt(e.x, e.y, Math.max(e.max * 0.5, 4 * this.L.hpMult), 64, e);
      this._chain = false;
      this.burst(e.x, e.y, '#ffb040', 5, 160, 4);
    }
    if (credit) { this.kills++; this.credits += Math.round(e.def.credit * this.creditMult * (this.mod && this.mod.id === 'surge' ? 2 : 1)); }
    if (credit && e.def.splits && this.state === 'play') {
      for (let i = 0; i < e.def.splits; i++) this.addEnemy('skitter', e.x + (i - 1) * 22, e.y + rand(-6, 6));
    }
    this.burst(e.x, e.y, e.def.blood, Math.min(14, 5 + e.r / 3), 120 + e.r * 3, 3.5);
    this.burst(e.x, e.y, '#ffffff', 3, 90, 2.5);
    this.decal(e.x, e.y, e.def.blood, e.r * 0.9);
    _sfx(e.r > 30 ? 'boom' : 'pop');
    if (e.r > 30) { this.shake = Math.min(12, this.shake + 4); this.freeze(0.035); this.ring(e.x, e.y, e.def.blood, e.r * 2.2, 0.35, 4); }
  }

  updateBullets(dt) {
    const grid = this.buildGrid();
    const boss = this.boss && !this.boss.dead && this.boss.y > 0 ? this.boss : null;
    const out = [];
    for (const b of this.bullets) {
      b.x += b.vx * dt; b.y += b.vy * dt; b.age += dt;
      const bw = WEAPONS[b.w];
      if (b.y < -30 || b.x < -20 || b.x > W + 20) continue;
      if (bw.range && b.age * bw.speed > bw.range) continue;
      let alive = true;
      // gates absorb shots and charge
      for (const row of this.rows) {
        if (row.used || Math.abs(b.y - row.y) > 26) continue;
        for (const g of row.gates) {
          if (b.x > g.x0 && b.x < g.x1) {
            alive = false;
            // each hit charges the gate a fixed step (not scaled by squad size), up to a cap
            const gain = this.gateGain * WEAPONS[b.w].dmg;
            if (g.op === 'mystery') {          // scanning reveals what it hides
              g.scan += gain; g.flash = 0.05;
              if (g.scan >= 30) { this.revealGate(g); this.burst((g.x0 + g.x1) / 2, row.y, '#c060ff', 18, 200, 3); _sfx('flip'); this.ring((g.x0 + g.x1) / 2, row.y, '#d090ff', (g.x1 - g.x0) * 0.8, 0.45, 6); this.flash('#b060ff', 0.1, 0.2); }
              continue;
            }
            if (g.op === 'sac') { g.v = Math.max(0.15, g.v - gain * 0.0016); g.flash = 0.05; continue; }   // shooting cuts the price
            if (TIERED[g.op]) { this.chargeTier(g, gain, row); continue; }
            if (!gateNumeric(g)) { g.flash = 0.05; continue; }
            const was = gateGood(g);
            if (g.op === 'add') g.v = Math.min(g.v + gain * 0.036, g.cap);
            else g.v = Math.min(g.v + gain * (g.v < 1 ? 0.003 : 0.001), g.cap);
            g.flash = 0.08;
            if (!was && gateGood(g)) { _sfx('flip'); this.burst((g.x0 + g.x1) / 2, row.y, '#5ad8ff', 18, 200, 3); }
            alive = false;
          }
        }
      }
      if (!alive) continue;
      for (const p of this.pods) {
        if (p.hp > 0 && Math.abs(b.x - p.x) < p.r && Math.abs(b.y - p.y) < p.r) {
          p.hp -= b.dmg; p.flash = 0.06;
          if (bw.splash || b.boom) this.explode(b);
          if (p.hp <= 0) this.breakPod(p);
          alive = false; break;
        }
      }
      if (!alive) continue;
      if (boss) {
        const ddx = b.x - boss.x, ddy = b.y - boss.y;
        if (ddx * ddx + ddy * ddy < boss.def.r * boss.def.r) {
          const wp = this.weakPoint(boss);
          if (wp && (b.x - wp.x) ** 2 + (b.y - wp.y) ** 2 < wp.r * wp.r) { this.hitBoss(b.dmg * 3, true); this.burst(b.x, b.y, '#ffe080', 2, 140, 3); }
          else this.hitBoss(b.dmg);
          if (bw.splash || b.boom) this.explode(b, true);
          this.burst(b.x, b.y, WEAPONS[b.w].color, 1, 80, 2);
          continue;
        }
      }
      const c = clamp(Math.floor(b.x / 50), 0, 11);
      for (let k = Math.max(0, c - 1); k <= Math.min(11, c + 1) && alive; k++) {
        for (const e of grid[k]) {
          if (e.dead) continue;
          const ddx = b.x - e.x, ddy = b.y - e.y;
          if (ddx * ddx + ddy * ddy < e.r * e.r) {
            if (b.hits && b.hits.includes(e.id)) continue;
            this.damageEnemy(e, b.dmg, b);
            if (bw.splash || b.boom) { this.explode(b, false, e); alive = false; break; }
            if (this.perks.shrapnel) this.splash(e, b.dmg * (this.syn.frag ? 0.5 : 0.3) * this.perks.shrapnel, this.syn.frag ? 74 : 46);
            this.burst(b.x, b.y, WEAPONS[b.w].color, 1, 60, 2);
            b.pierce--;
            if (b.pierce <= 0) { alive = false; break; }
            (b.hits || (b.hits = [])).push(e.id);
          }
        }
      }
      if (alive) out.push(b);
    }
    this.bullets = out;
    if (this.enemies.some(e => e.dead)) this.enemies = this.enemies.filter(e => !e.dead);
  }

  breakPod(p) {
    p.hp = 0;
    this.burst(p.x, p.y, '#ffb020', 26, 260, 4);
    this.burst(p.x, p.y, '#ffffff', 10, 180, 3);
    this.shake = Math.min(14, this.shake + 6);
    this.freeze(0.07);
    if (p.kind === 'weapon') this.upgradeWeapon(1, true); else if (p.kind === 'squad') {
      const k = 4 + Math.round(this.L.n * 1.5);
      for (let i = 0; i < Math.min(k, 18); i++) this.flyer('join', this.sx, SQUAD_Y);
      this.N = Math.min(MAX_SQUAD, this.N + k);
      this.text(this.sx, SQUAD_Y - this.R - 30, '+' + k + ' TROOPERS', '#5ad8ff', 26, 1.4);
      _sfx('gateGood');
    } else {
      this.shield = Math.max(this.shield, 6);
      this.text(this.sx, SQUAD_Y - this.R - 30, 'SHIELD!', '#9ff', 28, 1.4);
      _sfx('upgrade');
    }
  }

  updateEnemies(dt) {
    const R = this.R;
    for (const e of this.enemies) {
      e.t += dt; e.flash = Math.max(0, e.flash - dt);
      if (e.dmgAcc) { e.dmgT = (e.dmgT || 0) - dt; if (e.dmgT <= 0) { this.dmgNumber(e.x + rand(-10, 10), e.y - e.r, e.dmgAcc); e.dmgAcc = 0; e.dmgT = 0.22; } }
      if (e.elite === 'regen' && e.hp < e.max) e.hp = Math.min(e.max, e.hp + e.max * 0.06 * dt);
      if (this.emp > 0) { e.y += this.scroll * dt; e.shootT = Math.max(e.shootT, 0.5); }   // EMP: frozen in place
      else {
        const k = e.spdK || 1;
        e.y += (this.scroll + e.def.speed * k) * dt;
        if (e.def.homing && e.y > 200 && e.y < SQUAD_Y) e.x += clamp(this.sx - e.x, -1, 1) * e.def.homing * k * dt;
        if (e.def.zigzag) e.x = clamp(e.x + Math.cos(e.t * 4.5 + e.id) * e.def.zigzag * dt, 20, W - 20);
      }
      if (e.shMax) { e.shT -= dt; e.shHit = Math.max(0, (e.shHit || 0) - dt); if (e.shT <= 0) e.sh = Math.min(e.shMax, e.sh + e.shMax * 0.4 * dt); }
      if (e.def.shoots) {
        e.shootT -= dt;
        if (e.shootT <= 0 && e.y > 30 && e.y < 560) {
          e.shootT = rand(2.2, 3.6);
          const ang = Math.atan2(SQUAD_Y - e.y, this.sx - e.x);
          this.eshots.push({ x: e.x, y: e.y + 10, vx: Math.cos(ang) * 230, vy: Math.sin(ang) * 230, r: 8, loss: 1, color: '#7dff3a' });
          _sfx('spit');
        }
      }
      const ddx = e.x - this.sx, ddy = e.y - SQUAD_Y, rr = R * 0.9 + e.r * 0.6;
      if (ddx * ddx + ddy * ddy < rr * rr) {
        this.killEnemy(e, false);
        this.lose(Math.round(e.def.loss * (1 + this.L.sector * 0.45) * (e.elite ? 3 : 1)), e.x, e.y);
      } else if (e.y > H + 60) e.dead = true;
    }
    this.enemies = this.enemies.filter(e => !e.dead);
  }

  updateEShots(dt) {
    const R = this.R;
    this.eshots = this.eshots.filter(s => {
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.y > H + 30 || s.y < -60 || s.x < -30 || s.x > W + 30) return false;
      const ddx = s.x - this.sx, ddy = s.y - SQUAD_Y, rr = R * 0.85 + s.r;
      if (ddx * ddx + ddy * ddy < rr * rr) {
        this.burst(s.x, s.y, s.color, 10, 150, 3);
        this.lose(s.loss, s.x, s.y);
        return false;
      }
      return true;
    });
  }

  updateRows(dt) {
    for (const row of this.rows) {
      row.y += this.scroll * dt;
      for (const g of row.gates) g.flash = Math.max(0, g.flash - dt);
      if (row.swap && !row.used && row.y > -20) {
        row.swapT -= dt;
        if (row.swapT <= 0) {
          row.swapT = row.swap;
          const [a, b] = row.gates;
          for (const k of ['op', 'v', 'cap', 'perk']) { const t = a[k]; a[k] = b[k]; b[k] = t; }
          a.flash = b.flash = 0.12;
        }
      }
      if (!row.used && row.y >= SQUAD_Y - 6) {
        row.used = true;
        const g = row.gates[this.laneOf(row)];
        g.taken = true;
        const gx = (g.x0 + g.x1) / 2, c = GATE_COLORS[g.op] ? '#' + GATE_COLORS[g.op].map(v => v.toString(16).padStart(2, '0')).join('') : gateGood(g) ? '#5ad8ff' : '#ff4a4a';
        for (let i = 0; i < 4; i++) this.burst(g.x0 + (g.x1 - g.x0) * (i + 0.5) / 4, row.y, c, 6, 220, 4);
        this.ring(gx, row.y, c, (g.x1 - g.x0) * 0.7, 0.35, 5);
        this.takeGate(g);
        if (this.syn.siphon) this.buffs.od = Math.max(this.buffs.od || 0, 4);
      }
    }
    this.rows = this.rows.filter(r => r.y < H + 80);
  }
  // charge for the next rank: about 4s, then 6s more, of the whole squad's fire (so it stays fair at any firepower)
  tierCost(g) {
    const w = WEAPONS[this.weapon];
    const perSec = Math.min(this.shown, w.volley || MAX_FIRING) * w.shots.length * w.rate * this.rateMult * w.dmg * this.gateGain;
    return perSec * (g.tier ? 6 : 4);
  }
  chargeTier(g, gain, row) {
    g.flash = 0.05;
    if ((g.tier || 0) >= 2) return;
    g.charge = (g.charge || 0) + gain;
    const need = this.tierCost(g);
    if (g.charge < need) return;
    g.tier = (g.tier || 0) + 1; g.charge = g.tier >= 2 ? 0 : g.charge - need; g.flash = 0.25;
    const cx = (g.x0 + g.x1) / 2, c = '#' + GATE_COLORS[g.op].map(v => v.toString(16).padStart(2, '0')).join('');
    this.ring(cx, row.y, g.tier >= 2 ? '#ffe680' : c, (g.x1 - g.x0) * 0.9, 0.5, 7);
    this.burst(cx, row.y, g.tier >= 2 ? '#ffe680' : c, 20, 220, 3.5);
    this.text(cx, row.y - 44, g.tier >= 2 ? 'MAX RANK!' : 'RANK UP!', g.tier >= 2 ? '#ffe680' : c, 20, 0.9);
    _sfx(g.tier >= 2 ? 'upgrade' : 'buy');
  }
  laneOf(row, x = this.sx) { return clamp(Math.floor((x - 18) / ((W - 36) / row.gates.length)), 0, row.gates.length - 1); }
  revealGate(g) {
    Object.assign(g, g.hidden, { hidden: null, revealed: true });
    if (g.op === 'add') g.cap = Math.abs(g.v) * 0.6 + 4 + this.L.n * 0.6;
    if (g.op === 'mul') g.cap = Math.max(g.v, 1) + 0.5;
    if (g.op === 'weapon' && this.weapon >= WEAPONS.length - 1) { g.op = 'perk'; g.perk = 'heavy'; }
  }
  // lose troopers to a gate: shields don't help
  gateLoss(k) {
    const sh = this.shield; this.shield = 0;
    this.lose(k, this.sx, SQUAD_Y);
    this.shield = sh;
    this.freeze(0.06);
    _sfx('gateBad');
  }
  upgradeWeapon(k, pod = false) {
    const w0 = this.weapon;
    this.weapon = Math.min(WEAPONS.length - 1, this.weapon + k);
    if (this.weapon === w0 && !pod) { this.addPerk('heavy'); return; }
    this.text(W / 2, SQUAD_Y - 150, WEAPONS[this.weapon].name.toUpperCase() + '!', WEAPONS[this.weapon].color, 30, 1.6);
    _sfx('upgrade'); _vo('weapon');
  }
  takeGate(g) {
    const head = (s, c, size = 30) => this.text(W / 2, SQUAD_Y - 190, s, c, size, 1.6);
    switch (g.op) {
      case 'mystery': {
        this.revealGate(g);
        this.slowmo(0.7, 0.3); this.flash('#b060ff', 0.22, 0.35); this.ring(this.sx, SQUAD_Y - 20, '#d090ff', 200, 0.6, 8); _sfx('flip');
        this.text(this.sx, SQUAD_Y - this.R - 60, '? \u2192 ' + gateLabel(g), '#d090ff', 24, 1.4);
        return this.takeGate(g);
      }
      case 'perk':
        this.addPerk(g.perk);
        if (g.tier >= 1) this.addPerk(g.perk);
        if (g.tier >= 2) this.addPerk(null);
        return;
      case 'weapon':
        this.upgradeWeapon(g.tier ? 2 : 1);
        if (g.tier >= 2) this.addPerk('heavy');
        return;
      case 'sac': {
        const k = Math.ceil(this.N * g.v);
        if (k >= this.N) return this.gateLoss(k);
        this.gateLoss(k);
        if (g.reward === 'weapon2') this.upgradeWeapon(2);
        else if (g.reward === 'elite') {
          this.dmgMult *= 2.5; this.buffs.elite = (this.buffs.elite || 0) + 1;
          this.ring(this.sx, SQUAD_Y, '#ffb040', 200, 0.6, 8); this.flash('#ffb040', 0.18);
          head('ELITE SQUAD!', '#ffb040'); _sfx('upgrade');
        } else {
          this.addPerk(null); this.addPerk(null);
        }
        return;
      }
      case 'od':
        this.buffs.od = Math.max(this.buffs.od || 0, g.v * OD_TIME[g.tier || 0]); this.ring(this.sx, SQUAD_Y, '#ff70b0', 180, 0.5);
        head('OVERDRIVE!', '#ff70b0'); this.burst(this.sx, SQUAD_Y, '#ff70b0', 30, 260, 3); _sfx('upgrade');
        return;
      case 'bounty':
        this.creditMult *= BOUNTY_MULT[g.tier || 0]; this.buffs.bounty = (this.buffs.bounty || 0) + 1;
        head(`BOUNTY CONTRACT: ${BOUNTY_MULT[g.tier || 0]}× CREDITS`, '#80ff80', 24); _sfx('upgrade');
        return;
      case 'strike': {
        head('ORBITAL STRIKE!', '#ff7040', 34);
        this.shake = 18; this.freeze(0.12); _sfx('blast');
        this.slowmo(0.5, 0.4); this.flash('#ffd0a0', 0.6, 0.45);
        for (let i = 0; i < 3; i++) this.ring(W / 2, 420, '#ff9050', 360 + i * 120, 0.5 + i * 0.15, 10);
        for (let x = 30; x < W; x += 60) this.burst(x, rand(150, 700), '#ff7040', 10, 260, 5);
        for (const e of this.enemies) if (e.y > -20) this.killEnemy(e, true);
        this.enemies = this.enemies.filter(e => !e.dead);
        this.eshots = [];
        if (this.boss && !this.boss.dead && this.boss.y > 0) this.hitBoss(this.boss.max * STRIKE_BOSS[g.tier || 0] / this.bossMult);
        if (g.tier) this.shield = Math.max(this.shield, STRIKE_SHIELD[g.tier]);
        return;
      }
    }
    const before = this.N;
    const half = this.mod && this.mod.id === 'elite' && g.op === 'add' && g.v > 0;
    this.N = clamp(half ? before + Math.ceil(g.v / 2) : gateApply(g, this.N), 0, MAX_SQUAD);
    const d = this.N - before;
    if (d >= 0) {
      this.text(this.sx, SQUAD_Y - this.R - 30, (d > 0 ? '+' : '') + d, '#5ad8ff', 30, 1.2);
      this.burst(this.sx, SQUAD_Y, '#5ad8ff', 24, 240, 3);
      for (let i = 0; i < Math.min(d, 18); i++) this.flyer('join', this.sx, SQUAD_Y);
      this.ring(this.sx, SQUAD_Y - 10, '#5ad8ff', this.R + 70, 0.4);
      if (g.op === 'mul' && d >= 20) { this.flash('#5ad8ff', 0.15, 0.25); this.shake = Math.min(10, this.shake + 5); }
      _sfx('gateGood');
    } else {
      this.N = before;               // lose() handles the subtraction and effects
      this.gateLoss(-d);
    }
  }

  updatePods(dt) {
    for (const p of this.pods) { p.y += this.scroll * dt; p.flash = Math.max(0, p.flash - dt); }
    this.pods = this.pods.filter(p => p.hp > 0 && p.y < H + 80);
  }

  // ------------------------------------------------------------ boss
  // where the boss's weak point is right now (null when it is closed)
  weakPoint(b) {
    const w = b.def.weak;
    if (!w || b.dead) return null;
    const by = b.y + Math.sin(b.t * 2) * 4;
    if (w.kind === 'sac') return (b.t % 5) < 2.2 ? { x: b.x + w.x, y: by + w.y, r: w.r } : null;   // opens 2.2 s out of 5
    if (w.kind === 'vents') { const s = Math.floor(b.t / 3) % 2 ? 1 : -1; return { x: b.x + s * w.x, y: by + w.y, r: w.r }; }
    // eye: open 2.6 s, shut 1.4 s (shuts sooner in later phases)
    const cyc = 4 - b.phase * 0.4;
    return (b.t % cyc) < cyc - 1.4 ? { x: b.x + w.x, y: by + w.y, r: w.r } : null;
  }

  hitBoss(dmg, crit = false) {
    const b = this.boss;
    dmg *= this.bossMult;
    b.hp -= dmg; b.flash = 0.05;
    if (crit) b.critAcc = (b.critAcc || 0) + dmg; else b.dmgAcc = (b.dmgAcc || 0) + dmg;
    if (b.hp <= 0 && !b.dead) {
      b.dead = true; b.deadT = 0;
      this.freeze(0.25); this.shake = 18;
      this.slowmo(1.6, 0.25); this.flash('#ffffff', 0.7, 0.5); this.ring(b.x, b.y, b.def.color, 420, 0.9, 12);
      this.credits += b.def.credit; this.kills++;
      _sfx('bossDie'); this.voQ.push({ n: 'bossdown', t: 0.9, prio: 2 });
      this.enemies.forEach(e => this.killEnemy(e, true));
      this.enemies = [];
      this.eshots = [];
      this.strikes = [];
    }
  }

  bossShot(x, y, ang, spd, r, loss, color) {
    this.eshots.push({ x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, r, loss, color });
  }

  updateBoss(dt) {
    const b = this.boss;
    if (!b) return;
    b.t += dt; b.flash = Math.max(0, b.flash - dt);
    if (b.dead) {
      b.deadT += dt;
      if (Math.random() < dt * 14) {
        const x = b.x + rand(-120, 120), y = b.y + rand(-100, 100);
        this.burst(x, y, b.def.color, 16, 260, 5); this.burst(x, y, '#fff', 6, 200, 3);
        this.shake = Math.min(16, this.shake + 3);
        _sfx('boom');
      }
      if (b.deadT > 2.4 && this.state === 'play') {
        this.burst(b.x, b.y, b.def.color, 80, 420, 6);
        this.flash(b.def.color, 0.45, 0.5); this.ring(b.x, b.y, '#fff', 520, 0.7, 14); this.ring(b.x, b.y, b.def.color, 380, 0.9, 10);
        if (this.endless) { this.boss = null; this.bossKills++; this.appendChunk(); } else this.win();
      }
      return;
    }
    if (this.state !== 'play') return;
    b.y += (b.ty - b.y) * Math.min(1, dt * 1.2);
    b.x = W / 2 + Math.sin(b.t * 0.55) * 110;
    if (b.y < b.ty - 20) return;
    const p2 = b.hp < b.max * 0.5;
    const aim = (x, y) => Math.atan2(SQUAD_Y - y, this.sx - x);
    const kind = b.kind;
    // three-phase bosses: announce each phase change
    if (b.def.weak) {
      const ph = b.hp < b.max / 3 ? 2 : b.hp < b.max * 2 / 3 ? 1 : 0;
      if (ph > b.phase) {
        b.phase = ph; this.shake = 16; this.freeze(0.12);
        this.text(W / 2, 470, 'PHASE ' + (ph + 1), b.def.color, 44, 1.6);
        this.burst(b.x, b.y, b.def.color, 40, 360, 5);
        _sfx('roar');
      }
    }
    const P = b.phase;
    b.a1 -= dt; b.a2 -= dt; b.a3 -= dt; b.a4 -= dt;
    if (kind === 'queen') {
      if (b.a1 <= 0) {
        b.a1 = p2 ? 1.2 : 1.7;
        const a = aim(b.x, b.y + 90);
        for (let k = -2; k <= 2; k++) this.bossShot(b.x, b.y + 90, a + k * 0.2, 220, 10, 2, '#ff2f78');
        _sfx('spit');
      }
      if (b.a2 <= 0) {
        b.a2 = p2 ? 2.4 : 3.4;
        const n = p2 ? 8 : 6;
        for (let k = 0; k < n; k++) this.addEnemy('skitter', b.x + rand(-140, 140), b.y + rand(40, 120));
        _sfx('roar');
      }
    } else if (kind === 'colossus') {
      if (b.a1 <= 0) {
        b.a1 = p2 ? 0.9 : 1.3;
        for (const s of [-1, 1]) {
          const x = b.x + s * 92, y = b.y + 150;
          this.bossShot(x, y, aim(x, y), 300, 12, 3, '#ff8a1c');
        }
        _sfx('cannon');
      }
      if (b.a2 <= 0) { b.a2 = p2 ? 4 : 5.5; this.strikes.push({ x: this.sx, w: 150, t: 0, warn: 1.2, color: '#ff8a1c', frac: 0.3 }); _sfx('warn'); }
      if (p2 && b.a3 <= 0) { b.a3 = 5; for (let k = 0; k < 4; k++) this.addEnemy('crawler', 70 + k * 133, b.y + 40); }
    } else if (kind === 'matriarch') {
      if (b.a1 <= 0) {               // ice shard fan
        b.a1 = [1.6, 1.3, 1.0][P];
        const a = aim(b.x, b.y + 80);
        for (let k = -3; k <= 3; k++) this.bossShot(b.x, b.y + 80, a + k * 0.14, 240, 10, 2, '#bff4ff');
        _sfx('spit');
      }
      if (b.a2 <= 0) { b.a2 = [4, 3.5, 3][P]; for (let k = 0; k < 5 + P * 2; k++) this.addEnemy('dart', b.x + rand(-150, 150), b.y + rand(30, 110)); _sfx('roar'); }
      if (P >= 1 && b.a3 <= 0) {
        b.a3 = P === 1 ? 4.5 : 3.5;
        this.strikes.push({ x: this.sx, w: 130, t: 0, warn: 1.2, color: '#7fe0ff', frac: 0.25 });
        if (P === 2) this.strikes.push({ x: clamp(W - this.sx, 70, W - 70), w: 130, t: 0, warn: 1.2, color: '#7fe0ff', frac: 0.25 });
        _sfx('warn');
      }
      if (P === 2 && b.a4 <= 0) { b.a4 = 6; this.spawn({ type: 'burrow', count: 4 }); }
    } else if (kind === 'titan') {
      if (b.a1 <= 0) {               // shoulder cannons
        b.a1 = [1.1, 0.9, 0.7][P];
        for (const s of [-1, 1]) { const x = b.x + s * 92, y = b.y + 140; this.bossShot(x, y, aim(x, y), 320, 12, 3, '#ff5a1a'); }
        _sfx('cannon');
      }
      if (b.a2 <= 0) {               // flame wall with one gap to slip through
        b.a2 = [5, 4, 3.2][P];
        const gap = rand(90, W - 90), gw = 70 + this.R * 0.9;
        for (let x = 20; x < W - 10; x += 34) if (Math.abs(x - gap) > gw) this.bossShot(x, b.y + 120, Math.PI / 2, 170, 11, 2, '#ff8a1a');
        _sfx('blast');
      }
      if (P >= 1 && b.a3 <= 0) { b.a3 = 7; for (let k = 0; k < 2; k++) this.addEnemy('shellback', 140 + k * 260, b.y + 60); _sfx('roar'); }
      if (P === 2 && b.a4 <= 0) { b.a4 = 4; this.strikes.push({ x: this.sx, w: 150, t: 0, warn: 1.1, color: '#ff5a1a', frac: 0.3 }); _sfx('warn'); }
    } else if (kind === 'devourer') {
      if (b.a1 <= 0) {               // rotating spiral arms
        b.a1 = 0.16;
        b.spin += [0.33, 0.3, 0.27][P];
        const arms = P + 1;
        for (let k = 0; k < arms; k++) this.bossShot(b.x, b.y + 20, b.spin + k * Math.PI * 2 / arms, 175, 10, 1, '#40ffb0');
        if (P === 2) this.bossShot(b.x, b.y + 20, -b.spin * 1.3, 150, 9, 1, '#a0ffe0');
      }
      if (b.a2 <= 0) { b.a2 = 8; for (let k = 0; k < 2; k++) this.addEnemy('brute', 130 + k * 280, b.y + 60); _sfx('roar'); }
      if (P >= 1 && b.a3 <= 0) { b.a3 = 6; for (let k = 0; k < 3; k++) this.addEnemy('broodsac', 110 + k * 160, b.y + 50); }
      if (P === 2 && b.a4 <= 0) {
        b.a4 = 4;
        this.strikes.push({ x: this.sx, w: 140, t: 0, warn: 1.1, color: '#40ffb0', frac: 0.25 });
        this.strikes.push({ x: clamp(this.sx + (this.sx < W / 2 ? 190 : -190), 70, W - 70), w: 140, t: 0, warn: 1.1, color: '#40ffb0', frac: 0.25 });
        _sfx('warn');
      }
    } else {
      if (b.a1 <= 0) {
        b.a1 = p2 ? 1.25 : 1.75;
        const n = p2 ? 18 : 14, off = b.t * 0.7;
        for (let k = 0; k < n; k++) this.bossShot(b.x, b.y, off + k / n * Math.PI * 2, 190, 10, 2, '#c060ff');
        _sfx('spit');
      }
      if (b.a2 <= 0) {
        b.a2 = p2 ? 3.6 : 5;
        this.strikes.push({ x: this.sx, w: 140, t: 0, warn: 1.1, color: '#d040ff', frac: 0.25 });
        if (p2) this.strikes.push({ x: clamp(this.sx + (this.sx < W / 2 ? 190 : -190), 70, W - 70), w: 140, t: 0, warn: 1.1, color: '#d040ff', frac: 0.25 });
        _sfx('warn');
      }
      if (b.a3 <= 0) {
        b.a3 = p2 ? 6 : 8;
        for (let k = 0; k < 2; k++) this.addEnemy('brute', 130 + k * 280, b.y + 60);
        for (let k = 0; k < 6; k++) this.addEnemy('skitter', rand(60, W - 60), b.y + rand(20, 80));
        _sfx('roar');
      }
    }
  }

  updateStrikes(dt) {
    this.strikes = this.strikes.filter(s => {
      s.t += dt;
      if (!s.fired && s.t >= s.warn) {
        s.fired = true;
        this.shake = Math.min(18, this.shake + 10);
        _sfx('blast');
        for (let y = 0; y < H; y += 60) this.burst(s.x + rand(-s.w / 3, s.w / 3), y, s.color, 3, 160, 4);
        if (Math.abs(this.sx - s.x) < s.w / 2 + this.R * 0.4) this.lose(Math.max(1, Math.ceil(this.N * s.frac)), this.sx, SQUAD_Y);
      }
      return s.t < s.warn + 0.35;
    });
  }

  dmgNumber(x, y, v, crit = false) {
    if (this.opt.dmgNumbers === false) return;
    const s = (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(Math.round(v))) + (crit ? '!' : '');
    this.texts.push({ x, y, s, color: crit ? '#ff9a30' : '#ffe680', size: crit ? 24 : v > 200 ? 20 : 15, t: 0, life: crit ? 0.7 : 0.55, dmg: true });
  }
  updateHints() {
    const h = this.hints;
    if (!h) return;
    if (this.time > 0.6) this.showHint('steer', 'DRAG LEFT / RIGHT TO STEER');
    const row = this.rows.find(r => !r.used && r.y > 40);
    if (row && this.time > 4) this.showHint('gate', 'SHOOT A GATE TO CHARGE IT \u2014 THEN WALK THROUGH');
    if (this.pods.some(p => p.y > 40)) this.showHint('pod', 'BREAK THE POD FOR A BETTER WEAPON');
    if (row && row.gates.some(g => g.op === 'mystery')) this.showHint('mystery', 'SHOOT THE ? GATE TO SCAN WHAT IT HIDES');
    if (row && row.y > 80 && row.gates.some(g => TIERED[g.op])) this.showHint('rank', 'SHOOT A POWER GATE TO RANK IT UP');
    if (this.abCharge >= 1 && this.time > 8) this.showHint('ability', 'ABILITY READY! TAP THE BUTTON (OR SPACE)');
    if (this.enemies.some(e => e.kind === 'spitter' && e.y > 60)) this.showHint('spit', 'DODGE THE GREEN SPIT');
  }
  updateFlyers(dt) {
    for (const f of this.flyers) {
      f.t += dt;
      if (f.mode === 'lost') { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 900 * dt; f.rot += f.vr * dt; }
    }
    this.flyers = this.flyers.filter(f => f.t < f.life);
  }
  updateFx(dt) {
    const b = this.boss;
    if (b && (b.dmgAcc || b.critAcc)) {
      b.dmgT = (b.dmgT || 0) - dt;
      if (b.dmgT <= 0) {
        if (b.dmgAcc) this.dmgNumber(b.x + rand(-60, 60), b.y + rand(-20, 40), b.dmgAcc);
        const wp = b.critAcc && this.weakPoint(b);
        if (b.critAcc) { this.dmgNumber((wp ? wp.x : b.x) + rand(-15, 15), (wp ? wp.y : b.y) - 30, b.critAcc, true); }
        b.dmgAcc = b.critAcc = 0; b.dmgT = 0.18;
      }
    }
    for (const p of this.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - 3 * dt; p.vy *= 1 - 3 * dt; p.life -= dt; }
    this.parts = this.parts.filter(p => p.life > 0);
    for (const t of this.texts) { t.t += dt; t.y -= 40 * dt; }
    this.texts = this.texts.filter(t => t.t < t.life);
    for (const d of this.decals) { d.y += this.scroll * dt; d.life -= dt; }
    this.decals = this.decals.filter(d => d.life > 0 && d.y < H + 40);
    for (const a of this.arcs) a.t -= dt;
    for (const r of this.rings) r.t -= dt;
    this.rings = this.rings.filter(r => r.t > 0);
    this.arcs = this.arcs.filter(a => a.t > 0);
  }

  // A simple steering policy, used by the headless balance sim and the attract-mode demo.
  botTarget(skill = 1) {
    const row = this.rows.find(r => !r.used && r.y > 0);
    if (row && row.y > SQUAD_Y - 420) {
      if (row.y > SQUAD_Y - 120 || row.botPick === undefined) {
        // rough worth of each gate in troopers
        const N = this.N, wmax = this.weapon >= WEAPONS.length - 1;
        const worth = g => {
          if (TIERED[g.op] && g.tier) return worthBase(g) * (1 + 0.15 * g.tier);
          return worthBase(g);
        };
        const worthBase = g => {
          switch (g.op) {
            case 'perk': return N * 1.25 + 4;
            case 'weapon': return wmax ? N * 1.2 : N * 1.4 + 5;
            case 'mystery': return N * 1.15 + 3;
            case 'sac': return (N - Math.ceil(N * g.v)) * (g.reward === 'elite' ? 2.3 : 1.8);
            case 'od': return N * 1.2 + 3;
            case 'strike': return N * 1.1 + this.enemies.length * 0.5;
            case 'bounty': return N * 1.02;
          }
          return gateApply(g, N);
        };
        const vals = row.gates.map(worth);
        const best = vals.indexOf(Math.max(...vals));
        if (row.botPick === undefined) row.botPick = Math.random() < skill ? best : Math.floor(Math.random() * vals.length);
        else if (row.botPick !== best && Math.random() < skill * 0.02) row.botPick = best;
      }
      return (row.gates[row.botPick].x0 + row.gates[row.botPick].x1) / 2;
    }
    const st = this.strikes.find(s => !s.fired);
    if (st) return st.x < W / 2 ? st.x + 200 : st.x - 200;
    let best = null, bd = 1e9;
    for (const e of this.enemies) { const d = SQUAD_Y - e.y; if (d > 0 && d < bd) { bd = d; best = e; } }
    return best ? best.x : W / 2;
  }

  // ------------------------------------------------------------ drawing
  draw(ctx, A) {
    ctx.save();
    if (this.shake > 0 && this.opt.shake !== false) ctx.translate(rand(-1, 1) * this.shake * 0.5, rand(-1, 1) * this.shake * 0.5);
    this.drawGround(ctx, A);
    for (const d of this.decals) {
      ctx.globalAlpha = Math.min(1, d.life / 2) * 0.55;
      ctx.drawImage(A.glow(d.color), d.x - d.size, d.y - d.size * 0.8, d.size * 2, d.size * 1.6);
    }
    ctx.globalAlpha = 1;
    for (const s of this.strikes) this.drawStrike(ctx, s);
    for (const u of this.burrows) {
      if (u.t < 0) continue;
      const k = u.t / u.warn;
      ctx.strokeStyle = `rgba(200,150,90,${0.3 + 0.5 * k})`; ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) { const rr = ((u.t * 40 + i * 10) % 30) + 6; ctx.beginPath(); ctx.ellipse(u.x, u.y, rr, rr * 0.55, 0, 0, Math.PI * 2); ctx.stroke(); }
      ctx.fillStyle = `rgba(60,40,20,${0.5 * k})`; ctx.beginPath(); ctx.ellipse(u.x, u.y, 16 * k + 4, 9 * k + 2, 0, 0, Math.PI * 2); ctx.fill();
    }
    for (const row of this.rows) this.drawRow(ctx, A, row);
    for (const p of this.pods) this.drawPod(ctx, A, p);
    if (this.boss) this.drawBoss(ctx, A);
    for (const g of this.grenades) {         // frag barrage target markers
      const k = Math.max(0, Math.min(1, g.t / 0.4));
      ctx.strokeStyle = `rgba(255,154,64,${0.9 - k * 0.5})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(g.x, g.y, 20 + k * 60, (20 + k * 60) * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (this.overT > 0) {                    // overcharge aura around the squad
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, this.overT) * (0.35 + 0.15 * Math.sin(this.anim * 14));
      ctx.drawImage(A.glow('#ff6a3a'), this.sx - this.R - 50, SQUAD_Y - this.R - 60, this.R * 2 + 100, this.R * 2 + 90);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    for (const e of this.enemies) {
      const f = Math.floor(e.t * (e.def.speed > 80 ? 10 : 5)) % e.def.frames;
      const key = e.def.sprite + '_' + f, s = e.def.size * (e.sc || 1);
      if (e.elite) {
        const T = ELITE_TRAITS[e.elite];
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.45 + 0.2 * Math.sin(this.anim * 6 + e.id);
        ctx.drawImage(A.glow(T.color), e.x - s * 0.85, e.y - s * 0.85, s * 1.7, s * 1.7);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
      ctx.drawImage(A.img[key], e.x - s / 2, e.y - s / 2, s, s);
      if (e.flash > 0) { ctx.globalAlpha = 0.6; ctx.drawImage(A.flash[key], e.x - s / 2, e.y - s / 2, s, s); ctx.globalAlpha = 1; }
      if (this.emp > 0) { ctx.globalAlpha = 0.25 + 0.2 * Math.sin(this.anim * 30 + e.id); ctx.drawImage(A.flash[key], e.x - s / 2, e.y - s / 2, s, s); ctx.globalAlpha = 1; }
      if (e.elite) {
        const T = ELITE_TRAITS[e.elite];
        this.drawBar(ctx, e.x - 26, e.y - s / 2 - 4, 52, 5, e.hp / e.max, T.color);
        ctx.font = "900 11px Bahnschrift, 'Segoe UI', Arial, sans-serif"; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText('ELITE ' + T.name, e.x, e.y - s / 2 - 14);
        ctx.fillStyle = T.color; ctx.fillText('ELITE ' + T.name, e.x, e.y - s / 2 - 14);
      } else if (e.max > 30 && e.hp < e.max) this.drawBar(ctx, e.x - 18, e.y - s / 2 - 2, 36, 4, e.hp / e.max, '#ff5050');
      if (e.sh > 0) {
        const k = e.sh / e.shMax;
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.25 + 0.35 * k + (e.shHit > 0 ? 0.3 : 0);
        ctx.strokeStyle = '#7fd4ff'; ctx.lineWidth = 2 + 2 * k; ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 10, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
        ctx.globalAlpha = 0.12 + 0.12 * k; ctx.drawImage(A.glow('#4ab0ff'), e.x - e.r - 14, e.y - e.r - 14, e.r * 2 + 28, e.r * 2 + 28);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
    }
    if (this.state !== 'lost') { this.drawSquad(ctx, A); this.drawDrones(ctx, A); }
    this.drawFlyers(ctx, A);
    ctx.globalCompositeOperation = 'lighter';
    if (this.muzzleT > 0) {
      const w = WEAPONS[this.weapon], g = A.glow(w.color), k = this.muzzleT / 0.05, ms = (6 + w.size * 1.4) * (0.7 + k * 0.4);
      ctx.globalAlpha = 0.5 * k * Math.min(1, 10 / this.muzzle.length * 2);
      for (let i = 0; i < this.muzzle.length; i += 2) ctx.drawImage(g, this.muzzle[i] - ms / 2, this.muzzle[i + 1] - ms * 0.7, ms, ms);
      ctx.globalAlpha = 1;
    }
    for (const b of this.bullets) {
      const w = WEAPONS[b.w], s = w.size * (1 + Math.min(1.2, Math.log10(1 + b.dmg) * 0.6));
      const g = A.glow(w.color);
      if (w.flame) {
        const k = Math.min(1, b.age * w.speed / w.range), fs = s * (0.6 + k * 1.8);
        ctx.globalAlpha = 0.75 * (1 - k * 0.8); ctx.drawImage(A.glow(k < 0.35 ? '#ffd27a' : w.color), b.x - fs, b.y - fs, fs * 2, fs * 2); ctx.globalAlpha = 1;
        continue;
      }
      if (w.rocket) {
        ctx.drawImage(A.glow('#ffb040'), b.x - s, b.y, s * 2, s * 3.2);
        ctx.drawImage(g, b.x - s * 0.9, b.y - s * 1.6, s * 1.8, s * 2.6);
        continue;
      }
      if (w.long) ctx.drawImage(g, b.x - s, b.y - s * 3, s * 2, s * 6);
      else ctx.drawImage(g, b.x - s * 1.3, b.y - s * 2, s * 2.6, s * 4);
    }
    for (const s of this.eshots) {
      const g = A.glow(s.color);
      ctx.drawImage(g, s.x - s.r * 2.2, s.y - s.r * 2.2, s.r * 4.4, s.r * 4.4);
    }
    for (const r of this.rings) {
      const k = 1 - r.t / r.life, e = 1 - (1 - k) * (1 - k);
      ctx.globalAlpha = (1 - k) * 0.85; ctx.strokeStyle = r.color; ctx.lineWidth = r.w * (1 - k) + 1;
      ctx.beginPath(); ctx.ellipse(r.x, r.y, 8 + r.max * e, (8 + r.max * e) * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#bfe0ff'; ctx.lineWidth = 2;
    for (const a of this.arcs) {
      ctx.beginPath(); ctx.moveTo(a.x1, a.y1);
      for (let k = 1; k < 5; k++) {
        const t = k / 5;
        ctx.lineTo(a.x1 + (a.x2 - a.x1) * t + rand(-8, 8), a.y1 + (a.y2 - a.y1) * t + rand(-8, 8));
      }
      ctx.lineTo(a.x2, a.y2); ctx.stroke();
    }
    for (const p of this.parts) {
      const k = p.life / p.max;
      ctx.globalAlpha = k;
      const s = p.size * (p.glow ? 3 : 1);
      ctx.drawImage(A.glow(p.color), p.x - s, p.y - s, s * 2, s * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    for (const s of this.eshots) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 0.45, 0, Math.PI * 2); ctx.fill();
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const t of this.texts) {
      const k = t.t / t.life;
      ctx.globalAlpha = 1 - k * k;
      ctx.font = `900 ${t.size * (k < 0.1 ? 0.6 + k * 4 : 1)}px Bahnschrift, 'Segoe UI', Arial, sans-serif`;
      ctx.lineWidth = t.dmg ? 3 : 5; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(t.s, t.x, t.y); ctx.fillStyle = t.color; ctx.fillText(t.s, t.x, t.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    this.drawOverlays(ctx, A);
    if (this.hint) this.drawHint(ctx);
  }

  // screen-space effects: danger vignette when the squad is nearly gone, full-screen flashes, slow-motion tint
  drawOverlays(ctx, A) {
    const calm = this.opt.shake === false;   // 'screen shake' off also tones down flashes
    if (this.state === 'play' && this.N > 0 && this.N <= Math.max(3, Math.min(12, this.peak * 0.15)) && this.peak > 6) {
      const a = (0.28 + 0.14 * Math.sin(this.anim * 7)) * (calm ? 0.5 : 1);
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, H * 0.72);
      g.addColorStop(0, 'rgba(255,0,30,0)'); g.addColorStop(1, `rgba(255,0,30,${a})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (this.slow > 0) {
      ctx.globalAlpha = Math.min(1, this.slow * 3) * 0.12; ctx.fillStyle = '#4060ff'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
    }
    const f = this.flashFx;
    if (f) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = f.a * (f.t / f.max) * (calm ? 0.35 : 1); ctx.fillStyle = f.color; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
  }

  drawHint(ctx) {
    const h = this.hint, k = Math.min(1, (h.max - h.t) / 0.25, h.t / 0.4);
    const y = 640 + Math.sin(this.anim * 3) * 3;
    ctx.globalAlpha = k * 0.9; ctx.fillStyle = 'rgba(6,16,30,0.85)'; ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = 2;
    ctx.font = "800 19px Bahnschrift, 'Segoe UI', Arial, sans-serif";
    const tw = ctx.measureText(h.msg).width + 40;
    ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2, y - 20, tw, 40, 20); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = k; ctx.fillStyle = '#ffe9a0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(h.msg, W / 2, y + 1);
    ctx.globalAlpha = 1;
  }

  drawDrones(ctx, A) {
    if (!this.perks.drones) return;
    for (const side of [-1, 1]) {
      const p = this.dronePos(side);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.6; ctx.drawImage(A.glow('#24dcff'), p.x - 18, p.y - 18, 36, 36);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#1c2a3a'; ctx.strokeStyle = '#7fe8ff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 11, 7, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      for (const r2 of [-1, 1]) { ctx.fillStyle = 'rgba(160,230,255,0.5)'; ctx.fillRect(p.x + r2 * 14 - 6, p.y - 9 + Math.sin(this.anim * 40) , 12, 2); }
      ctx.fillStyle = '#9ff'; ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawFlyers(ctx, A) {
    for (const f of this.flyers) {
      const k = f.t / f.life;
      if (f.mode === 'join') {
        const e = 1 - (1 - k) * (1 - k), x = f.x + (this.sx - f.x) * e, y = f.y + (SQUAD_Y - f.y) * e - Math.sin(k * Math.PI) * 40;
        ctx.globalAlpha = 0.4 + 0.6 * k; ctx.drawImage(A.img.trooper_0, x - 15, y - 25, 30, 30);
      } else {
        ctx.save(); ctx.globalAlpha = 1 - k; ctx.translate(f.x, f.y); ctx.rotate(f.rot);
        ctx.drawImage(A.img.trooper_0, -16, -16, 32, 32);
        ctx.globalAlpha = (1 - k) * 0.7; ctx.drawImage(A.flash.trooper_0, -16, -16, 32, 32); ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  drawGround(ctx, A) {
    const img = A.img[this.sector.bg];
    const sc = W / img.width, th = img.height * sc;
    const off = this.dist % th;
    for (let y = off - th; y < H; y += th) ctx.drawImage(img, 0, y, W, th + 1);
    ctx.fillStyle = this.sector.tint; ctx.fillRect(0, 0, W, H);
    const g = ctx.createLinearGradient(0, 0, 0, 200);
    g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, 200);
  }

  drawBar(ctx, x, y, w, h, f, color) {
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = color; ctx.fillRect(x, y, w * clamp(f, 0, 1), h);
  }

  drawRow(ctx, A, row) {
    const lane = this.laneOf(row);
    for (const g of row.gates) {
      const good = gateGood(g), num = gateNumeric(g), perk = !num;
      const col = !num ? GATE_COLORS[g.op] : good ? [40, 170, 255] : [255, 50, 70];
      const a = row.used ? (g.taken ? 0.15 : 0.08) : 0.3 + (g.flash > 0 ? 0.25 : 0);
      const x = g.x0 + 14, w = g.x1 - g.x0 - 28, y = row.y - 26;
      const grd = ctx.createLinearGradient(0, y, 0, y + 52);
      grd.addColorStop(0, `rgba(${col},${a * 0.6})`); grd.addColorStop(0.5, `rgba(${col},${a})`); grd.addColorStop(1, `rgba(${col},${a * 0.6})`);
      ctx.fillStyle = grd; ctx.fillRect(x, y, w, 52);
      ctx.strokeStyle = `rgba(${col},${row.used ? 0.25 : 0.95})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.moveTo(x, y + 52); ctx.lineTo(x + w, y + 52); ctx.stroke();
      for (let k = 0; k < 4; k++) {          // scan lines
        const yy = y + ((this.anim * 30 + k * 13) % 52);
        ctx.fillStyle = `rgba(${col},${row.used ? 0.05 : 0.18})`; ctx.fillRect(x, yy, w, 2);
      }
      const aimed = !row.used && row.y > SQUAD_Y - 380 && g === row.gates[lane];
      const F = "Bahnschrift, 'Segoe UI', Arial, sans-serif", cx = x + w / 2;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const fit = (str, wt, size) => { ctx.font = `${wt} ${size}px ${F}`; const m = ctx.measureText(str).width; if (m > w - 6) ctx.font = `${wt} ${Math.floor(size * (w - 6) / m)}px ${F}`; };
      if (aimed) {
        ctx.strokeStyle = good ? '#bfeaff' : '#ffb0b0'; ctx.lineWidth = 3; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(this.anim * 10);
        ctx.strokeRect(x - 3, y - 3, w + 6, 58); ctx.globalAlpha = 1;
        if (num || g.op === 'sac') {
          const res = clamp(gateApply(g, this.N), 0, MAX_SQUAD);
          ctx.font = `800 18px ${F}`; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; const ps = '\u2192 ' + res;
          ctx.strokeText(ps, cx, row.y + 42); ctx.fillStyle = res >= this.N ? '#9ff0ff' : '#ff9090'; ctx.fillText(ps, cx, row.y + 42);
        }
      }
      if (!row.used) {
        ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        let s = gateLabel(g);
        if (g.op === 'weapon') {             // show the weapon it gives
          const nx = WEAPONS[Math.min(this.weapon + (g.tier ? 2 : 1), WEAPONS.length - 1)];
          s = nx.name.toUpperCase();
          const ic = A.img['icon_' + nx.id];
          if (ic) ctx.drawImage(ic, x + 2, row.y - 20, 40, 40);
        }
        if (g.op === 'mystery') ctx.font = `900 ${40 + Math.sin(this.anim * 6) * 3}px ${F}`;
        else fit(s, 900, num ? 34 : 21);
        ctx.strokeText(s, cx, row.y + 3);
        ctx.fillStyle = perk ? `rgb(${col.map(c => Math.min(255, c + 90))})` : good ? '#e6f7ff' : '#ffe0e0'; ctx.fillText(s, cx, row.y + 3);
        const tag = gateTag(g) || (g.revealed ? 'SCANNED' : null);
        if (tag) {
          fit(tag, 700, 12); ctx.lineWidth = 3; ctx.strokeText(tag, cx, row.y - 17);
          ctx.fillStyle = perk ? `rgb(${col})` : '#d0a0ff'; ctx.fillText(tag, cx, row.y - 17);
        }
        if (TIERED[g.op]) {
          const t = g.tier || 0, c = `rgb(${col})`;
          ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x + 10, y + 46, w - 20, 4);
          ctx.fillStyle = t >= 2 ? '#ffe680' : c; ctx.fillRect(x + 10, y + 46, (w - 20) * (t >= 2 ? 1 : Math.min(1, (g.charge || 0) / this.tierCost(g))), 4);
          for (let i = 0; i < 3; i++) {       // rank pips, centred under the gate
            const px = cx + (i - 1) * 13, py = y + 60, on = i <= t;
            ctx.beginPath(); ctx.moveTo(px, py - 5); ctx.lineTo(px + 5, py); ctx.lineTo(px, py + 5); ctx.lineTo(px - 5, py); ctx.closePath();
            ctx.fillStyle = on ? (t >= 2 ? '#ffe680' : c) : 'rgba(0,0,0,0.5)'; ctx.fill();
            ctx.lineWidth = 1; ctx.strokeStyle = on ? '#fff' : `rgba(${col},0.7)`; ctx.stroke();
          }
          if (t >= 2) { ctx.strokeStyle = `rgba(255,230,128,${0.5 + 0.4 * Math.sin(this.anim * 8)})`; ctx.lineWidth = 2; ctx.strokeRect(x - 1, y - 1, w + 2, 54); }
          ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        }
        if (g.op === 'mystery' && g.scan > 0) {
          ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x + 10, y + 46, w - 20, 4);
          ctx.fillStyle = '#d090ff'; ctx.fillRect(x + 10, y + 46, (w - 20) * Math.min(1, g.scan / 30), 4);
        }
        if (row.swap) {
          const k = row.swapT / row.swap;
          ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x + 10, y + 46, w - 20, 4);
          ctx.fillStyle = k < 0.25 ? '#ff6070' : '#ffe080'; ctx.fillRect(x + 10, y + 46, (w - 20) * k, 4);
          ctx.font = `900 16px ${F}`; ctx.fillStyle = '#ffe080'; ctx.fillText('\u21C4', x + 14, y + 12);
        }
      }
      for (const px of [g.x0 + 8, g.x1 - 8]) {
        ctx.drawImage(A.img.pylon, px - 18, row.y - 58, 36, 54);
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(A.glow(perk ? '#' + col.map(c => c.toString(16).padStart(2, '0')).join('') : good ? '#2aa8ff' : '#ff3040'), px - 16, row.y - 64, 32, 32);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  drawPod(ctx, A, p) {
    const s = 82;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5 + Math.sin(this.anim * 6) * 0.2;
    const c = p.kind === 'weapon' ? (WEAPONS[Math.min(this.weapon + 1, WEAPONS.length - 1)].color) : p.kind === 'squad' ? '#5ad8ff' : '#9ff';
    ctx.drawImage(A.glow(c), p.x - 60, p.y - 60, 120, 120);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(A.img.pod, p.x - s / 2, p.y - s / 2, s, s);
    if (p.flash > 0) { ctx.globalAlpha = 0.4; ctx.drawImage(A.flash.pod, p.x - s / 2, p.y - s / 2, s, s); ctx.globalAlpha = 1; }
    if (p.kind === 'weapon') {
      const nxt = WEAPONS[Math.min(this.weapon + 1, WEAPONS.length - 1)];
      ctx.drawImage(A.img['icon_' + nxt.id], p.x - 30, p.y - 72, 60, 60);
    } else {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = "900 20px Bahnschrift, 'Segoe UI', Arial, sans-serif";
      ctx.lineWidth = 4; ctx.strokeStyle = '#000';
      const s2 = p.kind === 'squad' ? '+SQUAD' : 'SHIELD';
      ctx.strokeText(s2, p.x, p.y - 50); ctx.fillStyle = c; ctx.fillText(s2, p.x, p.y - 50);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = "900 18px Bahnschrift, 'Segoe UI', Arial, sans-serif";
    ctx.lineWidth = 4; ctx.strokeStyle = '#000';
    const hp = String(Math.ceil(p.hp));
    ctx.strokeText(hp, p.x, p.y + 44); ctx.fillStyle = '#ffd060'; ctx.fillText(hp, p.x, p.y + 44);
  }

  drawBoss(ctx, A) {
    const b = this.boss;
    if (b.dead && b.deadT > 2.4) return;
    const s = b.def.size;
    const f = Math.floor(b.t * 3) % 2;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35;
    ctx.drawImage(A.glow(b.def.color), b.x - s * 0.6, b.y - s * 0.5, s * 1.2, s);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (b.dead) { ctx.globalAlpha = Math.max(0, 1 - b.deadT / 2.4); }
    const key = b.def.sprite + '_' + f;
    const by = b.y - s / 2 + Math.sin(b.t * 2) * 4;
    ctx.drawImage(A.img[key], b.x - s / 2, by, s, s);
    const wp = this.weakPoint(b);
    if (b.def.weak && !b.dead) {
      if (wp) {
        const pulse = 0.75 + 0.25 * Math.sin(this.anim * 10);
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.85 * pulse;
        ctx.drawImage(A.glow('#ffd040'), wp.x - wp.r * 1.6, wp.y - wp.r * 1.6, wp.r * 3.2, wp.r * 3.2);
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
        ctx.strokeStyle = '#fff2a0'; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.lineDashOffset = -this.anim * 30;
        ctx.beginPath(); ctx.arc(wp.x, wp.y, wp.r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(255,220,90,' + (0.25 + 0.2 * pulse) + ')'; ctx.beginPath(); ctx.arc(wp.x, wp.y, wp.r * 0.55, 0, Math.PI * 2); ctx.fill();
        ctx.font = `900 14px Bahnschrift, 'Segoe UI', Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText('\u00D73', wp.x, wp.y - wp.r - 10);
        ctx.fillStyle = '#ffe680'; ctx.fillText('\u00D73', wp.x, wp.y - wp.r - 10);
      } else if (b.def.weak.kind !== 'vents') {
        ctx.strokeStyle = 'rgba(160,220,255,0.5)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(b.x + b.def.weak.x, by + s / 2 + b.def.weak.y, b.def.weak.r * 0.8, 0, Math.PI * 2); ctx.stroke();
      }
    }
    if (b.flash > 0) { ctx.globalAlpha *= 0.09 + 0.06 * Math.sin(this.anim * 40); ctx.drawImage(A.flash[key], b.x - s / 2, by, s, s); }
    ctx.globalAlpha = 1;
  }

  drawStrike(ctx, s) {
    const k = Math.min(1, s.t / s.warn);
    if (!s.fired) {
      ctx.fillStyle = s.color; ctx.globalAlpha = 0.1 + 0.15 * Math.abs(Math.sin(s.t * 14));
      ctx.fillRect(s.x - s.w / 2, 0, s.w, H);
      ctx.globalAlpha = 0.9; ctx.strokeStyle = s.color; ctx.lineWidth = 2; ctx.setLineDash([12, 10]);
      ctx.strokeRect(s.x - s.w / 2, -5, s.w, H + 10); ctx.setLineDash([]);
      ctx.fillRect(s.x - s.w / 2 * k, 0, s.w * k, 4);
    } else {
      const f = 1 - (s.t - s.warn) / 0.35;
      ctx.globalAlpha = Math.max(0, f);
      ctx.fillStyle = '#fff'; ctx.fillRect(s.x - s.w / 4, 0, s.w / 2, H);
      ctx.fillStyle = s.color; ctx.fillRect(s.x - s.w / 2, 0, s.w, H);
    }
    ctx.globalAlpha = 1;
  }

  drawSquad(ctx, A) {
    const offs = this.formation();
    const size = 36;
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(this.sx, SQUAD_Y + 18, this.R * 0.95, this.R * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    for (const o of offs) {
      const f = Math.floor((this.anim * 8 + o.ph * 4)) % 4;
      ctx.drawImage(A.skinned ? A.skinned('trooper_' + f, this.skin) : A.img['trooper_' + f], this.sx + o.x - size / 2, SQUAD_Y + o.y - size / 2 - 10, size, size);
    }
    if (this.shield > 0) {
      const a = this.shield < 1.5 ? (Math.sin(this.anim * 20) > 0 ? 0.6 : 0.2) : 0.6;
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a;
      ctx.strokeStyle = '#7ff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(this.sx, SQUAD_Y - 4, this.R + 16, (this.R + 16) * 0.85, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = a * 0.35;
      ctx.drawImage(A.glow('#3cf'), this.sx - this.R - 30, SQUAD_Y - this.R - 30, this.R * 2 + 60, this.R * 2 + 50);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    // squad count badge
    const label = String(this.N), sc = 1 + this.pop * this.pop * 0.45;
    ctx.font = `900 ${Math.round(22 * sc)}px Bahnschrift, 'Segoe UI', Arial, sans-serif`;
    const tw = ctx.measureText(label).width + 22, by = Math.min(SQUAD_Y + this.R * 0.75 + 22, 858);
    const pc = this.pop > 0 ? (this.popUp ? '#7ff0ff' : '#ff6070') : '#24dcff';
    ctx.fillStyle = 'rgba(6,20,34,0.85)'; ctx.strokeStyle = pc; ctx.lineWidth = 2 + this.pop * 2;
    ctx.beginPath(); ctx.roundRect(this.sx - tw / 2, by - 15 * sc, tw, 30 * sc, 15 * sc); ctx.fill(); ctx.stroke();
    ctx.fillStyle = this.pop > 0.3 ? pc : '#e8fbff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, this.sx, by + 1);
  }
}

if (typeof module !== 'undefined') module.exports = { Game, gateLabel, gateGood, gateApply };
