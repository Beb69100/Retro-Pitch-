// Gestion de l'intersaison (vacances), promotions/relégations, jeunes, offres & stats globales
import { COUNTRIES, COUNTRY_ORDER, NAME_POOLS } from '../data/countries.js';
import { rollWeather, sortTable, computeTeamOvr } from './generator.js';
import { buildEuropeanCups, finalizeOtherEuroChampions, getEuroCompMeta } from './europe.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const CUP_STAGE_1 = '16es de finale';
const CUP_TRIGGER_ROUNDS = [6, 12, 18, 24, 30];

export function isSeasonOver(career) {
  if (!career || career.phase !== 'SEASON') return false;
  const total = career.roundFixtures?.length || 0;
  return total > 0 && (career.roundIdx || 0) >= total;
}

export function findClubLocation(career, clubId) {
  for (const cid of Object.keys(career?.countries || {})) {
    for (const div of [1, 2]) {
      const lg = career.countries[cid]?.leagues?.[div];
      if (lg?.clubIds?.includes(clubId)) return { countryId: cid, div };
    }
  }
  return { countryId: career.countryId, div: career.div };
}

export function buildSeasonFixtures(clubIds, countryId) {
  const list = [...clubIds];
  if (list.length % 2 === 1) list.push(null);
  const n = list.length;
  const halfRounds = n - 1;
  const firstLeg = [];

  for (let r = 0; r < halfRounds; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a && b) pairs.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    firstLeg.push(pairs);
    const fixed = list[0];
    const rest = list.slice(1);
    rest.unshift(rest.pop());
    list.splice(0, list.length, fixed, ...rest);
  }

  const allPairs = [
    ...firstLeg,
    ...firstLeg.map((pairs) => pairs.map(([h, a]) => [a, h])),
  ];
  const total = allPairs.length;
  return allPairs.map((pairs, idx) => ({
    round: idx + 1,
    weather: rollWeather(countryId, idx, total),
    pairs,
  }));
}

function calcPlayerValue(ovr) {
  return Math.max(80000, Math.round((Math.pow(1.13, ovr - 45) * 40000) / 10000) * 10000);
}

function calcPlayerWage(val) {
  return Math.max(1200, Math.round((val * 0.0038) / 100) * 100);
}

function makeYouthPlayer(countryId, baseOvr, forcedPos = null) {
  const positions = ['GK', 'DC', 'DG', 'DD', 'MDC', 'MC', 'MOC', 'AG', 'AD', 'BU'];
  const pos = forcedPos || pick(positions);
  const pool = NAME_POOLS[countryId] || NAME_POOLS.FRA || { first: ['Leo', 'Lucas', 'Alex'], last: ['Martin', 'Silva', 'Rossi'] };
  const age = randInt(17, 19);
  const ovr = clamp(baseOvr + randInt(-3, 3), 50, 76);
  const pot = clamp(ovr + randInt(7, 18), ovr + 4, 92);
  const isGk = pos === 'GK';
  const st = [
    isGk ? 46 : clamp(ovr + randInt(-3, 6), 44, 88),
    isGk ? 26 : clamp(ovr + randInt(-8, 6), 36, 86),
    isGk ? 56 : clamp(ovr + randInt(-4, 5), 44, 86),
    isGk ? 30 : clamp(ovr + randInt(-12, 6), 32, 86),
    isGk ? ovr : 20,
  ];
  const val = calcPlayerValue(ovr);
  return {
    id: `y_${Date.now()}_${Math.floor(Math.random() * 999999)}`,
    n: `${pick(pool.first)} ${pick(pool.last)}`,
    num: randInt(25, 49),
    pos,
    age,
    ret: randInt(34, 39),
    ovr,
    pot,
    st,
    val,
    sal: calcPlayerWage(val),
    con: 3,
    fit: 100,
    mor: 82,
    inj: 0,
    yc: 0,
    sus: 0,
    known: true,
    sc: 100,
    gs: [0, 0, 0, 0, 0, 0, 0],
    youth: true,
  };
}

function initFreshTable(clubIds) {
  return clubIds.map((clubId) => ({ clubId, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }));
}

function returnAllLoans(career) {
  const clubs = Object.values(career.clubs || {});
  for (const club of clubs) {
    for (let i = club.roster.length - 1; i >= 0; i--) {
      const p = club.roster[i];
      if (p.onLoanFrom && career.clubs[p.onLoanFrom]) {
        const homeClub = career.clubs[p.onLoanFrom];
        delete p.onLoanFrom;
        homeClub.roster.push(p);
        club.roster.splice(i, 1);
      }
    }
  }
}

function recalcAllWages(career) {
  for (const club of Object.values(career.clubs || {})) {
    club.weeklyWageTotal = club.roster.reduce((s, p) => s + (p.sal || 0), 0);
  }
}

function initNationalCupForSeason(career) {
  const c = career.countries?.[career.countryId];
  if (!c) return { active: false, roundName: '', opponentId: null, isHome: true, eliminated: false, won: false, stage: 0 };
  const pool = [...c.leagues[1].clubIds, ...c.leagues[2].clubIds].filter((id) => id !== career.userClubId);
  const opp = pick(pool);
  return {
    active: true,
    stage: 1,
    roundName: CUP_STAGE_1,
    opponentId: opp,
    isHome: Math.random() < 0.5,
    triggerRounds: [...CUP_TRIGGER_ROUNDS],
    pendingMatch: false,
    eliminated: false,
    won: false,
  };
}

function getLeaguePrizeMoney(div, rank) {
  if (div === 1) {
    if (rank === 1) return 6500000;
    if (rank === 2) return 4500000;
    if (rank <= 4) return 3200000;
    if (rank <= 6) return 2200000;
    if (rank <= 10) return 1400000;
    return 900000;
  }
  if (rank === 1) return 2600000;
  if (rank === 2) return 1900000;
  if (rank <= 6) return 1000000;
  return 550000;
}

export function generateJobOffers(career) {
  const rep = career.manager?.rep || 50;
  const currentId = career.userClubId;
  const all = Object.values(career.clubs || {}).filter((c) => c.id !== currentId);
  const suitable = all.filter((c) => (c.rep || 55) <= rep + 12 && (c.rep || 55) >= Math.max(30, rep - 22));
  const pool = suitable.length >= 3 ? suitable : all;
  const offers = [];
  const picked = new Set();

  // 1) Un club étranger si disponible
  const foreign = pool.filter((c) => findClubLocation(career, c.id).countryId !== career.countryId);
  if (foreign.length > 0) {
    const fClub = foreign.sort((a, b) => Math.abs((b.rep || 50) - rep) - Math.abs((a.rep || 50) - rep))[Math.floor(Math.random() * Math.min(4, foreign.length))];
    if (fClub) {
      picked.add(fClub.id);
      const loc = findClubLocation(career, fClub.id);
      offers.push({
        clubId: fClub.id,
        name: fClub.name,
        short: fClub.short,
        countryId: loc.countryId,
        div: loc.div,
        rep: fClub.rep || 55,
        budget: fClub.budget || 1000000,
        ovr: computeTeamOvr(fClub),
        shirt: fClub.homeKit?.shirt || '#1d4ed8',
        num: fClub.homeKit?.num || '#ffffff',
      });
    }
  }

  // 2) Compléter jusqu'à 3 offres variées
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  for (const c of shuffled) {
    if (offers.length >= 3) break;
    if (picked.has(c.id)) continue;
    picked.add(c.id);
    const loc = findClubLocation(career, c.id);
    offers.push({
      clubId: c.id,
      name: c.name,
      short: c.short,
      countryId: loc.countryId,
      div: loc.div,
      rep: c.rep || 55,
      budget: c.budget || 1000000,
      ovr: computeTeamOvr(c),
      shirt: c.homeKit?.shirt || '#1d4ed8',
      num: c.homeKit?.num || '#ffffff',
    });
  }
  return offers;
}

export function prepareOffseason(career) {
  if (!career) return null;
  if (career.phase === 'OFFSEASON' && career.offseasonSummary) return career.offseasonSummary;

  const userClub = career.clubs[career.userClubId];
  const userLg = career.countries[career.countryId]?.leagues?.[career.div];
  if (!userClub || !userLg) return null;

  sortTable(userLg.table);
  const rankIdx = userLg.table.findIndex((r) => r.clubId === userClub.id);
  const finalRank = rankIdx >= 0 ? rankIdx + 1 : userLg.table.length;
  const userRow = rankIdx >= 0 ? userLg.table[rankIdx] : { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 };

  // Finaliser les Coupes d'Europe de la saison achevée
  finalizeOtherEuroChampions(career);
  const endedEuroChamps = {};
  if (career.europe?.champions) {
    for (const k of ['UCL', 'UEL', 'UECL']) {
      const cid = career.europe.champions[k];
      if (cid && career.clubs[cid]) endedEuroChamps[k] = career.clubs[cid].name;
    }
  }

  // Titre de champion pour le joueur si 1er
  const prevDiv = career.div;
  if (finalRank === 1) {
    if (!Array.isArray(career.manager.trophies)) career.manager.trophies = [];
    career.manager.trophies.push(`${userLg.name} (S${career.season})`);
    career.manager.rep = Math.min(99, Math.round(((career.manager.rep || 50) + (prevDiv === 1 ? 6 : 3)) * 10) / 10);
  }

  // Prime de classement
  const prizeMoney = getLeaguePrizeMoney(prevDiv, finalRank);
  userClub.budget = Math.round((userClub.budget || 0) + prizeMoney);

  // Qualifier les clubs pour les Coupes d'Europe de la saison SUIVANTE (sur les classements D1 finaux)
  const europeNext = buildEuropeanCups(career);
  europeNext.season = (career.season || 1) + 1;

  // Archiver les champions nationaux + effectuer montées / descentes partout
  const leagueChampions = {};
  let userMoved = '';
  for (const cid of Object.keys(career.countries)) {
    const cObj = career.countries[cid];
    const d1 = cObj.leagues[1];
    const d2 = cObj.leagues[2];
    sortTable(d1.table);
    sortTable(d2.table);

    if (d1.table[0]?.clubId && career.clubs[d1.table[0].clubId]) {
      leagueChampions[cid] = career.clubs[d1.table[0].clubId].name;
    }

    if (d1.clubIds.length >= 4 && d2.clubIds.length >= 4) {
      const relegatedIds = d1.table.slice(-2).map((r) => r.clubId);
      const promotedIds = d2.table.slice(0, 2).map((r) => r.clubId);

      d1.clubIds = [...d1.clubIds.filter((id) => !relegatedIds.includes(id)), ...promotedIds];
      d2.clubIds = [...d2.clubIds.filter((id) => !promotedIds.includes(id)), ...relegatedIds];

      relegatedIds.forEach((id) => {
        if (career.clubs[id]) career.clubs[id].div = 2;
        if (id === userClub.id) { career.div = 2; userMoved = 'RELEGATED'; }
      });
      promotedIds.forEach((id) => {
        if (career.clubs[id]) career.clubs[id].div = 1;
        if (id === userClub.id) { career.div = 1; userMoved = 'PROMOTED'; }
      });
    }

    d1.table = initFreshTable(d1.clubIds);
    d2.table = initFreshTable(d2.clubIds);
  }

  // Retour des joueurs prêtés
  returnAllLoans(career);

  // Vieillissement, évolution, retraites & jeunes
  const retiredNames = [];
  const youthPromoted = [];
  const progressedNames = [];
  const expiringContracts = [];
  const userLoc = findClubLocation(career, userClub.id);

  for (const club of Object.values(career.clubs)) {
    const isUser = club.id === userClub.id;
    const nextRoster = [];
    for (const p of club.roster) {
      p.age = (p.age || 24) + 1;
      p.gs = [0, 0, 0, 0, 0, 0, 0];
      p.fit = 100;
      p.inj = 0;
      p.sus = 0;
      p.yc = 0;
      if (!p.onLoanFrom && typeof p.con === 'number' && p.con > 0) {
        p.con -= 1;
      }

      // Évolution
      const oldOvr = p.ovr;
      if (p.age <= 22 && p.ovr < (p.pot || p.ovr)) {
        const gain = Math.random() < 0.35 ? 2 : 1;
        p.ovr = Math.min(p.pot || 90, p.ovr + gain);
      } else if (p.age <= 26 && p.ovr < (p.pot || p.ovr) && Math.random() < 0.55) {
        p.ovr += 1;
      } else if (p.age >= 31 && Math.random() < 0.55) {
        p.ovr = Math.max(48, p.ovr - 1);
      }
      if (p.ovr !== oldOvr && Array.isArray(p.st)) {
        const d = p.ovr - oldOvr;
        if (p.pos === 'GK') p.st[4] = clamp(p.st[4] + d, 42, 98);
        else {
          for (let k = 0; k < 4; k++) p.st[k] = clamp(p.st[k] + d, 32, 97);
        }
        if (isUser && d > 0 && progressedNames.length < 5) {
          progressedNames.push(`${p.n} (+${d} → ${p.ovr})`);
        }
      }

      p.val = calcPlayerValue(p.ovr);
      p.sal = calcPlayerWage(p.val);

      if (p.age >= (p.ret || 36) && nextRoster.length + 1 >= 14) {
        if (isUser) retiredNames.push(p.n);
        continue;
      }
      if (isUser && !p.onLoanFrom && (p.con ?? 0) <= 1) {
        expiringContracts.push(`${p.n} (${p.con === 0 ? 'expiré' : '1 an'})`);
      }
      nextRoster.push(p);
    }
    club.roster = nextRoster;

    // Jeunes du centre de formation pour le club utilisateur
    if (isUser) {
      const yLvl = club.infra?.youth || 1;
      const intakeCount = yLvl >= 4 ? 3 : 2;
      const baseOvr = (club.div === 1 ? 61 : 56) + yLvl * 2;
      for (let i = 0; i < intakeCount; i++) {
        const yp = makeYouthPlayer(userLoc.countryId, baseOvr);
        club.roster.push(yp);
        youthPromoted.push(`${yp.n} (${yp.pos}, ${yp.ovr}, pot. ${yp.pot})`);
      }
    }

    // Garantir minimum 16 joueurs et 1 gardien
    const loc = findClubLocation(career, club.id);
    if (!club.roster.some((p) => p.pos === 'GK')) {
      club.roster.push(makeYouthPlayer(loc.countryId, club.div === 1 ? 62 : 57, 'GK'));
    }
    while (club.roster.length < 16) {
      club.roster.push(makeYouthPlayer(loc.countryId, club.div === 1 ? 60 : 55));
    }
  }
  recalcAllWages(career);

  // Archiver la saison dans le palmarès global
  if (!Array.isArray(career.seasonArchive)) career.seasonArchive = [];
  career.seasonArchive.unshift({
    season: career.season,
    clubName: userClub.name,
    leagueName: userLg.name,
    div: prevDiv,
    rank: finalRank,
    pts: userRow.pts,
    w: userRow.w,
    d: userRow.d,
    l: userRow.l,
    gf: userRow.gf,
    ga: userRow.ga,
    moved: userMoved,
    prizeMoney,
    leagueChampions,
    euroChampions: endedEuroChamps,
  });
  if (career.seasonArchive.length > 20) career.seasonArchive.pop();

  // Vieillir le coach
  career.manager.age = (career.manager.age || 38) + 1;
  const managerRetired = career.manager.age >= (career.manager.retireAge || 70);

  // Offres de clubs + qualification européenne à venir
  const jobOffers = generateJobOffers(career);
  career.europe = europeNext;

  const userEuroNext = europeNext.userComp ? getEuroCompMeta(europeNext.userComp) : null;
  const summary = {
    season: career.season,
    clubName: userClub.name,
    leagueName: userLg.name,
    div: prevDiv,
    newDiv: career.div,
    rank: finalRank,
    pts: userRow.pts,
    w: userRow.w,
    d: userRow.d,
    l: userRow.l,
    prizeMoney,
    userMoved,
    euroNextName: userEuroNext ? `${userEuroNext.icon} ${userEuroNext.name}` : null,
    euroChampions: endedEuroChamps,
    retiredNames,
    youthPromoted,
    progressedNames,
    expiringContracts,
    jobOffers,
    managerRetired,
  };

  career.phase = 'OFFSEASON';
  career.offseasonSummary = summary;
  return summary;
}

export function startNextSeason(career, chosenClubId = null) {
  if (!career) return null;

  // Changement de club si le coach accepte une offre
  if (chosenClubId && chosenClubId !== career.userClubId && career.clubs[chosenClubId]) {
    const loc = findClubLocation(career, chosenClubId);
    career.userClubId = chosenClubId;
    career.countryId = loc.countryId;
    career.div = loc.div;
  }

  const targetLg = career.countries[career.countryId]?.leagues?.[career.div];
  if (!targetLg) return null;

  career.season = (career.season || 1) + 1;
  career.phase = 'SEASON';
  career.roundIdx = 0;
  career.roundFixtures = buildSeasonFixtures(targetLg.clubIds, career.countryId);
  career.totalRounds = career.roundFixtures.length;
  career.pendingBreak = false;
  career.scoutsUsedThisWeek = 0;
  career.offseasonSummary = null;
  career.lastMatchReport = null;

  // Re-synchroniser la Coupe d'Europe avec le club actif du coach
  if (career.europe?.comps) {
    let matchedComp = null;
    for (const k of ['UCL', 'UEL', 'UECL']) {
      if ((career.europe.comps[k] || []).includes(career.userClubId)) {
        matchedComp = k;
        break;
      }
    }
    career.europe.userComp = matchedComp;
    career.europe.active = Boolean(matchedComp);
    career.europe.stage = matchedComp ? 1 : 0;
    career.europe.roundName = matchedComp ? '8es de finale' : '';
    career.europe.pendingMatch = false;
    career.europe.eliminated = false;
    career.europe.won = false;
    if (matchedComp) {
      const pool = (career.europe.comps[matchedComp] || []).filter((id) => id !== career.userClubId);
      career.europe.opponentId = pick(pool) || null;
      career.europe.isHome = Math.random() < 0.5;
    } else {
      career.europe.opponentId = null;
    }
  } else {
    career.europe = buildEuropeanCups(career);
  }

  career.cup = initNationalCupForSeason(career);
  return career;
}

export function getGlobalStats(career) {
  if (!career) return null;
  const archive = Array.isArray(career.seasonArchive) ? career.seasonArchive : [];
  const totalW = archive.reduce((s, a) => s + (a.w || 0), 0);
  const totalD = archive.reduce((s, a) => s + (a.d || 0), 0);
  const totalL = archive.reduce((s, a) => s + (a.l || 0), 0);
  const totalGF = archive.reduce((s, a) => s + (a.gf || 0), 0);

  // Top joueurs mondiaux (par OVR)
  const topPlayers = [];
  for (const club of Object.values(career.clubs || {})) {
    for (const p of club.roster || []) {
      topPlayers.push({ name: p.n, ovr: p.ovr, pos: p.pos, age: p.age, club: club.name, isMine: club.id === career.userClubId });
    }
  }
  topPlayers.sort((a, b) => b.ovr - a.ovr);
  const topScorers = [];
  for (const club of Object.values(career.clubs || {})) {
    for (const p of club.roster || []) {
      const goals = Array.isArray(p.gs) ? (p.gs[1] || 0) : 0;
      if (goals > 0) {
        topScorers.push({ name: p.n, goals, apps: p.gs[0] || 0, club: club.name, isMine: club.id === career.userClubId });
      }
    }
  }
  topScorers.sort((a, b) => b.goals - a.goals || a.apps - b.apps);

  const leaguesSnapshot = COUNTRY_ORDER.filter((cid) => career.countries?.[cid]).map((cid) => {
    const d1 = career.countries[cid].leagues[1];
    sortTable(d1.table);
    const leaderId = d1.table[0]?.clubId;
    const leader = leaderId ? career.clubs[leaderId] : null;
    return {
      cid,
      flag: COUNTRIES[cid]?.flag || '',
      name: d1.name,
      leaderName: leader?.name || '—',
      leaderPts: d1.table[0]?.pts || 0,
    };
  });

  return {
    seasonsPlayed: archive.length,
    totalW,
    totalD,
    totalL,
    totalGF,
    trophies: career.manager?.trophies || [],
    archive,
    topPlayers: topPlayers.slice(0, 10),
    topScorers: topScorers.slice(0, 10),
    leaguesSnapshot,
  };
}
