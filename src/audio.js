'use strict';
// Sound: ElevenLabs-generated samples (assets/audio) with the original WebAudio synth as a fallback
// for any sound whose file is missing or still loading.

// len: seconds kept after the sound's onset (the generated takes are 2-6 s long), vol: playback gain.
const SAMPLES = {
  shoot0: { len: 0.28, vol: 0.30 }, shoot1: { len: 0.28, vol: 0.30 }, shoot2: { len: 0.4, vol: 0.34 },
  shoot3: { len: 0.4, vol: 0.34 },  shoot4: { len: 0.35, vol: 0.32 },
  pop: { len: 0.35, vol: 0.55 }, boom: { len: 1.2, vol: 0.8 }, hurt: { len: 0.5, vol: 0.45 },
  gateGood: { len: 0.9, vol: 0.7 }, gateBad: { len: 0.8, vol: 0.7 }, upgrade: { len: 2.5, vol: 0.8 },
  roar: { len: 3.5, vol: 0.9 }, bossDie: { len: 3.0, vol: 0.9 }, click: { len: 0.15, vol: 0.6 },
  flame: { len: 0.22, vol: 0.26 }, rocket: { len: 0.5, vol: 0.42 },
  win: { len: 8, vol: 0.9 },
};
const VOICE_LINES = ['deploy', 'boss', 'weak', 'bossdown', 'win', 'lose', 'supply', 'weapon', 'army', 'losses'];
// per-sector battle tracks
const MUSIC_FILES = { menu: 'music_menu', s0: 'music_battle', s1: 'music_wastes', s2: 'music_hive', s3: 'music_cryo', s4: 'music_foundry', s5: 'music_void', boss: 'music_boss' };


const Sfx = {
  ctx: null, master: null, sfxBus: null, musicBus: null, noiseBuf: null,
  muted: false, last: {}, music: null, buf: {}, tracks: {}, vol: { music: 1, sfx: 1 },

  // Call from input handlers. Chrome only lets audio start on a real activation (a click, a tap or a
  // non-modifier key), so skip events that are not one, e.g. Ctrl/Shift/Alt presses.
  init() {
    const ua = navigator.userActivation;
    if (ua && !ua.isActive) return;
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(c.destination);
    this.sfxBus = c.createGain(); this.sfxBus.gain.value = 0.55 * this.vol.sfx; this.sfxBus.connect(this.master);
    this.musicBus = c.createGain(); this.musicBus.gain.value = 0.32 * this.vol.music; this.musicBus.connect(this.master);
    const len = c.sampleRate;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.loadSamples(); this.loadVoice();
  },

  async loadSamples() {
    await Promise.all(Object.entries(SAMPLES).map(async ([name, cfg]) => {
      try {
        const res = await fetch('assets/audio/' + name + '.mp3');
        if (!res.ok) return;
        this.buf[name] = this.trim(await this.ctx.decodeAudioData(await res.arrayBuffer()), cfg.len);
      } catch (e) { /* keep the synth version */ }
    }));
  },

  // Cut the leading silence, keep `len` seconds, fade the tail out and normalise the peak.
  trim(b, len) {
    const sr = b.sampleRate, chans = b.numberOfChannels;
    let pk = 0;
    for (let c = 0; c < chans; c++) for (const v of b.getChannelData(c)) pk = Math.max(pk, Math.abs(v));
    const d0 = b.getChannelData(0);
    let on = 0;
    while (on < d0.length && Math.abs(d0[on]) < pk * 0.08) on++;
    on = Math.max(0, on - Math.floor(sr * 0.004));
    const n = Math.max(1, Math.min(d0.length - on, Math.floor(len * sr)));
    const out = this.ctx.createBuffer(chans, n, sr), fade = Math.floor(n * 0.35), g = 0.9 / (pk || 1);
    for (let c = 0; c < chans; c++) {
      const src = b.getChannelData(c), dst = out.getChannelData(c);
      for (let i = 0; i < n; i++) dst[i] = src[on + i] * g * (i > n - fade ? (n - i) / fade : 1);
    }
    return out;
  },

  sample(name) {
    const b = this.buf[name];
    if (!b) return false;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = b;
    if (name.startsWith('shoot') || name === 'pop' || name === 'hurt') s.playbackRate.value = 0.93 + Math.random() * 0.14;
    g.gain.value = SAMPLES[name].vol;
    s.connect(g); g.connect(this.sfxBus); s.start();
    return true;
  },

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  },

  tone(freq, dur, type = 'square', vol = 0.2, slide = null, delay = 0, bus = null) {
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(bus || this.sfxBus);
    o.start(t); o.stop(t + dur + 0.02);
  },

  noise(dur, vol = 0.3, freq = 1200, q = 1, delay = 0, type = 'lowpass', slide = null, bus = null) {
    const c = this.ctx, t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (slide) f.frequency.exponentialRampToValueAtTime(slide, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f); f.connect(g); g.connect(bus || this.sfxBus);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  },

  ready() { return this.ctx && this.ctx.state === 'running'; },

  play(name) {
    if (!this.ready() || this.muted) return;
    const now = this.ctx.currentTime;
    const gap = { pop: 0.035, shoot0: 0.07, shoot1: 0.07, shoot2: 0.07, shoot3: 0.07, shoot4: 0.07, hurt: 0.06, spit: 0.08, boom: 0.06, flame: 0.1, rocket: 0.12 }[name] || 0.02;
    if (this.last[name] && now - this.last[name] < gap) return;
    this.last[name] = now;
    if (name === 'win' || name === 'lose') { this.stopMusic(); this.hold = this.ctx.currentTime + 3; }
    if (this.sample(name)) return;
    const r = () => 0.9 + Math.random() * 0.2;
    switch (name) {
      case 'shoot0': this.tone(880 * r(), 0.07, 'square', 0.05, 440); break;
      case 'shoot1': this.tone(1100 * r(), 0.06, 'square', 0.045, 600); this.tone(740, 0.06, 'square', 0.03, 380, 0.02); break;
      case 'shoot2': this.tone(520 * r(), 0.12, 'sawtooth', 0.05, 160); this.noise(0.08, 0.04, 3000); break;
      case 'shoot3': this.tone(1800 * r(), 0.12, 'sawtooth', 0.04, 220); this.noise(0.1, 0.05, 6000, 1, 0, 'highpass'); break;
      case 'shoot4': this.noise(0.1, 0.07, 4000, 4, 0, 'bandpass', 900); this.tone(2400 * r(), 0.05, 'square', 0.02, 1200); break;
      case 'flame': this.noise(0.16, 0.07, 900 * r(), 0.8, 0, 'lowpass', 300); this.noise(0.1, 0.03, 3000, 1, 0, 'highpass'); break;
      case 'rocket': this.noise(0.25, 0.08, 1400, 2, 0, 'bandpass', 400); this.tone(160 * r(), 0.18, 'sawtooth', 0.05, 70); break;
      case 'pop': this.noise(0.12, 0.16, 900 * r(), 1, 0, 'lowpass', 200); this.tone(220 * r(), 0.08, 'triangle', 0.08, 80); break;
      case 'boom': this.noise(0.45, 0.35, 700, 1, 0, 'lowpass', 60); this.tone(90, 0.35, 'sine', 0.3, 30); break;
      case 'hurt': this.tone(300 * r(), 0.12, 'sawtooth', 0.1, 90); this.noise(0.08, 0.1, 2000); break;
      case 'spit': this.noise(0.18, 0.12, 1800, 3, 0, 'bandpass', 500); break;
      case 'flip': [660, 880, 1320].forEach((f, i) => this.tone(f, 0.12, 'triangle', 0.12, null, i * 0.05)); break;
      case 'gateGood': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, 'square', 0.08, null, i * 0.045)); break;
      case 'gateBad': [400, 300, 200].forEach((f, i) => this.tone(f, 0.2, 'sawtooth', 0.1, f * 0.8, i * 0.07)); break;
      case 'upgrade': [392, 523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.22, 'square', 0.07, null, i * 0.05)); this.noise(0.5, 0.08, 5000, 1, 0, 'highpass'); break;
      case 'boss': for (let i = 0; i < 3; i++) this.tone(110, 0.35, 'sawtooth', 0.18, 55, i * 0.45); break;
      case 'roar': this.noise(0.7, 0.25, 400, 2, 0, 'bandpass', 120); this.tone(70, 0.6, 'sawtooth', 0.15, 40); break;
      case 'cannon': this.noise(0.3, 0.3, 500, 1, 0, 'lowpass', 80); this.tone(140, 0.2, 'square', 0.15, 50); break;
      case 'warn': [0, 0.18, 0.36].forEach(d => this.tone(980, 0.12, 'square', 0.08, null, d)); break;
      case 'blast': this.noise(0.8, 0.45, 2500, 1, 0, 'lowpass', 60); this.tone(60, 0.7, 'sine', 0.35, 25); break;
      case 'bossDie': for (let i = 0; i < 6; i++) { this.noise(0.6, 0.3, 900, 1, i * 0.3, 'lowpass', 50); } this.tone(200, 2.0, 'sawtooth', 0.15, 30); break;
      case 'win': [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.25, 'square', 0.08, null, i * 0.11)); break;
      case 'lose': [392, 349, 311, 262, 196].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.14, null, i * 0.18)); break;
      case 'click': this.tone(1400, 0.05, 'square', 0.06, 900); break;
      case 'buy': [784, 1175].forEach((f, i) => this.tone(f, 0.12, 'square', 0.08, null, i * 0.06)); break;
      case 'deny': this.tone(160, 0.18, 'square', 0.1, 120); break;
    }
  },

  // ------------------------------------------------------------ commander voice
  // Full-length lines, one at a time. A higher prio interrupts a lower one; otherwise a line
  // is dropped if another is still playing or one finished less than 3 s ago.
  voiceOn: true, vbuf: {}, vcur: null, vlast: -99,
  async loadVoice() {
    await Promise.all(VOICE_LINES.map(async name => {
      try {
        const res = await fetch('assets/audio/vo_' + name + '.mp3');
        if (res.ok) this.vbuf[name] = await this.ctx.decodeAudioData(await res.arrayBuffer());
      } catch (e) { /* no line */ }
    }));
  },
  voice(name, prio = 0) {
    if (!this.ready() || this.muted || !this.voiceOn) return;
    const b = this.vbuf[name], now = this.ctx.currentTime;
    if (!b) return;
    if (this.vcur && now < this.vcur.end) { if (prio <= this.vcur.prio) return; try { this.vcur.src.stop(); } catch (e) {} }
    else if (prio === 0 && now - this.vlast < 3) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = b; g.gain.value = 1.5 * this.vol.sfx;
    s.connect(g); g.connect(this.master); s.start();
    this.vcur = { src: s, prio, end: now + b.duration };
    this.vlast = now + b.duration;
    // duck the music under the line
    const mg = this.musicBus.gain, base = 0.32 * this.vol.music;
    mg.cancelScheduledValues(now); mg.setTargetAtTime(base * 0.45, now, 0.05); mg.setTargetAtTime(base, now + b.duration, 0.3);
  },

  // volume settings, 0..1 each (applied now if audio is running, else at init)
  setVolumes(music, sfx) {
    this.vol = { music, sfx };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicBus.gain.setTargetAtTime(0.32 * music, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(0.55 * sfx, t, 0.05);
  },

  // ------------------------------------------------------------ music
  // A small step sequencer: bass, arpeggio, pad stab and drums, one pattern per mood.
  playMusic(mood) {
    if (!this.ready()) return;
    if (this.music && this.music.mood === mood) return;
    this.stopMusic();
    const file = MUSIC_FILES[mood];
    if (file) {
      // Long tracks stream through an <audio> element instead of being decoded into memory.
      let t = this.tracks[file];
      if (!t) {
        const el = new Audio('assets/audio/' + file + '.mp3');
        el.loop = true; el.preload = 'auto';
        const g = this.ctx.createGain(); g.gain.value = 0;
        this.ctx.createMediaElementSource(el).connect(g); g.connect(this.musicBus);
        t = this.tracks[file] = { el, g, ok: true };
        el.addEventListener('error', () => { t.ok = false; });
      }
      if (t.ok) {
        const now = this.ctx.currentTime;
        t.g.gain.cancelScheduledValues(now); t.g.gain.setValueAtTime(0, now); t.g.gain.linearRampToValueAtTime(1.6, now + 1.2);
        if (mood !== 'boss' && t.el.paused) t.el.currentTime = 0;
        if (mood === 'boss') t.el.currentTime = 0;
        t.el.play().catch(() => {});
        this.music = { mood, track: t };
        return;
      }
    }
    const songs = {
      menu:   { bpm: 96,  root: 45, scale: [0, 3, 7, 10, 12, 15], prog: [0, -4, -2, -5], drums: 'soft' },
      s0:     { bpm: 124, root: 45, scale: [0, 3, 5, 7, 10, 12], prog: [0, 0, -4, -2], drums: 'drive' },
      s1:     { bpm: 132, root: 40, scale: [0, 1, 5, 7, 8, 12],  prog: [0, 1, 0, -4], drums: 'drive' },
      s2:     { bpm: 140, root: 42, scale: [0, 3, 6, 7, 10, 12], prog: [0, -2, -4, -5], drums: 'drive' },
      boss:   { bpm: 150, root: 38, scale: [0, 1, 3, 6, 7, 10],  prog: [0, 0, 1, -1], drums: 'heavy' },
    };
    const S = songs[mood] || songs.menu;
    const m = this.music = { mood, step: 0, next: this.ctx.currentTime + 0.05, S, timer: null };
    const midi = n => 440 * Math.pow(2, (n - 69) / 12);
    const step = 60 / S.bpm / 4;
    const arp = [0, 2, 4, 2, 5, 4, 2, 1];
    const tick = () => {
      if (this.music !== m) return;
      while (m.next < this.ctx.currentTime + 0.15) {
        const i = m.step, bar = Math.floor(i / 16) % 4, s = i % 16, d = m.next - this.ctx.currentTime;
        const base = S.root + S.prog[bar];
        if (s % 4 === 0 || (S.drums !== 'soft' && s % 4 === 3 && s !== 15)) this.tone(midi(base), step * 2.2, 'sawtooth', 0.12, midi(base) * 0.98, d, this.musicBus);
        if (S.drums !== 'soft' || s % 2 === 0) {
          const nn = base + 24 + S.scale[arp[(i + bar) % 8] % S.scale.length];
          this.tone(midi(nn), step * 0.9, 'square', S.drums === 'soft' ? 0.035 : 0.045, null, d, this.musicBus);
        }
        if (s === 0) [0, 3, 7].forEach(k => this.tone(midi(base + 12 + k), step * 12, 'triangle', 0.03, null, d, this.musicBus));
        if (S.drums !== 'soft') {
          if (s % 4 === 0) { this.tone(150, 0.15, 'sine', 0.35, 40, d, this.musicBus); }
          if (s % 8 === 4) this.noise(0.15, 0.18, 2500, 1, d, 'bandpass', null, this.musicBus);
          if (s % 2 === 1) this.noise(0.04, 0.06, 8000, 1, d, 'highpass', null, this.musicBus);
          if (S.drums === 'heavy' && s % 4 === 2) this.tone(120, 0.1, 'sine', 0.25, 40, d, this.musicBus);
        } else if (s % 8 === 0) this.noise(0.3, 0.03, 6000, 1, d, 'highpass', null, this.musicBus);
        m.next += step; m.step++;
      }
    };
    m.timer = setInterval(tick, 40);
    tick();
  },

  stopMusic() {
    if (!this.music) return;
    if (this.music.track) {
      const t = this.music.track, now = this.ctx.currentTime;
      t.g.gain.cancelScheduledValues(now); t.g.gain.setValueAtTime(t.g.gain.value, now); t.g.gain.linearRampToValueAtTime(0, now + 0.6);
      setTimeout(() => { if (!this.music || this.music.track !== t) t.el.pause(); }, 700);
    } else clearInterval(this.music.timer);
    this.music = null;
  },
};
