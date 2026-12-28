import { saveCareerSlot, loadCareerSlot, deleteCareerSlot } from '../storage.js';
import {
  generateCareerWorld,
  advanceToSeason1,
  simulateMatch,
  sortTable,
  computeTeamOvr,
  rollWeather,
} from './generator.js';
import { applyWeeklyFinance } from './market.js';
import {
  buildEuropeanCups,
  getEuroCompMeta,
  resolveEuroMatch,
  EURO_TRIGGER_ROUNDS,
} from './europe.js';
import {
  isSeasonOver,
  prepareOffseason,
  startNextSeason,
  getGlobalStats,
} from './season.js';

let activeCareer = null;
let activeSlot = 1;

export function getActiveCareer() { return activeCareer; }
export function getActiveSlot() { return activeSlot; }

export async function createNewCareer({ slot, managerName, clubId }) {
  activeSlot = slot;
  activeCareer = generateCareerWorld({ managerName, clubId });
  ensureCareerFields(activeCareer);
  await saveActiveCareer();
  return activeCareer;
}

export async function openCareerFromSlot(slot) {
  const payload = await loadCareerSlot(slot);
  if (!payload?.data?.clubs) return null;
  activeSlot = slot;
  activeCareer = payload.data;
  ensureCareerFields(activeCareer);
  return activeCareer;
}

function initNationalCup(career) {
  if (!career || career.phase === 'INTRO') {
    return { active: false, roundName: '', opponentId: null, isHome: true, eliminated: false, won: false, stage: 0 };
  }
  const c = career.countries?.[career.countryId];
  if (!c) return { active: false, roundName: '', opponentId: null, isHome: true, eliminated: false, won: false, stage: 0 };
  const pool = [...c.leagues[1].clubIds, ...c.leagues[2].clubIds].filter((id) => id !== career.userClubId);
  const opp = pool[Math.floor(Math.random() * pool.length)];
  return {
    active: true,
    stage: 1,
    roundName: '16es de finale',
    opponentId: opp,
    isHome: Math.random() < 0.5,
    triggerRounds: [6, 12, 18, 24, 30],
    pendingMatch: false,
    eliminated: false,
    won: false,
  };
}

function ensureCareerFields(career) {
  if (!career) return;
  if (typeof career.focusPlayerId === 'undefined') career.focusPlayerId = null;
  if (typeof career.pendingBreak === 'undefined') career.pendingBreak = false;
  if (typeof career.scoutsUsedThisWeek === 'undefined') career.scoutsUsedThisWeek = 0;
  if (!Array.isArray(career.seasonArchive)) career.seasonArchive = [];
  if (!career.cup) career.cup = initNationalCup(career);
  if (!career.europe) {
    career.europe = career.phase === 'SEASON'
      ? buildEuropeanCups(career)
      : { active: false, comps: { UCL: [], UEL: [], UECL: [] }, userComp: null, champions: { UCL: null, UEL: null, UECL: null } };
  }
  if (career.europe && !Array.isArray(career.europe.triggerRounds)) {
    career.europe.triggerRounds = [...EURO_TRIGGER_ROUNDS];
  }
}

const CUP_STAGE_NAMES = ['', '16es de finale', '8es de finale', 'Quarts de finale', 'Demi-finale', 'FINALE'];

export async function saveActiveCareer() {
  if (!activeCareer) return;
  const userClub = activeCareer.clubs[activeCareer.userClubId];
  await saveCareerSlot(activeSlot, {
    ...activeCareer,
    clubName: userClub?.name || 'Club',
  });
}

export async function removeCareerSlot(slot) {
  await deleteCareerSlot(slot);
  if (activeSlot === slot) activeCareer = null;
}

export function renameClub(clubId, newName) {
  if (!activeCareer?.clubs?.[clubId]) return false;
  const clean = (newName || '').trim().slice(0, 26);
  if (!clean) return false;
  const club = activeCareer.clubs[clubId];
  club.name = clean;
  const words = clean.split(/\s+/).filter(Boolean);
  club.short = (words.length >= 2 ? words.map((w) => w[0]).join('') : clean.slice(0, 3)).toUpperCase().slice(0, 3);
  saveActiveCareer();
  return true;
}

export function swapSquadPlayers(idxA, idxB) {
  if (!activeCareer) return;
  const club = activeCareer.clubs[activeCareer.userClubId];
  if (!club || idxA === idxB || idxA < 0 || idxB < 0) return;
  const a = club.roster[idxA], b = club.roster[idxB];
  if (!a || !b) return;
  club.roster[idxA] = b;
  club.roster[idxB] = a;
  saveActiveCareer();
}

export function autoFixUnavailableStarters() {
  if (!activeCareer) return 0;
  const club = getUserClub();
  if (!club) return 0;
  let fixed = 0;
  for (let i = 0; i < 11; i++) {
    const starter = club.roster[i];
    if (starter.inj > 0 || starter.sus > 0) {
      const subIdx = club.roster.findIndex((p, idx) => idx >= 11 && p.inj === 0 && p.sus === 0 && (i === 0 ? p.pos === 'GK' : p.pos !== 'GK'));
      const fallbackIdx = subIdx >= 0 ? subIdx : club.roster.findIndex((p, idx) => idx >= 11 && p.inj === 0 && p.sus === 0);
      if (fallbackIdx >= 0) {
        const tmp = club.roster[i];
        club.roster[i] = club.roster[fallbackIdx];
        club.roster[fallbackIdx] = tmp;
        fixed++;
      }
    }
  }
  if (fixed > 0) saveActiveCareer();
  return fixed;
}

export function getUnavailableStarters() {
  const club = getUserClub();
  if (!club) return [];
  return club.roster.slice(0, 11).filter((p) => p.inj > 0 || p.sus > 0);
}

export function setClubTactics({ form, stratIdx }) {
  if (!activeCareer) return;
  const club = activeCareer.clubs[activeCareer.userClubId];
  if (!club) return;
  let changed = false;
  if (form && form !== club.form) { club.form = form; changed = true; }
  if (typeof stratIdx === 'number' && stratIdx !== club.stratIdx) { club.stratIdx = stratIdx; changed = true; }
  if (changed) club.adaptLeft = 2;
  saveActiveCareer();
}

export function setTrainingPlan(plan) {
  if (!activeCareer) return;
  activeCareer.trainingPlan = plan;
  saveActiveCareer();
}

export function setFocusPlayer(playerId) {
  if (!activeCareer) return;
  activeCareer.focusPlayerId = activeCareer.focusPlayerId === playerId ? null : playerId;
  saveActiveCareer();
}

export function getUserClub() {
  return activeCareer ? activeCareer.clubs[activeCareer.userClubId] : null;
}

export function getUserLeague() {
  if (!activeCareer) return null;
  return activeCareer.countries[activeCareer.countryId].leagues[activeCareer.div];
}

export function getNextFixture() {
  if (!activeCareer || activeCareer.phase === 'OFFSEASON') return null;
  ensureCareerFields(activeCareer);
  const userClub = getUserClub();
  if (!userClub) return null;

  if (activeCareer.europe?.active && activeCareer.europe.pendingMatch && !activeCareer.europe.eliminated && !activeCareer.europe.won) {
    const opp = activeCareer.clubs[activeCareer.europe.opponentId];
    if (opp) {
      const meta = getEuroCompMeta(activeCareer.europe.userComp);
      const homeClub = activeCareer.europe.isHome ? userClub : opp;
      const awayClub = activeCareer.europe.isHome ? opp : userClub;
      return {
        comp: 'EURO',
        compLabel: `${meta.icon} ${meta.name} ·${activeCareer.europe.roundName}`,
        round: activeCareer.roundIdx + 1,
        totalRounds: activeCareer.totalRounds,
        weather: rollWeather(activeCareer.countryId, activeCareer.roundIdx, activeCareer.totalRounds),
        homeId: homeClub.id,
        awayId: awayClub.id,
        homeClub,
        awayClub,
        isHome: homeClub.id === userClub.id,
        isIntro: false,
      };
    }
  }

  if (activeCareer.cup?.active && activeCareer.cup.pendingMatch && !activeCareer.cup.eliminated && !activeCareer.cup.won) {
    const opp = activeCareer.clubs[activeCareer.cup.opponentId];
    if (opp) {
      const homeClub = activeCareer.cup.isHome ? userClub : opp;
      const awayClub = activeCareer.cup.isHome ? opp : userClub;
      return {
        comp: 'CUP',
        compLabel: `Coupe Nationale · ${activeCareer.cup.roundName}`,
        round: activeCareer.roundIdx + 1,
        totalRounds: activeCareer.totalRounds,
        weather: rollWeather(activeCareer.countryId, activeCareer.roundIdx, activeCareer.totalRounds),
        homeId: homeClub.id,
        awayId: awayClub.id,
        homeClub,
        awayClub,
        isHome: homeClub.id === userClub.id,
        isIntro: false,
      };
    }
  }

  const rf = activeCareer.roundFixtures[activeCareer.roundIdx];
  if (!rf) return null;
  const pair = rf.pairs.find(([h, a]) => h === activeCareer.userClubId || a === activeCareer.userClubId);
  if (!pair) return null;
  const [homeId, awayId] = pair;
  return {
    comp: 'LEAGUE',
    compLabel: `Journée ${rf.round}/${activeCareer.totalRounds}`,
    round: rf.round,
    totalRounds: activeCareer.totalRounds,
    weather: rf.weather,
    homeId,
    awayId,
    homeClub: activeCareer.clubs[homeId],
    awayClub: activeCareer.clubs[awayId],
    isHome: homeId === activeCareer.userClubId,
    isIntro: activeCareer.phase === 'INTRO',
  };
}

function applyWeeklyTraining(career) {
  const club = career.clubs[career.userClubId];
  if (!club) return [];
  const plan = career.trainingPlan || 'BALANCED';
  const infraBonus = 1 + (club.infra?.training || 1) * 0.12;
  const notes = [];

  club.roster.forEach((p, idx) => {
    if (p.inj > 0) return;
    const fitDelta = plan === 'REST' ? 16 : (plan === 'FITNESS' ? -4 : 6);
    p.fit = Math.max(45, Math.min(100, (p.fit ?? 100) + fitDelta));

    const isFocus = p.id === career.focusPlayerId;
    const baseChance = (p.age <= 23 ? 0.22 : p.age <= 27 ? 0.10 : 0.03) * infraBonus * (isFocus ? 2.2 : 1);
    if (p.ovr < p.pot && Math.random() < baseChance) {
      let statIdx = 2;
      if (p.pos === 'GK') statIdx = 4;
      else if (plan === 'FITNESS') statIdx = 0;
      else if (plan === 'ATTACK') statIdx = 1;
      else if (plan === 'DEFENSE') statIdx = 3;
      else if (plan === 'TACTICAL') statIdx = 2;
      else statIdx = Math.floor(Math.random() * 4);

      if (p.st[statIdx] < 97) {
        p.st[statIdx] += 1;
        const avg = p.pos === 'GK' ? p.st[4] : Math.round((p.st[0] + p.st[1] + p.st[2] + p.st[3]) / 4);
        if (avg > p.ovr && p.ovr < p.pot) {
          p.ovr += 1;
          if (idx < 16 || isFocus) notes.push(`${p.n} progresse (OVR${p.ovr})`);
        }
      }
    }
  });

  if (plan === 'TACTICAL' && club.adaptLeft > 0 && Math.random() < 0.45) {
    club.adaptLeft = Math.max(0, club.adaptLeft - 1);
  }
  return notes.slice(0, 3);
}

export async function resolveInternationalBreak(doTacticalCamp = false) {
  if (!activeCareer || !activeCareer.pendingBreak) return null;
  const club = getUserClub();
  let internationals = 0;
  club.roster.forEach((p) => {
    if (p.inj > 0) p.inj = Math.max(0, p.inj - 1);
    if (p.ovr >= 78 && p.inj === 0) {
      internationals++;
      p.fit = Math.max(60, (p.fit ?? 100) - 8);
    } else {
      p.fit = Math.min(100, (p.fit ?? 100) + 18);
    }
  });
  if (doTacticalCamp && club.adaptLeft > 0) {
    club.adaptLeft = 0;
  }
  activeCareer.pendingBreak = false;
  await saveActiveCareer();
  return { internationals, campDone: doTacticalCamp };
}

function applyTableScore(league, homeId, awayId, hg, ag) {
  const hr = league.table.find((r) => r.clubId === homeId);
  const ar = league.table.find((r) => r.clubId === awayId);
  if (!hr || !ar) return;
  hr.p += 1; ar.p += 1;
  hr.gf += hg; hr.ga += ag;
  ar.gf += ag; ar.ga += hg;
  if (hg > ag) { hr.w += 1; hr.pts += 3; ar.l += 1; }
  else if (hg < ag) { ar.w += 1; ar.pts += 3; hr.l += 1; }
  else { hr.d += 1; hr.pts += 1; ar.d += 1; ar.pts += 1; }
}

function simulateOtherLeaguesRound(career) {
  for (const cid of Object.keys(career.countries)) {
    for (const div of [1, 2]) {
      if (cid === career.countryId && div === career.div) continue;
      const lg = career.countries[cid].leagues[div];
      const maxP = lg.table.reduce((m, r) => Math.max(m, r.p), 0);
      const targetMax = (lg.clubIds.length - 1) * 2;
      if (maxP >= targetMax) continue;
      const shuffled = [...lg.clubIds].sort(() => Math.random() - 0.5);
      for (let i = 0; i + 1 < shuffled.length; i += 2) {
        const res = simulateMatch(career.clubs[shuffled[i]], career.clubs[shuffled[i + 1]], {});
        applyTableScore(lg, shuffled[i], shuffled[i + 1], res.hg, res.ag);
      }
      sortTable(lg.table);
    }
  }
}

export async function recordCareerMatchResult({
  homeId, awayId, hg, ag, scorers = [], weather = 'CLEAR', simulated = false,
  injuries = [], cards = [], comp = 'LEAGUE',
}) {
  if (!activeCareer) return null;
  ensureCareerFields(activeCareer);
  const userLg = getUserLeague();
  const userClub = getUserClub();
  const isHome = homeId === userClub.id;
  const myG = isHome ? hg : ag;
  const opG = isHome ? ag : hg;

  let cupNote = '';
  let otherResults = [];
  let roundNum = activeCareer.roundIdx + 1;

  if (comp === 'EURO') {
    const wonTie = myG > opG ? true : (myG < opG ? false : Math.random() < 0.52);
    const penTxt = myG === opG ? (wonTie ? ' (t.a.b. gagnés)' : ' (t.a.b. perdus)') : '';
    const res = resolveEuroMatch(activeCareer, wonTie);
    cupNote = `${res.note}${penTxt}`;
  } else if (comp === 'CUP') {
    const cup = activeCareer.cup;
    cup.pendingMatch = false;
    let wonTie = myG > opG;
    if (myG === opG) {
      wonTie = Math.random() < 0.52;
      cupNote = wonTie ? 'Qualification aux tirs au but !' : 'Élimination aux tirs au but.';
    }
    if (wonTie) {
      if (cup.stage >= 5) {
        cup.won = true;
        cupNote = '🏆 VAINQUEUR DE LA COUPE NATIONALE !';
        activeCareer.manager.trophies.push(`Coupe Nationale (S${activeCareer.season})`);
        activeCareer.manager.rep = Math.min(99, Math.round((activeCareer.manager.rep + 4) * 10) / 10);
      } else {
        cup.stage += 1;
        cup.roundName = CUP_STAGE_NAMES[cup.stage] || 'Tour suivant';
        const c = activeCareer.countries[activeCareer.countryId];
        const pool = [...c.leagues[1].clubIds, ...c.leagues[2].clubIds].filter((id) => id !== userClub.id);
        cup.opponentId = pool[Math.floor(Math.random() * pool.length)];
        cup.isHome = Math.random() < 0.5;
        if (!cupNote) cupNote = `Qualifié pour : ${cup.roundName}`;
      }
    } else {
      cup.eliminated = true;
      if (!cupNote) cupNote = 'Éliminé de la Coupe Nationale.';
    }
  } else {
    const rf = activeCareer.roundFixtures[activeCareer.roundIdx];
    roundNum = rf?.round || activeCareer.roundIdx + 1;
    applyTableScore(userLg, homeId, awayId, hg, ag);
    if (rf) {
      for (const [h, a] of rf.pairs) {
        if (h === homeId && a === awayId) continue;
        const res = simulateMatch(activeCareer.clubs[h], activeCareer.clubs[a], { weather: rf.weather });
        applyTableScore(userLg, h, a, res.hg, res.ag);
        otherResults.push({
          homeShort: activeCareer.clubs[h].short,
          awayShort: activeCareer.clubs[a].short,
          hg: res.hg, ag: res.ag,
        });
      }
    }
    sortTable(userLg.table);
    simulateOtherLeaguesRound(activeCareer);
    activeCareer.roundIdx += 1;

    if (activeCareer.phase === 'SEASON') {
      const cup = activeCareer.cup;
      if (cup?.active && !cup.eliminated && !cup.won && cup.triggerRounds?.includes(activeCareer.roundIdx)) {
        cup.pendingMatch = true;
      }
      const euro = activeCareer.europe;
      if (euro?.active && !euro.eliminated && !euro.won && (euro.triggerRounds || EURO_TRIGGER_ROUNDS).includes(activeCareer.roundIdx)) {
        euro.pendingMatch = true;
      }
      if ([8, 16, 25].includes(activeCareer.roundIdx)) {
        activeCareer.pendingBreak = true;
      }
    }
  }

  if (userClub.adaptLeft > 0) userClub.adaptLeft = Math.max(0, userClub.adaptLeft - 1);

  const outcome = myG > opG ? 'W' : (myG < opG ? 'L' : 'D');
  const repDelta = outcome === 'W' ? 1.5 : (outcome === 'D' ? 0.3 : -0.8);
  activeCareer.manager.rep = Math.max(5, Math.min(99, Math.round((activeCareer.manager.rep + repDelta) * 10) / 10));

  userClub.roster.forEach((p, idx) => {
    if (p.inj > 0) p.inj = Math.max(0, p.inj - 1);
    if (p.sus > 0) p.sus = Math.max(0, p.sus - 1);
    if (idx < 11) {
      p.gs[0] += 1;
      p.fit = Math.max(40, (p.fit ?? 100) - 9);
    } else {
      p.fit = Math.min(100, (p.fit ?? 100) + 10);
    }
  });
  for (const inj of injuries) {
    const p = userClub.roster.find((x) => x.id === inj.playerId);
    if (p) p.inj = inj.weeks;
  }
  for (const cd of cards) {
    const p = userClub.roster.find((x) => x.id === cd.playerId);
    if (!p) continue;
    if (cd.type === 'R') { p.sus = 1; p.gs[5] += 1; }
    else {
      p.yc += 1; p.gs[4] += 1;
      if (p.yc >= 5) { p.yc = 0; p.sus = 1; }
    }
  }

  const trainingNotes = applyWeeklyTraining(activeCareer);
  const finance = applyWeeklyFinance(activeCareer, isHome);
  const finishedIntro = activeCareer.phase === 'INTRO' && activeCareer.roundIdx >= activeCareer.roundFixtures.length;
  const seasonFinished = isSeasonOver(activeCareer) && !activeCareer.cup?.pendingMatch && !activeCareer.europe?.pendingMatch;
  const hClub = activeCareer.clubs[homeId];
  const aClub = activeCareer.clubs[awayId];

  const report = {
    season: activeCareer.season,
    comp,
    round: roundNum,
    homeName: hClub?.name || homeId,
    awayName: aClub?.name || awayId,
    homeShort: hClub?.short || 'DOM',
    awayShort: aClub?.short || 'EXT',
    homeShirt: hClub?.homeKit?.shirt || '#1d4ed8',
    homeNum: hClub?.homeKit?.num || '#ffffff',
    awayShirt: aClub?.homeKit?.shirt || '#b91c1c',
    awayNum: aClub?.homeKit?.num || '#ffffff',
    hg, ag, weather, simulated, scorers, injuries, cards, otherResults, finishedIntro,
    seasonFinished, trainingNotes, cupNote, finance, outcome,
  };
  activeCareer.lastMatchReport = report;
  activeCareer.history.unshift({
    s: activeCareer.season, r: comp === 'CUP' ? 'C' : (comp === 'EURO' ? 'E' : report.round),
    h: hClub?.short || 'DOM', a: aClub?.short || 'EXT', hg, ag,
  });
  if (activeCareer.history.length > 40) activeCareer.history.pop();

  await saveActiveCareer();
  return report;
}

export async function simulateNextCareerMatch() {
  const fix = getNextFixture();
  if (!fix) return null;
  const sim = simulateMatch(fix.homeClub, fix.awayClub, { weather: fix.weather });
  const myInjuries = fix.isHome ? sim.injuries : [];
  const myCards = fix.isHome ? sim.cards : [];
  return recordCareerMatchResult({
    homeId: fix.homeId,
    awayId: fix.awayId,
    hg: sim.hg,
    ag: sim.ag,
    scorers: sim.scorers,
    weather: sim.weather,
    simulated: true,
    injuries: myInjuries,
    cards: myCards,
    comp: fix.comp,
  });
}

export async function startSeason1FromIntro() {
  if (!activeCareer) return null;
  const userClub = getUserClub();
  if (userClub) {
    for (let i = userClub.roster.length - 1; i >= 0; i--) {
      const p = userClub.roster[i];
      if (p.onLoanFrom && activeCareer.clubs[p.onLoanFrom]) {
        delete p.onLoanFrom;
        activeCareer.clubs[p.onLoanFrom].roster.push(p);
        userClub.roster.splice(i, 1);
      }
    }
  }
  advanceToSeason1(activeCareer);
  activeCareer.pendingBreak = false;
  activeCareer.scoutsUsedThisWeek = 0;
  activeCareer.cup = initNationalCup(activeCareer);
  activeCareer.europe = buildEuropeanCups(activeCareer);
  await saveActiveCareer();
  return activeCareer;
}

export async function enterOffseason() {
  if (!activeCareer) return null;
  const summary = prepareOffseason(activeCareer);
  await saveActiveCareer();
  return summary;
}

export async function confirmNextSeason(chosenClubId = null) {
  if (!activeCareer) return null;
  startNextSeason(activeCareer, chosenClubId);
  await saveActiveCareer();
  return activeCareer;
}

export function getCareerGlobalStats() {
  return getGlobalStats(activeCareer);
}

export function toEngineTeamPayload(club) {
  const ovr = computeTeamOvr(club);
  const mapPlayer = (p, i, isBench) => ({
    id: p.id,
    name: p.n.split(' ').slice(-1)[0],
    num: p.num,
    ovr: p.ovr,
    role: isBench ? 'SUB' : p.pos,
    fit: p.fit ?? 100,
    stats: { pace: p.st[0], shooting: p.st[1], passing: p.st[2], defending: p.st[3], gk: p.st[4] },
    _idx: i,
  });
  return {
    id: club.id,
    name: club.name,
    short: club.short,
    ovr,
    formation: club.form,
    stratIdx: club.stratIdx,
    homeKit: club.homeKit,
    awayKit: club.awayKit,
    adaptLeft: club.adaptLeft || 0,
    pitch: club.roster.slice(0, 11).map((p, i) => mapPlayer(p, i, false)),
    bench: club.roster.slice(11, 16).map((p, i) => mapPlayer(p, i, true)),
  };
}
