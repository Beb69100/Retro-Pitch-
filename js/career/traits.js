// Système de traits de joueurs (Argent / Or) — Carrière + Match

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const TRAIT_TIERS = {
  SILVER: { id: 'SILVER', label: 'Argent', color: '#cbd5e1' },
  GOLD: { id: 'GOLD', label: 'Or', color: '#f5c84c' },
};

export const PLAYER_TRAITS = {
  IMPASSABLE: {
    id: 'IMPASSABLE',
    label: 'Impassable',
    icon: '🛡️',
    desc: 'Résiste mieux aux contacts et tacle plus proprement dans la zone.',
    roles: ['DC', 'DG', 'DD', 'MDC'],
  },
  DRIBBLER: {
    id: 'DRIBBLER',
    label: 'Dribbleur fou',
    icon: '🌀',
    desc: 'Enchaîne les crochets avec moins de perte de rythme en 1v1.',
    roles: ['AG', 'AD', 'MOC', 'BU', 'MC'],
  },
  SNIPER: {
    id: 'SNIPER',
    label: 'Sniper',
    icon: '🎯',
    desc: 'Frappes plus tendues de loin ou en angle fermé, moins de ballons au-dessus.',
    roles: ['BU', 'MOC', 'AG', 'AD', 'MC'],
  },
  ROCKET: {
    id: 'ROCKET',
    label: 'Fusée',
    icon: '🚀',
    desc: 'Pointe de vitesse, appels plus longs et sprint moins coûteux.',
    roles: ['AG', 'AD', 'DG', 'DD', 'BU'],
  },
  MAESTRO: {
    id: 'MAESTRO',
    label: 'Maestro',
    icon: '🎼',
    desc: 'Léger ralenti du tempo quand il tient le ballon au milieu + passes nettes.',
    roles: ['MC', 'MOC', 'MDC'],
  },
  FOX: {
    id: 'FOX',
    label: 'Renard',
    icon: '🦊',
    desc: 'Instinct dans la surface et complémentarité marquée en duo de BU.',
    roles: ['BU', 'AG', 'AD'],
  },
  TEAM_PLAYER: {
    id: 'TEAM_PLAYER',
    label: 'Collectif',
    icon: '🤝',
    desc: 'Une-deux plus fluides et soutien actif du duo d’attaque.',
    roles: ['MOC', 'MC', 'BU', 'DG', 'DD'],
  },
  METRONOME: {
    id: 'METRONOME',
    label: 'Métronome',
    icon: '⏱️',
    desc: 'Sécurise les transmissions et limite les pertes sous pressing.',
    roles: ['MDC', 'MC', 'MOC'],
  },
  INTERCEPTOR: {
    id: 'INTERCEPTOR',
    label: 'Intercepteur',
    icon: '✂️',
    desc: 'Lecture des lignes de passe et harcèlement plus tranchant.',
    roles: ['MDC', 'DC', 'DG', 'DD', 'MC'],
  },
  LINE_BREAKER: {
    id: 'LINE_BREAKER',
    label: 'Casse-ligne',
    icon: '⚡',
    desc: 'Passes verticales plus rapides pour casser le bloc adverse.',
    roles: ['MC', 'MOC', 'DC', 'DD', 'DG'],
  },
  AERIAL_ACE: {
    id: 'AERIAL_ACE',
    label: 'Tête d’or',
    icon: '👑',
    desc: 'Domine les ballons hauts, centres et coups de pied arrêtés.',
    roles: ['DC', 'BU', 'MDC'],
  },
  PISTON: {
    id: 'PISTON',
    label: 'Piston',
    icon: '🔋',
    desc: 'Volume de courses constant sur le couloir, fatigue ralentie.',
    roles: ['DG', 'DD', 'AG', 'AD', 'MC'],
  },
};

export const TRAIT_LIST = Object.values(PLAYER_TRAITS);

export function normalizeTrait(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    if (!PLAYER_TRAITS[raw]) return null;
    return { id: raw, tier: 'SILVER' };
  }
  if (raw.id && PLAYER_TRAITS[raw.id]) {
    return { id: raw.id, tier: raw.tier === 'GOLD' ? 'GOLD' : 'SILVER' };
  }
  return null;
}

export function getTraitMeta(raw) {
  const norm = normalizeTrait(raw);
  if (!norm) return null;
  const base = PLAYER_TRAITS[norm.id];
  const tierMeta = TRAIT_TIERS[norm.tier] || TRAIT_TIERS.SILVER;
  return { ...base, tier: norm.tier, tierLabel: tierMeta.label, tierColor: tierMeta.color };
}

export function rollPlayerTrait(pos, ovr = 70, pot = 75) {
  const peak = Math.max(ovr || 70, pot || 70);
  const chance = peak >= 85 ? 0.52 : peak >= 78 ? 0.34 : peak >= 72 ? 0.20 : 0.10;
  if (Math.random() > chance) return null;

  const candidates = TRAIT_LIST.filter((t) => t.roles.includes(pos));
  if (!candidates.length) return null;
  const picked = candidates[Math.floor(Math.random() * candidates.length)];
  const tier = (ovr >= 84 && Math.random() < 0.42) ? 'GOLD' : 'SILVER';
  return { id: picked.id, tier };
}

export function ensurePlayerTrait(player) {
  if (!player) return null;
  if (player.trait === undefined) {
    player.trait = rollPlayerTrait(player.pos, player.ovr, player.pot);
  } else if (player.trait !== null) {
    player.trait = normalizeTrait(player.trait);
  }
  return player.trait;
}

export function getMatchTraitModifiers(rawTrait) {
  const norm = normalizeTrait(rawTrait);
  const m = {
    id: norm?.id || null,
    tier: norm?.tier || null,
    speedMult: 1,
    sprintDrainMult: 1,
    dribbleSuccessBonus: 0,
    dribbleChainRelief: 0,
    dribbleBurstBonus: 0,
    shotSpreadMult: 1,
    overBarMult: 1,
    shotSpeedMult: 1,
    passSpeedMult: 1,
    defDuelBonus: 0,
    contactResistBonus: 0,
    interceptReachBonus: 0,
    aerialBonus: 0,
    timeSlowScale: 1,
    duoSynergy: 0,
  };
  if (!norm) return m;

  const k = norm.tier === 'GOLD' ? 1.45 : 1.0;

  switch (norm.id) {
    case 'IMPASSABLE':
      m.defDuelBonus = 0.12 * k;
      m.contactResistBonus = 0.14 * k;
      break;
    case 'DRIBBLER':
      m.dribbleSuccessBonus = 0.12 * k;
      m.dribbleChainRelief = 0.09 * k;
      m.dribbleBurstBonus = 0.08 * k;
      break;
    case 'SNIPER':
      m.shotSpreadMult = clamp(1 - 0.24 * k, 0.55, 1);
      m.overBarMult = clamp(1 - 0.38 * k, 0.35, 1);
      m.shotSpeedMult = 1 + 0.06 * k;
      break;
    case 'ROCKET':
      m.speedMult = 1 + 0.065 * k;
      m.sprintDrainMult = clamp(1 - 0.16 * k, 0.65, 1);
      break;
    case 'MAESTRO':
      m.passSpeedMult = 1 + 0.055 * k;
      m.timeSlowScale = clamp(1 - 0.14 * k, 0.72, 1);
      break;
    case 'FOX':
      m.shotSpreadMult = clamp(1 - 0.12 * k, 0.72, 1);
      m.duoSynergy = 1 * k;
      break;
    case 'TEAM_PLAYER':
      m.passSpeedMult = 1 + 0.045 * k;
      m.duoSynergy = 0.85 * k;
      break;
    case 'METRONOME':
      m.passSpeedMult = 1 + 0.03 * k;
      m.contactResistBonus = 0.08 * k;
      break;
    case 'INTERCEPTOR':
      m.interceptReachBonus = 0.28 * k;
      m.defDuelBonus = 0.07 * k;
      break;
    case 'LINE_BREAKER':
      m.passSpeedMult = 1 + 0.09 * k;
      break;
    case 'AERIAL_ACE':
      m.overBarMult = clamp(1 - 0.2 * k, 0.6, 1);
      m.contactResistBonus = 0.06 * k;
      m.aerialBonus = 0.10 * k;
      break;
    case 'PISTON':
      m.speedMult = 1 + 0.035 * k;
      m.sprintDrainMult = clamp(1 - 0.24 * k, 0.55, 1);
      break;
    default:
      break;
  }
  return m;
}
// =========================================================================
// LOT 5F-2 : DÉBLOCAGE / ÉVOLUTION & RAPPORTS APRÈS MATCH
// =========================================================================

/**
 * Tente de débloquer un trait (Argent) ou de faire passer un trait existant de Argent → Or.
 * Retourne un texte lisible pour le rapport hebdo/entraînement, ou null si rien ne change.
 */
export function maybeUnlockOrUpgradeTrait(player, { isFocus = false, trainPlan = 'BALANCED', morale = 75 } = {}) {
  if (!player || player.pos === 'GK') return null;
  const ovr = player.ovr || 65;
  const pot = player.pot || ovr;
  const age = player.age || 25;
  const morMult = morale >= 80 ? 1.25 : (morale <= 45 ? 0.6 : 1.0);
  const focusMult = isFocus ? 2.4 : 1.0;

  // 1) Évolution Argent → Or (si déjà détenteur d'un trait Argent)
  const norm = normalizeTrait(player.trait);
  if (norm) {
    if (norm.tier === 'GOLD') return null;
    if (ovr < 78) return null;
    const baseUp = ovr >= 84 ? 0.045 : 0.022;
    const chance = clamp(baseUp * morMult * focusMult, 0.005, 0.18);
    if (Math.random() < chance) {
      player.trait = { id: norm.id, tier: 'GOLD' };
      const meta = PLAYER_TRAITS[norm.id];
      return `${player.n} maîtrise son trait ${meta.icon} ${meta.label} (Or) !`;
    }
    return null;
  }

  // 2) Acquisition d'un premier trait (Argent)
  if (ovr < 69 && pot < 78) return null;
  const youngBonus = age <= 23 ? 1.35 : (age <= 27 ? 1.0 : 0.6);
  const baseUnlock = (ovr >= 78 ? 0.032 : 0.016) * youngBonus;
  const chance = clamp(baseUnlock * morMult * focusMult, 0.004, 0.14);
  if (Math.random() >= chance) return null;

  let candidates = TRAIT_LIST.filter((t) => t.roles.includes(player.pos));
  if (!candidates.length) return null;

  // Petit biais selon le programme d'entraînement
  const planBias = {
    ATTACK: ['SNIPER', 'FOX', 'DRIBBLER'],
    DEFENSE: ['IMPASSABLE', 'INTERCEPTOR', 'AERIAL_ACE'],
    FITNESS: ['ROCKET', 'PISTON'],
    TACTICAL: ['MAESTRO', 'METRONOME', 'LINE_BREAKER', 'TEAM_PLAYER'],
  }[trainPlan];

  if (planBias) {
    const biased = candidates.filter((t) => planBias.includes(t.id));
    if (biased.length && Math.random() < 0.65) candidates = biased;
  }

  const picked = candidates[Math.floor(Math.random() * candidates.length)];
  player.trait = { id: picked.id, tier: 'SILVER' };
  return `${player.n} développe le trait ${picked.icon} ${picked.label} (Argent) !`;
}

/**
 * Construit 0 à 3 phrases courtes mettant en avant les traits décisifs de ton équipe après un match.
 */
export function buildTraitMatchNotes(userClub, { scorers = [], playerStats = null, outcome = 'D', isHome = true, simulated = false } = {}) {
  if (!userClub?.roster?.length) return [];
  const notes = [];
  const usedIds = new Set();

  const pushNote = (player, text) => {
    if (!player || usedIds.has(player.id) || notes.length >= 3) return;
    usedIds.add(player.id);
    notes.push(text);
  };

  // Buteurs avec un trait offensif
  if (Array.isArray(scorers)) {
    for (const s of scorers) {
      if (!s) continue;
      if (s.team && !simulated && s.team === 'away') continue;
      const sName = String(s.name || '').trim().toLowerCase();
      const p = userClub.roster.find((x) => {
        if (s.playerId && x.id === s.playerId) return true;
        const full = (x.n || '').toLowerCase();
        return sName && (full === sName || full.split(' ').slice(-1)[0] === sName);
      });
      if (!p) continue;
      const meta = getTraitMeta(p.trait);
      if (!meta) continue;
      if (meta.id === 'SNIPER') pushNote(p, `${meta.icon} ${p.n} a encore fait parler son tir de ${meta.label} (${s.min}').`);
      else if (meta.id === 'FOX') pushNote(p, `${meta.icon} Instinct de ${meta.label} pour ${p.n}, décisif dans la surface (${s.min}').`);
      else if (meta.id === 'AERIAL_ACE') pushNote(p, `${meta.icon} ${p.n} s'est imposé dans les airs (${meta.label}, ${s.min}').`);
      else if (meta.id === 'ROCKET') pushNote(p, `${meta.icon} La pointe de vitesse de ${p.n} (${meta.label}) a puni la défense (${s.min}').`);
      else if (meta.id === 'DRIBBLER') pushNote(p, `${meta.icon} Festival de dribbles conclu par ${p.n} (${meta.label}, ${s.min}').`);
    }
  }

  // Passes décisives / impact collectif (matchs joués)
  if (playerStats && typeof playerStats === 'object') {
    for (const ps of Object.values(playerStats)) {
      if (!ps || ps.team === 'away') continue;
      const p = userClub.roster.find((x) => x.id === ps.id);
      if (!p) continue;
      const meta = getTraitMeta(p.trait);
      if (!meta) continue;
      if ((ps.assists || 0) > 0 && ['MAESTRO', 'TEAM_PLAYER', 'LINE_BREAKER', 'METRONOME'].includes(meta.id)) {
        pushNote(p, `${meta.icon} ${p.n} (${meta.label}) a orienté le jeu avec ${ps.assists} passe(s) décisive(s).`);
      } else if ((ps.tackles || 0) >= 2 && ['IMPASSABLE', 'INTERCEPTOR'].includes(meta.id)) {
        pushNote(p, `${meta.icon} ${p.n} (${meta.label}) a verrouillé son secteur (${ps.tackles} récup.).`);
      }
    }
  }

  // Si victoire / clean sheet sans note encore, un clin d'œil défensif ou de rythme
  if (!notes.length && outcome === 'W') {
    const xi = userClub.roster.slice(0, 11);
    const key = xi.find((p) => ['MAESTRO', 'IMPASSABLE', 'PISTON', 'METRONOME'].includes(getTraitMeta(p.trait)?.id));
    if (key) {
      const meta = getTraitMeta(key.trait);
      pushNote(key, `${meta.icon} Match solide de ${key.n} (${meta.label} · ${meta.tierLabel}).`);
    }
  }

  return notes;
}
