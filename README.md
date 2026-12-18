# SWARMFALL

A vertical squad shooter for the browser. Hold the orbital lift against a descending biomechanical
swarm: steer your clone-trooper squad through **replicator gates** (`+N`, `×N`, `−N`, `÷N`), shoot gates to
charge them (a `−12` can be shot up into a `+3`), crack **armory pods** for better weapons, and beat a boss at
the end of each sector.

## Play

The game uses plain scripts with no build step, but it loads images, so serve the folder:

```
python -m http.server 8642
```

then open <http://127.0.0.1:8642/>. Controls: drag (touch or mouse), or `←/→` / `A/D`. `P`/`Esc` pause, `M` mute.

**Settings** (title screen or pause menu): difficulty (Recruit / Normal / Veteran), music and sound volume, commander voice, screen shake, damage numbers,
and Reset All Progress.

### Install / offline

SWARMFALL is a Progressive Web App (`manifest.webmanifest`, `sw.js`, icons in `assets/icons/`). Served over
https (or from localhost), Chrome/Edge offer **Install**, and on a phone **Add to Home Screen** opens it full-screen in
portrait. The service worker caches the code, sprites and sound effects after the first visit, so the game runs
offline; the long music tracks stream from the network and fall back to the built-in synth music offline.
When you change code, bump `VERSION` in `sw.js` so installed copies drop their old cache.

### Hosting

The site is static. Publish **only** `index.html`, `manifest.webmanifest`, `sw.js`, `src/` and `assets/` (about 32 MB);
`art/` holds the 2 GB of source models and raw audio takes and is not needed to play.

- **GitHub Pages**: push those files to a repo, then Settings → Pages → deploy from the branch root.
- **Netlify / Cloudflare Pages**: drag the folder (without `art/`) onto the dashboard, no build command.
- **itch.io**: zip the same files with `index.html` at the top level and upload as an HTML game
  (set the viewport to 540×960 or "fullscreen button").

## Content

- **30 levels** in 6 sectors: Orbital Lift, Colony Wastes, Hive Core, Cryo Depths, The Foundry, Void Spire.
  Bosses: Brood Queen, Siege Colossus, The Overmind, then Frost Matriarch, Foundry Titan and The Devourer — these
  last three have 3 phases and a glowing **weak point** (×3 damage) that opens, swaps sides or orbits.
  Sectors IV–VI use recoloured copies of the Blender backgrounds (canvas filters in `src/assets.js`).
- **Swarm Mode** (unlocks after Sector I): endless generated waves, getting tougher each wave, with a boss every
  third wave (all six in turn, the backdrop moving on a sector after each). Score = kills + distance + 1000 per boss;
  your top 5 runs are saved, and the HUD flags the moment you beat your record. **Daily Challenge**: the same seeded
  swarm for everyone on a given date, with one twist (Glass Cannon, Perk Rain, Swarm Surge, Hot Gates, Full Armory,
  Blind Run, Overclock, Elite Few). Playing on consecutive days builds a streak: +10% credits per day, up to +50%.
- **Game feel**: slow motion on mystery reveals, orbital strikes and boss kills; screen flashes and shockwave rings;
  a squad counter that punches on every change; a red warning vignette when the squad is nearly gone. Turning off
  screen shake also tones down the flashes.
- **7 weapons** (picked up from armory pods during a level): Pulse Rifle → Twin Blaster → Flamer (short-range
  cone) → Plasma Spreader → Rocket Pod (splash) → Rail Lance (piercing) → Tesla Arc (chain lightning).
  Sector II starts you on the Twin Blaster, Sector III on the Flamer.
- **8 enemy types**: Skitter (swarmer), Dart (fast zig-zag), Burrower (pops up next to the squad after a ground
  warning), Spitter (ranged acid), Broodsac (splits into Skitters), Crawler, Shellback (regenerating shield),
  Ravager brute. Every enemy and boss is its own Tripo model.
- **Run perks**: a Supply Drop mid-level (right before the boss on boss levels) offers 1 of 3 perks — Rapid Fire,
  Heavy Rounds, Piercing, Field Medic, Gun Drones, Aegis, Gate Hack, Shrapnel. Gold **perk gates** offer a perk
  instead of troopers. Perks stack and last for the level.
- **Synergies**: owning both perks of a pair unlocks a bonus for the level — Frag Storm (Shrapnel + Piercing),
  Hunter Drones (Gun Drones + Rapid Fire), Lifeline (Field Medic + Aegis), Siphon (Gate Hack + Heavy Rounds),
  Chain Reaction (Shrapnel + Heavy Rounds). Supply-drop cards flag a perk that would complete one.
- **Squad ability** (button bottom-right, or Space / E): each class has one, recharging over time and faster with
  elite kills — Frag Barrage (Rifle), Overcharge (Assault), Triage (Medic), EMP Pulse (Engineers: freezes enemies
  and charges gates), Bulwark (Vanguard).
- **Elite enemies** (from level 3): a glowing champion with a trait — Swift, Regen, Splitter or Warded — and 7×
  health. Killing one gives troopers, credits and ability charge (sometimes a perk); letting it through costs 3×.
- **Moving gates** (from level 4): the two sides swap every second or two — watch the timer bar.
- **Special gates** — every gate row is a real choice between different kinds of reward:
  - **WEAPON UP** jumps to the next weapon.
  - **OVERDRIVE** doubles the fire rate for 10 s.
  - **ORBITAL STRIKE** wipes every enemy on screen.
  - **BOUNTY** doubles credits for the rest of the level.
  - **?** is a mystery gate: shoot it to scan what it hides (×3, a perk… or a trap).
  - **Ranks**: shooting a power gate (perk, weapon, overdrive, strike, bounty) fills a rank bar. Rank II takes
    about 4 s of the squad's focused fire and rank III 6 s more (the cost follows your firepower). Rank II/III give
    perk ×2 / + a bonus perk, two weapons up / + Heavy, overdrive 16 s / 24 s, strike + 3 s / 5 s shield and more
    boss damage, bounty 2.5× / 3× credits.
  - **SACRIFICE** costs 40% of the squad for two perks, two weapon tiers or an Elite squad (×2.5 damage). Shooting it lowers the price.
  - From level 7, some rows have three lanes.
- **Meta progression** (saved in localStorage), all in the Armory:
  - **Upgrade tree**: Basic Training (Recruits, Firepower, Cadence), Field Tech after Sector I (Gate Hacker,
    Drop Barrier, Arsenal), Advanced Tech after Sector III (Boss Optics, Salvage Crews, Veterans, Supply Lines).
  - **Squad classes**: Rifle Squad, Assault Squad, Medic Corps, Engineers, Vanguard — bought with credits,
    each with its own stat changes, starting perks and squad ability.
  - **Skins**: six armour paints for the troopers, unlocked by total stars.
  - Up to 3 stars per level, based on survivors (the targets show at level start and in the top-right of the HUD).

## Layout

| Path | What |
| --- | --- |
| `index.html` | entry page |
| `src/data.js` | weapons, enemies, bosses, upgrades, level generator (`makeLevel`) |
| `src/game.js` | one level: simulation + rendering (simulation is DOM-free) |
| `src/main.js` | screens, input, HUD, save |
| `src/assets.js` | sprite loading, hit-flash and glow textures |
| `src/audio.js` | all SFX and music synthesised with WebAudio |
| `art/blender/build_sprites.py` | models and renders every sprite procedurally in Blender |
| `art/tools/postprocess.py` | makes the ground strips tile seamlessly |
| `tools/sim.js` | headless bot that plays the whole campaign, for balancing |

## Art pipeline

| Asset | Source |
| --- | --- |
| Trooper, all 8 enemies, all 6 bosses | **Tripo Studio** text-to-3D (H3.5), exported as GLB with 1K textures |
| Armory pod, gate pylon | **TRELLIS** (local image-to-3D) from Blender renders of the procedural props |
| Backgrounds, weapon icons, logo | procedural Blender (`build_sprites.py`) |
| Sound effects (16), music (menu, boss, and a battle track for each of the 6 sectors) and 10 commander voice lines | **ElevenLabs** (`eleven_text_to_sound_v3`, `eleven_music_v2_5`, `eleven_v4` speech), in `assets/audio/` |

`src/audio.js` trims each effect to its onset plus a set length (`SAMPLES`), normalises it and plays it with a
little pitch variation; music streams from `<audio>` elements. Any missing file falls back to the original
WebAudio synth. All generated takes are kept in `art/audio_raw/` (git-ignored).

Source models live in `art/models/` (git-ignored, ~150 MB each). `art/blender/render_models.py` imports each one,
normalises scale and facing, lights it like the rest of the set and renders the sprite frames (extra frames are a
small procedural bob/squash, since the models are static). The original procedural sprites are kept in
`art/procedural_sprites/`.

```
"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python art/blender/render_models.py -- [names]
```
`name@yaw` (e.g. `crawler@270`) renders a single large test view to `art/raw/` for checking which way a model faces.

## Rebuilding the procedural art

```
"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe" --background --factory-startup --python art/blender/build_sprites.py -- [names]
python art/tools/postprocess.py
```

Names: `trooper skitter crawler spitter brute pod pylon icons logo deck wastes hive bosses` (none = all).

## Balancing

```
node tools/sim.js 0.6    # bot skill 0..1 (how often it picks the better gate)
```
