import { saveCareerSlot, loadCareerSlot, deleteCareerSlot } from '../storage.js';
import {
  generateCareerWorld,
  advanceToSeason1,
  simulateMatch,
  sortTable,
  computeTeamOvr,
  rollWeather,
  calcPlayerOvr,
  calcPlayerValue,
  calcPlayerWage,
  migratePlayerV2,
  ensureClubInfraState,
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
import { ensureClubStaff, getStaffEffects, getCoachProgBonus } from './staff.js';
import { ensurePlayerTrait, normalizeTrait, maybeUnlockOrUpgradeTrait, buildTraitMatchNotes } from './traits.js';
import {
  ensureBoardState,
  updateBoardAfterMatch,
  getReboundClubOffers,
  runAiTransferTick,
  rollIncomingOfferForUser,
} from './world.js';
import { simulateInternationalBreak } from './international.js';

let activeCareer = null;
let activeSlot = 1;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CUP_STAGE_NAMES = ['', '16es de finale', '8es de finale', 'Quarts de finale', 'Demi-finale', 'FINALE'];
const PEN_DIRS = ['L', 'C', 'R'];

const ASSIST_POS_WEIGHTS = {
  MOC: 3.5, AG: 3.2, AD: 3.2, MC: 2.6, DG: 1.8, DD: 1.8, BU: 1.6, MDC: 1.2, DC: 0.3,
};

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
  ensureCareerFields(activeCareer, true);
  return activeCareer;
}

function initNationalCup(career) {
  if (!career || career.phase === 'INTRO') {
    return { active: false, roundName: '', opponentId: null, isHome: true, eliminated: false, won: false, stage: 0, log: [] };
  }
  const c = career.countries?.[career.countryId];
  if (!c) return { active: false, roundName: '', opponentId: null, isHome: true, eliminated: false, won: false, stage: 0, log: [] };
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
    log: [],
  };
}

function ensurePlayerFields(p) {
  if (!p) return;
  if (!Array.isArray(p.gs) || p.gs.length < 7) p.gs = [0, 0, 0, 0, 0, 0, 0];
  if (!p.gsBy || typeof p.gsBy !== 'object') {
    p.gsBy = { EURO: [0, 0, 0, 0, 0, 0, 0], CUP: [0, 0, 0, 0, 0, 0, 0], NAT: [0, 0, 0, 0, 0, 0, 0] };
  } else {
    for (const k of ['EURO', 'CUP', 'NAT']) {
      if (!Array.isArray(p.gsBy[k]) || p.gsBy[k].length < 7) p.gsBy[k] = [0, 0, 0, 0, 0, 0, 0];
    }
  }
  if (typeof p.mor !== 'number') p.mor = 75;
  if (typeof p.con !== 'number') p.con = 2;
  if (typeof p.fit !== 'number') p.fit = 100;
  migratePlayerV2(p);
  ensurePlayerTrait(p);
  p.val = calcPlayerValue(p.ovr, p.age ?? 25, p.pot ?? p.ovr, { pos: p.pos, con: p.con, apps: p.gs[0], goals: p.gs[1] });
}

function getCompStatsBucket(p, comp) {
  ensurePlayerFields(p);
  if (comp === 'EURO') return p.gsBy.EURO;
  if (comp === 'CUP') return p.gsBy.CUP;
  if (comp === 'NAT') return p.gsBy.NAT;
  return p.gs; // LEAGUE
}

function ensureCareerFields(career, runWorldMigration = false) {
  if (!career) return;
  if (typeof career.focusPlayerId === 'undefined') career.focusPlayerId = null;
  if (typeof career.pendingBreak === 'undefined') career.pendingBreak = false;
  if (typeof career.lastBreakReport === 'undefined') career.lastBreakReport = null;
  if (!Array.isArray(career.internationalHistory)) career.internationalHistory = [];
  if (typeof career.scoutsUsedThisWeek === 'undefined') career.scoutsUsedThisWeek = 0;
  if (typeof career.pendingShootout === 'undefined') career.pendingShootout = null;
  if (!Array.isArray(career.seasonArchive)) career.seasonArchive = [];
  if (!Array.isArray(career.transferNews)) career.transferNews = [];
  if (!Array.isArray(career.incomingOffers)) career.incomingOffers = [];
  if (!Array.isArray(career.manager?.trophies) && career.manager) career.manager.trophies = [];
  if (!career.cup) career.cup = initNationalCup(career);
  if (career.cup && !Array.isArray(career.cup.log)) career.cup.log = [];
  if (!career.europe) {
    career.europe = career.phase === 'SEASON'
      ? buildEuropeanCups(career)
      : { active: false, comps: { UCL: [], UEL: [], UECL: [] }, userComp: null, champions: { UCL: null, UEL: null, UECL: null } };
  }
  if (career.europe && !Array.isArray(career.europe.triggerRounds)) {
    career.europe.triggerRounds = [...EURO_TRIGGER_ROUNDS];
  }
  if (career.phase === 'SEASON') ensureBoardState(career);
  if (runWorldMigration || (career.dataVersion || 1) < 2) {
    for (const c of Object.values(career.clubs || {})) {
      ensureClubInfraState(c);
      ensureClubStaff(c);
      if (!c.setPieces) c.setPieces = { pen: null, fk: null, cor: null };
      if (Array.isArray(c.roster)) {
        c.roster.forEach(ensurePlayerFields);
        c.weeklyWageTotal = c.roster.reduce((s, p) => s + (p.sal || 0), 0);
      }
    }
    if (Array.isArray(career.freeAgents)) career.freeAgents.forEach(ensurePlayerFields);
    career.dataVersion = 2;
  } else {
    const userClub = career.clubs?.[career.userClubId];
    if (userClub) {
      ensureClubInfraState(userClub);
      ensureClubStaff(userClub);
      if (!userClub.setPieces) userClub.setPieces = { pen: null, fk: null, cor: null };
      if (userClub.roster) userClub.roster.forEach(ensurePlayerFields);
    }
  }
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

export function setClubSetPieceTakers({ pen, fk, cor } = {}) {
  if (!activeCareer) return;
  const club = activeCareer.clubs[activeCareer.userClubId];
  if (!club) return;
  if (!club.setPieces) club.setPieces = { pen: null, fk: null, cor: null };
  if (typeof pen !== 'undefined') club.setPieces.pen = pen || null;
  if (typeof fk !== 'undefined') club.setPieces.fk = fk || null;
  if (typeof cor !== 'undefined') club.setPieces.cor = cor || null;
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

export function getRenewalCost(player) {
  return Math.max(10000, Math.round(((player?.sal || 2000) * 4) / 1000) * 1000);
}

export async function renewPlayerContract(playerId, years = 2) {
  if (!activeCareer) return { ok: false, msg: 'Aucune carrière active.' };
  const club = getUserClub();
  const p = club?.roster?.find((x) => x.id === playerId);
  if (!p) return { ok: false, msg: 'Joueur introuvable.' };
  ensurePlayerFields(p);
  if (p.onLoanFrom) return { ok: false, msg: 'Impossible de prolonger un joueur en prêt.' };
  if (p.con >= 5) return { ok: false, msg: 'Contrat déjà au maximum (5 ans).' };

  const safeYrs = clamp(Number(years || 2), 1, 5 - p.con);
  const cost = Math.max(10000, Math.round((getRenewalCost(p) * (safeYrs / 2)) / 1000) * 1000);
  if (club.budget < cost) {
    return { ok: false, msg: `Budget insuffisant pour la prime (${Math.round(cost / 1000)} k€).` };
  }

  club.budget -= cost;
  p.con = Math.min(5, p.con + safeYrs);
  p.mor = Math.min(100, p.mor + 12);
  await saveActiveCareer();
  return { ok: true, msg: `${p.n} prolonge de +${safeYrs} an(s) (${p.con} ans · moral +12).` };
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
        compLabel: `${meta.icon} ${meta.name} · ${activeCareer.europe.roundName}`,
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
  const staffFx = getStaffEffects(club);
  const notes = [];

  club.roster.forEach((p, idx) => {
    ensurePlayerFields(p);
    if (p.inj > 0) return;
    const fitDelta = (plan === 'REST' ? 18 : (plan === 'FITNESS' ? 3 : 8)) + staffFx.extraFitRecovery;
    p.fit = clamp(p.fit + fitDelta, 45, 100);
    if (plan === 'REST') p.mor = clamp(p.mor + 2, 20, 100);

    const isFocus = p.id === career.focusPlayerId;
    const morMult = p.mor >= 80 ? 1.15 : (p.mor <= 45 ? 0.8 : 1.0);

    // Déblocage / passage Argent → Or indépendant du plafond OVR (un joueur à son pic peut maîtriser son trait)
    const traitGate = clamp(0.16 * infraBonus, 0.08, 0.30);
    if (Math.random() < traitGate) {
      const traitNote = maybeUnlockOrUpgradeTrait(p, { isFocus, trainPlan: plan, morale: p.mor ?? 75 });
      if (traitNote && (idx < 16 || isFocus)) notes.push(traitNote);
    }

    let statIdx = 2;
    if (p.pos === 'GK') statIdx = 4;
    else if (plan === 'FITNESS') statIdx = Math.random() < 0.6 ? 0 : 1;
    else if (plan === 'ATTACK') statIdx = 2;
    else if (plan === 'DEFENSE') statIdx = 3;
    else if (plan === 'TACTICAL') statIdx = ['DC', 'DG', 'DD', 'MDC'].includes(p.pos) ? 3 : 2;
    else statIdx = Math.floor(Math.random() * 4);

    const ageBase = p.age <= 23 ? 0.14 : (p.age <= 27 ? 0.07 : 0.02);
    const coachMult = 1 + getCoachProgBonus(club, statIdx);
    const progChance = ageBase * infraBonus * coachMult * morMult * (isFocus ? 2.2 : 1);
    const cap = p.stMax?.[statIdx] ?? 98;
    if (p.ovr < p.pot && p.st[statIdx] < cap && Math.random() < progChance) {
      p.st[statIdx] += 1;
      const avg = calcPlayerOvr(p.pos, p.st);
      if (avg > p.ovr && p.ovr < p.pot) {
        p.ovr += 1;
        p.val = calcPlayerValue(p.ovr, p.age, p.pot);
        p.sal = calcPlayerWage(p.ovr);
        if (idx < 16 || isFocus) notes.push(`${p.n} progresse (OVR ${p.ovr})`);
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
  const report = simulateInternationalBreak(activeCareer, doTacticalCamp);
  await saveActiveCareer();
  return report;
}

export async function dismissBreakReport() {
  if (!activeCareer) return;
  activeCareer.lastBreakReport = null;
  await saveActiveCareer();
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

function findPlayerByScorerEntry(club, s) {
  if (!club?.roster?.length || !s) return null;
  if (s.playerId) {
    const byId = club.roster.find((p) => p.id === s.playerId);
    if (byId) return byId;
  }
  const sName = String(s.name || '').trim().toLowerCase();
  if (!sName) return null;
  return club.roster.find((p) => {
    const full = (p.n || '').toLowerCase();
    const last = full.split(' ').slice(-1)[0];
    return full === sName || last === sName;
  }) || null;
}

function pickAssister(club, scorerId) {
  if (!club?.roster?.length) return null;
  const pool = club.roster.slice(0, 11).filter((p) => p.pos !== 'GK' && p.id !== scorerId);
  if (!pool.length) return null;
  const weighted = pool.map((p) => {
    const offFactor = clamp(((p.st?.[2] ?? p.ovr ?? 65) - 50) / 30, 0.5, 1.5);
    return { p, w: (ASSIST_POS_WEIGHTS[p.pos] || 1.0) * offFactor };
  });
  const total = weighted.reduce((s, x) => s + x.w, 0);
  let r = Math.random() * total;
  for (const item of weighted) { r -= item.w; if (r <= 0) return item.p; }
  return pool[0];
}

function creditSimulatedAiMatch(homeClub, awayClub, scorers) {
  homeClub?.roster?.slice(0, 11).forEach((p) => { ensurePlayerFields(p); p.gs[0] += 1; });
  awayClub?.roster?.slice(0, 11).forEach((p) => { ensurePlayerFields(p); p.gs[0] += 1; });
  if (!Array.isArray(scorers) || !scorers.length) return;
  for (const s of scorers) {
    const targetClub = s.side === 'away' ? awayClub : homeClub;
    const scorer = findPlayerByScorerEntry(targetClub, s);
    if (!scorer) continue;
    ensurePlayerFields(scorer);
    scorer.gs[1] += 1;
    if (Math.random() < 0.72) {
      const ast = pickAssister(targetClub, scorer.id);
      if (ast) {
        ensurePlayerFields(ast);
        ast.gs[2] += 1;
      }
    }
  }
}

function creditMatchGoalsAndAssists({ userClub, oppClub, hClub, aClub, scorers, simulated, playerStats, comp = 'LEAGUE' }) {
  if (simulated) {
    if (!Array.isArray(scorers)) return;
    for (const s of scorers) {
      if (!s) continue;
      const targetClub = s.side === 'away' ? aClub : hClub;
      const scorer = findPlayerByScorerEntry(targetClub, s);
      if (!scorer) continue;
      const sBucket = getCompStatsBucket(scorer, comp);
      sBucket[1] += 1;
      if (targetClub?.id === userClub?.id) scorer.mor = clamp(scorer.mor + 4, 20, 100);
      if (Math.random() < 0.72) {
        const ast = pickAssister(targetClub, scorer.id);
        if (ast) {
          const aBucket = getCompStatsBucket(ast, comp);
          aBucket[2] += 1;
          s.assist = ast.n.split(' ').slice(-1)[0];
          if (targetClub?.id === userClub?.id) ast.mor = clamp(ast.mor + 2, 20, 100);
        }
      }
    }
    return;
  }

  if (Array.isArray(scorers)) {
    for (const s of scorers) {
      if (!s) continue;
      const targetClub = s.team === 'away' ? oppClub : userClub;
      const scorer = findPlayerByScorerEntry(targetClub, s);
      if (!scorer) continue;
      const sBucket = getCompStatsBucket(scorer, comp);
      sBucket[1] += 1;
      if (targetClub?.id === userClub?.id) scorer.mor = clamp(scorer.mor + 4, 20, 100);
    }
  }

  if (playerStats && typeof playerStats === 'object') {
    for (const ps of Object.values(playerStats)) {
      if (!ps || !ps.assists) continue;
      const targetClub = ps.team === 'away' ? oppClub : userClub;
      if (!targetClub?.roster) continue;
      let target = targetClub.roster.find((p) => p.id === ps.id) || null;
      if (!target && ps.name) {
        const nm = String(ps.name).trim().toLowerCase();
        target = targetClub.roster.find((p) => {
          const full = (p.n || '').toLowerCase();
          return full === nm || full.split(' ').slice(-1)[0] === nm;
        }) || null;
      }
      if (target) {
        const aBucket = getCompStatsBucket(target, comp);
        aBucket[2] += ps.assists;
        if (targetClub.id === userClub?.id) target.mor = clamp(target.mor + 2, 20, 100);
      }
    }
  }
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
        const hc = career.clubs[shuffled[i]];
        const ac = career.clubs[shuffled[i + 1]];
        const res = simulateMatch(hc, ac, {});
        applyTableScore(lg, shuffled[i], shuffled[i + 1], res.hg, res.ag);
        creditSimulatedAiMatch(hc, ac, res.scorers);
      }
      sortTable(lg.table);
    }
  }
}

function applyCupEuroOutcome(career, comp, wonTie, penLabel = '', scoreText = '') {
  const userClub = career.clubs[career.userClubId];
  if (comp === 'EURO') {
    const res = resolveEuroMatch(career, wonTie);
    return `${res.note}${penLabel}`;
  }
  const cup = career.cup;
  if (!Array.isArray(cup.log)) cup.log = [];
  const oppClub = career.clubs?.[cup.opponentId];
  cup.log.push({
    stage: cup.stage,
    roundName: cup.roundName,
    oppId: cup.opponentId,
    oppName: oppClub?.name || 'Adversaire',
    oppShort: oppClub?.short || 'ADV',
    isHome: cup.isHome,
    score: `${scoreText}${penLabel}`,
    won: wonTie,
  });
  cup.pendingMatch = false;
  if (wonTie) {
    if (cup.stage >= 5) {
      cup.won = true;
      if (!Array.isArray(career.manager.trophies)) career.manager.trophies = [];
      career.manager.trophies.push(`Coupe Nationale (S${career.season})`);
      career.manager.rep = Math.min(99, Math.round(((career.manager.rep || 50) + 2) * 10) / 10);
      return `🏆 VAINQUEUR DE LA COUPE NATIONALE !${penLabel}`;
    }
    cup.stage += 1;
    cup.roundName = CUP_STAGE_NAMES[cup.stage] || 'Tour suivant';
    const c = career.countries[career.countryId];
    const pool = [...c.leagues[1].clubIds, ...c.leagues[2].clubIds].filter((id) => id !== userClub.id);
    cup.opponentId = pool[Math.floor(Math.random() * pool.length)];
    cup.isHome = Math.random() < 0.5;
    return `Qualifié pour : ${cup.roundName}${penLabel}`;
  }
  cup.eliminated = true;
  return `Éliminé de la Coupe Nationale.${penLabel}`;
}

function isShootoutOver(so) {
  const myLeft = Math.max(0, 5 - so.myKicks);
  const oppLeft = Math.max(0, 5 - so.oppKicks);
  if (so.myScore > so.oppScore + oppLeft) return { over: true, won: true };
  if (so.oppScore > so.myScore + myLeft) return { over: true, won: false };
  if (so.myKicks >= 5 && so.oppKicks >= 5 && so.myKicks === so.oppKicks && so.myScore !== so.oppScore) {
    return { over: true, won: so.myScore > so.oppScore };
  }
  if (so.myKicks >= 12 && so.oppKicks >= 12) {
    return { over: true, won: so.myGkOvr >= so.oppGkOvr };
  }
  return { over: false, won: false };
}

function applyOutcomeMoraleAndRep(career, userClub, outcome) {
  const repDelta = outcome === 'W' ? 0.35 : (outcome === 'D' ? 0.05 : -0.45);
  career.manager.rep = clamp(Math.round(((career.manager.rep || 50) + repDelta) * 10) / 10, 5, 99);
  userClub.roster.forEach((p, idx) => {
    ensurePlayerFields(p);
    if (idx < 11) {
      p.mor = clamp(p.mor + (outcome === 'W' ? 4 : outcome === 'L' ? -4 : 1), 20, 100);
    } else if (p.inj === 0) {
      p.mor = clamp(p.mor + (outcome === 'W' ? 2 : outcome === 'L' ? -3 : -1), 20, 100);
    }
  });
}

async function finalizeShootout(career, wonTie, myPen, oppPen) {
  const so = career.pendingShootout;
  if (!so) return null;
  const userClub = career.clubs[career.userClubId];
  const penLabel = ` (t.a.b. ${myPen}-${oppPen})`;
  const scoreTxt = career.lastMatchReport ? `${career.lastMatchReport.hg}-${career.lastMatchReport.ag}` : '0-0';
  const cupNote = applyCupEuroOutcome(career, so.comp, wonTie, penLabel, scoreTxt);
  const outcome = wonTie ? 'W' : 'L';
  applyOutcomeMoraleAndRep(career, userClub, outcome);

  if (career.lastMatchReport) {
    career.lastMatchReport.cupNote = cupNote;
    career.lastMatchReport.penScore = `${myPen}-${oppPen}`;
    career.lastMatchReport.outcome = outcome;
    career.lastMatchReport.seasonFinished = isSeasonOver(career) && !career.cup?.pendingMatch && !career.europe?.pendingMatch;
  }
  career.pendingShootout = null;
  await saveActiveCareer();
  return { won: wonTie, myPen, oppPen, cupNote };
}

function stepShootoutKick(so, dir) {
  const aiDir = PEN_DIRS[Math.floor(Math.random() * PEN_DIRS.length)];
  const matched = dir === aiDir;
  if (so.phase === 'SHOOT') {
    so.myKicks += 1;
    const chance = matched
      ? clamp(0.28 + (so.myAttOvr - so.oppGkOvr) * 0.008, 0.15, 0.55)
      : clamp(0.90 + (so.myAttOvr - so.oppGkOvr) * 0.004, 0.78, 0.96);
    const scored = Math.random() < chance;
    if (scored) so.myScore += 1;
    so.lastResult = scored ? '⚽ BUT !' : '🧤 Arrêt adverse !';
    so.log.push({ side: 'MY', scored, label: scored ? '⚽' : '✕' });
    const chk = isShootoutOver(so);
    if (chk.over) { so.finished = true; so.won = chk.won; }
    else so.phase = 'SAVE';
  } else {
    so.oppKicks += 1;
    const chance = matched
      ? clamp(0.28 + (so.oppAttOvr - so.myGkOvr) * 0.008, 0.14, 0.52)
      : clamp(0.88 + (so.oppAttOvr - so.myGkOvr) * 0.004, 0.75, 0.95);
    const scored = Math.random() < chance;
    if (scored) so.oppScore += 1;
    so.lastResult = scored ? 'But adverse…' : '🧤 ARRÊT !';
    so.log.push({ side: 'OPP', scored, label: scored ? '●' : '🛡️' });
    const chk = isShootoutOver(so);
    if (chk.over) { so.finished = true; so.won = chk.won; }
    else so.phase = 'SHOOT';
  }
}

export async function takeShootoutKick(dir) {
  if (!activeCareer?.pendingShootout) return null;
  const so = activeCareer.pendingShootout;
  stepShootoutKick(so, PEN_DIRS.includes(dir) ? dir : 'C');
  if (so.finished) {
    return finalizeShootout(activeCareer, so.won, so.myScore, so.oppScore);
  }
  await saveActiveCareer();
  return so;
}

export async function simulatePendingShootout() {
  if (!activeCareer?.pendingShootout) return null;
  const so = activeCareer.pendingShootout;
  while (!so.finished) {
    stepShootoutKick(so, PEN_DIRS[Math.floor(Math.random() * PEN_DIRS.length)]);
  }
  return finalizeShootout(activeCareer, so.won, so.myScore, so.oppScore);
}

export async function recordCareerMatchResult({
  homeId, awayId, hg, ag, scorers = [], playerStats = null, weather = 'CLEAR', simulated = false,
  injuries = [], cards = [], comp = 'LEAGUE',
}) {
  if (!activeCareer) return null;
  ensureCareerFields(activeCareer);
  const userLg = getUserLeague();
  const userClub = getUserClub();
  const hClub = activeCareer.clubs[homeId];
  const aClub = activeCareer.clubs[awayId];
  const isHome = homeId === userClub.id;
  const oppClub = isHome ? aClub : hClub;
  const myG = isHome ? hg : ag;
  const opG = isHome ? ag : hg;

  let cupNote = '';
  let penScore = '';
  let otherResults = [];
  let roundNum = activeCareer.roundIdx + 1;
  let outcome = myG > opG ? 'W' : (myG < opG ? 'L' : 'D');
  let shootoutPending = false;

  if (comp === 'EURO' || comp === 'CUP') {
    if (myG === opG) {
      const myGkOvr = userClub.roster[0]?.st?.[4] || userClub.roster[0]?.ovr || 68;
      const oppGkOvr = oppClub?.roster?.[0]?.st?.[4] || oppClub?.roster?.[0]?.ovr || 68;
      const myAttOvr = userClub.roster[9]?.st?.[2] || userClub.roster[9]?.ovr || 68;
      const oppAttOvr = oppClub?.roster?.[9]?.st?.[2] || oppClub?.roster?.[9]?.ovr || 68;
      const so = {
        comp, homeId, awayId, oppName: oppClub?.name || 'Adversaire',
        myGkOvr, oppGkOvr, myAttOvr, oppAttOvr,
        myScore: 0, oppScore: 0, myKicks: 0, oppKicks: 0,
        phase: 'SHOOT', lastResult: 'Choisis où frapper !', log: [], finished: false, won: false,
      };
      if (simulated) {
        while (!so.finished) stepShootoutKick(so, PEN_DIRS[Math.floor(Math.random() * PEN_DIRS.length)]);
        outcome = so.won ? 'W' : 'L';
        penScore = `${so.myScore}-${so.oppScore}`;
        cupNote = applyCupEuroOutcome(activeCareer, comp, so.won, ` (t.a.b. ${penScore})`, `${myG}-${opG}`);
      } else {
        activeCareer.pendingShootout = so;
        shootoutPending = true;
        cupNote = 'Égalité ! Séance de tirs au but à jouer.';
      }
    } else {
      cupNote = applyCupEuroOutcome(activeCareer, comp, myG > opG, '', `${myG}-${opG}`);
    }
  } else {
    const rf = activeCareer.roundFixtures[activeCareer.roundIdx];
    roundNum = rf?.round || activeCareer.roundIdx + 1;
    applyTableScore(userLg, homeId, awayId, hg, ag);
    if (rf) {
      for (const [h, a] of rf.pairs) {
        if (h === homeId && a === awayId) continue;
        const hc = activeCareer.clubs[h];
        const ac = activeCareer.clubs[a];
        const res = simulateMatch(hc, ac, { weather: rf.weather });
        applyTableScore(userLg, h, a, res.hg, res.ag);
        creditSimulatedAiMatch(hc, ac, res.scorers);
        otherResults.push({ homeShort: hc.short, awayShort: ac.short, hg: res.hg, ag: res.ag });
      }
    }
    sortTable(userLg.table);
    simulateOtherLeaguesRound(activeCareer);
    activeCareer.roundIdx += 1;

    if (activeCareer.phase === 'SEASON') {
      const cup = activeCareer.cup;
      if (cup?.active && !cup.eliminated && !cup.won && cup.triggerRounds?.includes(activeCareer.roundIdx)) cup.pendingMatch = true;
      const euro = activeCareer.europe;
      if (euro?.active && !euro.eliminated && !euro.won && (euro.triggerRounds || EURO_TRIGGER_ROUNDS).includes(activeCareer.roundIdx)) euro.pendingMatch = true;
      if ([8, 16, 25].includes(activeCareer.roundIdx)) activeCareer.pendingBreak = true;
    }
  }

  if (userClub.adaptLeft > 0) userClub.adaptLeft = Math.max(0, userClub.adaptLeft - 1);
  if (!shootoutPending) applyOutcomeMoraleAndRep(activeCareer, userClub, outcome);

  userClub.roster.forEach((p, idx) => {
    const bucket = getCompStatsBucket(p, comp);
    if (p.inj > 0) p.inj = Math.max(0, p.inj - 1);
    if (p.sus > 0) p.sus = Math.max(0, p.sus - 1);
    if (idx < 11) { bucket[0] += 1; p.fit = clamp(p.fit - 8, 40, 100); }
    else { p.fit = clamp(p.fit + 9, 40, 100); }
  });
  oppClub?.roster?.slice(0, 11).forEach((p) => { getCompStatsBucket(p, comp)[0] += 1; });

  creditMatchGoalsAndAssists({ userClub, oppClub, hClub, aClub, scorers, simulated, playerStats, comp });

  for (const inj of injuries) {
    const p = userClub.roster.find((x) => x.id === inj.playerId);
    if (p) { p.inj = inj.weeks; p.mor = clamp((p.mor ?? 75) - 6, 20, 100); }
  }
  for (const cd of cards) {
    const p = userClub.roster.find((x) => x.id === cd.playerId);
    if (!p) continue;
    const bucket = getCompStatsBucket(p, comp);
    if (cd.type === 'R') { p.sus = 1; bucket[5] += 1; }
    else { p.yc += 1; bucket[4] += 1; if (p.yc >= 5) { p.yc = 0; p.sus = 1; } }
  }

  runAiTransferTick(activeCareer);
  rollIncomingOfferForUser(activeCareer);
  const boardStatus = !shootoutPending ? updateBoardAfterMatch(activeCareer, { outcome, comp }) : null;
  if (boardStatus?.sacked && !activeCareer.sackedOffers) {
    activeCareer.sackedOffers = getReboundClubOffers(activeCareer);
  }

  const trainingNotes = applyWeeklyTraining(activeCareer);
  const traitNotes = buildTraitMatchNotes(userClub, { scorers, playerStats, outcome, isHome, simulated });
  const finance = applyWeeklyFinance(activeCareer, isHome);
  const finishedIntro = activeCareer.phase === 'INTRO' && activeCareer.roundIdx >= activeCareer.roundFixtures.length;
  const seasonFinished = !shootoutPending && isSeasonOver(activeCareer) && !activeCareer.cup?.pendingMatch && !activeCareer.europe?.pendingMatch;

  const report = {
    season: activeCareer.season, comp, round: roundNum,
    homeName: hClub?.name || homeId, awayName: aClub?.name || awayId,
    homeShort: hClub?.short || 'DOM', awayShort: aClub?.short || 'EXT',
    homeShirt: hClub?.homeKit?.shirt || '#1d4ed8', homeNum: hClub?.homeKit?.num || '#ffffff',
    awayShirt: aClub?.homeKit?.shirt || '#b91c1c', awayNum: aClub?.homeKit?.num || '#ffffff',
    hg, ag, weather, simulated, scorers, injuries, cards, otherResults, finishedIntro,
    seasonFinished, trainingNotes, traitNotes, cupNote, penScore, finance, outcome,
    boardDelta: boardStatus?.delta ?? 0,
    boardWarning: Boolean(boardStatus?.warning),
    boardSacked: Boolean(boardStatus?.sacked),
  };
  activeCareer.lastMatchReport = report;
  activeCareer.lastBreakReport = null;
  activeCareer.history.unshift({
    s: activeCareer.season, r: comp === 'CUP' ? 'C' : (comp === 'EURO' ? 'E' : report.round),
    h: hClub?.short || 'DOM', a: aClub?.short || 'EXT', hg, ag,
  });
  if (activeCareer.history.length > 40) activeCareer.history.pop();

  await saveActiveCareer();
  return report;
}

export async function confirmSackedReboundClub(chosenClubId) {
  if (!activeCareer?.clubs?.[chosenClubId]) return null;
  const nextClub = activeCareer.clubs[chosenClubId];
  activeCareer.userClubId = chosenClubId;
  activeCareer.countryId = nextClub.country;
  activeCareer.div = nextClub.div;
  activeCareer.incomingOffers = [];
  activeCareer.transferOffers = {};
  activeCareer.sackedOffers = null;
  activeCareer.board = {
    season: activeCareer.season || 1,
    targetRank: nextClub.div === 2 ? 8 : 12,
    label: 'Redresser le club et regagner la confiance',
    confidence: 65,
    warningSent: false,
    sacked: false,
    lastDelta: 0,
  };
  const lg = getUserLeague();
  if (lg) {
    const rf = activeCareer.roundFixtures?.[activeCareer.roundIdx];
    if (!rf || !rf.pairs.some(([h, a]) => h === chosenClubId || a === chosenClubId)) {
      const others = lg.clubIds.filter((id) => id !== chosenClubId);
      const opp = others[Math.floor(Math.random() * others.length)];
      if (rf) rf.pairs.push([chosenClubId, opp]);
    }
  }
  await saveActiveCareer();
  return activeCareer;
}

export async function simulateNextCareerMatch() {
  const fix = getNextFixture();
  if (!fix) return null;
  const sim = simulateMatch(fix.homeClub, fix.awayClub, { weather: fix.weather });
  const myInjuries = fix.isHome ? sim.injuries : [];
  const myCards = fix.isHome ? sim.cards : [];
  return recordCareerMatchResult({
    homeId: fix.homeId, awayId: fix.awayId, hg: sim.hg, ag: sim.ag,
    scorers: sim.scorers, weather: sim.weather, simulated: true,
    injuries: myInjuries, cards: myCards, comp: fix.comp,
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
  activeCareer.lastBreakReport = null;
  activeCareer.pendingShootout = null;
  activeCareer.scoutsUsedThisWeek = 0;
  activeCareer.incomingOffers = [];
  activeCareer.sackedOffers = null;
  activeCareer.board = null;
  activeCareer.cup = initNationalCup(activeCareer);
  activeCareer.europe = buildEuropeanCups(activeCareer);
  ensureBoardState(activeCareer);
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
  activeCareer.pendingShootout = null;
  activeCareer.lastBreakReport = null;
  activeCareer.incomingOffers = [];
  activeCareer.sackedOffers = null;
  activeCareer.board = null;
  ensureBoardState(activeCareer);
  await saveActiveCareer();
  return activeCareer;
}

export function getCareerGlobalStats() {
  return getGlobalStats(activeCareer);
}

export function toEngineTeamPayload(club) {
  const ovr = computeTeamOvr(club);
  const mapPlayer = (p, i, isBench) => ({
    id: p.id, name: p.n.split(' ').slice(-1)[0], num: p.num, ovr: p.ovr,
    role: isBench ? 'SUB' : p.pos, naturalRole: p.pos, trait: normalizeTrait(p.trait),
    fit: p.fit ?? 100,
    stats: {
      speed: p.st[0], strength: p.st[1], offense: p.st[2], defense: p.st[3], gk: p.st[4],
      pace: p.st[0], shooting: p.st[2], passing: p.st[2], defending: p.st[3],
    },
    _idx: i,
  });
  return {
    id: club.id, name: club.name, short: club.short, ovr,
    formation: club.form, stratIdx: club.stratIdx,
    homeKit: club.homeKit, awayKit: club.awayKit, adaptLeft: club.adaptLeft || 0,
    setPieces: club.setPieces || { pen: null, fk: null, cor: null },
    pitch: club.roster.slice(0, 11).map((p, i) => mapPlayer(p, i, false)),
    bench: club.roster.slice(11, 16).map((p, i) => mapPlayer(p, i, true)),
  };
}
