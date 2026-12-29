import { saveSettings } from '../storage.js';

let settingsRef = null;

export function bindAudioSettings(settings) {
  settingsRef = settings;
  sfx.enabled = Boolean(settings?.sound);
}

/* =========================================================================
   AUDIO STADE (Foule continue + réactions + contrôle / passe / tir / filet)
   ========================================================================= */
export const sfx = {
  enabled: true,
  ctx: null, pinkLoop: null, whiteBurst: null, crowdSource: null, crowdGain: null, crowdTarget: 0,

  ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (!this.pinkLoop) {
      const sr = this.ctx.sampleRate, len = sr * 3;
      const buf = this.ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.08;
        b6 = w * 0.115926;
      }
      const fade = Math.floor(sr * 0.08);
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        d[i] = d[i] * k + d[len - fade + i] * (1 - k);
      }
      this.pinkLoop = buf;
    }
    if (!this.whiteBurst) {
      const sr = this.ctx.sampleRate, len = Math.floor(sr * 0.4);
      const buf = this.ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.whiteBurst = buf;
    }
    this.ensureCrowdBed();
    return this.ctx;
  },

  ensureCrowdBed() {
    if (!this.ctx || !this.pinkLoop || this.crowdSource) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkLoop; src.loop = true;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 920;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 460; bp.Q.value = 1.1; bp.gain.value = 5;
    const g = this.ctx.createGain(); g.gain.value = 0.0001;
    src.connect(lp); lp.connect(bp); bp.connect(g); g.connect(this.ctx.destination);
    src.start();
    this.crowdSource = src; this.crowdGain = g;
    this.setCrowdLevel(this.crowdTarget);
  },

  setCrowdLevel(level) {
    this.crowdTarget = level;
    if (!this.crowdGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    const target = this.enabled ? Math.max(0.0001, level) : 0.0001;
    this.crowdGain.gain.cancelScheduledValues(now);
    this.crowdGain.gain.setTargetAtTime(target, now, 0.25);
  },

  setEnabled(on) {
    this.enabled = on;
    if (settingsRef) {
      settingsRef.sound = on;
      saveSettings(settingsRef);
    }
    if (on) { this.ensure(); this.setCrowdLevel(this.crowdTarget); }
    else this.setCrowdLevel(0);
  },

  crowdReact(type) {
    const ctx = this.ensure();
    if (!ctx || !this.pinkLoop) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.pinkLoop; src.loop = true;
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass';
    const g = ctx.createGain();
    let dur = 0.65;

    if (type === 'DRIBBLE') {
      dur = 0.55; f1.Q.value = 2.6;
      f1.frequency.setValueAtTime(460, now); f1.frequency.exponentialRampToValueAtTime(760, now + 0.18); f1.frequency.exponentialRampToValueAtTime(520, now + dur);
      g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.18, now + 0.12); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    } else if (type === 'SHOT') {
      dur = 0.5; f1.Q.value = 2.1;
      f1.frequency.setValueAtTime(420, now); f1.frequency.exponentialRampToValueAtTime(700, now + 0.25);
      g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.2, now + 0.14); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    } else if (type === 'MISS') {
      dur = 0.85; f1.Q.value = 2.8;
      f1.frequency.setValueAtTime(660, now); f1.frequency.exponentialRampToValueAtTime(320, now + dur);
      g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.22, now + 0.08); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    } else if (type === 'GOAL') {
      dur = 2.1; f1.type = 'lowpass';
      f1.frequency.setValueAtTime(1650, now); f1.frequency.exponentialRampToValueAtTime(950, now + dur);
      g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.45, now + 0.14); g.gain.setValueAtTime(0.38, now + 0.85); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    } else if (type === 'CONCEDE') {
      dur = 1.45; f1.Q.value = 1.6;
      f1.frequency.setValueAtTime(540, now); f1.frequency.exponentialRampToValueAtTime(260, now + dur);
      g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.28, now + 0.12); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    }
    src.connect(f1); f1.connect(g); g.connect(ctx.destination);
    src.start(now, Math.random() * 1.5); src.stop(now + dur + 0.05);
  },

  ballKick(fStart, fEnd, bodyDur, bodyVol, slapFreq, slapVol) {
    const ctx = this.ensure();
    if (!ctx || !this.whiteBurst) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator(), og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(fStart, now); osc.frequency.exponentialRampToValueAtTime(fEnd, now + bodyDur);
    og.gain.setValueAtTime(bodyVol, now); og.gain.exponentialRampToValueAtTime(0.001, now + bodyDur);
    osc.connect(og); og.connect(ctx.destination); osc.start(now); osc.stop(now + bodyDur + 0.02);

    const ns = ctx.createBufferSource(); ns.buffer = this.whiteBurst;
    const filt = ctx.createBiquadFilter(); filt.type = 'bandpass'; filt.frequency.setValueAtTime(slapFreq, now); filt.Q.value = 1.2;
    const ng = ctx.createGain(); ng.gain.setValueAtTime(slapVol, now); ng.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
    ns.connect(filt); filt.connect(ng); ng.connect(ctx.destination); ns.start(now); ns.stop(now + 0.06);
  },

  control() { this.ballKick(128, 60, 0.055, 0.11, 410, 0.055); },
  pass() { this.ballKick(185, 76, 0.085, 0.22, 920, 0.11); },
  lob() { this.ballKick(215, 92, 0.10, 0.21, 1280, 0.12); },
  shot() { this.ballKick(160, 42, 0.16, 0.42, 1180, 0.22); this.crowdReact('SHOT'); },
  net() {
    const ctx = this.ensure();
    if (!ctx || !this.whiteBurst) return;
    const now = ctx.currentTime;
    [0, 0.09].forEach((offset, idx) => {
      const ns = ctx.createBufferSource(); ns.buffer = this.whiteBurst;
      const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.setValueAtTime(idx === 0 ? 2400 : 1750, now + offset); hp.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.22 : 0.13, now + offset + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);
      ns.connect(hp); hp.connect(g); g.connect(ctx.destination);
      ns.start(now + offset); ns.stop(now + offset + 0.2);
    });
  },
  tackle() {
    const ctx = this.ensure();
    if (!ctx || !this.whiteBurst) return;
    const now = ctx.currentTime;
    const ns = ctx.createBufferSource(); ns.buffer = this.whiteBurst;
    const lp = ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.setValueAtTime(680, now); lp.frequency.exponentialRampToValueAtTime(240, now + 0.22);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.14, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    ns.connect(lp); lp.connect(g); g.connect(ctx.destination); ns.start(now); ns.stop(now + 0.26);
    this.ballKick(110, 52, 0.08, 0.16, 380, 0.07);
  },
  save() { this.ballKick(150, 65, 0.09, 0.22, 760, 0.18); },
  whistle(long = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime, dur = long ? 0.46 : 0.2;
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), lfo = ctx.createOscillator(), lfoGain = ctx.createGain(), g = ctx.createGain();
    o1.type = 'sine'; o2.type = 'triangle';
    o1.frequency.setValueAtTime(2740, now); o2.frequency.setValueAtTime(2890, now);
    lfo.frequency.value = 30; lfoGain.gain.value = 0.015;
    g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.045, now + 0.025);
    g.gain.setValueAtTime(0.042, now + dur - 0.05); g.gain.exponentialRampToValueAtTime(0.0005, now + dur);
    lfo.connect(lfoGain); lfoGain.connect(g.gain);
    o1.connect(g); o2.connect(g); g.connect(ctx.destination);
    o1.start(now); o2.start(now); lfo.start(now);
    o1.stop(now + dur + 0.02); o2.stop(now + dur + 0.02); lfo.stop(now + dur + 0.02);
  },
  goal() { this.net(); setTimeout(() => this.crowdReact('GOAL'), 70); },
  concede() { this.net(); setTimeout(() => this.crowdReact('CONCEDE'), 70); },
};

window.addEventListener('pointerdown', () => { if (sfx.enabled) sfx.ensure(); }, { passive: true });
