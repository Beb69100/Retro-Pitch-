// Gestion des Coupes d'Europe (Phase de Ligue 4 journées + Arbre éliminatoire Quarts, Demis, Finale)

export const EURO_COMPS = {
  UCL: {
    id: 'UCL',
    name: 'Ligue des Champions',
    short: 'LDC',
    icon: '🏆',
    entryPrize: 12000000,
    winPrize: 1500000,
    qfPrize: 6000000,
    sfPrize: 8000000,
    finalPrize: 10000000,
    trophyPrize: 6000000,
    repWin: 5,
  },
  UEL: {
    id: 'UEL',
    name: 'Ligue Europa',
    short: 'EL',
    icon: '🥈',
    entryPrize: 4000000,
    winPrize: 600000,
    qfPrize: 2200000,
    sfPrize: 3000000,
    finalPrize: 4000000,
    trophyPrize: 3000000,
    repWin: 3.5,
  },
  UECL: {
    id: 'UECL',
    name: 'Ligue Conférence',
    short: 'CONF',
    icon: '🥉',
    entryPrize: 2000000,
    winPrize: 350000,
    qfPrize: 1100000,
    sfPrize: 1500000,
    finalPrize: 2000000,
    trophyPrize: 1600000,
    repWin: 2.0,
  },
};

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

function simKnockoutTie(career, aId, bId) {
  const ra = career.clubs?.[aId]?.rep || 72;
  const rb = career.clubs?.[bId]?.rep || 72;
  const diff = (ra - rb) * 0.04;
  let ga = Math.max(0, Math.round(1.3 + diff + (Math.random() - 0.45) * 2.2));
  let gb = Math.max(0, Math.round(1.1 - diff + (Math.random() - 0.45) * 2.2));
  let winnerId = ga > gb ? aId : (gb > ga ? bId : (Math.random() < 0.5 ? aId : bId));
  const pen = ga === gb;
  return { aId, bId, ga, gb, pen, winnerId };
}

function buildBracketFromTop8(top8) {
  const ids = top8.slice(0, 8);
  const qf = [
    { aId: ids[0], bId: ids[7], ga: null, gb: null, pen: false, winnerId: null },
    { aId: ids[3], bId: ids[4], ga: null, gb: null, pen: false, winnerId: null },
    { aId: ids[1], bId: ids[6], ga: null, gb: null, pen: false, winnerId: null },
    { aId: ids[2], bId: ids[5], ga: null, gb: null, pen: false, winnerId: null },
  ];
  return { qf, sf: [], final: null };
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
    return { active: false, comps: { UCL: [], UEL: [], UECL: [] }, tables: {}, brackets: {}, userComp: null };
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
    brackets: { UCL: null, UEL: null, UECL: null },
    userComp,
    stage: userQualified ? 1 : 0,
    roundName: userQualified ? EURO_STAGE_NAMES[1] : '',
    userLastStage: userQualified ? 'Phase de ligue' : '',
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

function resolveBracketRound(career, bracket, stage, userId, wonTie) {
  if (!bracket) return null;
  if (stage === 5) {
    // Quarts de finale
    bracket.qf = bracket.qf.map((tie) => {
      if (tie.winnerId) return tie;
      if (tie.aId === userId || tie.bId === userId) {
        const isA = tie.aId === userId;
        return {
          ...tie,
          ga: isA ? (wonTie ? 2 : 1) : (wonTie ? 1 : 2),
          gb: isA ? (wonTie ? 1 : 2) : (wonTie ? 2 : 1),
          winnerId: wonTie ? userId : (isA ? tie.bId : tie.aId),
        };
      }
      return simKnockoutTie(career, tie.aId, tie.bId);
    });
    bracket.sf = [
      { aId: bracket.qf[0].winnerId, bId: bracket.qf[1].winnerId, ga: null, gb: null, pen: false, winnerId: null },
      { aId: bracket.qf[2].winnerId, bId: bracket.qf[3].winnerId, ga: null, gb: null, pen: false, winnerId: null },
    ];
    const mySf = bracket.sf.find((t) => t.aId === userId || t.bId === userId);
    return mySf ? (mySf.aId === userId ? mySf.bId : mySf.aId) : null;
  }

  if (stage === 6) {
    // Demi-finales
    bracket.sf = bracket.sf.map((tie) => {
      if (tie.winnerId) return tie;
      if (tie.aId === userId || tie.bId === userId) {
        const isA = tie.aId === userId;
        return {
          ...tie,
          ga: isA ? (wonTie ? 2 : 1) : (wonTie ? 1 : 2),
          gb: isA ? (wonTie ? 1 : 2) : (wonTie ? 2 : 1),
          winnerId: wonTie ? userId : (isA ? tie.bId : tie.aId),
        };
      }
      return simKnockoutTie(career, tie.aId, tie.bId);
    });
    bracket.final = {
      aId: bracket.sf[0].winnerId, bId: bracket.sf[1].winnerId,
      ga: null, gb: null, pen: false, winnerId: null,
    };
    const f = bracket.final;
    return (f.aId === userId || f.bId === userId) ? (f.aId === userId ? f.bId : f.aId) : null;
  }

  if (stage === 7 && bracket.final && !bracket.final.winnerId) {
    const f = bracket.final;
    if (f.aId === userId || f.bId === userId) {
      const isA = f.aId === userId;
      bracket.final = {
        ...f,
        ga: isA ? (wonTie ? 2 : 1) : (wonTie ? 1 : 2),
        gb: isA ? (wonTie ? 1 : 2) : (wonTie ? 2 : 1),
        winnerId: wonTie ? userId : (isA ? f.bId : f.aId),
      };
    } else {
      bracket.final = simKnockoutTie(career, f.aId, f.bId);
    }
  }
  return null;
}

export function resolveEuroMatch(career, wonTie) {
  const euro = career?.europe;
  if (!euro || !euro.active || !euro.userComp) return { note: '', prize: 0 };
  const meta = getEuroCompMeta(euro.userComp);
  const userClub = career.clubs[career.userClubId];
  euro.pendingMatch = false;
  euro.brackets = euro.brackets || { UCL: null, UEL: null, UECL: null };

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
    for (const k of ['UCL', 'UEL', 'UECL']) {
      if (k !== euro.userComp) simulateEuroLeagueRound(career, k, []);
    }
    sortEuroTable(table);

    let entryBonus = 0;
    if (!euro.entryPaid && meta.entryPrize) {
      euro.entryPaid = true;
      entryBonus = Math.round(meta.entryPrize * 0.80);
    }
    const winBonus = wonTie ? meta.winPrize : 0;
    const balanceBonus = (euro.stage === 4 && meta.entryPrize) ? Math.round(meta.entryPrize * 0.20) : 0;
    const prize = entryBonus + winBonus + balanceBonus;
    if (prize && userClub) userClub.budget = Math.round(userClub.budget + prize);

    const myRank = table.findIndex((r) => r.clubId === career.userClubId) + 1;
    euro.userLastStage = `Phase de ligue (${myRank}e/16)`;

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

    // Fin de la Phase de Ligue : construction de l'arbre éliminatoire (Top 8)
    const top8 = table.slice(0, 8).map((r) => r.clubId);
    const br = buildBracketFromTop8(top8);
    euro.brackets[euro.userComp] = br;

    if (myRank > 0 && myRank <= 8) {
      euro.stage = 5;
      euro.roundName = EURO_STAGE_NAMES[5];
      euro.userLastStage = 'Quarts de finale';
      const myQf = br.qf.find((t) => t.aId === career.userClubId || t.bId === career.userClubId);
      euro.opponentId = myQf ? (myQf.aId === career.userClubId ? myQf.bId : myQf.aId) : pickRandomOpponent(top8, [career.userClubId]);
      euro.isHome = Math.random() < 0.5;
      const prizeTxt = prize ? ` (+${(prize / 1e6).toFixed(2)} M€)` : '';
      return { note: `${meta.icon} Qualifié en Quarts (${myRank}e de la Phase de ligue) !${prizeTxt}`, prize };
    }
    euro.eliminated = true;
    return { note: `${meta.icon} Éliminé en Phase de ligue (${myRank}e/16 · Top 8 requis).`, prize };
  }

  // Phase éliminatoire (stages 5 = Quarts, 6 = Demis, 7 = Finale)
  let note = '';
  let prize = 0;
  const br = euro.brackets[euro.userComp];
  const nextOppFromBracket = resolveBracketRound(career, br, euro.stage, career.userClubId, wonTie);

  if (wonTie) {
    if (euro.stage >= 7) {
      euro.won = true;
      euro.userLastStage = 'Vainqueur';
      prize = (meta.finalPrize || meta.winPrize) + (meta.trophyPrize || 0);
      if (userClub) userClub.budget = Math.round(userClub.budget + prize);
      euro.champions[euro.userComp] = career.userClubId;
      if (!Array.isArray(career.manager.trophies)) career.manager.trophies = [];
      career.manager.trophies.push(`${meta.name} (S${career.season})`);
      career.manager.rep = Math.min(99, Math.round(((career.manager.rep || 50) + meta.repWin) * 10) / 10);
      note = `${meta.icon} VAINQUEUR : ${meta.name} ! (+${(prize / 1e6).toFixed(2)} M€)`;
    } else {
      prize = euro.stage === 5 ? (meta.qfPrize || meta.winPrize) : (meta.sfPrize || meta.winPrize);
      if (userClub) userClub.budget = Math.round(userClub.budget + prize);
      euro.stage += 1;
      euro.roundName = EURO_STAGE_NAMES[euro.stage] || 'Tour suivant';
      euro.userLastStage = euro.roundName;
      euro.opponentId = nextOppFromBracket || pickRandomOpponent(euro.comps[euro.userComp] || [], [career.userClubId]);
      euro.isHome = Math.random() < 0.5;
      note = `${meta.icon} Qualifié en ${euro.roundName} (+${(prize / 1e6).toFixed(2)} M€)`;
    }
  } else {
    euro.eliminated = true;
    euro.userLastStage = euro.roundName || 'Phase éliminatoire';
    note = `${meta.icon} Éliminé en ${euro.roundName} de ${meta.name}.`;
  }

  return { note, prize };
}

export function finalizeOtherEuroChampions(career) {
  const euro = career?.europe;
  if (!euro || !euro.comps) return;
  euro.champions = euro.champions || { UCL: null, UEL: null, UECL: null };
  euro.brackets = euro.brackets || { UCL: null, UEL: null, UECL: null };

  for (const key of ['UCL', 'UEL', 'UECL']) {
    // Complète l'arbre si besoin pour que les 3 coupes aient un tableau complet
    const table = euro.tables?.[key];
    if (!euro.brackets[key] && Array.isArray(table) && table.length >= 8) {
      sortEuroTable(table);
      euro.brackets[key] = buildBracketFromTop8(table.slice(0, 8).map((r) => r.clubId));
    }
    const br = euro.brackets[key];
    if (br) {
      if (br.qf.some((t) => !t.winnerId)) resolveBracketRound(career, br, 5, null, false);
      if (br.sf.length === 2 && br.sf.some((t) => !t.winnerId)) resolveBracketRound(career, br, 6, null, false);
      if (br.final && !br.final.winnerId) resolveBracketRound(career, br, 7, null, false);
      if (br.final?.winnerId && !euro.champions[key]) {
        euro.champions[key] = br.final.winnerId;
      }
    }
    if (euro.champions[key]) continue;
    const pool = (euro.comps[key] || []).filter((id) => id !== career.userClubId && career.clubs?.[id]);
    if (pool.length === 0) continue;
    const sorted = [...pool].sort((a, b) => (career.clubs[b]?.rep || 0) - (career.clubs[a]?.rep || 0));
    const topSlice = sorted.slice(0, Math.min(4, sorted.length));
    euro.champions[key] = topSlice[Math.floor(Math.random() * topSlice.length)];
  }
}
