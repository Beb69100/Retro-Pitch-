/**
 * js/tacticsAI.js
 * Moteur tactique dynamique (Match rapide & Mode Carrière).
 * Repère canonique interne : l'équipe évaluée attaque vers +X et défend -X.
 */

const DEFAULT_HALF_L = 52.5;
const DEFAULT_HALF_W = 34.0;
const LOCK_SECONDS = 1.15;

const FORMATION_ROLES = {
  '433': ['GK', 'FB', 'CB', 'CB', 'FB', 'CM', 'CDM', 'CM', 'W', 'ST', 'W'],
  '442': ['GK', 'FB', 'CB', 'CB', 'FB', 'W', 'CM', 'CM', 'W', 'ST', 'ST'],
  '352': ['GK', 'CB', 'CB', 'CB', 'W', 'CM', 'CDM', 'CM', 'W', 'ST', 'ST'],
  '343': ['GK', 'CB', 'CB', 'CB', 'W', 'CM', 'CM', 'W', 'W', 'ST', 'W'],
  '532': ['GK', 'FB', 'CB', 'CB', 'CB', 'FB', 'CM', 'CDM', 'CM', 'ST', 'ST'],
  '4231': ['GK', 'FB', 'CB', 'CB', 'FB', 'CDM', 'CDM', 'CAM', 'W', 'ST', 'W'],
  '541': ['GK', 'FB', 'CB', 'CB', 'CB', 'FB', 'W', 'CM', 'CM', 'W', 'ST'],
  '442_DIAMOND': ['GK', 'FB', 'CB', 'CB', 'FB', 'CDM', 'CM', 'CM', 'CAM', 'ST', 'ST'],
  '415': ['GK', 'FB', 'CB', 'CB', 'FB', 'CDM', 'CM', 'CM', 'W', 'ST', 'W'],
};

const ATTACK_PRIORITY = {
  ST: 1, W: 2, CAM: 3, CM: 4, CDM: 5, FB: 6, CB: 7, GK: 9,
};

function createMemory() {
  return {
    time: 0,
    locks: new Map(),
  };
}

const MEMORY = { home: createMemory(), away: createMemory() };

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const mirrorX = (x, isAway) => (isAway ? -x : x);
const mirrorY = (y, isAway) => (isAway ? -y : y);

function getTraitId(p) {
  if (!p || !p.trait) return null;
  return typeof p.trait === 'string' ? p.trait : (p.trait.id || null);
}

function getTraitMult(p) {
  if (!p || !p.trait) return 0;
  return (typeof p.trait === 'object' && p.trait.tier === 'GOLD') ? 1.45 : 1.0;
}

const isCollectifTrait = (p) => ['TEAM_PLAYER', 'COLLECTIF'].includes(getTraitId(p));
const isFoxTrait = (p) => ['FOX', 'RENARD'].includes(getTraitId(p));

export function resetTacticsAI(team) {
  if (team === 'home' || team === 'away') { MEMORY[team] = createMemory(); return; }
  MEMORY.home = createMemory();
  MEMORY.away = createMemory();
}

function inferRole(p, formationId, halfW) {
  if (p.isGK || p.index === 0) return 'GK';
  const table = FORMATION_ROLES[formationId];
  if (table && table[p.index]) return table[p.index];
  const absY = Math.abs(p.baseY) / halfW;
  if (p.baseX < -22) return absY > 0.42 ? 'FB' : 'CB';
  if (p.baseX < -13) return absY > 0.54 ? 'W' : 'CDM';
  if (p.baseX < 10) return absY > 0.54 ? 'W' : (p.baseX > 2 ? 'CAM' : 'CM');
  return absY > 0.42 ? 'W' : 'ST';
}

function findDefensiveGaps(opponents, offsideCap, halfL, halfW) {
  let defenders = opponents.filter((o) => o.role === 'CB' || o.role === 'FB');
  if (defenders.length < 2) defenders = opponents.filter((o) => ['CB', 'FB', 'CDM'].includes(o.role));
  if (!defenders.length) return [];

  const byDepth = defenders.slice().sort((a, b) => b.x - a.x);
  const backlineX = byDepth.length >= 2 ? byDepth[1].x : byDepth[0].x;
  const holding = byDepth.filter((o) => o.x >= backlineX - 6.0).sort((a, b) => a.y - b.y);
  const steppedOut = byDepth.filter((o) => o.x < backlineX - 6.0 && o.x > -8.0);
  const gaps = [];
  const defaultRunX = clamp(Math.min(offsideCap - 0.9, backlineX - 0.8), 2.0, Math.min(halfL - 3.0, offsideCap - 0.8));

  for (const o of steppedOut) gaps.push({ x: defaultRunX, y: clamp(o.y, -halfW + 4.5, halfW - 4.5), width: 14.0, kind: 'vacated', isPocket: true });
  for (let i = 0; i < holding.length - 1; i++) {
    const a = holding[i], b = holding[i + 1], width = b.y - a.y;
    if (width < 9.0) continue;
    const gx = clamp(Math.min(offsideCap - 0.9, Math.max(a.x, b.x) - 1.0), 2.0, Math.min(halfL - 3.0, offsideCap - 0.8));
    gaps.push({ x: gx, y: (a.y + b.y) * 0.5, width, kind: 'gap', isPocket: true });
  }
  return gaps;
}

function isRunCorridorClear(player, tx, ty, opponents) {
  const dx = tx - player.x, dy = ty - player.y, len = Math.hypot(dx, dy);
  if (len < 2.0) return true;
  const lenSq = len * len;
  for (const o of opponents) {
    if (o.role === 'GK') continue;
    const t = ((o.x - player.x) * dx + (o.y - player.y) * dy) / lenSq;
    if (t <= 0.05 || t >= 0.95) continue;
    if (dist(o.x, o.y, player.x + t * dx, player.y + t * dy) < 3.4) return false;
  }
  return true;
}

function enforceDefensiveClearance(tx, ty, refX, refY, minDist, role, preferredSideY, halfL, halfW) {
  const dx = tx - refX, dy = ty - refY, d = Math.hypot(dx, dy);
  if (d >= minDist) return { x: tx, y: ty };
  const dirX = role === 'ST' ? 0.78 : (role === 'W' ? (dx >= 0 ? 0.55 : -0.68) : -0.78);
  const sideSign = Math.abs(preferredSideY) >= 1.5 ? Math.sign(preferredSideY) : (Math.abs(dy) > 1.5 ? Math.sign(dy) : 1);
  const nLen = Math.hypot(dirX, sideSign * 0.62);
  return {
    x: clamp(refX + (dirX / nLen) * minDist, -halfL + 2.5, halfL - 2.5),
    y: clamp(refY + ((sideSign * 0.62) / nLen) * minDist, -halfW + 2.0, halfW - 2.0),
  };
}

export function evaluatePassLaneOpenness(carrier, tx, ty, opponents) {
  const segX = tx - carrier.x, segY = ty - carrier.y, segLen = Math.hypot(segX, segY);
  if (segLen < 1.5) return 0.25;
  let openness = 1.0;
  const segLenSq = segLen * segLen;
  for (const o of opponents) {
    if (o.role === 'GK') continue;
    const t = ((o.x - carrier.x) * segX + (o.y - carrier.y) * segY) / segLenSq;
    if (t <= 0.08 || t >= 1.04) continue;
    const perpDist = dist(o.x, o.y, carrier.x + t * segX, carrier.y + t * segY);
    const shadowRadius = 1.35 + Math.max(0, (1.0 - t) * segLen) * 0.12;
    if (perpDist < shadowRadius) openness = Math.min(openness, Math.max(0, 1.0 - (1.0 - perpDist / shadowRadius) * 1.08));
  }
  return openness;
}

function scoreAttackCandidate(pt, ctx) {
  const { player, carrier, allocatedTargets, opponents, offsideCap, preferForward, isOutlet, carrierUnderPressure, lockedPt, offQ = 0, halfL, halfW } = ctx;
  const x = clamp(pt.x, -halfL + 6.5, Math.min(halfL - 2.5, offsideCap));
  const y = clamp(pt.y, -halfW + 3.0, halfW - 3.0);
  const isPocket = Boolean(pt.isPocket);
  const foxBoost = isFoxTrait(player) ? getTraitMult(player) : 0;
  const colBoost = isCollectifTrait(player) ? getTraitMult(player) : 0;
  const laneOpen = evaluatePassLaneOpenness(carrier, x, y, opponents);
  let score = laneOpen * 44.0 * clamp(1.0 + offQ * 0.42 + colBoost * 0.14, 0.48, 1.48);

  let minOppDist = Infinity;
  for (const o of opponents) minOppDist = Math.min(minOppDist, dist(x, y, o.x, o.y));
  score += Math.min(minOppDist, 11.0) * 3.1 * clamp(1.0 + offQ * 0.35, 0.55, 1.28);

  if (isPocket) {
    const pocketScale = clamp(1.0 + offQ * 0.55 + foxBoost * 0.24, 0.30, 1.65);
    score += (16.0 + clamp(((pt.width || 11.0) - 9.0) * 1.1, 0, 10.0)) * pocketScale;
    if (isRunCorridorClear(player, x, y, opponents)) score += 10.0;
  }
  for (const other of allocatedTargets) {
    if (other.id === player.id) continue;
    const d = dist(x, y, other.x, other.y);
    if (d < 11.0) score -= (11.0 - d) * 6.0;
  }
  const dCarrier = dist(carrier.x, carrier.y, x, y);
  if (dCarrier < (isOutlet ? 8.5 : 11.5)) score -= ((isOutlet ? 8.5 : 11.5) - dCarrier) * 6.5;
  if (preferForward) score += clamp((x - carrier.x) * ((isOutlet && carrierUnderPressure) ? 0.25 : 0.58), -6.0, 13.0);
  if (lockedPt) score += Math.max(0, 8.0 - dist(x, y, lockedPt.x, lockedPt.y) * 0.85);
  return { x, y, score, laneOpen, isPocket };
}

function pickBestCandidate(candidates, ctx, mem) {
  const prev = mem.locks.get(ctx.player.id);
  let validLock = null;
  // Casse le verrou plus tôt pour le BU si la défense a reculé et ouvert une poche devant lui
  const pocketOpened = ctx.player.role === 'ST' && prev && (ctx.offsideCap - prev.x) > 5.0;
  if (prev && !pocketOpened && prev.until > mem.time && (prev.carrierId === ctx.carrier.id || (ctx.isBuildUp && prev.isBuildUp))) {
    const laneOpenLock = evaluatePassLaneOpenness(ctx.carrier, prev.x, prev.y, ctx.opponents);
    if (laneOpenLock > 0.34 && prev.x <= ctx.offsideCap + 0.5) {
      validLock = { x: prev.x, y: prev.y, score: prev.score, laneOpen: laneOpenLock, isPocket: Boolean(prev.wasPocket) };
    }
  }
  let best = null;
  for (const c of candidates) {
    const res = scoreAttackCandidate(c, { ...ctx, lockedPt: validLock });
    if (!best || res.score > best.score) best = res;
  }
  if (validLock && (!best || best.score < validLock.score + 7.0)) return validLock;
  if (best) {
    mem.locks.set(ctx.player.id, {
      x: best.x, y: best.y, score: best.score, laneOpen: best.laneOpen,
      until: mem.time + LOCK_SECONDS, carrierId: ctx.carrier.id,
      isBuildUp: Boolean(ctx.isBuildUp), wasPocket: Boolean(best.isPocket),
    });
    return best;
  }
  return { x: ctx.player.baseX, y: ctx.player.baseY, laneOpen: 0.5, isPocket: false };
}

function applyOffensiveDynamics(results, players, opponents, ball, carrier, offsideCap, strat, mem, halfL, halfW) {
  const allocated = [{ id: carrier.id, x: carrier.x, y: carrier.y }];
  const gaps = findDefensiveGaps(opponents, offsideCap, halfL, halfW);
  const allSTs = players.filter((p) => p.role === 'ST');
  const cdms = players.filter((p) => p.role === 'CDM');
  const cbs = players.filter((p) => p.role === 'CB');
  const ballSideSign = ball.y >= 0 ? 1 : -1;
  // Zone neutre au centre (-7 à +7) pour éviter l'effet aimant / miroir des milieux
  const ballSide = ball.y < -7.0 ? -1 : (ball.y > 7.0 ? 1 : 0);
  const lineShift = clamp((strat.lineShift || 0) * 0.25, -4.0, 5.5);
  const isDeepBuildUp = (carrier.role === 'CB' || carrier.role === 'FB' || carrier.role === 'GK') && carrier.x < -8.0;
  const carrierSprinting = Boolean(carrier.sprintHeld);
  const isCutbackZone = carrier.x > halfL - 32.0 && Math.abs(carrier.y) > 10.5;

  let supportStId = null;
  if (allSTs.length >= 2) {
    const forcedCol = allSTs.find((s) => isCollectifTrait(s));
    const forcedFox = allSTs.find((s) => isFoxTrait(s));
    supportStId = forcedCol ? forcedCol.id : (forcedFox ? (allSTs.find((s) => s.id !== forcedFox.id)?.id || null) : allSTs[0].id);
  }

  const ordered = players.slice().sort((a, b) => (ATTACK_PRIORITY[a.role] || 5) - (ATTACK_PRIORITY[b.role] || 5));

  for (const p of ordered) {
    if (p.role === 'GK' || p.id === carrier.id) continue;
    const pOff = p.offense ?? 75;
    const offQ = clamp((pOff - 75) / 20, -1.2, 1.1);
    const isCenterAnchor = Math.abs(p.baseY) < 3.0;
    const anchorSide = isCenterAnchor ? 0 : (p.baseY >= 0 ? 1 : -1);
    let candidates = [{ x: p.baseX, y: p.baseY }];
    let preferForward = true;
    let isOutlet = false;
    let state = 'SUPPORT';

    if (p.role === 'CDM' && cdms.length >= 2) {
      // Double pivot (4-2-3-1) : balancier en duo sans croisement
      const onBallSide = (ballSide !== 0 && ballSide === anchorSide) || (ballSide === 0 && anchorSide === -1);
      if (onBallSide) {
        const runX = isDeepBuildUp
          ? clamp(carrier.x + 15.0, -16.0, 12.0)
          : clamp(carrier.x + 9.0 + offQ * 3.0 + lineShift, -12.0, offsideCap - 4.0);
        candidates = [
          { x: runX, y: clamp(anchorSide * 10.5, -16, 16) },
          { x: runX - 4.0, y: clamp(anchorSide * 12.5, -18, 18) },
        ];
        state = 'RUN';
      } else {
        preferForward = isDeepBuildUp;
        isOutlet = true;
        const holdX = isDeepBuildUp
          ? clamp(carrier.x + 9.0, -24.0, 4.0)
          : clamp(carrier.x - 7.5 + lineShift * 0.5, -24.0, 16.0);
        candidates = [
          { x: holdX, y: clamp(anchorSide * (ballSide !== 0 ? 3.5 : 9.0), -14, 14) },
        ];
        state = 'SUPPORT';
      }
    } else if (p.role === 'CDM') {
      preferForward = isDeepBuildUp;
      isOutlet = true;
      candidates = [{ x: clamp(isDeepBuildUp ? carrier.x + 11.0 : carrier.x - 8.5, -26.0, 16.0), y: clamp(-ball.y * 0.25, -11, 11) }];
    } else if (p.role === 'CM' || p.role === 'CAM') {
      if (isCutbackZone && (p.role === 'CAM' || ballSide !== anchorSide)) {
        // Appel au point de pénalty / entrée de surface pour le centre en retrait
        const cutX = Math.min(offsideCap - 1.2, halfL - 14.5);
        candidates = [
          { x: cutX, y: clamp(-ballSideSign * 4.5, -10, 10) },
          { x: cutX - 4.0, y: 0 },
        ];
        state = 'RUN';
      } else if (p.role === 'CAM') {
        const floorX = clamp(Math.max(p.baseX + lineShift, carrier.x + (carrierSprinting ? 16.0 : 11.0)), -halfL + 18.0, offsideCap - 1.8);
        candidates = [
          { x: floorX, y: clamp(-ball.y * 0.28, -11, 11) },
          { x: floorX + 4.0, y: 0 },
        ];
        state = 'RUN';
      } else {
        // Duo de MC : coulissement coordonné (jamais de croisement miroir, jamais collé au milieu latéral)
        const sprintLead = carrierSprinting ? 15.0 : 9.5;
        const ballIsWide = Math.abs(ball.y) > 16.0;
        const onBallSide = anchorSide !== 0 && ballSide === anchorSide;
        const oppBallSide = anchorSide !== 0 && ballSide === -anchorSide;

        if (onBallSide) {
          const rx = clamp(Math.max(p.baseX + lineShift, carrier.x + (ballIsWide ? 4.5 : sprintLead)), -halfL + 16.0, offsideCap - 2.2);
          candidates = [
            { x: rx, y: anchorSide * 11.0 },
            { x: rx - 4.5, y: anchorSide * 9.5 },
          ];
          state = rx > p.x + 3.0 ? 'RUN' : 'SUPPORT';
        } else if (oppBallSide) {
          // Glisse vers l'axe pour occuper la poche vide (sans traverser sur l'autre couloir)
          const ox = clamp(Math.max(p.baseX + lineShift, carrier.x + (carrier.x > 16 ? 10.0 : 3.5)), -halfL + 16.0, offsideCap - 2.0);
          candidates = [
            { x: ox, y: anchorSide * 3.0 },
            { x: ox + 4.5, y: anchorSide * 5.5 },
          ];
          state = carrier.x > 16 ? 'RUN' : 'SUPPORT';
        } else {
          const cx = clamp(Math.max(p.baseX + lineShift, carrier.x + sprintLead), -halfL + 16.0, offsideCap - 2.2);
          candidates = [{ x: cx, y: anchorSide !== 0 ? anchorSide * 10.0 : 0 }];
          state = cx > p.x + 3.0 ? 'RUN' : 'SUPPORT';
        }
      }
    } else if (p.role === 'ST' && allSTs.length >= 2 && p.id === supportStId && !isCutbackZone) {
      candidates = [{ x: clamp(offsideCap - 11.0, -8.0, offsideCap - 5.5), y: clamp(ball.y * 0.35 - anchorSide * 7.5, -16, 16) }];
      preferForward = false;
      isOutlet = true;
    } else if (p.role === 'ST') {
      if (isCutbackZone) {
        // Buteur attaque franchement la poche d'espace dans la surface
        candidates = [
          { x: Math.min(offsideCap - 0.9, halfL - 9.5), y: clamp(-ballSideSign * 3.5, -8, 8), isPocket: true },
          { x: Math.min(offsideCap - 0.9, halfL - 13.0), y: clamp(ballSideSign * 3.0, -8, 8), isPocket: true },
        ];
      } else {
        const stLead = carrierSprinting ? 20.0 : 16.0;
        candidates = [
          { x: Math.min(offsideCap - 0.9, Math.max(carrier.x + stLead, offsideCap - 1.4)), y: clamp(ball.y * 0.30 + anchorSide * 5.5, -14, 14), isPocket: true },
          ...gaps.slice(0, 2),
        ];
      }
      state = 'RUN';
    } else if (p.role === 'W') {
      const wingSide = p.baseY < 0 ? -1 : 1;
      const carrierOnMyLane = carrier.id !== p.id && Math.sign(carrier.y) === wingSide && Math.abs(carrier.y) > 15.0;
      const sameSideFb = players.find((m) => m.role === 'FB' && Math.sign(m.baseY) === wingSide);
      const fbWide = sameSideFb && sameSideFb.x > carrier.x - 3.0 && Math.abs(sameSideFb.y) > 22.0;

      if (isCutbackZone && wingSide !== ballSideSign) {
        candidates = [{ x: Math.min(offsideCap - 0.9, halfL - 9.5), y: -ballSideSign * 9.5, isPocket: true }];
      } else {
        const wLead = carrierSprinting ? 19.0 : 14.5;
        const wx = Math.min(offsideCap - 1.2, Math.max(p.baseX + lineShift, carrier.x + wLead));
        if (carrierOnMyLane || fbWide) {
          // Si le latéral ou le porteur prend déjà la ligne, l'ailier repique dans le demi-espace
          candidates = [
            { x: wx, y: wingSide * 13.5, isPocket: true },
            { x: wx - 2.0, y: wingSide * 27.5 },
          ];
        } else {
          candidates = [
            { x: wx, y: wingSide * 26.0 },
            { x: wx + 2.0, y: wingSide * (14.5 - offQ * 2.0) },
          ];
        }
      }
      state = 'RUN';
    } else if (p.role === 'FB') {
      // Latéraux : larges sur leur couloir, montent offrir une solution (overlap ou underlap)
      const fbSide = p.baseY < 0 ? -1 : 1;
      const onBallSide = ballSide === fbSide;
      const sameSideW = players.find((m) => m.role === 'W' && Math.sign(m.baseY) === fbSide);
      const wHuggingLine = sameSideW && Math.abs(sameSideW.y) > 22.5;
      const push = (onBallSide ? 9.0 : 3.0) + offQ * 5.0 + lineShift * 1.1;
      const fbx = clamp(Math.max(p.baseX + 8.0, carrier.x - 4.0 + push), -26.0, Math.min(offsideCap - 3.5, 36.0));
      preferForward = onBallSide;
      isOutlet = !onBallSide;
      candidates = (onBallSide && wHuggingLine && offQ > 0.1)
        ? [{ x: fbx, y: fbSide * 16.5 }, { x: fbx - 2.0, y: fbSide * 27.5 }]
        : [{ x: fbx, y: fbSide * 26.5 }, { x: fbx - 3.0, y: fbSide * 21.0 }];
      state = (onBallSide && fbx > p.x + 5.0) ? 'RUN' : 'SUPPORT';
    } else {
      // Défenseurs centraux (CB) : gestion distincte défense à 3 vs défense à 4
      preferForward = false;
      isOutlet = true;
      if (cbs.length >= 3 && isCenterAnchor) {
        // DC central en 3-5-2 / 3-4-3 / 5-x : garde l'axe en soutien bas
        candidates = [{ x: clamp(Math.min(carrier.x - 15.0, 6.0) + lineShift * 0.4, -38.0, 10.0), y: clamp(ball.y * 0.14, -4.5, 4.5) }];
      } else if (cbs.length >= 3) {
        // DC excentrés en défense à 3 : s'écartent pour former des triangles (et montent un peu si le piston est haut)
        const wbUp = players.some((m) => (m.role === 'W' || m.role === 'FB') && Math.sign(m.baseY) === anchorSide && m.x > carrier.x + 4.0);
        const cbx = clamp(Math.min(carrier.x - 10.0, 14.0) + (wbUp ? 4.5 : 0) + lineShift * 0.45, -35.0, 18.0);
        candidates = [{ x: cbx, y: anchorSide * (wbUp ? 18.0 : 15.5) }];
      } else {
        // Défense à 4 : les deux DC restent chacun de leur côté
        candidates = [{ x: clamp(Math.min(carrier.x - 14.0, 6.0) + lineShift * 0.4, -36.5, 10.0), y: anchorSide * 9.0 + clamp(ball.y * 0.12, -3.0, 3.0) }];
      }
      state = 'HOLD';
    }

    const chosen = pickBestCandidate(candidates, {
      player: p, carrier, allocatedTargets: allocated, opponents,
      offsideCap, preferForward, isOutlet, isBuildUp: isDeepBuildUp,
      carrierUnderPressure: false, offQ, halfL, halfW,
    }, mem);

    const sprintBoost = (carrierSprinting || isCutbackZone) && ['ST', 'W', 'CAM', 'CM', 'CDM'].includes(p.role) ? 0.22 : 0;
    results.set(p.id, {
      x: chosen.x, y: chosen.y, role: p.role,
      state: chosen.isPocket ? 'RUN' : state,
      shouldPress: false,
      speedMult: (state === 'RUN' ? 1.24 : 1.04) + sprintBoost,
      laneOpen: chosen.laneOpen,
    });
    allocated.push({ id: p.id, x: chosen.x, y: chosen.y });
  }
}

function applyDefensiveTriad(results, players, opponents, ball, oppCarrier, strat, mem, halfL, halfW) {
  const fieldPlayers = players.filter((p) => p.role !== 'GK');
  const pressLevel = clamp(strat.press ?? 0.65, 0.25, 1.35);
  const lineShift = clamp(strat.lineShift || 0, -14.0, 22.0);
  const inBox = ball.x < -halfL + 17.5 && Math.abs(ball.y) < 18.5;
  const defLineX = clamp(Math.min(ball.x * 0.38 - 31.0 + pressLevel * 5.0 + lineShift * 0.25, ball.x - 6.0), -halfL + 8.5, -10.0);
  const midLineX = clamp(defLineX + 16.0, -halfL + 21.0, 10.0);

  let presser = null, bestD = Infinity;
  for (const p of fieldPlayers) {
    const d = dist(p.x, p.y, ball.x, ball.y);
    if (d < bestD) { bestD = d; presser = p; }
  }

  for (const p of fieldPlayers) {
    if (presser && p.id === presser.id && (inBox || bestD < 16.5)) {
      results.set(p.id, {
        x: clamp(ball.x - 1.8, -halfL + 3.0, halfL - 4.0),
        y: clamp(ball.y, -halfW + 1.5, halfW - 1.5),
        role: p.role, state: 'PRESS', shouldPress: true, boxCollapse: inBox, speedMult: 0.90, laneOpen: 0,
      });
      continue;
    }
    const tx = p.role === 'CB' || p.role === 'FB' ? defLineX : (p.role === 'ST' || p.role === 'W' ? midLineX + 14.0 : midLineX);
    const clr = enforceDefensiveClearance(tx, p.baseY * 0.88, ball.x, ball.y, inBox ? 5.0 : 10.0, p.role, p.baseY, halfL, halfW);
    results.set(p.id, { x: clr.x, y: clr.y, role: p.role, state: 'HOLD', shouldPress: false, boxCollapse: false, speedMult: 0.74, laneOpen: 0 });
  }
}

export function computeTactics(input) {
  const team = input.team === 'away' ? 'away' : 'home';
  const isAway = team === 'away';
  const halfL = input.fieldHalfL || DEFAULT_HALF_L;
  const halfW = input.fieldHalfW || DEFAULT_HALF_W;
  const mem = MEMORY[team];
  mem.time += clamp(input.dt || 0.016, 0, 0.1);

  const mapP = (p, formId) => {
    const m = {
      id: p.id, index: p.index, isGK: Boolean(p.isGK),
      x: mirrorX(p.x, isAway), y: mirrorY(p.y, isAway),
      vx: mirrorX(p.vx || 0, isAway), vy: mirrorY(p.vy || 0, isAway),
      baseX: mirrorX(p.baseX ?? p.x, isAway), baseY: mirrorY(p.baseY ?? p.y, isAway),
      sprintHeld: Boolean(p.sprintHeld),
      offense: p.offense ?? 75, defense: p.defense ?? 75, trait: p.trait || null,
    };
    m.role = inferRole(m, formId, halfW);
    return m;
  };

  const activePlayers = (input.players || []).filter((p) => p && !p.hidden).map((p) => mapP(p, input.formationId));
  const activeOpps = (input.opponents || []).filter((o) => o && !o.hidden).map((o) => mapP(o, input.oppFormationId));
  const bIn = input.ball || { x: 0, y: 0 };
  const ball = {
    x: mirrorX(bIn.x || 0, isAway), y: mirrorY(bIn.y || 0, isAway),
    ownerId: bIn.ownerId ?? null, ownerTeam: bIn.ownerTeam || null,
    mode: bIn.mode || 'NONE', isFlying: Boolean(bIn.isFlying), isLoose: Boolean(bIn.isLoose),
  };
  const offsideCap = Math.min(halfL - 2.2, Math.max(0, mirrorX(input.offsideLineX ?? (halfL - 14), isAway), ball.x) - 1.2);
  const myCarrier = (ball.ownerTeam === team && ball.ownerId != null) ? (activePlayers.find((p) => p.id === ball.ownerId) || null) : null;
  const oppCarrier = (ball.ownerTeam && ball.ownerTeam !== team && ball.ownerId != null) ? (activeOpps.find((o) => o.id === ball.ownerId) || null) : null;

  const results = new Map();
  if (myCarrier) applyOffensiveDynamics(results, activePlayers, activeOpps, ball, myCarrier, offsideCap, input.strat || {}, mem, halfL, halfW);
  else applyDefensiveTriad(results, activePlayers, activeOpps, ball, oppCarrier, input.strat || {}, mem, halfL, halfW);

  const out = {};
  results.forEach((val, id) => {
    out[id] = {
      x: clamp(mirrorX(val.x, isAway), -halfL + 1.5, halfL - 1.5),
      y: clamp(mirrorY(val.y, isAway), -halfW + 1.5, halfW - 1.5),
      role: val.role, state: val.state, shouldPress: val.shouldPress,
      boxCollapse: Boolean(val.boxCollapse), speedMult: val.speedMult, laneOpen: val.laneOpen,
    };
  });
  return out;
}
