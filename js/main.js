import {
  loadSettings,
  saveSettings,
  loadCareerSlot,
  exportCareerJson,
  importCareerJson,
} from './storage.js';
import { initPWA } from './pwa.js';
import { initCareerUI, openCareerScreen, returnToCareerFromMatch } from './career/ui.js';
import { recordCareerMatchResult } from './career/state.js';
import { WEATHER_TYPES, COUNTRIES, COUNTRY_ORDER, NAME_POOLS, getAllClubsFlat } from './data/countries.js';
import { computeTactics, resetTacticsAI } from './tacticsAI.js';

/* =========================================================================
   PARAMÈTRES UTILISATEUR & PWA
   ========================================================================= */
const settings = loadSettings();
if (![8, 9, 11].includes(Number(settings.teamSize))) settings.teamSize = 9;
else settings.teamSize = Number(settings.teamSize);

initPWA({
  bannerEl: document.getElementById('installBanner'),
  textEl: document.getElementById('installText'),
  installBtn: document.getElementById('installBtn'),
  closeBtn: document.getElementById('installCloseBtn'),
});

/* =========================================================================
   AUDIO STADE (Foule continue + réactions + contrôle / passe / tir / filet)
   ========================================================================= */
const sfx = {
  enabled: settings.sound,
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
    this.enabled = on; settings.sound = on; saveSettings(settings);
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

const HALF_L = 52.5, HALF_W = 34.0, GOAL_HALF_W = 4.7;
let PLAYER_RADIUS = 1.65;

const FORMATION_DROPS = {
  '433': { h9: [2, 3], h8: [2, 3, 6], a9: [8, 10], a8: [8, 9, 10] },
  '442': { h9: [2, 3], h8: [2, 3, 6], a9: [9, 10], a8: [6, 9, 10] },
  '532': { h9: [2, 4], h8: [2, 3, 4], a9: [9, 10], a8: [7, 9, 10] },
  '4231': { h9: [2, 3], h8: [2, 3, 6], a9: [8, 10], a8: [8, 9, 10] },
  '541': { h9: [2, 4], h8: [2, 3, 4], a9: [6, 9], a8: [6, 9, 10] },
  '442_DIAMOND': { h9: [2, 3], h8: [2, 3, 5], a9: [9, 10], a8: [8, 9, 10] },
  '415': { h9: [2, 3], h8: [2, 3, 5], a9: [8, 10], a8: [8, 9, 10] },
};
const CENTER_SLOTS = {
  '442_h8': 7,
  '442_a8': 7,
  '4231_h8': 5,
};

function getTeamSize() {
  const n = Number(settings.teamSize);
  return [8, 9, 11].includes(n) ? n : 9;
}
function getFormationPoint(formId, i, isAway) {
  const shape = BASE_SHAPES[formId] || BASE_SHAPES['433'];
  const [bx, by] = shape[i] || [0, 0];
  const key = `${formId}_${isAway ? 'a' : 'h'}${getTeamSize()}`;
  return [bx, CENTER_SLOTS[key] === i ? 0 : by];
}
function syncPlayerRadius() {
  const sz = getTeamSize();
  PLAYER_RADIUS = sz === 8 ? 1.65 : sz === 9 ? 1.82 : 2.05;
}
function applyActiveTeamSize() {
  syncPlayerRadius();
  if (game.tuto.active) return;
  const sz = getTeamSize();
  const hDrops = new Set(sz === 11 ? [] : ((FORMATION_DROPS[game.homeFormation] || FORMATION_DROPS['433'])[`h${sz}`] || []));
  const aDrops = new Set(sz === 11 ? [] : ((FORMATION_DROPS[game.awayFormation] || FORMATION_DROPS['442'])[`a${sz}`] || []));

  game.home.forEach((p, i) => { p.hidden = i !== 0 && hDrops.has(i); });
  game.away.forEach((p, i) => { p.hidden = i !== 0 && aDrops.has(i); });

  if (game.ball.ownerId) {
    const owner = game.home.find((p) => p.id === game.ball.ownerId);
    if (owner) owner.hidden = false;
  }
}
syncPlayerRadius();

const TUTO_STEPS = [
  {
    id: 'PASS',
    title: 'Faire une passe',
    desc: 'Touche directement ton coéquipier pour lui faire une passe au sol instantanée (même vers l\'arrière ou sur le côté).',
    hud: 'Touche ton coéquipier pour lui passer le ballon',
  },
  {
    id: 'LOB',
    title: 'La passe lobée',
    desc: 'Un défenseur bloque la trajectoire au sol. Touche deux fois rapidement ton coéquipier pour lui envoyer une passe lobée par-dessus.',
    hud: 'Double tap rapide sur ton coéquipier pour lober',
  },
  {
    id: 'CALL_AND_PASS',
    title: 'Appel + Profondeur',
    desc: 'Fais d\'abord courir ton coéquipier en glissant ton doigt vers le haut directement sur lui. Dès qu\'il s\'élance, touche-le pour lancer la passe devant sa course !',
    hud: '1. Glisse vers le haut sur ton coéquipier',
  },
  {
    id: 'STOP',
    title: 'S\'arrêter net',
    desc: 'Ton joueur remonte le terrain avec le ballon. Touche simplement l\'écran une fois pour qu\'il s\'arrête net et temporise.',
    hud: 'Touche une fois l\'écran pour t\'arrêter',
  },
  {
    id: 'SPRINT',
    title: 'Accélérer',
    desc: 'Touche l\'écran deux fois rapidement et garde ton doigt appuyé au deuxième contact pour faire sprinter ton joueur.',
    hud: '2 appuis rapides en gardant le doigt posé',
  },
  {
    id: 'DRIBBLE',
    title: 'Éliminer 2 défenseurs',
    desc: 'Deux défenseurs arrivent l\'un après l\'autre ! Fais glisser ton doigt à gauche ou à droite juste devant le premier, puis recommence devant le second.',
    hud: 'Glisse à gauche ou à droite devant le 1er défenseur (0/2)',
  },
  {
    id: 'ONE_TWO',
    title: 'Le une-deux',
    desc: 'Garde un doigt posé n\'importe où sur l\'écran et touche ton coéquipier avec un autre doigt : ton joueur passe et file en appel. Remets-lui ensuite le ballon dans sa course !',
    hud: '1 doigt maintenu + touche le coéquipier',
  },
  {
    id: 'SHOT',
    title: 'Tirer au but',
    desc: 'Tu es seul face au gardien ! Glisse ton doigt vers le coin du but que tu vises. Un mouvement court assure un tir placé ; un mouvement long frappe plus fort, mais peut sortir du cadre.',
    hud: 'Glisse ton doigt vers un coin du but',
  },
];

const FORMATIONS = [
  { id: '433', label: '4-3-3' }, { id: '442', label: '4-4-2' }, { id: '532', label: '5-3-2' },
  { id: '4231', label: '4-2-3-1' }, { id: '541', label: '5-4-1' }, { id: '442_DIAMOND', label: '4-4-2 ♦' }, { id: '415', label: '4-1-5' },
];
const STRATEGIES = [
  { id: 'LOW_BLOCK', label: 'Bloc bas', press: 0.25, lineShift: -12, defBonus: 9 },
  { id: 'BALANCED', label: 'Équilibré', press: 0.65, lineShift: 0, defBonus: 0 },
  { id: 'HIGH_PRESS', label: 'Pressing haut', press: 1.0, lineShift: 14, defBonus: -4 },
  { id: 'ALL_IN', label: 'All-In', press: 1.2, lineShift: 22, defBonus: -9 },
];
const BASE_SHAPES = {
  '433': [[-49,0],[-32,-22],[-34,-8],[-34,8],[-32,22],[-10,-16],[-14,0],[-10,16],[16,-24],[28,0],[16,24]],
  '442': [[-49,0],[-32,-22],[-34,-8],[-34,8],[-32,22],[-8,-24],[-12,-8],[-12,8],[-8,24],[24,-10],[24,10]],
  '532': [[-49,0],[-20,-26],[-35,-12],[-37,0],[-35,12],[-20,26],[-10,-14],[-14,0],[-10,14],[26,-9],[26,9]],
  '4231': [[-49,0],[-32,-22],[-34,-8],[-34,8],[-32,22],[-18,-11],[-18,11],[6,0],[16,-24],[30,0],[16,24]],
  '541': [[-50,0],[-24,-25],[-38,-13],[-40,0],[-38,13],[-24,25],[-14,-22],[-18,-8],[-18,8],[-14,22],[16,0]],
  '442_DIAMOND': [[-49,0],[-32,-22],[-34,-8],[-34,8],[-32,22],[-22,0],[-10,-18],[-10,18],[6,0],[26,-9],[26,9]],
  '415': [[-49,0],[-24,-22],[-28,-8],[-28,8],[-24,22],[-14,0],[12,-20],[12,20],[26,-24],[34,0],[26,24]],
};
const ROLES = ['GK', 'DG', 'DC', 'DC', 'DD', 'MC', 'MDC', 'MOC', 'AG', 'BU', 'AD'];

const PRESET_TEAMS = {
  ESP: {
    id: 'ESP', name: 'Espagne', short: 'ESP', formation: '433', stratIdx: 3, style: 'Offensif · 4-3-3',
    homeKit: { name: 'Rouge', shirt: '#c81e2b', trim: '#facc15', shorts: '#1d3557', socks: '#c81e2b', num: '#ffffff' },
    awayKit: { name: 'Jaune', shirt: '#facc15', trim: '#c81e2b', shorts: '#c81e2b', socks: '#facc15', num: '#18181b' },
    players: [['Baeza',1,88],['Linares',3,84],['Peinado',4,83],['Cifuentes',5,84],['Torrejon',2,87],['Aranda',8,89],['Cebrian',16,91],['Noguera',6,85],['Urrutia',19,88],['Galindo',9,84],['Alemany',11,87]],
    bench: [['Quirante',13,85],['Mendoza',12,85],['Riera',10,87],['Fajardo',21,82],['Lamas',20,82]],
  },
  ITA: {
    id: 'ITA', name: 'Italie', short: 'ITA', formation: '532', stratIdx: 0, style: 'Défensif · 5-3-2',
    homeKit: { name: 'Bleu', shirt: '#1b56b3', trim: '#ffffff', shorts: '#f8fafc', socks: '#1b56b3', num: '#ffffff' },
    awayKit: { name: 'Blanc', shirt: '#f5f5f4', trim: '#1b56b3', shorts: '#1b56b3', socks: '#f5f5f4', num: '#1b56b3' },
    players: [['Ferri',1,89],['Lombardo',3,86],['Rinaldi',23,88],['Galli',4,84],['Santini',5,85],['Cattaneo',13,82],['Ferretti',18,88],['Moretti',8,83],['Bellini',16,83],['Sartori',9,83],['Contini',14,85]],
    bench: [['Gallo',12,84],['Rizzi',2,83],['Baroni',6,82],['De Santis',10,82],['Fontana',19,82]],
  },
  ENG: {
    id: 'ENG', name: 'Angleterre', short: 'ENG', formation: '442_DIAMOND', stratIdx: 2, style: 'Pressing · 4-4-2 ♦',
    homeKit: { name: 'Blanc', shirt: '#f8fafc', trim: '#cf142b', shorts: '#1e293b', socks: '#f8fafc', num: '#111827' },
    awayKit: { name: 'Rouge', shirt: '#b91c1c', trim: '#f8fafc', shorts: '#f8fafc', socks: '#b91c1c', num: '#ffffff' },
    players: [['Aldridge',1,85],['Bramwell',3,83],['Harwood',5,86],['Whitaker',6,84],['Cromwell',2,86],['Ashford',4,88],['Langley',16,83],['Barrow',11,88],['Thornton',10,90],['Hargrave',9,90],['Waverly',7,88]],
    bench: [['Pritchard',13,82],['Barton',14,83],['Rowley',8,82],['Alden',24,87],['Lockwood',19,84]],
  },
  FRA: {
    id: 'FRA', name: 'France', short: 'FRA', formation: '442', stratIdx: 1, style: 'Équilibré · 4-4-2',
    homeKit: { name: 'Bleu marine', shirt: '#172e6e', trim: '#e11d48', shorts: '#f8fafc', socks: '#e11d48', num: '#ffffff' },
    awayKit: { name: 'Blanc', shirt: '#f8fafc', trim: '#172e6e', shorts: '#172e6e', socks: '#f8fafc', num: '#172e6e' },
    players: [['Delacroix',16,89],['Benoit',22,86],['Mercier',17,88],['Garnier',4,86],['Rousseau',5,86],['Lefevre',6,85],['Marchand',8,86],['Faure',14,83],['Noel',11,86],['Valois',10,91],['Chevalier',7,87]],
    bench: [['Dumont',23,82],['Morel',2,83],['Lemaire',18,84],['Renaud',20,84],['Girard',15,85]],
  },
  GER: {
    id: 'GER', name: 'Allemagne', short: 'GER', formation: '4231', stratIdx: 2, style: 'Pressing · 4-2-3-1',
    homeKit: { name: 'Blanc', shirt: '#f8fafc', trim: '#111827', shorts: '#111827', socks: '#f8fafc', num: '#111827' },
    awayKit: { name: 'Noir', shirt: '#18181b', trim: '#eab308', shorts: '#18181b', socks: '#18181b', num: '#f8fafc' },
    players: [['Bauer',1,88],['Lindner',3,85],['Richter',4,87],['Keller',5,86],['Vogel',2,85],['Hartmann',6,88],['Seidel',8,85],['Berger',10,89],['Wolf',17,87],['Krause',9,85],['Beck',11,87]],
    bench: [['Koenig',12,84],['Schmitt',15,83],['Franke',18,84],['Engel',7,84],['Albrecht',20,83]],
  },
  POR: {
    id: 'POR', name: 'Portugal', short: 'POR', formation: '433', stratIdx: 1, style: 'Technique · 4-3-3',
    homeKit: { name: 'Grenat', shirt: '#991b1b', trim: '#15803d', shorts: '#15803d', socks: '#991b1b', num: '#facc15' },
    awayKit: { name: 'Blanc', shirt: '#f1f5f9', trim: '#991b1b', shorts: '#1e3a8a', socks: '#f1f5f9', num: '#1e3a8a' },
    players: [['Azevedo',1,87],['Figueira',19,86],['Tavares',4,87],['Pacheco',3,84],['Nogueira',2,86],['Borges',8,88],['Ferreira',6,86],['Matos',10,89],['Coelho',11,87],['Teixeira',9,85],['Cardoso',7,87]],
    bench: [['Gouveia',12,83],['Bastos',5,83],['Sampaio',16,84],['Pinheiro',17,84],['Soares',21,84]],
  },
  NED: {
    id: 'NED', name: 'Pays-Bas', short: 'NED', formation: '433', stratIdx: 3, style: 'Total · 4-3-3',
    homeKit: { name: 'Orange', shirt: '#ea580c', trim: '#18181b', shorts: '#18181b', socks: '#ea580c', num: '#ffffff' },
    awayKit: { name: 'Bleu nuit', shirt: '#1e3a8a', trim: '#ea580c', shorts: '#1e3a8a', socks: '#1e3a8a', num: '#f8fafc' },
    players: [['Vermeer',1,85],['Bakker',5,85],['Smit',4,88],['Koster',3,85],['Kuiper',2,85],['Vos',8,87],['Dekker',6,84],['Hoek',10,87],['Mulder',11,86],['Brouwer',9,84],['Pieters',7,86]],
    bench: [['Vries',13,82],['Meijer',14,83],['Hendriks',16,83],['Kok',17,83],['Visser',19,82]],
  },
  BEL: {
    id: 'BEL', name: 'Belgique', short: 'BEL', formation: '4231', stratIdx: 1, style: 'Transitions · 4-2-3-1',
    homeKit: { name: 'Rouge', shirt: '#b91c1c', trim: '#111827', shorts: '#111827', socks: '#b91c1c', num: '#facc15' },
    awayKit: { name: 'Ciel', shirt: '#7dd3fc', trim: '#451a03', shorts: '#451a03', socks: '#7dd3fc', num: '#1e293b' },
    players: [['Peeters',1,88],['Wouters',3,82],['Maes',5,84],['Jacobs',4,83],['Claes',2,84],['De Smet',6,85],['Goossens',8,84],['De Vries',7,89],['Cools',11,86],['Luyten',9,86],['Verhoeven',10,85]],
    bench: [['Verbeke',12,82],['Smets',15,81],['Huygens',16,82],['Dumont',17,83],['Bogaert',19,82]],
  },
  BRA: {
    id: 'BRA', name: 'Brésil', short: 'BRA', formation: '415', stratIdx: 3, style: 'Offensif · 4-1-5',
    homeKit: { name: 'Or', shirt: '#facc15', trim: '#15803d', shorts: '#1d4ed8', socks: '#f8fafc', num: '#15803d' },
    awayKit: { name: 'Bleu', shirt: '#1d4ed8', trim: '#facc15', shorts: '#f8fafc', socks: '#1d4ed8', num: '#facc15' },
    players: [['Farias',1,88],['Prado',6,84],['Camargo',4,87],['Toledo',3,86],['Bittencourt',2,85],['Santana',5,87],['Mendonca',8,86],['Lacerda',10,88],['Barros',11,90],['Resende',9,86],['Nobre',7,89]],
    bench: [['Queiroz',12,85],['Siqueira',13,84],['Macedo',14,84],['Guedes',15,84],['Rangel',19,83]],
  },
  ARG: {
    id: 'ARG', name: 'Argentine', short: 'ARG', formation: '442_DIAMOND', stratIdx: 2, style: 'Grinta · 4-4-2 ♦',
    homeKit: { name: 'Ciel & blanc', shirt: '#60a5fa', trim: '#ffffff', shorts: '#111827', socks: '#f8fafc', num: '#111827' },
    awayKit: { name: 'Violet', shirt: '#4c1d95', trim: '#60a5fa', shorts: '#4c1d95', socks: '#4c1d95', num: '#f8fafc' },
    players: [['Quiroga',23,88],['Paz',3,84],['Brizuela',13,87],['Ledesma',19,85],['Roldan',4,85],['Guzman',7,87],['Peralta',5,86],['Aguirre',8,87],['Ferreyra',10,92],['Villalobos',9,88],['Carrizo',11,87]],
    bench: [['Benavidez',12,83],['Irigoyen',2,83],['Godoy',16,84],['Bogado',18,84],['Carranza',22,86]],
  },
  MAR: {
    id: 'MAR', name: 'Maroc', short: 'MAR', formation: '541', stratIdx: 0, style: 'Compact · 5-4-1',
    homeKit: { name: 'Rouge', shirt: '#b91c1c', trim: '#15803d', shorts: '#15803d', socks: '#b91c1c', num: '#f8fafc' },
    awayKit: { name: 'Blanc', shirt: '#f8fafc', trim: '#15803d', shorts: '#f8fafc', socks: '#b91c1c', num: '#b91c1c' },
    players: [['Berrada',1,86],['Kettani',3,83],['Filali',5,85],['Tazi',6,84],['Bennani',4,83],['Chraibi',2,88],['Lahlou',8,85],['Naciri',14,84],['Alami',7,84],['Kadiri',17,83],['Benali',9,84]],
    bench: [['Skalli',12,80],['Mansouri',15,81],['Haddad',16,81],['Rami',18,81],['Idrissi',19,82]],
  },
  JPN: {
    id: 'JPN', name: 'Japon', short: 'JPN', formation: '4231', stratIdx: 2, style: 'Collectif · 4-2-3-1',
    homeKit: { name: 'Bleu roi', shirt: '#1e3a8a', trim: '#e11d48', shorts: '#f8fafc', socks: '#1e3a8a', num: '#ffffff' },
    awayKit: { name: 'Blanc', shirt: '#f8fafc', trim: '#1e3a8a', shorts: '#1e3a8a', socks: '#f8fafc', num: '#1e3a8a' },
    players: [['Aoki',1,82],['Hayashi',5,83],['Takeda',4,83],['Ishida',3,84],['Kato',2,83],['Hasegawa',6,84],['Fujita',8,84],['Kuroda',10,86],['Saito',7,85],['Matsuda',9,83],['Ono',11,84]],
    bench: [['Shimizu',12,80],['Ikeda',13,81],['Yamada',14,81],['Kondo',18,81],['Nomura',19,81]],
  },
};

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CLUB_FORMS = ['433', '442', '532', '4231', '541', '442_DIAMOND'];
const CLUB_SHIRT_NUMS = [1, 3, 4, 5, 2, 8, 6, 10, 11, 9, 7];
const CLUB_BENCH_NUMS = [16, 14, 15, 17, 19];
const CLUB_LIST = getAllClubsFlat();
const CLUB_BY_ID = new Map(CLUB_LIST.map((c) => [c.id, c]));
const CLUB_MAP = new Map();

function buildClubPreset(club) {
  if (CLUB_MAP.has(club.id)) return CLUB_MAP.get(club.id);
  const rng = mulberry32(hashString(club.id));
  const pool = NAME_POOLS[club.country]?.last || NAME_POOLS.FRA.last;
  const names = [...pool];
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  const rep = club.rep || 70;
  const players = CLUB_SHIRT_NUMS.map((num, i) => [
    names[i % names.length],
    num,
    clamp(Math.round(rep + (rng() * 5 - 2)), 52, 93),
  ]);
  const bench = CLUB_BENCH_NUMS.map((num, i) => [
    names[(11 + i) % names.length],
    num,
    clamp(Math.round(rep - 1 - rng() * 4), 50, 90),
  ]);
  const formation = CLUB_FORMS[Math.floor(rng() * CLUB_FORMS.length)];
  const stratIdx = Math.floor(rng() * STRATEGIES.length);
  const countryMeta = COUNTRIES[club.country];
  const preset = {
    ...club,
    kind: 'CLUB',
    formation,
    stratIdx,
    style: `${countryMeta?.flag || ''} D${club.div} · ${STRATEGIES[stratIdx].label}`,
    players,
    bench,
  };
  CLUB_MAP.set(club.id, preset);
  return preset;
}

function getTeamById(id) {
  if (PRESET_TEAMS[id]) return PRESET_TEAMS[id];
  if (CLUB_MAP.has(id)) return CLUB_MAP.get(id);
  const raw = CLUB_BY_ID.get(id);
  return raw ? buildClubPreset(raw) : null;
}

function getTeamAvgOvr(team) {
  if (!team?.players?.length) return team?.rep || 75;
  return Math.round(team.players.reduce((s, p) => s + p[2], 0) / team.players.length);
}
  function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function colorContrastDist(hexA, hexB) {
  const [r1, g1, b1] = hexToRgb(hexA), [r2, g2, b2] = hexToRgb(hexB);
  const rMean = (r1 + r2) * 0.5, dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt(((512 + rMean) * dr * dr) / 256 + 4 * dg * dg + ((767 - rMean) * db * db) / 256);
}
function getActiveWeather() {
  return WEATHER_TYPES[game.weather || 'CLEAR'] || WEATHER_TYPES.CLEAR;
}
function getTeamMeta(side) {
  if (game.careerMeta && game.careerMeta[side]) return game.careerMeta[side];
  const id = side === 'home' ? game.homeTeamId : game.awayTeamId;
  return getTeamById(id) || (side === 'home' ? PRESET_TEAMS.ESP : PRESET_TEAMS.ITA);
}
function resolveMatchKits(homeId, awayId) {
  const ht = getTeamMeta('home');
  const at = getTeamMeta('away');
  const homeKit = ht.homeKit;
  const distHome = colorContrastDist(homeKit.shirt, at.homeKit.shirt);
  const distAway = colorContrastDist(homeKit.shirt, at.awayKit.shirt);
  const useAway = (homeId === awayId) || (distHome < 210 && distAway > distHome);
  return { homeKit, awayKit: useAway ? at.awayKit : at.homeKit, awayUsesAlt: useAway };
}

const HAIR_COLORS = ['#1c1917', '#3f2718', '#5c3c22', '#26211e', '#7c562c', '#18181b'];
const SKIN_COLORS = ['#f3cfb3', '#e5b894', '#c9936b', '#8d5d3c', '#f0c8a8'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const distPt = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
function distPointToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax, aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 0.0001) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
}

const BENCH_ROLES = ['GK', 'DC', 'MC', 'MOC', 'BU'];
function createPlayerObj(name, num, ovr, role, id, side, i, naturalRole = null) {
  const effRole = naturalRole || role;
  const isGk = effRole === 'GK';
  const hash = name.split('').reduce((acc, c) => acc + c.charCodeAt(0), num * 7);
  const spd = isGk ? 48 : clamp(ovr + (['AG', 'AD', 'DG', 'DD'].includes(effRole) ? 5 : (effRole === 'DC' ? -4 : 0)), 40, 97);
  const str = isGk ? clamp(Math.round(ovr * 0.85), 42, 86) : clamp(ovr + (['DC', 'MDC', 'BU'].includes(effRole) ? 4 : (['AG', 'AD', 'MOC'].includes(effRole) ? -6 : -1)), 38, 96);
  const off = isGk ? clamp(ovr - 18, 42, 82) : clamp(ovr + (['BU', 'AG', 'AD', 'MOC'].includes(effRole) ? 5 : (effRole === 'DC' ? -22 : -1)), 34, 96);
  const def = isGk ? 38 : clamp(ovr + (['DC', 'MDC', 'DG', 'DD'].includes(effRole) ? 5 : (['BU', 'AG', 'AD'].includes(effRole) ? -24 : -4)), 28, 95);
  const gk = isGk ? ovr : 22;
  return {
    id, name, num, ovr, role, naturalRole: effRole, x: side === 'home' ? -25 : 25, y: ((i % 5) - 2) * 10,
    vx: 0, vy: 0, speed: 0, hidden: false,
    facing: side === 'home' ? 0 : Math.PI, stride: i * 1.4, idlePhase: i * 0.9,
    hair: HAIR_COLORS[hash % HAIR_COLORS.length], skin: SKIN_COLORS[(hash >> 1) % SKIN_COLORS.length],
    kickTimer: 0, tackleTimer: 0, tackleDirX: 0, tackleDirY: 0, fallTimer: 0, fallDir: 1,
    diveTimer: 0, diveDir: 0, diveDelay: 0, rushing: false,
    stamina: 100, dribbleBoost: 0, dribbleChain: 0, dribbleResetTimer: 0,
    sprintHeld: false, stopped: false, autoRun: false, graceTimer: 0, contactTimer: 0, boxTimer: 0,
    runOffsetX: 0, runOffsetY: 0, callRunTimer: 0, oneTwoTarget: false,
    stats: {
      speed: spd, strength: str, offense: off, defense: def, gk,
      pace: spd, shooting: off, passing: off, defending: def,
    },
  };
}

function buildSquadFromPreset(presetId, side) {
  const preset = getTeamById(presetId) || PRESET_TEAMS.FRA;
  return {
    pitch: preset.players.map(([name, num, ovr], i) => createPlayerObj(name, num, ovr, ROLES[i], `${side}_${i}`, side, i)),
    bench: preset.bench.map(([name, num, ovr], i) => createPlayerObj(name, num, ovr, 'SUB', `${side}_b${i}`, side, i, BENCH_ROLES[i] || 'MC')),
  };
}

function buildCareerSquad(payload, side) {
  return {
    pitch: payload.pitch.map((p, i) => ({
      ...createPlayerObj(p.name, p.num, p.ovr, p.role, p.id, side, i, p.naturalRole || p.role),
      stats: p.stats,
      stamina: clamp(p.fit ?? 100, 35, 100),
    })),
    bench: payload.bench.map((p, i) => ({
      ...createPlayerObj(p.name, p.num, p.ovr, 'SUB', p.id, side, i, p.naturalRole || (p.stats?.gk >= 50 ? 'GK' : 'MC')),
      stats: p.stats,
      stamina: clamp(p.fit ?? 100, 35, 100),
    })),
  };
}

function rollPlayedMatchEvents() {
  const injuries = [];
  const cards = [];
  const outfield = game.home.filter((p) => p.role !== 'GK');
  if (outfield.length > 0 && Math.random() < 0.08) {
    const p = outfield[Math.floor(Math.random() * outfield.length)];
    injuries.push({ playerId: p.id, name: p.name, weeks: 1 + Math.floor(Math.random() * 3) });
  }
  const cardRolls = Math.random() < 0.45 ? (Math.random() < 0.25 ? 2 : 1) : 0;
  const used = new Set();
  for (let i = 0; i < cardRolls && i < outfield.length; i++) {
    const p = outfield[Math.floor(Math.random() * outfield.length)];
    if (used.has(p.id)) continue;
    used.add(p.id);
    cards.push({ playerId: p.id, name: p.name, type: Math.random() < 0.06 ? 'R' : 'Y' });
  }
  return { injuries, cards };
}
function createEmptyMatchStats() {
  return {
    home: { shots: 0, onTarget: 0, posts: 0, passes: 0, passesOk: 0, dribbles: 0, tackles: 0, saves: 0, offsides: 0, setPieces: 0, possTime: 0 },
    away: { shots: 0, onTarget: 0, posts: 0, passes: 0, passesOk: 0, dribbles: 0, tackles: 0, saves: 0, offsides: 0, setPieces: 0, possTime: 0 },
    players: {},
    lastPass: null,
  };
}
function bumpPlayerStat(p, team, key, val = 1) {
  if (!p || game.tuto.active) return;
  if (!game.matchStats.players[p.id]) {
    game.matchStats.players[p.id] = {
      id: p.id, name: p.name, num: p.num, role: p.role, team,
      goals: 0, assists: 0, shots: 0, onTarget: 0, passesOk: 0, dribbles: 0, saves: 0, tackles: 0,
    };
  }
  game.matchStats.players[p.id][key] = (game.matchStats.players[p.id][key] || 0) + val;
}
const game = {
  state: 'HOME',
  setPieceType: 'KICKOFF',
  lastSetPieceWave: -3,
  tuto: { active: false, stepIdx: 0, awaitingAction: false, phase: 0, runnerId: null, dribbledCount: 0 },
  tutoMatch: { active: false, seenDefenseTip: false, seenBackTip: false },
  half: 1, halfDuration: 90, elapsed: 0, wave: 0, waveTime: 0, waveMax: 24,
  simTimer: 0, simDuration: 3.0, simOutcome: null, simStartMinute: 0, simReason: '', simPlan: null,
  goalPause: 0, kickOffWaiting: false, waveWaiting: false,
  weather: 'CLEAR',
  careerMeta: null,
  careerFixture: null,
  matchScorers: [],
  matchStats: createEmptyMatchStats(),
  pendingFullTime: null,
  fullTimeTimer: null,
  rainDrops: Array.from({ length: 48 }, () => ({ x: Math.random(), y: Math.random(), spd: 0.7 + Math.random() * 0.6 })),
  homeTeamId: 'ESP', awayTeamId: 'ITA', homeFormation: '433', awayFormation: '532', homeStratIdx: 3, awayStratIdx: 0,
  paused: false, score: { home: 0, away: 0 },
  homeSquad: buildSquadFromPreset('ESP', 'home'), awaySquad: buildSquadFromPreset('ITA', 'away'),
  get home() { return this.homeSquad.pitch; }, get away() { return this.awaySquad.pitch; },
  ball: {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, spin: 0, startX: 0, startY: 0, targetX: 0, targetY: 0,
    ownerId: null, ownerTeam: null, targetPlayerId: null, passerId: null, isOneTwoPass: false,
    mode: 'NONE', prevMode: 'NONE', flightTime: 0, flightDur: 0.6, looseTimer: 0,
    lobApex: 0, pendingOffside: false, trail: [],
    shotGoalLineY: 0, shotOverBar: false, shotPower: 0.6, gkChecked: false, wallChecked: false,
  },
gkDiveY: 0, homeGkDiveY: 0, netShake: 0, botNetShake: 0, camShake: 0, clockAnim: 0,
  camX: 0, camY: 0, camScale: 5.5,
  particles: [],
  selectedMateId: null, pendingStopReport: null, lastEmptyTapTime: 0,
  pendingPass: null, afterGoalTurn: 'HOME',
  pendingSetPiece: null, pendingLoss: null, inputLockTimer: 0,
  activePointers: new Map(),
  slingshot: null,
  shotPreview: null,
  subPick: { pitchIdx: null, benchIdx: null },
};

const canvas = document.getElementById('pitch');
const stageWrap = document.getElementById('stageWrap');
const ctx = canvas.getContext('2d');

let turfPattern = null;
function buildTurfPattern() {
  const tile = document.createElement('canvas');
  tile.width = 96; tile.height = 96;
  const tctx = tile.getContext('2d');
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * 96, y = Math.random() * 96;
    tctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,235,0.035)' : 'rgba(10,35,14,0.06)';
    tctx.fillRect(x, y, 1.5, 2.5);
  }
  turfPattern = ctx.createPattern(tile, 'repeat');
}

function resize() {
  const r = stageWrap.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!turfPattern) buildTurfPattern();
}
window.addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(() => resize()).observe(stageWrap);
resize();

function spawnParticles(x, y, count = 6, color = 'rgba(240,235,210,0.72)') {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2, spd = 2 + Math.random() * 6.5;
    game.particles.push({ x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, life: 0.3 + Math.random() * 0.22, maxLife: 0.52, color });
  }
}

function syncHudControls() {
  const showMatchHud = ['SET_PIECE', 'WAVE_ATTACK', 'SIM_DEFENSE', 'HALF_TIME', 'FULL_TIME'].includes(game.state);
  document.getElementById('matchHud').classList.toggle('hidden', !showMatchHud);
  stageWrap.classList.toggle('def-watch', game.state === 'SIM_DEFENSE' && settings.defMode === 'PITCH');
  const hp = getTeamMeta('home'), ap = getTeamMeta('away');
  const { homeKit, awayKit } = resolveMatchKits(game.homeTeamId, game.awayTeamId);
  document.getElementById('homeCode').textContent = hp.short;
  document.getElementById('awayCode').textContent = ap.short;
  document.getElementById('homeSwatch').style.background = homeKit.shirt;
  document.getElementById('awaySwatch').style.background = awayKit.shirt;
  sfx.setCrowdLevel(showMatchHud ? 0.14 : (game.state === 'TUTORIAL' ? 0.05 : 0));
}

function getFieldRect() {
  const r = stageWrap.getBoundingClientRect();
  return { w: r.width, h: r.height, fx: 16, fy: 34, fw: r.width - 32, fh: r.height - 68 };
}
function getCameraTarget() {
  const f = getFieldRect();
  const limX = HALF_L + 3.5;
  const fullScale = Math.min(f.fw / (HALF_W * 2), f.fh / (limX * 2));
  if (['HOME', 'PRE_MATCH', 'HALF_TIME', 'FULL_TIME'].includes(game.state)) {
    return { x: 0, y: 0, scale: fullScale };
  }

  let targetSpanY = 58;
  let maxSpanY = 70;
  let pinTop = false;
  let pinBottom = false;
  let desiredX = game.ball.x + 16;
  let desiredY = game.ball.y * 0.48;

  if (game.tuto.active) {
    const curStep = TUTO_STEPS[game.tuto.stepIdx]?.id;
    if (curStep === 'SHOT') {
      targetSpanY = 40;
      maxSpanY = 44;
      pinTop = true;
      desiredY = 0;
    } else {
      targetSpanY = 52;
      maxSpanY = 58;
      desiredX = game.ball.x + 8;
      desiredY = game.ball.y * 0.35;
    }
  } else if (game.state === 'SIM_DEFENSE') {
    targetSpanY = 58;
    maxSpanY = 70;
    pinBottom = true;
    desiredY = game.ball.y * 0.35;
  } else if (game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY') {
    targetSpanY = 42;
    maxSpanY = 46;
    pinTop = true;
    desiredY = 0;
  } else if (game.state === 'SET_PIECE' && game.setPieceType === 'FREE_KICK') {
    targetSpanY = 56;
    maxSpanY = 66;
    pinTop = true;
    desiredY = game.ball.y * 0.25;
  }

  // Échelle stricte 1:1 : remplit la hauteur du terrain sans vide haut/bas tout en gardant ~52 à 70 m de large
  const minFillScale = f.fh / (limX * 2);
  const scale = game.tuto.active || (game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY')
    ? Math.min(f.fw / targetSpanY, f.fh / (targetSpanY * 1.15))
    : Math.min(f.fw / 52, Math.max(f.fw / maxSpanY, minFillScale), f.fh / 60);
  const spanX = f.fh / scale;
  const spanY = f.fw / scale;

  const maxX = Math.max(0, limX - spanX * 0.5);
  const maxY = Math.max(0, HALF_W + 1.5 - spanY * 0.5);
  const targetX = pinTop ? maxX : (pinBottom ? -maxX : desiredX);

  return {
    x: clamp(targetX, -maxX, maxX),
    y: clamp(desiredY, -maxY, maxY),
    scale,
  };
}
function updateCamera(dt, instant = false) {
  const t = getCameraTarget();
  if (instant || !game.camScale) {
    game.camX = t.x;
    game.camY = t.y;
    game.camScale = t.scale;
    return;
  }
  const k = Math.min(1, dt * (game.state === 'SIM_DEFENSE' ? 4.2 : 3.5));
  game.camX += (t.x - game.camX) * k;
  game.camY += (t.y - game.camY) * k;
  game.camScale += (t.scale - game.camScale) * k;
}
function toScreen(x, y, z = 0) {
  const f = getFieldRect();
  const s = game.camScale || Math.min(f.fw / (HALF_W * 2), f.fh / (HALF_L * 2));
  const cx = f.fx + f.fw * 0.5;
  const cy = f.fy + f.fh * 0.5;
  return {
    sx: cx + (y - game.camY) * s,
    sy: cy + (game.camX - x) * s - z * s * 0.85,
  };
}
function toCanon(sx, sy) {
  const f = getFieldRect();
  const s = game.camScale || Math.min(f.fw / (HALF_W * 2), f.fh / (HALF_L * 2));
  const cx = f.fx + f.fw * 0.5;
  const cy = f.fy + f.fh * 0.5;
  return {
    y: game.camY + (sx - cx) / s,
    x: game.camX - (sy - cy) / s,
  };
}
// Correctif horloge : 2e mi-temps démarre bien à 45' (et non 90')
function getMinute() {
  return Math.min(90, Math.floor(((game.half - 1) * 45) + (game.elapsed / game.halfDuration) * 45));
}
function computeOffsideLineX() {
  const outfield = game.away.filter((p) => !p.hidden && p.role !== 'GK').map((p) => p.x).sort((a, b) => a - b);
  return Math.max(0, outfield.length >= 2 ? outfield[outfield.length - 2] : (outfield[0] ?? 35));
}

function showBanner(main, sub, kind = 'goal', durationMs = 1150) {
  const el = document.getElementById('goalFlash');
  el.classList.remove('conceded', 'setpiece');
  if (kind === 'conceded') el.classList.add('conceded');
  if (kind === 'setpiece') el.classList.add('setpiece');
  document.getElementById('goalFlashMain').textContent = main;
  document.getElementById('goalFlashSub').textContent = sub;
  el.classList.add('show');
  clearTimeout(el._hideTimer);
  el._hideTimer = setTimeout(() => el.classList.remove('show'), durationMs);
}

function showCoachTip(title, text) {
  document.getElementById('tutoHudTitle').textContent = title;
  document.getElementById('tutoHudGoal').textContent = text;
  document.getElementById('tutoStepHud').classList.add('show');
}

/* =========================================================================
   SAUVEGARDES (3 SLOTS PRÊTS POUR LE MODE CARRIÈRE)
   ========================================================================= */
let pendingImportSlot = 1;

async function renderSaveSlots() {
  const wrap = document.getElementById('saveSlotsList');
  if (!wrap) return;
  wrap.innerHTML = '';
  for (const slot of [1, 2, 3]) {
    const save = await loadCareerSlot(slot);
    const row = document.createElement('div');
    row.className = 'save-slot-row';
    const meta = document.createElement('div');
    meta.className = 'save-slot-meta';
    if (save) {
      const dateStr = save.savedAt ? new Date(save.savedAt).toLocaleDateString('fr-FR') : '';
      const label = save.data?.clubName || save.data?.clubs?.[save.data?.userClubId]?.name || 'Carrière enregistrée';
      meta.innerHTML = `<strong>Emplacement ${slot} · ${label}</strong><span>Sauvegardé le ${dateStr}</span>`;
    } else {
      meta.innerHTML = `<strong>Emplacement ${slot} · Vide</strong><span>Prêt pour le mode Carrière</span>`;
    }
    const btns = document.createElement('div');
    btns.className = 'save-slot-btns';
    if (save) {
      const expBtn = document.createElement('button');
      expBtn.textContent = 'Exporter';
      expBtn.onclick = async () => {
        const json = await exportCareerJson(slot);
        if (!json) return;
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `pitch-wave-carriere-${slot}.json`;
        a.click();
        URL.revokeObjectURL(url);
      };
      btns.appendChild(expBtn);
    }
    const impBtn = document.createElement('button');
    impBtn.textContent = 'Importer';
    impBtn.onclick = () => {
      pendingImportSlot = slot;
      document.getElementById('importFileInput').click();
    };
    btns.appendChild(impBtn);
    row.appendChild(meta);
    row.appendChild(btns);
    wrap.appendChild(row);
  }
}

document.getElementById('importFileInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    await importCareerJson(pendingImportSlot, text);
    await renderSaveSlots();
    showBanner('IMPORTÉ', `Sauvegarde chargée dans l'emplacement ${pendingImportSlot}`, 'setpiece', 1400);
  } catch {
    showBanner('ERREUR', 'Fichier de sauvegarde invalide', 'conceded', 1400);
  }
});

/* =========================================================================
   TUTORIEL (8 ÉTAPES) + MATCH TUTORIEL (SANS FIGURANTS)
   ========================================================================= */
function setupTutoDrill(stepIdx) {
  const st = TUTO_STEPS[stepIdx];
  game.tuto.phase = 0; game.tuto.runnerId = null; game.tuto.dribbledCount = 0;
  game.waveWaiting = false; game.kickOffWaiting = false;
  game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.trail = [];
  game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.looseTimer = 0;
  game.ball.passerId = null; game.ball.targetPlayerId = null; game.ball.isOneTwoPass = false;
  game.pendingStopReport = null; game.slingshot = null; game.shotPreview = null; game.goalPause = 0;
  game.activePointers.clear();
  game.pendingSetPiece = null; game.pendingLoss = null; game.inputLockTimer = 0;
  document.getElementById('goalFlash').classList.remove('show');

  // Masquer tous les joueurs et ne réafficher que les acteurs de l'étape
  game.home.forEach((p, i) => {
    p.hidden = true;
    p.callRunTimer = 0; p.runOffsetX = 0; p.runOffsetY = 0; p.graceTimer = 5; p.contactTimer = 0; p.boxTimer = 0;
    p.dribbleBoost = 0; p.kickTimer = 0; p.stopped = false; p.sprintHeld = false; p.autoRun = false; p.rushing = false;
    p.fallTimer = 0; p.fallDir = 1; p.oneTwoTarget = false; p.vx = 0; p.vy = 0; p.speed = 0;
    p.x = i === 0 ? -49 : -43; p.y = 0;
  });
  game.away.forEach((p) => {
    p.hidden = true;
    p.tackleTimer = 0; p.fallTimer = 0; p.fallDir = 1; p.diveTimer = 0; p.diveDelay = 0;
    p.rushing = false; p.vx = 0; p.vy = 0; p.speed = 0;
    p.x = HALF_L - 1.6; p.y = 0;
  });

  const owner = game.home[7], mate = game.home[9];
  owner.hidden = false;

  if (st.id === 'PASS') {
    mate.hidden = false;
    owner.x = -6; owner.y = 2; mate.x = 16; mate.y = -10;
  } else if (st.id === 'LOB') {
    mate.hidden = false; game.away[2].hidden = false;
    owner.x = -10; owner.y = 4; mate.x = 22; mate.y = -8;
    game.away[2].x = 6; game.away[2].y = -2;
  } else if (st.id === 'CALL_AND_PASS') {
    mate.hidden = false; game.away[2].hidden = false;
    owner.x = -16; owner.y = 2; mate.x = 2; mate.y = 10;
    game.away[2].x = 14; game.away[2].y = 2;
  } else if (st.id === 'STOP' || st.id === 'SPRINT') {
    // Exceptions : démarrage immédiat (sans pause)
    owner.x = -24; owner.y = 0; owner.autoRun = true;
  } else if (st.id === 'DRIBBLE') {
    // Exception : démarrage immédiat pour garder le rythme face aux défenseurs
    game.away[2].hidden = false; game.away[3].hidden = false;
    owner.x = -28; owner.y = 0; owner.autoRun = true;
    game.away[2].x = -2; game.away[2].y = 0;
    game.away[3].x = 20; game.away[3].y = 1.5;
  } else if (st.id === 'ONE_TWO') {
    mate.hidden = false; game.away[2].hidden = false;
    owner.x = -14; owner.y = -6; mate.x = 4; mate.y = 10;
    game.away[2].x = 0; game.away[2].y = -4;
  } else if (st.id === 'SHOT') {
    game.away[0].hidden = false;
    owner.x = 25; owner.y = 0;
    game.away[0].x = HALF_L - 1.6; game.away[0].y = 0;
  }

 game.ball.x = owner.x + 1.4; game.ball.y = owner.y; game.ball.ownerId = owner.id; game.ball.ownerTeam = 'home';
  updateCamera(0, true);
  document.getElementById('tutoHudTitle').textContent = `Étape ${stepIdx + 1}/${TUTO_STEPS.length} · ${st.title}`;
  document.getElementById('tutoHudGoal').textContent = st.hud;
  document.getElementById('tutoStepHud').classList.add('show');
}

function launchTutoStep(stepIdx) {
  game.tuto.stepIdx = stepIdx;
  document.getElementById('tutoModal').classList.remove('open');
  setupTutoDrill(stepIdx);
  game.tuto.awaitingAction = true;
}

function showTutoModal(mode, reason = '') {
  const st = TUTO_STEPS[game.tuto.stepIdx];
  const box = document.getElementById('tutoBox');
  const retryBtn = document.getElementById('tutoModalRetryBtn');
  const reminder = document.getElementById('tutoReminder');
  game.tuto.awaitingAction = false;
  game.slingshot = null; game.shotPreview = null; game.activePointers.clear();
  document.getElementById('tutoStepHud').classList.remove('show');
  box.classList.remove('fail');
  retryBtn.style.display = 'none';
  reminder.classList.remove('show');

  if (mode === 'INTRO') {
    document.getElementById('tutoModalBadge').textContent = `ÉTAPE ${game.tuto.stepIdx + 1} / ${TUTO_STEPS.length}`;
    document.getElementById('tutoModalTitle').textContent = st.title;
    document.getElementById('tutoModalDesc').textContent = st.desc;
    document.getElementById('tutoModalBtn').textContent = 'Essayer';
    document.getElementById('tutoModalBtn').onclick = () => launchTutoStep(game.tuto.stepIdx);
  } else if (mode === 'FAIL') {
    box.classList.add('fail');
    document.getElementById('tutoModalBadge').textContent = `ÉTAPE ${game.tuto.stepIdx + 1} · À REFAIRE`;
    document.getElementById('tutoModalTitle').textContent = 'Raté !';
    document.getElementById('tutoModalDesc').textContent = reason || 'Ce n\'était pas le bon geste.';
    reminder.innerHTML = `<strong>Rappel de la consigne :</strong><br/>${st.desc}`;
    reminder.classList.add('show');
    document.getElementById('tutoModalBtn').textContent = 'Réessayer';
    document.getElementById('tutoModalBtn').onclick = () => launchTutoStep(game.tuto.stepIdx);
  } else if (mode === 'PASS') {
    const isLast = game.tuto.stepIdx >= TUTO_STEPS.length - 1;
    document.getElementById('tutoModalBadge').textContent = isLast ? 'TUTORIEL TERMINÉ' : `ÉTAPE ${game.tuto.stepIdx + 1} RÉUSSIE`;
    document.getElementById('tutoModalTitle').textContent = isLast ? 'Prêt pour le terrain !' : 'Bien joué !';
    document.getElementById('tutoModalDesc').textContent = isLast
      ? 'Tu connais tous les gestes ! Maintenant, place à un match d\'entraînement : tu contrôles uniquement les attaques de ton équipe, et les défenses adverses se jouent automatiquement.'
      : (reason || 'Passe à l\'étape suivante ou recommence celle-ci.');
    document.getElementById('tutoModalBtn').textContent = isLast ? 'Lancer le match tuto' : 'Étape suivante';
    document.getElementById('tutoModalBtn').onclick = () => {
      if (isLast) { endTutorial(); startTutoMatch(); }
      else { game.tuto.stepIdx += 1; showTutoModal('INTRO'); }
    };
    retryBtn.style.display = 'block';
    retryBtn.onclick = () => launchTutoStep(game.tuto.stepIdx);
  }
  document.getElementById('tutoModal').classList.add('open');
}

function reportTutoAction(actionId, customPassText = '', delayMs = 520) {
  if (!game.tuto.active || !game.tuto.awaitingAction) return;
  const st = TUTO_STEPS[game.tuto.stepIdx];
  game.tuto.awaitingAction = false;
  if (st.id === actionId) {
    if (actionId !== 'SHOT') sfx.whistle(false);
    setTimeout(() => { if (game.tuto.active) showTutoModal('PASS', customPassText); }, delayMs);
  } else {
    sfx.tackle();
    const labels = {
      PASS: 'une passe au sol', LOB: 'une passe lobée', CALL_AND_PASS: 'un appel',
      STOP: 'un arrêt', SPRINT: 'un sprint', DRIBBLE: 'un crochet',
      ONE_TWO: 'un une-deux', SHOT: 'un tir',
    };
    setTimeout(() => { if (game.tuto.active) showTutoModal('FAIL', `Tu as fait ${labels[actionId] || actionId} au lieu de l'action demandée.`); }, 360);
  }
}

function startTutorial() {
  document.getElementById('homeScreen').classList.remove('open');
  game.tutoMatch = { active: false, seenDefenseTip: false, seenBackTip: false };
  game.tuto = { active: true, stepIdx: 0, awaitingAction: false, phase: 0, runnerId: null, dribbledCount: 0 };
  game.state = 'TUTORIAL';
  game.careerFixture = null; game.careerMeta = null; game.weather = 'CLEAR'; game.matchScorers = [];
  game.homeTeamId = 'FRA'; game.awayTeamId = 'ITA';
  game.homeSquad = buildSquadFromPreset('FRA', 'home');
  game.awaySquad = buildSquadFromPreset('ITA', 'away');
  syncHudControls();
  showTutoModal('INTRO');
}

function startTutoMatch() {
  game.tutoMatch = { active: true, seenDefenseTip: false, seenBackTip: false };
  game.careerFixture = null; game.careerMeta = null; game.weather = 'CLEAR'; game.matchScorers = [];
  game.homeTeamId = 'FRA'; game.awayTeamId = 'ITA';
  game.homeFormation = '442'; game.awayFormation = '532';
  game.homeStratIdx = 1; game.awayStratIdx = 0;
  game.score = { home: 0, away: 0 }; game.wave = 0; game.lastSetPieceWave = -3;
  game.homeSquad = buildSquadFromPreset('FRA', 'home');
  game.awaySquad = buildSquadFromPreset('ITA', 'away');
  startHalf(1);
  showCoachTip('Match tuto · Attaque', 'Tu as la main sur toutes tes attaques ! Remonte et marque.');
}

function endTutorial() {
  game.tuto.active = false; game.tuto.awaitingAction = false;
  document.getElementById('tutoModal').classList.remove('open');
  document.getElementById('tutoStepHud').classList.remove('show');
  document.getElementById('goalFlash').classList.remove('show');
}

function showHomeScreen() {
  endTutorial(); closePauseMenu(); closeSettingsModal(); closeFullTimeModal();
  game.tutoMatch.active = false;
  game.careerFixture = null;
  game.careerMeta = null;
  game.weather = 'CLEAR';
  game.matchScorers = [];
  game.waveWaiting = false;
  game.pendingSetPiece = null; game.pendingLoss = null; game.inputLockTimer = 0;
  document.getElementById('tacticsDrawer').classList.remove('open');
  document.getElementById('overlay').classList.remove('open');
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('homeScreen').classList.add('open');
  game.state = 'HOME';
  syncHudControls();
}

function openTeamSelect() {
  game.tutoMatch.active = false;
  game.careerFixture = null;
  game.careerMeta = null;
  game.weather = 'CLEAR';
  game.matchScorers = [];
  document.getElementById('homeScreen').classList.remove('open');
  game.state = 'PRE_MATCH';
  syncHudControls();
  openOverlay('PRE_MATCH');
}

/* =========================================================================
   COUPS DE PIED ARRÊTÉS (ENGAGEMENT, COUP FRANC, PÉNALTY)
   ========================================================================= */
function applyKickOffPlacement() {
  const homeSlots = [[-49,0],[-33,-21],[-36,-8],[-36,8],[-33,21],[-14,-14],[-18,0],[-14,14],[0,-11],[-1.4,0],[0,11]];
  const awaySlots = [[49,0],[33,-21],[36,-8],[36,8],[33,21],[15,-16],[13,0],[15,16],[12,-12],[12,0],[12,12]];
  game.home.forEach((p, i) => { p.hidden = false; p.x = homeSlots[i][0]; p.y = homeSlots[i][1]; p.vx = 0; p.vy = 0; p.speed = 0; p.graceTimer = 1.2; p.contactTimer = 0; p.boxTimer = 0; p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.callRunTimer = 0; p.stopped = false; p.autoRun = false; p.oneTwoTarget = false; });
  game.away.forEach((p, i) => { p.hidden = false; p.x = awaySlots[i][0]; p.y = awaySlots[i][1]; p.vx = 0; p.vy = 0; p.speed = 0; p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.diveDelay = 0; p.rushing = false; });
  game.ball.x = -1.4; game.ball.y = 0; game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.trail = [];
  game.ball.ownerId = game.home[9].id; game.ball.ownerTeam = 'home'; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.passerId = null; game.ball.targetPlayerId = null; game.ball.isOneTwoPass = false;
  applyActiveTeamSize();
  game.pendingStopReport = null; game.slingshot = null; game.shotPreview = null; game.simPlan = null;
  game.kickOffWaiting = true; game.waveWaiting = false; game.setPieceType = 'KICKOFF'; game.state = 'SET_PIECE';
  syncHudControls();
}

function queueSetPiece(type, fouledPlayer, fx, fy) {
  sfx.whistle(true);
  sfx.crowdReact('DRIBBLE');
  game.pendingPass = null;
  game.pendingStopReport = null;
  game.shotPreview = null;
  game.slingshot = null;
  game.activePointers.clear();
  if (fouledPlayer) {
    fouledPlayer.sprintHeld = false;
    fouledPlayer.stopped = true;
  }
  game.ball.mode = 'NONE';
  game.ball.trail = [];
  game.inputLockTimer = 1.65;
  game.pendingSetPiece = { type, player: fouledPlayer, x: fx, y: fy, timer: 1.15 };
  const isPen = type === 'PENALTY';
  showBanner(
    isPen ? 'FAUTE · PÉNALTY !' : 'FAUTE !',
    isPen
      ? `Faute sur ${fouledPlayer.name} dans la surface…`
      : `Faute sur ${fouledPlayer.name} · Coup franc`,
    'setpiece',
    1100
  );
}
function startPenalty(fouledPlayer, silent = false) {
  if (!silent) { sfx.whistle(true); sfx.crowdReact('DRIBBLE'); }
  if (!game.tuto.active) game.matchStats.home.setPieces += 1;
  game.lastSetPieceWave = game.wave;
  game.setPieceType = 'PENALTY'; game.kickOffWaiting = true; game.waveWaiting = false; game.state = 'SET_PIECE'; game.waveTime = 0;
  game.slingshot = null; game.shotPreview = null; game.activePointers.clear();
  game.inputLockTimer = Math.max(game.inputLockTimer, 0.55);
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');

  const taker = game.home[9], penX = HALF_L - 11;
  game.home.forEach((p, i) => {
    p.hidden = false; p.vx = 0; p.vy = 0; p.speed = 0; p.stopped = true; p.callRunTimer = 0; p.contactTimer = 0; p.boxTimer = 0; p.fallTimer = 0; p.oneTwoTarget = false;
    if (i === 0) { p.x = -49; p.y = 0; }
    else if (p.id === taker.id) { p.x = penX - 1.8; p.y = 0; }
    else { p.x = HALF_L - 19.5 - (i % 3) * 3; p.y = (i - 5) * 5.2; }
  });
  game.away.forEach((p, i) => {
    p.hidden = false; p.vx = 0; p.vy = 0; p.speed = 0; p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.diveDelay = 0; p.rushing = false;
    if (i === 0) { p.x = HALF_L - 0.9; p.y = 0; }
    else { p.x = HALF_L - 18.2 - (i % 2) * 2.5; p.y = (i - 5) * 4.8; }
  });

  game.ball.x = penX; game.ball.y = 0; game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.trail = [];
  game.ball.ownerId = taker.id; game.ball.ownerTeam = 'home'; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE';
  applyActiveTeamSize();
  syncHudControls();
  showBanner('PÉNALTY !', `Faute sur ${fouledPlayer.name} · Glisse vers un coin du but`, 'setpiece', 1800);
}

function startFreeKick(fx, fy, fouledPlayer, silent = false) {
  if (!silent) { sfx.whistle(true); sfx.crowdReact('DRIBBLE'); }
  if (!game.tuto.active) game.matchStats.home.setPieces += 1;
  game.lastSetPieceWave = game.wave;
  game.setPieceType = 'FREE_KICK'; game.kickOffWaiting = true; game.waveWaiting = false; game.state = 'SET_PIECE'; game.waveTime = 0;
  game.slingshot = null; game.shotPreview = null; game.activePointers.clear();
  game.inputLockTimer = Math.max(game.inputLockTimer, 0.55);
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');

  const kickX = clamp(fx, 10, HALF_L - 18.5), kickY = clamp(fy, -25, 25), taker = game.home[7];
  const atkSpots = [
    [HALF_L - 12, -11], [HALF_L - 10, 0], [HALF_L - 12, 11],
    [kickX - 4, kickY > 0 ? -12 : 12], [kickX - 10, 0],
  ];
  let spotIdx = 0;
  game.home.forEach((p, i) => {
    p.hidden = false; p.vx = 0; p.vy = 0; p.speed = 0; p.stopped = true; p.callRunTimer = 0; p.contactTimer = 0; p.boxTimer = 0; p.fallTimer = 0; p.oneTwoTarget = false;
    if (i === 0) { p.x = -49; p.y = 0; }
    else if (p.id === taker.id) { p.x = kickX - 1.6; p.y = kickY; }
    else if (i >= 5 && spotIdx < atkSpots.length) {
      p.x = atkSpots[spotIdx][0]; p.y = atkSpots[spotIdx][1]; spotIdx++;
    } else { p.x = -12; p.y = (i - 2.5) * 10; }
  });

  const toGoalX = HALF_L - kickX, toGoalY = 0 - kickY;
  const distG = Math.max(1, Math.hypot(toGoalX, toGoalY));
  const ux = toGoalX / distG, uy = toGoalY / distG, px = -uy, py = ux;
  const wallX = kickX + ux * 9.2, wallY = kickY + uy * 9.2;
  const wallIndices = [2, 3, 5];

  game.away.forEach((p, i) => {
    p.hidden = false; p.vx = 0; p.vy = 0; p.speed = 0; p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.diveDelay = 0; p.rushing = false;
    if (i === 0) { p.x = HALF_L - 1.4; p.y = clamp(kickY * 0.12, -2.5, 2.5); }
    else if (wallIndices.includes(i)) {
      const offset = (wallIndices.indexOf(i) - 1) * 2.5;
      p.x = clamp(wallX + px * offset, 0, HALF_L - 3);
      p.y = clamp(wallY + py * offset, -HALF_W + 2, HALF_W - 2);
    } else {
      p.x = HALF_L - 14 + (i % 2) * 3;
      p.y = (i - 5) * 5.2;
    }
  });

  game.ball.x = kickX; game.ball.y = kickY; game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.trail = [];
  game.ball.ownerId = taker.id; game.ball.ownerTeam = 'home'; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE';
  applyActiveTeamSize();
  syncHudControls();
  showBanner('COUP FRANC !', `Faute sur ${fouledPlayer.name} · Tire au-dessus du mur ou centre`, 'setpiece', 1800);
}

function startWave(isKickOff = false) {
  game.wave += 1; game.waveTime = 0; game.gkDiveY = 0; game.homeGkDiveY = 0;
  resetTacticsAI();
  game.pendingSetPiece = null; game.pendingLoss = null; game.inputLockTimer = 0;
  game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.looseTimer = 0;
  game.ball.trail = []; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE';
  game.ball.passerId = null; game.ball.targetPlayerId = null; game.ball.isOneTwoPass = false;
  game.pendingStopReport = null; game.pendingPass = null; game.slingshot = null; game.shotPreview = null; game.simPlan = null;
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');
  if (isKickOff) { applyKickOffPlacement(); return; }
  game.kickOffWaiting = false; game.waveWaiting = true; game.setPieceType = 'KICKOFF';
  const starts = [{ x: -14, y: -12, owner: 5 }, { x: 4, y: 18, owner: 10 }, { x: 8, y: -16, owner: 8 }];
  const s = starts[game.wave % starts.length];
game.home.forEach((p, i) => {
    const [bx, by] = getFormationPoint(game.homeFormation, i, false);
    p.hidden = false; p.x = clamp(bx + 6, -49, 38); p.y = by; p.vx = 0; p.vy = 0; p.speed = 0;
    p.graceTimer = 1.1; p.contactTimer = 0; p.boxTimer = 0; p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.callRunTimer = 0; p.stopped = false; p.autoRun = false; p.oneTwoTarget = false;
  });
  game.away.forEach((p, i) => {
    const [ax, ay] = getFormationPoint(game.awayFormation, i, true);
    p.hidden = false;
    p.x = i === 0 ? HALF_L - 1.6 : clamp(-ax, -20, 46);
    p.y = i === 0 ? 0 : ay; p.vx = 0; p.vy = 0; p.speed = 0;
    p.tackleTimer = 0; p.fallTimer = 0; p.diveTimer = 0; p.diveDelay = 0; p.rushing = false;
  });
  game.ball.ownerId = null;
  applyActiveTeamSize();
  const carrier = !game.home[s.owner].hidden
    ? game.home[s.owner]
    : (game.home.find((p, i) => i >= 5 && !p.hidden) || game.home.find((p, i) => i > 0 && !p.hidden));
  carrier.x = s.x; carrier.y = s.y;
  game.ball.x = s.x + 1.2; game.ball.y = s.y; game.ball.ownerId = carrier.id; game.ball.ownerTeam = 'home'; game.state = 'WAVE_ATTACK';
  syncHudControls();

  if (game.tutoMatch.active && game.tutoMatch.seenDefenseTip && !game.tutoMatch.seenBackTip) {
    game.tutoMatch.seenBackTip = true;
    showCoachTip('Match tuto · À toi !', 'Tu récupères le ballon et reprends le contrôle de l\'attaque.');
  }
}

function triggerOffside() {
  if (game.tuto.active) {
    if (game.tuto.awaitingAction) showTutoModal('FAIL', 'Hors-jeu ! Attends que ton coéquipier soit aligné.');
    return;
  }
 game.matchStats.home.offsides += 1;
  sfx.whistle(false); game.state = 'SIM_DEFENSE'; game.simTimer = 1.5;
  game.simOutcome = 'OFFSIDE'; game.simReason = ''; game.simPlan = null; game.waveWaiting = false;
  game.ball.ownerId = null; game.ball.ownerTeam = 'away'; game.ball.trail = []; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE';
  syncHudControls();
  if (settings.defMode === 'TICKER') {
    const tc = document.getElementById('tickerCard');
    tc.classList.remove('safe'); tc.classList.add('show', 'offside');
    document.getElementById('tickerTag').textContent = 'COUP FRANC · HORS-JEU';
    document.getElementById('tickerFeed').innerHTML = `<div class="ticker-item latest">🚩 Drapeau levé ! Appel trop tôt derrière la défense.</div>`;
  } else {
    const card = document.getElementById('simCard'); card.classList.remove('safe'); card.classList.add('show', 'offside');
    document.getElementById('simTag').textContent = 'COUP FRANC · HORS-JEU';
    document.getElementById('simLine').textContent = 'Drapeau levé · Appel trop tôt derrière la défense';
  }
}

function pushTickerLine(text) {
  const feed = document.getElementById('tickerFeed');
  feed.querySelectorAll('.ticker-item').forEach((el) => el.classList.remove('latest'));
  const div = document.createElement('div');
  div.className = 'ticker-item latest';
  div.textContent = `${getMinute()}' · ${text}`;
  feed.appendChild(div);
  while (feed.children.length > 3) feed.removeChild(feed.firstChild);
}

function simDefense(reason = '') {
  if (game.tuto.active) {
    if (game.tuto.awaitingAction) showTutoModal('FAIL', reason || 'Le ballon a été perdu. Essaie encore !');
    return;
  }
  if (/tacle|intercept|capté|sortie|dégag|contré|arrêt/i.test(reason)) game.matchStats.away.tackles += 1;
  game.state = 'SIM_DEFENSE'; game.waveWaiting = false;
  game.pendingSetPiece = null; game.pendingLoss = null;
  const isGkRestart = /gardien|sortie de but|non cadré|au-dessus|poteau/i.test(reason);
  const isGoalKick = /sortie de but|non cadré|au-dessus/i.test(reason);
  game.simDuration = isGkRestart ? 3.8 : 3.0;
  game.simTimer = game.simDuration; game.simStartMinute = getMinute();
  game.simReason = reason;
  game.ball.ownerId = null; game.ball.ownerTeam = 'away'; game.ball.trail = []; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE';
  game.ball.vx = 0; game.ball.vy = 0;
  game.pendingStopReport = null; game.slingshot = null; game.shotPreview = null;

  const homeStrat = STRATEGIES[game.homeStratIdx];
  const awayStrat = STRATEGIES[game.awayStratIdx];
  const defAvg = game.home.reduce((a, p) => a + p.stats.defending, 0) / game.home.length;
  const attAvg = game.away.reduce((a, p) => a + p.stats.shooting, 0) / game.away.length;
  const defBonus = homeStrat.defBonus + (game.homeFormation === '541' ? 8 : game.homeFormation === '532' ? 5 : 0);
  const probGoal = clamp(0.14 - defBonus * 0.004 + (attAvg - defAvg) * 0.004 + awayStrat.lineShift * 0.002, 0.04, 0.30);
  game.home.forEach((p, i) => { if (i > 0) p.stamina = clamp(p.stamina - 1.8, 20, 100); });
  game.simOutcome = Math.random() < probGoal ? 'GOAL' : (Math.random() < 0.5 ? 'SAVE' : 'RECOVER');

  const patterns = ['WING_CROSS', 'CENTRAL_ONETWO', 'LONG_SHOT', 'SWITCH_WING'];
  const pattern = patterns[Math.floor(Math.random() * patterns.length)];
  const sideSign = Math.random() < 0.5 ? -1 : 1;
  const midIdx = 5 + Math.floor(Math.random() * 3);
  const wingerIdx = sideSign < 0 ? 8 : 10;
  const oppWingIdx = sideSign < 0 ? 10 : 8;
  const strikerIdx = 9;
  const buildupIdx = sideSign < 0 ? 2 : 3;
  const defIdx = 2 + Math.floor(Math.random() * 2);
  const goalY = sideSign * (2.4 + Math.random() * 2.7);
  const gkHoldX = isGoalKick ? HALF_L - 5.2 : clamp(game.ball.x, HALF_L - 10, HALF_L - 1.8);
  const gkHoldY = isGoalKick ? clamp(game.ball.y * 0.25, -4, 4) : clamp(game.ball.y, -GOAL_HALF_W, GOAL_HALF_W);
  const cbX = 34;
  const cbY = sideSign * 14;

  game.pendingPass = null;
  game.simPlan = {
    pattern, midIdx, wingerIdx, oppWingIdx, strikerIdx, buildupIdx, defIdx, sideSign, goalY,
    isGkRestart, isGoalKick, gkHoldX, gkHoldY, cbX, cbY,
    startX: isGkRestart ? cbX : (reason === 'Engagement adverse' ? 0 : clamp(game.ball.x, -4, 42)),
    startY: isGkRestart ? cbY : (reason === 'Engagement adverse' ? 0 : clamp(game.ball.y, -24, 24)),
    stageLogged: 0, gkPassDone: false, cbPassDone: false, p1Done: false, p2Done: false, resolved: false,
  };
  game.away[0].rushing = false;
  [midIdx, wingerIdx, oppWingIdx, strikerIdx, ...(isGkRestart ? [buildupIdx] : [])].forEach((idx) => {
    if (game.away[idx]) game.away[idx].hidden = false;
  });
  if (game.home[0]) game.home[0].hidden = false;
  if (game.home[defIdx]) game.home[defIdx].hidden = false;
  syncHudControls();

  if (game.tutoMatch.active && !game.tutoMatch.seenDefenseTip) {
    game.tutoMatch.seenDefenseTip = true;
    showCoachTip('Match tuto · Défense simulée', 'Tu as perdu le ballon : observe l\'attaque adverse sans toucher l\'écran.');
  }

  if (settings.defMode === 'TICKER') {
    const tc = document.getElementById('tickerCard');
    tc.classList.remove('offside', 'safe'); tc.classList.add('show');
    document.getElementById('tickerTag').textContent = reason ? `${reason.toUpperCase()} · ATTAQUE ADVERSE` : 'DIRECT · ATTAQUE ADVERSE';
    document.getElementById('tickerFeed').innerHTML = '';
    pushTickerLine(reason ? `${reason} L'adversaire repart vers ton but.` : `Récupération adverse, contre-attaque lancée.`);
  } else {
    const card = document.getElementById('simCard');
    card.classList.remove('offside', 'safe'); card.classList.add('show');
    document.getElementById('simTag').textContent = reason ? `${reason.toUpperCase()} · OBSERVATION` : 'ATTAQUE ADVERSE · OBSERVATION';
  }
}

/* =========================================================================
   ACTIONS DU JOUEUR (CONFORT DISCRET SANS AIMANTAGE EN VOL)
   ========================================================================= */
function doDirectPass(mate, isLob = false) {
  const owner = game.home.find((p) => !p.hidden && p.id === game.ball.ownerId);
  if (!owner || !mate || mate.hidden || mate.id === owner.id || game.ball.ownerTeam !== 'home') return;

  const isRunPass = mate.callRunTimer > 0 || mate.oneTwoTarget;
  const leadX = isRunPass ? (isLob ? 12.5 : 9.0) : clamp((mate.vx || 0) * 0.16, -2.5, 3.0);
  const leadY = isRunPass ? 0 : clamp((mate.vy || 0) * 0.14, -2.0, 2.0);
  const finalX = clamp(mate.x + leadX, -HALF_L + 2.5, HALF_L - 3.2);
  const finalY = clamp(mate.y + leadY, -HALF_W + 2.0, HALF_W - 2.0);

  const dx = finalX - game.ball.x, dy = finalY - game.ball.y, d = Math.max(1, Math.hypot(dx, dy));
  const passMult = clamp(0.90 + (((owner.stats?.offense ?? owner.stats?.passing) || 75) - 70) * 0.0045, 0.85, 1.06);
  const spd = (isLob ? 32 : 56) * passMult * getActiveWeather().passSpd;

  if (!game.tuto.active) game.matchStats.home.passes += 1;
  if (isLob) sfx.lob(); else sfx.pass();
  spawnParticles(owner.x, owner.y, 5);
  owner.kickTimer = 0.28; owner.facing = Math.atan2(dy, dx); owner.stopped = false;
  game.kickOffWaiting = false; game.waveWaiting = false; game.pendingPass = null;
  if (!game.tuto.active) { game.state = 'WAVE_ATTACK'; game.setPieceType = 'KICKOFF'; }

  const offsideX = computeOffsideLineX();
  const isOffside = !game.tuto.active && mate.x > offsideX + 1.4 && mate.x > game.ball.x + 1.5;

  const mode = isLob ? 'LOB' : (isRunPass ? 'THROUGH' : 'PASS');
  game.ball.passerId = owner.id;
  game.ball.ownerId = null; game.ball.ownerTeam = null;
  game.ball.targetPlayerId = mate.id;
  game.ball.isOneTwoPass = false;
  game.ball.mode = mode; game.ball.prevMode = mode;
  game.ball.startX = game.ball.x; game.ball.startY = game.ball.y;
  game.ball.targetX = finalX; game.ball.targetY = finalY;
  game.ball.vx = 0; game.ball.vy = 0; game.ball.looseTimer = 0;
  game.ball.flightTime = 0;
  game.ball.flightDur = isLob ? clamp(d / spd, 0.72, 1.42) : clamp(d / spd, 0.26, 1.35);
  game.ball.lobApex = isLob ? clamp(d * 0.45, 10, 19) : 0;
  game.ball.pendingOffside = Boolean(isOffside);
  game.ball.trail = [];

  if (game.tuto.active && game.tuto.awaitingAction) {
    const curStep = TUTO_STEPS[game.tuto.stepIdx]?.id;
    if ((curStep === 'CALL_AND_PASS' || curStep === 'ONE_TWO') && game.tuto.phase === 0) {
      reportTutoAction('PASS');
    } else if (!['PASS', 'LOB', 'CALL_AND_PASS', 'ONE_TWO'].includes(curStep)) {
      reportTutoAction(isLob ? 'LOB' : 'PASS');
    }
  }
}

function doOneTwoPass(mate) {
  if (!mate || game.ball.ownerTeam !== 'home') return;
  const owner = game.home.find((p) => p.id === game.ball.ownerId);
  if (!owner || mate.id === owner.id) return;

  game.kickOffWaiting = false; game.waveWaiting = false;
  if (!game.tuto.active) { game.state = 'WAVE_ATTACK'; game.setPieceType = 'KICKOFF'; }

  const tx = clamp(mate.x, -44, 47.5), ty = clamp(mate.y, -31, 31);
  const dx = tx - game.ball.x, dy = ty - game.ball.y, d = Math.max(1, Math.hypot(dx, dy));
  if (!game.tuto.active) game.matchStats.home.passes += 1;
  sfx.pass();
  spawnParticles(owner.x, owner.y, 5);
  owner.kickTimer = 0.28; owner.facing = Math.atan2(dy, dx); owner.stopped = false;
  owner.callRunTimer = 3.6; owner.runOffsetX = 26; owner.oneTwoTarget = true;

  game.ball.passerId = owner.id;
  game.ball.ownerId = null; game.ball.ownerTeam = null;
  game.ball.targetPlayerId = mate.id;
  game.pendingPass = null;
  game.ball.isOneTwoPass = true;
  game.ball.mode = 'PASS'; game.ball.prevMode = 'PASS';
  game.ball.startX = game.ball.x; game.ball.startY = game.ball.y;
  game.ball.targetX = tx; game.ball.targetY = ty;
  game.ball.vx = 0; game.ball.vy = 0; game.ball.looseTimer = 0;
  game.ball.flightTime = 0; game.ball.flightDur = clamp(d / 64, 0.28, 1.05);
  game.ball.lobApex = 0; game.ball.pendingOffside = false; game.ball.trail = [];

  if (game.tuto.active && game.tuto.awaitingAction) {
    const curStep = TUTO_STEPS[game.tuto.stepIdx]?.id;
    if (curStep === 'ONE_TWO' && game.tuto.phase === 0) {
      game.tuto.phase = 1;
      game.tuto.runnerId = owner.id;
      document.getElementById('tutoHudGoal').textContent = `Bien ! Touche ${owner.name} pour lui remettre dans sa course !`;
    } else {
      reportTutoAction('ONE_TWO');
    }
  }
}

function computeShotAimY(owner, dx, dy) {
  const p0 = toScreen(owner.x, owner.y);
  const goalSy = toScreen(HALF_L, 0).sy;
  const deltaSy = Math.max(10, p0.sy - goalSy);
  const tRay = deltaSy / Math.max(1, -dy);
  const hitSx = p0.sx + dx * tRay;
  return toCanon(hitSx, goalSy).y;
}

function doShotFromSwipe(dx, dy, len) {
  if (game.ball.ownerTeam !== 'home') return;
  const owner = game.home.find((p) => p.id === game.ball.ownerId);
  if (!owner) return;

  const isFK = game.state === 'SET_PIECE' && game.setPieceType === 'FREE_KICK';
  const isPen = game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY';

  game.pendingStopReport = null; game.slingshot = null; game.shotPreview = null;
  game.kickOffWaiting = false; game.waveWaiting = false;
  if (!game.tuto.active) game.state = 'WAVE_ATTACK';

  if (!game.tuto.active) {
    game.matchStats.home.shots += 1;
    bumpPlayerStat(owner, 'home', 'shots');
  }
  sfx.shot();
  spawnParticles(owner.x, owner.y, 10, 'rgba(255,248,220,0.85)');

  const pwr = clamp((len - 18) / 145, 0.2, 1.0);
  if (pwr > 0.72) game.camShake = 0.22;
  const aimY = computeShotAimY(owner, dx, dy);

  const ownerOff = owner.stats?.offense ?? owner.stats?.shooting ?? 78;
  const ownerStr = owner.stats?.strength ?? owner.ovr ?? 75;
  const skillFactor = clamp(1.28 - (ownerOff - 70) * 0.016, 0.65, 1.32);
  let spreadMax = isPen ? 0.22 : 0.45;
  if (pwr > 0.78) spreadMax = (isPen ? 0.9 : 1.55) + ((pwr - 0.78) / 0.22) * 2.2;
  else if (pwr > 0.52) spreadMax = 0.45 + ((pwr - 0.52) / 0.26) * 0.95;

  let isUnmarkedShot = false;
  if (!isPen && !isFK && !game.tuto.active) {
    const distGoal = Math.hypot(HALF_L - owner.x, owner.y);
    const distPen = Math.max(0, distGoal - 18) * 0.13;
    const anglePen = clamp((Math.abs(owner.y) / Math.max(8, HALF_L - owner.x)) - 0.50, 0, 1.2) * 1.45;
    let closestDef = Infinity;
    for (const o of game.away) {
      if (o.hidden || o.role === 'GK' || o.fallTimer > 0) continue;
      closestDef = Math.min(closestDef, distPt(owner.x, owner.y, o.x, o.y));
    }
    isUnmarkedShot = distGoal <= 24 && closestDef >= 7.5;
    const pressPen = closestDef < 5.2 ? ((5.2 - closestDef) / 5.2) * 1.35 : 0;
    const snapRaw = (game.clockAnim - (owner.receivedAt ?? -10)) < 0.45 ? 1.05 : 0;
    const snapPen = isUnmarkedShot ? snapRaw * 0.4 : snapRaw;
    const stamPen = owner.stamina < 55 ? ((55 - owner.stamina) / 55) * 0.9 : 0;
    spreadMax += distPen + anglePen + pressPen + snapPen + stamPen;
    if (isUnmarkedShot) {
      const isStriker = owner.naturalRole === 'BU' || owner.role === 'BU';
      spreadMax *= isStriker ? 0.58 : 0.72;
    }
  }
  spreadMax *= skillFactor * getActiveWeather().shotErr;

  const jitterY = (Math.random() - 0.5) * 2 * spreadMax;
  const goalLineY = clamp(aimY + jitterY, -HALF_W + 1, HALF_W - 1);

  const snapOver = (!isPen && !isFK && !game.tuto.active && (game.clockAnim - (owner.receivedAt ?? -10)) < 0.45) ? (isUnmarkedShot ? 0.03 : 0.08) : 0;
  const overBase = pwr > 0.74 ? clamp((pwr - 0.74) * 1.65 * skillFactor + snapOver, 0, 0.42) : snapOver;
  const overBarProb = isUnmarkedShot ? overBase * 0.45 : overBase;
  const isOverBar = Math.random() < overBarProb;

  const endX = isOverBar ? HALF_L + 7.5 : HALF_L + 2.6;
  const distGoalX = Math.max(1.5, HALF_L - owner.x);
  const rayRatio = (endX - owner.x) / distGoalX;
  const endY = clamp(owner.y + (goalLineY - owner.y) * rayRatio, -HALF_W - 2, HALF_W + 2);

  const gk = game.away[0];
  gk.rushing = false;
  if (isPen) {
    const gkGuessRight = Math.random() < 0.56;
    const guessSide = goalLineY >= 0 ? 1 : -1;
    game.gkDiveY = gkGuessRight ? clamp(goalLineY, -GOAL_HALF_W + 0.35, GOAL_HALF_W - 0.35) : (-guessSide * 3.4);
    gk.diveDelay = 0.06;
  } else {
    if (Math.abs(goalLineY) <= GOAL_HALF_W + 2.2) game.gkDiveY = clamp(goalLineY, -GOAL_HALF_W + 0.3, GOAL_HALF_W - 0.3);
    else game.gkDiveY = clamp(goalLineY * 0.45, -GOAL_HALF_W + 0.35, GOAL_HALF_W - 0.35);
    gk.diveDelay = game.tuto.active ? 0.22 : clamp(0.085 - ((gk.stats.gk || 80) - 80) * 0.0025, 0.03, 0.12);
  }
  gk.diveTimer = 0.75;
  gk.diveDir = game.gkDiveY >= gk.y ? 1 : -1;

  const worldDx = endX - game.ball.x, worldDy = endY - game.ball.y;
  const d = Math.max(1, Math.hypot(worldDx, worldDy));
  const strBonus = clamp((ownerStr - 70) * 0.004, -0.06, 0.09);
  const spd = (46 + pwr * 38) * (1 + strBonus);

  owner.kickTimer = 0.34; owner.facing = Math.atan2(worldDy, worldDx); owner.stopped = false;
  game.pendingPass = null;
  game.ball.passerId = owner.id;
  game.ball.ownerId = null; game.ball.ownerTeam = null; game.ball.targetPlayerId = null; game.ball.isOneTwoPass = false;
  game.ball.mode = 'SHOT'; game.ball.prevMode = 'SHOT';
  game.ball.startX = game.ball.x; game.ball.startY = game.ball.y;
  game.ball.targetX = endX; game.ball.targetY = endY;
  game.ball.vx = 0; game.ball.vy = 0;
  game.ball.flightTime = 0; game.ball.flightDur = clamp(d / spd, 0.28, 0.98);
  game.ball.lobApex = isOverBar ? (6.2 + pwr * 4.2) : (isFK ? (2.6 + pwr * 2.2) : (0.35 + pwr * 0.85));
  game.ball.pendingOffside = false; game.ball.trail = [];
  game.ball.shotGoalLineY = goalLineY;
  game.ball.shotOverBar = isOverBar;
  game.ball.shotPower = pwr;
  game.ball.gkChecked = false;
  game.ball.wallChecked = !isFK;

  if (game.tuto.active && TUTO_STEPS[game.tuto.stepIdx]?.id !== 'SHOT') {
    reportTutoAction('SHOT');
  }
}

function doDribble(dirY) {
  const owner = game.home.find((p) => p.id === game.ball.ownerId);
  if (!owner) return;
  if (game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY') return;
  if ((owner.dribbleCooldown || 0) > 0) return;

  const chain = owner.dribbleChain || 0;
  const chainPenalty = chain === 0 ? 0 : (chain === 1 ? -0.18 : (chain === 2 ? -0.34 : -0.46));
  const burstScale = chain === 0 ? 1.0 : (chain === 1 ? 0.86 : (chain === 2 ? 0.74 : 0.65));

  const startX = owner.x, startY = owner.y;
  game.pendingStopReport = null; game.pendingPass = null;
  game.kickOffWaiting = false; game.waveWaiting = false;
  if (!game.tuto.active) { game.state = 'WAVE_ATTACK'; game.setPieceType = 'KICKOFF'; }

  const cuttingInside = owner.x > 30 && Math.abs(owner.y) > 10 && Math.sign(dirY) === -Math.sign(owner.y);
  owner.dribbleChain = chain + 1;
  owner.dribbleResetTimer = 1.35;
  owner.dribbleCooldown = 0.14;
  owner.dribbleTimer = 0.24;
  owner.dribbleVx = (cuttingInside ? 0.8 : 9.2) * burstScale;
  owner.dribbleVy = dirY * (cuttingInside ? 16.0 : 14.0) * burstScale;
  owner.kickTimer = 0.2; owner.contactTimer = 0; owner.stopped = false;

  const nearOpps = game.away.filter((o) => {
    if (o.hidden || o.role === 'GK' || o.fallTimer > 0) return false;
    const dxOpp = o.x - startX;
    const dyOpp = Math.abs(o.y - startY);
    return distPt(startX, startY, o.x, o.y) < 5.6 && dxOpp >= -1.8 && dxOpp <= 5.2 && dyOpp <= 4.2;
  });
  const duelDef = nearOpps.sort((a, b) => distPt(startX, startY, a.x, a.y) - distPt(startX, startY, b.x, b.y))[0];

  if (!game.tuto.active && duelDef) {
    const dDef = distPt(startX, startY, duelDef.x, duelDef.y);
    const wrongSide = ((duelDef.y - startY) * dirY > 0.8 && Math.abs(duelDef.y - startY) < 3.4) ? -0.32 : 0;
    const tooClose = dDef < 2.2 ? -0.16 : 0;
    const ownerOff = owner.stats?.offense ?? owner.stats?.passing ?? 75;
    const ownerSpd = owner.stats?.speed ?? owner.stats?.pace ?? 75;
    const ownerStr = owner.stats?.strength ?? owner.ovr ?? 75;
    const defDef = duelDef.stats?.defense ?? duelDef.stats?.defending ?? 75;
    const defStr = duelDef.stats?.strength ?? duelDef.ovr ?? 75;
    const atkScore = (ownerOff * 0.55 + ownerSpd * 0.25 + ownerStr * 0.20) * (owner.stamina < 55 ? 0.88 : 1.0);
    const defScore = defDef * 0.70 + defStr * 0.30;
    const pWin = clamp(0.58 + (atkScore - defScore) * 0.011 + wrongSide + tooClose + chainPenalty, 0.10, 0.84);
    const roll = Math.random();

    if (roll < pWin) {
      sfx.control(); sfx.crowdReact('DRIBBLE');
      duelDef.fallTimer = 0.95;
      duelDef.fallDir = dirY >= 0 ? -1 : 1;
      duelDef.tackleTimer = 0;
      owner.dribbleBoost = 0.40 * burstScale;
      game.matchStats.home.dribbles += 1;
      bumpPlayerStat(owner, 'home', 'dribbles');
      spawnParticles(duelDef.x, duelDef.y, 12, chain >= 1 ? 'rgba(250,204,21,0.9)' : 'rgba(140,210,120,0.9)');
    } else if (roll < pWin + 0.18) {
      sfx.control();
      owner.dribbleBoost = 0.14 * burstScale;
      owner.dribbleVx *= 0.55;
      owner.dribbleVy *= 0.65;
      spawnParticles(startX, startY, 7, 'rgba(250,204,21,0.75)');
    } else {
      const failLabel = chain >= 1
        ? `${chain + 1}e crochet anticipé par la défense !`
        : 'Crochet anticipé par la défense !';
      sfx.tackle();
      duelDef.tackleTimer = 0.48;
      const ddx = owner.x - duelDef.x, ddy = owner.y - duelDef.y;
      const dd = Math.max(0.01, Math.hypot(ddx, ddy));
      duelDef.tackleDirX = ddx / dd;
      duelDef.tackleDirY = ddy / dd;
      owner.fallTimer = 0.72;
      owner.fallDir = dirY >= 0 ? 1 : -1;
      owner.stopped = true;
      owner.sprintHeld = false;
      owner.dribbleChain = 0;
      owner.dribbleResetTimer = 0;
      owner.dribbleTimer = 0.12;
      owner.dribbleVx = -2.2;
      owner.dribbleVy = dirY * 3.0;
      game.ball.ownerId = null;
      game.ball.ownerTeam = 'away';
      game.ball.mode = 'NONE';
      game.ball.vx = 0; game.ball.vy = 0;
      game.ball.x = duelDef.x + duelDef.tackleDirX * 1.4;
      game.ball.y = duelDef.y + duelDef.tackleDirY * 1.4;
      game.shotPreview = null;
      game.activePointers.clear();
      game.inputLockTimer = 0.78;
      game.pendingLoss = {
        timer: 0.72,
        reason: failLabel,
        defId: duelDef.id,
      };
      spawnParticles(duelDef.x, duelDef.y, 12, 'rgba(248,113,113,0.9)');
      showBanner('BALLON PERDU', failLabel, 'conceded', 700);
      return;
    }
  } else {
    sfx.control();
    owner.dribbleBoost = 0.25;
    spawnParticles(startX, startY, 7, 'rgba(130,210,120,0.75)');
  }

  if (game.tuto.active && TUTO_STEPS[game.tuto.stepIdx]?.id === 'DRIBBLE') {
    const targetDef = game.tuto.dribbledCount === 0 ? game.away[2] : game.away[3];
    const dDef = distPt(owner.x, owner.y, targetDef.x, targetDef.y);
    if (dDef <= 15.5) {
      sfx.crowdReact('DRIBBLE');
      // Le défenseur tombe sur place (ne disparaît plus !)
      targetDef.fallTimer = 1.3;
      targetDef.fallDir = dirY >= 0 ? -1 : 1;
      targetDef.tackleTimer = 0;
      spawnParticles(targetDef.x, targetDef.y, 14, 'rgba(140,210,120,0.92)');
      game.tuto.dribbledCount += 1;
      if (game.tuto.dribbledCount === 1) {
        game.away[3].y = clamp(owner.y, -16, 16);
        document.getElementById('tutoHudGoal').textContent = '1/2 ! Efface maintenant le deuxième défenseur !';
      } else {
        reportTutoAction('DRIBBLE', 'Double crochet réussi ! Les deux défenseurs sont à terre.', 720);
      }
    } else {
      document.getElementById('tutoHudGoal').textContent = 'Trop tôt ! Attends d\'arriver juste devant le défenseur';
    }
  } else {
    reportTutoAction('DRIBBLE');
  }
}

function finishCatch(receiver) {
  const completedMode = game.ball.prevMode || game.ball.mode;
  game.ball.x = receiver.x + 1.1; game.ball.y = receiver.y; game.ball.z = 0;
  game.ball.vx = 0; game.ball.vy = 0; game.ball.looseTimer = 0;
  game.ball.trail = [];
  game.ball.ownerId = receiver.id; game.ball.ownerTeam = 'home';
  game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.pendingOffside = false;
  receiver.graceTimer = 0.85; receiver.contactTimer = 0; receiver.stopped = false;
  receiver.dribbleChain = 0; receiver.dribbleResetTimer = 0;
  if (!game.tuto.active && game.ball.passerId && game.ball.passerId !== receiver.id) {
    const passer = game.home.find((p) => p.id === game.ball.passerId);
    if (passer) {
      game.matchStats.home.passesOk += 1;
      bumpPlayerStat(passer, 'home', 'passesOk');
      game.matchStats.lastPass = { passerId: passer.id, receiverId: receiver.id, at: game.elapsed + (game.half - 1) * game.halfDuration };
    }
  }
  sfx.control();
  spawnParticles(receiver.x, receiver.y, completedMode === 'LOB' ? 7 : 3, 'rgba(235,240,215,0.7)');

  if (game.tuto.active && game.tuto.awaitingAction) {
    const curStep = TUTO_STEPS[game.tuto.stepIdx]?.id;
    if (curStep === 'PASS') {
      reportTutoAction('PASS', 'Passe réussie ! Tu maîtrises la visée.', 380);
    } else if (curStep === 'LOB') {
      if (completedMode === 'LOB') reportTutoAction('LOB', 'Magnifique lob retombé pile sur le pied !', 420);
      else showTutoModal('FAIL', 'Ta passe est restée au sol. Fais un double tap rapide sur ton coéquipier pour la lober !');
    } else if (curStep === 'CALL_AND_PASS' && game.tuto.phase === 1) {
      reportTutoAction('CALL_AND_PASS', 'Superbe ! Ton appel puis ta passe en profondeur ont ouvert la défense.', 420);
    } else if (curStep === 'ONE_TWO' && game.tuto.phase === 1 && receiver.id === game.tuto.runnerId) {
      receiver.oneTwoTarget = false;
      reportTutoAction('ONE_TWO', 'Magnifique une-deux mené jusqu\'au bout !', 420);
    }
  }
}

function triggerGoal() {
  sfx.goal();
  game.camShake = 0.35;
  const scorer = game.home.find((p) => p.id === game.ball.passerId) || game.home[9];
  game.netShake = 1.0; game.ball.ownerId = null; game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.trail = []; game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE';
  game.setPieceType = 'KICKOFF';
  if (game.tuto.active) {
    game.goalPause = 0.9;
    showBanner('BUT !', `${scorer.name}`, 'goal', 820);
    reportTutoAction('SHOT', 'Superbe tir cadré au fond des filets !', 700);
  } else {
    game.score.home += 1; game.goalPause = 1.3;
    game.afterGoalTurn = 'AWAY';
    bumpPlayerStat(scorer, 'home', 'goals');
    const lp = game.matchStats.lastPass;
    const nowT = game.elapsed + (game.half - 1) * game.halfDuration;
    if (lp && lp.receiverId === scorer.id && lp.passerId !== scorer.id && (nowT - lp.at) <= 8) {
      const ast = game.home.find((p) => p.id === lp.passerId);
      if (ast) bumpPlayerStat(ast, 'home', 'assists');
    }
    game.matchStats.lastPass = null;
    game.matchScorers.push({ playerId: scorer.id, name: scorer.name, min: getMinute(), team: 'home' });
    showBanner('BUT !', `${scorer.name} · ${getMinute()}'`, 'goal', 1200);
  }
}

function triggerConcededGoal(scorer) {
  sfx.concede();
  game.camShake = 0.35;
  game.score.away += 1;
  bumpPlayerStat(scorer, 'away', 'goals');
  if (game.simPlan && game.simPlan.pattern !== 'LONG_SHOT') {
    const astIdx = game.simPlan.pattern === 'CENTRAL_ONETWO' ? game.simPlan.midIdx : game.simPlan.wingerIdx;
    const ast = game.away[astIdx];
    if (ast && ast.id !== scorer.id) bumpPlayerStat(ast, 'away', 'assists');
  }
  game.matchScorers.push({ playerId: scorer.id, name: scorer.name, min: getMinute(), team: 'away' });
  game.botNetShake = 1.0;
  game.goalPause = 1.45;
  game.afterGoalTurn = 'HOME';
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');
  showBanner('BUT ENCAISSÉ !', `${getTeamMeta('away').name} · ${scorer.name} (${getMinute()}')`, 'conceded', 1350);
}

function closeFullTimeModal() {
  clearTimeout(game.fullTimeTimer);
  game.fullTimeTimer = null;
  game.pendingFullTime = null;
  document.getElementById('fullTimeModal')?.classList.remove('open');
}

function computeMotm(ft) {
  const winH = ft.score.home > ft.score.away;
  const winA = ft.score.away > ft.score.home;
  let best = null;
  let bestScore = -1;
  for (const ps of Object.values(ft.stats.players)) {
    const winBonus = (ps.team === 'home' && winH) || (ps.team === 'away' && winA) ? 0.6 : 0;
    const csBonus = ps.role === 'GK' && ((ps.team === 'home' && ft.score.away === 0) || (ps.team === 'away' && ft.score.home === 0)) ? 0.8 : 0;
    const raw = 6.0 + ps.goals * 1.45 + ps.assists * 0.85 + ps.saves * 0.65 + ps.dribbles * 0.35 + ps.onTarget * 0.25 + ps.tackles * 0.4 + ps.passesOk * 0.08 + winBonus + csBonus;
    if (raw > bestScore) {
      bestScore = raw;
      best = { ...ps, rating: clamp(raw, 6.0, 9.9) };
    }
  }
  if (!best) {
    const gk = ft.score.away <= ft.score.home ? game.home[0] : game.away[0];
    return {
      name: gk?.name || 'Gardien', num: gk?.num || 1,
      team: ft.score.away <= ft.score.home ? 'home' : 'away',
      rating: 6.8, detail: 'Match fermé · Solide dans les buts',
    };
  }
  const bits = [];
  if (best.goals) bits.push(`${best.goals} but${best.goals > 1 ? 's' : ''}`);
  if (best.assists) bits.push(`${best.assists} passe${best.assists > 1 ? 's' : ''} déc.`);
  if (best.saves) bits.push(`${best.saves} arrêt${best.saves > 1 ? 's' : ''}`);
  if (best.dribbles) bits.push(`${best.dribbles} dribble${best.dribbles > 1 ? 's' : ''}`);
  if (best.tackles) bits.push(`${best.tackles} récup.`);
  if (!bits.length && best.onTarget) bits.push(`${best.onTarget} tir${best.onTarget > 1 ? 's' : ''} cadré${best.onTarget > 1 ? 's' : ''}`);
  if (!bits.length && best.passesOk) bits.push(`${best.passesOk} passes réussies`);
  return {
    ...best,
    detail: bits.slice(0, 3).join(' · ') || 'Influence décisive',
  };
}

function buildCrowdReaction(ft) {
  const h = ft.score.home, a = ft.score.away;
  const diff = h - a, total = h + a;
  const hs = ft.stats.home, as = ft.stats.away;
  if (diff >= 3) return { mood: '5/5 ★', title: 'Le stade est en fusion', text: `Ovation debout au coup de sifflet final ! ${ft.homeMeta.name} a surclassé ${ft.awayMeta.name}.` };
  if (diff > 0 && hs.shots < as.shots) return { mood: '4/5 ★', title: 'Un hold-up chirurgical', text: `Réalisme implacable devant le but : les supporters exultent malgré la pression adverse.` };
  if (diff > 0 && a === 0) return { mood: '4.5/5 ★', title: 'Solide des deux côtés', text: `Clean sheet et victoire méritée : les chants résonnent encore dans les tribunes.` };
  if (diff > 0) return { mood: '4/5 ★', title: 'Soirée réussie', text: `Applaudissements nourris : le public salue l'intensité et la victoire.` };
  if (diff === 0 && total >= 4) return { mood: '4.5/5 ★', title: 'Un spectacle de folie', text: `Personne ne veut quitter le stade après ce match nul totalement débridé (${h}-${a}).` };
  if (diff === 0 && total === 0) return { mood: '2.5/5 ★', title: 'Bataille tactique fermée', text: `Quelques bâillements en tribune, mais les défenses n'ont rien laissé passer.` };
  if (diff === 0) return { mood: '3/5 ★', title: 'Partage des points', text: `Applaudissements mesurés : chaque équipe a eu ses temps forts.` };
  if (diff <= -3) return { mood: '1/5 ★', title: 'Soirée à oublier', text: `Grosse déception dans le stade : le public quitte déjà les gradins en silence.` };
  if (hs.shots > as.shots + 2) return { mood: '2.5/5 ★', title: 'Cruel au vu des occasions', text: `Murmures de frustration : ${ft.homeMeta.name} a poussé jusqu'au bout sans concrétiser.` };
  return { mood: '2/5 ★', title: 'Revers amer', text: `Quelques sifflets timides à la sortie, le groupe va devoir réagir au prochain match.` };
}

function statBarHtml(label, hDisp, aDisp, hVal, aVal) {
  const sum = Math.max(0.01, hVal + aVal);
  const hp = (hVal === 0 && aVal === 0) ? 50 : Math.round((hVal / sum) * 100);
  const ap = 100 - hp;
  return `
    <div>
      <div class="ft-stat-top"><span>${hDisp}</span><span>${label}</span><span>${aDisp}</span></div>
      <div class="ft-bar"><i class="h" style="width:${hp}%"></i><i class="a" style="width:${ap}%"></i></div>
    </div>`;
}

function renderFullTimeModal(ft) {
  const h = ft.score.home, a = ft.score.away;
  const badge = document.getElementById('ftBadge');
  badge.className = `ft-res ${h > a ? 'win' : (h < a ? 'loss' : 'draw')}`;
  badge.textContent = h > a ? 'FIN · VICTOIRE' : (h < a ? 'FIN · DÉFAITE' : 'FIN · MATCH NUL');
  const wInfo = WEATHER_TYPES[ft.weather || 'CLEAR'];
  document.getElementById('ftMeta').textContent = ft.isCareer
    ? `${ft.fix.comp || 'Carrière'} · ${wInfo?.icon || ''} ${wInfo?.label || ''}`
    : `${wInfo?.icon || '☀️'} Match rapide`;

  document.getElementById('ftScoreboard').innerHTML = `
    <div class="ft-team">
      <div class="ft-shirt" style="background:${ft.kits.homeKit.shirt};color:${ft.kits.homeKit.num};">${ft.homeMeta.short}</div>
      <div class="ft-tname">${ft.homeMeta.name}</div>
    </div>
    <div class="ft-score">${h} - ${a}</div>
    <div class="ft-team">
      <div class="ft-shirt" style="background:${ft.kits.awayKit.shirt};color:${ft.kits.awayKit.num};">${ft.awayMeta.short}</div>
      <div class="ft-tname">${ft.awayMeta.name}</div>
    </div>`;

  const hGoals = ft.scorers.filter((s) => s.team === 'home').sort((x, y) => x.min - y.min).map((s) => `⚽ ${s.name} ${s.min}'`).join('<br/>');
  const aGoals = ft.scorers.filter((s) => s.team === 'away').sort((x, y) => x.min - y.min).map((s) => `${s.min}' ${s.name} ⚽`).join('<br/>');
  document.getElementById('ftScorers').innerHTML = `<div>${hGoals || '<span style="opacity:.45;">—</span>'}</div><div>${aGoals || '<span style="opacity:.45;">—</span>'}</div>`;

  const motm = computeMotm(ft);
  const motmClub = motm.team === 'home' ? ft.homeMeta.name : ft.awayMeta.name;
  document.getElementById('ftMotm').innerHTML = `
    <div>
      <div class="ft-motm-tag">★ Homme du match</div>
      <div class="ft-motm-name">#${motm.num} ${motm.name} <span style="font-size:10px;opacity:.7;">(${motmClub})</span></div>
      <div class="ft-motm-sub">${motm.detail}</div>
    </div>
    <div class="ft-motm-rating">${motm.rating.toFixed(1)}</div>`;

  const hs = ft.stats.home, as = ft.stats.away;
  const totalPoss = Math.max(0.01, hs.possTime + as.possTime);
  const hPoss = Math.round((hs.possTime / totalPoss) * 100);
  const aPoss = 100 - hPoss;
  const hPassTot = Math.max(hs.passes, hs.passesOk);
  const aPassTot = Math.max(as.passes, as.passesOk);
  const pills = [];
  if (hs.dribbles) pills.push(`${hs.dribbles} dribble${hs.dribbles > 1 ? 's' : ''} réussi${hs.dribbles > 1 ? 's' : ''}`);
  if (hs.offsides) pills.push(`${hs.offsides} hors-jeu`);
  if (hs.posts) pills.push(`${hs.posts} poteau${hs.posts > 1 ? 'x' : ''}`);
  if (hs.setPieces) pills.push(`${hs.setPieces} coup${hs.setPieces > 1 ? 's' : ''} arrêté${hs.setPieces > 1 ? 's' : ''}`);

  document.getElementById('ftStats').innerHTML = [
    statBarHtml('Possession', `${hPoss}%`, `${aPoss}%`, hPoss, aPoss),
    statBarHtml('Tirs (cadrés)', `${hs.shots} (${hs.onTarget})`, `${as.shots} (${as.onTarget})`, hs.shots, as.shots),
    statBarHtml('Passes réussies', `${hs.passesOk}/${hPassTot}`, `${as.passesOk}/${aPassTot}`, hs.passesOk, as.passesOk),
    statBarHtml('Récupérations', hs.tackles, as.tackles, hs.tackles, as.tackles),
    statBarHtml('Arrêts gardien', hs.saves, as.saves, hs.saves, as.saves),
    pills.length ? `<div class="ft-pills">${pills.map((x) => `<span class="ft-pill">${x}</span>`).join('')}</div>` : '',
  ].join('');

  const crowd = buildCrowdReaction(ft);
  document.getElementById('ftCrowd').innerHTML = `
    <div class="ft-crowd-head"><span>Réaction du public</span><span>${crowd.mood}</span></div>
    <div class="ft-crowd-title">${crowd.title}</div>
    <div class="ft-crowd-text">${crowd.text}</div>`;

  const evEl = document.getElementById('ftEvents');
  const lines = [];
  ft.events.injuries.forEach((inj) => lines.push(`🏥 Blessure : ${inj.name} (${inj.weeks} sem.)`));
  ft.events.cards.forEach((c) => lines.push(`${c.type === 'R' ? '🟥 Carton rouge' : '🟨 Carton jaune'} : ${c.name}`));
  if (lines.length) { evEl.style.display = 'block'; evEl.innerHTML = lines.join('<br/>'); }
  else evEl.style.display = 'none';

  const pBtn = document.getElementById('ftPrimaryBtn');
  const sBtn = document.getElementById('ftSecondaryBtn');
  const hBtn = document.getElementById('ftHomeBtn');

  if (ft.isCareer) {
    pBtn.textContent = 'Retour à la carrière';
    sBtn.style.display = 'none';
    hBtn.style.display = 'none';
    pBtn.onclick = () => {
      if (ft.committed) return;
      ft.committed = true;
      const { fix, hg, ag, scorers, events } = ft;
      game.careerFixture = null;
      game.careerMeta = null;
      game.weather = 'CLEAR';
      game.matchScorers = [];
      closeFullTimeModal();
      recordCareerMatchResult({
        homeId: fix.homeId, awayId: fix.awayId, hg, ag, scorers,
        injuries: events.injuries, cards: events.cards,
        weather: fix.weather, comp: fix.comp, simulated: false,
      }).then((report) => returnToCareerFromMatch(report));
    };
  } else {
    pBtn.textContent = 'Rejouer';
    sBtn.style.display = '';
    hBtn.style.display = '';
    pBtn.onclick = () => {
      closeFullTimeModal();
      game.score = { home: 0, away: 0 }; game.wave = 0; game.lastSetPieceWave = -3;
      game.homeSquad = buildSquadFromPreset(game.homeTeamId, 'home');
      game.awaySquad = buildSquadFromPreset(game.awayTeamId, 'away');
      startHalf(1);
    };
    sBtn.onclick = () => {
      closeFullTimeModal();
      game.state = 'PRE_MATCH';
      openOverlay('PRE_MATCH');
    };
    hBtn.onclick = () => showHomeScreen();
  }
}

function queueFullTimeScreen() {
  sfx.whistle(true);
  if (game.score.home > game.score.away) sfx.crowdReact('GOAL');
  else if (game.score.home < game.score.away) sfx.crowdReact('CONCEDE');
  else sfx.crowdReact('DRIBBLE');

  document.getElementById('overlay').classList.remove('open');
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');

  const isCareer = Boolean(game.careerFixture);
  const fix = game.careerFixture;
  const ft = {
    isCareer,
    fix,
    hg: isCareer ? (fix.isHome ? game.score.home : game.score.away) : game.score.home,
    ag: isCareer ? (fix.isHome ? game.score.away : game.score.home) : game.score.away,
    score: { ...game.score },
    scorers: [...game.matchScorers],
    stats: {
      home: { ...game.matchStats.home },
      away: { ...game.matchStats.away },
      players: { ...game.matchStats.players },
    },
    events: isCareer ? rollPlayedMatchEvents() : { injuries: [], cards: [] },
    homeMeta: getTeamMeta('home'),
    awayMeta: getTeamMeta('away'),
    kits: resolveMatchKits(game.homeTeamId, game.awayTeamId),
    weather: game.weather,
    committed: false,
  };
  game.pendingFullTime = ft;
  syncHudControls();

  const flashKind = ft.score.home > ft.score.away ? 'goal' : (ft.score.home < ft.score.away ? 'conceded' : 'setpiece');
  showBanner('FIN DU MATCH', `${ft.homeMeta.short} ${ft.score.home} - ${ft.score.away} ${ft.awayMeta.short}`, flashKind, 1050);

  clearTimeout(game.fullTimeTimer);
  game.fullTimeTimer = setTimeout(() => {
    if (game.state !== 'FULL_TIME' || !game.pendingFullTime) return;
    renderFullTimeModal(game.pendingFullTime);
    document.getElementById('fullTimeModal').classList.add('open');
  }, 1100);
}

function openOverlay(mode) {
  if (mode === 'FULL_TIME') {
    queueFullTimeScreen();
    return;
  }
  if (mode !== 'PRE_MATCH') sfx.whistle(true);
  const ov = document.getElementById('overlay'), title = document.getElementById('ovTitle'), btn = document.getElementById('ovBtn');
  const grid = document.getElementById('selectGrid'), dual = document.getElementById('squadsDetails'), hero = document.getElementById('matchupHero');
  if (mode === 'PRE_MATCH') {
    title.textContent = 'Match rapide';
    grid.style.display = 'flex'; if (dual) { dual.style.display = 'block'; dual.open = false; } hero.style.display = 'grid';
    btn.textContent = 'Coup d\'envoi'; renderTeamPicker();
  } else if (mode === 'HALF_TIME') {
    title.textContent = `Mi-temps (${game.score.home} - ${game.score.away})`;
    grid.style.display = 'none'; if (dual) dual.style.display = 'none'; hero.style.display = 'grid';
    btn.textContent = '2e Mi-temps'; renderTeamPicker();
  } else {
    title.textContent = `Fin du match (${game.score.home} - ${game.score.away})`;
    grid.style.display = 'flex'; if (dual) dual.style.display = 'none'; hero.style.display = 'grid';
    btn.textContent = 'Rejouer'; renderTeamPicker();
  }
  ov.classList.add('open');
  syncHudControls();
}

function startHalf(n) {
  sfx.whistle(false);
  game.half = n;
  game.elapsed = 0;
 if (n === 1) {
    game.matchScorers = [];
    game.matchStats = createEmptyMatchStats();
  } else if (n === 2) {
    game.home.forEach((p) => { p.stamina = clamp(p.stamina + 20, 0, 100); });
  }
  document.getElementById('overlay').classList.remove('open');
  startWave(true);
}

function restartFullMatch() {
  closePauseMenu();
  game.score = { home: 0, away: 0 };
  game.matchScorers = [];
  game.wave = 0;
  game.lastSetPieceWave = -3;
  if (game.careerFixture && game.careerMeta) {
    game.homeSquad = buildCareerSquad(game.careerMeta.home, 'home');
    game.awaySquad = buildCareerSquad(game.careerMeta.away, 'away');
  } else {
    game.homeSquad = buildSquadFromPreset(game.homeTeamId, 'home');
    game.awaySquad = buildSquadFromPreset(game.awayTeamId, 'away');
  }
  startHalf(1);
}

function openPauseMenu() { if (['HOME', 'PRE_MATCH', 'HALF_TIME', 'FULL_TIME', 'TUTORIAL'].includes(game.state)) return; game.paused = true; document.getElementById('pauseMenu').classList.add('open'); }
function closePauseMenu() { game.paused = false; document.getElementById('pauseMenu').classList.remove('open'); }
function openTacticsDrawer() { document.getElementById('pauseMenu').classList.remove('open'); game.subPick = { pitchIdx: null, benchIdx: null }; renderTacticsDrawer(); document.getElementById('tacticsDrawer').classList.add('open'); }

function openSettingsModal() {
  syncSettingsUi();
  renderSaveSlots();
  document.getElementById('settingsModal').classList.add('open');
}
function closeSettingsModal() {
  document.getElementById('settingsModal').classList.remove('open');
}
function ensureTeamSizeSettingUI() {
  if (document.getElementById('teamSizeSettingWrap')) return;
  const refBtn = document.getElementById('defModePitchBtn');
  const refRow = refBtn?.parentElement;
  const refHint = document.getElementById('defModeHint');
  if (!refBtn || !refRow || !refHint || !refHint.parentElement) return;

  const baseCls = refBtn.className.replace(/\bactive\b/g, '').trim();
  const wrap = document.createElement('div');
  wrap.id = 'teamSizeSettingWrap';
  wrap.style.marginTop = '12px';

  const lbl = document.createElement('div');
  lbl.textContent = 'Format sur le terrain';
  lbl.style.cssText = 'font-size:12px;font-weight:800;margin-bottom:6px;opacity:0.9;';

  const row = document.createElement('div');
  row.className = refRow.className;

  [8, 9, 11].forEach((sz) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = `teamSize${sz}Btn`;
    if (baseCls) b.className = baseCls;
    b.textContent = `${sz}v${sz}`;
    b.onclick = () => {
      settings.teamSize = sz;
      saveSettings(settings);
      applyActiveTeamSize();
      syncSettingsUi();
    };
    row.appendChild(b);
  });

  const hint = document.createElement('div');
  hint.id = 'teamSizeHint';
  hint.className = refHint.className;

  wrap.appendChild(lbl);
  wrap.appendChild(row);
  wrap.appendChild(hint);
  refHint.insertAdjacentElement('afterend', wrap);
}
function syncSettingsUi() {
  document.getElementById('defModePitchBtn').classList.toggle('active', settings.defMode === 'PITCH');
  document.getElementById('defModeTickerBtn').classList.toggle('active', settings.defMode === 'TICKER');
  document.getElementById('defModeHint').textContent = settings.defMode === 'PITCH'
    ? 'Tu regardes les contre-attaques adverses se dérouler sur le terrain (contrôles verrouillés).'
    : 'Un bandeau commenté défile en direct pendant l\'attaque adverse : impossible de confondre avec tes phases de jeu.';
  document.getElementById('setSoundOnBtn').classList.toggle('active', settings.sound);
  document.getElementById('setSoundOffBtn').classList.toggle('active', !settings.sound);
  ensureTeamSizeSettingUI();
  const sz = getTeamSize();
  [8, 9, 11].forEach((n) => {
    document.getElementById(`teamSize${n}Btn`)?.classList.toggle('active', sz === n);
  });
  const szHint = document.getElementById('teamSizeHint');
  if (szHint) {
    szHint.textContent = sz === 8
      ? 'Terrain très aéré (7 de champ + gardien) : idéal pour combiner.'
      : sz === 9
        ? 'Bon compromis entre espaces libres et densité.'
        : 'Format complet 11v11 (tous les titulaires visibles).';
  }
  syncHudControls();
}

function renderTacticsDrawer() {
  document.getElementById('subsLeftBadge').textContent = `${game.homeSquad.bench.length} banc`;
  const fRow = document.getElementById('drawerFormRow');
  fRow.innerHTML = '';
  FORMATIONS.forEach((f) => {
    const b = document.createElement('button');
    b.textContent = f.label;
    if (f.id === game.homeFormation) b.classList.add('active');
    b.onclick = () => {
      game.homeFormation = f.id;
      applyActiveTeamSize();
      renderTacticsDrawer();
    };
    fRow.appendChild(b);
  });
  const sRow = document.getElementById('drawerStratRow');
  sRow.innerHTML = '';
  STRATEGIES.forEach((s, idx) => {
    const b = document.createElement('button');
    b.textContent = s.label;
    if (idx === game.homeStratIdx) b.classList.add('active');
    b.onclick = () => {
      game.homeStratIdx = idx;
      renderTacticsDrawer();
    };
    sRow.appendChild(b);
  });

  const pList = document.getElementById('pitchSquadList');
  const bList = document.getElementById('benchSquadList');
  pList.innerHTML = '';
  bList.innerHTML = '';
  game.homeSquad.pitch.forEach((p, idx) => {
    const pos = p.naturalRole && p.naturalRole !== 'SUB' ? p.naturalRole : p.role;
    const d = document.createElement('div');
    d.className = `sub-item ${game.subPick.pitchIdx === idx ? 'picked' : ''}`;
    d.innerHTML = `<span><b>${pos}</b> #${p.num} ${p.name}</span><span>${p.ovr} · ${Math.round(p.stamina)}%</span>`;
    d.onclick = () => {
      game.subPick.pitchIdx = idx;
      renderTacticsDrawer();
    };
    pList.appendChild(d);
  });
  game.homeSquad.bench.forEach((p, idx) => {
    const pos = p.naturalRole && p.naturalRole !== 'SUB' ? p.naturalRole : (p.stats?.gk >= 50 ? 'GK' : '—');
    const d = document.createElement('div');
    d.className = `sub-item ${game.subPick.benchIdx === idx ? 'picked' : ''}`;
    d.innerHTML = `<span><b>${pos}</b> #${p.num} ${p.name}</span><span>${p.ovr} · ${Math.round(p.stamina)}%</span>`;
    d.onclick = () => {
      game.subPick.benchIdx = idx;
      renderTacticsDrawer();
    };
    bList.appendChild(d);
  });
}

function resolvePlayerCollisions() {
  const all = [...game.home, ...game.away].filter((p) => !p.hidden && p.fallTimer <= 0);
  const ownerId = game.ball.ownerTeam === 'home' ? game.ball.ownerId : null;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), minDist = PLAYER_RADIUS * 2;
    if (d > 0.0001 && d < minDist) {
      const ov = minDist - d, nx = dx / d, ny = dy / d;
      const aAnchor = a.id === ownerId && a.stopped;
      const bAnchor = b.id === ownerId && b.stopped;
      const aShare = aAnchor && !bAnchor ? 0.0 : (!aAnchor && bAnchor ? 1.0 : 0.5);
      const bShare = 1.0 - aShare;
      a.x = clamp(a.x - nx * ov * aShare, -HALF_L + 1, HALF_L - 1);
      a.y = clamp(a.y - ny * ov * aShare, -HALF_W + 1, HALF_W - 1);
      b.x = clamp(b.x + nx * ov * bShare, -HALF_L + 1, HALF_L - 1);
      b.y = clamp(b.y + ny * ov * bShare, -HALF_W + 1, HALF_W - 1);

      // Coupe la vitesse qui pousse encore vers l'autre joueur (évite de glisser/tourner autour)
      const aVn = a.vx * nx + a.vy * ny;
      if (aVn > 0 && aShare > 0) { a.vx -= aVn * nx; a.vy -= aVn * ny; }
      const bVn = b.vx * nx + b.vy * ny;
      if (bVn < 0 && bShare > 0) { b.vx -= bVn * nx; b.vy -= bVn * ny; }
    }
  }
}

function findClosestChaser(tx, ty, excludeId) {
  let best = null, bestD = Infinity;
  for (const p of game.home) {
    if (p.hidden || p.role === 'GK' || p.id === excludeId) continue;
    const d = distPt(p.x, p.y, tx, ty);
    if (d < bestD) { bestD = d; best = p; }
  }
  return { player: best, dist: bestD };
}

function updatePlayerMotion(p, prevX, prevY, dt) {
  const dx = p.x - prevX, dy = p.y - prevY;
  const instVx = dt > 0.0001 ? dx / dt : 0, instVy = dt > 0.0001 ? dy / dt : 0;
  p.vx += (instVx - p.vx) * Math.min(1, dt * 14);
  p.vy += (instVy - p.vy) * Math.min(1, dt * 14);
  p.speed = Math.hypot(p.vx, p.vy);
  if (p.speed > 0.6) {
    p.facing = Math.atan2(p.vy, p.vx);
    p.stride += p.speed * dt * 1.45;
  }
}

function stepGoalkeeper(gk, dt, owner) {
  const prevX = gk.x, prevY = gk.y;
  gk.diveTimer = Math.max(0, gk.diveTimer - dt);
  if (game.ball.mode === 'SHOT') {
    gk.rushing = false;
    gk.x += (HALF_L - 1.6 - gk.x) * Math.min(1, dt * 6);
    if (gk.diveDelay > 0) { gk.diveDelay = Math.max(0, gk.diveDelay - dt); updatePlayerMotion(gk, prevX, prevY, dt); return null; }
    const gkSpd = clamp(13.5 + ((gk.stats.gk || 80) - 75) * 0.22, 11.5, 18.5);
    const diff = game.gkDiveY - gk.y;
    gk.y = clamp(gk.y + clamp(diff, -gkSpd * dt, gkSpd * dt), -GOAL_HALF_W + 0.3, GOAL_HALF_W - 0.3);
    updatePlayerMotion(gk, prevX, prevY, dt);
    return null;
  }

  const looseInBox = !game.tuto.active && game.ball.mode === 'LOOSE' && game.ball.x > HALF_L - 20 && Math.abs(game.ball.y) < 22;
  const carrierInDangerBox = !game.tuto.active && owner &&
    owner.x > HALF_L - 16.5 && Math.abs(owner.y) < 15.5 &&
    (owner.boxTimer > 0.65 || distPt(owner.x, owner.y, HALF_L - 1.6, 0) < 13.0);

  if (looseInBox) {
    gk.rushing = true;
    const dx = game.ball.x - gk.x, dy = game.ball.y - gk.y, d = Math.max(0.01, Math.hypot(dx, dy));
    gk.x = clamp(gk.x + (dx / d) * 14.5 * dt, HALF_L - 17, HALF_L - 1.2);
    gk.y = clamp(gk.y + (dy / d) * 14.5 * dt, -15, 15);
    updatePlayerMotion(gk, prevX, prevY, dt);
    return null;
  }

  if (carrierInDangerBox) {
    gk.rushing = true;
    const dx = owner.x - gk.x, dy = owner.y - gk.y, d = Math.max(0.01, Math.hypot(dx, dy));
    gk.x = clamp(gk.x + (dx / d) * 13.8 * dt, HALF_L - 15.5, HALF_L - 1.2);
    gk.y = clamp(gk.y + (dy / d) * 13.8 * dt, -13, 13);
    updatePlayerMotion(gk, prevX, prevY, dt);
    if (d < 3.6 && owner.dribbleBoost <= 0.12) {
      gk.diveTimer = 0.55; gk.diveDelay = 0; gk.diveDir = dy >= 0 ? 1 : -1;
      sfx.save(); sfx.crowdReact('MISS');
      spawnParticles(owner.x, owner.y, 9);
      simDefense('Sortie du gardien !');
      return 'STOLEN';
    }
  } else {
    gk.rushing = false;
    gk.x += (HALF_L - 1.6 - gk.x) * Math.min(1, dt * 4.5);
    const trackY = clamp(game.ball.y * 0.24, -GOAL_HALF_W + 1.1, GOAL_HALF_W - 1.1);
    gk.y += (trackY - gk.y) * Math.min(1, dt * 4.8);
    updatePlayerMotion(gk, prevX, prevY, dt);
  }
  return null;
}

function stepSimDefenseAnimation(dt) {
  game.simTimer -= dt;
  const progress = clamp(1 - game.simTimer / Math.max(0.1, game.simDuration), 0, 1);
  document.getElementById('simBar').style.width = `${progress * 100}%`;
  document.getElementById('tickerBar').style.width = `${progress * 100}%`;
  document.getElementById('simClock').textContent = `+${Math.max(1, getMinute() - game.simStartMinute)}'`;
  document.getElementById('tickerClock').textContent = `${getMinute()}'`;

  const card = document.getElementById('simCard');
  const tCard = document.getElementById('tickerCard');
  const lineEl = document.getElementById('simLine');

  if (game.simOutcome === 'OFFSIDE' || !game.simPlan) {
    lineEl.textContent = 'Drapeau levé · Coup franc pour l\'adversaire';
    if (game.simTimer <= 0) startWave(false);
    return;
  }

  const plan = game.simPlan;
  const mid = game.away[plan.midIdx];
  const winger = game.away[plan.wingerIdx];
  const oppWing = game.away[plan.oppWingIdx];
  const striker = game.away[plan.strikerIdx];
  const def = game.home[plan.defIdx];
  const homeGk = game.home[0];
  homeGk.diveTimer = Math.max(0, homeGk.diveTimer - dt);
  def.tackleTimer = Math.max(0, def.tackleTimer - dt);

  const prevMidX = mid.x, prevMidY = mid.y;
  const prevWngX = winger.x, prevWngY = winger.y;
  const prevOppX = oppWing.x, prevOppY = oppWing.y;
  const prevStrX = striker.x, prevStrY = striker.y;
  const prevDefX = def.x, prevDefY = def.y;

  let p1x, p1y, p2x, p2y, msg1, msg2, shooter = striker;
  if (plan.pattern === 'WING_CROSS') {
    p1x = -12; p1y = plan.sideSign * 28; p2x = -38; p2y = plan.sideSign * 26;
    msg1 = `${mid.name} écarte le jeu sur ${winger.name} sur l'aile`;
    msg2 = `${winger.name} déborde et centre vers ${striker.name} !`;
  } else if (plan.pattern === 'CENTRAL_ONETWO') {
    p1x = -6; p1y = plan.sideSign * 6; p2x = -31; p2y = -plan.sideSign * 5;
    msg1 = `Combinaison rapide plein axe entre ${mid.name} et ${striker.name}`;
    msg2 = `${striker.name} s'infiltre dans la surface sur le une-deux !`;
  } else if (plan.pattern === 'LONG_SHOT') {
    p1x = 4; p1y = plan.sideSign * 8; p2x = -24; p2y = plan.sideSign * 3;
    shooter = mid;
    msg1 = `${mid.name} remonte plein axe balle au pied`;
    msg2 = `${mid.name} arme une lourde frappe de 22 mètres !`;
  } else {
    p1x = -4; p1y = plan.sideSign * 24; p2x = -32; p2y = -plan.sideSign * 20;
    shooter = oppWing;
    msg1 = `${winger.name} attire la défense à ${plan.sideSign < 0 ? 'gauche' : 'droite'}`;
    msg2 = `Longue transversale vers ${oppWing.name} seul à l'opposé !`;
  }

  const shotFromX = plan.pattern === 'WING_CROSS' ? -39 : p2x;
  const shotFromY = plan.pattern === 'WING_CROSS' ? plan.sideSign * 3 : p2y;

  const awayGk = game.away[0];
  const cb = game.away[plan.buildupIdx || 2];
  const carrier1 = plan.pattern === 'WING_CROSS' || plan.pattern === 'SWITCH_WING' ? winger : mid;
  let atkProgress = progress;

  if (plan.isGkRestart) {
    const gkPhaseEnd = 0.28;
    const prevGkX = awayGk.x, prevGkY = awayGk.y;
    const prevCbX = cb.x, prevCbY = cb.y;
    awayGk.diveTimer = Math.max(0, awayGk.diveTimer - dt);

    if (progress < gkPhaseEnd) {
      awayGk.x += (plan.gkHoldX - awayGk.x) * Math.min(1, dt * 8);
      awayGk.y += (plan.gkHoldY - awayGk.y) * Math.min(1, dt * 8);
      cb.x += (plan.cbX - cb.x) * Math.min(1, dt * 5);
      cb.y += (plan.cbY - cb.y) * Math.min(1, dt * 5);
      carrier1.x += ((p1x + 20) - carrier1.x) * Math.min(1, dt * 2.5);
      carrier1.y += (p1y - carrier1.y) * Math.min(1, dt * 2.5);

      if (progress < 0.13) {
        game.ball.x = awayGk.x - 1.0;
        game.ball.y = awayGk.y;
        game.ball.z = 0;
        game.ball.trail = [];
        const holdMsg = plan.isGoalKick
          ? `Six mètres · ${awayGk.name} prépare la relance courte`
          : `${awayGk.name} maîtrise le ballon et temporise`;
        lineEl.textContent = holdMsg;
        if (plan.stageLogged < 0.5) {
          plan.stageLogged = 0.5;
          if (settings.defMode === 'TICKER') pushTickerLine(holdMsg);
        }
      } else {
        if (!plan.gkPassDone) {
          plan.gkPassDone = true;
          game.matchStats.away.passes += 1;
          game.matchStats.away.passesOk += 1;
          sfx.pass();
        }
        const k = clamp((progress - 0.13) / (gkPhaseEnd - 0.13), 0, 1);
        game.ball.x = awayGk.x + (cb.x - awayGk.x) * k;
        game.ball.y = awayGk.y + (cb.y - awayGk.y) * k;
        game.ball.z = 4 * k * (1 - k) * (plan.isGoalKick ? 2.6 : 1.4);
        game.ball.spin += dt * 12;
        game.ball.trail.push({ x: game.ball.x, y: game.ball.y, z: game.ball.z });
        if (game.ball.trail.length > 18) game.ball.trail.shift();
        lineEl.textContent = `${awayGk.name} relance proprement sur ${cb.name}`;
      }

      updatePlayerMotion(awayGk, prevGkX, prevGkY, dt);
      updatePlayerMotion(cb, prevCbX, prevCbY, dt);
      updatePlayerMotion(mid, prevMidX, prevMidY, dt);
      updatePlayerMotion(winger, prevWngX, prevWngY, dt);
      updatePlayerMotion(oppWing, prevOppX, prevOppY, dt);
      updatePlayerMotion(striker, prevStrX, prevStrY, dt);
      updatePlayerMotion(def, prevDefX, prevDefY, dt);
      game.home.forEach((p, i) => {
        if (i === 0 || i === plan.defIdx) return;
        const px = p.x, py = p.y;
        p.x = clamp(p.x - 10 * dt, -42, 20);
        updatePlayerMotion(p, px, py, dt);
      });
      return;
    }

    atkProgress = clamp((progress - gkPhaseEnd) / (1 - gkPhaseEnd), 0, 1);
    awayGk.x += (HALF_L - 1.6 - awayGk.x) * Math.min(1, dt * 4);
    awayGk.y += (0 - awayGk.y) * Math.min(1, dt * 4);
    updatePlayerMotion(awayGk, prevGkX, prevGkY, dt);
  }

  if (atkProgress < 0.36) {
    const k = atkProgress / 0.36;
    const bx = plan.startX + (p1x - plan.startX) * k;
    const by = plan.startY + (p1y - plan.startY) * k;
    striker.x += (shotFromX + 8 - striker.x) * Math.min(1, dt * 4);
    striker.y += (shotFromY - striker.y) * Math.min(1, dt * 4);
    if (plan.isGkRestart) {
      if (!plan.cbPassDone) {
        plan.cbPassDone = true;
        game.matchStats.away.passes += 1;
        game.matchStats.away.passesOk += 1;
        game.ball.trail = [];
        sfx.pass();
      }
      carrier1.x += (p1x - carrier1.x) * Math.min(1, dt * 4.5);
      carrier1.y += (p1y - carrier1.y) * Math.min(1, dt * 4.5);
      game.ball.x = bx; game.ball.y = by; game.ball.z = 4 * k * (1 - k) * 1.1; game.ball.spin += dt * 14;
      game.ball.trail.push({ x: bx, y: by, z: game.ball.z });
      if (game.ball.trail.length > 20) game.ball.trail.shift();
      lineEl.textContent = `${cb.name} trouve ${carrier1.name} vers l'avant`;
    } else {
      carrier1.x += (bx - carrier1.x) * Math.min(1, dt * 8);
      carrier1.y += (by - carrier1.y) * Math.min(1, dt * 8);
      game.ball.x = bx; game.ball.y = by; game.ball.z = 0; game.ball.spin += dt * 12;
      lineEl.textContent = msg1;
    }
    if (plan.stageLogged < 1) {
      plan.stageLogged = 1;
      game.matchStats.away.passes += 1; game.matchStats.away.passesOk += 1;
      if (settings.defMode === 'TICKER') pushTickerLine(plan.isGkRestart ? `${cb.name} relance sur ${carrier1.name}` : msg1);
    }
  } else if (atkProgress < 0.72) {
    if (!plan.p1Done) {
      plan.p1Done = true;
      game.matchStats.away.passes += 1; game.matchStats.away.passesOk += 1;
      if (plan.pattern === 'SWITCH_WING' || plan.pattern === 'WING_CROSS') sfx.lob(); else sfx.pass();
    }
    const k = (atkProgress - 0.36) / 0.36;
    const destX = plan.pattern === 'WING_CROSS' ? shotFromX : p2x;
    const destY = plan.pattern === 'WING_CROSS' ? shotFromY : p2y;
    const bx = p1x + (destX - p1x) * k, by = p1y + (destY - p1y) * k;
    shooter.x += (destX - shooter.x) * Math.min(1, dt * 7);
    shooter.y += (destY - shooter.y) * Math.min(1, dt * 7);
    def.x += (destX - 3 - def.x) * Math.min(1, dt * 6);
    def.y += (destY - def.y) * Math.min(1, dt * 6);
    const arc = (plan.pattern === 'SWITCH_WING' || plan.pattern === 'WING_CROSS') ? 9.5 : 1.4;
    game.ball.x = bx; game.ball.y = by; game.ball.z = 4 * k * (1 - k) * arc; game.ball.spin += dt * 16;
    game.ball.trail.push({ x: bx, y: by, z: game.ball.z });
    if (game.ball.trail.length > 22) game.ball.trail.shift();
    lineEl.textContent = msg2;
    if (plan.stageLogged < 2) { plan.stageLogged = 2; if (settings.defMode === 'TICKER') pushTickerLine(msg2); }
  } else {
    const k = clamp((atkProgress - 0.72) / 0.28, 0, 1);
    if (game.simOutcome === 'RECOVER') {
      if (!plan.p2Done) {
        plan.p2Done = true;
        game.matchStats.away.passes += 1;
        game.matchStats.home.tackles += 1;
        bumpPlayerStat(def, 'home', 'tackles');
        def.tackleTimer = 0.45; def.tackleDirX = 1; def.tackleDirY = 0;
        sfx.tackle(); sfx.crowdReact('DRIBBLE');
        spawnParticles(def.x, def.y, 9);
        const recMsg = `Intervention propre de ${def.name} ! Ballon récupéré.`;
        card.classList.add('safe'); tCard.classList.add('safe');
        document.getElementById('simTag').textContent = 'DÉFENSE SOLIDE';
        document.getElementById('tickerTag').textContent = 'BALLON RÉCUPÉRÉ';
        lineEl.textContent = recMsg;
        if (settings.defMode === 'TICKER') pushTickerLine(recMsg);
      }
      game.ball.x = def.x + 2 * k; game.ball.y = def.y; game.ball.z = 0;
    } else {
      if (!plan.p2Done) {
        plan.p2Done = true;
        game.matchStats.away.shots += 1;
        game.matchStats.away.onTarget += 1;
        bumpPlayerStat(shooter, 'away', 'shots');
        bumpPlayerStat(shooter, 'away', 'onTarget');
        shooter.kickTimer = 0.35;
        sfx.shot();
        homeGk.diveTimer = 0.65; homeGk.diveDelay = 0;
        homeGk.diveDir = plan.goalY >= homeGk.y ? 1 : -1;
        game.homeGkDiveY = game.simOutcome === 'SAVE' ? plan.goalY : plan.goalY * 0.3;
      }
      const targetX = game.simOutcome === 'SAVE' ? -HALF_L + 3.2 : -HALF_L - 2.2;
      game.ball.x = shotFromX + (targetX - shotFromX) * k;
      game.ball.y = shotFromY + (plan.goalY - shotFromY) * k;
      game.ball.z = 4 * k * (1 - k) * (plan.pattern === 'LONG_SHOT' ? 2.8 : 1.3);
      game.ball.spin += dt * 22;
      game.ball.trail.push({ x: game.ball.x, y: game.ball.y, z: game.ball.z });
      if (game.ball.trail.length > 22) game.ball.trail.shift();
      homeGk.y += (game.homeGkDiveY - homeGk.y) * Math.min(1, dt * 9);
      if (game.simOutcome === 'SAVE') {
        if (k >= 0.9 && !plan.resolved) {
          plan.resolved = true;
          game.matchStats.home.saves += 1;
          bumpPlayerStat(homeGk, 'home', 'saves');
          sfx.save(); sfx.crowdReact('DRIBBLE');
          const saveMsg = `Parade décisive de ${homeGk.name} devant ${shooter.name} !`;
          card.classList.add('safe'); tCard.classList.add('safe');
          document.getElementById('simTag').textContent = 'ARRÊT DU GARDIEN !';
          document.getElementById('tickerTag').textContent = 'ARRÊT DU GARDIEN !';
          lineEl.textContent = saveMsg;
          if (settings.defMode === 'TICKER') pushTickerLine(saveMsg);
        }
      } else {
        const gMsg = `Frappe imparable de ${shooter.name} !`;
        lineEl.textContent = gMsg;
        if (plan.stageLogged < 3) { plan.stageLogged = 3; if (settings.defMode === 'TICKER') pushTickerLine(gMsg); }
      }
    }
  }

  updatePlayerMotion(mid, prevMidX, prevMidY, dt);
  updatePlayerMotion(winger, prevWngX, prevWngY, dt);
  updatePlayerMotion(oppWing, prevOppX, prevOppY, dt);
  updatePlayerMotion(striker, prevStrX, prevStrY, dt);
  updatePlayerMotion(def, prevDefX, prevDefY, dt);

  game.home.forEach((p, i) => {
    if (i === 0 || i === plan.defIdx) return;
    const px = p.x, py = p.y;
    p.x = clamp(p.x - 16 * dt, -42, 20);
    updatePlayerMotion(p, px, py, dt);
  });

  if (game.simTimer <= 0) {
    if (game.simOutcome === 'GOAL') {
      triggerConcededGoal(shooter);
      game.state = 'WAVE_ATTACK';
      syncHudControls();
    } else {
      startWave(false);
    }
  }
}

function step(dt) {
  game.clockAnim += dt;
  game.netShake = Math.max(0, game.netShake - dt * 2.5);
  game.botNetShake = Math.max(0, game.botNetShake - dt * 2.5);
  game.camShake = Math.max(0, game.camShake - dt * 1.8);
  game.particles = game.particles.filter((pt) => {
    pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.life -= dt;
    return pt.life > 0;
  });

  if (['HOME', 'PRE_MATCH', 'HALF_TIME', 'FULL_TIME'].includes(game.state)) {
    updateCamera(dt, true);
    return;
  }
  if (game.paused) return;
  updateCamera(dt);
  game.inputLockTimer = Math.max(0, game.inputLockTimer - dt);
  if (game.pendingSetPiece) {
    game.pendingSetPiece.timer -= dt;
    if (game.pendingSetPiece.timer <= 0) {
      const sp = game.pendingSetPiece;
      game.pendingSetPiece = null;
      if (sp.type === 'PENALTY') startPenalty(sp.player, true);
      else startFreeKick(sp.x, sp.y, sp.player, true);
    }
    return;
  }
  if (game.pendingLoss) {
    game.pendingLoss.timer -= dt;
    const def = game.away.find((p) => p.id === game.pendingLoss.defId);
    if (def) {
      const px = def.x, py = def.y;
      def.tackleTimer = Math.max(0, def.tackleTimer - dt);
      if (def.tackleTimer > 0) {
        def.x = clamp(def.x + def.tackleDirX * 10 * dt, -36, HALF_L - 2);
        def.y = clamp(def.y + def.tackleDirY * 10 * dt, -HALF_W + 1, HALF_W - 1);
      }
      updatePlayerMotion(def, px, py, dt);
      game.ball.x = def.x - 1.1;
      game.ball.y = def.y;
      game.ball.z = 0;
    }
    game.home.forEach((p) => {
      if (p.hidden) return;
      const px = p.x, py = p.y;
      p.fallTimer = Math.max(0, p.fallTimer - dt);
      if ((p.dribbleTimer || 0) > 0) {
        p.dribbleTimer = Math.max(0, p.dribbleTimer - dt);
        p.x = clamp(p.x + (p.dribbleVx || 0) * dt, -44, 46.5);
        p.y = clamp(p.y + (p.dribbleVy || 0) * dt, -31, 31);
      }
      updatePlayerMotion(p, px, py, dt);
    });
    if (game.pendingLoss.timer <= 0) {
      const reason = game.pendingLoss.reason;
      game.pendingLoss = null;
      simDefense(reason);
    }
    return;
  }

  if (game.pendingStopReport) {
    game.pendingStopReport.timer -= dt;
    if (game.pendingStopReport.timer <= 0) {
      game.pendingStopReport = null;
      reportTutoAction('STOP', 'Bien joué ! Tu sais maintenant t\'arrêter net pour temporiser.', 280);
    }
  }
  if (game.goalPause > 0) {
    game.goalPause -= dt;
    if (game.goalPause <= 0 && !game.tuto.active) {
      if (game.afterGoalTurn === 'AWAY') {
        game.afterGoalTurn = 'HOME';
        simDefense('Engagement adverse');
      } else {
        startWave(false);
      }
    }
    return;
  }

  if (game.pendingPass) {
    game.pendingPass.timer -= dt;
    if (game.pendingPass.timer <= 0) {
      const m = game.home.find((p) => !p.hidden && p.id === game.pendingPass.mateId);
      game.pendingPass = null;
      if (m) doDirectPass(m, false);
    }
  }

  // En attente d'engagement ou du premier toucher d'une vague : tout reste figé
  if (game.kickOffWaiting || game.waveWaiting) return;


  if (!game.tuto.active) {
    game.elapsed += dt;
    if (game.elapsed >= game.halfDuration) { game.state = game.half === 1 ? 'HALF_TIME' : 'FULL_TIME'; openOverlay(game.state); return; }
  }

  if (!game.tuto.active) {
    if (game.state === 'SIM_DEFENSE') game.matchStats.away.possTime += dt;
    else game.matchStats.home.possTime += dt;
  }
  if (game.state === 'SIM_DEFENSE') {
    stepSimDefenseAnimation(dt);
    return;
  }

  const owner = game.home.find((p) => !p.hidden && p.id === game.ball.ownerId);

  const isBallFlying = !owner && (game.ball.mode === 'PASS' || game.ball.mode === 'LOB' || game.ball.mode === 'THROUGH');
  const isBallLoose = !owner && game.ball.mode === 'LOOSE';
  const excludePasserId = (isBallFlying && game.ball.flightTime < 0.35) ? game.ball.passerId : null;
  const chaseTargetX = isBallLoose ? game.ball.x : game.ball.targetX;
  const chaseTargetY = isBallLoose ? game.ball.y : game.ball.targetY;
  const intendedMate = isBallFlying && game.ball.targetPlayerId
    ? game.home.find((p) => !p.hidden && p.id === game.ball.targetPlayerId)
    : null;
  const activeChaser = (isBallFlying || isBallLoose)
    ? (intendedMate || findClosestChaser(chaseTargetX, chaseTargetY, excludePasserId).player)
    : null;

  // Décompte du temps au sol pour les défenseurs tombés
  game.away.forEach((p) => { if (!p.hidden) p.fallTimer = Math.max(0, p.fallTimer - dt); });

  if (game.tuto.active) {
    const curStepId = TUTO_STEPS[game.tuto.stepIdx]?.id;
    game.home.forEach((p) => {
      if (p.hidden) return;
      const prevX = p.x, prevY = p.y;
      p.kickTimer = Math.max(0, p.kickTimer - dt); p.dribbleBoost = Math.max(0, p.dribbleBoost - dt);
      p.dribbleCooldown = Math.max(0, (p.dribbleCooldown || 0) - dt);
      p.dribbleResetTimer = Math.max(0, (p.dribbleResetTimer || 0) - dt);
      if (p.dribbleResetTimer <= 0) p.dribbleChain = 0;
      if ((p.dribbleTimer || 0) > 0) {
        p.dribbleTimer = Math.max(0, p.dribbleTimer - dt);
        p.x = clamp(p.x + (p.dribbleVx || 0) * dt, -44, 46);
        p.y = clamp(p.y + (p.dribbleVy || 0) * dt, -31, 31);
      }
      if (owner && p.id === owner.id && !p.stopped && (p.sprintHeld || p.autoRun)) {
        const spd = p.sprintHeld ? 16.8 : 7.4;
        p.x = clamp(p.x + (spd + p.dribbleBoost * 9) * dt, -44, 46);
        if (p.sprintHeld && Math.random() < 0.35) spawnParticles(p.x - 1.2, p.y, 1, 'rgba(220,245,215,0.55)');
      } else if (activeChaser && p.id === activeChaser.id) {
        const dx = chaseTargetX - p.x, dy = chaseTargetY - p.y, d = Math.hypot(dx, dy);
        if (d > 0.35) {
          const mv = Math.min(d, (p.callRunTimer > 0 ? 16.2 : 14.8) * dt);
          p.x = clamp(p.x + (dx / d) * mv, -45, 48);
          p.y = clamp(p.y + (dy / d) * mv, -HALF_W + 1, HALF_W - 1);
        }
      } else if (p.callRunTimer > 0) {
        p.callRunTimer = Math.max(0, p.callRunTimer - dt);
        const targetRunX = p.oneTwoTarget ? 22 : 34;
        if (p.x < targetRunX) p.x = clamp(p.x + 12.5 * dt, -44, targetRunX);
      }
      updatePlayerMotion(p, prevX, prevY, dt);
    });

    if (curStepId === 'DRIBBLE' && owner && game.tuto.awaitingAction) {
      const activeDef = game.tuto.dribbledCount === 0 ? game.away[2] : game.away[3];
      if (activeDef && !activeDef.hidden && activeDef.fallTimer <= 0) {
        const px = activeDef.x, py = activeDef.y;
        activeDef.tackleTimer = Math.max(0, activeDef.tackleTimer - dt);
        const d = distPt(owner.x, owner.y, activeDef.x, activeDef.y);
        if (activeDef.x > owner.x + 1.5) activeDef.x -= 2.4 * dt;
        activeDef.y += (owner.y - activeDef.y) * Math.min(1, dt * 1.4);
        updatePlayerMotion(activeDef, px, py, dt);
        if (d < PLAYER_RADIUS * 2.15 && owner.dribbleBoost <= 0) {
          sfx.tackle(); activeDef.tackleTimer = 0.35; activeDef.tackleDirX = -1; activeDef.tackleDirY = 0;
          spawnParticles(owner.x, owner.y, 8);
          game.tuto.awaitingAction = false;
          setTimeout(() => { if (game.tuto.active) showTutoModal('FAIL', 'Le défenseur t\'a pris le ballon avant ton crochet !'); }, 280);
        }
      }
    }
    if (!game.away[0].hidden) stepGoalkeeper(game.away[0], dt, owner);
  } else {
    game.waveTime += dt;
    const homeStrat = STRATEGIES[game.homeStratIdx];
    const awayStrat = STRATEGIES[game.awayStratIdx];
    const offsideLineX = computeOffsideLineX();
    const carrierInBox = Boolean(owner && owner.x > HALF_L - 17 && Math.abs(owner.y) < 18.5);

    const homeInputs = game.home.map((p, idx) => {
      const [bx, by] = getFormationPoint(game.homeFormation, idx, false);
      return {
        id: p.id, index: idx, isGK: idx === 0, hidden: p.hidden,
        x: p.x, y: p.y, vx: p.vx, vy: p.vy, baseX: bx, baseY: by,
        sprintHeld: p.sprintHeld,
        offense: p.stats?.offense ?? p.stats?.passing ?? 75,
        defense: p.stats?.defense ?? p.stats?.defending ?? 75,
        trait: p.trait || null,
      };
    });
    const awayInputs = game.away.map((p, idx) => {
      const [bx, by] = getFormationPoint(game.awayFormation, idx, true);
      return {
        id: p.id, index: idx, isGK: idx === 0, hidden: p.hidden,
        x: p.x, y: p.y, vx: p.vx, vy: p.vy, baseX: -bx, baseY: by,
        sprintHeld: false,
        offense: p.stats?.offense ?? p.stats?.passing ?? 75,
        defense: p.stats?.defense ?? p.stats?.defending ?? 75,
        trait: p.trait || null,
      };
    });

    const homeRefCarrierId = owner ? owner.id : (activeChaser ? activeChaser.id : null);
    const aiHome = computeTactics({
      team: 'home',
      formationId: game.homeFormation,
      oppFormationId: game.awayFormation,
      players: homeInputs,
      opponents: awayInputs,
      ball: {
        x: game.ball.x, y: game.ball.y,
        ownerId: homeRefCarrierId,
        ownerTeam: homeRefCarrierId ? 'home' : null,
        mode: game.ball.mode,
        isFlying: isBallFlying,
        isLoose: isBallLoose,
        targetX: game.ball.targetX, targetY: game.ball.targetY,
      },
      strat: homeStrat,
      offsideLineX,
      fieldHalfL: HALF_L,
      fieldHalfW: HALF_W,
      dt,
    });

    const aiAway = computeTactics({
      team: 'away',
      formationId: game.awayFormation,
      oppFormationId: game.homeFormation,
      players: awayInputs,
      opponents: homeInputs,
      ball: {
        x: game.ball.x, y: game.ball.y,
        ownerId: owner ? owner.id : null,
        ownerTeam: owner ? 'home' : null,
        mode: game.ball.mode,
        isFlying: isBallFlying,
        isLoose: isBallLoose,
        targetX: game.ball.targetX, targetY: game.ball.targetY,
      },
      strat: awayStrat,
      offsideLineX,
      fieldHalfL: HALF_L,
      fieldHalfW: HALF_W,
      dt,
    });

    game.home.forEach((p, i) => {
      if (p.hidden) return;
      const prevX = p.x, prevY = p.y;
      p.dribbleBoost = Math.max(0, p.dribbleBoost - dt); p.graceTimer = Math.max(0, p.graceTimer - dt); p.kickTimer = Math.max(0, p.kickTimer - dt);
      p.tackleTimer = Math.max(0, p.tackleTimer - dt); p.diveTimer = Math.max(0, p.diveTimer - dt); p.callRunTimer = Math.max(0, p.callRunTimer - dt);
      if (p.callRunTimer <= 0) p.oneTwoTarget = false;

      p.dribbleCooldown = Math.max(0, (p.dribbleCooldown || 0) - dt);
      p.dribbleResetTimer = Math.max(0, (p.dribbleResetTimer || 0) - dt);
      if (p.dribbleResetTimer <= 0) p.dribbleChain = 0;
      if ((p.dribbleTimer || 0) > 0) {
        p.dribbleTimer = Math.max(0, p.dribbleTimer - dt);
        p.x = clamp(p.x + (p.dribbleVx || 0) * dt, -44, 46.5);
        p.y = clamp(p.y + (p.dribbleVy || 0) * dt, -31, 31);
      }
      if (owner && p.id === owner.id) {
        p.boxTimer = carrierInBox ? (p.boxTimer + dt) : Math.max(0, p.boxTimer - dt * 2);
        if (!p.stopped || p.sprintHeld) {
          const sp = p.sprintHeld ? 1.54 : 1.0;
          const paceMult = clamp(0.90 + ((p.stats?.pace || 75) - 70) * 0.0045, 0.85, 1.06);
          const stamMult = p.stamina < 55 ? 0.78 + (p.stamina / 55) * 0.22 : 1.0;
          const adaptMult = (game.careerMeta?.home?.adaptLeft > 0) ? 0.93 : 1.0;
          const moveSpd = (7.4 * sp * paceMult * stamMult * adaptMult + p.dribbleBoost * 6.5);
          if (p.x > 44.5 && Math.abs(p.y) > 18) {
            p.stopped = true;
            p.facing = Math.atan2(-p.y * 0.65, HALF_L - 8 - p.x);
          } else if (p.x > 30 && Math.abs(p.y) > 12) {
            const dirY = -Math.sign(p.y) * 0.56;
            p.x = clamp(p.x + moveSpd * 0.82 * dt, -44, 46.5);
            p.y = clamp(p.y + moveSpd * dirY * dt, -31, 31);
          } else {
            p.x = clamp(p.x + moveSpd * dt, -44, 46.5);
          }
          if (p.sprintHeld) {
            const spdStat = p.stats?.speed ?? p.stats?.pace ?? 75;
            const enduMult = clamp(1.08 - ((spdStat - 60) / 35) * 0.24, 0.80, 1.12);
            p.stamina = clamp(p.stamina - 4.2 * enduMult * getActiveWeather().stamina * dt, 20, 100);
          }
        }
        updatePlayerMotion(p, prevX, prevY, dt);
        return;
      }
      p.boxTimer = 0;

      if (activeChaser && p.id === activeChaser.id) {
        const dx = chaseTargetX - p.x, dy = chaseTargetY - p.y, d = Math.hypot(dx, dy);
        if (d > 0.35) {
          const paceMult = 0.86 + ((p.stats?.pace || 75) - 60) * 0.008;
          const mv = Math.min(d, (p.callRunTimer > 0 ? 16.5 : 15.0) * paceMult * dt);
          p.x = clamp(p.x + (dx / d) * mv, -45, 48.5);
          p.y = clamp(p.y + (dy / d) * mv, -HALF_W + 1, HALF_W - 1);
        }
        updatePlayerMotion(p, prevX, prevY, dt);
        return;
      }

      if (i === 0) {
        const [bx] = getFormationPoint(game.homeFormation, 0, false);
        const ty = clamp(game.ball.y * 0.25, -4, 4);
        p.x += (bx - p.x) * Math.min(1, dt * 3.1);
        p.y += (ty - p.y) * Math.min(1, dt * 3.1);
        updatePlayerMotion(p, prevX, prevY, dt);
        return;
      }

      const ai = aiHome[p.id];
      const paceMult = clamp(0.90 + ((p.stats?.pace || 75) - 70) * 0.0045, 0.85, 1.06);
      const stamMult = p.stamina < 55 ? 0.78 + (p.stamina / 55) * 0.22 : 1.0;
      const adaptMult = (game.careerMeta?.home?.adaptLeft > 0) ? 0.93 : 1.0;

      if (p.callRunTimer > 0) {
        const tx = clamp(Math.min(p.x + 16, offsideLineX - 1.2), -44, 47.5);
        const dx = tx - p.x;
        if (dx > 0.25) p.x = clamp(p.x + 13.8 * paceMult * stamMult * adaptMult * dt, -44, offsideLineX - 1.2);
      } else if (ai) {
        const dx = ai.x - p.x, dy = ai.y - p.y, d = Math.hypot(dx, dy);
        if (d > 0.45) {
          const maxSpd = 11.4 * paceMult * stamMult * adaptMult * ai.speedMult;
          const targetSpd = d < 3.0 ? maxSpd * (d / 3.0) : maxSpd;
          const accel = ai.state === 'RUN' ? 9.0 : 6.5;
          const steerX = p.vx + ((dx / d) * targetSpd - p.vx) * Math.min(1, dt * accel);
          const steerY = p.vy + ((dy / d) * targetSpd - p.vy) * Math.min(1, dt * accel);
          p.x = clamp(p.x + steerX * dt, -44, Math.min(47.5, offsideLineX - 1.2));
          p.y = clamp(p.y + steerY * dt, -HALF_W + 2, HALF_W - 2);
        }
      }
      updatePlayerMotion(p, prevX, prevY, dt);
      p.stamina = clamp(p.stamina - (ai?.state === 'RUN' ? 0.50 : 0.32) * dt, 20, 100);
    });

    for (let i = 0; i < game.away.length; i++) {
      const p = game.away[i];
      if (p.hidden) continue;
      const prevX = p.x, prevY = p.y;
      p.kickTimer = Math.max(0, p.kickTimer - dt); p.tackleTimer = Math.max(0, p.tackleTimer - dt);
      if (i === 0) {
        if (stepGoalkeeper(p, dt, owner) === 'STOLEN') return;
        continue;
      }
      if (p.fallTimer > 0) {
        updatePlayerMotion(p, prevX, prevY, dt);
        continue;
      }
      p.diveTimer = Math.max(0, p.diveTimer - dt);
      if (p.tackleTimer > 0) {
        p.x = clamp(p.x + p.tackleDirX * 22 * dt, -36, HALF_L - 2);
        p.y = clamp(p.y + p.tackleDirY * 22 * dt, -HALF_W + 1, HALF_W - 1);
        if (Math.random() < 0.45) spawnParticles(p.x, p.y, 1, 'rgba(130,210,120,0.65)');
        updatePlayerMotion(p, prevX, prevY, dt);
        continue;
      }

      const ai = aiAway[p.id];
      const defStat = p.stats?.defense ?? p.stats?.defending ?? 75;
      const defMult = clamp(0.90 + (defStat - 70) * 0.0045, 0.85, 1.06);
      const ballDx = game.ball.x - p.x, ballDy = game.ball.y - p.y;
      const dBall = Math.max(0.01, Math.hypot(ballDx, ballDy));

      if (ai && ai.shouldPress) {
        const ownerShielded = Boolean(owner && (owner.dribbleBoost > 0 || (owner.graceTimer > 0 && !ai.boxCollapse)));
        const dOwner = owner ? distPt(owner.x, owner.y, p.x, p.y) : dBall;
        const holdJockey = owner && (ownerShielded || (owner.stopped && dOwner < PLAYER_RADIUS * 2.55));
        const tgtX = holdJockey ? clamp(owner.x + (ownerShielded ? 4.0 : 2.9), -32, HALF_L - 2.2) : (dBall < 4.5 ? game.ball.x : ai.x);
        const tgtY = holdJockey ? owner.y : (dBall < 4.5 ? game.ball.y : ai.y);
        const dx = tgtX - p.x, dy = tgtY - p.y, d = Math.hypot(dx, dy);
        if (d < 0.7) {
          p.vx *= Math.exp(-9 * dt);
          p.vy *= Math.exp(-9 * dt);
        } else {
          const baseSpd = (ai.boxCollapse ? 11.4 : (isBallLoose ? 11.2 : 8.6 + Math.min(1.1, awayStrat.press) * 2.6)) * defMult;
          const spd = ownerShielded ? baseSpd * 0.48 : (d < 2.6 ? baseSpd * (d / 2.6) : baseSpd);
          const steerX = p.vx + ((dx / d) * spd - p.vx) * Math.min(1, dt * 7.2);
          const steerY = p.vy + ((dy / d) * spd - p.vy) * Math.min(1, dt * 7.2);
          p.x = clamp(p.x + steerX * dt, -32, HALF_L - 2.2);
          p.y = clamp(p.y + steerY * dt, -HALF_W + 2, HALF_W - 2);
        }
        const canTackle = owner && (ai.boxCollapse || owner.graceTimer <= 0) && owner.dribbleBoost <= 0 && (dBall < 3.4 || !owner.sprintHeld);
        if (dBall < (ai.boxCollapse ? 5.2 : 4.6) && canTackle) {
          sfx.tackle(); spawnParticles(p.x, p.y, 5);
          p.tackleTimer = 0.36; p.tackleDirX = ballDx / dBall; p.tackleDirY = ballDy / dBall;
        }
      } else if (ai) {
        const dx = ai.x - p.x, dy = ai.y - p.y, d = Math.hypot(dx, dy);
        if (d > 0.45) {
          const maxSpd = 10.8 * defMult * ai.speedMult;
          const targetSpd = d < 2.8 ? maxSpd * (d / 2.8) : maxSpd;
          const accel = ai.state === 'RUN' ? 9.0 : 6.0;
          const steerX = p.vx + ((dx / d) * targetSpd - p.vx) * Math.min(1, dt * accel);
          const steerY = p.vy + ((dy / d) * targetSpd - p.vy) * Math.min(1, dt * accel);
          p.x = clamp(p.x + steerX * dt, -32, HALF_L - 2.2);
          p.y = clamp(p.y + steerY * dt, -HALF_W + 2, HALF_W - 2);
        }
      }
      updatePlayerMotion(p, prevX, prevY, dt);
    }
    resolvePlayerCollisions();
  }

  if (owner) {
    const runFactor = clamp(owner.speed / 10, 0, 1);
    const leadDist = owner.stopped ? 1.15 : (1.35 + Math.sin(owner.stride * 2) * 0.45 * runFactor);
    const fAng = owner.stopped ? 0 : (owner.speed > 0.5 ? owner.facing : 0);
    game.ball.x = owner.x + Math.cos(fAng) * leadDist;
    game.ball.y = owner.y + Math.sin(fAng) * leadDist;
    game.ball.z = 0; game.ball.trail = [];
    game.ball.spin += owner.speed * dt * 1.4;

    if (!game.tuto.active) {
      const inBox = owner.x > HALF_L - 17 && Math.abs(owner.y) < 18.5;
      const contactLimit = inBox ? 0.22 : 0.55;
        let inContact = false;
      if (inBox || owner.graceTimer <= 0) {
        for (const opp of game.away) {
          if (opp.hidden || opp.role === 'GK' || opp.fallTimer > 0) continue;
          const hitDist = inBox ? PLAYER_RADIUS * 2.3 : PLAYER_RADIUS * 2.15;
          const vulnerable = owner.dribbleBoost <= 0 && (inBox || !owner.sprintHeld);
          if (distPt(opp.x, opp.y, owner.x, owner.y) < hitDist && vulnerable) {
            inContact = true;
            owner.contactTimer += dt;
            const ownerStr = owner.stats?.strength ?? owner.ovr ?? 75;
            const oppStr = opp.stats?.strength ?? opp.ovr ?? 75;
            const effContactLimit = clamp(contactLimit + (ownerStr - oppStr) * 0.006, inBox ? 0.16 : 0.36, inBox ? 0.34 : 0.78);
            if (owner.contactTimer > effContactLimit) {
              opp.tackleTimer = 0.38;
              spawnParticles(owner.x, owner.y, 8);

              const canAwardSetPiece = (game.wave - game.lastSetPieceWave) >= 3;
              if (canAwardSetPiece && inBox && Math.random() < 0.16) {
                queueSetPiece('PENALTY', owner, owner.x, owner.y);
                return;
              }
              if (canAwardSetPiece && !inBox && owner.x > 8 && Math.random() < 0.18) {
                queueSetPiece('FREE_KICK', owner, owner.x, owner.y);
                return;
              }

              if (inBox) { sfx.shot(); simDefense('Dégagement de la défense !'); }
              else { sfx.tackle(); simDefense('Tacle défensif !'); }
              return;
            }
            break;
          }
        }
      }
      if (!inContact) {
        owner.contactTimer = Math.max(0, owner.contactTimer - dt * 1.4);
      }
      if (owner.boxTimer > 2.6) {
        sfx.save(); simDefense('Ballon dégagé dans la surface !');
        return;
      }
    }
  } else if (game.ball.mode === 'LOOSE') {
    const prevBallX = game.ball.x, prevBallY = game.ball.y;
    game.ball.looseTimer += dt;
    game.ball.x += game.ball.vx * dt;
    game.ball.y += game.ball.vy * dt;
    const drag = Math.exp(-2.8 * dt);
    game.ball.vx *= drag; game.ball.vy *= drag;
    game.ball.z = 0;
    game.ball.spin += Math.hypot(game.ball.vx, game.ball.vy) * dt * 1.1;

    if (Math.abs(game.ball.x) > HALF_L + 0.5 || Math.abs(game.ball.y) > HALF_W + 0.5) {
      if (game.tuto.active) showTutoModal('FAIL', 'Le ballon est sorti du terrain ! Ajuste mieux la force et la direction.');
      else simDefense(game.ball.x > HALF_L ? 'Sortie de but' : 'Touche adverse');
      return;
    }

    // Interception adverse sur balle libre
    for (const opp of game.away) {
      if (opp.hidden || opp.fallTimer > 0) continue;
      const reach = opp.role === 'GK' ? 2.6 : 2.3;
      if (distPointToSegment(opp.x, opp.y, prevBallX, prevBallY, game.ball.x, game.ball.y) < reach) {
        sfx.tackle(); opp.tackleTimer = 0.3;
        if (game.tuto.active) showTutoModal('FAIL', 'Un défenseur a récupéré le ballon avant ton coéquipier !');
        else simDefense(opp.role === 'GK' ? 'Ballon capté par le gardien !' : 'Ballon récupéré par la défense !');
        return;
      }
    }

    // Contrôle par un coéquipier
    let bestMate = null, bestD = 2.6;
    for (const m of game.home) {
      if (m.hidden || m.role === 'GK') continue;
      const d = distPointToSegment(m.x, m.y, prevBallX, prevBallY, game.ball.x, game.ball.y);
      if (d < bestD) { bestD = d; bestMate = m; }
    }
    if (bestMate) {
      if (game.ball.pendingOffside && !game.tuto.active) { triggerOffside(); return; }
      finishCatch(bestMate);
      return;
    }

    if (game.ball.looseTimer > 3.4) {
      if (game.tuto.active) showTutoModal('FAIL', 'Personne n\'a pu récupérer le ballon à temps ! Ajuste ta passe.');
      else simDefense('Ballon perdu');
      return;
    }
  } else if (game.ball.mode !== 'NONE') {
    const prevBallX = game.ball.x, prevBallY = game.ball.y;
    game.ball.flightTime += dt;
    game.ball.spin += dt * (game.ball.mode === 'LOB' ? 11 : 18);
    const t = clamp(game.ball.flightTime / Math.max(0.01, game.ball.flightDur), 0, 1);

    // Trajectoire purement rectiligne (zéro guidage vers le receveur en vol)
    game.ball.x = game.ball.startX + (game.ball.targetX - game.ball.startX) * t;
    game.ball.y = game.ball.startY + (game.ball.targetY - game.ball.startY) * t;
    game.ball.z = 4 * t * (1 - t) * game.ball.lobApex;
    game.ball.trail.push({ x: game.ball.x, y: game.ball.y, z: game.ball.z }); if (game.ball.trail.length > 36) game.ball.trail.shift();

    // Interception par SEGMENT (évite qu'une passe rapide traverse un défenseur ou un gardien)
    const isGroundPass = game.ball.mode === 'PASS' || game.ball.mode === 'THROUGH';
    const isDroppingLob = game.ball.mode === 'LOB' && game.ball.flightTime > 0.14 && t > 0.72 && game.ball.z < 3.0;
    const checkTutoLobIntercept = game.tuto.active && TUTO_STEPS[game.tuto.stepIdx]?.id === 'LOB';
    if ((!game.tuto.active || checkTutoLobIntercept || TUTO_STEPS[game.tuto.stepIdx]?.id === 'CALL_AND_PASS' || TUTO_STEPS[game.tuto.stepIdx]?.id === 'ONE_TWO') && (isGroundPass || isDroppingLob)) {
      for (const opp of game.away) {
        if (opp.hidden || opp.fallTimer > 0) continue;
        if (game.ball.flightTime < 0.12 && distPt(opp.x, opp.y, game.ball.startX, game.ball.startY) < 2.8) continue;
        const reach = opp.role === 'GK' ? 2.55 : 2.15;
        if (game.ball.z < 3.2 && distPointToSegment(opp.x, opp.y, prevBallX, prevBallY, game.ball.x, game.ball.y) < reach) {
          if (opp.role === 'GK') sfx.save(); else { sfx.tackle(); opp.tackleTimer = 0.35; }
          if (checkTutoLobIntercept) showTutoModal('FAIL', 'Le défenseur a intercepté ta passe au sol ! Fais un double tap rapide sur ton coéquipier pour lober.');
          else if (game.tuto.active) showTutoModal('FAIL', 'Passe interceptée par le défenseur ! Ajuste l\'angle ou le timing.');
          else simDefense(opp.role === 'GK' ? 'Passe captée par le gardien !' : 'Passe interceptée !');
          return;
        }
      }
    }

    // Réception anticipée si un coéquipier coupe proprement une passe au sol à mi-parcours
    if (isGroundPass && t > 0.50 && game.ball.z < 2.2) {
      for (const m of game.home) {
        if (m.hidden || m.role === 'GK' || m.id === game.ball.passerId) continue;
        if (distPointToSegment(m.x, m.y, prevBallX, prevBallY, game.ball.x, game.ball.y) < 2.2) {
          if (game.ball.pendingOffside && !game.tuto.active) { triggerOffside(); return; }
          finishCatch(m);
          return;
        }
      }
    }

    if (game.ball.mode === 'SHOT') {
      if (!game.ball.wallChecked && game.ball.flightTime > 0.08 && game.ball.z < 2.2) {
        for (const wi of [2, 3, 5]) {
          const wp = game.away[wi];
          if (wp.hidden) continue;
          if (distPointToSegment(wp.x, wp.y, prevBallX, prevBallY, game.ball.x, game.ball.y) < 2.1) {
            game.ball.wallChecked = true;
            sfx.save(); sfx.crowdReact('MISS');
            simDefense('Coup franc contré par le mur !');
            return;
          }
        }
      }

      if (!game.tuto.active && game.ball.wallChecked && game.ball.flightTime > 0.06 && game.ball.z < 2.0) {
        for (const def of game.away) {
          if (def.hidden || def.role === 'GK' || def.fallTimer > 0) continue;
          if (distPt(def.x, def.y, game.ball.startX, game.ball.startY) < 2.2) continue;
          if (distPointToSegment(def.x, def.y, prevBallX, prevBallY, game.ball.x, game.ball.y) < 1.55) {
            sfx.save(); sfx.crowdReact('MISS');
            def.tackleTimer = 0.28;
            spawnParticles(def.x, def.y, 10, 'rgba(255,248,220,0.85)');
            simDefense('Tir contré par la défense !');
            return;
          }
        }
      }

      const gk = game.away[0];
      if (!game.ball.gkChecked && game.ball.x >= HALF_L - 2.3) {
        game.ball.gkChecked = true;
        if (!game.ball.shotOverBar && Math.abs(game.ball.shotGoalLineY) <= GOAL_HALF_W - 0.1) {
          if (!game.tuto.active) {
            game.matchStats.home.onTarget += 1;
            const sh = game.home.find((p) => p.id === game.ball.passerId);
            if (sh) bumpPlayerStat(sh, 'home', 'onTarget');
          }
          const reach = (game.tuto.active ? 1.45 : 2.15) + ((gk.stats.gk || 80) - 75) * 0.025 - (game.ball.shotPower > 0.80 ? 0.22 : 0);
          if (Math.abs(game.ball.shotGoalLineY - gk.y) < reach) {
            if (!game.tuto.active) {
              game.matchStats.away.saves += 1;
              bumpPlayerStat(gk, 'away', 'saves');
            }
            sfx.save(); sfx.crowdReact('MISS');
            game.ball.x = gk.x - 0.8;
            game.ball.y = gk.y;
            game.ball.z = 0;
            game.ball.mode = 'NONE';
            game.setPieceType = 'KICKOFF';
            if (game.tuto.active) reportTutoAction('SHOT', 'Tir cadré ! En match, vise bien les coins pour tromper le gardien.', 650);
            else simDefense('Arrêt du gardien !');
            return;
          }
        }
      }
      if (t >= 1.0) {
        game.setPieceType = 'KICKOFF';
        const gy = game.ball.shotGoalLineY;
        const onFrame = !game.ball.shotOverBar && Math.abs(gy) <= GOAL_HALF_W - 0.2;
        const hitPost = !game.ball.shotOverBar && Math.abs(Math.abs(gy) - GOAL_HALF_W) <= 0.45;
        if (onFrame) {
          triggerGoal();
        } else if (hitPost) {
          if (!game.tuto.active) game.matchStats.home.posts += 1;
          sfx.save(); sfx.crowdReact('MISS');
          if (game.tuto.active) showTutoModal('FAIL', 'Poteau ! Ajuste légèrement ton angle vers l\'intérieur.');
          else simDefense('Poteau !');
        } else {
          sfx.crowdReact('MISS');
          const missMsg = game.ball.shotOverBar
            ? 'Frappe trop forte · Au-dessus de la barre !'
            : (gy < 0 ? 'Tir non cadré · À gauche du but !' : 'Tir non cadré · À droite du but !');
          if (game.tuto.active) showTutoModal('FAIL', missMsg);
          else simDefense(missMsg);
        }
        return;
      }
    } else if (t >= 1.0) {
      // Arrivée sans téléportation : contrôle proche ou transition vers balle libre
      let bestHome = null, bestHomeD = 3.6;
      for (const m of game.home) {
        if (m.hidden || m.role === 'GK' || (m.id === game.ball.passerId && game.ball.flightTime < 0.35)) continue;
        const d = distPt(m.x, m.y, game.ball.x, game.ball.y);
        if (d < bestHomeD) { bestHomeD = d; bestHome = m; }
      }
      let bestAway = null, bestAwayD = 2.8;
      for (const o of game.away) {
        if (o.hidden || o.fallTimer > 0) continue;
        const maxR = o.role === 'GK' ? 3.0 : 2.6;
        const d = distPt(o.x, o.y, game.ball.x, game.ball.y);
        if (d < maxR && d < bestAwayD) { bestAwayD = d; bestAway = o; }
      }

      if (bestHome && (!bestAway || bestHomeD <= bestAwayD + 0.3)) {
        if (game.ball.pendingOffside && !game.tuto.active) { triggerOffside(); return; }
        finishCatch(bestHome);
      } else if (bestAway) {
        if (bestAway.role === 'GK') sfx.save(); else { sfx.tackle(); bestAway.tackleTimer = 0.3; }
        if (game.tuto.active) showTutoModal('FAIL', 'Un défenseur a récupéré le ballon à l\'atterrissage !');
        else simDefense(bestAway.role === 'GK' ? 'Ballon capté par le gardien !' : 'Passe interceptée !');
      } else {
        // Personne dessus : le ballon continue de rouler en balle libre
        const dx = game.ball.targetX - game.ball.startX, dy = game.ball.targetY - game.ball.startY;
        const d = Math.max(1, Math.hypot(dx, dy));
        const flightSpd = d / Math.max(0.2, game.ball.flightDur);
        const rollFactor = game.ball.mode === 'LOB' ? 0.16 : 0.28;
        const rollSpd = clamp(flightSpd * rollFactor, 2.5, game.ball.mode === 'LOB' ? 7 : 13.5);
        game.ball.vx = (dx / d) * rollSpd;
        game.ball.vy = (dy / d) * rollSpd;
        game.ball.z = 0;
        game.ball.mode = 'LOOSE';
        game.ball.looseTimer = 0;
      }
    }
  }
  if (!game.tuto.active && game.waveTime >= game.waveMax && game.ball.ownerTeam === 'home') simDefense('Fin de possession');
}


function drawGoalCage(isTop) {
  const xSign = isTop ? 1 : -1;
  const pL = toScreen(xSign * HALF_L, -GOAL_HALF_W), pR = toScreen(xSign * HALF_L, GOAL_HALF_W);
  const depthPx = Math.max(14, Math.min(34, (game.camScale || 6) * 3.1));
  const netTop = isTop ? pL.sy - depthPx : pL.sy;
  const shakeVal = isTop ? game.netShake : game.botNetShake;
  const shake = (Math.random() - 0.5) * shakeVal * 8;

  ctx.save();
  ctx.fillStyle = 'rgba(245, 245, 240, 0.16)';
  ctx.fillRect(pL.sx, netTop + shake, pR.sx - pL.sx, depthPx);
  ctx.strokeStyle = 'rgba(255, 255, 250, 0.52)'; ctx.lineWidth = 0.9;
  for (let i = 0; i <= 10; i++) {
    const gx = pL.sx + ((pR.sx - pL.sx) * i) / 10;
    ctx.beginPath(); ctx.moveTo(gx, netTop + shake); ctx.lineTo(gx, isTop ? pL.sy : pL.sy + depthPx + shake); ctx.stroke();
  }
  for (let r = 0; r <= 4; r++) {
    const gy = netTop + (depthPx * r) / 4 + shake;
    ctx.beginPath(); ctx.moveTo(pL.sx, gy); ctx.lineTo(pR.sx, gy); ctx.stroke();
  }
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(pL.sx, pL.sy); ctx.lineTo(pR.sx, pR.sy); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(pL.sx, pL.sy + (isTop ? 2 : -2)); ctx.lineTo(pR.sx, pR.sy + (isTop ? 2 : -2)); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(pL.sx, pL.sy, 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(pR.sx, pR.sy, 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawPlayerFigure(p, kit, isHome, isOwner, isSel) {
  const { sx, sy } = toScreen(p.x, p.y);
  const fView = getFieldRect();
  if (sx < fView.fx - 30 || sx > fView.fx + fView.fw + 30 || sy < fView.fy - 30 || sy > fView.fy + fView.fh + 30) return;
  const fallenNow = p.fallTimer > 0;
  const moveRatio = clamp(p.speed / 10, 0, 1.35);
  const isIdle = fallenNow || moveRatio < 0.08 || (isOwner && p.stopped && !p.sprintHeld);
  const swing = isIdle ? 0 : Math.sin(p.stride) * (3.2 + moveRatio * 2.0);
  const bob = fallenNow ? 3.5 : (isIdle
    ? Math.sin(game.clockAnim * 3.2 + p.idlePhase) * 0.55
    : -Math.abs(Math.sin(p.stride)) * (1.4 + moveRatio * 1.15));
  const lean = isIdle ? 0 : clamp((p.vy / 18) * 0.16, -0.18, 0.18);
  const kickLunge = p.kickTimer > 0 ? Math.sin((p.kickTimer / 0.3) * Math.PI) * 7.5 : 0;
  const divingNow = p.role === 'GK' && p.diveTimer > 0 && p.diveDelay <= 0;
  const tacklingNow = p.tackleTimer > 0;

  ctx.save();
  ctx.translate(sx, sy);
  const figScale = clamp((game.camScale || 6.5) / 7.0, 0.80, 1.04);
ctx.scale(figScale, figScale);

  ctx.fillStyle = 'rgba(8, 22, 10, 0.42)';
  ctx.beginPath(); ctx.ellipse(0, 7.6, (divingNow || fallenNow) ? 16 : (tacklingNow ? 13.5 : 9.5), fallenNow ? 4.8 : 4.0, 0, 0, Math.PI * 2); ctx.fill();

  if (p.oneTwoTarget) {
    const pulse = 1 + Math.sin(game.clockAnim * 10) * 0.12;
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(0, 4, 15 * pulse, 7.2 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (isSel) {
    ctx.strokeStyle = '#93c5fd'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(0, 4, 14, 6.5, 0, 0, Math.PI * 2); ctx.stroke();
  }
  if (isOwner) {
    ctx.strokeStyle = p.sprintHeld ? '#60a5fa' : (p.stopped ? '#f87171' : '#facc15');
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(0, 4, 12.5, 5.8, 0, 0, Math.PI * 2); ctx.stroke();
  }

  ctx.translate(0, bob);
  if (fallenNow) ctx.rotate((p.fallDir || 1) * 1.48);
  else if (tacklingNow) ctx.rotate((p.tackleDirY >= 0 ? 1 : -1) * 0.92);
  else if (divingNow) ctx.rotate(p.diveDir * 1.05);
  else ctx.rotate(lean);

  if (p.callRunTimer > 0 && !fallenNow) {
    const arrowBob = Math.sin(game.clockAnim * 9) * 2;
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(0, -23 + arrowBob); ctx.lineTo(-4.8, -16 + arrowBob); ctx.lineTo(4.8, -16 + arrowBob);
    ctx.closePath(); ctx.fill();
  }

  if (divingNow) {
    ctx.strokeStyle = isHome ? '#f59e0b' : '#22c55e'; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(p.diveDir * 6, -4); ctx.lineTo(p.diveDir * 21, -5); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(p.diveDir * 22, -5, 3.2, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.strokeStyle = p.skin; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8.2, -4.5); ctx.lineTo(-9.5, 0.5 + swing * 0.45);
    ctx.moveTo(8.2, -4.5); ctx.lineTo(9.5, 0.5 - swing * 0.45);
    ctx.stroke();
  }

  ctx.strokeStyle = p.role === 'GK' ? '#1f2937' : kit.socks;
  ctx.lineWidth = 3.2; ctx.lineCap = 'round';
  ctx.beginPath();
  if (tacklingNow || fallenNow) {
    ctx.moveTo(-2, 3); ctx.lineTo(-10, 8.5);
    ctx.moveTo(2, 3); ctx.lineTo(11, 10);
  } else {
    ctx.moveTo(-3.2, 2.5); ctx.lineTo(-3.2 - swing * 0.42, 9.6 - Math.max(0, swing * 0.25));
    ctx.moveTo(3.2, 2.5); ctx.lineTo(3.2 + swing * 0.42 + kickLunge * 0.55, 9.6 - Math.max(0, -swing * 0.25) - kickLunge * 0.45);
  }
  ctx.stroke();

  if (!tacklingNow && !divingNow && !fallenNow) {
    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(-3.2 - swing * 0.42, 9.8 - Math.max(0, swing * 0.25), 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(3.2 + swing * 0.42 + kickLunge * 0.55, 9.8 - Math.max(0, -swing * 0.25) - kickLunge * 0.45, 1.9, 0, Math.PI * 2); ctx.fill();
  }

  ctx.fillStyle = p.role === 'GK' ? '#1f2937' : kit.shorts;
  ctx.fillRect(-6.5, 1.4, 13, 3.8);

  const shirtColor = p.role === 'GK' ? (isHome ? '#f59e0b' : '#22c55e') : kit.shirt;
  ctx.fillStyle = shirtColor;
  ctx.strokeStyle = 'rgba(0,0,0,0.48)'; ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(divingNow ? -14 : -8.5, -8.2, divingNow ? 28 : 17, 11, 4);
  ctx.fill(); ctx.stroke();

  if (p.role !== 'GK' && !divingNow) {
    ctx.fillStyle = kit.trim;
    ctx.fillRect(-8, -8, 16, 2.3);
  }

  const headX = divingNow ? p.diveDir * 13 : 0;
  ctx.fillStyle = p.skin;
  ctx.beginPath(); ctx.arc(headX, -11.5, 4.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = p.hair;
  ctx.beginPath(); ctx.arc(headX, -12.6, 4.2, Math.PI, Math.PI * 2); ctx.fill();

  ctx.fillStyle = p.role === 'GK' ? '#ffffff' : kit.num;
  ctx.font = '900 7.5px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(String(p.num), 0, 0.2);
  ctx.restore();

  if (fallenNow) {
    ctx.save();
    ctx.translate(sx + (p.fallDir || 1) * 14, sy - 6);
    ctx.fillStyle = '#fde047';
    for (let i = 0; i < 2; i++) {
      const a = game.clockAnim * 8 + i * Math.PI;
      ctx.beginPath(); ctx.arc(Math.cos(a) * 5, Math.sin(a) * 2.5, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.font = '700 8px sans-serif'; ctx.textAlign = 'center';
  const tw = ctx.measureText(p.name).width;
  ctx.fillStyle = 'rgba(12, 20, 14, 0.65)';
  ctx.fillRect(sx - tw / 2 - 2.5, sy + 11.4, tw + 5, 9.2);
  ctx.fillStyle = (p.callRunTimer > 0 || p.oneTwoTarget) ? '#fde047' : '#f8f6ef';
  ctx.fillText(p.name, sx, sy + 18.4);
  ctx.restore();
}

function drawFootball(x, y, z) {
  const shadow = toScreen(x, y, 0);
  const ballPos = toScreen(x, y, z);
  const shadowScale = clamp(1 - z * 0.022, 0.42, 1);

  ctx.save();
  if (game.ball.mode === 'LOB' && z > 0.4) {
    const t = clamp(game.ball.flightTime / Math.max(0.01, game.ball.flightDur), 0, 1);
    const land = toScreen(game.ball.targetX, game.ball.targetY, 0);
    const ringR = 5 + (1 - t) * 14;
    ctx.strokeStyle = `rgba(125, 211, 252, ${0.3 + t * 0.55})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(land.sx, land.sy + 3, ringR, ringR * 0.55, 0, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(shadow.sx, shadow.sy + 2); ctx.lineTo(ballPos.sx, ballPos.sy); ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = 'rgba(8, 20, 10, 0.48)';
  ctx.beginPath(); ctx.ellipse(shadow.sx, shadow.sy + 4.5, 7.2 * shadowScale, 3.6 * shadowScale, 0, 0, Math.PI * 2); ctx.fill();

  const r = 5.6 + z * 0.34;
  ctx.translate(ballPos.sx, ballPos.sy);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = '#fcfbf7'; ctx.fill();
  ctx.strokeStyle = '#18181b'; ctx.lineWidth = 1.6; ctx.stroke();

  ctx.rotate(game.ball.spin);
  ctx.fillStyle = '#18181b';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72, r * 0.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function render() {
  const f = getFieldRect();
  ctx.clearRect(0, 0, f.w, f.h);

  ctx.save();
  if (game.camShake > 0) {
    const amp = game.camShake * 7;
    ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
  }

  ctx.fillStyle = '#1e5025';
  ctx.fillRect(-10, -10, f.w + 20, f.h + 20);

ctx.save();
  ctx.beginPath();
  ctx.rect(f.fx - 14, f.fy - 28, f.fw + 28, f.fh + 56);
  ctx.clip();

  const s = game.camScale || Math.min(f.fw / (HALF_W * 2), f.fh / (HALF_L * 2));
  const fieldTL = toScreen(HALF_L, -HALF_W), fieldBR = toScreen(-HALF_L, HALF_W);
  const fLeft = fieldTL.sx, fTop = fieldTL.sy;
  const fWidth = fieldBR.sx - fieldTL.sx, fHeight = fieldBR.sy - fieldTL.sy;

  const boardTop = Math.max(fTop + 20, f.fy + 8);
  const boardBot = Math.min(fTop + fHeight - 20, f.fy + f.fh - 8);
  const boardH = Math.max(0, boardBot - boardTop);
  if (boardH > 20) {
    ctx.fillStyle = '#16202a';
    ctx.fillRect(fLeft - 12, boardTop, 9, boardH);
    ctx.fillRect(fLeft + fWidth + 3, boardTop, 9, boardH);
    const boardColors = ['#b91c1c', '#1d4ed8', '#ca8a04', '#f3f4f6'];
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = boardColors[i % boardColors.length];
      const by = boardTop + 4 + i * ((boardH - 8) / 8);
      ctx.fillRect(fLeft - 11, by, 7, ((boardH - 8) / 8) - 4);
      ctx.fillRect(fLeft + fWidth + 4, by, 7, ((boardH - 8) / 8) - 4);
    }
  }

  const stripeWorld = (HALF_L * 2) / 12;
  for (let i = 0; i < 12; i++) {
    const sTop = toScreen(HALF_L - i * stripeWorld, 0).sy;
    const sBot = toScreen(HALF_L - (i + 1) * stripeWorld, 0).sy;
    ctx.fillStyle = i % 2 === 0 ? '#2f8239' : '#287231';
    ctx.fillRect(fLeft, sTop, fWidth, sBot - sTop + 1);
  }
  if (turfPattern) {
    ctx.fillStyle = turfPattern;
    ctx.fillRect(fLeft, fTop, fWidth, fHeight);
  }

  const rCircle = 9.15 * s;
  const rCorner = 2.0 * s;

  ctx.strokeStyle = 'rgba(252, 250, 240, 0.88)'; ctx.lineWidth = 2;
  ctx.strokeRect(fLeft, fTop, fWidth, fHeight);

  const mid = toScreen(0, 0);
  ctx.beginPath(); ctx.moveTo(fLeft, mid.sy); ctx.lineTo(fLeft + fWidth, mid.sy); ctx.stroke();
  ctx.beginPath(); ctx.arc(mid.sx, mid.sy, rCircle, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#fcfaf0'; ctx.beginPath(); ctx.arc(mid.sx, mid.sy, 2.5, 0, Math.PI * 2); ctx.fill();

  const pTopL = toScreen(HALF_L, -18), pTopR = toScreen(HALF_L - 16.5, 18);
  ctx.strokeRect(pTopL.sx, pTopL.sy, pTopR.sx - pTopL.sx, pTopR.sy - pTopL.sy);
  const sTopL = toScreen(HALF_L, -9), sTopR = toScreen(HALF_L - 5.5, 9);
  ctx.strokeRect(sTopL.sx, sTopL.sy, sTopR.sx - sTopL.sx, sTopR.sy - sTopL.sy);
  const penTop = toScreen(HALF_L - 11, 0);
  ctx.beginPath(); ctx.arc(penTop.sx, penTop.sy, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(penTop.sx, penTop.sy, rCircle, 0.21 * Math.PI, 0.79 * Math.PI); ctx.stroke();

  const pBotL = toScreen(-HALF_L + 16.5, -18), pBotR = toScreen(-HALF_L, 18);
  ctx.strokeRect(pBotL.sx, pBotL.sy, pBotR.sx - pBotL.sx, pBotR.sy - pBotL.sy);
  const sBotL = toScreen(-HALF_L + 5.5, -9), sBotR = toScreen(-HALF_L, 9);
  ctx.strokeRect(sBotL.sx, sBotL.sy, sBotR.sx - sBotL.sx, sBotR.sy - sBotL.sy);
  const penBot = toScreen(-HALF_L + 11, 0);
  ctx.beginPath(); ctx.arc(penBot.sx, penBot.sy, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(penBot.sx, penBot.sy, rCircle, 1.21 * Math.PI, 1.79 * Math.PI); ctx.stroke();

  ctx.beginPath(); ctx.arc(fLeft, fTop, rCorner, 0, Math.PI * 0.5); ctx.stroke();
  ctx.beginPath(); ctx.arc(fLeft + fWidth, fTop, rCorner, Math.PI * 0.5, Math.PI); ctx.stroke();
  ctx.beginPath(); ctx.arc(fLeft, fTop + fHeight, rCorner, -Math.PI * 0.5, 0); ctx.stroke();
  ctx.beginPath(); ctx.arc(fLeft + fWidth, fTop + fHeight, rCorner, Math.PI, Math.PI * 1.5); ctx.stroke();
  if (game.state === 'WAVE_ATTACK') {
    const offX = computeOffsideLineX(), oL = toScreen(offX, -HALF_W), oR = toScreen(offX, HALF_W);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.28)'; ctx.lineWidth = 1.4; ctx.setLineDash([4, 6]);
    ctx.beginPath(); ctx.moveTo(oL.sx, oL.sy); ctx.lineTo(oR.sx, oR.sy); ctx.stroke();
    ctx.setLineDash([]);
  }

  drawGoalCage(true);
  drawGoalCage(false);

  game.particles.forEach((pt) => {
    const sp = toScreen(pt.x, pt.y);
    ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.fillRect(sp.sx - 1.5, sp.sy - 1.5, 3, 3);
  });
  ctx.globalAlpha = 1;

  const { homeKit, awayKit } = resolveMatchKits(game.homeTeamId, game.awayTeamId);
  const drawList = [
    ...game.away.filter((p) => !p.hidden).map((p) => ({ p, kit: awayKit, isHome: false })),
    ...game.home.filter((p) => !p.hidden).map((p) => ({ p, kit: homeKit, isHome: true })),
  ].sort((a, b) => {
    const af = a.p.fallTimer > 0 ? 1 : 0;
    const bf = b.p.fallTimer > 0 ? 1 : 0;
    if (af !== bf) return bf - af;
    return b.p.x - a.p.x;
  });
  drawList.forEach(({ p, kit, isHome }) => {
    drawPlayerFigure(p, kit, isHome, isHome && p.id === game.ball.ownerId, isHome && p.id === game.selectedMateId);
  });

  if (game.ball.trail.length > 1) {
    ctx.strokeStyle = game.ball.mode === 'LOB' ? 'rgba(125, 211, 252, 0.88)' : 'rgba(253, 224, 71, 0.72)';
    ctx.lineWidth = game.ball.mode === 'LOB' ? 2.8 : 2.2;
    ctx.beginPath();
    game.ball.trail.forEach((pt, idx) => {
      const sp = toScreen(pt.x, pt.y, pt.z);
      if (idx === 0) ctx.moveTo(sp.sx, sp.sy); else ctx.lineTo(sp.sx, sp.sy);
    });
    ctx.stroke();
  }

  const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);
  if (game.pendingPass) {
    const target = game.home.find((m) => !m.hidden && m.id === game.pendingPass.mateId);
    if (target) {
      const tp = toScreen(target.x, target.y);
      const pulse = 1 + Math.sin(game.clockAnim * 20) * 0.14;
      ctx.save();
      ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.ellipse(tp.sx, tp.sy + 4, 15 * pulse, 7.2 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  if (owner && game.shotPreview && !game.slingshot) {
    const sp = game.shotPreview;
    const p0 = toScreen(owner.x, owner.y);
    const goalSy = toScreen(HALF_L, 0).sy;
    const ang = Math.atan2(sp.dy, sp.dx);
    const maxLen = Math.min(20 + sp.power * 26, Math.max(12, p0.sy - (goalSy + 18)));
    const ex = p0.sx + Math.cos(ang) * maxLen;
    const ey = Math.max(goalSy + 18, p0.sy + Math.sin(ang) * maxLen);
    const col = sp.power > 0.8 ? '#f87171' : (sp.power > 0.55 ? '#facc15' : '#86efac');
    ctx.save();
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(ex, ey); ctx.stroke();
    const head = 7;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - head * Math.cos(ang - 0.5), ey - head * Math.sin(ang - 0.5));
    ctx.lineTo(ex - head * Math.cos(ang + 0.5), ey - head * Math.sin(ang + 0.5));
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  drawFootball(game.ball.x, game.ball.y, game.ball.z);
  ctx.restore();
  if (game.state === 'WAVE_ATTACK' && !game.tuto.active) {
  ctx.save();
  for (const p of game.home) {
    if (p.hidden || p.role === 'GK' || p.id === game.ball.ownerId) continue;
    const sp = toScreen(p.x, p.y);
    if (sp.sx >= f.fx + 10 && sp.sx <= f.fx + f.fw - 10) continue;
    const onLeft = sp.sx < f.fx + 10;
    const ix = onLeft ? f.fx + 12 : f.fx + f.fw - 12;
    const iy = clamp(sp.sy, f.fy + 22, f.fy + f.fh - 22);
    ctx.fillStyle = homeKit.shirt;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(onLeft ? ix - 7 : ix + 7, iy);
    ctx.lineTo(onLeft ? ix + 5 : ix - 5, iy - 6.5);
    ctx.lineTo(onLeft ? ix + 5 : ix - 5, iy + 6.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 8px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(p.num), ix, iy + 13);
  }
  ctx.restore();
}
    
  if (!game.tuto.active && !game.paused && (game.waveWaiting || (game.kickOffWaiting && game.setPieceType === 'KICKOFF'))) {
    const label = game.waveWaiting ? 'TOUCHE POUR LANCER L\'ACTION' : 'ENGAGEMENT · TOUCHE POUR JOUER';
    ctx.save();
    ctx.globalAlpha = 0.72 + Math.sin(game.clockAnim * 4) * 0.22;
    ctx.font = '800 11px sans-serif';
    const bw = ctx.measureText(label).width + 24;
    const bx = (f.w - bw) / 2, by = f.h - 54;
    ctx.fillStyle = 'rgba(10, 22, 15, 0.82)';
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 24, 12);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.textAlign = 'center';
    ctx.fillText(label, f.w / 2, by + 15.5);
    ctx.restore();
  }

  if (game.weather === 'RAIN' || game.weather === 'STORM' || game.weather === 'SNOW') {
    ctx.save();
    const isSnow = game.weather === 'SNOW';
    const count = game.weather === 'STORM' ? game.rainDrops.length : Math.floor(game.rainDrops.length * 0.65);
    ctx.strokeStyle = game.weather === 'STORM' ? 'rgba(200,225,255,0.42)' : 'rgba(210,232,255,0.32)';
    ctx.fillStyle = 'rgba(245,250,255,0.72)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < count; i++) {
      const d = game.rainDrops[i];
      const rx = ((d.x + game.clockAnim * (isSnow ? 0.03 : 0.14) * d.spd) % 1) * f.w;
      const ry = ((d.y + game.clockAnim * (isSnow ? 0.09 : 0.85) * d.spd) % 1) * f.h;
      if (isSnow) {
        ctx.beginPath();
        ctx.arc(rx, ry, 1.4 + (i % 2) * 0.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 3, ry + 11);
        ctx.stroke();
      }
    }
    ctx.restore();
  } else if (game.weather === 'FOG') {
    ctx.fillStyle = 'rgba(218, 228, 224, 0.20)';
    ctx.fillRect(0, 0, f.w, f.h);
  }

  ctx.restore();

  document.getElementById('clockText').textContent = `${getMinute()}'`;
  document.getElementById('scoreText').textContent = `${game.score.home} - ${game.score.away}`;
  const stateLabel = {
    HOME: 'ACCUEIL', PRE_MATCH: 'AVANT-MATCH',
    SET_PIECE: game.setPieceType === 'PENALTY' ? 'PÉNALTY' : (game.setPieceType === 'FREE_KICK' ? 'COUP FRANC' : 'ENGAGEMENT'),
    WAVE_ATTACK: game.waveWaiting ? 'PRÊT' : 'ATTAQUE', SIM_DEFENSE: 'DÉFENSE', HALF_TIME: 'MI-TEMPS',
    FULL_TIME: 'TERMINÉ', TUTORIAL: 'TUTORIEL',
  };
  document.getElementById('stateBadge').textContent = stateLabel[game.state] || game.state;
  document.getElementById('halfBadge').textContent = `MT${game.half}`;
}

function findTappedMateScreen(sx, sy, ownerId, maxPx = 44) {
  let best = null, bestD = maxPx;
  for (const m of game.home) {
    if (m.hidden || m.id === ownerId || m.role === 'GK') continue;
    const sp = toScreen(m.x, m.y);
    const d = Math.hypot(sx - sp.sx, sy - sp.sy);
    if (d < bestD) { bestD = d; best = m; }
  }
  return best;
}

/* =========================================================================
   GESTION DES CONTRÔLES DIRECTS (Tap = passe, Double tap = lob)
   ========================================================================= */
canvas.addEventListener('pointerdown', (e) => {
  if (game.state === 'SIM_DEFENSE' || game.paused || game.inputLockTimer > 0 || game.pendingSetPiece || game.pendingLoss) return;
  const r = canvas.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top, now = performance.now();
  const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);
  const isPenalty = game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY';

  if (game.waveWaiting && game.state === 'WAVE_ATTACK') {
    game.waveWaiting = false;
    if (owner) owner.graceTimer = Math.max(owner.graceTimer, 1.05);
  }

  // 1 doigt maintenu ailleurs + tap sur coéquipier = une-deux
  if (!isPenalty && game.activePointers.size > 0 && owner && game.ball.ownerTeam === 'home') {
    const mate = findTappedMateScreen(sx, sy, owner.id, 52);
    const hasOtherHeld = [...game.activePointers.values()].some((p) => p.mateId !== mate?.id && Math.hypot(p.sx - p.startX, p.sy - p.startY) < 26);
    if (mate && hasOtherHeld) {
      for (const held of game.activePointers.values()) held.usedForOneTwo = true;
      game.pendingStopReport = null;
      game.pendingPass = null;
      doOneTwoPass(mate);
      return;
    }
  }

  const directMate = (!isPenalty && game.ball.ownerTeam === 'home' && owner)
    ? findTappedMateScreen(sx, sy, owner.id, 44)
    : null;

  game.activePointers.set(e.pointerId, {
    sx, sy, startX: sx, startY: sy,
    mateId: directMate ? directMate.id : null,
    isDoubleTapSprint: false, usedForOneTwo: false,
  });

  if (!isPenalty && game.ball.ownerTeam === 'home' && owner) {
    game.selectedMateId = directMate ? directMate.id : null;
    if (!directMate) {
      if (now - game.lastEmptyTapTime < 340) {
        game.pendingStopReport = null;
        owner.sprintHeld = true;
        owner.stopped = false;
        const pt = game.activePointers.get(e.pointerId);
        if (pt) pt.isDoubleTapSprint = true;
        reportTutoAction('SPRINT', 'Parfait ! Ton joueur accélère nettement.', 620);
      }
      game.lastEmptyTapTime = now;
    }
  }
});

canvas.addEventListener('pointermove', (e) => {
  const pt = game.activePointers.get(e.pointerId); if (!pt) return;
  if (game.inputLockTimer > 0 || game.pendingSetPiece || game.pendingLoss) { game.shotPreview = null; return; }
  const r = canvas.getBoundingClientRect(); pt.sx = e.clientX - r.left; pt.sy = e.clientY - r.top;
  const dx = pt.sx - pt.startX, dy = pt.sy - pt.startY;
  const len = Math.hypot(dx, dy);
  if (len > 16) game.pendingStopReport = null;

  const isPenalty = game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY';
  const isHorizontalDribble = !isPenalty && Math.abs(dx) > 26 && Math.abs(dx) > Math.abs(dy) * 1.6;
  const isDirectCallRun = !isPenalty && pt.mateId && dy < -20 && Math.abs(dx) < 38 && len < 130;

  if (!pt.usedForOneTwo && !pt.isDoubleTapSprint && !isHorizontalDribble && !isDirectCallRun && dy < -18) {
    const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);
    if (owner && game.ball.ownerTeam === 'home') {
      game.shotPreview = { pointerId: e.pointerId, dx, dy, power: clamp((len - 18) / 145, 0.2, 1.0) };
    }
  } else if (game.shotPreview && game.shotPreview.pointerId === e.pointerId) {
    game.shotPreview = null;
  }
});

function clearPointer(pointerId) {
  game.activePointers.delete(pointerId);
  if (game.shotPreview && game.shotPreview.pointerId === pointerId) game.shotPreview = null;
}

canvas.addEventListener('pointercancel', (e) => clearPointer(e.pointerId));

canvas.addEventListener('pointerup', (e) => {
  const pt = game.activePointers.get(e.pointerId); game.activePointers.delete(e.pointerId);
  if (game.shotPreview && game.shotPreview.pointerId === e.pointerId) game.shotPreview = null;
  if (!pt) return;
  if (game.inputLockTimer > 0 || game.pendingSetPiece || game.pendingLoss) { game.activePointers.clear(); game.shotPreview = null; return; }
  const dx = pt.sx - pt.startX, dy = pt.sy - pt.startY, len = Math.hypot(dx, dy);
  const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);

  if (pt.usedForOneTwo) { game.selectedMateId = null; return; }

  if (owner) {
    owner.sprintHeld = false;
    if (pt.isDoubleTapSprint) { game.selectedMateId = null; return; }
    const isPenalty = game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY';

    if (!isPenalty && Math.abs(dx) > 26 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      doDribble(dx > 0 ? 1 : -1);
      game.selectedMateId = null; return;
    }
    if (!isPenalty && pt.mateId && dy < -20 && Math.abs(dx) < 38 && len < 130) {
      const mate = game.home.find((m) => !m.hidden && m.id === pt.mateId);
      if (mate) {
        mate.callRunTimer = 3.4; mate.runOffsetX = 22;
        if (game.tuto.active && game.tuto.awaitingAction && TUTO_STEPS[game.tuto.stepIdx]?.id === 'CALL_AND_PASS') {
          game.tuto.phase = 1;
          game.tuto.runnerId = mate.id;
          document.getElementById('tutoHudGoal').textContent = '2. Super ! Touche-le pour envoyer la passe devant sa course !';
        } else {
          reportTutoAction('CALL_AND_PASS');
        }
      }
      game.selectedMateId = null; return;
    }
    if (!isPenalty && len < 18) {
      if (pt.mateId) {
        const mate = game.home.find((m) => !m.hidden && m.id === pt.mateId);
        if (mate) {
          if (game.pendingPass && game.pendingPass.mateId === mate.id) {
            game.pendingPass = null;
            doDirectPass(mate, true);
          } else {
            if (game.pendingPass) {
              const prevMate = game.home.find((m) => !m.hidden && m.id === game.pendingPass.mateId);
              game.pendingPass = null;
              if (prevMate) doDirectPass(prevMate, false);
            }
            game.pendingPass = { mateId: mate.id, timer: 0.24 };
          }
        }
        game.selectedMateId = null; return;
      }
      const curTutoId = game.tuto.active ? TUTO_STEPS[game.tuto.stepIdx]?.id : null;
      if (curTutoId === 'SPRINT') {
        game.pendingStopReport = { timer: 0.34 };
      } else {
        owner.stopped = !owner.stopped;
        owner.autoRun = false;
        if (owner.stopped) {
          sfx.control();
          spawnParticles(owner.x, owner.y, 5, 'rgba(220,235,205,0.7)');
          if (game.tuto.active) game.pendingStopReport = { timer: 0.16 };
        }
      }
      game.selectedMateId = null; return;
    }
    if (dy < -18) {
      doShotFromSwipe(dx, dy, len);
    }
  }
  game.selectedMateId = null;
});

/* =========================================================================
   SÉLECTION D'ÉQUIPES & NAVIGATION
   ========================================================================= */
const picker = { side: 'home', mode: 'NATIONS', country: 'ALL', div: 'ALL', query: '' };
const normTxt = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function selectTeamForSide(side, teamId) {
  const t = getTeamById(teamId);
  if (!t) return;
  if (side === 'home') {
    game.homeTeamId = t.id;
    game.homeFormation = t.formation;
    game.homeStratIdx = t.stratIdx;
    game.homeSquad = buildSquadFromPreset(t.id, 'home');
  } else {
    game.awayTeamId = t.id;
    game.awayFormation = t.formation;
    game.awayStratIdx = t.stratIdx;
    game.awaySquad = buildSquadFromPreset(t.id, 'away');
  }
  syncHudControls();
  renderTeamPicker();
}

function getFilteredPickerTeams() {
  if (picker.mode === 'NATIONS') return Object.values(PRESET_TEAMS);
  const q = normTxt(picker.query.trim());
  return CLUB_LIST
    .filter((c) => {
      if (picker.country !== 'ALL' && c.country !== picker.country) return false;
      if (picker.div !== 'ALL' && String(c.div) !== picker.div) return false;
      if (q && !normTxt(c.name).includes(q) && !normTxt(c.short).includes(q)) return false;
      return true;
    })
    .sort((a, b) => (b.rep - a.rep) || a.name.localeCompare(b.name, 'fr'));
}

function renderPickerList() {
  const listEl = document.getElementById('pickerList');
  const countEl = document.getElementById('pickerCount');
  if (!listEl) return;
  const teams = getFilteredPickerTeams();
  const activeId = picker.side === 'home' ? game.homeTeamId : game.awayTeamId;
  const sideCls = picker.side === 'home' ? 'sel-home' : 'sel-away';
  if (countEl) {
    countEl.textContent = picker.mode === 'NATIONS'
      ? `${teams.length} sélections · clique pour définir ${picker.side === 'home' ? 'Domicile' : 'Extérieur'}`
      : `${teams.length} club${teams.length > 1 ? 's' : ''} · clique pour définir ${picker.side === 'home' ? 'Domicile' : 'Extérieur'}`;
  }
  listEl.innerHTML = '';
  if (!teams.length) {
    listEl.innerHTML = '<div style="text-align:center;font-size:11px;opacity:0.7;padding:14px;">Aucun club trouvé.</div>';
    return;
  }
  teams.forEach((t) => {
    const isClub = Boolean(t.country);
    const meta = isClub
      ? `${COUNTRIES[t.country]?.flag || ''} ${COUNTRIES[t.country]?.name || ''} · D${t.div} · ${t.short}`
      : t.style;
    const rating = isClub ? t.rep : getTeamAvgOvr(t);
    const dots = `<span class="qm-card-right"><span class="qm-ovr">${rating}</span><span class="kit-dots"><i class="kit-dot" style="background:${t.homeKit.shirt};"></i><i class="kit-dot" style="background:${t.awayKit.shirt};"></i></span></span>`;
    const card = document.createElement('div');
    card.className = `team-card ${activeId === t.id ? sideCls : ''}`;
    card.innerHTML = `<div><strong>${t.name}</strong><span>${meta}</span></div>${dots}`;
    card.onclick = () => selectTeamForSide(picker.side, t.id);
    listEl.appendChild(card);
  });
}

function initTeamPickerControls() {
  const nBtn = document.getElementById('modeNationsBtn');
  const cBtn = document.getElementById('modeClubsBtn');
  if (nBtn) nBtn.textContent = `Sélections (${Object.keys(PRESET_TEAMS).length})`;
  if (cBtn) cBtn.textContent = `Clubs (${CLUB_LIST.length})`;

  const cSel = document.getElementById('clubCountrySel');
  if (cSel && !cSel.options.length) {
    cSel.innerHTML = '<option value="ALL">Tous les pays</option>'
      + COUNTRY_ORDER.map((cid) => `<option value="${cid}">${COUNTRIES[cid].flag} ${COUNTRIES[cid].name}</option>`).join('');
    cSel.onchange = () => { picker.country = cSel.value; renderPickerList(); };
  }
  const dSel = document.getElementById('clubDivSel');
  if (dSel) dSel.onchange = () => { picker.div = dSel.value; renderPickerList(); };

  const search = document.getElementById('clubSearchInput');
  if (search) search.oninput = () => { picker.query = search.value; renderPickerList(); };

  const pH = document.getElementById('pickHomeBtn');
  const pA = document.getElementById('pickAwayBtn');
  if (pH) pH.onclick = () => { picker.side = 'home'; renderTeamPicker(); };
  if (pA) pA.onclick = () => { picker.side = 'away'; renderTeamPicker(); };

  if (nBtn) nBtn.onclick = () => { picker.mode = 'NATIONS'; renderTeamPicker(); };
  if (cBtn) cBtn.onclick = () => { picker.mode = 'CLUBS'; renderTeamPicker(); };

  const swap = document.getElementById('swapTeamsBtn');
  if (swap) swap.onclick = () => {
    [game.homeTeamId, game.awayTeamId] = [game.awayTeamId, game.homeTeamId];
    [game.homeFormation, game.awayFormation] = [game.awayFormation, game.homeFormation];
    [game.homeStratIdx, game.awayStratIdx] = [game.awayStratIdx, game.homeStratIdx];
    [game.homeSquad, game.awaySquad] = [game.awaySquad, game.homeSquad];
    syncHudControls();
    renderTeamPicker();
  };

  const rnd = document.getElementById('randomMatchBtn');
  if (rnd) rnd.onclick = () => {
    let pool = getFilteredPickerTeams();
    if (pool.length < 2) pool = picker.mode === 'NATIONS' ? Object.values(PRESET_TEAMS) : CLUB_LIST;
    const i1 = Math.floor(Math.random() * pool.length);
    let i2 = Math.floor(Math.random() * (pool.length - 1));
    if (i2 >= i1) i2 += 1;
    selectTeamForSide('home', pool[i1].id);
    selectTeamForSide('away', pool[i2].id);
  };
}

function renderTeamPicker() {
  const pH = document.getElementById('pickHomeBtn');
  const pA = document.getElementById('pickAwayBtn');
  if (pH) pH.className = `qm-side-btn ${picker.side === 'home' ? 'active home' : ''}`;
  if (pA) pA.className = `qm-side-btn ${picker.side === 'away' ? 'active away' : ''}`;
  document.getElementById('modeNationsBtn')?.classList.toggle('active', picker.mode === 'NATIONS');
  document.getElementById('modeClubsBtn')?.classList.toggle('active', picker.mode === 'CLUBS');
  const filters = document.getElementById('clubFilters');
  if (filters) filters.style.display = picker.mode === 'CLUBS' ? 'grid' : 'none';

  const hp = getTeamMeta('home');
  const ap = getTeamMeta('away');
  const { homeKit, awayKit, awayUsesAlt } = resolveMatchKits(game.homeTeamId, game.awayTeamId);
  const hMeta = hp.country ? `${COUNTRIES[hp.country]?.flag || ''} D${hp.div} · ${hp.rep}` : (hp.homeKit?.name || 'Dom.');
  const aMeta = ap.country ? `${COUNTRIES[ap.country]?.flag || ''} D${ap.div} · ${ap.rep}` : (ap.homeKit?.name || 'Dom.');
  const hForm = (game.state === 'HALF_TIME' ? game.homeFormation : hp.formation) || game.homeFormation || '433';
  const aForm = (game.state === 'HALF_TIME' ? game.awayFormation : ap.formation) || game.awayFormation || '442';

  document.getElementById('matchupHero').innerHTML = `
    <div class="mh-side">
      <div class="mh-jersey" style="background:${homeKit.shirt};color:${homeKit.num};">${hp.short}</div>
      <div><div class="mh-name">${hp.name}</div><div class="mh-meta">${hMeta} · ${hForm.replace('_DIAMOND',' ♦')}</div></div>
    </div>
    <div class="mh-vs">VS</div>
    <div class="mh-side away">
      <div class="mh-jersey" style="background:${awayKit.shirt};color:${awayKit.num};">${ap.short}</div>
      <div><div class="mh-name">${ap.name}</div><div class="mh-meta">${aMeta}${awayUsesAlt ? ' (Ext.)' : ''} · ${aForm.replace('_DIAMOND',' ♦')}</div></div>
    </div>
  `;

  document.getElementById('homeRosterBox').innerHTML = `<div style="font-weight:900;color:var(--gold);margin-bottom:3px;">${hp.name}</div>` + game.home.map((p) => `<div class="squad-row"><span>#${p.num} ${p.name}</span><span>${p.ovr}</span></div>`).join('');
  document.getElementById('awayRosterBox').innerHTML = `<div style="font-weight:900;color:#fca5a5;margin-bottom:3px;">${ap.name}</div>` + game.away.map((p) => `<div class="squad-row"><span>#${p.num} ${p.name}</span><span>${p.ovr}</span></div>`).join('');

  if (game.state !== 'HALF_TIME') renderPickerList();
}

initTeamPickerControls();
renderTeamPicker();

syncHudControls();
syncSettingsUi();

document.getElementById('quickMatchBtn').onclick = () => openTeamSelect();
document.getElementById('openTutoBtn').onclick = () => startTutorial();
document.getElementById('homeSettingsBtn').onclick = () => openSettingsModal();
document.getElementById('ovSettingsBtn').onclick = () => openSettingsModal();
document.getElementById('pauseSettingsBtn').onclick = () => openSettingsModal();
document.getElementById('closeSettingsBtn').onclick = () => closeSettingsModal();
document.getElementById('defModePitchBtn').onclick = () => { settings.defMode = 'PITCH'; saveSettings(settings); syncSettingsUi(); };
document.getElementById('defModeTickerBtn').onclick = () => { settings.defMode = 'TICKER'; saveSettings(settings); syncSettingsUi(); };
document.getElementById('setSoundOnBtn').onclick = () => { sfx.setEnabled(true); syncSettingsUi(); };
document.getElementById('setSoundOffBtn').onclick = () => { sfx.setEnabled(false); syncSettingsUi(); };

document.getElementById('tutoExitBtn').onclick = () => {
  if (game.tutoMatch.active) { game.tutoMatch.active = false; document.getElementById('tutoStepHud').classList.remove('show'); }
  else showHomeScreen();
};
document.getElementById('tutoModalQuitBtn').onclick = () => showHomeScreen();
document.getElementById('ovBackHomeBtn').onclick = () => showHomeScreen();
document.getElementById('pauseBtn').onclick = () => openPauseMenu();
document.getElementById('resumeBtn').onclick = () => closePauseMenu();
document.getElementById('openTacticsBtn').onclick = () => openTacticsDrawer();
document.getElementById('closeTacticsBtn').onclick = () => { document.getElementById('tacticsDrawer').classList.remove('open'); document.getElementById('pauseMenu').classList.add('open'); };
document.getElementById('applySubBtn').onclick = () => {
  const { pitchIdx, benchIdx } = game.subPick;
  if (pitchIdx === null || benchIdx === null) return;
  const pOut = game.homeSquad.pitch[pitchIdx];
  const pIn = game.homeSquad.bench[benchIdx];
  pIn.x = pOut.x;
  pIn.y = pOut.y;
  pIn.role = pOut.role;
  pOut.role = 'SUB';
  pIn.hidden = pOut.hidden;
  pOut.hidden = false;
  game.homeSquad.pitch[pitchIdx] = pIn;
  game.homeSquad.bench[benchIdx] = pOut;
  if (game.ball.ownerId === pOut.id) game.ball.ownerId = pIn.id;
  game.subPick = { pitchIdx: null, benchIdx: null };
  renderTacticsDrawer();
};
document.getElementById('restartMatchBtn').onclick = () => restartFullMatch();
document.getElementById('homeScreenBtn').onclick = () => showHomeScreen();
document.getElementById('ovBtn').onclick = () => {
  if (game.state === 'PRE_MATCH' || game.state === 'FULL_TIME') {
    game.score = { home: 0, away: 0 }; game.matchScorers = []; game.wave = 0; game.lastSetPieceWave = -3;
    game.homeSquad = buildSquadFromPreset(game.homeTeamId, 'home');
    game.awaySquad = buildSquadFromPreset(game.awayTeamId, 'away');
    startHalf(1);
  } else {
    startHalf(2);
  }
};

initCareerUI({
  container: document.getElementById('careerScreen'),
  onPlayMatch: ({ homePayload, awayPayload, fixture }) => {
    const userPayload = fixture.isHome ? homePayload : awayPayload;
    const oppPayload = fixture.isHome ? awayPayload : homePayload;
    game.careerFixture = fixture;
    game.weather = fixture.weather || 'CLEAR';
    game.careerMeta = { home: userPayload, away: oppPayload };
    game.matchScorers = [];
    document.getElementById('homeScreen').classList.remove('open');
    game.homeTeamId = userPayload.id;
    game.awayTeamId = oppPayload.id;
    game.homeFormation = userPayload.formation;
    game.awayFormation = oppPayload.formation;
    game.homeStratIdx = userPayload.stratIdx;
    game.awayStratIdx = oppPayload.stratIdx;
    game.homeSquad = buildCareerSquad(userPayload, 'home');
    game.awaySquad = buildCareerSquad(oppPayload, 'away');
    game.score = { home: 0, away: 0 };
    game.wave = 0;
    game.lastSetPieceWave = -3;
    startHalf(1);
  },
  onClose: () => {
    game.careerFixture = null;
    game.careerMeta = null;
    game.weather = 'CLEAR';
    game.matchScorers = [];
    showHomeScreen();
  },
});

document.getElementById('careerBtn')?.addEventListener('click', () => {
  openCareerScreen();
});

let last = performance.now();
function loop(now) { const dt = Math.min(0.05, (now - last) / 1000); last = now; step(dt); render(); requestAnimationFrame(loop); }
requestAnimationFrame(loop);
