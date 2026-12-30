// Gestion du staff (Préparateurs / Entraîneurs, Kinés & Recruteurs) + Liste de candidats

import { COUNTRY_ORDER, NAME_POOLS } from '../data/countries.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

export const COACH_ROLES = [
  {
    key: 'attack',
    label: 'Prépa. attaque',
    desc: 'Boost progression Offensif (tirs, passes, appels)',
    statIdx: [2],
    hireCosts: [80000, 180000, 380000, 750000, 1400000],
    weeklyWages: [2200, 5000, 10000, 18000, 32000],
    progBonus: [0.08, 0.16, 0.25, 0.36, 0.48],
  },
  {
    key: 'midfield',
    label: 'Prépa. milieu',
    desc: 'Boost Offensif & Défensif des milieux',
    statIdx: [2, 3],
    hireCosts: [75000, 170000, 360000, 700000, 1300000],
    weeklyWages: [2000, 4600, 9200, 17000, 30000],
    progBonus: [0.08, 0.15, 0.24, 0.34, 0.45],
  },
  {
    key: 'defense',
    label: 'Prépa. défense',
    desc: 'Boost progression Défensif (placement, marquage)',
    statIdx: [3],
    hireCosts: [75000, 170000, 360000, 700000, 1300000],
    weeklyWages: [2000, 4600, 9200, 17000, 30000],
    progBonus: [0.08, 0.16, 0.25, 0.36, 0.48],
  },
  {
    key: 'gk_fit',
    label: 'Prépa. physique / GK',
    desc: 'Boost Vitesse, Force & Gardien · récup forme +',
    statIdx: [0, 1, 4],
    hireCosts: [70000, 160000, 340000, 650000, 1200000],
    weeklyWages: [1900, 4400, 8800, 16000, 28000],
    progBonus: [0.07, 0.14, 0.22, 0.32, 0.42],
  },
];

export const PHYSIO_DEF = {
  maxCountByMedLvl: [1, 1, 2, 2, 3],
  hireCosts: [65000, 150000, 320000, 620000, 1150000],
  weeklyWages: [1800, 4000, 8000, 15000, 26000],
};

export const SCOUT_DEF = {
  maxCountByScoutLvl: [1, 2, 2, 3, 3],
  hireCosts: [60000, 140000, 300000, 580000, 1050000],
  weeklyWages: [1600, 3600, 7200, 13500, 24000],
  obsBonusByLvl: [1, 2, 2, 3, 4],
};

function randomStaffName() {
  const cid = pick(COUNTRY_ORDER);
  const pool = NAME_POOLS[cid] || NAME_POOLS.FRA;
  return `${pick(pool.first)} ${pick(pool.last)}`;
}

export function ensureClubStaff(club) {
  if (!club) return;
  if (!club.staff) {
    club.staff = {
      coaches: { attack: 0, midfield: 0, defense: 0, gk_fit: 0 },
      coachNames: {},
      physios: [],
      scouts: [],
    };
  }
  if (!club.staff.coaches) club.staff.coaches = { attack: 0, midfield: 0, defense: 0, gk_fit: 0 };
  if (!club.staff.coachNames) club.staff.coachNames = {};
  if (!Array.isArray(club.staff.physios)) club.staff.physios = [];
  if (!Array.isArray(club.staff.scouts)) club.staff.scouts = [];
  // Normalise les anciens tableaux de nombres vers { name, lvl }
  club.staff.physios = club.staff.physios.map((x) => (typeof x === 'number' ? { name: randomStaffName(), lvl: x } : x));
  club.staff.scouts = club.staff.scouts.map((x) => (typeof x === 'number' ? { name: randomStaffName(), lvl: x } : x));
}

export function getMaxPhysios(club) {
  const medLvl = clamp(club?.infra?.medical || 1, 1, 5);
  return PHYSIO_DEF.maxCountByMedLvl[medLvl - 1] || 1;
}

export function getMaxScouts(club) {
  const scLvl = clamp(club?.infra?.scouting || 1, 1, 5);
  return SCOUT_DEF.maxCountByScoutLvl[scLvl - 1] || 1;
}

export function getExtraScoutObs(club) {
  if (!club) return 0;
  ensureClubStaff(club);
  return club.staff.scouts.reduce((sum, s) => sum + (SCOUT_DEF.obsBonusByLvl[clamp(s.lvl || 1, 1, 5) - 1] || 1), 0);
}

export function getCoachHireCost(roleKey, targetLvl) {
  const def = COACH_ROLES.find((r) => r.key === roleKey);
  if (!def || targetLvl < 1 || targetLvl > 5) return null;
  return def.hireCosts[targetLvl - 1];
}

export function getCoachWage(roleKey, lvl) {
  const def = COACH_ROLES.find((r) => r.key === roleKey);
  if (!def || lvl < 1 || lvl > 5) return 0;
  return def.weeklyWages[lvl - 1];
}

// =========================================================================
// MARCHÉ DU STAFF (LISTE DE CANDIDATS NOMMÉS)
// =========================================================================
function buildStaffCandidates(clubRep = 65) {
  const maxLvl = clubRep >= 82 ? 5 : clubRep >= 74 ? 4 : clubRep >= 66 ? 3 : 2;
  const minLvl = clubRep >= 80 ? 2 : 1;
  const list = [];
  let seq = 1;

  // 4 préparateurs (1 par secteur)
  for (const r of COACH_ROLES) {
    const lvl = clamp(randInt(minLvl, maxLvl), 1, 5);
    list.push({
      id: `stf_${Date.now()}_${seq++}`,
      type: 'COACH',
      roleKey: r.key,
      roleLabel: r.label,
      desc: r.desc,
      name: randomStaffName(),
      lvl,
      cost: r.hireCosts[lvl - 1],
      wage: r.weeklyWages[lvl - 1],
    });
  }
  // 3 kinés
  for (let i = 0; i < 3; i++) {
    const lvl = clamp(randInt(minLvl, maxLvl), 1, 5);
    list.push({
      id: `stf_${Date.now()}_${seq++}`,
      type: 'PHYSIO',
      roleKey: 'physio',
      roleLabel: 'Kinésithérapeute',
      desc: 'Réduit les blessures & accélère la récup. forme',
      name: randomStaffName(),
      lvl,
      cost: PHYSIO_DEF.hireCosts[lvl - 1],
      wage: PHYSIO_DEF.weeklyWages[lvl - 1],
    });
  }
  // 3 recruteurs
  for (let i = 0; i < 3; i++) {
    const lvl = clamp(randInt(minLvl, maxLvl), 1, 5);
    const bonus = SCOUT_DEF.obsBonusByLvl[lvl - 1];
    list.push({
      id: `stf_${Date.now()}_${seq++}`,
      type: 'SCOUT',
      roleKey: 'scout',
      roleLabel: 'Recruteur',
      desc: `+${bonus} observation(s) mercato par semaine`,
      name: randomStaffName(),
      lvl,
      cost: SCOUT_DEF.hireCosts[lvl - 1],
      wage: SCOUT_DEF.weeklyWages[lvl - 1],
    });
  }
  return list;
}

export function ensureStaffMarket(career) {
  if (!career) return [];
  const club = career.clubs?.[career.userClubId];
  const key = `${career.season}_${Math.floor((career.roundIdx || 0) / 4)}`;
  if (!Array.isArray(career.staffMarket) || !career.staffMarket.length || career.staffMarketKey !== key) {
    career.staffMarket = buildStaffCandidates(club?.rep || 65);
    career.staffMarketKey = key;
  }
  return career.staffMarket;
}

export function refreshStaffMarket(career) {
  const club = career?.clubs?.[career.userClubId];
  career.staffMarket = buildStaffCandidates(club?.rep || 65);
  return { ok: true, msg: 'Liste des candidats actualisée.' };
}

export function hireStaffCandidate(career, candidateId) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  const market = ensureStaffMarket(career);
  const idx = market.findIndex((c) => c.id === candidateId);
  if (idx < 0) return { ok: false, msg: 'Candidat introuvable.' };
  const cand = market[idx];

  if (club.budget < cand.cost) {
    return { ok: false, msg: `Budget insuffisant (${(cand.cost / 1e6).toFixed(2)} M€ requis).` };
  }

  if (cand.type === 'COACH') {
    club.budget -= cand.cost;
    club.staff.coaches[cand.roleKey] = cand.lvl;
    club.staff.coachNames[cand.roleKey] = cand.name;
    market.splice(idx, 1);
    return { ok: true, msg: `${cand.name} (${cand.roleLabel} Niv. ${cand.lvl}/5) recruté !` };
  }

  if (cand.type === 'PHYSIO') {
    const max = getMaxPhysios(club);
    if (club.staff.physios.length >= max) {
      return { ok: false, msg: `Places kiné complètes (${club.staff.physios.length}/${max}). Améliore le Centre kiné.` };
    }
    club.budget -= cand.cost;
    club.staff.physios.push({ name: cand.name, lvl: cand.lvl });
    market.splice(idx, 1);
    return { ok: true, msg: `Kiné ${cand.name} (Niv. ${cand.lvl}/5) recruté !` };
  }

  if (cand.type === 'SCOUT') {
    const max = getMaxScouts(club);
    if (club.staff.scouts.length >= max) {
      return { ok: false, msg: `Places recruteur complètes (${club.staff.scouts.length}/${max}). Améliore le Centre de recrutement.` };
    }
    club.budget -= cand.cost;
    club.staff.scouts.push({ name: cand.name, lvl: cand.lvl });
    market.splice(idx, 1);
    return { ok: true, msg: `Recruteur ${cand.name} (Niv. ${cand.lvl}/5) recruté !` };
  }

  return { ok: false, msg: 'Type de staff inconnu.' };
}

export function fireCoach(career, roleKey) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  if ((club.staff.coaches[roleKey] || 0) <= 0) return { ok: false, msg: 'Aucun préparateur à ce poste.' };
  club.staff.coaches[roleKey] = 0;
  delete club.staff.coachNames[roleKey];
  return { ok: true, msg: 'Contrat terminé.' };
}

export function firePhysio(career, idx) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  if (idx < 0 || idx >= club.staff.physios.length) return { ok: false, msg: 'Kiné introuvable.' };
  club.staff.physios.splice(idx, 1);
  return { ok: true, msg: 'Contrat de kiné terminé.' };
}

export function fireScout(career, idx) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  if (idx < 0 || idx >= club.staff.scouts.length) return { ok: false, msg: 'Recruteur introuvable.' };
  club.staff.scouts.splice(idx, 1);
  return { ok: true, msg: 'Contrat de recruteur terminé.' };
}

// Compatibilité ascendante
export function hireOrUpgradeCoach(career, roleKey) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  const cur = club.staff.coaches[roleKey] || 0;
  if (cur >= 5) return { ok: false, msg: 'Niveau max atteint (5/5).' };
  const next = cur + 1;
  const cost = getCoachHireCost(roleKey, next);
  if (club.budget < cost) return { ok: false, msg: `Budget insuffisant (${(cost / 1e6).toFixed(2)} M€ requis).` };
  club.budget -= cost;
  club.staff.coaches[roleKey] = next;
  if (!club.staff.coachNames[roleKey]) club.staff.coachNames[roleKey] = randomStaffName();
  return { ok: true, msg: `Préparateur promu au niveau ${next}/5 !` };
}

export function hirePhysio(career, lvl = 1) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  if (club.staff.physios.length >= getMaxPhysios(club)) return { ok: false, msg: 'Places kiné complètes.' };
  const safeLvl = clamp(Number(lvl || 1), 1, 5);
  const cost = PHYSIO_DEF.hireCosts[safeLvl - 1];
  if (club.budget < cost) return { ok: false, msg: 'Budget insuffisant.' };
  club.budget -= cost;
  club.staff.physios.push({ name: randomStaffName(), lvl: safeLvl });
  return { ok: true, msg: `Kiné Niv. ${safeLvl} recruté !` };
}

export function upgradePhysio(career, idx) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  const item = club.staff.physios[idx];
  if (!item || item.lvl >= 5) return { ok: false, msg: 'Déjà au max.' };
  const cost = PHYSIO_DEF.hireCosts[item.lvl];
  if (club.budget < cost) return { ok: false, msg: 'Budget insuffisant.' };
  club.budget -= cost;
  item.lvl += 1;
  return { ok: true, msg: `Kiné promu au niveau ${item.lvl}/5 !` };
}

export function getWeeklyStaffWage(club) {
  if (!club) return 0;
  ensureClubStaff(club);
  let total = 0;
  for (const r of COACH_ROLES) {
    const lvl = club.staff.coaches[r.key] || 0;
    if (lvl > 0) total += getCoachWage(r.key, lvl);
  }
  for (const p of club.staff.physios) {
    total += PHYSIO_DEF.weeklyWages[clamp(p.lvl || 1, 1, 5) - 1] || 0;
  }
  for (const s of club.staff.scouts) {
    total += SCOUT_DEF.weeklyWages[clamp(s.lvl || 1, 1, 5) - 1] || 0;
  }
  return total;
}

export function getStaffEffects(club) {
  ensureClubStaff(club);
  const medLvl = clamp(club?.infra?.medical || 1, 1, 5);
  const physioSum = club.staff.physios.reduce((s, x) => s + (x.lvl || 1), 0);
  const fitCoachLvl = club.staff.coaches.gk_fit || 0;

  return {
    injuryRiskMult: clamp(1 - (medLvl - 1) * 0.08 - physioSum * 0.055, 0.35, 1.0),
    extraFitRecovery: Math.min(8, Math.floor(physioSum * 0.7) + (fitCoachLvl >= 3 ? 2 : fitCoachLvl >= 1 ? 1 : 0)),
    extraHealChance: clamp((medLvl - 1) * 0.1 + physioSum * 0.06, 0, 0.65),
  };
}

export function getCoachProgBonus(club, statIdx) {
  if (!club) return 0;
  ensureClubStaff(club);
  let bonus = 0;
  for (const r of COACH_ROLES) {
    if (!r.statIdx.includes(statIdx)) continue;
    const lvl = club.staff.coaches[r.key] || 0;
    if (lvl > 0) bonus += r.progBonus[lvl - 1] || 0;
  }
  return bonus;
}
