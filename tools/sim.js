// Headless balance run: a bot plays the campaign from a fresh save, buying upgrades between levels.
// node tools/sim.js [skill 0..1]
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { console, Math, module: undefined };
vm.createContext(ctx);
for (const f of ['data.js', 'game.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8') + '\n;globalThis.__ok=1;', ctx, { filename: f });
}
vm.runInContext('globalThis.G = { Game, makeLevel, UPGRADES, UPGRADE_TIERS, UPGRADE_TIER, upgradeCost, LEVEL_COUNT, W };', ctx);
const { Game, UPGRADES, UPGRADE_TIERS, UPGRADE_TIER, upgradeCost, LEVEL_COUNT } = ctx.G;
const skill = parseFloat(process.argv[2] || '0.8');

function play(n, save) {
  const g = new Game(n, save);
  const dt = 1 / 60;
  let t = 0;
  while (g.state === 'play' && t < 400) {
    if (g.choice) g.autoPick();
    g.botAbility();
    g.targetX = g.botTarget(skill);
    g.update(dt); t += dt;
  }
  return { won: g.state === 'won', N: g.N, peak: g.peak, credits: g.credits, t: Math.round(t), boss: g.boss ? Math.round(g.boss.hp) : '-', w: g.weapon };
}

const save = { credits: 0, upg: Object.fromEntries(UPGRADES.map(u => [u.id, 0])) };
let attempts = 0;
for (let n = 1; n <= LEVEL_COUNT; n++) {
  let r, tries = 0;
  do {
    r = play(n, save); tries++; attempts++;
    save.credits += r.won ? r.credits : Math.round(r.credits * 0.5);
    // greedy shop: cheapest affordable upgrade first
    for (;;) {
      const opts = UPGRADES.filter(u => save.upg[u.id] < u.max && n >= UPGRADE_TIERS[UPGRADE_TIER[u.id]].unlockAt).map(u => ({ u, c: upgradeCost(u, save.upg[u.id]) })).sort((a, b) => a.c - b.c);
      if (!opts.length || opts[0].c > save.credits) break;
      save.credits -= opts[0].c; save.upg[opts[0].u.id]++;
    }
  } while (!r.won && tries < 8);
  const L = ctx.G.makeLevel(n);
  console.log(`L${String(n).padStart(2)} ${r.won ? 'WON ' : 'LOST'} tries=${tries} N=${r.N} peak=${r.peak} t=${r.t}s +${r.credits}cr weapon=${r.w} bossHp=${r.boss} stars@${L.stars} upg=${JSON.stringify(save.upg)}`);
  if (!r.won) break;
}
console.log('attempts', attempts);
