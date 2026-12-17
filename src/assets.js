'use strict';
// Loads the Blender-rendered sprites and makes derived images (white hit-flash copies, glow dots).

const SPRITE_NAMES = [
  'trooper_0', 'trooper_1', 'trooper_2', 'trooper_3',
  'skitter_0', 'skitter_1', 'spitter_0', 'spitter_1', 'crawler_0', 'crawler_1', 'brute_0', 'brute_1',
  'boss_queen_0', 'boss_queen_1', 'boss_colossus_0', 'boss_colossus_1', 'boss_overmind_0', 'boss_overmind_1',
  'dart_0', 'dart_1', 'broodsac_0', 'broodsac_1', 'burrower_0', 'burrower_1', 'shellback_0', 'shellback_1', 'boss_matriarch_0', 'boss_matriarch_1', 'boss_titan_0', 'boss_titan_1', 'boss_devourer_0', 'boss_devourer_1',
  'pod', 'pylon', 'logo', 'bg_deck', 'bg_wastes', 'bg_hive',
  'icon_pulse', 'icon_twin', 'icon_flamer', 'icon_plasma', 'icon_rockets', 'icon_rail', 'icon_tesla',
];
const FLASH_NAMES = ['trooper_0', 'skitter_0', 'skitter_1', 'spitter_0', 'spitter_1', 'crawler_0', 'crawler_1', 'brute_0', 'brute_1',
  'boss_queen_0', 'boss_queen_1', 'boss_colossus_0', 'boss_colossus_1', 'boss_overmind_0', 'boss_overmind_1', 'pod',
  'dart_0', 'dart_1', 'broodsac_0', 'broodsac_1', 'burrower_0', 'burrower_1', 'shellback_0', 'shellback_1', 'boss_matriarch_0', 'boss_matriarch_1', 'boss_titan_0', 'boss_titan_1', 'boss_devourer_0', 'boss_devourer_1'];

// enemy variants: recoloured copies of rendered models (name: [base sprite, canvas filter]).
// Every enemy now has its own Tripo model, so this is empty; kept for quick experiments.
const VARIANTS = {};
// sector IV-VI backgrounds: recoloured copies of the Blender scenes (single images, no frames)
const BG_VARIANTS = {
  bg_cryo:    ['bg_wastes', 'hue-rotate(170deg) saturate(0.7) brightness(1.1)'],
  bg_foundry: ['bg_deck',   'hue-rotate(-170deg) saturate(1.5) brightness(0.95)'],
  bg_void:    ['bg_hive',   'hue-rotate(-140deg) saturate(1.2) brightness(0.9)'],
};

const Assets = {
  img: {}, flash: {}, _glow: {},

  load(onProgress) {
    let done = 0;
    return Promise.all(SPRITE_NAMES.map(n => new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => { this.img[n] = im; onProgress && onProgress(++done / SPRITE_NAMES.length); res(); };
      im.onerror = () => rej(new Error('missing sprite ' + n));
      im.src = 'assets/sprites/' + n + '.png';
    }))).then(() => {
      for (const [name, [base, filter]] of Object.entries(VARIANTS)) {
        for (const f of [0, 1]) {
          const src = this.img[base + '_' + f], c = document.createElement('canvas');
          c.width = src.width; c.height = src.height;
          const x = c.getContext('2d'); x.filter = filter; x.drawImage(src, 0, 0);
          this.img[name + '_' + f] = c;
          FLASH_NAMES.push(name + '_' + f);
        }
      }
      for (const [name, [base, filter]] of Object.entries(BG_VARIANTS)) {
        const src = this.img[base], c = document.createElement('canvas');
        c.width = src.width; c.height = src.height;
        const x = c.getContext('2d'); x.filter = filter; x.drawImage(src, 0, 0);
        this.img[name] = c;
      }
      for (const n of FLASH_NAMES) this.flash[n] = this.tinted(this.img[n], 'rgba(255,255,255,0.85)');
    });
  },

  // trooper sprite recoloured for the chosen skin (cached)
  skinned(name, skinId) {
    if (!skinId || skinId === 'standard') return this.img[name];
    const key = name + '@' + skinId;
    if (this.img[key]) return this.img[key];
    const sk = SKINS.find(s => s.id === skinId), src = this.img[name];
    if (!sk || !src) return src;
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const x = c.getContext('2d'); x.filter = sk.filter; x.drawImage(src, 0, 0);
    return (this.img[key] = c);
  },

  tinted(img, color) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    x.globalCompositeOperation = 'source-atop';
    x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
    return c;
  },

  // soft radial glow dot of a colour, cached
  glow(color) {
    let g = this._glow[color];
    if (g) return g;
    const key = color;
    if (color.length === 4) color = '#' + color[1] + color[1] + color[2] + color[2] + color[3] + color[3];
    g = document.createElement('canvas');
    g.width = g.height = 64;
    const x = g.getContext('2d');
    const r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, '#ffffff');
    r.addColorStop(0.18, color);
    r.addColorStop(0.5, color + '55');
    r.addColorStop(1, color + '00');
    x.fillStyle = r; x.fillRect(0, 0, 64, 64);
    return (this._glow[key] = g);
  },
};
