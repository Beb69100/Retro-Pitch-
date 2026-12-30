import { COUNTRY_ORDER, NAME_POOLS } from '../data/countries.js';
import {
  computeTeamOvr,
  calcPlayerValue,
  calcPlayerWage,
  generatePlayerStats,
  generatePlayerStatCaps,
  ensureClubInfraState,
} from './generator.js';
import { getWeeklyStaffWage, getExtraScoutObs } from './staff.js';
import { normalizeTrait } from './traits.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const normTxt = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const ALL_POSITIONS = ['ALL', 'GK', 'DG', 'DC', 'DD', 'MDC', 'MC', 'MOC', 'AG', 'AD', 'BU'];

export const STAT_FILTER_DEFS = [
  { key: 'spd', idx: 0, label: 'Vitesse' },
  { key: 'str', idx: 1, label: 'Force' },
  { key: 'off', idx: 2, label: 'Offensif' },
  { key: 'def', idx: 3, label: 'Défensif' },
  { key: 'gk', idx: 4, label: 'Gardien' },
];

// =========================================================================
// FENÊTRES DE MERCATO
// =========================================================================
export function isTransferWindowOpen(career) {
  if (!career || career.phase === 'INTRO') return false;
  const r = career.roundIdx || 0;
  return r <= 2 || (r >= 17 && r <= 20);
}

export function getWindowLabel(career) {
  if (!career || career.phase === 'INTRO') return 'Fermé (Intro)';
  const r = career.roundIdx || 0;
  if (r <= 2) return 'Mercato d\'été OUVERT';
  if (r >= 17 && r <= 20) return 'Mercato d\'hiver OUVERT';
  return 'Mercato fermé (Joueurs libres uniquement)';
}

// =========================================================================
// SCOUTING & BROUILLARD
// =========================================================================
export function getScoutsMaxPerWeek(club) {
  const lvl = club?.infra?.scouting || 1;
  return 1 + lvl + getExtraScoutObs(club);
}

export function getScoutsRemaining(career) {
  const club = career.clubs[career.userClubId];
  const max = getScoutsMaxPerWeek(club);
  const used = career.scoutsUsedThisWeek || 0;
  return Math.max(0, max - used);
}

export function isPlayerRevealed(player) {
  return Boolean(player && (player.known || (player.sc || 0) >= 100));
}

export function getScoutedOvrDisplay(player, userClub) {
  if (!player) return '?';
  if (isPlayerRevealed(player)) return `${player.ovr}`;
  const lvl = userClub?.infra?.scouting || 1;
  const spread = Math.max(2, 7 - lvl);
  const lo = Math.max(45, player.ovr - spread);
  const hi = Math.min(96, player.ovr + spread);
  return `${lo}–${hi}`;
}

export function scoutPlayer(career, playerId) {
  if (getScoutsRemaining(career) <= 0) {
    return { ok: false, msg: 'Plus d\'observations disponibles cette semaine.' };
  }
  const target = findPlayerInWorld(career, playerId);
  if (!target) return { ok: false, msg: 'Joueur introuvable.' };
  target.player.known = true;
  target.player.sc = 100;
  career.scoutsUsedThisWeek = (career.scoutsUsedThisWeek || 0) + 1;
  return { ok: true, msg: `${target.player.n} observé : OVR ${target.player.ovr}.` };
}

function findPlayerInWorld(career, playerId) {
  if (career.freeAgents) {
    const fa = career.freeAgents.find((p) => p.id === playerId);
    if (fa) return { player: fa, club: null };
  }
  for (const club of Object.values(career.clubs)) {
    const p = club.roster.find((x) => x.id === playerId);
    if (p) return { player: p, club };
  }
  return null;
}

// =========================================================================
// SALAIRES EFFECTIFS (AVEC PART DE SALAIRE EN PRÊT)
// =========================================================================
export function getEffectiveWage(player) {
  if (!player) return 0;
  const base = player.sal || 0;
  if (player.onLoanFrom) {
    const share = typeof player.loanWageShare === 'number' ? clamp(player.loanWageShare, 0.25, 1) : 1;
    return Math.round(base * share);
  }
  return base;
}

function recalcWages(club) {
  if (!club?.roster) return;
  club.weeklyWageTotal = club.roster.reduce((s, p) => s + getEffectiveWage(p), 0);
}

// =========================================================================
// JOUEURS LIBRES (SANS CONTRAT)
// =========================================================================
export function ensureFreeAgents(career) {
  if (!career.freeAgents || career.freeAgents.length < 6) {
    career.freeAgents = career.freeAgents || [];
    const positions = ['GK', 'DC', 'DG', 'DD', 'MDC', 'MC', 'MOC', 'AG', 'AD', 'BU'];
    while (career.freeAgents.length < 14) {
      const cid = pick(COUNTRY_ORDER);
      const pool = NAME_POOLS[cid] || NAME_POOLS.FRA;
      const pos = pick(positions);
      const age = randInt(19, 34);
      const ovr = randInt(58, 76);
      const pot = clamp(ovr + (age <= 22 ? randInt(4, 12) : 0), ovr, 86);
      const st = generatePlayerStats(pos, ovr);
      const stMax = generatePlayerStatCaps(pos, st, ovr, pot);
      const val = calcPlayerValue(ovr, age, pot);
      const sal = calcPlayerWage(ovr);
      career.freeAgents.push({
        id: `fa_${Date.now()}_${Math.floor(Math.random() * 99999)}`,
        n: `${pick(pool.first)} ${pick(pool.last)}`,
        num: randInt(12, 49),
        pos,
        age,
        ret: randInt(34, 39),
        ovr,
        pot,
        st,
        stMax,
        attrV: 2,
        econV: 3,
        val,
        sal,
        con: 0,
        fit: 92,
        mor: 75,
        inj: 0,
        yc: 0,
        sus: 0,
        known: false,
        sc: 0,
        gs: [0, 0, 0, 0, 0, 0, 0],
      });
    }
  }
  return career.freeAgents;
}

// =========================================================================
// RECHERCHE AVANCÉE & TRIS
// =========================================================================
export function getBuyPrice(player) {
  return Math.round(((player?.val || 0) * 1.1) / 10000) * 10000;
}

export function searchMarketPlayers(career, {
  pos = 'ALL',
  maxPrice = 999999999,
  maxAge = 99,
  minOvr = 0,
  statKey = 'NONE',
  statMin = 0,
  onlyKnown = false,
  onlyLoanable = false,
  trait = 'ALL',
  sortBy = 'VAL_DESC',
  query = '',
} = {}) {
  const q = normTxt(query.trim());
  const userClubId = career.userClubId;
  const statDef = statKey !== 'NONE' && statMin > 0
    ? STAT_FILTER_DEFS.find((d) => d.key === statKey) || null
    : null;
  const results = [];

  for (const club of Object.values(career.clubs)) {
    if (club.id === userClubId) continue;
    for (const p of club.roster) {
      if (pos !== 'ALL' && p.pos !== pos) continue;
      if (getBuyPrice(p) > maxPrice) continue;
      if ((p.age || 25) > maxAge) continue;
      const revealed = isPlayerRevealed(p);
      if (onlyKnown && !revealed) continue;
      if (minOvr > 0 && (!revealed || p.ovr < minOvr)) continue;
      if (statDef && (!revealed || (p.st?.[statDef.idx] ?? 0) < statMin)) continue;
      if (onlyLoanable && !getLoanEligibility(career, p, club).ok) continue;
      if (trait !== 'ALL') {
        if (!revealed) continue;
        const pTrait = normalizeTrait(p.trait);
        if (trait === 'ANY' && !pTrait) continue;
        if (trait !== 'ANY' && pTrait?.id !== trait) continue;
      }
      if (q && !normTxt(p.n).includes(q) && !normTxt(club.name).includes(q)) continue;
      results.push({ player: p, club, revealed });
    }
  }

  results.sort((a, b) => {
    if (sortBy === 'VAL_ASC') return (a.player.val || 0) - (b.player.val || 0);
    if (sortBy === 'OVR_DESC') {
      if (a.revealed !== b.revealed) return a.revealed ? -1 : 1;
      if (a.revealed && b.revealed && b.player.ovr !== a.player.ovr) return b.player.ovr - a.player.ovr;
      return (b.player.val || 0) - (a.player.val || 0);
    }
    if (sortBy === 'AGE_ASC') return (a.player.age - b.player.age) || ((b.player.val || 0) - (a.player.val || 0));
    if (sortBy === 'AGE_DESC') return (b.player.age - a.player.age) || ((b.player.val || 0) - (a.player.val || 0));
    return (b.player.val || 0) - (a.player.val || 0);
  });

  return results.slice(0, 50);
}

// =========================================================================
// ACHATS & PRÊTS NÉGOCIABLES
// =========================================================================
export function getLoanEligibility(career, player, seller) {
  const userClub = career?.clubs?.[career.userClubId];
  if (!userClub || !seller || !player) return { ok: false, reason: 'Données invalides.' };
  if (player.age > 23) return { ok: false, reason: 'Les clubs ne prêtent que les jeunes de 23 ans ou moins.' };
  if (player.ovr >= 82) return { ok: false, reason: `${player.n} est une star mondiale : non disponible en prêt.` };
  if (seller.roster.length <= 16) return { ok: false, reason: `${seller.name} refuse de prêter (effectif trop court).` };
  if (player.pos === 'GK' && seller.roster.filter((x) => x.pos === 'GK').length <= 1) {
    return { ok: false, reason: `${seller.name} ne peut pas prêter son unique gardien.` };
  }
  const idx = seller.roster.findIndex((x) => x.id === player.id);
  const sellerOvr = computeTeamOvr(seller);
  const userOvr = computeTeamOvr(userClub);
  if ((idx >= 0 && idx < 11) || player.ovr >= sellerOvr - 1) {
    return { ok: false, reason: `${player.n} est un titulaire/cadre de ${seller.name} : prêt refusé.` };
  }
  if (player.ovr > userOvr + 6) {
    return { ok: false, reason: `${player.n} vise un club d'un niveau plus proche (écart de note trop grand).` };
  }
  return { ok: true, reason: '' };
}

export function getBaseLoanFee(player) {
  return Math.max(40000, Math.round(((player?.val || 0) * 0.14) / 10000) * 10000);
}

function calcLoanOptionPrice(player, optionMult = 1.15) {
  return Math.max(120000, Math.round(((player?.val || 0) * optionMult) / 10000) * 10000);
}

function scoreLoanTerms(player, userOvr, { feeMult = 1.0, wageShare = 0.75, hasOption = false, optionMult = 1.15 }) {
  const gap = (player?.ovr || 65) - userOvr;
  let score = 62;
  score += (feeMult - 1.0) * 75;
  score += (wageShare - 0.75) * 80;
  if (hasOption) score += clamp((optionMult - 1.05) * 55, -20, 18) - 4;
  if (gap > 2) score -= (gap - 2) * 3.5;
  else if (gap < 0) score += 6;
  return clamp(Math.round(score), 0, 100);
}

export function evaluateLoanOffer(career, player, seller, terms = {}) {
  const elig = getLoanEligibility(career, player, seller);
  const userClub = career?.clubs?.[career.userClubId];
  const feeMult = clamp(Number(terms.feeMult ?? 1.0), 0.5, 1.5);
  const wageShare = clamp(Number(terms.wageShare ?? 0.75), 0.5, 1.0);
  const hasOption = Boolean(terms.hasOption);
  const optionMult = clamp(Number(terms.optionMult ?? 1.15), 0.9, 1.45);
  const baseFee = getBaseLoanFee(player);
  const loanFee = Math.max(30000, Math.round((baseFee * feeMult) / 10000) * 10000);
  const weeklyWagePaid = Math.round((player?.sal || 0) * wageShare);
  const optionPrice = hasOption ? calcLoanOptionPrice(player, optionMult) : 0;

  if (!elig.ok || !userClub) {
    return {
      ok: false, reason: elig.reason, loanFee, wageShare, weeklyWagePaid,
      hasOption, optionPrice, feeMult, optionMult, score: 0,
      verdict: 'REFUSED', verdictLabel: 'Non éligible', counterTerms: null,
    };
  }

  const userOvr = computeTeamOvr(userClub);
  const score = scoreLoanTerms(player, userOvr, { feeMult, wageShare, hasOption, optionMult });
  const verdict = score >= 76 ? 'VERY_LIKELY' : score >= 62 ? 'LIKELY' : score >= 46 ? 'HARD' : 'UNLIKELY';
  const verdictLabel = verdict === 'VERY_LIKELY'
    ? 'Très favorable'
    : verdict === 'LIKELY'
      ? 'Accord probable'
      : verdict === 'HARD'
        ? 'Négociation serrée'
        : 'Refus probable';

  let counterTerms = null;
  if (score < 62) {
    let cFee = feeMult;
    let cWage = wageShare;
    let cOpt = optionMult;
    let cScore = score;
    if (cWage < 0.75) { cWage = 0.75; cScore = scoreLoanTerms(player, userOvr, { feeMult: cFee, wageShare: cWage, hasOption, optionMult: cOpt }); }
    if (cScore < 62 && cFee < 1.0) { cFee = 1.0; cScore = scoreLoanTerms(player, userOvr, { feeMult: cFee, wageShare: cWage, hasOption, optionMult: cOpt }); }
    if (cScore < 62 && hasOption && cOpt < 1.2) { cOpt = 1.2; cScore = scoreLoanTerms(player, userOvr, { feeMult: cFee, wageShare: cWage, hasOption, optionMult: cOpt }); }
    if (cScore < 62 && cWage < 1.0) { cWage = 1.0; cScore = scoreLoanTerms(player, userOvr, { feeMult: cFee, wageShare: cWage, hasOption, optionMult: cOpt }); }
    if (cScore < 62 && cFee < 1.25) { cFee = 1.25; cScore = scoreLoanTerms(player, userOvr, { feeMult: cFee, wageShare: cWage, hasOption, optionMult: cOpt }); }
    if (cScore < 62 && hasOption && cOpt < 1.35) { cOpt = 1.35; cScore = scoreLoanTerms(player, userOvr, { feeMult: cFee, wageShare: cWage, hasOption, optionMult: cOpt }); }
    if (cScore < 62 && cFee < 1.45) { cFee = 1.45; }
    counterTerms = {
      feeMult: cFee,
      wageShare: cWage,
      hasOption,
      optionMult: cOpt,
      loanFee: Math.max(30000, Math.round((baseFee * cFee) / 10000) * 10000),
      weeklyWagePaid: Math.round((player?.sal || 0) * cWage),
      optionPrice: hasOption ? calcLoanOptionPrice(player, cOpt) : 0,
    };
  }

  return {
    ok: true, reason: '', loanFee, wageShare, weeklyWagePaid,
    hasOption, optionPrice, feeMult, optionMult, score, verdict, verdictLabel, counterTerms,
  };
}

export function buyPlayer(career, playerId, fromClubId) {
  if (!isTransferWindowOpen(career)) return { ok: false, msg: 'Le mercato est actuellement fermé.' };
  const userClub = career.clubs[career.userClubId];
  const seller = career.clubs[fromClubId];
  if (!userClub || !seller) return { ok: false, msg: 'Club introuvable.' };
  if (userClub.budget < 0) return { ok: false, msg: 'Budget dans le rouge : vends un joueur d\'abord.' };
  if (seller.roster.length <= 16) return { ok: false, msg: `${seller.name} refuse de vendre (effectif trop court).` };

  const idx = seller.roster.findIndex((p) => p.id === playerId);
  if (idx < 0) return { ok: false, msg: 'Joueur introuvable.' };
  const player = seller.roster[idx];
  if (player.pos === 'GK' && seller.roster.filter((x) => x.pos === 'GK').length <= 1) {
    return { ok: false, msg: `${seller.name} refuse de vendre son unique gardien.` };
  }

  const price = getBuyPrice(player);
  if (userClub.budget < price) return { ok: false, msg: `Budget insuffisant (${(price / 1e6).toFixed(2)} M€ requis).` };

  seller.roster.splice(idx, 1);
  player.known = true;
  player.sc = 100;
  player.con = 3;
  delete player.onLoanFrom;
  delete player.loanWageShare;
  delete player.loanOption;
  userClub.roster.push(player);

  userClub.budget -= price;
  seller.budget += price;
  recalcWages(userClub);
  recalcWages(seller);
  return { ok: true, msg: `${player.n} rejoint ${userClub.name} pour ${(price / 1e6).toFixed(2)} M€ !` };
}

export function loanPlayer(career, playerId, fromClubId, terms = null, opts = {}) {
  if (!isTransferWindowOpen(career)) return { ok: false, status: 'REJECTED', msg: 'Le mercato est actuellement fermé.' };
  const userClub = career.clubs[career.userClubId];
  const seller = career.clubs[fromClubId];
  if (!userClub || !seller) return { ok: false, status: 'REJECTED', msg: 'Club introuvable.' };
  if (userClub.budget < 0) return { ok: false, status: 'REJECTED', msg: 'Budget dans le rouge : impossible d\'emprunter.' };

  const idx = seller.roster.findIndex((p) => p.id === playerId);
  if (idx < 0) return { ok: false, status: 'REJECTED', msg: 'Joueur introuvable.' };
  const player = seller.roster[idx];

  const effTerms = terms || { feeMult: 1.0, wageShare: 1.0, hasOption: false, optionMult: 1.15 };
  const ev = evaluateLoanOffer(career, player, seller, effTerms);
  if (!ev.ok) return { ok: false, status: 'REJECTED', msg: ev.reason };

  if (userClub.budget < ev.loanFee) {
    return { ok: false, status: 'REJECTED', msg: `Frais de prêt trop élevés (${(ev.loanFee / 1e6).toFixed(2)} M€ requis).` };
  }

  const accepted = opts.forceAccept || ev.score >= 62 || (ev.score >= 46 && Math.random() < 0.45);
  if (!accepted) {
    return {
      ok: false,
      status: 'COUNTER',
      msg: `${seller.name} trouve l'offre trop juste et propose une contre-offre.`,
      counterTerms: ev.counterTerms,
    };
  }

  seller.roster.splice(idx, 1);
  player.known = true;
  player.sc = 100;
  player.onLoanFrom = fromClubId;
  player.loanWageShare = ev.wageShare;
  if (ev.hasOption && ev.optionPrice > 0) player.loanOption = ev.optionPrice;
  else delete player.loanOption;
  userClub.roster.push(player);

  userClub.budget -= ev.loanFee;
  seller.budget += ev.loanFee;
  recalcWages(userClub);
  recalcWages(seller);

  const optTxt = ev.hasOption ? ` · option ${(ev.optionPrice / 1e6).toFixed(2)} M€` : '';
  return {
    ok: true,
    status: 'ACCEPTED',
    msg: `${player.n} arrive en prêt (${Math.round(ev.wageShare * 100)}% sal.${optTxt}) pour ${(ev.loanFee / 1e6).toFixed(2)} M€ !`,
  };
}

export function exerciseLoanOption(career, playerId) {
  const userClub = career.clubs[career.userClubId];
  if (!userClub) return { ok: false, msg: 'Club introuvable.' };
  const player = userClub.roster.find((p) => p.id === playerId);
  if (!player || !player.onLoanFrom || !player.loanOption) {
    return { ok: false, msg: 'Aucune option d\'achat sur ce joueur.' };
  }
  const price = player.loanOption;
  if (userClub.budget < price) {
    return { ok: false, msg: `Budget insuffisant (${(price / 1e6).toFixed(2)} M€ requis).` };
  }
  const seller = career.clubs[player.onLoanFrom];
  userClub.budget -= price;
  if (seller) seller.budget += price;

  delete player.onLoanFrom;
  delete player.loanWageShare;
  delete player.loanOption;
  player.con = 3;
  player.mor = clamp((player.mor ?? 75) + 8, 20, 100);
  recalcWages(userClub);
  return { ok: true, msg: `Option d'achat levée : ${player.n} est transféré définitivement pour ${(price / 1e6).toFixed(2)} M€ !` };
}

export function signFreeAgent(career, playerId) {
  const userClub = career.clubs[career.userClubId];
  if (!userClub) return { ok: false, msg: 'Club introuvable.' };
  if (userClub.budget < 0) return { ok: false, msg: 'Budget dans le rouge : dégraisse d\'abord.' };
  const list = ensureFreeAgents(career);
  const idx = list.findIndex((p) => p.id === playerId);
  if (idx < 0) return { ok: false, msg: 'Joueur libre introuvable.' };
  const player = list.splice(idx, 1)[0];
  player.known = true;
  player.sc = 100;
  player.con = 2;
  userClub.roster.push(player);
  if (career.focusPlayerId === playerId) career.focusPlayerId = null;
  recalcWages(userClub);
  return { ok: true, msg: `${player.n} signe gratuitement (salaire ${(player.sal / 1000).toFixed(1)} k€/sem) !` };
}

// =========================================================================
// RÉSILIATION DE CONTRAT
// =========================================================================
export function getReleaseCompensation(player) {
  if (!player || player.onLoanFrom) return 0;
  const con = player.con ?? 0;
  if (con <= 0) return 0;
  return Math.max(10000, Math.round(((player.sal || 2000) * 16 * con) / 10000) * 10000);
}

export function releasePlayer(career, playerId) {
  const userClub = career.clubs[career.userClubId];
  if (!userClub) return { ok: false, msg: 'Club introuvable.' };
  if (userClub.roster.length <= 16) return { ok: false, msg: 'Impossible de libérer : minimum 16 joueurs requis.' };

  const idx = userClub.roster.findIndex((p) => p.id === playerId);
  if (idx < 0) return { ok: false, msg: 'Joueur introuvable.' };
  const player = userClub.roster[idx];
  if (player.onLoanFrom) return { ok: false, msg: 'Impossible de résilier le contrat d\'un joueur en prêt.' };
  if (player.pos === 'GK' && userClub.roster.filter((x) => x.pos === 'GK').length <= 1) {
    return { ok: false, msg: 'Impossible de libérer ton dernier gardien.' };
  }

  const comp = getReleaseCompensation(player);
  if (userClub.budget < comp) {
    return { ok: false, msg: `Budget insuffisant pour l'indemnité (${(comp / 1e6).toFixed(2)} M€ requis).` };
  }

  userClub.roster.splice(idx, 1);
  userClub.budget -= comp;
  if (career.focusPlayerId === playerId) career.focusPlayerId = null;
  if (career.transferOffers) delete career.transferOffers[playerId];

  player.con = 0;
  player.known = true;
  player.sc = 100;
  career.freeAgents = career.freeAgents || [];
  career.freeAgents.unshift(player);

  recalcWages(userClub);
  const compTxt = comp > 0 ? ` (indemnité ${(comp / 1e6).toFixed(2)} M€)` : ' (sans indemnité)';
  return { ok: true, msg: `Contrat de ${player.n} résilié${compTxt}.` };
}

// =========================================================================
// VENTE PAR OFFRES DE CLUBS MULTIPLES
// =========================================================================
export function getPlayerTransferOffers(career, playerId) {
  if (!career?.transferOffers || !playerId) return [];
  return Array.isArray(career.transferOffers[playerId]) ? career.transferOffers[playerId] : [];
}

export function requestTransferOffers(career, playerId) {
  if (!isTransferWindowOpen(career)) return { ok: false, offers: [], msg: 'Ventes possibles uniquement pendant le mercato.' };
  const userClub = career.clubs[career.userClubId];
  if (!userClub) return { ok: false, offers: [], msg: 'Club introuvable.' };
  if (userClub.roster.length <= 16) return { ok: false, offers: [], msg: 'Impossible de vendre : minimum 16 joueurs requis.' };

  const player = userClub.roster.find((p) => p.id === playerId);
  if (!player) return { ok: false, offers: [], msg: 'Joueur introuvable.' };
  if (player.onLoanFrom) return { ok: false, offers: [], msg: 'Impossible de vendre un joueur prêté.' };
  if (player.pos === 'GK' && userClub.roster.filter((x) => x.pos === 'GK').length <= 1) {
    return { ok: false, offers: [], msg: 'Impossible de vendre ton dernier gardien.' };
  }

  career.transferOffers = career.transferOffers || {};
  career.offerReqKeys = career.offerReqKeys || {};
  const roundKey = `${career.season}_${career.roundIdx}`;
  const existing = getPlayerTransferOffers(career, playerId);

  if (career.offerReqKeys[playerId] === roundKey) {
    if (existing.length > 0) {
      return { ok: true, offers: existing, msg: `${existing.length} offre(s) déjà en cours pour ${player.n}.` };
    }
    return { ok: false, offers: [], msg: 'Aucune nouvelle offre cette semaine : réessaie à la prochaine journée.' };
  }

  const allBuyers = Object.values(career.clubs).filter((c) => c.id !== userClub.id);
  const scored = allBuyers
    .map((c) => {
      const ovrDist = Math.abs((c.rep || 65) - player.ovr);
      const canPay = (c.budget || 0) >= (player.val || 0) * 0.75;
      return { c, score: (canPay ? 0 : 28) + ovrDist + Math.random() * 14 };
    })
    .sort((a, b) => a.score - b.score);

  const count = (player.age || 25) >= 32 ? 2 : (player.ovr >= 78 || (player.pot || player.ovr) >= player.ovr + 6 ? randInt(3, 4) : randInt(2, 3));
  const pickedBuyers = scored.slice(0, count).map((x) => x.c);
  const formBonus = (player.gs?.[1] || 0) >= 5 ? 0.06 : 0;
  const ageBonus = (player.age || 25) <= 23 ? 0.05 : ((player.age || 25) >= 31 ? -0.06 : 0);

  const offers = pickedBuyers.map((buyer, i) => {
    const baseMult = i === 0
      ? 0.78 + Math.random() * 0.11
      : i === pickedBuyers.length - 1
        ? 0.99 + Math.random() * 0.13
        : 0.89 + Math.random() * 0.10;
    const mult = clamp(baseMult + formBonus + ageBonus, 0.72, 1.18);
    const amount = Math.max(50000, Math.round(((player.val || 100000) * mult) / 10000) * 10000);
    const ceilingMult = 1.10 + Math.random() * 0.14;
    const maxAmount = Math.max(amount, Math.round((amount * ceilingMult) / 10000) * 10000);
    return {
      id: `off_${Date.now()}_${i}_${Math.floor(Math.random() * 9999)}`,
      playerId,
      buyerId: buyer.id,
      buyerName: buyer.name,
      buyerCountry: buyer.country,
      buyerDiv: buyer.div,
      amount,
      maxAmount,
      countered: false,
      status: 'PENDING',
    };
  }).sort((a, b) => b.amount - a.amount);

  career.transferOffers[playerId] = offers;
  career.offerReqKeys[playerId] = roundKey;
  return { ok: true, offers, msg: `${offers.length} offre(s) reçue(s) pour ${player.n} !` };
}

export function acceptTransferOffer(career, playerId, offerId) {
  if (!isTransferWindowOpen(career)) return { ok: false, msg: 'Ventes possibles uniquement pendant le mercato.' };
  const userClub = career.clubs[career.userClubId];
  if (!userClub) return { ok: false, msg: 'Club introuvable.' };
  if (userClub.roster.length <= 16) return { ok: false, msg: 'Impossible de vendre : minimum 16 joueurs requis.' };

  const offers = getPlayerTransferOffers(career, playerId);
  const offer = offers.find((o) => o.id === offerId);
  if (!offer) return { ok: false, msg: 'Offre introuvable.' };

  const idx = userClub.roster.findIndex((p) => p.id === playerId);
  if (idx < 0) return { ok: false, msg: 'Joueur introuvable.' };
  const player = userClub.roster[idx];
  if (player.onLoanFrom) return { ok: false, msg: 'Impossible de vendre un joueur prêté.' };
  if (player.pos === 'GK' && userClub.roster.filter((x) => x.pos === 'GK').length <= 1) {
    return { ok: false, msg: 'Impossible de vendre ton dernier gardien.' };
  }

  userClub.roster.splice(idx, 1);
  userClub.budget += offer.amount;
  if (career.focusPlayerId === playerId) career.focusPlayerId = null;

  const buyer = career.clubs[offer.buyerId];
  if (buyer) {
    player.con = 3;
    delete player.onLoanFrom;
    delete player.loanWageShare;
    delete player.loanOption;
    buyer.roster.push(player);
    buyer.budget = Math.max(0, (buyer.budget || 0) - offer.amount);
    recalcWages(buyer);
  }
  recalcWages(userClub);
  if (career.transferOffers) delete career.transferOffers[playerId];
  return { ok: true, msg: `${player.n} vendu à ${offer.buyerName} pour ${(offer.amount / 1e6).toFixed(2)} M€ !` };
}

export function rejectTransferOffer(career, playerId, offerId) {
  const offers = getPlayerTransferOffers(career, playerId);
  const idx = offers.findIndex((o) => o.id === offerId);
  if (idx < 0) return { ok: false, msg: 'Offre introuvable.' };
  const [removed] = offers.splice(idx, 1);
  if (offers.length === 0 && career.transferOffers) delete career.transferOffers[playerId];
  return { ok: true, msg: `Offre de ${removed.buyerName} refusée.` };
}

export function counterTransferOffer(career, playerId, offerId, pct = 12) {
  const offers = getPlayerTransferOffers(career, playerId);
  const idx = offers.findIndex((o) => o.id === offerId);
  if (idx < 0) return { ok: false, status: 'MISSING', msg: 'Offre introuvable.' };
  const offer = offers[idx];
  if (offer.countered) {
    return { ok: false, status: 'FINAL', msg: `${offer.buyerName} ne bougera plus sur cette offre.` };
  }
  const safePct = clamp(Number(pct || 12), 5, 35);
  const asked = Math.round((offer.amount * (1 + safePct / 100)) / 10000) * 10000;
  offer.countered = true;

  if (asked <= offer.maxAmount) {
    offer.amount = asked;
    offer.status = 'ACCEPTED';
    return { ok: true, status: 'ACCEPTED', msg: `${offer.buyerName} accepte ${(asked / 1e6).toFixed(2)} M€ ! Clique Accepter pour conclure.` };
  }
  if (asked <= offer.maxAmount * 1.12) {
    const mid = Math.max(offer.amount + 10000, Math.round(((offer.amount + offer.maxAmount) * 0.5) / 10000) * 10000);
    offer.amount = mid;
    offer.status = 'FINAL';
    return { ok: true, status: 'FINAL', msg: `${offer.buyerName} coupe la poire en deux : offre finale ${(mid / 1e6).toFixed(2)} M€.` };
  }
  offers.splice(idx, 1);
  if (offers.length === 0 && career.transferOffers) delete career.transferOffers[playerId];
  return { ok: false, status: 'WALKED', msg: `${offer.buyerName} juge la demande trop élevée et se retire.` };
}

export function sellPlayer(career, playerId) {
  return requestTransferOffers(career, playerId);
}

// =========================================================================
// INFRASTRUCTURES (6 BÂTIMENTS, NIVEAUX 1 À 5 + ENTRETIEN + VÉTUSTÉ)
// =========================================================================
export const INFRA_DEFS = [
  {
    key: 'stadium',
    label: 'Stade',
    desc: '+6 000 places & recettes billetterie',
    upgradeCosts: [8000000, 18000000, 38000000, 72000000],
    upkeepByLvl: [7000, 19000, 38000, 72000, 125000],
    wearRange: [10, 17],
  },
  {
    key: 'training',
    label: 'Centre d\'entraînement',
    desc: 'Progression des attributs + rapide',
    upgradeCosts: [900000, 2200000, 5200000, 11000000],
    upkeepByLvl: [4500, 11000, 22000, 42000, 72000],
    wearRange: [13, 21],
  },
  {
    key: 'youth',
    label: 'Centre de formation',
    desc: 'Meilleurs jeunes promus chaque été',
    upgradeCosts: [750000, 1800000, 4400000, 9500000],
    upkeepByLvl: [3500, 9000, 19000, 36000, 62000],
    wearRange: [12, 20],
  },
  {
    key: 'scouting',
    label: 'Centre de recrutement',
    desc: '+ d\'obs/sem & + de places recruteurs',
    upgradeCosts: [500000, 1300000, 3200000, 7200000],
    upkeepByLvl: [2800, 7200, 14500, 27000, 48000],
    wearRange: [11, 18],
  },
  {
    key: 'medical',
    label: 'Centre kiné',
    desc: 'Moins de blessures & + de places kinés',
    upgradeCosts: [600000, 1500000, 3800000, 8500000],
    upkeepByLvl: [3200, 8200, 17500, 33000, 56000],
    wearRange: [11, 18],
  },
  {
    key: 'merch',
    label: 'Boutique & Merchandising',
    desc: 'Revenus hebdomadaires (maillots & produits)',
    upgradeCosts: [700000, 1800000, 4500000, 10000000],
    upkeepByLvl: [2800, 7000, 15000, 28000, 48000],
    wearRange: [10, 16],
  },
];

export function getInfraUpgradeCost(key, currentLvl) {
  const def = INFRA_DEFS.find((d) => d.key === key);
  if (!def || currentLvl >= 5) return null;
  return def.upgradeCosts[clamp(currentLvl - 1, 0, 3)] ?? null;
}

export function getInfraUpkeep(key, lvl) {
  const def = INFRA_DEFS.find((d) => d.key === key);
  if (!def) return 0;
  return def.upkeepByLvl[clamp((lvl || 1) - 1, 0, 4)] || 0;
}

export function getInfraRenovateCost(key, currentLvl, cond) {
  const def = INFRA_DEFS.find((d) => d.key === key);
  if (!def || (cond ?? 100) >= 85) return null;
  const ref = currentLvl <= 1
    ? def.upgradeCosts[0] * 0.28
    : def.upgradeCosts[clamp(currentLvl - 2, 0, 3)];
  const missing = clamp((100 - (cond ?? 100)) / 100, 0.1, 1.0);
  return Math.max(40000, Math.round((ref * 0.24 * missing) / 10000) * 10000);
}

export function upgradeInfra(career, key) {
  const club = career.clubs[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubInfraState(club);
  const cur = club.infra[key] || 1;
  if (cur >= 5) return { ok: false, msg: 'Niveau maximum atteint (5/5).' };
  const cost = getInfraUpgradeCost(key, cur);
  if (club.budget < cost) return { ok: false, msg: `Budget insuffisant (${(cost / 1e6).toFixed(2)} M€ requis).` };

  club.budget -= cost;
  club.infra[key] = cur + 1;
  club.infraCond[key] = 100;
  if (key === 'stadium') club.stadiumCap = (club.stadiumCap || 10000) + 6000;
  return { ok: true, msg: `Amélioration terminée : niveau ${cur + 1}/5 (état 100%) !` };
}

export function renovateInfra(career, key) {
  const club = career.clubs[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubInfraState(club);
  const lvl = club.infra[key] || 1;
  const cond = club.infraCond[key] ?? 100;
  const cost = getInfraRenovateCost(key, lvl, cond);
  if (!cost) return { ok: false, msg: 'Infrastructure déjà en bon état.' };
  if (club.budget < cost) return { ok: false, msg: `Budget insuffisant (${(cost / 1e6).toFixed(2)} M€ requis).` };

  club.budget -= cost;
  club.infraCond[key] = 100;
  return { ok: true, msg: 'Rénovation terminée : état remis à 100% !' };
}

// =========================================================================
// FINANCES HEBDOMADAIRES (RECALCULÉES EN DIRECT + MERCH, STAFF & PRÊTS)
// =========================================================================
export function computeWeeklyFinance(career, isHomeMatch = false) {
  const club = career.clubs[career.userClubId];
  if (!club) return { tv: 0, tickets: 0, merch: 0, wages: 0, staffWages: 0, playerCount: 0, upkeep: 0, upkeepItems: [], net: 0 };
  ensureClubInfraState(club);

  const tv = club.div === 1
    ? Math.round(115000 + Math.pow(Math.max(0, (club.rep || 65) - 60), 1.65) * 6800)
    : Math.round(35000 + Math.max(0, (club.rep || 55) - 48) * 3800);

  const fillRate = clamp(0.58 + ((club.rep || 60) - 60) * 0.01, 0.52, 0.96);
  const ticketPrice = club.div === 1
    ? Math.round(22 + Math.max(0, (club.rep || 68) - 68) * 1.1)
    : 15;
  const tickets = isHomeMatch ? Math.round((club.stadiumCap || 10000) * fillRate * ticketPrice) : 0;

  const merchLvl = clamp(club.infra.merch || 1, 1, 5);
  const merchCond = clamp((club.infraCond?.merch ?? 100) / 100, 0.55, 1.0);
  const merchBase = [16000, 38000, 76000, 140000, 240000][merchLvl - 1] || 16000;
  const repMult = clamp(0.65 + ((club.rep || 65) - 55) * 0.025, 0.6, 1.75);
  const merch = Math.round(merchBase * repMult * merchCond);

  const wages = club.roster.reduce((s, p) => s + getEffectiveWage(p), 0);
  club.weeklyWageTotal = wages;
  const upkeepItems = INFRA_DEFS.map((d) => {
    const lvl = club.infra[d.key] || 1;
    return { key: d.key, label: d.label, lvl, amount: getInfraUpkeep(d.key, lvl) };
  });
  const upkeep = upkeepItems.reduce((sum, x) => sum + x.amount, 0);
  const staffWages = getWeeklyStaffWage(club);
  const net = tv + tickets + merch - wages - upkeep - staffWages;
  return { tv, tickets, merch, wages, staffWages, playerCount: club.roster.length, upkeep, upkeepItems, net };
}

export function applyWeeklyFinance(career, isHomeMatch = false) {
  const club = career.clubs[career.userClubId];
  if (!club) return null;
  const fin = computeWeeklyFinance(career, isHomeMatch);
  club.budget = Math.round(club.budget + fin.net);
  career.scoutsUsedThisWeek = 0;
  return fin;
}
