// Gestion du staff (5 Préparateurs, Kinés & Recruteurs) + Liste de candidats + Formations payantes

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
    key: 'fitness',
    label: 'Prépa. physique',
    desc: 'Boost Vitesse & Force · récup. forme +',
    statIdx: [0, 1],
    hireCosts: [70000, 160000, 340000, 650000, 1200000],
    weeklyWages: [1900, 4400, 8800, 16000, 28000],
    progBonus: [0.08, 0.15, 0.24, 0.34, 0.45],
  },
  {
    key: 'gk',
    label: 'Entraîneur gardiens',
    desc: 'Boost progression Gardien (plongeons, réflexes)',
    statIdx: [4],
    hireCosts: [65000, 150000, 320000, 620000, 1150000],
    weeklyWages: [1800, 4000, 8200, 15000, 26000],
    progBonus: [0.09, 0.18, 0.28, 0.38, 0.50],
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
      coaches: { attack: 0, midfield: 0, defense: 0, fitness: 0, gk: 0 },
      coachNames: {},
      physios: [],
      scouts: [],
    };
  }
  if (!club.staff.coaches) club.staff.coaches = { attack: 0, midfield: 0, defense: 0, fitness: 0, gk: 0 };
  if (!club.staff.coachNames) club.staff.coachNames = {};

  // Migration douce de l'ancien poste fusionné gk_fit vers fitness + gk
  if (typeof club.staff.coaches.gk_fit === 'number') {
    if (club.staff.coaches.gk_fit > 0) {
      if (!club.staff.coaches.fitness) {
        club.staff.coaches.fitness = club.staff.coaches.gk_fit;
        if (club.staff.coachNames.gk_fit) club.staff.coachNames.fitness = club.staff.coachNames.gk_fit;
      }
      if (!club.staff.coaches.gk) {
        club.staff.coaches.gk = club.staff.coaches.gk_fit;
        club.staff.coachNames.gk = randomStaffName();
      }
    }
    delete club.staff.coaches.gk_fit;
    delete club.staff.coachNames.gk_fit;
  }
  for (const r of COACH_ROLES) {
    if (typeof club.staff.coaches[r.key] !== 'number') club.staff.coaches[r.key] = 0;
  }

  if (!Array.isArray(club.staff.physios)) club.staff.physios = [];
  if (!Array.isArray(club.staff.scouts)) club.staff.scouts = [];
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

// Coût d'une formation interne pour faire progresser un membre du staff (70% du coût de recrutement du niveau cible)
export function getStaffTrainCost(type, keyOrNull, currentLvl) {
  if (!currentLvl || currentLvl >= 5) return null;
  const nextLvl = currentLvl + 1;
  let base = 0;
  if (type === 'COACH') base = getCoachHireCost(keyOrNull, nextLvl) || 0;
  else if (type === 'PHYSIO') base = PHYSIO_DEF.hireCosts[nextLvl - 1] || 0;
  else if (type === 'SCOUT') base = SCOUT_DEF.hireCosts[nextLvl - 1] || 0;
  if (!base) return null;
  return Math.max(40000, Math.round((base * 0.72) / 10000) * 10000);
}

export function trainCoach(career, roleKey) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  const cur = club.staff.coaches[roleKey] || 0;
  if (cur <= 0) return { ok: false, msg: 'Poste vacant : recrute d\'abord un candidat.' };
  if (cur >= 5) return { ok: false, msg: 'Niveau maximum déjà atteint (5/5).' };
  const cost = getStaffTrainCost('COACH', roleKey, cur);
  if (club.budget < cost) return { ok: false, msg: `Budget insuffisant (${(cost / 1e6).toFixed(2)} M€ requis).` };
  club.budget -= cost;
  club.staff.coaches[roleKey] = cur + 1;
  const name = club.staff.coachNames?.[roleKey] || 'Préparateur';
  return { ok: true, msg: `Formation terminée : ${name} passe Niv. ${cur + 1}/5 !` };
}

export function trainPhysio(career, idx) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  const item = club.staff.physios[idx];
  if (!item) return { ok: false, msg: 'Kiné introuvable.' };
  if (item.lvl >= 5) return { ok: false, msg: 'Niveau maximum atteint (5/5).' };
  const cost = getStaffTrainCost('PHYSIO', null, item.lvl);
  if (club.budget < cost) return { ok: false, msg: `Budget insuffisant (${(cost / 1e6).toFixed(2)} M€ requis).` };
  club.budget -= cost;
  item.lvl += 1;
  return { ok: true, msg: `Formation terminée : ${item.name} passe Niv. ${item.lvl}/5 !` };
}

export function trainScout(career, idx) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  const item = club.staff.scouts[idx];
  if (!item) return { ok: false, msg: 'Recruteur introuvable.' };
  if (item.lvl >= 5) return { ok: false, msg: 'Niveau maximum atteint (5/5).' };
  const cost = getStaffTrainCost('SCOUT', null, item.lvl);
  if (club.budget < cost) return { ok: false, msg: `Budget insuffisant (${(cost / 1e6).toFixed(2)} M€ requis).` };
  club.budget -= cost;
  item.lvl += 1;
  return { ok: true, msg: `Formation terminée : ${item.name} passe Niv. ${item.lvl}/5 !` };
}

// =========================================================================
// MARCHÉ DU STAFF (RENOUVELLEMENT NATUREL TOUTES LES 4 JOURNÉES)
// =========================================================================
function buildStaffCandidates(clubRep = 65) {
  const maxLvl = clubRep >= 82 ? 5 : clubRep >= 74 ? 4 : clubRep >= 66 ? 3 : 2;
  const minLvl = clubRep >= 80 ? 2 : 1;
  const list = [];
  let seq = 1;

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
  for (let i = 0; i < 3; i++) {
    const lvl = clamp(randInt(minLvl, maxLvl), 1, 5);
    const bonus = SCOUT_DEF.obsBonusByLvl[lvl - 1];
    list.push({
      id: `stf_${Date.now()}_${seq++}`,
      type: 'SCOUT',
      roleKey: 'scout',
      roleLabel: 'Recruteur',
      desc: `+${bonus} crédit(s) d'observation / sem. en banque`,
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
  const fitCoachLvl = club.staff.coaches.fitness || 0;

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
