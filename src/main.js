'use strict';
// Screens (title, map, upgrades, play, results), input, saving and the HUD.

const FONT = "Bahnschrift, 'Segoe UI', Arial, sans-serif";
const SAVE_KEY = 'swarmfall_save_v1';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let view = { s: 1, ox: 0, oy: 0, dpr: 1 };

function freshSave() {
  return { credits: 0, unlocked: 1, stars: {}, best: {}, muted: false, swarmBest: 0, swarmRuns: [], daily: { day: 0, best: 0, streak: 0, last: 0 }, squad: 'rifle', owned: ['rifle'], skin: 'standard',
    settings: { difficulty: 'normal', music: 0.8, sfx: 1, voice: true, shake: true, dmgNumbers: true }, upg: Object.fromEntries(UPGRADES.map(u => [u.id, 0])) };
}
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (s && s.upg) { const f = freshSave(); return { ...f, ...s, upg: { ...f.upg, ...s.upg }, settings: { ...f.settings, ...(s.settings || {}) } }; }
  } catch (e) { /* ignore */ }
  return freshSave();
}
let save = loadSave();
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } }

// ------------------------------------------------------------ app state
const app = {
  screen: 'loading', progress: 0, game: null, demo: null, paused: false, t: 0,
  result: null, buttons: [], keys: {}, drag: null, levelN: 1, fade: 0, toast: null,
};

function go(screen) {
  app.screen = screen; app.fade = 1; app.paused = false;
  if (screen === 'title' || screen === 'map' || screen === 'shop' || screen === 'modes' || screen === 'settings') Sfx.playMusic('menu');
}

// Swarm Mode / Daily Challenge unlock once Sector I is secured
const MODES_AT = 6;
const daySeed = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
function todaySeed() { return daySeed(new Date()); }
function yesterdaySeed() { const d = new Date(); d.setDate(d.getDate() - 1); return daySeed(d); }
// daily streak: consecutive days with at least one Daily Challenge run; +10% credits per extra day, up to +50%
function dailyStreak() {
  const D = save.daily;
  return D.last === todaySeed() || D.last === yesterdaySeed() ? D.streak || 0 : 0;
}
const streakBonus = s => Math.min(0.5, 0.1 * Math.max(0, s - 1));
function touchStreak() {
  const D = save.daily, day = todaySeed();
  if (D.last === day) return;
  D.streak = D.last === yesterdaySeed() ? (D.streak || 0) + 1 : 1; D.last = day;
  persist();
}
function shortDate(seed) { return ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][Math.floor(seed / 100) % 100 - 1] + ' ' + seed % 100; }
function startRun(mode) {
  const seed = mode === 'daily' ? todaySeed() : 1 + Math.floor(Math.random() * 1e6);
  if (mode === 'daily') touchStreak();
  const best = mode === 'daily' ? (save.daily.day === todaySeed() ? save.daily.best : 0) : save.swarmBest;
  app.game = new Game(0, save, { mode, seed, best });
  app.result = null;
  go('play');
  Sfx.playMusic('s0');
}
function restart() { if (app.game && app.game.endless) startRun(app.game.mode); else startLevel(app.levelN); }

function startLevel(n) {
  app.levelN = n;
  app.game = new Game(n, save);
  app.result = null;
  go('play');
  Sfx.playMusic('s' + app.game.L.sector);
}

function finishLevel(g) {
  if (g.endless) {
    const score = g.score;
    let best, newBest = false, earned = g.credits, bonus = 0;
    if (g.mode === 'daily') {
      const day = todaySeed();
      if (save.daily.day !== day) { save.daily.day = day; save.daily.best = 0; }
      newBest = score > save.daily.best; save.daily.best = Math.max(save.daily.best, score); best = save.daily.best;
      bonus = streakBonus(dailyStreak()); earned = Math.round(earned * (1 + bonus));
    } else {
      newBest = score > save.swarmBest; save.swarmBest = Math.max(save.swarmBest, score); best = save.swarmBest;
      save.swarmRuns = (save.swarmRuns || []).concat([{ s: score, w: g.endless.k, d: todaySeed() }]).sort((a, b) => b.s - a.s).slice(0, 5);
    }
    save.credits += earned;
    persist();
    app.result = { endless: true, mode: g.mode, score, best, newBest, earned, bonus, wave: g.endless.k, kills: g.kills, peak: g.peak, bosses: g.bossKills, t: 0 };
    return;
  }
  const won = g.state === 'won';
  const n = g.L.n;
  let stars = 0, earned = g.credits;
  if (won) {
    stars = 1 + (g.N >= g.L.stars[0] ? 1 : 0) + (g.N >= g.L.stars[1] ? 1 : 0);
    save.stars[n] = Math.max(save.stars[n] || 0, stars);
    save.best[n] = Math.max(save.best[n] || 0, g.N);
    save.unlocked = Math.max(save.unlocked, Math.min(LEVEL_COUNT, n + 1));
    if (n === LEVEL_COUNT) save.cleared = true;
  } else earned = Math.floor(g.credits * 0.5);
  save.credits += earned;
  persist();
  app.result = { won, stars, earned, N: g.N, kills: g.kills, n, t: 0, lost: g.lost, peak: g.peak };
}

// ------------------------------------------------------------ layout
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth, h = window.innerHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  const s = Math.min(w / W, h / H);
  view = { s, ox: (w - W * s) / 2, oy: (h - H * s) / 2, dpr };
}
window.addEventListener('resize', resize);
resize();

function toLogical(e) {
  return { x: (e.clientX - view.ox) / view.s, y: (e.clientY - view.oy) / view.s };
}

// ------------------------------------------------------------ input
canvas.addEventListener('pointerdown', e => {
  Sfx.init();
  const p = toLogical(e);
  canvas.setPointerCapture(e.pointerId);
  const b = hitButton(p);
  if (b) { app.pressed = b; return; }
  if (app.screen === 'play' && app.game && !app.paused && app.game.state === 'play') {
    app.drag = { id: e.pointerId, x: p.x, tx: app.game.targetX };
  } else if (app.screen === 'title') { Sfx.play('click'); go('map'); }
});
canvas.addEventListener('pointermove', e => {
  if (app.drag && app.drag.id === e.pointerId && app.game) {
    const p = toLogical(e);
    app.game.targetX = clamp(app.drag.tx + (p.x - app.drag.x) * 1.25, 0, W);
  }
});
const endPointer = e => {
  const p = toLogical(e);
  if (app.pressed) {
    const b = hitButton(p);
    // buttons are rebuilt every frame, so match the press and release by label and position, not identity
    if (b && b.label === app.pressed.label && Math.abs(b.y - app.pressed.y) < 12 && b.on) { Sfx.play(b.sound || 'click'); b.on(); }
    app.pressed = null;
  }
  if (app.drag && app.drag.id === e.pointerId) app.drag = null;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

window.addEventListener('keydown', e => {
  Sfx.init();
  app.keys[e.key] = true;
  if ((e.key === 'Escape' || e.key === 'p' || e.key === 'P') && app.screen === 'play' && app.game && app.game.state === 'play') app.paused = !app.paused;
  if ((e.key === 'Enter' || e.key === ' ') && app.screen === 'title') go('map');
  if (e.key === 'm' || e.key === 'M') toggleMute();
  if ((e.key === ' ' || e.key === 'e' || e.key === 'E') && app.screen === 'play' && app.game && !app.paused) app.game.useAbility();
  const g = app.game;
  if (app.screen === 'play' && g && g.choice && !app.paused && g.choice.t > 0.35 && '123'.includes(e.key)) g.pick(+e.key - 1);
});
window.addEventListener('keyup', e => { app.keys[e.key] = false; });
window.addEventListener('blur', () => { if (app.screen === 'play' && app.game && app.game.state === 'play') app.paused = true; });

function toggleMute() { save.muted = !save.muted; Sfx.setMuted(save.muted); persist(); }

function hitButton(p) {
  for (let i = app.buttons.length - 1; i >= 0; i--) {
    const b = app.buttons[i];
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return b;
  }
  return null;
}

// ------------------------------------------------------------ drawing helpers
function text(s, x, y, size, color = '#fff', align = 'center', weight = 800, stroke = true) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  if (stroke) { ctx.lineWidth = Math.max(3, size / 6); ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineJoin = 'round'; ctx.strokeText(s, x, y); }
  ctx.fillStyle = color; ctx.fillText(s, x, y);
}

function panel(x, y, w, h, accent = '#24dcff', alpha = 0.82) {
  ctx.fillStyle = `rgba(8,14,26,${alpha})`;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = accent; ctx.globalAlpha = 0.7; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1;
}

function button(label, x, y, w, h, on, opts = {}) {
  const col = opts.color || '#24dcff';
  const pressed = app.pressed && app.pressed.label === label && app.pressed.x === x && app.pressed.y === y;
  const dis = opts.disabled;
  const yy = y + (pressed ? 2 : 0);
  ctx.fillStyle = dis ? 'rgba(40,46,58,0.9)' : opts.fill || 'rgba(10,40,64,0.92)';
  ctx.beginPath(); ctx.roundRect(x, yy, w, h, 12); ctx.fill();
  ctx.strokeStyle = dis ? '#556' : col; ctx.lineWidth = 2.5; ctx.stroke();
  if (!dis) {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.12;
    ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(x + 3, yy + 3, w - 6, h / 2 - 3, 9); ctx.fill();
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  text(label, x + w / 2, yy + h / 2 + 1, opts.size || 22, dis ? '#889' : opts.textColor || '#eaffff');
  app.buttons.push({ label, x, y, w, h, on: dis ? (opts.onDisabled || null) : on, sound: dis ? 'deny' : opts.sound });
}

function starShape(cx, cy, r, filled) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fillStyle = filled ? '#ffd23a' : 'rgba(30,36,48,0.9)'; ctx.fill();
  ctx.strokeStyle = filled ? '#fff3b0' : '#556'; ctx.lineWidth = 1.5; ctx.stroke();
}

function creditsBadge(x, y) {
  panel(x, y, 150, 40, '#ffd23a', 0.85);
  ctx.fillStyle = '#ffd23a'; ctx.beginPath(); ctx.arc(x + 22, y + 20, 9, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8a6400'; ctx.fillRect(x + 19, y + 14, 6, 12);
  text(String(save.credits), x + 88, y + 21, 22, '#ffe9a0');
}

function muteButton(x, y) {
  button(save.muted ? '♪ OFF' : '♪ ON', x, y, 92, 40, toggleMute, { size: 17, color: '#7a8aa0' });
}

// ------------------------------------------------------------ screens
function drawLoading() {
  ctx.fillStyle = '#05080f'; ctx.fillRect(0, 0, W, H);
  text('SWARMFALL', W / 2, H / 2 - 40, 44, '#24dcff');
  ctx.fillStyle = '#123'; ctx.fillRect(120, H / 2 + 10, 300, 8);
  ctx.fillStyle = '#24dcff'; ctx.fillRect(120, H / 2 + 10, 300 * app.progress, 8);
  if (app.error) text(app.error, W / 2, H / 2 + 60, 16, '#ff6060', 'center', 600);
}

function updateDemo(dt) {
  if (!app.demo || app.demo.state !== 'play' && app.demo.endT > 1.5) {
    const s = freshSave(); s.upg.recruits = 4; s.upg.arsenal = 1;
    app.demo = new Game(1 + Math.floor(Math.random() * 4), s);
    app.demo.banner = null;
  }
  if (app.demo.choice) app.demo.autoPick();
  app.demo.targetX = app.demo.botTarget(0.9);
  app.demo.update(dt);
}

function drawTitle() {
  app.demo.draw(ctx, Assets);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(3,6,14,0.85)'); g.addColorStop(0.45, 'rgba(3,6,14,0.35)'); g.addColorStop(1, 'rgba(3,6,14,0.75)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const logo = Assets.img.logo, lw = 520, lh = logo.height * lw / logo.width;
  const bob = Math.sin(app.t * 1.6) * 4;
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 + Math.sin(app.t * 2) * 0.1;
  ctx.drawImage(Assets.glow('#24dcff'), W / 2 - 300, 150 + bob - 60, 600, 200);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(logo, W / 2 - lw / 2, 170 + bob - lh / 2, lw, lh);
  text('HOLD THE LIFT. MULTIPLY THE SQUAD.', W / 2, 262, 19, '#9fd8ff', 'center', 700);
  if (Math.sin(app.t * 4) > -0.3) text('TAP TO DEPLOY', W / 2, 640, 30, '#ffffff');
  text('drag / mouse / ← → to steer  •  shoot gates to charge them', W / 2, 690, 15, '#8ab', 'center', 600);
  text('break armory pods for new weapons', W / 2, 712, 15, '#8ab', 'center', 600);
  muteButton(W - 108, 20);
  button('\u2699 SETTINGS', 16, 20, 150, 40, openSettings, { size: 15, color: '#7a8aa0' });
  text('Art: Blender + Tripo models • Audio: ElevenLabs', W / 2, H - 24, 13, '#567', 'center', 600, false);
}

const NODE_POS = [[70, -14], [158, 14], [246, -14], [334, 14], [446, 0]];
function drawMap() {
  ctx.fillStyle = '#05080f'; ctx.fillRect(0, 0, W, H);
  const bg = Assets.img.bg_deck;
  ctx.globalAlpha = 0.25; ctx.drawImage(bg, 0, -((app.t * 12) % (bg.height * W / bg.width)), W, bg.height * W / bg.width);
  ctx.drawImage(bg, 0, -((app.t * 12) % (bg.height * W / bg.width)) + bg.height * W / bg.width, W, bg.height * W / bg.width);
  ctx.globalAlpha = 1;
  ctx.drawImage(Assets.img.logo, 20, 18, 220, 220 * Assets.img.logo.height / Assets.img.logo.width);
  creditsBadge(W - 170, 22);
  const cls = CLASSES.find(c => c.id === save.squad) || CLASSES[0];
  button(cls.name.toUpperCase(), 20, 64, 200, 30, () => { app.shopTab = 'squad'; go('shop'); }, { size: 13, color: cls.color });
  const pages = Math.ceil(SECTORS.length / 3);
  if (app.mapPage === undefined) app.mapPage = Math.min(pages - 1, Math.floor((Math.min(save.unlocked, LEVEL_COUNT) - 1) / 15));
  const page = app.mapPage;
  if (pages > 1) {
    const other = page ? 'I\u2013III' : 'IV\u2013VI';
    button(page ? '\u25C0 SECTORS ' + other : 'SECTORS ' + other + ' \u25B6', W - 230, 64, 210, 30, () => { app.mapPage = (page + 1) % pages; }, { size: 13, color: '#7a8aa0' });
  }
  for (let row = 0; row < 3; row++) {
    const s = page * 3 + row;
    if (s >= SECTORS.length) break;
    const S = SECTORS[s], y0 = 100 + row * 255;
    const locked = save.unlocked < s * 5 + 1;
    panel(16, y0, W - 32, 238, locked ? '#445' : S.accent, 0.78);
    const bgI = Assets.img[S.bg];
    ctx.save(); ctx.beginPath(); ctx.roundRect(18, y0 + 2, W - 36, 234, 12); ctx.clip();
    ctx.globalAlpha = locked ? 0.08 : 0.22; ctx.drawImage(bgI, 0, y0 - 200, W, W * 2); ctx.restore();
    ctx.globalAlpha = 1;
    text(S.sub.toUpperCase(), 36, y0 + 24, 15, S.accent, 'left', 700);
    text(S.name, 36, y0 + 50, 26, locked ? '#667' : '#fff', 'left', 900);
    const sum = [1, 2, 3, 4, 5].reduce((a, k) => a + (save.stars[s * 5 + k] || 0), 0);
    text(`★ ${sum}/15`, W - 36, y0 + 24, 18, '#ffd23a', 'right', 800);
    for (let k = 0; k < 5; k++) {
      const n = s * 5 + k + 1, [nx, ny] = NODE_POS[k], cx = nx, cy = y0 + 128 + ny;
      const open = n <= save.unlocked, bossN = k === 4;
      if (k < 4) {
        const [qx, qy] = NODE_POS[k + 1];
        ctx.strokeStyle = n < save.unlocked ? S.accent : '#334'; ctx.lineWidth = 3; ctx.setLineDash([6, 6]);
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(qx, y0 + 128 + qy); ctx.stroke(); ctx.setLineDash([]);
      }
      const r = bossN ? 42 : 28;
      if (open) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = n === save.unlocked ? 0.5 + Math.sin(app.t * 4) * 0.25 : 0.25;
        ctx.drawImage(Assets.glow(S.accent), cx - r * 2, cy - r * 2, r * 4, r * 4);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
      ctx.fillStyle = open ? 'rgba(12,26,44,0.95)' : 'rgba(20,22,30,0.95)';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = open ? S.accent : '#445'; ctx.lineWidth = 3; ctx.stroke();
      if (bossN) {
        const bi = Assets.img[BOSSES[S.boss].sprite + '_0'];
        ctx.globalAlpha = open ? 1 : 0.25; ctx.drawImage(bi, cx - 44, cy - 46, 88, 88); ctx.globalAlpha = 1;
        text('BOSS', cx, cy + r + 10, 13, open ? '#ff8080' : '#556', 'center', 800);
      } else text(String(n), cx, cy + 1, 24, open ? '#fff' : '#556');
      if (open) for (let st = 0; st < 3; st++) starShape(cx - 16 + st * 16, cy + r + (bossN ? 26 : 12), 7, (save.stars[n] || 0) > st);
      if (open) app.buttons.push({ label: 'lv' + n, x: cx - r, y: cy - r, w: r * 2, h: r * 2, on: () => startLevel(n) });
      if (n === save.unlocked && !(save.stars[n] > 0)) {
        // bouncing "PLAY" tag under the next level, so it is obvious what to tap
        const ty = cy + r + (bossN ? 50 : 36) + Math.sin(app.t * 5) * 3, tw = 84, th = 26;
        ctx.fillStyle = S.accent; ctx.beginPath(); ctx.roundRect(cx - tw / 2, ty - th / 2, tw, th, 13); ctx.fill();
        text('\u25B6 PLAY', cx, ty + 1, 15, '#05080f', 'center', 900);
        app.buttons.push({ label: 'play' + n, x: cx - tw / 2, y: ty - th / 2, w: tw, h: th, on: () => startLevel(n) });
      }
    }
    if (locked) text('\u{1F512} LOCKED', W - 36, y0 + 58, 18, '#778', 'right');
  }
  button('UPGRADES', 20, H - 76, 160, 56, () => go('shop'), { size: 20, color: '#ffd23a', textColor: '#ffe9a0' });
  const modesOpen = save.unlocked >= MODES_AT;
  button(modesOpen ? 'SWARM \u221E' : '\u{1F512} SWARM', 188, H - 76, 150, 56, () => {
    if (modesOpen) go('modes'); else app.toast = { s: 'Secure Sector I to unlock', t: 1.6 };
  }, { size: 20, color: '#ff5a8a', textColor: modesOpen ? '#ffc0d4' : '#a78' });
  button('TITLE', 346, H - 76, 80, 56, () => go('title'), { size: 15, color: '#7a8aa0' });
  button(save.muted ? '\u266A OFF' : '\u266A ON', 434, H - 76, 86, 56, toggleMute, { size: 15, color: '#7a8aa0' });
  if (save.cleared) text('★ CAMPAIGN COMPLETE ★', W / 2, 870, 16, '#ffd23a');
}

function drawModes() {
  ctx.fillStyle = '#05080f'; ctx.fillRect(0, 0, W, H);
  const bg = Assets.img.bg_void; ctx.globalAlpha = 0.22; ctx.drawImage(bg, 0, -((app.t * 14) % (W * 2)), W, W * 2); ctx.drawImage(bg, 0, -((app.t * 14) % (W * 2)) + W * 2, W, W * 2); ctx.globalAlpha = 1;
  text('SWARM MODE', W / 2, 70, 40, '#fff', 'center', 900);
  text('Endless waves. Every sector. How long can the squad hold?', W / 2, 108, 15, '#9fd8ff', 'center', 600);
  creditsBadge(W / 2 - 75, 130);
  // endless
  panel(30, 196, W - 60, 270, '#ff5a8a', 0.85);
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35; ctx.drawImage(Assets.glow('#ff5a8a'), W - 220, 196, 200, 200);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  ctx.drawImage(Assets.img.boss_devourer_0, W - 200, 210, 160, 160);
  text('ENDLESS', 56, 236, 30, '#ffc0d4', 'left', 900);
  text('New swarm every run. Boss every 3rd wave.', 56, 268, 15, '#cde', 'left', 600);
  const runs = save.swarmRuns || [];
  if (!runs.length) text(save.swarmBest ? 'BEST  ' + save.swarmBest.toLocaleString() : 'No runs yet: set the first record', 56, 330, save.swarmBest ? 22 : 16, '#ffd23a', 'left', 900);
  runs.slice(0, 3).forEach((r, i) => {
    const y = 304 + i * 26, c = i ? '#d8c27a' : '#ffd23a';
    text(`#${i + 1}  ${r.s.toLocaleString()}`, 56, y, i ? 17 : 21, c, 'left', 900);
    text(`WAVE ${r.w}  •  ${shortDate(r.d)}`, 196, y, 13, '#9ab', 'left', 700);
  });
  button('DEPLOY', 56, 392, W - 112, 56, () => startRun('swarm'), { color: '#ff5a8a', textColor: '#ffe0ea' });
  // daily
  const day = todaySeed(), mod = DAILY_MODS[day % DAILY_MODS.length];
  const best = save.daily && save.daily.day === day ? save.daily.best : 0;
  panel(30, 490, W - 60, 290, '#ffd23a', 0.85);
  text('DAILY CHALLENGE', 56, 530, 30, '#ffe9a0', 'left', 900);
  text('Same swarm for everyone today, with a twist:', 56, 564, 15, '#cde', 'left', 600);
  panel(56, 584, W - 112, 76, '#ffd23a', 0.6);
  text(mod.name, W / 2, 608, 22, '#ffd23a', 'center', 900);
  text(mod.desc, W / 2, 638, 15, '#fff', 'center', 600);
  text("TODAY'S BEST  " + best.toLocaleString(), 56, 690, 22, '#ffd23a', 'left', 900);
  const st = dailyStreak();
  if (st) text(`STREAK ${st}` + (streakBonus(st) ? `  +${Math.round(streakBonus(st) * 100)}% ●` : ''), W - 56, 690, 15, '#ff9a40', 'right', 900);
  button('ACCEPT', 56, 710, W - 112, 56, () => startRun('daily'), { color: '#ffd23a', textColor: '#ffe9a0' });
  text('Score: kills + distance + 1000 per boss  \u2022  credits are kept', W / 2, 800, 13, '#789', 'center', 600);
  text('Play the daily on consecutive days for up to +50% credits', W / 2, 820, 13, '#789', 'center', 600);
  button('BACK', 20, H - 76, 160, 56, () => go('map'));
  muteButton(W - 112, H - 68);
}

function totalStars() { return Object.values(save.stars).reduce((a, b) => a + b, 0); }

const SHOP_TABS = [['armory', 'ARMORY'], ['tech', 'TECH'], ['squad', 'SQUAD'], ['skins', 'SKINS']];
function drawShop() {
  ctx.fillStyle = '#05080f'; ctx.fillRect(0, 0, W, H);
  const bg = Assets.img.bg_deck; ctx.globalAlpha = 0.18; ctx.drawImage(bg, 0, 0, W, W * 2); ctx.globalAlpha = 1;
  text('ARMORY', 24, 44, 30, '#fff', 'left', 900);
  creditsBadge(W - 170, 24);
  const tab = app.shopTab || 'armory';
  SHOP_TABS.forEach(([id, label], i) => {
    const on = tab === id, x = 16 + i * ((W - 32) / 4), w = (W - 32) / 4 - 6;
    button(label, x, 80, w, 42, () => { app.shopTab = id; }, { size: 16, color: on ? '#24dcff' : '#3a4a60', textColor: on ? '#fff' : '#8aa', fill: on ? 'rgba(20,60,90,0.95)' : undefined });
  });
  if (tab === 'armory' || tab === 'tech') drawUpgradeList(tab === 'armory' ? [0, 1] : [2]);
  else if (tab === 'squad') drawSquadTab();
  else drawSkinsTab();
  button('BACK', 20, H - 76, 160, 56, () => go(app.shopFrom || 'map'));
}

// ------------------------------------------------------------ settings
function openSettings() {
  app.settingsFrom = app.screen;
  if (app.screen === 'play') { app.screen = 'settings'; app.fade = 0.6; } else go('settings');
}
function closeSettings() {
  if (app.settingsFrom === 'play' && app.game) { app.screen = 'play'; app.paused = true; app.fade = 0.6; }
  else go(app.settingsFrom || 'title');
}
function applySettings() { Sfx.setVolumes(save.settings.music, save.settings.sfx); Sfx.voiceOn = save.settings.voice; if (app.game) app.game.opt = save.settings; persist(); }

function drawSettings() {
  ctx.fillStyle = '#05080f'; ctx.fillRect(0, 0, W, H);
  const bg = Assets.img.bg_deck; ctx.globalAlpha = 0.15; ctx.drawImage(bg, 0, 0, W, W * 2); ctx.globalAlpha = 1;
  text('SETTINGS', W / 2, 58, 38, '#fff', 'center', 900);
  const st = save.settings;
  const slider = (label, key, y) => {
    panel(30, y, W - 60, 88, '#24dcff', 0.85);
    text(label, 56, y + 28, 20, '#fff', 'left', 900);
    const v = st[key], bx = 56, bw = W - 112 - 140;
    ctx.fillStyle = 'rgba(60,70,90,0.8)'; ctx.fillRect(bx, y + 56, bw, 12);
    ctx.fillStyle = '#24dcff'; ctx.fillRect(bx, y + 56, bw * v, 12);
    text(Math.round(v * 100) + '%', bx + bw + 8, y + 62, 16, '#9fd8ff', 'left', 800);
    button('\u2212', W - 150, y + 18, 52, 52, () => { st[key] = Math.max(0, Math.round((v - 0.1) * 10) / 10); applySettings(); }, { size: 26 });
    button('+', W - 90, y + 18, 52, 52, () => { st[key] = Math.min(1, Math.round((v + 0.1) * 10) / 10); applySettings(); Sfx.play('click'); }, { size: 26 });
  };
  const toggle = (label, desc, key, y) => {
    panel(30, y, W - 60, 76, '#24dcff', 0.85);
    text(label, 56, y + 27, 20, '#fff', 'left', 900);
    text(desc, 56, y + 53, 14, '#9fc4dc', 'left', 600);
    button(st[key] ? 'ON' : 'OFF', W - 150, y + 13, 112, 50, () => { st[key] = !st[key]; applySettings(); }, { size: 20, color: st[key] ? '#5aff8a' : '#7a8aa0' });
  };
  // difficulty: tap to cycle (takes effect from the next mission)
  const di = Math.max(0, DIFFICULTIES.findIndex(d => d.id === st.difficulty)), D = DIFFICULTIES[di < 0 ? 1 : di];
  panel(30, 92, W - 60, 88, D.color, 0.85);
  text('DIFFICULTY', 56, 120, 20, '#fff', 'left', 900);
  text(D.desc, 56, 152, 13, '#9fc4dc', 'left', 600);
  button(D.name, W - 190, 112, 152, 50, () => { st.difficulty = DIFFICULTIES[(di + 1) % DIFFICULTIES.length].id; applySettings(); }, { size: 18, color: D.color });
  slider('MUSIC VOLUME', 'music', 190);
  slider('SOUND EFFECTS', 'sfx', 286);
  toggle('COMMANDER VOICE', 'Radio call-outs during missions', 'voice', 382);
  toggle('SCREEN SHAKE', 'Camera shake on hits and explosions', 'shake', 464);
  toggle('DAMAGE NUMBERS', 'Floating numbers on big enemies and bosses', 'dmgNumbers', 546);
  button(save.muted ? '\u266A SOUND OFF' : '\u266A SOUND ON', 30, 634, W - 60, 52, toggleMute, { size: 20, color: '#7a8aa0' });
  text('Keys: \u2190 \u2192 / A D steer  \u2022  P / Esc pause  \u2022  M mute  \u2022  1 2 3 pick perk', W / 2, 706, 13, '#789', 'center', 600);
  button('RESET ALL PROGRESS', 90, 730, W - 180, 46, () => {
    if (app.confirmReset && app.t - app.confirmReset < 3) { const keep = save.settings; save = freshSave(); save.settings = keep; persist(); app.confirmReset = 0; app.toast = { s: 'Progress reset', t: 1.2 }; }
    else { app.confirmReset = app.t; app.toast = { s: 'Tap again to wipe all progress', t: 2.5 }; }
  }, { size: 16, color: '#a04040', fill: 'rgba(40,10,14,0.9)' });
  text('SWARMFALL \u2022 art: Blender + Tripo \u2022 audio: ElevenLabs', W / 2, 808, 13, '#567', 'center', 600);
  button('BACK', 20, H - 76, 160, 56, closeSettings);
}

function drawUpgradeList(tiers) {
  let y = 134;
  for (const t of tiers) {
    const T = UPGRADE_TIERS[t], open = save.unlocked >= T.unlockAt;
    text(T.name, 24, y + 10, 14, open ? '#7ff0ff' : '#667', 'left', 900);
    if (!open) text('\u{1F512} ' + T.note, W - 24, y + 10, 14, '#889', 'right', 800);
    y += 24;
    for (const u of UPGRADES.filter(u => UPGRADE_TIER[u.id] === t)) {
      drawUpgradeRow(u, y, open);
      y += tiers.length > 1 ? 112 : 124;
    }
    y += 6;
  }
}

function drawUpgradeRow(u, y, open) {
  const lvl = save.upg[u.id] || 0, maxed = lvl >= u.max, cost = upgradeCost(u, lvl), h = 102;
  ctx.globalAlpha = open ? 1 : 0.45;
  panel(16, y, W - 32, h, '#24dcff', 0.85);
  if (u.id === 'arsenal') {
    ctx.drawImage(Assets.img['icon_' + WEAPONS[Math.min(lvl + (maxed ? 0 : 1), 2)].id], 24, y + 8, 84, 84);
  } else {
    const icon = { recruits: 'trooper_0', firepower: 'icon_pulse', cadence: 'icon_twin', hacker: 'pylon', barrier: 'pod',
      optics: 'boss_overmind_0', salvage: 'icon_rockets', veterans: 'trooper_1', supply: 'pod' }[u.id];
    ctx.drawImage(Assets.img[icon], 30, y + 12, 76, 76);
  }
  text(u.name.toUpperCase(), 124, y + 26, 21, '#fff', 'left', 900);
  let d = u.desc;
  if (u.id === 'arsenal') d = maxed ? `Start with ${WEAPONS[2].name}` : `Start with ${WEAPONS[lvl + 1].name}`;
  text(d, 124, y + 52, 15, '#9fc4dc', 'left', 600);
  for (let k = 0; k < u.max; k++) {
    ctx.fillStyle = k < lvl ? '#24dcff' : 'rgba(60,70,90,0.8)';
    const pw = Math.min(16, 200 / u.max - 3);
    ctx.fillRect(124 + k * (pw + 3), y + 74, pw, 10);
  }
  ctx.globalAlpha = 1;
  const afford = save.credits >= cost;
  button(maxed ? 'MAX' : String(cost), W - 158, y + 24, 124, 54, () => {
    save.credits -= cost; save.upg[u.id] = lvl + 1; persist();
    app.toast = { s: u.name + ' upgraded!', t: 1.2 };
  }, { disabled: !open || maxed || !afford, color: '#ffd23a', textColor: '#ffe9a0', sound: 'buy', size: 22 });
}

// split text into lines that fit a width (at a given font size)
function wrapLines(str, maxW, size) {
  ctx.font = `600 ${size}px ${FONT}`;
  const out = []; let cur = '';
  for (const w of str.split(' ')) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}

function drawSquadTab() {
  text('Choose the squad you deploy with', W / 2, 148, 15, '#9fc4dc', 'center', 600);
  CLASSES.forEach((c, i) => {
    const y = 166 + i * 136, owned = save.owned.includes(c.id), active = save.squad === c.id;
    panel(16, y, W - 32, 124, active ? c.color : '#3a4a60', active ? 0.95 : 0.8);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.45;
    ctx.drawImage(Assets.glow(c.color), 14, y + 6, 112, 112);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const tr = Assets.skinned('trooper_0', save.skin);
    ctx.drawImage(tr, 30, y + 22, 80, 80);
    for (let k = 0; k < c.perks.length; k++) {
      const P = PERKS[c.perks[k]];
      ctx.fillStyle = P.color; ctx.beginPath(); ctx.arc(104 - k * 18, y + 104, 7, 0, Math.PI * 2); ctx.fill();
    }
    text(c.name.toUpperCase(), 128, y + 30, 22, owned ? c.color : '#aab', 'left', 900);
    const lines = wrapLines(c.desc, owned && !active ? W - 290 : active ? W - 180 : W - 290, 15);
    lines.forEach((ln, k) => text(ln, 128, y + 60 + k * 19, 15, '#cfe4f4', 'left', 600));
    const AB = ABILITIES[c.ability];
    if (AB) text('\u26A1 ' + AB.name + ': ' + AB.desc, 128, y + 106, 12, AB.color, 'left', 800);
    if (active) text('\u2714 DEPLOYED', W - 34, y + 34, 15, c.color, 'right', 900);
    else if (owned) button('SELECT', W - 150, y + 56, 116, 48, () => { save.squad = c.id; persist(); }, { size: 17, color: c.color });
    else button(String(c.cost), W - 150, y + 56, 116, 48, () => {
      save.credits -= c.cost; save.owned.push(c.id); save.squad = c.id; persist();
      app.toast = { s: c.name + ' recruited!', t: 1.4 };
    }, { disabled: save.credits < c.cost, size: 20, color: '#ffd23a', textColor: '#ffe9a0', sound: 'buy' });
  });
}

function drawSkinsTab() {
  const stars = totalStars();
  text(`Earn stars to unlock armour paint  \u2022  \u2605 ${stars}`, W / 2, 148, 15, '#9fc4dc', 'center', 700);
  SKINS.forEach((sk, i) => {
    const col = i % 2, row = Math.floor(i / 2), x = 16 + col * ((W - 32) / 2 + 0), w = (W - 32) / 2 - 8, y = 166 + row * 226;
    const open = stars >= sk.stars, active = (save.skin || 'standard') === sk.id;
    panel(x + (col ? 8 : 0), y, w, 214, active ? '#ffd23a' : '#3a4a60', 0.85);
    const cx = x + (col ? 8 : 0) + w / 2;
    ctx.globalAlpha = open ? 1 : 0.3;
    const t = app.t * 2 + i, f = Math.floor(t * 3) % 4;
    ctx.drawImage(Assets.skinned('trooper_' + f, sk.id), cx - 60, y + 12, 120, 120);
    ctx.globalAlpha = 1;
    text(sk.name.toUpperCase(), cx, y + 148, 17, open ? '#fff' : '#778', 'center', 900);
    if (active) text('\u2714 EQUIPPED', cx, y + 186, 15, '#ffd23a', 'center', 900);
    else if (open) button('EQUIP', cx - 60, y + 164, 120, 40, () => { save.skin = sk.id; persist(); }, { size: 16 });
    else text(`\u{1F512} \u2605 ${sk.stars}`, cx, y + 186, 16, '#889', 'center', 800);
  });
}

function drawHud(g) {
  // top bar
  const grd = ctx.createLinearGradient(0, 0, 0, 90);
  grd.addColorStop(0, 'rgba(0,0,0,0.6)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grd; ctx.fillRect(0, 0, W, 90);
  if (g.endless) text(`WAVE ${g.endless.k}`, 18, 26, 22, '#fff', 'left', 900);
  else text(`LV ${g.L.n}`, 18, 26, 22, '#fff', 'left', 900);
  text(g.sector.name, 18, 50, 13, g.sector.accent, 'left', 700);
  let px = 18;
  for (const [id, k] of Object.entries(g.perks)) {
    const P = PERKS[id], label = P.short + (k > 1 ? ' ×' + k : '');
    ctx.font = `800 11px ${FONT}`; const tw = ctx.measureText(label).width + 14;
    ctx.fillStyle = 'rgba(6,14,26,0.8)'; ctx.strokeStyle = P.color; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(px, 64, tw, 18, 9); ctx.fill(); ctx.stroke();
    text(label, px + tw / 2, 73.5, 11, P.color, 'center', 800, false);
    px += tw + 5;
  }
  const B = g.buffs || {};
  const chips = [];
  if (B.od > 0) chips.push(['OVERDRIVE ' + Math.ceil(B.od) + 's', '#ff70b0']);
  if (B.elite) chips.push(['ELITE' + (B.elite > 1 ? ' ×' + B.elite : ''), '#ffb040']);
  if (B.bounty) chips.push(['BOUNTY' + (B.bounty > 1 ? ' ×' + B.bounty : ''), '#80ff80']);
  if (g.overT > 0) chips.push(['OVERCHARGE ' + Math.ceil(g.overT) + 's', '#ff6a3a']);
  if (g.emp > 0) chips.push(['EMP ' + Math.ceil(g.emp) + 's', '#ffd23a']);
  for (const [label, c] of chips) {
    ctx.font = `800 11px ${FONT}`; const tw = ctx.measureText(label).width + 14;
    ctx.fillStyle = 'rgba(26,8,20,0.85)'; ctx.strokeStyle = c; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(px, 64, tw, 18, 9); ctx.fill(); ctx.stroke();
    text(label, px + tw / 2, 73.5, 11, c, 'center', 800, false);
    px += tw + 5;
  }
  // active synergies: gold chips on a second row
  let sx = 18;
  for (const S of SYNERGIES) {
    if (!g.syn[S.id]) continue;
    const label = '\u26A1 ' + S.name;
    ctx.font = `800 11px ${FONT}`; const tw = ctx.measureText(label).width + 14;
    ctx.fillStyle = 'rgba(30,24,6,0.85)'; ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(sx, 88, tw, 18, 9); ctx.fill(); ctx.stroke();
    text(label, sx + tw / 2, 97.5, 11, '#ffe680', 'center', 800, false);
    sx += tw + 5;
  }
  const bx = 120, bw = W - 240;
  if (g.boss && !g.boss.dead) {
    text(g.boss.def.name, W / 2, 20, 16, '#ff9a9a');
    g.drawBar(ctx, bx, 34, bw, 12, g.boss.hp / g.boss.max, g.boss.def.color);
  } else {
    if (g.endless) {
      text(g.score.toLocaleString(), W / 2, 24, 26, g.bestHit ? '#7ff0ff' : '#ffd23a', 'center', 900);
      if (g.bestAt) text(g.bestHit ? 'RECORD!' : 'BEST ' + g.bestAt.toLocaleString(), W - 76, 34, 12, g.bestHit ? '#7ff0ff' : '#9ab', 'right', 800);
      text(`▲ ${g.kills}   ● ${g.credits}` + (g.mod ? '   ' + g.mod.name : ''), W / 2, 52, 14, '#cde', 'center', 700);
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(bx, 24, bw, 10);
      ctx.fillStyle = g.sector.accent; ctx.fillRect(bx, 24, bw * clamp(g.dist / g.L.length, 0, 1), 10);
      if (g.L.boss) { ctx.fillStyle = '#ff4060'; ctx.fillRect(bx + bw - 4, 20, 4, 18); }
      text(`▲ ${g.kills}   ● ${g.credits}`, W / 2, 52, 14, '#cde', 'center', 700);
    }
  }
  if (!g.endless) {
    // live star goals: survivors needed for ★★ and ★★★
    const [s2, s3] = g.L.stars;
    text('\u2605\u2605 ' + s2, W - 96, 74, 13, g.N >= s2 ? '#ffd23a' : '#678', 'right', 800);
    text('\u2605\u2605\u2605 ' + s3, W - 18, 74, 13, g.N >= s3 ? '#ffd23a' : '#678', 'right', 800);
  }
  button('II', W - 64, 12, 48, 44, () => { app.paused = true; }, { size: 20 });
  // weapon
  const w = WEAPONS[g.weapon];
  panel(12, H - 62, 196, 50, w.color, 0.7);
  ctx.drawImage(Assets.img['icon_' + w.id], 14, H - 68, 60, 60);
  text(w.name.toUpperCase(), 78, H - 37, 15, w.color, 'left', 800);
  if (g.shield > 0) text(`SHIELD ${g.shield.toFixed(1)}s`, W - 118, H - 37, 16, '#9ff', 'right');
  abilityButton(g);
  // banner
  if (g.banner) {
    const b = g.banner, k = b.t / b.max, a = Math.min(1, (1 - k) * 6, k * 4);
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, 360, W, 120);
    const warn = b.title === 'WARNING';
    text(b.title, W / 2, 398, 46, warn ? (Math.sin(app.t * 16) > 0 ? '#ff4050' : '#fff') : '#fff', 'center', 900);
    text(b.sub, W / 2, 446, 22, warn ? '#ffb0b0' : g.sector.accent, 'center', 800);
    if (!g.endless && b.title.startsWith('LEVEL')) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, 480, W, 34);
      text(`Finish with  \u2605\u2605 ${g.L.stars[0]}   \u2605\u2605\u2605 ${g.L.stars[1]}  troopers`, W / 2, 497, 16, '#ffd23a', 'center', 800);
    }
    ctx.globalAlpha = 1;
  }
}

// class ability: round button, bottom right; fills as it recharges
function abilityButton(g) {
  const A = ABILITIES[g.ab], cx = W - 62, cy = H - 70, r = 44, ready = g.abCharge >= 1;
  if (ready) {
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.45 + 0.25 * Math.sin(app.t * 6);
    ctx.drawImage(Assets.glow(A.color), cx - r * 1.8, cy - r * 1.8, r * 3.6, r * 3.6);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  ctx.fillStyle = ready ? 'rgba(30,20,10,0.92)' : 'rgba(8,14,26,0.85)';
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 6; ctx.stroke();
  ctx.strokeStyle = A.color; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * g.abCharge); ctx.stroke(); ctx.lineCap = 'butt';
  const words = A.name.split(' ');
  if (words.length > 1) { text(words[0], cx, cy - 8, 13, ready ? '#fff' : '#9ab', 'center', 900); text(words[1], cx, cy + 8, 13, ready ? '#fff' : '#9ab', 'center', 900); }
  else text(A.name, cx, cy, 13, ready ? '#fff' : '#9ab', 'center', 900);
  if (ready) text('READY', cx, cy - r - 12, 12, A.color, 'center', 900);
  app.buttons.push({ label: 'ability', x: cx - r - 6, y: cy - r - 6, w: r * 2 + 12, h: r * 2 + 12, on: () => g.useAbility(), sound: null });
}

// mid-level supply drop: pick one of three run perks
function drawChoice(g) {
  const c = g.choice, a = Math.min(1, c.t * 5);
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(2,4,10,0.72)'; ctx.fillRect(0, 0, W, H);
  text('SUPPLY DROP', W / 2, 250, 40, '#ffd23a', 'center', 900);
  text(g.L.boss ? 'Gear up for the boss \u2014 choose one' : 'Choose one perk for this level', W / 2, 290, 17, '#cde', 'center', 700);
  c.opts.forEach((id, i) => {
    const P = PERKS[id], y = 330 + i * 140, have = g.perks[id] || 0;
    const lift = Math.max(0, 1 - c.t * 4 + i * 0.25) * 40;
    panel(50, y + lift, W - 100, 120, P.color, 0.92);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a * 0.5; ctx.drawImage(Assets.glow(P.color), 56, y + lift + 16, 88, 88);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = a;
    text(String(i + 1), 100, y + lift + 60, 40, '#fff', 'center', 900);
    text(P.name, 160, y + lift + 44, 24, P.color, 'left', 900);
    text(P.desc, 160, y + lift + 76, 16, '#cfe4f4', 'left', 600);
    if (have) text('OWNED \u00D7' + have, W - 70, y + lift + 24, 12, '#ffd23a', 'right', 800);
    const S = g.synergyFor(id);
    if (S) text('\u26A1 COMPLETES SYNERGY: ' + S.name, 160, y + lift + 102, 13, '#ffe680', 'left', 900);
    if (c.t > 0.35) app.buttons.push({ label: 'perk' + i, x: 50, y: y, w: W - 100, h: 120, on: () => g.pick(i), sound: 'click' });
  });
  ctx.globalAlpha = 1;
}

function drawPause() {
  ctx.fillStyle = 'rgba(2,4,10,0.7)'; ctx.fillRect(0, 0, W, H);
  panel(70, 300, W - 140, 400);
  text('PAUSED', W / 2, 350, 40, '#fff', 'center', 900);
  button('RESUME', 120, 400, W - 240, 60, () => { app.paused = false; });
  button('RESTART', 120, 475, W - 240, 56, restart, { size: 20 });
  button('ABANDON', 120, 545, (W - 250) / 2, 56, () => { const e = app.game && app.game.endless; app.game = null; go(e ? 'modes' : 'map'); }, { size: 18, color: '#a04040' });
  muteButton(W / 2 + 15, 553);
  button('\u2699 SETTINGS', 120, 615, W - 240, 52, openSettings, { size: 18, color: '#7a8aa0' });
}

function drawResult(g) {
  const r = app.result;
  r.t += 1 / 60;
  ctx.fillStyle = `rgba(2,4,10,${Math.min(0.7, r.t)})`; ctx.fillRect(0, 0, W, H);
  if (r.t < 0.3) return;
  if (r.endless) {
    const col = r.mode === 'daily' ? '#ffd23a' : '#ff5a8a';
    panel(50, 200, W - 100, 560, col, 0.9);
    text(r.mode === 'daily' ? 'DAILY CHALLENGE' : 'SWARM MODE', W / 2, 244, 20, col, 'center', 900);
    text('SQUAD OVERRUN', W / 2, 282, 36, '#fff', 'center', 900);
    const shown = Math.floor(r.score * Math.min(1, (r.t - 0.3) / 1.2));
    text(shown.toLocaleString(), W / 2, 350, 54, '#ffd23a', 'center', 900);
    if (r.newBest && r.t > 1.5) {
      if (!r.cheer) { r.cheer = 1; Sfx.play('buy'); }
      text(Math.sin(app.t * 8) > -0.4 ? '\u2605 NEW BEST \u2605' : '', W / 2, 400, 20, '#7ff0ff', 'center', 900);
    } else text('Best  ' + r.best.toLocaleString(), W / 2, 400, 18, '#9ab', 'center', 700);
    const rows = [['Waves reached', r.wave], ['Bosses slain', r.bosses], ['Peak squad', r.peak], ['Kills', r.kills], ['Credits earned', '+' + r.earned + (r.bonus ? ` (+${Math.round(r.bonus * 100)}%)` : '')]];
    rows.forEach(([k, v], i) => {
      text(k, 100, 450 + i * 36, 19, '#bcd', 'left', 700);
      text(String(v), W - 100, 450 + i * 36, 21, i === 4 ? '#ffd23a' : '#fff', 'right', 900);
    });
    button('AGAIN', 90, 640, W - 180, 56, () => startRun(r.mode), { color: col });
    button('UPGRADES', 90, 706, (W - 190) / 2, 44, () => go('shop'), { size: 17, color: '#ffd23a', textColor: '#ffe9a0' });
    button('MODES', W / 2 + 5, 706, (W - 190) / 2, 44, () => go('modes'), { size: 17 });
    return;
  }
  panel(50, 220, W - 100, 520, r.won ? '#24dcff' : '#ff4050', 0.9);
  const boss = g.L.boss && r.won;
  text(r.won ? (boss ? 'SECTOR SECURED' : 'AREA CLEARED') : 'SQUAD LOST', W / 2, 270, 38, r.won ? '#7ff0ff' : '#ff6070', 'center', 900);
  text(`Level ${r.n} • ${g.sector.name}`, W / 2, 308, 16, '#9ab', 'center', 700);
  if (r.won) for (let s = 0; s < 3; s++) {
    const show = r.t > 0.5 + s * 0.3;
    if (show && !r['s' + s] && s < r.stars) { r['s' + s] = 1; Sfx.play('buy'); }
    const sc = show && s < r.stars ? 1 + Math.max(0, 0.4 - (r.t - 0.5 - s * 0.3)) : 1;
    starShape(W / 2 - 80 + s * 80, 370, 30 * sc, show && s < r.stars);
  }
  const rows = [['Survivors', r.N], ['Peak squad', r.peak], ['Troopers lost', r.lost], ['Kills', r.kills], [r.won ? 'Credits earned' : 'Salvaged credits', '+' + r.earned]];
  rows.forEach(([k, v], i) => {
    text(k, 100, 440 + i * 36, 19, '#bcd', 'left', 700);
    text(String(v), W - 100, 440 + i * 36, 21, i === 4 ? '#ffd23a' : '#fff', 'right', 900);
  });
  if (r.won && r.stars < 3) text(`★★ at ${g.L.stars[0]} survivors • ★★★ at ${g.L.stars[1]}`, W / 2, 630, 14, '#789', 'center', 600);
  if (r.won && r.n < LEVEL_COUNT) button('NEXT LEVEL', 90, 660, W - 180, 60, () => startLevel(r.n + 1));
  else if (r.won) button('VICTORY!', 90, 660, W - 180, 60, () => go('map'), { color: '#ffd23a' });
  else button('RETRY', 90, 660, W - 180, 60, () => startLevel(r.n));
  button('UPGRADES', 90, 750, (W - 190) / 2, 50, () => go('shop'), { size: 18, color: '#ffd23a', textColor: '#ffe9a0' });
  button('MAP', W / 2 + 5, 750, (W - 190) / 2, 50, () => go('map'), { size: 18 });
}

// ------------------------------------------------------------ main loop
let lastT = performance.now();
function frame(now) {
  let dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  app.t += dt;
  app.buttons = [];

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const k = view.s * view.dpr;
  ctx.setTransform(k, 0, 0, k, view.ox * view.dpr, view.oy * view.dpr);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();

  if (Sfx.ready() && !Sfx.music && app.screen !== 'loading' && !app.result && !(Sfx.hold > Sfx.ctx.currentTime)) {
    const g = app.game;
    Sfx.playMusic(app.screen === 'play' && g ? (g.boss && !g.boss.dead ? 'boss' : 's' + g.L.sector) : 'menu');
  }
  if (app.screen === 'loading') drawLoading();
  else if (app.screen === 'title') { updateDemo(dt); drawTitle(); }
  else if (app.screen === 'map') drawMap();
  else if (app.screen === 'shop') drawShop();
  else if (app.screen === 'modes') drawModes();
  else if (app.screen === 'settings') drawSettings();
  else if (app.screen === 'play') {
    const g = app.game;
    if (!app.paused) {
      let dir = 0;
      if (app.keys.ArrowLeft || app.keys.a || app.keys.A) dir -= 1;
      if (app.keys.ArrowRight || app.keys.d || app.keys.D) dir += 1;
      if (dir) { g.targetX = clamp(g.sx + dir * 120, 0, W); app.kb = true; }
      else if (app.kb) { g.targetX = g.sx; app.kb = false; }
      // fixed-step simulation for consistent balance
      app.acc = (app.acc || 0) + dt;
      while (app.acc >= 1 / 120) { g.update(1 / 120); app.acc -= 1 / 120; }
      if (g.boss && !g.boss.dead && g.boss.y > 0) Sfx.playMusic('boss');
      if (g.state !== 'play' && !app.result && g.endT > (g.state === 'won' ? 1.2 : 1.6)) finishLevel(g);
    }
    g.draw(ctx, Assets);
    drawHud(g);
    if (app.result) drawResult(g);
    else if (app.paused) drawPause();
    else if (g.choice) drawChoice(g);
  }
  if (app.toast) {
    app.toast.t -= dt;
    ctx.globalAlpha = clamp(app.toast.t * 3, 0, 1);
    panel(W / 2 - 170, H - 150, 340, 46, '#ffd23a', 0.92);
    text(app.toast.s, W / 2, H - 126, 18, '#ffe9a0');
    ctx.globalAlpha = 1;
    if (app.toast.t <= 0) app.toast = null;
  }
  if (app.fade > 0) { ctx.fillStyle = `rgba(0,0,0,${app.fade})`; ctx.fillRect(0, 0, W, H); app.fade = Math.max(0, app.fade - dt * 4); }
  ctx.restore();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

Sfx.muted = save.muted;
Sfx.setVolumes(save.settings.music, save.settings.sfx); Sfx.voiceOn = save.settings.voice;
Assets.load(p => { app.progress = p; })
  .then(() => go('title'))
  .catch(err => { app.error = err.message + ' — run from the project folder'; console.error(err); });
