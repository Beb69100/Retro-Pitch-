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

const SCOUT_BANK_CAP_BY_LVL = [15, 25, 40, 60, 90];

function logClubTransfer(career, entry) {
  if (!career) return;
  if (!Array.isArray(career.clubTransfers)) career.clubTransfers = [];
  career.clubTransfers.unshift({
    season: career.season || 1,
    round: (career.roundIdx || 0) + 1,
    ...entry,
  });
  if (career.clubTransfers.length > 500) career.clubTransfers.length = 500;
}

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

export function getScoutBankCap(club) {
  const lvl = clamp(club?.infra?.scouting || 1, 1, 5);
  return SCOUT_BANK_CAP_BY_LVL[lvl - 1] || 15;
}

export function getScoutWeeklyGain(club) {
  const lvl = clamp(club?.infra?.scouting || 1, 1, 5);
  return Math.max(1, Math.ceil(lvl / 2)) + getExtraScoutObs(club);
}

export function getScoutsMaxPerWeek(club) {
  return getScoutWeeklyGain(club);
}

export function getScoutsRemaining(career) {
  if (!career) return 0;
  const club = career.clubs?.[career.userClubId];
  const cap = getScoutBankCap(club);
  if (typeof career.scoutCredits !== 'number') {
    career.scoutCredits = Math.min(cap, 6);
  }
  return clamp(career.scoutCredits, 0, cap);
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
  const avail = getScoutsRemaining(career);
  if (avail <= 0) {
    return { ok: false, msg: 'Banque d\'observation vide : joue des matchs ou recrute des recruteurs.' };
  }
  const target = findPlayerInWorld(career, playerId);
  if (!target) return { ok: false, msg: 'Joueur introuvable.' };
  target.player.known = true;
  target.player.sc = 100;
  career.scoutCredits = Math.max(0, avail - 1);
  return { ok: true, msg: `${target.player.n} observé : OVR ${target.player.ovr} (${career.scoutCredits} crédit(s) restant(s)).` };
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
        pos, age, ret: randInt(34, 39), ovr, pot, st, stMax,
        attrV: 2, econV: 4, val, sal, con: 0, fit: 92, mor: 75,
        inj: 0, yc: 0, sus: 0, known: false, sc: 0,
        gs: [0, 0, 0, 0, 0, 0, 0], hist: [],
      });
    }
  }
  return career.freeAgents;
}

export function getBuyPrice(player) {
  return Math.round(((player?.val || 0) * 1.1) / 10000) * 10000;
}

export function searchMarketPlayers(career, {
  pos = 'ALL', maxPrice = 999999999, maxAge = 99, minOvr = 0,
  statKey = 'NONE', statMin = 0, onlyKnown = false, onlyLoanable = false,
  trait = 'ALL', sortBy = 'VAL_DESC', query = '',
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
    return { ok: false, reason: `${player.n} vise un club d'un niveau plus proche.` };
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
  const verdictLabel = verdict === 'VERY_LIKELY' ? 'Très favorable' : verdict === 'LIKELY' ? 'Accord probable' : verdict === 'HARD' ? 'Négociation serrée' : 'Refus probable';

  let counterTerms = null;
  if (score < 62) {
    let cFee = feeMult, cWage = wageShare, cOpt = optionMult, cScore = score;
    if (cWage < 0.75) { cWage = 0.75; cScore = scoreLoanTerms(player, userOvr, { feeMult: cFee, wageShare: cWage, hasOption, optionMult: cOpt }); }
    if (cScore < 62 && cFee < 1.0) { cFee = 1.0; cScore = scoreLoanTerms(player, userOvr, { feeMult: cFee, wageShare: cWage, hasOption, optionMult: cOpt }); }
    if (cScore < 62 && hasOption && cOpt < 1.2) { cOpt = 1.2; cScore = scoreLoanTerms(player, userOvr, { feeMult: cFee, wageShare: cWage, hasOption, optionMult: cOpt }); }
    if (cScore < 62 && cWage < 1.0) { cWage = 1.0; cScore = scoreLoanTerms(player, userOvr, { feeMult: cFee, wageShare: cWage, hasOption, optionMult: cOpt }); }
    if (cScore < 62 && cFee < 1.25) cFee = 1.25;
    counterTerms = {
      feeMult: cFee, wageShare: cWage, hasOption, optionMult: cOpt,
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
  player.known = true; player.sc = 100; player.con = 3;
  delete player.onLoanFrom; delete player.loanWageShare; delete player.loanOption; delete player.transferListed;
  userClub.roster.push(player);

  userClub.budget -= price;
  seller.budget += price;
  recalcWages(userClub);
  recalcWages(seller);
  logClubTransfer(career, { type: 'IN', playerName: player.n, pos: player.pos, ovr: player.ovr, otherClub: seller.name, amount: price });
  return { ok: true, msg: `${player.n} rejoint ${userClub.name} pour ${(price / 1e6).toFixed(2)} M€ !` };
}

export function negotiateBuyPlayer(career, playerId, fromClubId, offerPct = 100) {
  if (!isTransferWindowOpen(career)) return { ok: false, status: 'REJECTED', msg: 'Le mercato est actuellement fermé.' };
  const userClub = career.clubs[career.userClubId];
  const seller = career.clubs[fromClubId];
  if (!userClub || !seller) return { ok: false, status: 'REJECTED', msg: 'Club introuvable.' };
  if (userClub.budget < 0) return { ok: false, status: 'REJECTED', msg: 'Budget dans le rouge : vends un joueur d\'abord.' };
  if (seller.roster.length <= 16) return { ok: false, status: 'REJECTED', msg: `${seller.name} refuse de vendre (effectif trop court).` };

  const idx = seller.roster.findIndex((p) => p.id === playerId);
  if (idx < 0) return { ok: false, status: 'REJECTED', msg: 'Joueur introuvable.' };
  const player = seller.roster[idx];
  if (player.pos === 'GK' && seller.roster.filter((x) => x.pos === 'GK').length <= 1) {
    return { ok: false, status: 'REJECTED', msg: `${seller.name} refuse de vendre son unique gardien.` };
  }

  const askPrice = getBuyPrice(player);
  const offerPrice = Math.max(40000, Math.round((askPrice * (offerPct / 100)) / 10000) * 10000);
  if (userClub.budget < offerPrice) {
    return { ok: false, status: 'REJECTED', msg: `Budget insuffisant (${(offerPrice / 1e6).toFixed(2)} M€ requis).` };
  }

  const isListed = Boolean(player.transferListed || seller.roster.indexOf(player) >= 14);
  const acceptProb = offerPct >= 100 ? 1 : (offerPct >= 90 ? (isListed ? 0.80 : 0.55) : (isListed ? 0.48 : 0.25));

  if (Math.random() <= acceptProb) {
    seller.roster.splice(idx, 1);
    player.known = true; player.sc = 100; player.con = 3;
    delete player.onLoanFrom; delete player.loanWageShare; delete player.loanOption; delete player.transferListed;
    userClub.roster.push(player);
    userClub.budget -= offerPrice;
    seller.budget += offerPrice;
    recalcWages(userClub);
    recalcWages(seller);
    logClubTransfer(career, { type: 'IN', playerName: player.n, pos: player.pos, ovr: player.ovr, otherClub: seller.name, amount: offerPrice });
    return { ok: true, status: 'ACCEPTED', msg: `${seller.name} accepte ! ${player.n} signe pour ${(offerPrice / 1e6).toFixed(2)} M€ !` };
  }

  const counterPct = offerPct < 90 ? 95 : 100;
  const counterPrice = Math.max(offerPrice + 10000, Math.round((askPrice * (counterPct / 100)) / 10000) * 10000);
  return {
    ok: false,
    status: 'COUNTER',
    counterPrice,
    counterPct,
    msg: `${seller.name} refuse ${(offerPrice / 1e6).toFixed(2)} M€ et demande ${(counterPrice / 1e6).toFixed(2)} M€.`,
  };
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
  if (userClub.budget < ev.loanFee) return { ok: false, status: 'REJECTED', msg: `Frais de prêt trop élevés (${(ev.loanFee / 1e6).toFixed(2)} M€ requis).` };

  const accepted = opts.forceAccept || ev.score >= 62 || (ev.score >= 46 && Math.random() < 0.45);
  if (!accepted) {
    return { ok: false, status: 'COUNTER', msg: `${seller.name} trouve l'offre trop juste et propose une contre-offre.`, counterTerms: ev.counterTerms };
  }

  seller.roster.splice(idx, 1);
  player.known = true; player.sc = 100;
  player.onLoanFrom = fromClubId; player.loanWageShare = ev.wageShare;
  if (ev.hasOption && ev.optionPrice > 0) player.loanOption = ev.optionPrice;
  else delete player.loanOption;
  userClub.roster.push(player);

  userClub.budget -= ev.loanFee;
  seller.budget += ev.loanFee;
  recalcWages(userClub);
  recalcWages(seller);
  logClubTransfer(career, { type: 'LOAN_IN', playerName: player.n, pos: player.pos, ovr: player.ovr, otherClub: seller.name, amount: ev.loanFee });
  return { ok: true, status: 'ACCEPTED', msg: `${player.n} arrive en prêt pour ${(ev.loanFee / 1e6).toFixed(2)} M€ !` };
}

export function loanOutPlayer(career, playerId) {
  if (!isTransferWindowOpen(career)) return { ok: false, msg: 'Les prêts sortants se font pendant le mercato.' };
  const userClub = career?.clubs?.[career.userClubId];
  if (!userClub) return { ok: false, msg: 'Club introuvable.' };
  if (userClub.roster.length <= 16) return { ok: false, msg: 'Impossible de prêter : minimum 16 joueurs requis.' };

  const idx = userClub.roster.findIndex((p) => p.id === playerId);
  if (idx < 0) return { ok: false, msg: 'Joueur introuvable.' };
  const player = userClub.roster[idx];
  if (player.onLoanFrom) return { ok: false, msg: 'Ce joueur est déjà en prêt chez toi.' };
  if (player.pos === 'GK' && userClub.roster.filter((x) => x.pos === 'GK').length <= 1) {
    return { ok: false, msg: 'Impossible de prêter ton dernier gardien.' };
  }

  const targets = Object.values(career.clubs || {})
    .filter((c) => c.id !== userClub.id && (c.roster?.length || 0) < 25)
    .map((c) => ({ c, score: Math.abs((c.rep || 65) - (player.ovr - 2)) + Math.random() * 8 }))
    .sort((a, b) => a.score - b.score);

  const dest = targets[0]?.c;
  if (!dest) return { ok: false, msg: 'Aucun club intéressé par un prêt actuellement.' };

  const fee = Math.max(20000, Math.round(((player.val || 80000) * 0.08) / 10000) * 10000);
  userClub.roster.splice(idx, 1);
  if (career.focusPlayerId === player.id) career.focusPlayerId = null;

  player.onLoanFrom = userClub.id;
  player.loanWageShare = 0.8;
  delete player.transferListed;
  dest.roster.push(player);

  userClub.budget += fee;
  dest.budget = Math.max(0, (dest.budget || 0) - fee);
  recalcWages(userClub);
  recalcWages(dest);
  logClubTransfer(career, { type: 'LOAN_OUT', playerName: player.n, pos: player.pos, ovr: player.ovr, otherClub: dest.name, amount: fee });
  return { ok: true, msg: `${player.n} prêté à ${dest.name} jusqu'à fin de saison (+${(fee / 1e6).toFixed(2)} M€) !` };
}

export function exerciseLoanOption(career, playerId) {
  const userClub = career.clubs[career.userClubId];
  if (!userClub) return { ok: false, msg: 'Club introuvable.' };
  const player = userClub.roster.find((p) => p.id === playerId);
  if (!player || !player.onLoanFrom || !player.loanOption) return { ok: false, msg: 'Aucune option d\'achat sur ce joueur.' };
  const price = player.loanOption;
  if (userClub.budget < price) return { ok: false, msg: `Budget insuffisant (${(price / 1e6).toFixed(2)} M€ requis).` };
  const seller = career.clubs[player.onLoanFrom];
  userClub.budget -= price;
  if (seller) seller.budget += price;

  delete player.onLoanFrom; delete player.loanWageShare; delete player.loanOption;
  player.con = 3;
  player.mor = clamp((player.mor ?? 75) + 8, 20, 100);
  recalcWages(userClub);
  logClubTransfer(career, { type: 'IN', playerName: player.n, pos: player.pos, ovr: player.ovr, otherClub: seller?.name || 'Option', amount: price });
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
  player.known = true; player.sc = 100; player.con = 2;
  userClub.roster.push(player);
  if (career.focusPlayerId === playerId) career.focusPlayerId = null;
  recalcWages(userClub);
  logClubTransfer(career, { type: 'IN', playerName: player.n, pos: player.pos, ovr: player.ovr, otherClub: 'Libre', amount: 0 });
  return { ok: true, msg: `${player.n} signe gratuitement (salaire ${(player.sal / 1000).toFixed(1)} k€/sem) !` };
}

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
  if (userClub.budget < comp) return { ok: false, msg: `Budget insuffisant (${(comp / 1e6).toFixed(2)} M€ requis).` };

  userClub.roster.splice(idx, 1);
  userClub.budget -= comp;
  if (career.focusPlayerId === playerId) career.focusPlayerId = null;
  if (career.transferOffers) delete career.transferOffers[playerId];
  player.con = 0; player.known = true; player.sc = 100;
  career.freeAgents = career.freeAgents || [];
  career.freeAgents.unshift(player);
  recalcWages(userClub);
  logClubTransfer(career, { type: 'OUT', playerName: player.n, pos: player.pos, ovr: player.ovr, otherClub: 'Résilié', amount: -comp });
  return { ok: true, msg: `Contrat de ${player.n} résilié.` };
}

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
    if (existing.length > 0) return { ok: true, offers: existing, msg: `${existing.length} offre(s) déjà en cours.` };
    return { ok: false, offers: [], msg: 'Aucune nouvelle offre cette semaine.' };
  }

  const allBuyers = Object.values(career.clubs).filter((c) => c.id !== userClub.id);
  const scored = allBuyers
    .map((c) => ({ c, score: ((c.budget || 0) >= (player.val || 0) * 0.75 ? 0 : 28) + Math.abs((c.rep || 65) - player.ovr) + Math.random() * 14 }))
    .sort((a, b) => a.score - b.score);

  const count = (player.age || 25) >= 32 ? 2 : (player.transferListed ? 4 : randInt(2, 3));
  const pickedBuyers = scored.slice(0, count).map((x) => x.c);
  const offers = pickedBuyers.map((buyer, i) => {
    const mult = clamp(0.84 + i * 0.08 + Math.random() * 0.1, 0.74, 1.18);
    const amount = Math.max(50000, Math.round(((player.val || 100000) * mult) / 10000) * 10000);
    const maxAmount = Math.max(amount, Math.round((amount * (1.1 + Math.random() * 0.14)) / 10000) * 10000);
    return {
      id: `off_${Date.now()}_${i}_${Math.floor(Math.random() * 9999)}`,
      playerId, buyerId: buyer.id, buyerName: buyer.name, buyerCountry: buyer.country, buyerDiv: buyer.div,
      amount, maxAmount, countered: false, status: 'PENDING',
    };
  }).sort((a, b) => b.amount - a.amount);

  career.transferOffers[playerId] = offers;
  career.offerReqKeys[playerId] = roundKey;
  return { ok: true, offers, msg: `${offers.length} offre(s) reçue(s) pour ${player.n} !` };
}

export function acceptTransferOffer(career, playerId, offerId) {
  if (!isTransferWindowOpen(career)) return { ok: false, msg: 'Ventes possibles uniquement pendant le mercato.' };
  const userClub = career.clubs[career.userClubId];
  if (!userClub || userClub.roster.length <= 16) return { ok: false, msg: 'Impossible de vendre : minimum 16 joueurs requis.' };
  const offers = getPlayerTransferOffers(career, playerId);
  const offer = offers.find((o) => o.id === offerId);
  if (!offer) return { ok: false, msg: 'Offre introuvable.' };
  const idx = userClub.roster.findIndex((p) => p.id === playerId);
  if (idx < 0) return { ok: false, msg: 'Joueur introuvable.' };
  const player = userClub.roster[idx];

  userClub.roster.splice(idx, 1);
  userClub.budget += offer.amount;
  if (career.focusPlayerId === playerId) career.focusPlayerId = null;

  const buyer = career.clubs[offer.buyerId];
  if (buyer) {
    player.con = 3;
    delete player.onLoanFrom; delete player.loanWageShare; delete player.loanOption; delete player.transferListed;
    buyer.roster.push(player);
    buyer.budget = Math.max(0, (buyer.budget || 0) - offer.amount);
    recalcWages(buyer);
  }
  recalcWages(userClub);
  if (career.transferOffers) delete career.transferOffers[playerId];
  logClubTransfer(career, { type: 'OUT', playerName: player.n, pos: player.pos, ovr: player.ovr, otherClub: offer.buyerName, amount: offer.amount });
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
  if (offer.countered) return { ok: false, status: 'FINAL', msg: `${offer.buyerName} ne bougera plus.` };
  const asked = Math.round((offer.amount * (1 + clamp(Number(pct || 12), 5, 35) / 100)) / 10000) * 10000;
  offer.countered = true;

  if (asked <= offer.maxAmount) {
    offer.amount = asked; offer.status = 'ACCEPTED';
    return { ok: true, status: 'ACCEPTED', msg: `${offer.buyerName} accepte ${(asked / 1e6).toFixed(2)} M€ !` };
  }
  if (asked <= offer.maxAmount * 1.12) {
    const mid = Math.max(offer.amount + 10000, Math.round(((offer.amount + offer.maxAmount) * 0.5) / 10000) * 10000);
    offer.amount = mid; offer.status = 'FINAL';
    return { ok: true, status: 'FINAL', msg: `Offre finale de ${offer.buyerName} : ${(mid / 1e6).toFixed(2)} M€.` };
  }
  offers.splice(idx, 1);
  if (offers.length === 0 && career.transferOffers) delete career.transferOffers[playerId];
  return { ok: false, status: 'WALKED', msg: `${offer.buyerName} se retire des négociations.` };
}

export function sellPlayer(career, playerId) { return requestTransferOffers(career, playerId); }

export const COUNTRY_ECON = {
  ENG: { tvD1: 1.55, tvD2: 1.45, ticket: 1.25 },
  GER: { tvD1: 1.15, tvD2: 1.18, ticket: 1.15 },
  ESP: { tvD1: 1.10, tvD2: 0.90, ticket: 0.95 },
  ITA: { tvD1: 0.95, tvD2: 0.86, ticket: 0.90 },
  FRA: { tvD1: 0.80, tvD2: 0.78, ticket: 0.82 },
  POR: { tvD1: 0.68, tvD2: 0.65, ticket: 0.70 },
  NED: { tvD1: 0.65, tvD2: 0.62, ticket: 0.72 },
};

export function getCountryEcon(countryId) {
  return COUNTRY_ECON[countryId] || { tvD1: 0.85, tvD2: 0.80, ticket: 0.85 };
}

// Cycle de trésorerie européen sur la saison (moyenne annuelle neutre ≈ 1.0)
export function getSeasonCashflowPhase(roundIdx = 0, totalRounds = 34) {
  const frac = totalRounds > 1 ? clamp(roundIdx / (totalRounds - 1), 0, 1) : 0.5;
  if (frac <= 0.14) {
    return { key: 'SUMMER', label: 'Juil.–Août · Abonnements & 1re tranche TV', tvMult: 1.75, ticketMult: 1.40, chargePct: 0 };
  }
  if (frac <= 0.42) {
    return { key: 'AUTUMN', label: 'Sept.–Nov. · Régime stable', tvMult: 0.85, ticketMult: 1.00, chargePct: 0 };
  }
  if (frac <= 0.62) {
    return { key: 'WINTER', label: 'Déc.–Janv. · Tension hivernale & charges', tvMult: 0.58, ticketMult: 0.88, chargePct: 0.12 };
  }
  if (frac <= 0.90) {
    return { key: 'SPRING', label: 'Fév.–Mai · Tranches TV & coupes', tvMult: 0.96, ticketMult: 1.00, chargePct: 0 };
  }
  return { key: 'JUNE', label: 'Juin · Clôture fiscale (30 juin)', tvMult: 1.25, ticketMult: 1.05, chargePct: 0 };
}

export const INFRA_DEFS = [
  { key: 'stadium', label: 'Stade', desc: '+6 000 places & recettes billetterie', upgradeCosts: [12000000, 27000000, 57000000, 108000000], upkeepByLvl: [4500, 14000, 34000, 72000, 135000], wearRange: [10, 17] },
  { key: 'training', label: 'Centre d\'entraînement', desc: 'Progression des attributs + rapide', upgradeCosts: [1350000, 3300000, 7800000, 16500000], upkeepByLvl: [2800, 8500, 20000, 42000, 78000], wearRange: [13, 21] },
  { key: 'youth', label: 'Centre de formation', desc: 'Meilleurs jeunes promus chaque été', upgradeCosts: [1150000, 2700000, 6600000, 14250000], upkeepByLvl: [2200, 7000, 18000, 38000, 72000], wearRange: [12, 20] },
  { key: 'scouting', label: 'Centre de recrutement', desc: 'Plafond banque crédits (15→90) & places recruteurs', upgradeCosts: [750000, 1950000, 4800000, 10800000], upkeepByLvl: [1600, 5500, 13500, 28000, 54000], wearRange: [11, 18] },
  { key: 'medical', label: 'Centre kiné', desc: 'Moins de blessures & + de places kinés', upgradeCosts: [900000, 2250000, 5700000, 12750000], upkeepByLvl: [1800, 6000, 16000, 34000, 62000], wearRange: [11, 18] },
  { key: 'merch', label: 'Boutique & Merchandising', desc: 'Revenus hebdomadaires (maillots & produits)', upgradeCosts: [1050000, 2700000, 6750000, 15000000], upkeepByLvl: [1600, 5500, 14000, 28000, 52000], wearRange: [10, 16] },
];

export function getInfraUpgradeCost(key, currentLvl) {
  const def = INFRA_DEFS.find((d) => d.key === key);
  if (!def || currentLvl >= 5) return null;
  return def.upgradeCosts[clamp(currentLvl - 1, 0, 3)] ?? null;
}

export function getInfraUpkeep(key, lvl) {
  const def = INFRA_DEFS.find((d) => d.key === key);
  return def ? (def.upkeepByLvl[clamp((lvl || 1) - 1, 0, 4)] || 0) : 0;
}

export function getInfraRenovateCost(key, currentLvl, cond) {
  const def = INFRA_DEFS.find((d) => d.key === key);
  if (!def || (cond ?? 100) >= 85) return null;
  const ref = currentLvl <= 1 ? def.upgradeCosts[0] * 0.28 : def.upgradeCosts[clamp(currentLvl - 2, 0, 3)];
  return Math.max(40000, Math.round((ref * 0.24 * clamp((100 - (cond ?? 100)) / 100, 0.1, 1.0)) / 10000) * 10000);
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
  return { ok: true, msg: `Amélioration terminée : niveau ${cur + 1}/5 !` };
}

export function renovateInfra(career, key) {
  const club = career.clubs[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubInfraState(club);
  const cost = getInfraRenovateCost(key, club.infra[key] || 1, club.infraCond[key] ?? 100);
  if (!cost) return { ok: false, msg: 'Infrastructure déjà en bon état.' };
  if (club.budget < cost) return { ok: false, msg: `Budget insuffisant (${(cost / 1e6).toFixed(2)} M€ requis).` };
  club.budget -= cost;
  club.infraCond[key] = 100;
  return { ok: true, msg: 'Rénovation terminée : état remis à 100% !' };
}

export function computeWeeklyFinance(career, isHomeMatch = false, opts = {}) {
  const club = career.clubs[career.userClubId];
  if (!club) return { tv: 0, tickets: 0, merch: 0, wages: 0, staffWages: 0, charges: 0, playerCount: 0, upkeep: 0, upkeepItems: [], net: 0, phaseKey: 'AUTUMN', phaseLabel: '' };
  ensureClubInfraState(club);

  const cEcon = getCountryEcon(club.country || career.countryId);
  const phase = opts.annualized
    ? { key: 'ANNUAL', label: 'Base annuelle lissée', tvMult: 1.0, ticketMult: 1.0, chargePct: 0 }
    : getSeasonCashflowPhase(career.roundIdx || 0, career.totalRounds || career.roundFixtures?.length || 34);

  const effRep = Math.max(club.rep || 60, computeTeamOvr(club));
  const tvRaw = club.div === 1
    ? (115000 + Math.pow(Math.max(0, effRep - 58), 1.72) * 7200) * cEcon.tvD1 * 0.72
    : (42000 + Math.pow(Math.max(0, effRep - 48), 1.38) * 2800) * cEcon.tvD2 * 0.78;
  const tv = Math.round(tvRaw * phase.tvMult);

  const fillRate = clamp(0.58 + (effRep - 60) * 0.01, 0.52, 0.96);
  const baseTicketPrice = club.div === 1 ? (19 + Math.max(0, effRep - 66) * 0.95) : 16;
  const ticketPrice = Math.max(11, Math.round(baseTicketPrice * cEcon.ticket));
  const tickets = isHomeMatch ? Math.round((club.stadiumCap || 10000) * fillRate * ticketPrice * phase.ticketMult) : 0;

  const merchLvl = clamp(club.infra.merch || 1, 1, 5);
  const merchCond = clamp((club.infraCond?.merch ?? 100) / 100, 0.55, 1.0);
  const merchBase = [18000, 44000, 90000, 175000, 320000][merchLvl - 1] || 18000;
  const repMult = clamp(0.65 + (effRep - 55) * 0.032, 0.6, 2.15);
  const merch = Math.round(merchBase * repMult * merchCond * (club.div === 1 ? Math.max(0.85, cEcon.ticket) : 0.85));

  const wages = club.roster.reduce((s, p) => s + getEffectiveWage(p), 0);
  club.weeklyWageTotal = wages;
  const charges = Math.round(wages * phase.chargePct);
  const upkeepItems = INFRA_DEFS.map((d) => ({ key: d.key, label: d.label, lvl: club.infra[d.key] || 1, amount: getInfraUpkeep(d.key, club.infra[d.key] || 1) }));
  const upkeep = upkeepItems.reduce((sum, x) => sum + x.amount, 0);
  const staffWages = getWeeklyStaffWage(club);
  const net = tv + tickets + merch - wages - charges - upkeep - staffWages;
  return { tv, tickets, merch, wages, staffWages, charges, playerCount: club.roster.length, upkeep, upkeepItems, net, phaseKey: phase.key, phaseLabel: phase.label };
}

export function applyWeeklyFinance(career, isHomeMatch = false) {
  const club = career.clubs[career.userClubId];
  if (!club) return null;
  const fin = computeWeeklyFinance(career, isHomeMatch);
  club.budget = Math.round(club.budget + fin.net);
  const cap = getScoutBankCap(club);
  const gain = getScoutWeeklyGain(club);
  career.scoutCredits = Math.min(cap, getScoutsRemaining(career) + gain);
  return fin;
}
