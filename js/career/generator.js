import { COUNTRIES, COUNTRY_ORDER, NAME_POOLS, WEATHER_TYPES } from '../data/countries.js';

export const FORMATIONS_LIST = [
  { id: '433', label: '4-3-3' },
  { id: '442', label: '4-4-2' },
  { id: '532', label: '5-3-2' },
  { id: '4231', label: '4-2-3-1' },
  { id: '541', label: '5-4-1' },
  { id: '442_DIAMOND', label: '4-4-2 ♦' },
  { id: '415', label: '4-1-5' },
];

export const STRATEGIES_LIST = [
  { id: 'LOW_BLOCK', label: 'Bloc bas', atk: -2, def: 4 },
  { id: 'BALANCED', label: 'Équilibré', atk: 0, def: 0 },
  { id: 'HIGH_PRESS', label: 'Pressing haut', atk: 2, def: -2 },
  { id: 'ALL_IN', label: 'All-In', atk: 4, def: -5 },
];

// 20 joueurs équilibrés par effectif (11 titulaires + 9 remplaçants/jeunes)
const SQUAD_TEMPLATE = [
  'GK', 'DG', 'DC', 'DC', 'DD', 'MC', 'MDC', 'MOC', 'AG', 'BU', 'AD', // 11 titulaires
  'GK', 'DC', 'DG', 'DD', 'MDC', 'MC', 'AG', 'AD', 'BU',             // 9 banc/réserve
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

let pidCounter = 1;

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

  const isGk = pos === 'GK';
  const pace = isGk ? randInt(38, 55) : clamp(ovr + (pos === 'AG' || pos === 'AD' || pos === 'BU' ? randInt(2, 8) : randInt(-5, 3)), 40, 97);
  const sho  = isGk ? randInt(22, 38) : clamp(ovr + (pos === 'BU' || pos === 'AG' || pos === 'AD' ? randInt(1, 7) : randInt(-14, -2)), 32, 96);
  const pas  = isGk ? clamp(ovr - randInt(12, 22), 45, 82) : clamp(ovr + (pos === 'MC' || pos === 'MOC' || pos === 'MDC' ? randInt(1, 7) : randInt(-6, 3)), 42, 96);
  const def  = isGk ? randInt(25, 42) : clamp(ovr + (pos === 'DC' || pos === 'MDC' || pos === 'DG' || pos === 'DD' ? randInt(2, 8) : randInt(-24, -8)), 28, 95);
  const gk   = isGk ? clamp(ovr + randInt(-1, 3), 46, 95) : randInt(12, 28);

  // Valeur marchande exponentielle proche du marché réel (en €)
  const baseVal = Math.round(Math.pow(1.135, ovr - 45) * 45000);
  const ageFactor = age <= 22 ? 1.35 : age <= 26 ? 1.15 : age <= 30 ? 0.85 : 0.45;
  const val = Math.max(80000, Math.round((baseVal * ageFactor) / 10000) * 10000);
  const sal = Math.max(1200, Math.round((val * 0.0042) / 100) * 100);

  // Stars visibles sans brouillard de scouting (ex. gros joueurs de D1)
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
    st: [pace, sho, pas, def, gk],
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
  const budgetBase = Math.round(Math.pow(1.16, template.rep - 50) * 650000);
  const stadiumBase = div === 1
    ? Math.round(14000 + Math.pow(Math.max(0, template.rep - 65), 1.5) * 480)
    : Math.round(6500 + Math.pow(Math.max(0, template.rep - 55), 1.45) * 280);
  const infraLvl = template.rep >= 84 ? 4 : template.rep >= 75 ? 3 : template.rep >= 66 ? 2 : 1;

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
    infra: { stadium: infraLvl, training: infraLvl, youth: infraLvl, scouting: infraLvl },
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
  // Bas de tableau et ventre mou de D1 + intégralité de la D2
  const d1Eligible = d1Sorted.slice(0, Math.floor(d1Sorted.length * 0.52)).map((x) => ({ ...x, country: countryId, div: 1 }));
  const d2Eligible = c.divisions[2].clubs.map((x) => ({ ...x, country: countryId, div: 2 }));
  return [...d1Eligible, ...d2Eligible];
}

export function rollWeather(countryId, roundIdx, totalRounds) {
  const c = COUNTRIES[countryId] || COUNTRIES.FRA;
  const frac = totalRounds > 1 ? roundIdx / (totalRounds - 1) : 0.5;
  // Saison d'août (0.0) à mai (1.0) : hiver autour de 0.38–0.65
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

  // Générer un bilan cohérent pour chaque club basé sur sa réputation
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

  // Garantir mathématiquement l'enjeu nul pour les 2 matchs de tuto (Saison 0) :
  // au moins +7 pts au-dessus du 1er relégable (et en D2, au moins 7 pts sous les barrages/montée)
  if (hasUser) {
    const userRow = rows.find((r) => r.clubId === userClubId);
    const relTopIdx = relegateCount > 0 ? Math.max(1, n - relegateCount) : n - 1;
    const relBasePts = Math.min(rows[relTopIdx]?.pts ?? 30, Math.round(played * 0.90));
    const safeUserPts = relBasePts + 8; // +8 pts minimum (marge confortable > 6 pts restants)

    // Caler le club du joueur exactement à safeUserPts
    const uw = Math.min(played - 4, Math.floor(safeUserPts / 3.4));
    const ud = safeUserPts - uw * 3;
    userRow.w = uw; userRow.d = ud; userRow.l = played - uw - ud; userRow.pts = safeUserPts;
    userRow.gf = Math.round(played * 1.15); userRow.ga = Math.round(played * 1.25);

    // Garantir que les clubs relégables sont au moins à 7 pts en dessous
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

    // En D2, garantir aussi que la montée/barrages est hors de portée (au moins +7 pts au-dessus)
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
  const hOvr = computeTeamOvr(homeClub) + 2.8; // avantage domicile
  const aOvr = computeTeamOvr(awayClub);
  const hStrat = STRATEGIES_LIST[homeClub.stratIdx] || STRATEGIES_LIST[1];
  const aStrat = STRATEGIES_LIST[awayClub.stratIdx] || STRATEGIES_LIST[1];

  // Léger malus pendant l'adaptation à une nouvelle formation/stratégie (2 matchs)
  const hAdapt = homeClub.adaptLeft > 0 ? -3.0 : 0;
  const aAdapt = awayClub.adaptLeft > 0 ? -3.0 : 0;

  const hDiff = (hOvr + hStrat.atk + hAdapt) - (aOvr + aStrat.def + aAdapt);
  const aDiff = (aOvr + aStrat.atk + aAdapt) - (hOvr + hStrat.def + hAdapt);
  const wxGoals = weather.id === 'SNOW' ? 0.85 : (weather.id === 'WIND' ? 0.90 : 1.0);

  const hExp = clamp((1.32 + hDiff * 0.068) * wxGoals, 0.25, 4.2);
  const aExp = clamp((1.08 + aDiff * 0.065) * wxGoals, 0.20, 3.8);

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

  // Remplir les 14 classements à J-2 de la fin (Saison 0)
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

  // Calendrier Saison 0 : exactement 2 matchs restants (1 à domicile, 1 à l'extérieur)
  const schedule = buildFullRoundRobin(userLeague.clubIds);
  const introRounds = [
    [[clubId, opp1]],
    [[opp2, clubId]],
  ];

  // Compléter chaque journée d'intro avec les autres clubs pour faire bouger le tableau en vrai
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
    createdAt: new Date().toISOString(),
    phase: 'INTRO',       // 'INTRO' (2 matchs tuto) -> 'SEASON' (Saison 1+)
    season: 0,
    roundIdx: 0,
    totalRounds,
    countryId: uCountry,
    div: uDiv,
    userClubId: clubId,
    trainingPlan: 'BALANCED', // BALANCED | FITNESS | ATTACK | DEFENSE | TACTICAL | REST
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

  // Vieillissement des joueurs, départs en retraite & relève jeune
  for (const club of Object.values(career.clubs)) {
    club.roster.forEach((p, idx) => {
      p.age += 1;
      p.fit = 100; p.inj = 0; p.yc = 0; p.sus = 0;
      p.gs = [0, 0, 0, 0, 0, 0, 0];
      if (p.age <= 22 && p.ovr < p.pot) p.ovr += randInt(1, 2);
      else if (p.age >= 31 && p.ovr > 50) p.ovr -= randInt(1, 2);
      if (p.age >= p.ret) {
        club.roster[idx] = createPlayer(club.country, club.rep, club.div, p.pos, idx, idx < 11);
        club.roster[idx].age = randInt(17, 20);
      }
    });
    normalizeShirtNumbers(club.roster);
  }

  // Réinitialiser les 14 classements à 0 pour la nouvelle saison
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
