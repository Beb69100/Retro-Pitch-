// Gestion du staff technique (entraîneurs par secteur) & médical (kinés)

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const COACH_ROLES = [
  {
    key: 'attack',
    label: 'Entraîneur attaque',
    desc: 'Boost progression Offensif (tirs, passes, appels)',
    statIdx: [2],
    hireCosts: [120000, 320000, 750000, 1600000, 3200000],
    weeklyWages: [2500, 6000, 13000, 26000, 48000],
    progBonus: [0.08, 0.16, 0.25, 0.36, 0.48],
  },
  {
    key: 'midfield',
    label: 'Entraîneur milieu',
    desc: 'Boost Offensif & Défensif des milieux',
    statIdx: [2, 3],
    hireCosts: [110000, 300000, 700000, 1500000, 3000000],
    weeklyWages: [2400, 5600, 12000, 24000, 44000],
    progBonus: [0.08, 0.15, 0.24, 0.34, 0.45],
  },
  {
    key: 'defense',
    label: 'Entraîneur défense',
    desc: 'Boost progression Défensif (placement, marquage)',
    statIdx: [3],
    hireCosts: [110000, 300000, 700000, 1500000, 3000000],
    weeklyWages: [2400, 5600, 12000, 24000, 44000],
    progBonus: [0.08, 0.16, 0.25, 0.36, 0.48],
  },
  {
    key: 'gk_fit',
    label: 'Prépa. / Gardiens',
    desc: 'Boost Vitesse, Force & Gardien · récup forme +',
    statIdx: [0, 1, 4],
    hireCosts: [100000, 280000, 650000, 1400000, 2800000],
    weeklyWages: [2200, 5200, 11000, 22000, 40000],
    progBonus: [0.07, 0.14, 0.22, 0.32, 0.42],
  },
];

export const PHYSIO_DEF = {
  maxCountByMedLvl: [1, 1, 2, 2, 3],
  hireCosts: [90000, 240000, 560000, 1200000, 2400000],
  weeklyWages: [2000, 4800, 10000, 20000, 36000],
};

export function ensureClubStaff(club) {
  if (!club) return;
  if (!club.staff) {
    club.staff = {
      coaches: { attack: 0, midfield: 0, defense: 0, gk_fit: 0 },
      physios: [], // tableau de niveaux [1..5]
    };
  }
  if (!club.staff.coaches) {
    club.staff.coaches = { attack: 0, midfield: 0, defense: 0, gk_fit: 0 };
  }
  if (!Array.isArray(club.staff.physios)) club.staff.physios = [];
}

export function getMaxPhysios(club) {
  const medLvl = clamp(club?.infra?.medical || 1, 1, 5);
  return PHYSIO_DEF.maxCountByMedLvl[medLvl - 1] || 1;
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

export function hireOrUpgradeCoach(career, roleKey) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  const def = COACH_ROLES.find((r) => r.key === roleKey);
  if (!def) return { ok: false, msg: 'Poste introuvable.' };
  const cur = club.staff.coaches[roleKey] || 0;
  if (cur >= 5) return { ok: false, msg: `${def.label} déjà au niveau max (5/5).` };
  const next = cur + 1;
  const cost = getCoachHireCost(roleKey, next);
  if (club.budget < cost) {
    return { ok: false, msg: `Budget insuffisant (${(cost / 1e6).toFixed(2)} M€ requis).` };
  }
  club.budget -= cost;
  club.staff.coaches[roleKey] = next;
  return {
    ok: true,
    msg: cur === 0
      ? `${def.label} recruté (Niv. 1/5) !`
      : `${def.label} promu au niveau ${next}/5 !`,
  };
}

export function fireCoach(career, roleKey) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  const cur = club.staff.coaches[roleKey] || 0;
  if (cur <= 0) return { ok: false, msg: 'Aucun entraîneur à ce poste.' };
  club.staff.coaches[roleKey] = 0;
  return { ok: true, msg: 'Contrat d\'entraîneur terminé.' };
}

export function hirePhysio(career, lvl = 1) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  const max = getMaxPhysios(club);
  if (club.staff.physios.length >= max) {
    return { ok: false, msg: `Places kiné complètes (${club.staff.physios.length}/${max}). Améliore le Centre kiné.` };
  }
  const safeLvl = clamp(Number(lvl || 1), 1, 5);
  const cost = PHYSIO_DEF.hireCosts[safeLvl - 1];
  if (club.budget < cost) {
    return { ok: false, msg: `Budget insuffisant (${(cost / 1e6).toFixed(2)} M€ requis).` };
  }
  club.budget -= cost;
  club.staff.physios.push(safeLvl);
  return { ok: true, msg: `Kiné Niv. ${safeLvl} recruté !` };
}

export function upgradePhysio(career, idx) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  const cur = club.staff.physios[idx];
  if (!cur) return { ok: false, msg: 'Kiné introuvable.' };
  if (cur >= 5) return { ok: false, msg: 'Kiné déjà au niveau max (5/5).' };
  const next = cur + 1;
  const cost = PHYSIO_DEF.hireCosts[next - 1];
  if (club.budget < cost) {
    return { ok: false, msg: `Budget insuffisant (${(cost / 1e6).toFixed(2)} M€ requis).` };
  }
  club.budget -= cost;
  club.staff.physios[idx] = next;
  return { ok: true, msg: `Kiné promu au niveau ${next}/5 !` };
}

export function firePhysio(career, idx) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return { ok: false, msg: 'Club introuvable.' };
  ensureClubStaff(club);
  if (idx < 0 || idx >= club.staff.physios.length) return { ok: false, msg: 'Kiné introuvable.' };
  club.staff.physios.splice(idx, 1);
  return { ok: true, msg: 'Contrat de kiné terminé.' };
}

export function getWeeklyStaffWage(club) {
  if (!club) return 0;
  ensureClubStaff(club);
  let total = 0;
  for (const r of COACH_ROLES) {
    const lvl = club.staff.coaches[r.key] || 0;
    if (lvl > 0) total += getCoachWage(r.key, lvl);
  }
  for (const pLvl of club.staff.physios) {
    total += PHYSIO_DEF.weeklyWages[clamp(pLvl, 1, 5) - 1] || 0;
  }
  return total;
}

export function getStaffEffects(club) {
  ensureClubStaff(club);
  const medLvl = clamp(club?.infra?.medical || 1, 1, 5);
  const physioSum = club.staff.physios.reduce((s, l) => s + l, 0);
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
