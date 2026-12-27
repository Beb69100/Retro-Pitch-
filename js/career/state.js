import { saveCareerSlot, loadCareerSlot, deleteCareerSlot } from '../storage.js';
import {
  generateCareerWorld,
  advanceToSeason1,
  simulateMatch,
  sortTable,
  computeTeamOvr,
} from './generator.js';

let activeCareer = null;
let activeSlot = 1;

export function getActiveCareer() { return activeCareer; }
export function getActiveSlot() { return activeSlot; }

export async function createNewCareer({ slot, managerName, clubId }) {
  activeSlot = slot;
  activeCareer = generateCareerWorld({ managerName, clubId });
  await saveActiveCareer();
  return activeCareer;
}

export async function openCareerFromSlot(slot) {
  const payload = await loadCareerSlot(slot);
  if (!payload?.data?.clubs) return null;
  activeSlot = slot;
  activeCareer = payload.data;
  return activeCareer;
}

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
  // Mettre à jour le trigramme court proprement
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

export function setClubTactics({ form, stratIdx }) {
  if (!activeCareer) return;
  const club = activeCareer.clubs[activeCareer.userClubId];
  if (!club) return;
  let changed = false;
  if (form && form !== club.form) { club.form = form; changed = true; }
  if (typeof stratIdx === 'number' && stratIdx !== club.stratIdx) { club.stratIdx = stratIdx; changed = true; }
  // Apprentissage d'une nouvelle formation/stratégie sur 2 matchs
  if (changed) club.adaptLeft = 2;
  saveActiveCareer();
}

export function setTrainingPlan(plan) {
  if (!activeCareer) return;
  activeCareer.trainingPlan = plan;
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
  if (!activeCareer) return null;
  const rf = activeCareer.roundFixtures[activeCareer.roundIdx];
  if (!rf) return null;
  const pair = rf.pairs.find(([h, a]) => h === activeCareer.userClubId || a === activeCareer.userClubId);
  if (!pair) return null;
  const [homeId, awayId] = pair;
  return {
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
  // Faire avancer brièvement les autres ligues pour garder des classements vivants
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

export async function recordCareerMatchResult({ homeId, awayId, hg, ag, scorers = [], weather = 'CLEAR', simulated = false, injuries = [], cards = [] }) {
  if (!activeCareer) return null;
  const userLg = getUserLeague();
  const rf = activeCareer.roundFixtures[activeCareer.roundIdx];

  // Enregistrer le match de l'utilisateur
  applyTableScore(userLg, homeId, awayId, hg, ag);

  // Simuler tous les autres matchs de la même journée dans la division du joueur
  const otherResults = [];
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

  // Conséquences sur le club du joueur (adaptation tactique, blessures, cartons, réputation manager)
  const userClub = getUserClub();
  if (userClub.adaptLeft > 0) userClub.adaptLeft = Math.max(0, userClub.adaptLeft - 1);

  const isHome = homeId === userClub.id;
  const myG = isHome ? hg : ag;
  const opG = isHome ? ag : hg;
  const outcome = myG > opG ? 'W' : (myG < opG ? 'L' : 'D');
  const repDelta = outcome === 'W' ? 1.5 : (outcome === 'D' ? 0.3 : -0.8);
  activeCareer.manager.rep = Math.max(5, Math.min(99, Math.round((activeCareer.manager.rep + repDelta) * 10) / 10));

  // Appliquer fatigue, blessures & suspensions sur les titulaires
  userClub.roster.forEach((p, idx) => {
    if (p.inj > 0) p.inj = Math.max(0, p.inj - 1);
    if (p.sus > 0) p.sus = Math.max(0, p.sus - 1);
    if (idx < 11) p.gs[0] += 1;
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

  activeCareer.roundIdx += 1;
  const finishedIntro = activeCareer.phase === 'INTRO' && activeCareer.roundIdx >= activeCareer.roundFixtures.length;
  const report = {
    season: activeCareer.season,
    round: rf?.round || activeCareer.roundIdx,
    homeName: activeCareer.clubs[homeId].name,
    awayName: activeCareer.clubs[awayId].name,
    hg, ag, weather, simulated, scorers, injuries, cards, otherResults, finishedIntro,
    outcome,
  };
  activeCareer.lastMatchReport = report;
  activeCareer.history.unshift({
    s: activeCareer.season, r: report.round, h: activeCareer.clubs[homeId].short, a: activeCareer.clubs[awayId].short, hg, ag,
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
  });
}

export async function startSeason1FromIntro() {
  if (!activeCareer) return null;
  advanceToSeason1(activeCareer);
  await saveActiveCareer();
  return activeCareer;
}

// Convertit un club de Carrière au format attendu par le moteur de match Pitch Wave
export function toEngineTeamPayload(club) {
  const ovr = computeTeamOvr(club);
  const mapPlayer = (p, i, isBench) => ({
    id: p.id,
    name: p.n.split(' ').slice(-1)[0], // nom de famille court sur la pelouse
    num: p.num,
    ovr: p.ovr,
    role: isBench ? 'SUB' : p.pos,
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
