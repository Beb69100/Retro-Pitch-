import { COUNTRIES, COUNTRY_ORDER, NAME_POOLS, WEATHER_TYPES } from '../data/countries.js';

export const FORMATIONS_LIST = [
  { id: '433', label: '4-3-3' },
  { id: '442', label: '4-4-2' },
  { id: '352', label: '3-5-2' },
  { id: '343', label: '3-4-3' },
  { id: '532', label: '5-3-2' },
  { id: '4231', label: '4-2-3-1' },
  { id: '541', label: '5-4-1' },
  { id: '442_DIAMOND', label: '4-4-2 ♦' },
  { id: '415', label: '4-1-5' },
];

export const STRATEGIES_LIST = [
  { id: 'LOW_BLOCK', label: 'Contre-attaque', atk: -3, def: 3 },
  { id: 'BALANCED', label: 'Équilibré', atk: 0, def: 0 },
  { id: 'HIGH_PRESS', label: 'Pressing haut', atk: 2, def: -2 },
  { id: 'ALL_IN', label: 'All-In', atk: 4, def: -5 },
];

// 20 joueurs équilibrés par effectif (11 titulaires + 9 remplaçants/jeunes)
const SQUAD_TEMPLATE = [
  'GK', 'DG', 'DC', 'DC', 'DD', 'MC', 'MDC', 'MOC', 'AG', 'BU', 'AD',
  'GK', 'DC', 'DG', 'DD', 'MDC', 'MC', 'AG', 'AD', 'BU',
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

let pidCounter = 1;

// Ordre des attributs v2 : st = [vitesse, force, offensif, défensif, gardien]
export function calcPlayerOvr(pos, st) {
  if (!Array.isArray(st) || st.length < 5) return 60;
  const [spd, str, off, def, gk] = st;
  if (pos === 'GK') return clamp(Math.round(gk), 42, 98);
  let w;
  if (pos === 'DC') w = [0.15, 0.28, 0.08, 0.49];
  else if (pos === 'DG' || pos === 'DD') w = [0.28, 0.16, 0.18, 0.38];
  else if (pos === 'MDC') w = [0.16, 0.24, 0.22, 0.38];
  else if (pos === 'MC') w = [0.20, 0.18, 0.37, 0.25];
  else if (pos === 'MOC') w = [0.22, 0.12, 0.54, 0.12];
  else if (pos === 'AG' || pos === 'AD') w = [0.34, 0.10, 0.48, 0.08];
  else w = [0.26, 0.22, 0.46, 0.06]; // BU
  return clamp(Math.round(spd * w[0] + str * w[1] + off * w[2] + def * w[3]), 42, 98);
}

export function generatePlayerStats(pos, ovr) {
  const safeOvr = clamp(Math.round(ovr || 65), 44, 96);
  if (pos === 'GK') {
    return [
      randInt(42, 56),
      randInt(56, 76),
      clamp(safeOvr - randInt(14, 24), 40, 82),
      randInt(30, 46),
      clamp(safeOvr + randInt(-1, 2), 45, 97),
    ];
  }
  let spd = safeOvr, str = safeOvr, off = safeOvr, def = safeOvr;
  if (pos === 'DC') {
    spd = safeOvr + randInt(-9, -1);
    str = safeOvr + randInt(1, 7);
    off = safeOvr + randInt(-28, -18);
    def = safeOvr + randInt(2, 7);
  } else if (pos === 'DG' || pos === 'DD') {
    spd = safeOvr + randInt(1, 7);
    str = safeOvr + randInt(-6, 2);
    off = safeOvr + randInt(-10, -1);
    def = safeOvr + randInt(0, 6);
  } else if (pos === 'MDC') {
    spd = safeOvr + randInt(-7, 1);
    str = safeOvr + randInt(0, 7);
    off = safeOvr + randInt(-8, 0);
    def = safeOvr + randInt(2, 7);
  } else if (pos === 'MC') {
    spd = safeOvr + randInt(-5, 3);
    str = safeOvr + randInt(-6, 2);
    off = safeOvr + randInt(0, 6);
    def = safeOvr + randInt(-5, 3);
  } else if (pos === 'MOC') {
    spd = safeOvr + randInt(-3, 5);
    str = safeOvr + randInt(-12, -3);
    off = safeOvr + randInt(2, 8);
    def = safeOvr + randInt(-24, -12);
  } else if (pos === 'AG' || pos === 'AD') {
    spd = safeOvr + randInt(3, 9);
    str = safeOvr + randInt(-14, -5);
    off = safeOvr + randInt(1, 7);
    def = safeOvr + randInt(-28, -16);
  } else {
    spd = safeOvr + randInt(-2, 6);
    str = safeOvr + randInt(-3, 6);
    off = safeOvr + randInt(2, 8);
    def = safeOvr + randInt(-32, -20);
  }
  return [
    clamp(spd, 30, 98),
    clamp(str, 30, 98),
    clamp(off, 30, 98),
    clamp(def, 24, 98),
    randInt(12, 26),
  ];
}

// Plafond potentiel par caractéristique (remplace la simple note potentielle globale)
export function generatePlayerStatCaps(pos, st, ovr, pot) {
  const safeSt = Array.isArray(st) && st.length >= 5 ? st : generatePlayerStats(pos, ovr);
  const gap = Math.max(0, (pot || ovr || 65) - (ovr || 65));
  return safeSt.map((val, idx) => {
    if (pos === 'GK' && idx !== 4) return clamp(val + Math.round(gap * 0.35), val, 86);
    if (pos !== 'GK' && idx === 4) return val;
    const jitter = gap > 0 ? randInt(-2, 3) : 0;
    return clamp(Math.round(val + gap + jitter), val, 98);
  });
}

// Hiérarchie salariale par poste (rapport européen : ATT 100, MIL ~85-90, DEF ~75-80, GK ~65-75)
export function getPosWageFactor(pos) {
  if (['BU', 'AG', 'AD'].includes(pos)) return 1.0;
  if (['MOC', 'MG', 'MD', 'MC'].includes(pos)) return 0.88;
  if (pos === 'MDC') return 0.86;
  if (['DC', 'DG', 'DD'].includes(pos)) return 0.78;
  if (pos === 'GK') return 0.70;
  return 0.88;
}

// Surcote transferts par poste (ATT +42% vs DC/latéraux, +69% vs gardiens)
export function getPosValueFactor(pos) {
  if (['BU', 'AG', 'AD'].includes(pos)) return 1.35;
  if (['MOC', 'MG', 'MD'].includes(pos)) return 1.15;
  if (['MC', 'MDC'].includes(pos)) return 1.05;
  if (['DC', 'DG', 'DD'].includes(pos)) return 0.95;
  if (pos === 'GK') return 0.80;
  return 1.0;
}

// Formule unique de valeur marchande cohérente avec les revenus du club (econV = 5)
export function calcPlayerValue(ovr, age = 25, pot = ovr, opts = null) {
  const safeOvr = clamp(ovr || 60, 45, 96);
  const baseVal = 260000 * Math.pow(1.158, safeOvr - 60);
  // Prime de marché pour les joueurs d'élite (80+ OVR) sans bouleverser l'économie D2/milieu de tableau
  const eliteMult = safeOvr >= 80 ? 1 + (safeOvr - 80) * 0.14 : 1.0;
  let ageFactor = 1.0;
  if (age <= 21) ageFactor = 1.28;
  else if (age <= 24) ageFactor = 1.16;
  else if (age <= 27) ageFactor = 1.00;
  else if (age <= 29) ageFactor = 0.85;
  else if (age <= 31) ageFactor = 0.65;
  else ageFactor = 0.42;
  const potBonus = (age <= 24 && (pot || safeOvr) > safeOvr + 3)
    ? clamp(1 + (pot - safeOvr - 3) * 0.015, 1, 1.15)
    : 1.0;
  let posMult = 1.0;
  let contextMult = 1.0;
  if (opts && typeof opts === 'object') {
    if (opts.pos) posMult = getPosValueFactor(opts.pos);
    const con = opts.con ?? 2;
    if (con >= 4) contextMult *= 1.12;
    else if (con === 3) contextMult *= 1.05;
    else if (con <= 1) contextMult *= 0.82;
    const apps = opts.apps || 0;
    const goals = opts.goals || 0;
    if (apps >= 5 && goals > 0) {
      const gpm = goals / apps;
      if (gpm >= 0.45) contextMult *= clamp(1 + (gpm - 0.35) * 0.45, 1, 1.25);
    }
  }
  return Math.max(60000, Math.round((baseVal * eliteMult * ageFactor * potBonus * posMult * contextMult) / 10000) * 10000);
}

// Formule unique de salaire hebdomadaire (note + poste, econV = 5)
export function calcPlayerWage(ovr, pos = null) {
  const safeOvr = clamp(ovr || 60, 45, 96);
  const posFactor = pos ? getPosWageFactor(pos) : 1.0;
  const raw = 5600 * Math.pow(1.124, safeOvr - 60) * posFactor;
  return Math.max(1500, Math.round(raw / 100) * 100);
}

// Migration automatique des sauvegardes existantes vers attributs v2, plafonds & économie v5
export function migratePlayerV2(p) {
  if (!p) return p;
  if (!Array.isArray(p.st) || p.st.length < 5) {
    p.st = generatePlayerStats(p.pos || 'MC', p.ovr || 65);
    p.attrV = 2;
  } else if ((p.attrV || 1) < 2) {
    const [oldPace, oldSho, oldPas, oldDef, oldGk] = p.st;
    const isGk = p.pos === 'GK';
    const spd = clamp(Math.round(oldPace ?? (isGk ? 48 : p.ovr)), 30, 98);
    const off = isGk
      ? clamp(Math.round(oldPas ?? 52), 30, 88)
      : clamp(Math.round(((oldSho ?? p.ovr) + (oldPas ?? p.ovr)) * 0.5), 30, 98);
    const def = clamp(Math.round(oldDef ?? (isGk ? 34 : 50)), 24, 98);
    const gk = clamp(Math.round(oldGk ?? (isGk ? p.ovr : 20)), 12, 98);
    let str = p.ovr || 65;
    if (isGk) str = clamp(Math.round((p.ovr || 65) * 0.85), 42, 88);
    else if (p.pos === 'DC') str = clamp(Math.round(def * 0.6 + (p.ovr || 65) * 0.4 + 4), 40, 96);
    else if (p.pos === 'BU') str = clamp(Math.round(off * 0.5 + (p.ovr || 65) * 0.5 + 2), 40, 96);
    else if (p.pos === 'MDC') str = clamp(Math.round(def * 0.5 + off * 0.5 + 2), 40, 96);
    else if (['AG', 'AD', 'MOC'].includes(p.pos)) str = clamp(Math.round((p.ovr || 65) - 7), 35, 90);
    else str = clamp(Math.round(spd * 0.25 + def * 0.35 + (p.ovr || 65) * 0.4), 38, 94);
    p.st = [spd, str, off, def, gk];
    p.attrV = 2;
  }
  if (!Array.isArray(p.stMax) || p.stMax.length < 5) {
    p.stMax = generatePlayerStatCaps(p.pos || 'MC', p.st, p.ovr, p.pot);
  }
  if ((p.econV || 1) < 5) {
    const gs = Array.isArray(p.gs) ? p.gs : [0, 0, 0];
    p.val = calcPlayerValue(p.ovr, p.age ?? 25, p.pot ?? p.ovr, { pos: p.pos, con: p.con, apps: gs[0], goals: gs[1] });
    p.sal = calcPlayerWage(p.ovr, p.pos);
    p.econV = 5;
  }
  return p;
}

function getBaseInfraLevel(rep) {
  if (rep >= 86) return 5;
  if (rep >= 79) return 4;
  if (rep >= 72) return 3;
  if (rep >= 64) return 2;
  return 1;
}

export function ensureClubInfraState(club) {
  if (!club) return;
  const baseLvl = getBaseInfraLevel(club.rep || 65);
  const keys = ['stadium', 'training', 'youth', 'scouting', 'medical', 'merch'];
  if (!club.infra) {
    club.infra = {};
    for (const k of keys) club.infra[k] = baseLvl;
  } else {
    for (const k of keys) {
      if (typeof club.infra[k] !== 'number') club.infra[k] = baseLvl;
    }
  }
  if (!club.infraCond) {
    club.infraCond = {};
    for (const k of keys) club.infraCond[k] = 100;
  } else {
    for (const k of keys) {
      if (typeof club.infraCond[k] !== 'number') club.infraCond[k] = 100;
    }
  }
}

function createPlayer(countryId, clubRep, div, pos, idx, isStarter) {
  const foreign = Math.random() < (div === 1 ? 0.34 : 0.18);
  const srcCountry = foreign ? pick(COUNTRY_ORDER) : countryId;
  const pool = NAME_POOLS[srcCountry] || NAME_POOLS.FRA;
  const fullName = `${pick(pool.first)} ${pick(pool.last)}`;

  const age = isStarter ? randInt(20, 32) : (idx >= 17 ? randInt(17, 23) : randInt(18, 30));
  const retireAge = randInt(33, 39);
  const starterAdj = isStarter ? randInt(-3, 5) : randInt(-10, -1);
  const ovr = clamp(Math.round(clubRep + starterAdj), 48, 94);
  const potBonus = age <= 21 ? randInt(5, 16) : age <= 24 ? randInt(2, 9) : age <= 28 ? randInt(0, 3) : 0;
  const pot = clamp(ovr + potBonus, ovr, 95);

  const st = generatePlayerStats(pos, ovr);
  const stMax = generatePlayerStatCaps(pos, st, ovr, pot);
  const val = calcPlayerValue(ovr, age, pot, { pos });
  const sal = calcPlayerWage(ovr, pos);
  const known = ovr >= 82 || (div === 1 && clubRep >= 82 && isStarter && ovr >= 78);

  return {
    id: `p_${pidCounter++}`,
    n: fullName,
    num: idx === 0 ? 1 : (idx === 11 ? 16 : randInt(2, 39)),
    pos,
    age,
    ret: retireAge,
    ovr,
    pot,
    st,
    stMax,
    attrV: 2,
    econV: 5,
    val,
    sal,
    con: randInt(1, 4),
    fit: 100,
    mor: randInt(68, 84),
    inj: 0,
    yc: 0,
    sus: 0,
    known,
    sc: known ? 100 : 0,
    gs: [0, 0, 0, 0, 0, 0, 0], // [mp, g, a, cs, yc, rc, ratSum]
  };
}

function normalizeShirtNumbers(roster) {
  const used = new Set([1]);
  roster.forEach((p, idx) => {
    if (idx === 0) { p.num = 1; return; }
    let n = p.num;
    while (used.has(n) || n < 2 || n > 99) n = randInt(2, 45);
    p.num = n;
    used.add(n);
  });
}

function buildClubObject(template, countryId, div) {
  const roster = SQUAD_TEMPLATE.map((pos, idx) => createPlayer(countryId, template.rep, div, pos, idx, idx < 11));
  normalizeShirtNumbers(roster);

  const wageSum = roster.reduce((s, p) => s + p.sal, 0);
  const budgetBase = Math.pow(1.16, Math.max(0, template.rep - 50)) * 520000;
  const stadiumBase = div === 1
    ? Math.round(14000 + Math.pow(Math.max(0, template.rep - 65), 1.55) * 480)
    : Math.round(6500 + Math.pow(Math.max(0, template.rep - 55), 1.45) * 280);
  const infraLvl = getBaseInfraLevel(template.rep);

  return {
    id: template.id,
    name: template.name,
    originalName: template.name,
    short: template.short,
    country: countryId,
    div,
    rep: template.rep,
    budget: Math.round(budgetBase / 50000) * 50000,
    weeklyWageTotal: wageSum,
    stadiumCap: Math.round(stadiumBase / 500) * 500,
    infra: { stadium: infraLvl, training: infraLvl, youth: infraLvl, scouting: infraLvl, medical: infraLvl, merch: infraLvl },
    infraCond: { stadium: 100, training: 100, youth: 100, scouting: 100, medical: 100, merch: 100 },
    form: div === 2 ? '442' : pick(['433', '442', '4231', '532']),
    stratIdx: template.rep >= 80 ? 2 : (div === 2 ? 1 : pick([0, 1])),
    adaptLeft: 0,
    homeKit: template.homeKit,
    awayKit: template.awayKit,
    roster,
  };
}

export function computeTeamOvr(club) {
  if (!club?.roster?.length) return 60;
  const xi = club.roster.slice(0, 11);
  return Math.round(xi.reduce((sum, p) => sum + p.ovr, 0) / xi.length);
}

export function getEligibleStarterClubs(countryId) {
  const c = COUNTRIES[countryId];
  if (!c) return [];
  const d1Sorted = [...c.divisions[1].clubs].sort((a, b) => a.rep - b.rep);
  const d1Eligible = d1Sorted.slice(0, Math.floor(d1Sorted.length * 0.52)).map((x) => ({ ...x, country: countryId, div: 1 }));
  const d2Eligible = c.divisions[2].clubs.map((x) => ({ ...x, country: countryId, div: 2 }));
  return [...d1Eligible, ...d2Eligible];
}

export function rollWeather(countryId, roundIdx, totalRounds) {
  const c = COUNTRIES[countryId] || COUNTRIES.FRA;
  const frac = totalRounds > 1 ? roundIdx / (totalRounds - 1) : 0.5;
  const isWinter = frac >= 0.32 && frac <= 0.68;
  const isWarmEdge = frac <= 0.14 || frac >= 0.86;
  const r = Math.random();
  if (isWinter && r < c.winterSnow) return 'SNOW';
  if (isWarmEdge && r < c.heatBase) return 'HEAT';
  if (r < (isWinter ? c.rainBase + 0.14 : c.rainBase)) return 'RAIN';
  if (r < (isWinter ? c.rainBase + 0.25 : c.rainBase + 0.09)) return 'WIND';
  return 'CLEAR';
}

export function buildFullRoundRobin(clubIds) {
  const ids = [...clubIds];
  if (ids.length % 2 === 1) ids.push(null);
  const n = ids.length;
  const halfRounds = [];
  const arr = [...ids];
  for (let round = 0; round < n - 1; round++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i], b = arr[n - 1 - i];
      if (a && b) pairs.push(round % 2 === 0 ? [a, b] : [b, a]);
    }
    halfRounds.push(pairs);
    arr.splice(1, 0, arr.pop());
  }
  const returnRounds = halfRounds.map((pairs) => pairs.map(([h, a]) => [a, h]));
  return [...halfRounds, ...returnRounds];
}

function emptyRow(clubId) {
  return { clubId, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 };
}

export function sortTable(rows) {
  return rows.sort((a, b) => (b.pts - a.pts) || ((b.gf - b.ga) - (a.gf - a.ga)) || (b.gf - a.gf));
}

function generateIntroTable(clubIds, clubsMap, leagueMeta, userClubId) {
  const n = clubIds.length;
  const totalRounds = (n - 1) * 2;
  const played = totalRounds - 2;
  const relegateCount = leagueMeta.relegate || 0;
  const hasUser = Boolean(userClubId && clubIds.includes(userClubId));

  const rows = clubIds.map((cid) => {
    const rep = clubsMap[cid].rep;
    const targetPpg = clamp(0.68 + ((rep - 58) / 34) * 1.55 + (Math.random() - 0.5) * 0.24, 0.58, 2.38);
    const targetPts = clamp(Math.round(played * targetPpg), 14, played * 3 - 4);
    const w = clamp(Math.round(targetPts / 3.4 + (Math.random() - 0.5) * 2), 2, Math.floor(played * 0.8));
    const d = clamp(targetPts - w * 3, 0, played - w);
    const l = played - w - d;
    const gf = Math.max(w * 1 + 8, Math.round(played * clamp(targetPpg * 0.85, 0.75, 2.25)));
    const ga = Math.max(l * 1 + 8, Math.round(played * clamp(2.1 - targetPpg * 0.6, 0.65, 2.15)));
    return { clubId: cid, p: played, w, d, l, gf, ga, pts: w * 3 + d };
  });

  sortTable(rows);

  if (hasUser) {
    const userRow = rows.find((r) => r.clubId === userClubId);
    const relTopIdx = relegateCount > 0 ? Math.max(1, n - relegateCount) : n - 1;
    const relBasePts = Math.min(rows[relTopIdx]?.pts ?? 30, Math.round(played * 0.90));
    const safeUserPts = relBasePts + 8;

    const uw = Math.min(played - 4, Math.floor(safeUserPts / 3.4));
    const ud = safeUserPts - uw * 3;
    userRow.w = uw; userRow.d = ud; userRow.l = played - uw - ud; userRow.pts = safeUserPts;
    userRow.gf = Math.round(played * 1.15); userRow.ga = Math.round(played * 1.25);

    if (relegateCount > 0) {
      const others = rows.filter((r) => r.clubId !== userClubId).sort((a, b) => a.pts - b.pts);
      for (let i = 0; i < relegateCount; i++) {
        const rr = others[i];
        if (!rr) continue;
        const maxRelPts = safeUserPts - 7 - (relegateCount - 1 - i === 0 ? 0 : 1);
        if (rr.pts > maxRelPts) {
          const nw = Math.max(2, Math.floor(maxRelPts / 3.5));
          const nd = Math.max(0, maxRelPts - nw * 3);
          rr.w = nw; rr.d = nd; rr.l = played - nw - nd; rr.pts = nw * 3 + nd;
        }
      }
    }

    const promoSpots = (leagueMeta.promote || 0) + (leagueMeta.playoff || 0);
    if (promoSpots > 0) {
      const topOthers = rows.filter((r) => r.clubId !== userClubId).sort((a, b) => b.pts - a.pts);
      for (let i = 0; i < Math.min(promoSpots, topOthers.length); i++) {
        const pr = topOthers[i];
        const minPromoPts = safeUserPts + 7 + (promoSpots - i);
        if (pr.pts < minPromoPts && minPromoPts <= played * 3 - 2) {
          const nw = Math.min(played - 2, Math.floor(minPromoPts / 3.2));
          const nd = Math.max(0, minPromoPts - nw * 3);
          pr.w = nw; pr.d = nd; pr.l = played - nw - nd; pr.pts = nw * 3 + nd;
        }
      }
    }
    sortTable(rows);
  }

  return rows;
}

export function simulateMatch(homeClub, awayClub, opts = {}) {
  const weather = WEATHER_TYPES[opts.weather || 'CLEAR'] || WEATHER_TYPES.CLEAR;
  const hOvr = computeTeamOvr(homeClub) + 2.8;
  const aOvr = computeTeamOvr(awayClub);
  const hStrat = STRATEGIES_LIST[homeClub.stratIdx] || STRATEGIES_LIST[1];
  const aStrat = STRATEGIES_LIST[awayClub.stratIdx] || STRATEGIES_LIST[1];

  const hAdapt = homeClub.adaptLeft > 0 ? -3.0 : 0;
  const aAdapt = awayClub.adaptLeft > 0 ? -3.0 : 0;

  const hDiff = (hOvr + hStrat.atk + hAdapt) - (aOvr + aStrat.def + aAdapt);
  const aDiff = (aOvr + aStrat.atk + aAdapt) - (hOvr + hStrat.def + hAdapt);
  const wxGoals = weather.id === 'SNOW' ? 0.85 : (weather.id === 'WIND' ? 0.90 : 1.0);

  const hExp = clamp((1.32 + hDiff * 0.050) * wxGoals, 0.35, 4.2);
  const aExp = clamp((1.08 + aDiff * 0.048) * wxGoals, 0.35, 3.8);

  const sampleGoals = (lam) => {
    const L = Math.exp(-lam);
    let k = 0, p = 1;
    do { k++; p *= Math.random(); } while (p > L && k < 8);
    return k - 1;
  };
  const hg = sampleGoals(hExp);
  const ag = sampleGoals(aExp);

  const pickScorer = (club) => {
    const pool = club.roster.slice(0, 11).filter((p) => p.pos !== 'GK');
    const weighted = pool.map((p) => ({
      p,
      w: p.pos === 'BU' ? 4 : (p.pos === 'AG' || p.pos === 'AD' ? 3 : (p.pos === 'MOC' ? 2.2 : 1)),
    }));
    const total = weighted.reduce((s, x) => s + x.w, 0);
    let r = Math.random() * total;
    for (const item of weighted) { r -= item.w; if (r <= 0) return item.p; }
    return pool[0];
  };

  const scorers = [];
  for (let i = 0; i < hg; i++) scorers.push({ side: 'home', name: pickScorer(homeClub)?.n || 'Buteur', min: randInt(3, 90) });
  for (let i = 0; i < ag; i++) scorers.push({ side: 'away', name: pickScorer(awayClub)?.n || 'Buteur', min: randInt(3, 90) });
  scorers.sort((a, b) => a.min - b.min);

  const injuries = [];
  const cards = [];
  if (Math.random() < 0.08 * weather.injRisk) {
    const injured = pick(homeClub.roster.slice(0, 11));
    if (injured) injuries.push({ side: 'home', playerId: injured.id, name: injured.n, weeks: randInt(1, 4) });
  }
  if (Math.random() < 0.28) {
    const carded = pick(homeClub.roster.slice(1, 11));
    if (carded) cards.push({ side: 'home', playerId: carded.id, name: carded.n, type: Math.random() < 0.1 ? 'R' : 'Y' });
  }

  return { hg, ag, scorers, injuries, cards, weather: weather.id };
}

export function generateCareerWorld({ managerName, clubId }) {
  pidCounter = 1;
  const clubs = {};
  const countriesState = {};

  for (const cid of COUNTRY_ORDER) {
    const cDef = COUNTRIES[cid];
    countriesState[cid] = { id: cid, name: cDef.name, leagues: {} };
    for (const div of [1, 2]) {
      const lDef = cDef.divisions[div];
      const ids = [];
      for (const tpl of lDef.clubs) {
        clubs[tpl.id] = buildClubObject(tpl, cid, div);
        ids.push(tpl.id);
      }
      countriesState[cid].leagues[div] = {
        div, name: lDef.name, clubIds: ids,
        promote: lDef.promote, playoff: lDef.playoff, relegate: lDef.relegate,
        table: [],
      };
    }
  }

  const userClub = clubs[clubId];
  if (!userClub) throw new Error('Club introuvable');
  const uCountry = userClub.country, uDiv = userClub.div;

  for (const cid of COUNTRY_ORDER) {
    for (const div of [1, 2]) {
      const lg = countriesState[cid].leagues[div];
      const isUserLg = (cid === uCountry && div === uDiv);
      lg.table = generateIntroTable(lg.clubIds, clubs, lg, isUserLg ? clubId : null);
    }
  }

  const userLeague = countriesState[uCountry].leagues[uDiv];
  const totalRounds = (userLeague.clubIds.length - 1) * 2;
  const others = userLeague.clubIds.filter((id) => id !== clubId);
  const opp1 = pick(others);
  const opp2 = pick(others.filter((id) => id !== opp1));

  const schedule = buildFullRoundRobin(userLeague.clubIds);
  const introRounds = [
    [[clubId, opp1]],
    [[opp2, clubId]],
  ];

  const restFor = (usedIds) => {
    const rem = userLeague.clubIds.filter((id) => !usedIds.includes(id));
    const pairs = [];
    for (let i = 0; i + 1 < rem.length; i += 2) pairs.push([rem[i], rem[i + 1]]);
    return pairs;
  };
  const roundFixtures = [
    { round: totalRounds - 1, weather: rollWeather(uCountry, totalRounds - 2, totalRounds), pairs: [...introRounds[0], ...restFor([clubId, opp1])] },
    { round: totalRounds,     weather: rollWeather(uCountry, totalRounds - 1, totalRounds), pairs: [...introRounds[1], ...restFor([clubId, opp2])] },
  ];

  return {
    schemaVersion: 2,
    dataVersion: 2,
    createdAt: new Date().toISOString(),
    phase: 'INTRO',
    season: 0,
    roundIdx: 0,
    totalRounds,
    countryId: uCountry,
    div: uDiv,
    userClubId: clubId,
    trainingPlan: 'BALANCED',
    focusPlayerId: null,
    manager: {
      name: (managerName || 'Coach').trim().slice(0, 22),
      age: 36,
      retireAge: 72,
      rep: userClub.div === 2 ? 28 : 38,
      salary: userClub.div === 2 ? 2800 : 5200,
      seasons: 0,
      trophies: [],
      offers: [],
      retired: false,
    },
    clubs,
    countries: countriesState,
    roundFixtures,
    history: [],
    lastMatchReport: null,
    _unusedScheduleLen: schedule.length,
  };
}

export function advanceToSeason1(career) {
  career.season += 1;
  career.phase = 'SEASON';
  career.roundIdx = 0;
  career.manager.age += 1;
  career.manager.seasons += 1;
  career.manager.retired = career.manager.age >= career.manager.retireAge;

  for (const club of Object.values(career.clubs)) {
    ensureClubInfraState(club);
    club.roster.forEach((p, idx) => {
      migratePlayerV2(p);
      p.age += 1;
      p.fit = 100; p.inj = 0; p.yc = 0; p.sus = 0;
      p.gs = [0, 0, 0, 0, 0, 0, 0];
      const oldOvr = p.ovr;
      if (p.age <= 22 && p.ovr < p.pot) p.ovr = Math.min(p.pot, p.ovr + randInt(1, 2));
      else if (p.age >= 31 && p.ovr > 50) p.ovr -= randInt(1, 2);
      if (p.ovr !== oldOvr && Array.isArray(p.st)) {
        const d = p.ovr - oldOvr;
        if (p.pos === 'GK') p.st[4] = clamp(p.st[4] + d, 42, 98);
        else for (let k = 0; k < 4; k++) p.st[k] = clamp(p.st[k] + d, 24, 98);
      }
      if (p.age >= p.ret) {
        club.roster[idx] = createPlayer(club.country, club.rep, club.div, p.pos, idx, idx < 11);
        club.roster[idx].age = randInt(17, 20);
      } else {
        p.val = calcPlayerValue(p.ovr, p.age, p.pot);
        p.sal = calcPlayerWage(p.ovr);
      }
    });
    club.weeklyWageTotal = club.roster.reduce((s, p) => s + (p.sal || 0), 0);
    normalizeShirtNumbers(club.roster);
  }

  for (const cid of COUNTRY_ORDER) {
    for (const div of [1, 2]) {
      const lg = career.countries[cid].leagues[div];
      lg.table = lg.clubIds.map((id) => emptyRow(id));
    }
  }

  const userLg = career.countries[career.countryId].leagues[career.div];
  const fullPairs = buildFullRoundRobin(userLg.clubIds);
  career.totalRounds = fullPairs.length;
  career.roundFixtures = fullPairs.map((pairs, idx) => ({
    round: idx + 1,
    weather: rollWeather(career.countryId, idx, fullPairs.length),
    pairs,
  }));
  return career;
}
