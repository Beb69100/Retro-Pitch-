import { COUNTRIES, NAME_POOLS, getAllClubsFlat } from '../data/countries.js';

export const HALF_L = 52.5;
export const HALF_W = 34.0;
export const GOAL_HALF_W = 4.7;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const distPt = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
export function distPointToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax, aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 0.0001) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
}

export const FORMATION_DROPS = {
  '433': { h9: [2, 3], h8: [2, 3, 6], a9: [8, 10], a8: [8, 9, 10] },
  '442': { h9: [2, 3], h8: [2, 3, 6], a9: [9, 10], a8: [6, 9, 10] },
  '352': { h9: [2, 6], h8: [2, 5, 7], a9: [9, 10], a8: [6, 9, 10] },
  '343': { h9: [2, 5], h8: [2, 8, 10], a9: [8, 10], a8: [8, 9, 10] },
  '532': { h9: [2, 4], h8: [2, 3, 4], a9: [9, 10], a8: [7, 9, 10] },
  '4231': { h9: [2, 7], h8: [2, 6, 7], a9: [8, 10], a8: [8, 9, 10] },
  '541': { h9: [2, 4], h8: [2, 3, 4], a9: [6, 9], a8: [6, 9, 10] },
  '442_DIAMOND': { h9: [2, 3], h8: [2, 3, 5], a9: [9, 10], a8: [8, 9, 10] },
  '415': { h9: [2, 3], h8: [2, 3, 5], a9: [8, 10], a8: [8, 9, 10] },
};

// Bonus défensif de la formation du joueur en défense simulée (points de defBonus)
export const FORMATION_DEF_BONUS = {
  '415': -7, '343': -3, '433': -1, '442': 0, '442_DIAMOND': 1,
  '4231': 1, '352': 2, '532': 4, '541': 7,
};

export const CENTER_SLOTS = {
  '442_h8': 7,
  '442_a8': 7,
  '4231_h8': 5,
};

export const TUTO_STEPS = [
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
    id: 'STOP',
    title: 'S\'arrêter net',
    desc: 'Ton joueur remonte le terrain avec le ballon. Touche simplement l\'écran une fois pour qu\'il s\'arrête net et temporise.',
    hud: 'Touche une fois l\'écran pour t\'arrêter',
  },
  {
    id: 'SPRINT',
    title: 'Accélérer',
    desc: 'Maintiens simplement ton doigt posé sur le terrain (sans glisser) pour faire sprinter ton joueur.',
    hud: 'Maintiens ton doigt posé sur le terrain pour sprinter',
  },
  {
    id: 'DRIBBLE',
    title: 'Éliminer 2 défenseurs',
    desc: 'Deux défenseurs arrivent l\'un après l\'autre ! Fais glisser ton doigt à gauche ou à droite juste devant le premier, puis recommence devant le second.',
    hud: 'Glisse à gauche ou à droite devant le 1er défenseur (0/2)',
  },
  {
    id: 'SHOT',
    title: 'Tirer au but',
    desc: 'Tu es seul face au gardien ! Glisse ton doigt vers le coin du but que tu vises. Un mouvement court assure un tir placé ; un mouvement long frappe plus fort, mais peut sortir du cadre.',
    hud: 'Glisse ton doigt vers un coin du but',
  },
];

export const FORMATIONS = [
  { id: '433', label: '4-3-3' }, { id: '442', label: '4-4-2' },
  { id: '352', label: '3-5-2' }, { id: '343', label: '3-4-3' },
  { id: '532', label: '5-3-2' }, { id: '4231', label: '4-2-3-1' },
  { id: '541', label: '5-4-1' }, { id: '442_DIAMOND', label: '4-4-2 ♦' }, { id: '415', label: '4-1-5' },
];

export const STRATEGIES = [
  { id: 'LOW_BLOCK', label: 'Contre-attaque', press: 0.25, lineShift: -12, defBonus: 6 },
  { id: 'BALANCED', label: 'Équilibré', press: 0.65, lineShift: 0, defBonus: 0 },
  { id: 'HIGH_PRESS', label: 'Pressing haut', press: 1.0, lineShift: 14, defBonus: -3 },
  { id: 'ALL_IN', label: 'All-In', press: 1.2, lineShift: 22, defBonus: -6 },
];

export const BASE_SHAPES = {
  '433': [[-49,0],[-32,-22],[-34,-8],[-34,8],[-32,22],[-10,-16],[-14,0],[-10,16],[16,-24],[28,0],[16,24]],
  '442': [[-49,0],[-32,-22],[-34,-8],[-34,8],[-32,22],[-8,-24],[-12,-8],[-12,8],[-8,24],[24,-10],[24,10]],
  '352': [[-49,0],[-34,-14],[-36,0],[-34,14],[-10,-25],[-12,-10],[-18,0],[-12,10],[-10,25],[24,-10],[24,10]],
  '343': [[-49,0],[-34,-14],[-36,0],[-34,14],[-10,-24],[-14,-8],[-14,8],[-10,24],[16,-22],[28,0],[16,22]],
  '532': [[-49,0],[-20,-26],[-35,-12],[-37,0],[-35,12],[-20,26],[-10,-14],[-14,0],[-10,14],[26,-9],[26,9]],
  '4231': [[-49,0],[-32,-22],[-34,-8],[-34,8],[-32,22],[-18,-11],[-18,11],[6,0],[16,-24],[30,0],[16,24]],
  '541': [[-50,0],[-24,-25],[-38,-13],[-40,0],[-38,13],[-24,25],[-14,-22],[-18,-8],[-18,8],[-14,22],[16,0]],
  '442_DIAMOND': [[-49,0],[-32,-22],[-34,-8],[-34,8],[-32,22],[-22,0],[-10,-18],[-10,18],[6,0],[26,-9],[26,9]],
  '415': [[-49,0],[-24,-22],[-28,-8],[-28,8],[-24,22],[-14,0],[12,-20],[12,20],[26,-24],[34,0],[26,24]],
};

export const ROLES = ['GK', 'DG', 'DC', 'DC', 'DD', 'MC', 'MDC', 'MOC', 'AG', 'BU', 'AD'];
export const BENCH_ROLES = ['GK', 'DC', 'MC', 'MOC', 'BU'];

export const PRESET_TEAMS = {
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

const CLUB_FORMS = ['433', '442', '352', '343', '532', '4231', '541', '442_DIAMOND'];
const CLUB_SHIRT_NUMS = [1, 3, 4, 5, 2, 8, 6, 10, 11, 9, 7];
const CLUB_BENCH_NUMS = [16, 14, 15, 17, 19];
export const CLUB_LIST = getAllClubsFlat();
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

export function getTeamById(id) {
  if (PRESET_TEAMS[id]) return PRESET_TEAMS[id];
  if (CLUB_MAP.has(id)) return CLUB_MAP.get(id);
  const raw = CLUB_BY_ID.get(id);
  return raw ? buildClubPreset(raw) : null;
}

export function getTeamAvgOvr(team) {
  if (!team?.players?.length) return team?.rep || 75;
  return Math.round(team.players.reduce((s, p) => s + p[2], 0) / team.players.length);
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function colorContrastDist(hexA, hexB) {
  const [r1, g1, b1] = hexToRgb(hexA), [r2, g2, b2] = hexToRgb(hexB);
  const rMean = (r1 + r2) * 0.5, dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt(((512 + rMean) * dr * dr) / 256 + 4 * dg * dg + ((767 - rMean) * db * db) / 256);
}

const HAIR_COLORS = ['#1c1917', '#3f2718', '#5c3c22', '#26211e', '#7c562c', '#18181b'];
const SKIN_COLORS = ['#f3cfb3', '#e5b894', '#c9936b', '#8d5d3c', '#f0c8a8'];

export function createPlayerObj(name, num, ovr, role, id, side, i, naturalRole = null) {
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
    trait: null,
    stats: {
      speed: spd, strength: str, offense: off, defense: def, gk,
      pace: spd, shooting: off, passing: off, defending: def,
    },
  };
}

export function buildSquadFromPreset(presetId, side) {
  const preset = getTeamById(presetId) || PRESET_TEAMS.FRA;
  return {
    pitch: preset.players.map(([name, num, ovr], i) => createPlayerObj(name, num, ovr, ROLES[i], `${side}_${i}`, side, i)),
    bench: preset.bench.map(([name, num, ovr], i) => createPlayerObj(name, num, ovr, 'SUB', `${side}_b${i}`, side, i, BENCH_ROLES[i] || 'MC')),
  };
}

export function buildCareerSquad(payload, side) {
  return {
    pitch: payload.pitch.map((p, i) => {
      const slotRole = i === 0 ? 'GK' : (p.role === 'GK' ? (ROLES[i] || 'MC') : p.role);
      const natRole = i === 0 ? 'GK' : (p.naturalRole === 'GK' ? (ROLES[i] || 'MC') : (p.naturalRole || slotRole));
      return {
        ...createPlayerObj(p.name, p.num, p.ovr, slotRole, p.id, side, i, natRole),
        stats: p.stats ? { ...p.stats } : undefined,
        stamina: clamp(p.fit ?? 100, 35, 100),
        trait: p.trait && typeof p.trait === 'object' ? { ...p.trait } : (p.trait || null),
      };
    }),
    bench: payload.bench.map((p, i) => ({
      ...createPlayerObj(p.name, p.num, p.ovr, 'SUB', p.id, side, i, p.naturalRole || (p.stats?.gk >= 50 ? 'GK' : 'MC')),
      stats: p.stats ? { ...p.stats } : undefined,
      stamina: clamp(p.fit ?? 100, 35, 100),
      trait: p.trait && typeof p.trait === 'object' ? { ...p.trait } : (p.trait || null),
    })),
  };
}

export function createEmptyMatchStats() {
  return {
    home: { shots: 0, onTarget: 0, posts: 0, passes: 0, passesOk: 0, dribbles: 0, tackles: 0, saves: 0, offsides: 0, setPieces: 0, possTime: 0 },
    away: { shots: 0, onTarget: 0, posts: 0, passes: 0, passesOk: 0, dribbles: 0, tackles: 0, saves: 0, offsides: 0, setPieces: 0, possTime: 0 },
    players: {},
    lastPass: null,
  };
}
