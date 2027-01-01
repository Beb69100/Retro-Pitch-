// Gestion de l'intersaison, promotions/relégations, historiques joueurs/club/coach, offres réalistes & stats
import { COUNTRIES, COUNTRY_ORDER, NAME_POOLS } from '../data/countries.js';
import {
  rollWeather,
  sortTable,
  computeTeamOvr,
  calcPlayerOvr,
  calcPlayerValue,
  calcPlayerWage,
  generatePlayerStats,
  generatePlayerStatCaps,
  ensureClubInfraState,
} from './generator.js';
import { INFRA_DEFS } from './market.js';
import { buildEuropeanCups, finalizeOtherEuroChampions, getEuroCompMeta, EURO_STAGE_NAMES } from './europe.js';
import { runSummerTournament } from './international.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const CUP_STAGE_1 = '16es de finale';
const CUP_TRIGGER_ROUNDS = [6, 12, 18, 24, 30];

const FORMATION_YOUTH_POOLS = {
  '433': ['GK', 'DG', 'DC', 'DD', 'MDC', 'MC', 'AG', 'BU', 'AD'],
  '442': ['GK', 'DG', 'DC', 'DD', 'MC', 'AG', 'AD', 'BU'],
  '352': ['GK', 'DC', 'DC', 'DG', 'DD', 'MDC', 'MC', 'BU', 'BU'],
  '343': ['GK', 'DC', 'DC', 'DG', 'DD', 'MC', 'AG', 'BU', 'AD'],
  '532': ['GK', 'DG', 'DC', 'DC', 'DD', 'MDC', 'MC', 'BU', 'BU'],
  '4231': ['GK', 'DG', 'DC', 'DD', 'MDC', 'MOC', 'AG', 'BU', 'AD'],
  '541': ['GK', 'DG', 'DC', 'DC', 'DD', 'MDC', 'MC', 'BU'],
  '442_DIAMOND': ['GK', 'DG', 'DC', 'DD', 'MDC', 'MC', 'MOC', 'BU', 'BU'],
  '415': ['GK', 'DG', 'DC', 'DD', 'MDC', 'MC', 'AG', 'BU', 'AD'],
};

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

function makeYouthPlayer(countryId, baseOvr, forcedPos = null, clubStyle = null) {
  const formPool = clubStyle?.form ? FORMATION_YOUTH_POOLS[clubStyle.form] : null;
  const positions = formPool || ['GK', 'DC', 'DG', 'DD', 'MDC', 'MC', 'MOC', 'AG', 'AD', 'BU'];
  const pos = forcedPos || pick(positions);
  const pool = NAME_POOLS[countryId] || NAME_POOLS.FRA || { first: ['Leo', 'Lucas', 'Alex'], last: ['Martin', 'Silva', 'Rossi'] };
  const age = randInt(17, 19);
  const ovr = clamp(baseOvr + randInt(-3, 3), 50, 76);
  const pot = clamp(ovr + randInt(7, 18), ovr + 4, 92);
  const st = generatePlayerStats(pos, ovr);

  // ADN du club : léger biais de stats selon la stratégie du coach
  if (clubStyle && pos !== 'GK') {
    const sIdx = clubStyle.stratIdx ?? 1;
    if (sIdx === 0) {
      // Contre-attaque : joueurs rapides et solides
      st[0] = clamp(st[0] + 3, 30, 95);
      st[3] = clamp(st[3] + 2, 30, 95);
    } else if (sIdx >= 2) {
      // Pressing haut / All-In : joueurs techniques et vifs
      st[2] = clamp(st[2] + 3, 30, 95);
      st[0] = clamp(st[0] + 2, 30, 95);
    } else {
      // Équilibré : polyvalence
      st[1] = clamp(st[1] + 2, 30, 95);
      st[2] = clamp(st[2] + 2, 30, 95);
    }
  }

  const stMax = generatePlayerStatCaps(pos, st, ovr, pot);
  const val = calcPlayerValue(ovr, age, pot, { pos });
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
    stMax,
    attrV: 2,
    econV: 5,
    val,
    sal: calcPlayerWage(ovr, pos),
    con: 3,
    fit: 100,
    mor: 82,
    inj: 0,
    yc: 0,
    sus: 0,
    known: true,
    sc: 100,
    gs: [0, 0, 0, 0, 0, 0, 0],
    hist: [],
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
        if (p.age <= 23 && p.ovr < (p.pot || p.ovr)) {
          const gain = Math.random() < 0.55 ? 2 : 1;
          p.ovr = Math.min(p.pot || 90, p.ovr + gain);
        }
        delete p.onLoanFrom;
        delete p.loanWageShare;
        delete p.loanOption;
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
  if (!c) return { active: false, roundName: '', opponentId: null, isHome: true, eliminated: false, won: false, stage: 0, log: [] };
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
    log: [],
  };
}

function getLeaguePrizeMoney(div, rank) {
  if (div === 1) {
    if (rank === 1) return 12000000;
    if (rank === 2) return 8500000;
    if (rank <= 4) return 6000000;
    if (rank <= 6) return 4000000;
    if (rank <= 10) return 2500000;
    return 1500000;
  }
  if (rank === 1) return 3500000;
  if (rank === 2) return 2500000;
  if (rank <= 6) return 1400000;
  return 700000;
}

export function generateJobOffers(career, finalRank = 10, prevDiv = 1) {
  const rep = career.manager?.rep || 40;
  const currentClub = career.clubs?.[career.userClubId];
  const currentRep = currentClub?.rep || 65;
  const seasonNum = career.season || 1;
  const overperformed = (prevDiv === 1 && finalRank <= 4) || (prevDiv === 2 && finalRank <= 2);

  const maxStep = overperformed ? 8 : (seasonNum <= 2 ? 3 : 5);
  const maxClubRep = Math.min(92, Math.max(currentRep + maxStep, Math.round(rep * 0.85 + 22)));
  const minClubRep = Math.max(48, currentRep - 12);

  const all = Object.values(career.clubs || {}).filter((c) => c.id !== currentClub?.id);
  const suitable = all.filter((c) => (c.rep || 55) <= maxClubRep && (c.rep || 55) >= minClubRep);
  const pool = suitable.length >= 3 ? suitable : all.filter((c) => (c.rep || 55) <= maxClubRep + 4);
  const offers = [];
  const picked = new Set();

  const foreign = pool.filter((c) => findClubLocation(career, c.id).countryId !== career.countryId);
  if (foreign.length > 0) {
    const fClub = foreign[Math.floor(Math.random() * foreign.length)];
    if (fClub) {
      picked.add(fClub.id);
      const loc = findClubLocation(career, fClub.id);
      offers.push({
        clubId: fClub.id, name: fClub.name, short: fClub.short,
        countryId: loc.countryId, div: loc.div, rep: fClub.rep || 55,
        budget: fClub.budget || 1000000, ovr: computeTeamOvr(fClub),
        shirt: fClub.homeKit?.shirt || '#1d4ed8', num: fClub.homeKit?.num || '#ffffff',
      });
    }
  }

  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  for (const c of shuffled) {
    if (offers.length >= 3) break;
    if (picked.has(c.id)) continue;
    picked.add(c.id);
    const loc = findClubLocation(career, c.id);
    offers.push({
      clubId: c.id, name: c.name, short: c.short,
      countryId: loc.countryId, div: loc.div, rep: c.rep || 55,
      budget: c.budget || 1000000, ovr: computeTeamOvr(c),
      shirt: c.homeKit?.shirt || '#1d4ed8', num: c.homeKit?.num || '#ffffff',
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

  finalizeOtherEuroChampions(career);
  const endedEuroChamps = {};
  if (career.europe?.champions) {
    for (const k of ['UCL', 'UEL', 'UECL']) {
      const cid = career.europe.champions[k];
      if (cid && career.clubs[cid]) endedEuroChamps[k] = career.clubs[cid].name;
    }
  }

  const summerTournament = runSummerTournament(career);

  let userEuroPerf = 'Non qualifié';
  if (career.europe?.active && career.europe.userComp) {
    const em = getEuroCompMeta(career.europe.userComp);
    const stg = career.europe.won
      ? 'Vainqueur'
      : (career.europe.userLastStage || career.europe.roundName || 'Phase de ligue');
    userEuroPerf = `${em.icon} ${em.short} · ${stg}`;
  }

  let seasonSpent = 0;
  let seasonEarned = 0;
  for (const t of career.clubTransfers || []) {
    if ((t.season || 1) !== (career.season || 1)) continue;
    const amt = Number(t.amount || 0);
    if (t.type === 'IN' || t.type === 'LOAN_IN') seasonSpent += Math.max(0, amt);
    else if (t.type === 'OUT' || t.type === 'LOAN_OUT') {
      if (amt >= 0) seasonEarned += amt;
      else seasonSpent += Math.abs(amt);
    }
  }

  const prevDiv = career.div;
  if (finalRank === 1) {
    if (!Array.isArray(career.manager.trophies)) career.manager.trophies = [];
    career.manager.trophies.push(`${userLg.name} (S${career.season})`);
    career.manager.rep = Math.min(99, Math.round(((career.manager.rep || 50) + (prevDiv === 1 ? 4 : 2)) * 10) / 10);
  }

  const teamOvr = computeTeamOvr(userClub);
  const repTarget = clamp(Math.round(teamOvr * 0.7 + (prevDiv === 1 ? 26 - finalRank * 0.5 : 18 - finalRank * 0.4)), 52, 95);
  if (repTarget > (userClub.rep || 60)) userClub.rep = Math.min(95, (userClub.rep || 60) + Math.min(3, repTarget - (userClub.rep || 60)));
  else if (repTarget < (userClub.rep || 60) - 3) userClub.rep = Math.max(50, (userClub.rep || 60) - 1);

  const prizeMoney = getLeaguePrizeMoney(prevDiv, finalRank);
  userClub.budget = Math.round((userClub.budget || 0) + prizeMoney);

  const europeNext = buildEuropeanCups(career);
  europeNext.season = (career.season || 1) + 1;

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

  returnAllLoans(career);

  ensureClubInfraState(userClub);
  const infraAlerts = [];
  for (const d of INFRA_DEFS) {
    const lvl = userClub.infra[d.key] || 1;
    const [minW, maxW] = d.wearRange || [12, 20];
    const lvlExtra = Math.max(0, lvl - 2) * 3;
    const loss = randInt(minW, maxW) + lvlExtra;
    const nextCond = Math.max(lvl <= 1 ? 50 : 0, (userClub.infraCond[d.key] ?? 100) - loss);
    if (lvl >= 2 && nextCond <= 0) {
      userClub.infra[d.key] = lvl - 1;
      userClub.infraCond[d.key] = 75;
      if (d.key === 'stadium') userClub.stadiumCap = Math.max(6000, (userClub.stadiumCap || 12000) - 6000);
      infraAlerts.push(`${d.label} vétuste : rétrogradé Niv. ${lvl} → ${lvl - 1}`);
    } else {
      userClub.infraCond[d.key] = nextCond;
      if (nextCond <= 35 && lvl >= 2) infraAlerts.push(`${d.label} dégradé (${nextCond}%) : rénovation conseillée`);
    }
  }

  const retiredNames = [];
  const youthPromoted = [];
  const progressedNames = [];
  const expiringContracts = [];
  const userLoc = findClubLocation(career, userClub.id);

  for (const club of Object.values(career.clubs)) {
    const isUser = club.id === userClub.id;
    const nextRoster = [];
    for (const p of club.roster) {
      const gs = Array.isArray(p.gs) ? p.gs : [0, 0, 0, 0, 0, 0, 0];
      const euro = Array.isArray(p.gsBy?.EURO) ? p.gsBy.EURO : [0, 0, 0, 0, 0, 0, 0];
      const cup = Array.isArray(p.gsBy?.CUP) ? p.gsBy.CUP : [0, 0, 0, 0, 0, 0, 0];
      const nat = Array.isArray(p.gsBy?.NAT) ? p.gsBy.NAT : [0, 0, 0, 0, 0, 0, 0];
      const totMp = (gs[0] || 0) + (euro[0] || 0) + (cup[0] || 0) + (nat[0] || 0);
      if (totMp > 0) {
        if (!Array.isArray(p.hist)) p.hist = [];
        p.hist.unshift({
          s: career.season, club: club.short, ovr: p.ovr,
          mp: gs[0] || 0, g: gs[1] || 0, a: gs[2] || 0,
          euroMp: euro[0] || 0, euroG: euro[1] || 0, euroA: euro[2] || 0,
          cupMp: cup[0] || 0, cupG: cup[1] || 0, cupA: cup[2] || 0,
        });
        if (p.hist.length > 10) p.hist.pop();
      }

      p.age = (p.age || 24) + 1;
      p.gs = [0, 0, 0, 0, 0, 0, 0];
      p.gsBy = { EURO: [0, 0, 0, 0, 0, 0, 0], CUP: [0, 0, 0, 0, 0, 0, 0], NAT: [0, 0, 0, 0, 0, 0, 0] };
      p.fit = 100;
      p.inj = 0;
      p.sus = 0;
      p.yc = 0;
      if (!p.onLoanFrom && typeof p.con === 'number' && p.con > 0) p.con -= 1;

      const oldOvr = p.ovr;
      let targetOvr = p.ovr;
      if (p.age <= 22 && p.ovr < (p.pot || p.ovr)) {
        const gain = Math.random() < 0.20 ? 2 : 1;
        targetOvr = Math.min(p.pot || 90, p.ovr + gain);
      } else if (p.age <= 26 && p.ovr < (p.pot || p.ovr) && Math.random() < 0.35) {
        targetOvr = p.ovr + 1;
      } else if (p.age >= 32) {
        const r = Math.random();
        const loss = r < 0.15 ? 2 : (r < 0.85 ? 1 : 0);
        targetOvr = Math.max(48, p.ovr - loss);
      } else if (p.age >= 29 && Math.random() < 0.40) {
        targetOvr = Math.max(48, p.ovr - 1);
      }
      if (targetOvr !== oldOvr && Array.isArray(p.st)) {
        const d = targetOvr - oldOvr;
        if (d > 0) {
          if (p.pos === 'GK') {
            const cap4 = p.stMax?.[4] ?? 98;
            p.st[4] = clamp(p.st[4] + d, 42, cap4);
          } else {
            for (let k = 0; k < 4; k++) {
              const capK = p.stMax?.[k] ?? 98;
              p.st[k] = clamp(p.st[k] + d, 24, capK);
            }
          }
          p.ovr = clamp(Math.max(oldOvr, calcPlayerOvr(p.pos, p.st)), oldOvr, Math.min(p.pot || 98, targetOvr));
        } else {
          if (p.pos === 'GK') p.st[4] = clamp(p.st[4] + d, 42, 98);
          else for (let k = 0; k < 4; k++) p.st[k] = clamp(p.st[k] + d, 24, 98);
          p.ovr = targetOvr;
        }
        if (isUser && p.ovr > oldOvr && progressedNames.length < 5) {
          progressedNames.push(`${p.n} (+${p.ovr - oldOvr} → ${p.ovr})`);
        }
      } else {
        p.ovr = targetOvr;
      }

      p.val = calcPlayerValue(p.ovr, p.age, p.pot || p.ovr, { pos: p.pos, con: p.con });
      p.sal = calcPlayerWage(p.ovr, p.pos);
      p.econV = 5;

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

    if (isUser) {
      const yLvl = club.infra?.youth || 1;
      const intakeCount = yLvl >= 4 ? 3 : 2;
      const baseOvr = (club.div === 1 ? 61 : 56) + yLvl * 2;
      const style = { form: club.form, stratIdx: club.stratIdx };
      for (let i = 0; i < intakeCount; i++) {
        const yp = makeYouthPlayer(userLoc.countryId, baseOvr, null, style);
        club.roster.push(yp);
        youthPromoted.push(`${yp.n} (${yp.pos}, ${yp.ovr})`);
      }
    }

    const loc = findClubLocation(career, club.id);
    if (!club.roster.some((p) => p.pos === 'GK')) {
      club.roster.push(makeYouthPlayer(loc.countryId, club.div === 1 ? 62 : 57, 'GK'));
    }
    while (club.roster.length < 16) {
      club.roster.push(makeYouthPlayer(loc.countryId, club.div === 1 ? 60 : 55));
    }
  }
  recalcAllWages(career);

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
    ovr: teamOvr,
    budget: userClub.budget,
    spent: seasonSpent,
    earned: seasonEarned,
    moved: userMoved,
    euroPerf: userEuroPerf,
    prizeMoney,
    leagueChampions,
    euroChampions: endedEuroChamps,
  });
  if (career.seasonArchive.length > 30) career.seasonArchive.pop();

  career.manager.age = (career.manager.age || 38) + 1;
  const managerRetired = career.manager.age >= (career.manager.retireAge || 70);

  const jobOffers = generateJobOffers(career, finalRank, prevDiv);
  career.europe = europeNext;

  const userEuroNext = europeNext.userComp ? getEuroCompMeta(europeNext.userComp) : null;
  const summary = {
    season: career.season, clubName: userClub.name, leagueName: userLg.name,
    div: prevDiv, newDiv: career.div, rank: finalRank, pts: userRow.pts,
    w: userRow.w, d: userRow.d, l: userRow.l, prizeMoney, userMoved,
    euroNextName: userEuroNext ? `${userEuroNext.icon} ${userEuroNext.name}` : null,
    euroChampions: endedEuroChamps, summerTournament, retiredNames, youthPromoted, progressedNames,
    expiringContracts, infraAlerts, jobOffers, managerRetired,
  };

  career.phase = 'OFFSEASON';
  career.offseasonSummary = summary;
  return summary;
}

export function startNextSeason(career, chosenClubId = null) {
  if (!career) return null;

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
  career.lastBreakReport = null;
  career.scoutsUsedThisWeek = 0;
  career.offseasonSummary = null;
  career.lastMatchReport = null;

  if (career.europe?.comps) {
    let matchedComp = null;
    for (const k of ['UCL', 'UEL', 'UECL']) {
      if ((career.europe.comps[k] || []).includes(career.userClubId)) { matchedComp = k; break; }
    }
    career.europe.userComp = matchedComp;
    career.europe.active = Boolean(matchedComp);
    career.europe.stage = matchedComp ? 1 : 0;
    career.europe.roundName = matchedComp ? EURO_STAGE_NAMES[1] : '';
    career.europe.userLastStage = matchedComp ? 'Phase de ligue' : '';
    career.europe.pendingMatch = false;
    career.europe.eliminated = false;
    career.europe.won = false;
    if (matchedComp) {
      const pool = (career.europe.comps[matchedComp] || []).filter((id) => id !== career.userClubId);
      const opp = pick(pool) || null;
      career.europe.opponentId = opp;
      career.europe.playedOpps = opp ? [opp] : [];
      career.europe.isHome = Math.random() < 0.5;
    } else {
      career.europe.opponentId = null;
      career.europe.playedOpps = [];
    }
  } else {
    career.europe = buildEuropeanCups(career);
  }

  career.cup = initNationalCupForSeason(career);
  return career;
}

export function getLeagueStats(career, countryId = null, div = null) {
  if (!career) return { topScorers: [], topAssists: [] };
  const cid = countryId || career.countryId;
  const d = div || career.div;
  const lg = career.countries?.[cid]?.leagues?.[d];
  if (!lg?.clubIds?.length) return { topScorers: [], topAssists: [] };

  const scorers = [];
  const assists = [];
  for (const clubId of lg.clubIds) {
    const club = career.clubs?.[clubId];
    if (!club?.roster) continue;
    for (const p of club.roster) {
      const gs = Array.isArray(p.gs) ? p.gs : [0, 0, 0];
      const apps = gs[0] || 0, g = gs[1] || 0, a = gs[2] || 0;
      const base = { id: p.id, name: p.n, pos: p.pos, club: club.name, clubShort: club.short, clubId: club.id, apps, isMine: club.id === career.userClubId };
      if (g > 0) scorers.push({ ...base, goals: g });
      if (a > 0) assists.push({ ...base, assists: a });
    }
  }
  scorers.sort((a, b) => b.goals - a.goals || a.apps - b.apps);
  assists.sort((a, b) => b.assists - a.assists || a.apps - b.apps);
  return { topScorers: scorers.slice(0, 10), topAssists: assists.slice(0, 10) };
}

export function getGlobalStats(career) {
  if (!career) return null;
  const archive = Array.isArray(career.seasonArchive) ? career.seasonArchive : [];
  const totalW = archive.reduce((s, a) => s + (a.w || 0), 0);
  const totalD = archive.reduce((s, a) => s + (a.d || 0), 0);
  const totalL = archive.reduce((s, a) => s + (a.l || 0), 0);
  const totalGF = archive.reduce((s, a) => s + (a.gf || 0), 0);

  const topPlayers = [];
  const topScorers = [];
  const topAssists = [];
  for (const club of Object.values(career.clubs || {})) {
    for (const p of club.roster || []) {
      const isMine = club.id === career.userClubId;
      const gs = Array.isArray(p.gs) ? p.gs : [0, 0, 0];
      const apps = gs[0] || 0;
      topPlayers.push({ id: p.id, name: p.n, ovr: p.ovr, pos: p.pos, age: p.age, club: club.name, isMine });
      if (gs[1] > 0) topScorers.push({ id: p.id, name: p.n, goals: gs[1], apps, club: club.name, isMine });
      if (gs[2] > 0) topAssists.push({ id: p.id, name: p.n, assists: gs[2], apps, club: club.name, isMine });
    }
  }
  topPlayers.sort((a, b) => b.ovr - a.ovr);
  topScorers.sort((a, b) => b.goals - a.goals || a.apps - b.apps);
  topAssists.sort((a, b) => b.assists - a.assists || a.apps - b.apps);

  const leaguesSnapshot = COUNTRY_ORDER.filter((cid) => career.countries?.[cid]).map((cid) => {
    const d1 = career.countries[cid].leagues[1];
    sortTable(d1.table);
    const leaderId = d1.table[0]?.clubId;
    const leader = leaderId ? career.clubs[leaderId] : null;
    return { cid, flag: COUNTRIES[cid]?.flag || '', name: d1.name, leaderName: leader?.name || '—', leaderPts: d1.table[0]?.pts || 0 };
  });

  return {
    seasonsPlayed: archive.length, totalW, totalD, totalL, totalGF,
    trophies: career.manager?.trophies || [], archive,
    topPlayers: topPlayers.slice(0, 10), topScorers: topScorers.slice(0, 10), topAssists: topAssists.slice(0, 10),
    leaguesSnapshot,
  };
}
