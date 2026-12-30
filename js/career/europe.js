// Gestion des Coupes d'Europe (Phase de Ligue 4 journées + Quarts, Demis, Finale)

export const EURO_COMPS = {
  UCL: {
    id: 'UCL',
    name: 'Ligue des Champions',
    short: 'LDC',
    icon: '🏆',
    winPrize: 1800000,
    trophyPrize: 8000000,
    repWin: 6,
  },
  UEL: {
    id: 'UEL',
    name: 'Ligue Europa',
    short: 'EL',
    icon: '🥈',
    winPrize: 950000,
    trophyPrize: 4200000,
    repWin: 4,
  },
  UECL: {
    id: 'UECL',
    name: 'Ligue Conférence',
    short: 'CONF',
    icon: '🥉',
    winPrize: 550000,
    trophyPrize: 2400000,
    repWin: 2.5,
  },
};

// Stages 1..4 = Phase de ligue (J1 à J4), 5 = Quarts, 6 = Demi-finale, 7 = FINALE
export const EURO_STAGE_NAMES = [
  '',
  'Phase de ligue · J1',
  'Phase de ligue · J2',
  'Phase de ligue · J3',
  'Phase de ligue · J4',
  'Quarts de finale',
  'Demi-finale',
  'FINALE',
];

export const EURO_TRIGGER_ROUNDS = [4, 8, 12, 16, 20, 24, 28];

function getSortedD1Ids(country) {
  const lg = country?.leagues?.[1];
  if (!lg) return [];
  if (Array.isArray(lg.table) && lg.table.length > 0) {
    return lg.table.map((r) => r.clubId).filter(Boolean);
  }
  return Array.isArray(lg.clubIds) ? [...lg.clubIds] : [];
}

function pickRandomOpponent(pool, excludeIds = []) {
  const ex = new Set(Array.isArray(excludeIds) ? excludeIds : [excludeIds]);
  const candidates = pool.filter((id) => id && !ex.has(id));
  if (candidates.length === 0) {
    const fallback = pool.filter((id) => id && id !== excludeIds[0]);
    return fallback.length ? fallback[Math.floor(Math.random() * fallback.length)] : null;
  }
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function initLeagueTable(ids) {
  return ids.map((clubId) => ({ clubId, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }));
}

function sortEuroTable(table) {
  return table.sort((a, b) => (b.pts - a.pts) || ((b.gf - b.ga) - (a.gf - a.ga)) || (b.gf - a.gf));
}

export function getTableZone(div, pos, totalTeams) {
  if (div === 1) {
    if (pos <= 2) return 'UCL';
    if (pos <= 4) return 'UEL';
    if (pos <= 6) return 'UECL';
    if (pos > totalTeams - 2) return 'REL';
    return '';
  }
  if (div === 2) {
    if (pos <= 2) return 'PROMO';
    return '';
  }
  return '';
}

export function buildEuropeanCups(career) {
  if (!career || !career.countries) {
    return { active: false, comps: { UCL: [], UEL: [], UECL: [] }, tables: {}, userComp: null };
  }

  const cids = Object.keys(career.countries);
  const used = new Set();
  const comps = { UCL: [], UEL: [], UECL: [] };
  const thirdPlaces = [];
  const fifthPlaces = [];
  const seventhPlaces = [];

  const takeUnique = (targetArr, clubId, maxLen) => {
    if (!clubId || used.has(clubId) || targetArr.length >= maxLen) return false;
    if (!career.clubs?.[clubId]) return false;
    used.add(clubId);
    targetArr.push(clubId);
    return true;
  };

  const rankedByCountry = {};
  cids.forEach((cid) => {
    const ids = getSortedD1Ids(career.countries[cid]);
    rankedByCountry[cid] = ids;
    takeUnique(comps.UCL, ids[0], 16);
    takeUnique(comps.UCL, ids[1], 16);
    if (ids[2]) thirdPlaces.push(ids[2]);
    if (ids[4]) fifthPlaces.push(ids[4]);
    if (ids[6]) seventhPlaces.push(ids[6]);
  });

  thirdPlaces.sort((a, b) => (career.clubs[b]?.rep || 0) - (career.clubs[a]?.rep || 0));
  thirdPlaces.forEach((id) => takeUnique(comps.UCL, id, 16));

  cids.forEach((cid) => {
    const ids = rankedByCountry[cid] || [];
    takeUnique(comps.UEL, ids[2], 16);
    takeUnique(comps.UEL, ids[3], 16);
  });
  fifthPlaces.sort((a, b) => (career.clubs[b]?.rep || 0) - (career.clubs[a]?.rep || 0));
  fifthPlaces.forEach((id) => takeUnique(comps.UEL, id, 16));

  cids.forEach((cid) => {
    const ids = rankedByCountry[cid] || [];
    takeUnique(comps.UECL, ids[4], 16);
    takeUnique(comps.UECL, ids[5], 16);
  });
  seventhPlaces.sort((a, b) => (career.clubs[b]?.rep || 0) - (career.clubs[a]?.rep || 0));
  seventhPlaces.forEach((id) => takeUnique(comps.UECL, id, 16));

  const allD1Sorted = Object.values(career.clubs || {})
    .filter((c) => c.div === 1)
    .sort((a, b) => (b.rep || 0) - (a.rep || 0))
    .map((c) => c.id);
  for (const key of ['UCL', 'UEL', 'UECL']) {
    for (const id of allD1Sorted) {
      if (comps[key].length >= 16) break;
      takeUnique(comps[key], id, 16);
    }
  }

  let userComp = null;
  for (const key of ['UCL', 'UEL', 'UECL']) {
    if (comps[key].includes(career.userClubId)) {
      userComp = key;
      break;
    }
  }

  const tables = {
    UCL: initLeagueTable(comps.UCL),
    UEL: initLeagueTable(comps.UEL),
    UECL: initLeagueTable(comps.UECL),
  };

  const userQualified = Boolean(userComp);
  const opp = userQualified ? pickRandomOpponent(comps[userComp], [career.userClubId]) : null;

  return {
    active: userQualified,
    season: career.season || 1,
    comps,
    tables,
    userComp,
    stage: userQualified ? 1 : 0,
    roundName: userQualified ? EURO_STAGE_NAMES[1] : '',
    opponentId: opp,
    playedOpps: opp ? [opp] : [],
    isHome: Math.random() < 0.5,
    triggerRounds: [...EURO_TRIGGER_ROUNDS],
    pendingMatch: false,
    eliminated: false,
    won: false,
    champions: { UCL: null, UEL: null, UECL: null },
  };
}

export function getEuroCompMeta(compId) {
  return EURO_COMPS[compId] || EURO_COMPS.UECL;
}

function simulateEuroLeagueRound(career, compKey, skipIds = []) {
  const euro = career?.europe;
  if (!euro?.tables?.[compKey]) return;
  const table = euro.tables[compKey];
  const skip = new Set(skipIds);
  const pool = table.map((r) => r.clubId).filter((id) => !skip.has(id)).sort(() => Math.random() - 0.5);
  for (let i = 0; i + 1 < pool.length; i += 2) {
    const aId = pool[i], bId = pool[i + 1];
    const ra = career.clubs?.[aId]?.rep || 72;
    const rb = career.clubs?.[bId]?.rep || 72;
    const diff = (ra - rb) * 0.04;
    const ga = Math.max(0, Math.round(1.25 + diff + (Math.random() - 0.45) * 2.1));
    const gb = Math.max(0, Math.round(1.10 - diff + (Math.random() - 0.45) * 2.1));
    const rowA = table.find((r) => r.clubId === aId);
    const rowB = table.find((r) => r.clubId === bId);
    if (!rowA || !rowB) continue;
    rowA.p += 1; rowB.p += 1;
    rowA.gf += ga; rowA.ga += gb;
    rowB.gf += gb; rowB.ga += ga;
    if (ga > gb) { rowA.w += 1; rowA.pts += 3; rowB.l += 1; }
    else if (ga < gb) { rowB.w += 1; rowB.pts += 3; rowA.l += 1; }
    else { rowA.d += 1; rowA.pts += 1; rowB.d += 1; rowB.pts += 1; }
  }
  sortEuroTable(table);
}

export function resolveEuroMatch(career, wonTie) {
  const euro = career?.europe;
  if (!euro || !euro.active || !euro.userComp) return { note: '', prize: 0 };
  const meta = getEuroCompMeta(euro.userComp);
  const userClub = career.clubs[career.userClubId];
  euro.pendingMatch = false;

  // Phase de Ligue (stages 1 à 4)
  if (euro.stage <= 4) {
    if (!euro.tables?.[euro.userComp]) {
      euro.tables = euro.tables || {};
      euro.tables[euro.userComp] = initLeagueTable(euro.comps?.[euro.userComp] || []);
    }
    const table = euro.tables[euro.userComp];
    const myRow = table.find((r) => r.clubId === career.userClubId);
    const oppRow = table.find((r) => r.clubId === euro.opponentId);
    if (myRow && oppRow) {
      myRow.p += 1; oppRow.p += 1;
      if (wonTie) {
        myRow.w += 1; myRow.pts += 3; myRow.gf += 2; myRow.ga += 1;
        oppRow.l += 1; oppRow.gf += 1; oppRow.ga += 2;
      } else {
        myRow.l += 1; myRow.gf += 1; myRow.ga += 2;
        oppRow.w += 1; oppRow.pts += 3; oppRow.gf += 2; oppRow.ga += 1;
      }
    }
    simulateEuroLeagueRound(career, euro.userComp, [career.userClubId, euro.opponentId]);
    sortEuroTable(table);

    const prize = wonTie ? Math.round(meta.winPrize * 0.65) : 0;
    if (prize && userClub) userClub.budget = Math.round(userClub.budget + prize);

    const myRank = table.findIndex((r) => r.clubId === career.userClubId) + 1;
    if (euro.stage < 4) {
      euro.stage += 1;
      euro.roundName = EURO_STAGE_NAMES[euro.stage];
      euro.playedOpps = Array.isArray(euro.playedOpps) ? euro.playedOpps : [];
      const nextOpp = pickRandomOpponent(euro.comps[euro.userComp] || [], [career.userClubId, ...euro.playedOpps]);
      euro.opponentId = nextOpp;
      if (nextOpp) euro.playedOpps.push(nextOpp);
      euro.isHome = !euro.isHome;
      const prizeTxt = prize ? ` (+${(prize / 1e6).toFixed(2)} M€)` : '';
      return { note: `${meta.icon} Phase de ligue (${myRank}e/16) · Prochain : ${euro.roundName}${prizeTxt}`, prize };
    }

    // Fin de la Phase de Ligue : Top 8 qualifié en Quarts
    if (myRank > 0 && myRank <= 8) {
      euro.stage = 5;
      euro.roundName = EURO_STAGE_NAMES[5];
      const top8 = table.slice(0, 8).map((r) => r.clubId);
      euro.opponentId = pickRandomOpponent(top8, [career.userClubId]);
      euro.isHome = Math.random() < 0.5;
      return { note: `${meta.icon} Qualifié en Quarts (${myRank}e de la Phase de ligue) !`, prize };
    }
    euro.eliminated = true;
    return { note: `${meta.icon} Éliminé en Phase de ligue (${myRank}e/16 · Top 8 requis).`, prize };
  }

  // Phase éliminatoire (stages 5 = Quarts, 6 = Demis, 7 = Finale)
  let note = '';
  let prize = 0;

  if (wonTie) {
    if (euro.stage >= 7) {
      euro.won = true;
      prize = meta.trophyPrize;
      if (userClub) userClub.budget = Math.round(userClub.budget + prize);
      euro.champions[euro.userComp] = career.userClubId;
      if (!Array.isArray(career.manager.trophies)) career.manager.trophies = [];
      career.manager.trophies.push(`${meta.name} (S${career.season})`);
      career.manager.rep = Math.min(99, Math.round(((career.manager.rep || 50) + meta.repWin) * 10) / 10);
      note = `${meta.icon} VAINQUEUR : ${meta.name} ! (+${(prize / 1e6).toFixed(2)} M€)`;
    } else {
      prize = meta.winPrize;
      if (userClub) userClub.budget = Math.round(userClub.budget + prize);
      euro.stage += 1;
      euro.roundName = EURO_STAGE_NAMES[euro.stage] || 'Tour suivant';
      euro.opponentId = pickRandomOpponent(euro.comps[euro.userComp] || [], [career.userClubId]);
      euro.isHome = Math.random() < 0.5;
      note = `${meta.icon} Qualifié en ${euro.roundName} (+${(prize / 1e6).toFixed(2)} M€)`;
    }
  } else {
    euro.eliminated = true;
    note = `${meta.icon} Éliminé en ${euro.roundName} de ${meta.name}.`;
  }

  return { note, prize };
}

export function finalizeOtherEuroChampions(career) {
  const euro = career?.europe;
  if (!euro || !euro.comps) return;
  euro.champions = euro.champions || { UCL: null, UEL: null, UECL: null };
  for (const key of ['UCL', 'UEL', 'UECL']) {
    if (euro.champions[key]) continue;
    const pool = (euro.comps[key] || []).filter((id) => id !== career.userClubId && career.clubs?.[id]);
    if (pool.length === 0) continue;
    const sorted = [...pool].sort((a, b) => (career.clubs[b]?.rep || 0) - (career.clubs[a]?.rep || 0));
    const topSlice = sorted.slice(0, Math.min(4, sorted.length));
    euro.champions[key] = topSlice[Math.floor(Math.random() * topSlice.length)];
  }
}
