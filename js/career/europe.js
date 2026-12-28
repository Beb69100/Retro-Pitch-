// Gestion des Coupes d'Europe (Ligue des Champions, Europa, Conférence)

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

export const EURO_STAGE_NAMES = ['', '8es de finale', 'Quarts de finale', 'Demi-finale', 'FINALE'];
export const EURO_TRIGGER_ROUNDS = [4, 10, 19, 27];

function getSortedD1Ids(country) {
  const lg = country?.leagues?.[1];
  if (!lg) return [];
  if (Array.isArray(lg.table) && lg.table.length > 0) {
    return lg.table.map((r) => r.clubId).filter(Boolean);
  }
  return Array.isArray(lg.clubIds) ? [...lg.clubIds] : [];
}

function pickRandomOpponent(pool, excludeId) {
  const candidates = pool.filter((id) => id && id !== excludeId);
  if (candidates.length === 0) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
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
    return { active: false, comps: { UCL: [], UEL: [], UECL: [] }, userComp: null };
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

  // Top 2 de chaque D1 en LDC + collecte des 3es / 5es / 7es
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

  // Compléter la LDC à 16 équipes avec les meilleurs 3es (par réputation)
  thirdPlaces.sort((a, b) => (career.clubs[b]?.rep || 0) - (career.clubs[a]?.rep || 0));
  thirdPlaces.forEach((id) => takeUnique(comps.UCL, id, 16));

  // Ligue Europa : places 3 et 4 restantes, puis meilleurs 5es
  cids.forEach((cid) => {
    const ids = rankedByCountry[cid] || [];
    takeUnique(comps.UEL, ids[2], 16);
    takeUnique(comps.UEL, ids[3], 16);
  });
  fifthPlaces.sort((a, b) => (career.clubs[b]?.rep || 0) - (career.clubs[a]?.rep || 0));
  fifthPlaces.forEach((id) => takeUnique(comps.UEL, id, 16));

  // Ligue Conférence : places 5 et 6 restantes, puis meilleurs 7es
  cids.forEach((cid) => {
    const ids = rankedByCountry[cid] || [];
    takeUnique(comps.UECL, ids[4], 16);
    takeUnique(comps.UECL, ids[5], 16);
  });
  seventhPlaces.sort((a, b) => (career.clubs[b]?.rep || 0) - (career.clubs[a]?.rep || 0));
  seventhPlaces.forEach((id) => takeUnique(comps.UECL, id, 16));

  // Filet de sécurité : compléter chaque coupe à 16 clubs si nécessaire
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

  const userQualified = Boolean(userComp);
  const opp = userQualified ? pickRandomOpponent(comps[userComp], career.userClubId) : null;

  return {
    active: userQualified,
    season: career.season || 1,
    comps,
    userComp,
    stage: userQualified ? 1 : 0,
    roundName: userQualified ? EURO_STAGE_NAMES[1] : '',
    opponentId: opp,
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

export function resolveEuroMatch(career, wonTie) {
  const euro = career?.europe;
  if (!euro || !euro.active || !euro.userComp) return { note: '', prize: 0 };
  const meta = getEuroCompMeta(euro.userComp);
  const userClub = career.clubs[career.userClubId];
  euro.pendingMatch = false;

  let note = '';
  let prize = 0;

  if (wonTie) {
    if (euro.stage >= 4) {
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
      euro.opponentId = pickRandomOpponent(euro.comps[euro.userComp] || [], career.userClubId);
      euro.isHome = Math.random() < 0.5;
      note = `${meta.icon} Qualifié en ${euro.roundName} (+${(prize / 1e6).toFixed(2)} M€)`;
    }
  } else {
    euro.eliminated = true;
    note = `${meta.icon} Éliminé de ${meta.name}.`;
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
