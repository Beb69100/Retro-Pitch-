// Moteur des Sélections Nationales (Trêves internationales + Euro & Coupe du Monde)

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export const EURO_NATIONS = [
  { id: 'FRA', name: 'France', flag: '🇫🇷', rep: 88 },
  { id: 'ESP', name: 'Espagne', flag: '🇪🇸', rep: 88 },
  { id: 'ENG', name: 'Angleterre', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', rep: 86 },
  { id: 'GER', name: 'Allemagne', flag: '🇩🇪', rep: 85 },
  { id: 'POR', name: 'Portugal', flag: '🇵🇹', rep: 85 },
  { id: 'ITA', name: 'Italie', flag: '🇮🇹', rep: 83 },
  { id: 'NED', name: 'Pays-Bas', flag: '🇳🇱', rep: 83 },
  { id: 'BEL', name: 'Belgique', flag: '🇧🇪', rep: 81 },
  { id: 'CRO', name: 'Croatie', flag: '🇭🇷', rep: 80 },
  { id: 'SUI', name: 'Suisse', flag: '🇨🇭', rep: 78 },
  { id: 'DEN', name: 'Danemark', flag: '🇩🇰', rep: 78 },
  { id: 'AUT', name: 'Autriche', flag: '🇦🇹', rep: 77 },
  { id: 'POL', name: 'Pologne', flag: '🇵🇱', rep: 76 },
  { id: 'SWE', name: 'Suède', flag: '🇸🇪', rep: 75 },
  { id: 'TUR', name: 'Turquie', flag: '🇹🇷', rep: 76 },
  { id: 'NOR', name: 'Norvège', flag: '🇳🇴', rep: 76 },
];

export const WORLD_NATIONS = [
  { id: 'FRA', name: 'France', flag: '🇫🇷', rep: 88 },
  { id: 'ESP', name: 'Espagne', flag: '🇪🇸', rep: 88 },
  { id: 'ARG', name: 'Argentine', flag: '🇦🇷', rep: 89 },
  { id: 'BRA', name: 'Brésil', flag: '🇧🇷', rep: 86 },
  { id: 'ENG', name: 'Angleterre', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', rep: 86 },
  { id: 'GER', name: 'Allemagne', flag: '🇩🇪', rep: 85 },
  { id: 'POR', name: 'Portugal', flag: '🇵🇹', rep: 85 },
  { id: 'ITA', name: 'Italie', flag: '🇮🇹', rep: 83 },
  { id: 'NED', name: 'Pays-Bas', flag: '🇳🇱', rep: 83 },
  { id: 'URU', name: 'Uruguay', flag: '🇺🇾', rep: 81 },
  { id: 'COL', name: 'Colombie', flag: '🇨🇴', rep: 80 },
  { id: 'CRO', name: 'Croatie', flag: '🇭🇷', rep: 80 },
  { id: 'MAR', name: 'Maroc', flag: '🇲🇦', rep: 79 },
  { id: 'JPN', name: 'Japon', flag: '🇯🇵', rep: 78 },
  { id: 'SEN', name: 'Sénégal', flag: '🇸🇳', rep: 77 },
  { id: 'USA', name: 'États-Unis', flag: '🇺🇸', rep: 76 },
];

function simNationMatch(a, b, allowDraw = true) {
  const diff = (a.rep - b.rep) * 0.045;
  const ga = Math.max(0, Math.round(1.25 + diff + (Math.random() - 0.45) * 2.2));
  const gb = Math.max(0, Math.round(1.15 - diff + (Math.random() - 0.45) * 2.2));
  let winner = ga > gb ? a : (gb > ga ? b : null);
  let pen = false;
  if (!allowDraw && ga === gb) {
    pen = true;
    const pA = clamp(0.5 + (a.rep - b.rep) * 0.01, 0.35, 0.65);
    winner = Math.random() < pA ? a : b;
  }
  return {
    aId: a.id, aName: a.name, aFlag: a.flag,
    bId: b.id, bName: b.name, bFlag: b.flag,
    ga, gb, pen,
    winnerId: winner ? winner.id : null,
    winnerName: winner ? winner.name : null,
    winnerFlag: winner ? winner.flag : null,
  };
}

export function getSummerTournamentMeta(season) {
  const s = Number(season || 1);
  if (s % 4 === 0) return { id: 'WC', name: 'Coupe du Monde', icon: '🌍', nations: WORLD_NATIONS };
  if (s % 2 === 0) return { id: 'EURO', name: 'Championnat d\'Europe', icon: '🇪🇺', nations: EURO_NATIONS };
  return null;
}

export function simulateInternationalBreak(career, doTacticalCamp = false) {
  const club = career?.clubs?.[career.userClubId];
  if (!club) return null;

  // Sélectionne les joueurs appelés (OVR >= 76 et non blessés)
  const calledPlayers = [];
  club.roster.forEach((p) => {
    if (p.inj > 0) {
      p.inj = Math.max(0, p.inj - 1);
      return;
    }
    if ((p.ovr || 65) >= 76) {
      const isAtt = ['BU', 'AG', 'AD', 'MOC'].includes(p.pos);
      const isMid = ['MC', 'MDC', 'MG', 'MD'].includes(p.pos);
      const goals = Math.random() < (isAtt ? 0.42 : isMid ? 0.18 : 0.05) ? (Math.random() < 0.22 ? 2 : 1) : 0;
      const assists = Math.random() < (isAtt || isMid ? 0.28 : 0.10) ? 1 : 0;
      const morGain = 3 + goals * 3 + assists * 2;
      p.fit = clamp((p.fit ?? 100) - (7 + Math.floor(Math.random() * 6)), 55, 100);
      p.mor = clamp((p.mor ?? 75) + morGain, 20, 100);
      calledPlayers.push({
        id: p.id,
        name: p.n,
        pos: p.pos,
        ovr: p.ovr,
        goals,
        assists,
        morGain,
      });
    } else {
      p.fit = clamp((p.fit ?? 100) + 18, 45, 100);
    }
  });

  if (doTacticalCamp && club.adaptLeft > 0) {
    club.adaptLeft = 0;
  }

  // Simule 4 affiches internationales marquantes
  const pool = [...WORLD_NATIONS].sort(() => Math.random() - 0.5);
  const fixtures = [];
  for (let i = 0; i < 8 && i + 1 < pool.length; i += 2) {
    fixtures.push(simNationMatch(pool[i], pool[i + 1], true));
  }

  const report = {
    season: career.season || 1,
    round: (career.roundIdx || 0),
    campDone: Boolean(doTacticalCamp),
    calledCount: calledPlayers.length,
    calledPlayers,
    fixtures,
  };

  career.lastBreakReport = report;
  career.pendingBreak = false;
  return report;
}

function pickTournamentTopScorer(career, winnerNation) {
  const candidates = [];
  for (const c of Object.values(career?.clubs || {})) {
    if (c.country !== winnerNation.id) continue;
    for (const p of c.roster || []) {
      if (['BU', 'AG', 'AD', 'MOC'].includes(p.pos)) {
        candidates.push({ name: p.n, club: c.short, ovr: p.ovr });
      }
    }
  }
  candidates.sort((a, b) => b.ovr - a.ovr);
  const top = candidates.slice(0, 5);
  const chosen = top.length ? pick(top) : null;
  const goals = 4 + Math.floor(Math.random() * 4);
  if (chosen) return `${chosen.name} (${winnerNation.flag} · ${goals} buts)`;
  return `Buteur ${winnerNation.name} (${goals} buts)`;
}

export function runSummerTournament(career) {
  const meta = getSummerTournamentMeta(career?.season);
  if (!meta) return null;

  const pool = [...meta.nations].sort(() => Math.random() - 0.5);
  const byId = Object.fromEntries(meta.nations.map((n) => [n.id, n]));

  // 8es de finale
  const r16 = [];
  for (let i = 0; i < 16; i += 2) {
    r16.push(simNationMatch(pool[i], pool[i + 1], false));
  }

  // Quarts de finale
  const qf = [];
  for (let i = 0; i < 8; i += 2) {
    qf.push(simNationMatch(byId[r16[i].winnerId], byId[r16[i + 1].winnerId], false));
  }

  // Demi-finales
  const sf = [];
  for (let i = 0; i < 4; i += 2) {
    sf.push(simNationMatch(byId[qf[i].winnerId], byId[qf[i + 1].winnerId], false));
  }

  // Finale
  const final = simNationMatch(byId[sf[0].winnerId], byId[sf[1].winnerId], false);
  const winner = byId[final.winnerId];
  const runnerUpId = final.winnerId === final.aId ? final.bId : final.aId;
  const runnerUp = byId[runnerUpId];
  const topScorer = pickTournamentTopScorer(career, winner);

  const entry = {
    season: career.season || 1,
    id: meta.id,
    name: meta.name,
    icon: meta.icon,
    winnerId: winner.id,
    winnerName: winner.name,
    winnerFlag: winner.flag,
    runnerUpName: runnerUp.name,
    runnerUpFlag: runnerUp.flag,
    finalScore: `${final.ga}-${final.gb}${final.pen ? ' (tab)' : ''}`,
    topScorer,
    bracket: { qf, sf, final },
  };

  if (!Array.isArray(career.internationalHistory)) career.internationalHistory = [];
  career.internationalHistory.unshift(entry);
  if (career.internationalHistory.length > 20) career.internationalHistory.pop();

  return entry;
}

export function getInternationalHistory(career) {
  return Array.isArray(career?.internationalHistory) ? career.internationalHistory : [];
}
