import { COUNTRY_ORDER, NAME_POOLS } from '../data/countries.js';
import {
  computeTeamOvr,
  calcPlayerValue,
  calcPlayerWage,
  generatePlayerStats,
  ensureClubInfraState,
} from './generator.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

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
  return 1 + lvl;
}

export function getScoutsRemaining(career) {
  const club = career.clubs[career.userClubId];
  const max = getScoutsMaxPerWeek(club);
  const used = career.scoutsUsedThisWeek || 0;
  return Math.max(0, max - used);
}

export function getScoutedOvrDisplay(player, userClub) {
  if (!player) return '?';
  if (player.known || (player.sc || 0) >= 100) return `${player.ovr}`;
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
  return { ok: true, msg: `${target.player.n} observé : OVR ${target.player.ovr} (Pot. ${target.player.pot}).` };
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
        attrV: 2,
        econV: 2,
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
// RECHERCHE & OPÉRATIONS MERCATO
// =========================================================================
export function searchMarketPlayers(career, { pos = 'ALL', maxPrice = 999999999, query = '' } = {}) {
  const q = (query || '').trim().toLowerCase();
  const userClubId = career.userClubId;
  const results = [];

  for (const club of Object.values(career.clubs)) {
    if (club.id === userClubId) continue;
    for (const p of club.roster) {
      if (pos !== 'ALL' && p.pos !== pos) continue;
      if (p.val > maxPrice) continue;
      if (q && !p.n.toLowerCase().includes(q) && !club.name.toLowerCase().includes(q)) continue;
      results.push({ player: p, club });
    }
  }
  results.sort((a, b) => b.player.val - a.player.val);
  return results.slice(0, 40);
}

function recalcWages(club) {
  club.weeklyWageTotal = club.roster.reduce((s, p) => s + (p.sal || 0), 0);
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
    return { ok: false, reason: `${player.n} vise un club d'un niveau plus proche (écart de note trop grand).` };
  }
  return { ok: true, reason: '' };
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

  const price = Math.round((player.val * 1.1) / 10000) * 10000;
  if (userClub.budget < price) return { ok: false, msg: `Budget insuffisant (${(price / 1e6).toFixed(2)} M€ requis).` };

  seller.roster.splice(idx, 1);
  player.known = true;
  player.sc = 100;
  player.con = 3;
  userClub.roster.push(player);

  userClub.budget -= price;
  seller.budget += price;
  recalcWages(userClub);
  recalcWages(seller);
  return { ok: true, msg: `${player.n} rejoint ${userClub.name} pour ${(price / 1e6).toFixed(2)} M€ !` };
}

export function loanPlayer(career, playerId, fromClubId) {
  if (!isTransferWindowOpen(career)) return { ok: false, msg: 'Le mercato est actuellement fermé.' };
  const userClub = career.clubs[career.userClubId];
  const seller = career.clubs[fromClubId];
  if (!userClub || !seller) return { ok: false, msg: 'Club introuvable.' };
  if (userClub.budget < 0) return { ok: false, msg: 'Budget dans le rouge : impossible d\'emprunter.' };

  const idx = seller.roster.findIndex((p) => p.id === playerId);
  if (idx < 0) return { ok: false, msg: 'Joueur introuvable.' };
  const player = seller.roster[idx];

  const elig = getLoanEligibility(career, player, seller);
  if (!elig.ok) return { ok: false, msg: elig.reason };

  const loanFee = Math.max(40000, Math.round((player.val * 0.14) / 10000) * 10000);
  if (userClub.budget < loanFee) return { ok: false, msg: `Frais de prêt trop élevés (${(loanFee / 1e6).toFixed(2)} M€).` };

  seller.roster.splice(idx, 1);
  player.known = true;
  player.sc = 100;
  player.onLoanFrom = fromClubId;
  userClub.roster.push(player);

  userClub.budget -= loanFee;
  seller.budget += loanFee;
  recalcWages(userClub);
  recalcWages(seller);
  return { ok: true, msg: `${player.n} arrive en prêt pour ${(loanFee / 1e6).toFixed(2)} M€ !` };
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

export function sellPlayer(career, playerId) {
  if (!isTransferWindowOpen(career)) return { ok: false, msg: 'Ventes possibles uniquement pendant le mercato.' };
  const userClub = career.clubs[career.userClubId];
  if (!userClub) return { ok: false, msg: 'Club introuvable.' };
  if (userClub.roster.length <= 16) return { ok: false, msg: 'Impossible de vendre : minimum 16 joueurs requis.' };

  const idx = userClub.roster.findIndex((p) => p.id === playerId);
  if (idx < 0) return { ok: false, msg: 'Joueur introuvable.' };
  const player = userClub.roster[idx];
  if (player.onLoanFrom) return { ok: false, msg: 'Impossible de vendre un joueur prêté.' };
  if (player.pos === 'GK' && userClub.roster.filter((x) => x.pos === 'GK').length <= 1) {
    return { ok: false, msg: 'Impossible de vendre ton dernier gardien.' };
  }

  const salePrice = Math.max(50000, Math.round((player.val * 0.85) / 10000) * 10000);
  userClub.roster.splice(idx, 1);
  userClub.budget += salePrice;
  recalcWages(userClub);
  return { ok: true, msg: `${player.n} vendu pour ${(salePrice / 1e6).toFixed(2)} M€ !` };
}

// =========================================================================
// INFRASTRUCTURES (4 BÂTIMENTS, NIVEAUX 1 À 5 + ENTRETIEN + VÉTUSTÉ)
// =========================================================================
export const INFRA_DEFS = [
  {
    key: 'stadium',
    label: 'Stade',
    desc: '+6 000 places & recettes billetterie',
    upgradeCosts: [10000000, 24000000, 50000000, 95000000],
    upkeepByLvl: [8000, 22000, 45000, 85000, 145000],
    wearRange: [10, 17],
  },
  {
    key: 'training',
    label: 'Centre d\'entraînement',
    desc: 'Progression des attributs + rapide',
    upgradeCosts: [1000000, 2500000, 6000000, 13000000],
    upkeepByLvl: [5000, 12000, 25000, 48000, 82000],
    wearRange: [13, 21],
  },
  {
    key: 'youth',
    label: 'Centre de formation',
    desc: 'Meilleurs jeunes promus chaque été',
    upgradeCosts: [800000, 2000000, 5000000, 11000000],
    upkeepByLvl: [4000, 10000, 21000, 40000, 68000],
    wearRange: [12, 20],
  },
  {
    key: 'scouting',
    label: 'Centre de recrutement',
    desc: 'Moins de brouillard & + d\'obs/sem',
    upgradeCosts: [500000, 1400000, 3500000, 8000000],
    upkeepByLvl: [3000, 8000, 16000, 30000, 52000],
    wearRange: [11, 18],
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
// FINANCES HEBDOMADAIRES (RECALCULÉES EN DIRECT SUR L'EFFECTIF)
// =========================================================================
export function computeWeeklyFinance(career, isHomeMatch = false) {
  const club = career.clubs[career.userClubId];
  if (!club) return { tv: 0, tickets: 0, wages: 0, playerCount: 0, upkeep: 0, upkeepItems: [], net: 0 };
  ensureClubInfraState(club);

  const tv = club.div === 1
    ? Math.round(110000 + Math.pow(Math.max(0, (club.rep || 65) - 60), 1.65) * 6800)
    : Math.round(30000 + Math.max(0, (club.rep || 55) - 48) * 3800);

  const fillRate = clamp(0.58 + ((club.rep || 60) - 60) * 0.01, 0.52, 0.96);
  const ticketPrice = club.div === 1
    ? Math.round(22 + Math.max(0, (club.rep || 68) - 68) * 1.1)
    : 15;
  const tickets = isHomeMatch ? Math.round((club.stadiumCap || 10000) * fillRate * ticketPrice) : 0;

  const wages = club.roster.reduce((s, p) => s + (p.sal || 0), 0);
  club.weeklyWageTotal = wages;
  const upkeepItems = INFRA_DEFS.map((d) => {
    const lvl = club.infra[d.key] || 1;
    return { key: d.key, label: d.label, lvl, amount: getInfraUpkeep(d.key, lvl) };
  });
  const upkeep = upkeepItems.reduce((sum, x) => sum + x.amount, 0);
  const net = tv + tickets - wages - upkeep;
  return { tv, tickets, wages, playerCount: club.roster.length, upkeep, upkeepItems, net };
}

export function applyWeeklyFinance(career, isHomeMatch = false) {
  const club = career.clubs[career.userClubId];
  if (!club) return null;
  const fin = computeWeeklyFinance(career, isHomeMatch);
  club.budget = Math.round(club.budget + fin.net);
  career.scoutsUsedThisWeek = 0;
  return fin;
}
