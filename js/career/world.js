// Lot 6D : Monde vivant — Conseil d'administration, Mercato IA ↔ IA & Offres spontanées

import { COUNTRIES } from '../data/countries.js';
import { computeTeamOvr } from './generator.js';
import { isTransferWindowOpen, getEffectiveWage } from './market.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

function recalcWages(club) {
  if (!club?.roster) return;
  club.weeklyWageTotal = club.roster.reduce((s, p) => s + getEffectiveWage(p), 0);
}

// =========================================================================
// 1. CONSEIL D'ADMINISTRATION (OBJECTIFS, CONFIANCE & LICENCIEMENT)
// =========================================================================
export function initBoardForSeason(career, club, league) {
  if (!career || !club || !league) return null;
  const n = league.clubIds?.length || 18;
  const sortedReps = (league.clubIds || [])
    .map((id) => ({ id, rep: career.clubs?.[id]?.rep || 65 }))
    .sort((a, b) => b.rep - a.rep);
  const expectedRank = Math.max(1, sortedReps.findIndex((x) => x.id === club.id) + 1);

  let targetRank;
  let label;
  if (club.div === 2) {
    if (expectedRank <= 3) { targetRank = Math.min(n, 3); label = 'Viser la montée (Top 3)'; }
    else if (expectedRank <= 8) { targetRank = Math.min(n, 8); label = 'Première moitié de tableau (Top 8)'; }
    else { targetRank = Math.min(n, Math.max(10, n - 4)); label = 'Assurer un maintien serein'; }
  } else {
    if (expectedRank <= 2) { targetRank = 2; label = 'Jouer le titre (Top 2)'; }
    else if (expectedRank <= 5) { targetRank = 5; label = 'Qualification européenne (Top 5)'; }
    else if (expectedRank <= 10) { targetRank = 10; label = 'Finir dans le Top 10'; }
    else { targetRank = Math.max(12, n - (league.relegate || 3)); label = 'Assurer le maintien en D1'; }
  }

  career.board = {
    season: career.season || 1,
    targetRank,
    label,
    confidence: clamp(career.board?.confidence ?? 68, 55, 85),
    warningSent: false,
    sacked: false,
    lastDelta: 0,
  };
  return career.board;
}

export function ensureBoardState(career) {
  if (!career) return null;
  const club = career.clubs?.[career.userClubId];
  const lg = career.countries?.[career.countryId]?.leagues?.[career.div];
  if (!club || !lg) return null;
  if (!career.board || career.board.season !== (career.season || 1)) {
    return initBoardForSeason(career, club, lg);
  }
  return career.board;
}

/**
 * Met à jour la confiance du conseil après chaque match.
 * Retourne { delta, confidence, warning, sacked }.
 */
export function updateBoardAfterMatch(career, { outcome = 'D', comp = 'LEAGUE' } = {}) {
  const board = ensureBoardState(career);
  if (!board || career.phase === 'INTRO') return { delta: 0, confidence: 70, warning: false, sacked: false };

  const club = career.clubs?.[career.userClubId];
  const lg = career.countries?.[career.countryId]?.leagues?.[career.div];
  const rank = (lg?.table?.findIndex((r) => r.clubId === club?.id) ?? -1) + 1;

  let delta = outcome === 'W' ? 4 : outcome === 'D' ? 0 : -5;
  if (comp === 'CUP' || comp === 'EURO') {
    delta = outcome === 'W' ? 5 : outcome === 'D' ? 1 : -3;
  }

  // Ajustement selon l'écart au classement après la 6e journée
  const played = career.roundIdx || 0;
  if (played >= 6 && rank > 0) {
    const gap = rank - board.targetRank;
    if (gap <= -2) delta += 2;
    else if (gap >= 4) delta -= 3;
    else if (gap >= 2) delta -= 1;
  }

  // Malus si trésorerie dans le rouge
  if ((club?.budget || 0) < 0) delta -= 2;

  board.confidence = clamp((board.confidence ?? 68) + delta, 0, 100);
  board.lastDelta = delta;

  const warning = board.confidence <= 30 && board.confidence > 14;
  // Licenciement possible uniquement à partir de la 10e journée si confiance <= 14%
  const sacked = played >= 10 && board.confidence <= 14;
  if (sacked) board.sacked = true;

  return { delta, confidence: board.confidence, warning, sacked };
}

/**
 * Génère 3 clubs de rebond (souvent un cran en dessous) en cas de licenciement.
 */
export function getReboundClubOffers(career) {
  const current = career.clubs?.[career.userClubId];
  const rep = Math.max(52, (career.manager?.rep || 35) + 25);
  const candidates = Object.values(career.clubs || {})
    .filter((c) => c.id !== current?.id)
    .map((c) => ({
      c,
      dist: Math.abs((c.rep || 65) - Math.min(rep, (current?.rep || 70) - 3)) + Math.random() * 10,
    }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 3)
    .map(({ c }) => ({
      clubId: c.id,
      name: c.name,
      short: c.short,
      countryId: c.country,
      div: c.div,
      ovr: computeTeamOvr(c),
      budget: c.budget,
      homeKit: c.homeKit,
    }));
  return candidates;
}

// =========================================================================
// 2. MERCATO IA ↔ IA (TRANSFERTS ENTRE AUTRES CLUBS)
// =========================================================================
export function runAiTransferTick(career) {
  if (!career || !isTransferWindowOpen(career)) return [];
  career.transferNews = career.transferNews || [];
  const userClubId = career.userClubId;
  const allClubs = Object.values(career.clubs || {}).filter((c) => c.id !== userClubId);
  if (allClubs.length < 4) return [];

  const dealsCount = randInt(2, 4);
  const newDeals = [];

  for (let i = 0; i < dealsCount; i++) {
    const buyer = allClubs[Math.floor(Math.random() * allClubs.length)];
    if (!buyer || (buyer.budget || 0) < 350000 || (buyer.roster?.length || 0) >= 24) continue;

    // Cherche un vendeur d'un niveau proche ou légèrement inférieur
    const sellers = allClubs.filter((c) => c.id !== buyer.id && (c.roster?.length || 0) > 17);
    if (!sellers.length) continue;
    const seller = sellers[Math.floor(Math.random() * sellers.length)];

    const targetPool = seller.roster.filter((p) => {
      if (p.onLoanFrom) return false;
      if (p.pos === 'GK' && seller.roster.filter((x) => x.pos === 'GK').length <= 1) return false;
      const price = Math.round(((p.val || 0) * 1.05) / 10000) * 10000;
      if (price <= 0 || price > buyer.budget * 0.72) return false;
      return Math.abs((p.ovr || 65) - (buyer.rep || 65)) <= 7;
    });
    if (!targetPool.length) continue;

    const player = targetPool[Math.floor(Math.random() * targetPool.length)];
    const price = Math.round(((player.val || 100000) * (0.95 + Math.random() * 0.18)) / 10000) * 10000;
    if (buyer.budget < price) continue;

    const pIdx = seller.roster.findIndex((x) => x.id === player.id);
    if (pIdx < 0) continue;

    seller.roster.splice(pIdx, 1);
    player.con = 3;
    buyer.roster.push(player);
    buyer.budget = Math.max(0, buyer.budget - price);
    seller.budget += price;
    recalcWages(buyer);
    recalcWages(seller);

    const deal = {
      id: `deal_${Date.now()}_${i}_${Math.floor(Math.random() * 999)}`,
      season: career.season,
      round: (career.roundIdx || 0) + 1,
      playerId: player.id,
      playerName: player.n,
      pos: player.pos,
      ovr: player.ovr,
      fromId: seller.id,
      fromName: seller.short,
      toId: buyer.id,
      toName: buyer.short,
      toFlag: COUNTRIES[buyer.country]?.flag || '',
      amount: price,
    };
    newDeals.push(deal);
    career.transferNews.unshift(deal);
  }

  if (career.transferNews.length > 25) career.transferNews.length = 25;
  return newDeals;
}

// =========================================================================
// 3. OFFRES SPONTANÉES REÇUES POUR TES JOUEURS
// =========================================================================
export function rollIncomingOfferForUser(career) {
  if (!career || !isTransferWindowOpen(career)) return null;
  const userClub = career.clubs?.[career.userClubId];
  if (!userClub || userClub.roster.length <= 16) return null;

  career.incomingOffers = Array.isArray(career.incomingOffers) ? career.incomingOffers : [];
  // Maximum 3 offres simultanées en attente
  if (career.incomingOffers.length >= 3) return null;
  // ~42% de chance par journée de mercato de recevoir une approche spontanée
  if (Math.random() > 0.42) return null;

  const eligible = userClub.roster.filter((p) => {
    if (p.onLoanFrom) return false;
    if (p.pos === 'GK' && userClub.roster.filter((x) => x.pos === 'GK').length <= 1) return false;
    if (career.incomingOffers.some((o) => o.playerId === p.id)) return false;
    return true;
  });
  if (!eligible.length) return null;

  // Favorise les joueurs jeunes, bien notés ou en forme (buts/passes)
  const weighted = eligible.map((p) => {
    const form = (p.gs?.[1] || 0) * 1.5 + (p.gs?.[2] || 0);
    const w = 1 + (p.age <= 24 ? 1.5 : 0) + (p.ovr >= 75 ? 1.5 : 0) + form * 0.4;
    return { p, w };
  });
  const totalW = weighted.reduce((s, x) => s + x.w, 0);
  let r = Math.random() * totalW;
  let picked = eligible[0];
  for (const item of weighted) { r -= item.w; if (r <= 0) { picked = item.p; break; } }

  const buyers = Object.values(career.clubs || {})
    .filter((c) => c.id !== userClub.id && (c.budget || 0) >= (picked.val || 100000) * 0.85)
    .map((c) => ({ c, score: Math.abs((c.rep || 65) - picked.ovr) + Math.random() * 12 }))
    .sort((a, b) => a.score - b.score);

  const buyer = buyers[0]?.c;
  if (!buyer) return null;

  const baseRef = Math.max(picked.val || 100000, Math.round((picked.val || 100000) * (picked.transferListed ? 0.92 : 1.08) / 10000) * 10000);
  const mult = clamp(0.95 + Math.random() * 0.20, 0.92, 1.18);
  const amount = Math.max(60000, Math.round((baseRef * mult) / 10000) * 10000);
  const maxMult = picked.transferListed ? 1.16 : 1.32;
  const maxAmount = Math.max(amount, Math.round((baseRef * maxMult) / 10000) * 10000);
  const offer = {
    id: `inc_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
    playerId: picked.id,
    playerName: picked.n,
    playerPos: picked.pos,
    playerOvr: picked.ovr,
    buyerId: buyer.id,
    buyerName: buyer.name,
    buyerFlag: COUNTRIES[buyer.country]?.flag || '',
    buyerDiv: buyer.div,
    amount,
    maxAmount,
    countered: false,
    round: (career.roundIdx || 0) + 1,
  };
  career.incomingOffers.unshift(offer);
  return offer;
}

export function acceptIncomingOffer(career, offerId) {
  const userClub = career?.clubs?.[career.userClubId];
  if (!userClub) return { ok: false, msg: 'Club introuvable.' };
  if (userClub.roster.length <= 16) return { ok: false, msg: 'Impossible de vendre : minimum 16 joueurs requis.' };

  const list = career.incomingOffers || [];
  const oIdx = list.findIndex((o) => o.id === offerId);
  if (oIdx < 0) return { ok: false, msg: 'Offre introuvable.' };
  const offer = list[oIdx];

  const pIdx = userClub.roster.findIndex((p) => p.id === offer.playerId);
  if (pIdx < 0) { list.splice(oIdx, 1); return { ok: false, msg: 'Joueur déjà parti.' }; }
  const player = userClub.roster[pIdx];
  if (player.pos === 'GK' && userClub.roster.filter((x) => x.pos === 'GK').length <= 1) {
    return { ok: false, msg: 'Impossible de vendre ton dernier gardien.' };
  }

  userClub.roster.splice(pIdx, 1);
  userClub.budget += offer.amount;
  if (career.focusPlayerId === player.id) career.focusPlayerId = null;

  const buyer = career.clubs?.[offer.buyerId];
  if (buyer) {
    player.con = 3;
    buyer.roster.push(player);
    buyer.budget = Math.max(0, (buyer.budget || 0) - offer.amount);
    recalcWages(buyer);
  }
  recalcWages(userClub);
  list.splice(oIdx, 1);

  career.transferNews = career.transferNews || [];
  career.transferNews.unshift({
    id: `deal_u_${Date.now()}`,
    season: career.season,
    round: (career.roundIdx || 0) + 1,
    playerId: player.id,
    playerName: player.n,
    pos: player.pos,
    ovr: player.ovr,
    fromId: userClub.id,
    fromName: userClub.short,
    toId: buyer?.id || offer.buyerId,
    toName: buyer?.short || offer.buyerName,
    toFlag: offer.buyerFlag,
    amount: offer.amount,
  });

  return { ok: true, msg: `${player.n} transféré à ${offer.buyerName} pour ${(offer.amount / 1e6).toFixed(2)} M€ !` };
}

export function rejectIncomingOffer(career, offerId) {
  const list = career?.incomingOffers || [];
  const oIdx = list.findIndex((o) => o.id === offerId);
  if (oIdx < 0) return { ok: false, msg: 'Offre introuvable.' };
  const [removed] = list.splice(oIdx, 1);
  return { ok: true, msg: `Offre de ${removed.buyerName} pour ${removed.playerName} refusée.` };
}

export function counterIncomingOffer(career, offerId, rawAmount) {
  const list = career?.incomingOffers || [];
  const oIdx = list.findIndex((o) => o.id === offerId);
  if (oIdx < 0) return { ok: false, msg: 'Offre introuvable.' };
  const offer = list[oIdx];
  const wanted = Math.max(offer.amount + 10000, Math.round((Number(rawAmount) || 0) / 10000) * 10000);
  if (!Number.isFinite(wanted) || wanted <= offer.amount) {
    return { ok: false, msg: 'Indique un montant supérieur à l\'offre actuelle.' };
  }
  const maxAmt = offer.maxAmount || Math.round(offer.amount * 1.24 / 10000) * 10000;
  const buyer = career.clubs?.[offer.buyerId];
  const buyerCap = buyer ? Math.max(offer.amount, buyer.budget || 0) : maxAmt;
  const ceiling = Math.min(maxAmt, buyerCap > 0 ? buyerCap : maxAmt);

  if (wanted <= ceiling) {
    offer.amount = wanted;
    offer.countered = true;
    offer.status = 'ACCEPTED';
    return { ok: true, msg: `${offer.buyerName} accepte ta contre-proposition à ${(wanted / 1e6).toFixed(2)} M€ pour ${offer.playerName} !` };
  }
  if (wanted <= ceiling * 1.15 && !offer.countered) {
    const mid = Math.max(offer.amount + 10000, Math.round(((offer.amount + ceiling) * 0.5) / 10000) * 10000);
    offer.amount = Math.min(mid, ceiling);
    offer.countered = true;
    offer.status = 'COUNTER';
    return { ok: true, msg: `${offer.buyerName} refuse ${(wanted / 1e6).toFixed(2)} M€ mais relance à ${(offer.amount / 1e6).toFixed(2)} M€ (dernière offre).` };
  }
  const [removed] = list.splice(oIdx, 1);
  return { ok: false, msg: `${removed.buyerName} juge ${(wanted / 1e6).toFixed(2)} M€ trop élevé et retire son offre pour ${removed.playerName}.` };
}
