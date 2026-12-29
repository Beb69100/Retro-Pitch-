/**
 * js/tacticsAI.js
 * Moteur tactique dynamique (Match rapide & Mode Carrière).
 * Repère canonique interne : l'équipe évaluée attaque vers +X et défend -X.
 */

const DEFAULT_HALF_L = 52.5;
const DEFAULT_HALF_W = 34.0;
const LOCK_SECONDS = 1.15;
const PRESS_LOCK_SECONDS = 0.45;
const COVER_LOCK_SECONDS = 0.50;

// Rôles alignés sur l'ordre EXACT des tableaux BASE_SHAPES de js/main.js
const FORMATION_ROLES = {
  '433': ['GK', 'FB', 'CB', 'CB', 'FB', 'CM', 'CDM', 'CM', 'W', 'ST', 'W'],
  '442': ['GK', 'FB', 'CB', 'CB', 'FB', 'W', 'CM', 'CM', 'W', 'ST', 'ST'],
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
    pressId: null,
    pressUntil: 0,
    coverId: null,
    coverUntil: 0,
    lastAtkCarrierId: null,
    underPressure: false,
    lastOppCarrierId: null,
    lastOppCarrierX: 0,
    lastOppCarrierY: 0,
    lastOppCarrierAt: -99,
    lateralTriggerTimer: 0,
    pressCooldown: 0,
  };
}

const MEMORY = {
  home: createMemory(),
  away: createMemory(),
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

function mirrorX(x, isAway) {
  return isAway ? -x : x;
}

function mirrorY(y, isAway) {
  return isAway ? -y : y;
}

export function resetTacticsAI(team) {
  if (team === 'home' || team === 'away') {
    MEMORY[team] = createMemory();
    return;
  }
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

/**
 * Écarte un défenseur en profondeur (-X pour milieux/défenseurs, +X pour attaquants)
 * pour éviter que le bloc ne s'aplatisse sur la ligne horizontale du ballon.
 */
function enforceDefensiveClearance(tx, ty, refX, refY, minDist, role, preferredSideY, halfL, halfW) {
  const dx = tx - refX;
  const dy = ty - refY;
  const d = Math.hypot(dx, dy);
  if (d >= minDist) return { x: tx, y: ty };

  const dirX = role === 'ST' ? 0.78 : (role === 'W' ? (dx >= 0 ? 0.55 : -0.68) : -0.78);
  const sideSign = Math.abs(dy) > 1.5 ? Math.sign(dy) : (preferredSideY >= 0 ? 1 : -1);
  const dirY = sideSign * 0.62;
  const nLen = Math.hypot(dirX, dirY);

  return {
    x: clamp(refX + (dirX / nLen) * minDist, -halfL + 2.5, halfL - 2.5),
    y: clamp(refY + (dirY / nLen) * minDist, -halfW + 2.0, halfW - 2.0),
  };
}

/**
 * Évalue l'ouverture de la ligne de passe [carrier -> (tx, ty)]
 * avec le cône d'ombre de chaque adversaire (0 = bouchée, 1 = ouverte).
 */
export function evaluatePassLaneOpenness(carrier, tx, ty, opponents) {
  const segX = tx - carrier.x;
  const segY = ty - carrier.y;
  const segLen = Math.hypot(segX, segY);
  if (segLen < 1.5) return 0.25;

  let openness = 1.0;
  const segLenSq = segLen * segLen;

  for (let i = 0; i < opponents.length; i++) {
    const o = opponents[i];
    if (o.role === 'GK') continue;

    const t = ((o.x - carrier.x) * segX + (o.y - carrier.y) * segY) / segLenSq;
    if (t <= 0.08 || t >= 1.04) continue;

    const projX = carrier.x + t * segX;
    const projY = carrier.y + t * segY;
    const perpDist = dist(o.x, o.y, projX, projY);

    const distBehindOpp = Math.max(0, (1.0 - t) * segLen);
    const shadowRadius = 1.35 + distBehindOpp * 0.12;

    if (perpDist < shadowRadius) {
      const blockage = 1.0 - perpDist / shadowRadius;
      openness = Math.min(openness, Math.max(0, 1.0 - blockage * 1.08));
    }
  }

  return openness;
}

function scoreAttackCandidate(pt, ctx) {
  const {
    player, carrier, allocatedTargets, opponents,
    offsideCap, preferForward, isOutlet, carrierUnderPressure, lockedPt, halfL, halfW,
  } = ctx;

  const x = clamp(pt.x, -halfL + 6.5, Math.min(halfL - 2.5, offsideCap));
  const y = clamp(pt.y, -halfW + 3.0, halfW - 3.0);

  // 1. Ouverture réelle de la ligne de passe
  const laneOpen = evaluatePassLaneOpenness(carrier, x, y, opponents);
  let score = laneOpen * 46.0;

  // 2. Espace libre autour du point cible
  let minOppDist = Infinity;
  for (let i = 0; i < opponents.length; i++) {
    const d = dist(x, y, opponents[i].x, opponents[i].y);
    if (d < minOppDist) minOppDist = d;
  }
  score += Math.min(minOppDist, 11.0) * 3.2;

  // 3. Anti-empilement strict entre coéquipiers (évite les grappes)
  for (let i = 0; i < allocatedTargets.length; i++) {
    const other = allocatedTargets[i];
    if (other.id === player.id) continue;
    const d = dist(x, y, other.x, other.y);
    if (d < 11.5) score -= (11.5 - d) * 6.0;
  }

  // 4. Distance minimale depuis le porteur (seul le relais court peut descendre sous 11.5 m)
  const dCarrier = dist(carrier.x, carrier.y, x, y);
  const minCarrierDist = isOutlet ? 8.5 : 11.5;
  if (dCarrier < minCarrierDist) score -= (minCarrierDist - dCarrier) * 6.5;
  if (dCarrier > 32.0) score -= (dCarrier - 32.0) * 1.15;

  // 5. Malus frontal : interdit aux MC/CAM de se coller pile dans l'axe devant le porteur
  if (player.role === 'CM' || player.role === 'CAM') {
    const dxF = x - carrier.x;
    const dyF = Math.abs(y - carrier.y);
    if (dxF > 0 && dxF < 10.5 && dyF < 5.5) {
      score -= 18.0;
    }
  }

  // 6. Progression vers le but adverse (réduite seulement pour le relais sous pression)
  if (preferForward) {
    const fwdWeight = (isOutlet && carrierUnderPressure) ? 0.25 : 0.58;
    score += clamp((x - carrier.x) * fwdWeight, -6.0, 12.0);
  }

  // 7. Hystérésis douce vers l'appel déjà lancé
  if (lockedPt) {
    const dLock = dist(x, y, lockedPt.x, lockedPt.y);
    score += Math.max(0, 8.0 - dLock * 0.85);
  }

  return { x, y, score, laneOpen };
}

function pickBestCandidate(candidates, ctx, mem) {
  const prev = mem.locks.get(ctx.player.id);
  let validLock = null;

  if (prev && prev.until > mem.time && prev.carrierId === ctx.carrier.id) {
    const pressureFlip = ctx.isOutlet && ctx.carrierUnderPressure && !prev.wasUnderPressure;
    const carrierJump = dist(ctx.carrier.x, ctx.carrier.y, prev.carrierX, prev.carrierY);
    const carrierAdvanced = ctx.carrier.x - prev.carrierX;
    const isForwardMid = ctx.player.role === 'CM' || ctx.player.role === 'CAM';
    const isCMBehind = isForwardMid && prev.x < ctx.carrier.x + 4.0;
    const maxShift = (ctx.player.role === 'CDM' || ctx.player.role === 'CB' || ctx.player.role === 'FB') ? 7.0 : 5.0;
    const staysOnside = prev.x <= ctx.offsideCap + 0.5;

    if (!pressureFlip && carrierJump < 7.0 && Math.abs(carrierAdvanced) < maxShift && !isCMBehind && staysOnside) {
      const laneOpenLock = evaluatePassLaneOpenness(ctx.carrier, prev.x, prev.y, ctx.opponents);
      if (laneOpenLock > 0.36) {
        validLock = { x: prev.x, y: prev.y, score: prev.score, laneOpen: laneOpenLock };
      }
    }
  }

  let best = null;
  for (let i = 0; i < candidates.length; i++) {
    const res = scoreAttackCandidate(candidates[i], { ...ctx, lockedPt: validLock });
    if (!best || res.score > best.score) best = res;
  }

  if (validLock && (!best || best.score < validLock.score + 7.5)) {
    return { x: validLock.x, y: validLock.y, laneOpen: validLock.laneOpen };
  }

  if (best) {
    mem.locks.set(ctx.player.id, {
      x: best.x,
      y: best.y,
      score: best.score,
      laneOpen: best.laneOpen,
      until: mem.time + LOCK_SECONDS,
      carrierId: ctx.carrier.id,
      carrierX: ctx.carrier.x,
      carrierY: ctx.carrier.y,
      wasUnderPressure: Boolean(ctx.carrierUnderPressure),
    });
    return { x: best.x, y: best.y, laneOpen: best.laneOpen };
  }

  return { x: ctx.player.baseX, y: ctx.player.baseY, laneOpen: 0.5 };
}

function applyOffensiveDynamics(results, players, opponents, ball, carrier, offsideCap, strat, mem, halfL, halfW) {
  const allocated = [{ id: carrier.id, x: carrier.x, y: carrier.y }];

  // Pression réelle avec hystérésis (évite les allers-retours constants en milieu de terrain)
  let minOppThreatDist = Infinity;
  for (let i = 0; i < opponents.length; i++) {
    const o = opponents[i];
    if (o.role === 'GK' || o.x < carrier.x - 3.5) continue;
    const d = dist(o.x, o.y, carrier.x, carrier.y);
    if (d < minOppThreatDist) minOppThreatDist = d;
  }
  if (mem.lastAtkCarrierId !== carrier.id) {
    mem.underPressure = minOppThreatDist < 7.2;
    mem.lastAtkCarrierId = carrier.id;
  } else {
    mem.underPressure = mem.underPressure
      ? minOppThreatDist < 9.5
      : minOppThreatDist < 7.2;
  }
  const carrierUnderPressure = mem.underPressure;

  const oppCBs = opponents
    .filter((o) => o.role === 'CB')
    .sort((a, b) => Math.abs(a.y - ball.y) - Math.abs(b.y - ball.y));
  const myCBCount = players.filter((p) => p.role === 'CB').length;
  const allSTs = players.filter((p) => p.role === 'ST');
  const wingers = players.filter((p) => p.role === 'W');
  const cms = players.filter((p) => p.role === 'CM');
  const ballSideSign = ball.y >= 0 ? 1 : -1;
  const lineShift = clamp((strat.lineShift || 0) * 0.25, -4.0, 5.5);

  // UN SEUL MC désigné en relais court diagonal : l'autre étire le demi-espace opposé
  let outletCmId = null;
  if (cms.length) {
    outletCmId = cms
      .slice()
      .sort((a, b) => Math.abs(a.baseY - ball.y) - Math.abs(b.baseY - ball.y))[0].id;
  }

  const carrierIsBackline = carrier.role === 'CB' || carrier.role === 'FB';
  const carrierIsDeep = carrierIsBackline || carrier.role === 'CDM';

  const ordered = players
    .slice()
    .sort((a, b) => (ATTACK_PRIORITY[a.role] || 5) - (ATTACK_PRIORITY[b.role] || 5));

  for (let i = 0; i < ordered.length; i++) {
    const p = ordered[i];
    if (p.role === 'GK' || p.id === carrier.id) continue;

    const anchorSide = Math.abs(p.baseY) < 2.0 ? -ballSideSign : (p.baseY >= 0 ? 1 : -1);
    const sameSideAsBall = anchorSide === ballSideSign;
    let candidates = [{ x: p.baseX, y: p.baseY }];
    let preferForward = true;
    let isOutlet = false;
    let state = 'SUPPORT';

    if (p.role === 'CM' || p.role === 'CAM') {
      const isOutletCM = p.role === 'CM' && p.id === outletCmId;
      isOutlet = isOutletCM && !carrierIsBackline;

      if (carrierIsBackline) {
        // Construction basse : les MC gardent de la hauteur (ne reculent pas dans les pieds des DC)
        const minAhead = isOutletCM ? 12.5 : 17.5;
        const baseX = clamp(
          Math.max(p.baseX - 4.0 + lineShift, carrier.x + minAhead),
          -20.0,
          offsideCap - 2.0
        );
        const yNear = clamp(ball.y * 0.22 + anchorSide * 13.5, -halfW + 7, halfW - 7);
        const yWide = clamp(anchorSide * 17.5, -halfW + 6, halfW - 6);
        candidates = [
          { x: baseX, y: yNear },
          { x: baseX + 4.0, y: yWide },
          { x: baseX + 2.0, y: clamp(anchorSide * 11.5, -halfW + 7, halfW - 7) },
        ];
        state = baseX > p.x + 3.0 ? 'RUN' : 'SUPPORT';
      } else if (isOutletCM) {
        // Relais diagonal décalé : toujours >= 10-15 m en diagonale, jamais collé droit devant
        const targetX = clamp(
          carrier.x + (carrierUnderPressure ? 6.5 : 10.5),
          -halfL + 16.0,
          offsideCap - 2.0
        );
        const baseLaneY = clamp(carrier.y * 0.28 + anchorSide * 13.5, -halfW + 7, halfW - 7);
        const widerLaneY = clamp(carrier.y + (Math.abs(carrier.y) > 15 ? -ballSideSign * 13.0 : anchorSide * 13.5), -halfW + 6, halfW - 6);
        candidates = [
          { x: targetX, y: baseLaneY },
          { x: targetX + 3.5, y: widerLaneY },
          { x: clamp(carrier.x + 5.5, -halfL + 16.0, offsideCap - 2.0), y: clamp(anchorSide * 17.5, -halfW + 6, halfW - 6) },
          { x: clamp(carrier.x + 12.0, -halfL + 16.0, offsideCap - 2.0), y: clamp(anchorSide * 14.0, -halfW + 6, halfW - 6) },
        ];
        preferForward = !carrierUnderPressure;
        state = 'SUPPORT';
      } else {
        // Deuxième MC / CAM : occupe le demi-espace opposé et étire la profondeur
        const minAhead = p.role === 'CAM' ? 12.0 : (carrierIsDeep ? 11.5 : 9.0);
        const floorX = clamp(
          Math.max(p.baseX + lineShift, carrier.x + minAhead),
          -halfL + 18.0,
          offsideCap - 1.8
        );
        const farY = p.role === 'CAM'
          ? clamp(ball.y * 0.22 - ballSideSign * 6.0, -14, 14)
          : clamp(ball.y * 0.20 + anchorSide * 14.5, -halfW + 6, halfW - 6);
        candidates = [
          { x: floorX, y: farY },
          { x: floorX + 4.5, y: clamp(anchorSide * 18.5, -halfW + 5, halfW - 5) },
          { x: floorX + 2.0, y: clamp(-ballSideSign * 12.0, -halfW + 7, halfW - 7) },
        ];
        state = floorX > p.x + 2.5 ? 'RUN' : 'SUPPORT';
      }
    } else if (p.role === 'CDM') {
      preferForward = false;
      if (carrierIsBackline) {
        // Devant la défense en pivot pour relancer proprement (sans reculer dans la surface)
        const pivotX = clamp(carrier.x + 11.5, -22.0, 14.0);
        candidates = [
          { x: pivotX, y: clamp(carrier.y * 0.25 - ballSideSign * 7.5, -13, 13) },
          { x: pivotX, y: clamp(carrier.y * 0.25 + ballSideSign * 6.5, -13, 13) },
          { x: pivotX + 3.5, y: clamp(-ball.y * 0.25, -11, 11) },
          { x: pivotX - 3.5, y: clamp(carrier.y * 0.35 - ballSideSign * 11.0, -16, 16) },
        ];
      } else {
        isOutlet = true;
        const dropDist = carrierUnderPressure ? 8.5 : 10.5;
        const anchorX = clamp(carrier.x - dropDist, -halfL + 14.0, halfL - 22.0);
        candidates = [
          { x: anchorX, y: clamp(carrier.y - ballSideSign * 10.5, -halfW + 8, halfW - 8) },
          { x: anchorX, y: clamp(carrier.y + ballSideSign * 10.0, -halfW + 8, halfW - 8) },
          { x: anchorX + 2.5, y: clamp(carrier.y - ballSideSign * 14.5, -halfW + 7, halfW - 7) },
          { x: anchorX - 3.0, y: clamp(-ball.y * 0.30, -13, 13) },
          { x: anchorX - 3.5, y: clamp(carrier.y - ballSideSign * 16.0, -halfW + 7, halfW - 7) },
        ];
      }
      state = 'SUPPORT';
    } else if (p.role === 'W') {
      const wingSide = p.baseY < 0 ? -1 : 1;
      const isBallSide = wingSide === ballSideSign;
      const dCarrier = dist(p.x, p.y, carrier.x, carrier.y);
      const wideLineY = wingSide * clamp(halfW * 0.72, 22.0, 25.5);

      if (isBallSide) {
        if ((carrierUnderPressure && dCarrier > 15.0) || dCarrier > 26.0) {
          isOutlet = true;
          candidates = [
            { x: clamp(carrier.x + 11.0, -halfL + 18, offsideCap - 2.0), y: wideLineY },
            { x: clamp(carrier.x + 7.5, -halfL + 18, offsideCap - 2.0), y: wingSide * 26.0 },
            { x: clamp(carrier.x + 14.5, -halfL + 18, offsideCap - 2.0), y: wingSide * 21.5 },
          ];
          preferForward = false;
          state = 'SUPPORT';
        } else {
          const runX = Math.min(offsideCap - 1.5, Math.max(p.baseX + lineShift, carrier.x + 16.5));
          candidates = [
            { x: runX, y: wideLineY },
            { x: runX, y: wingSide * 20.0 },
            { x: clamp(carrier.x + 14.0, -halfL + 18, offsideCap - 1.5), y: wingSide * 26.0 },
          ];
          state = 'RUN';
        }
      } else {
        // Côté opposé : garde toute la largeur du terrain pour les renversements
        const finalThird = ball.x > halfL * 0.34;
        const targetX = finalThird
          ? Math.min(offsideCap - 1.0, ball.x + 9.0)
          : Math.min(offsideCap - 1.5, Math.max(p.baseX + lineShift, carrier.x + 13.0));
        candidates = [
          { x: targetX, y: wingSide * (finalThird ? 11.5 : 24.5) },
          { x: targetX - 3.0, y: wingSide * (finalThird ? 17.5 : 26.5) },
        ];
        state = finalThird ? 'RUN' : 'HOLD';
      }
    } else if (p.role === 'ST') {
      const followY = clamp(ball.y * 0.35, -11.0, 11.0);
      const gapY = oppCBs.length >= 2 ? (oppCBs[0].y + oppCBs[1].y) * 0.5 : followY;
      const splitOffset = allSTs.length >= 2 ? anchorSide * 6.0 : 0;
      const dCarrier = dist(p.x, p.y, carrier.x, carrier.y);

      const lineX = Math.min(offsideCap - 1.0, Math.max(carrier.x + 16.0, offsideCap - 1.5));
      const checkingIn = carrierUnderPressure && ball.x > 8.0 && dCarrier < 26.0;
      const checkX = clamp(carrier.x + 12.5, 4.0, offsideCap - 2.0);

      candidates = [
        { x: checkingIn ? checkX : lineX, y: clamp((followY + gapY) * 0.5 + splitOffset, -15, 15) },
        { x: checkingIn ? checkX + 2.5 : lineX, y: clamp(followY + ballSideSign * 5.5 + splitOffset * 0.4, -16, 16) },
        { x: checkingIn ? checkX - 1.5 : lineX - 3.5, y: clamp(followY + splitOffset * 0.5, -14, 14) },
      ];
      state = checkingIn ? 'SUPPORT' : 'RUN';
    } else if (p.role === 'CB') {
      preferForward = false;
      const supportX = clamp(ball.x - (sameSideAsBall ? 10.5 : 14.5) + lineShift * 0.5, -halfL + 10.0, 4.0);
      candidates = [
        { x: supportX, y: sameSideAsBall ? anchorSide * 13.5 : anchorSide * 5.5 },
        { x: supportX - 3.0, y: sameSideAsBall ? anchorSide * 18.0 : anchorSide * 3.5 },
      ];
      state = sameSideAsBall ? 'SUPPORT' : 'HOLD';
    } else if (p.role === 'FB') {
      const side = p.baseY < 0 ? -1 : 1;
      const isBallSide = side === ballSideSign;

      if (myCBCount === 0) {
        preferForward = false;
        const backX = clamp(ball.x - (isBallSide ? 11.0 : 14.5) + lineShift * 0.5, -halfL + 11.0, 4.0);
        candidates = [
          { x: backX, y: side * (isBallSide ? 14.0 : 7.5) },
          { x: backX - 3.0, y: side * (isBallSide ? 19.0 : 5.5) },
        ];
        state = isBallSide ? 'SUPPORT' : 'HOLD';
      } else if (isBallSide) {
        const sameWinger = wingers.find((w) => (side < 0 ? w.baseY < 0 : w.baseY >= 0));
        const wingerInside = Boolean(sameWinger && Math.abs(sameWinger.y) < halfW * 0.50);
        const fbX = clamp(
          carrier.x + (carrierUnderPressure ? -5.0 : (wingerInside ? 7.0 : -6.5)),
          -halfL + 15.0,
          Math.min(halfL - 14.0, offsideCap)
        );
        const fbY = side * (wingerInside ? 26.0 : 20.5);
        candidates = [
          { x: fbX, y: fbY },
          { x: fbX - 4.0, y: side * 24.0 },
        ];
        preferForward = false;
        state = wingerInside && !carrierUnderPressure ? 'RUN' : 'SUPPORT';
      } else {
        preferForward = false;
        candidates = [{ x: clamp(ball.x - 13.0 + lineShift * 0.5, -halfL + 13.0, 2.0), y: side * 16.0 }];
        state = 'HOLD';
      }
    }

    const chosen = pickBestCandidate(
      candidates,
      {
        player: p, carrier, allocatedTargets: allocated, opponents,
        offsideCap, preferForward, isOutlet, carrierUnderPressure, halfL, halfW,
      },
      mem
    );

    results.set(p.id, {
      x: chosen.x,
      y: chosen.y,
      role: p.role,
      state,
      shouldPress: false,
      speedMult: state === 'RUN' ? 1.22 : (state === 'SUPPORT' ? 1.06 : 0.86),
      laneOpen: chosen.laneOpen,
    });
    allocated.push({ id: p.id, x: chosen.x, y: chosen.y });
  }
}

function applyDefensiveTriad(results, players, opponents, ball, oppCarrier, strat, mem, halfL, halfW) {
  const fieldPlayers = players.filter((p) => p.role !== 'GK');
  const myCBCount = fieldPlayers.filter((p) => p.role === 'CB').length;
  const pressLevel = clamp(strat.press == null ? 0.65 : strat.press, 0.25, 1.35);
  const lineShift = clamp(strat.lineShift || 0, -14.0, 22.0);

  // Zones défensives (repère canonique : -52.5 = notre but, +52.5 = but adverse)
  const inBox = ball.x < -halfL + 17.5 && Math.abs(ball.y) < 18.5;
  const isHighZone = ball.x > 10.0;
  const isLowZone = ball.x < -18.0;
  const isMidZone = !isHighZone && !isLowZone;
  const isWide = Math.abs(ball.y) > (isLowZone ? 16.0 : 18.0);
  const ballSide = ball.y >= 0 ? 1 : -1;

  // Changement de porteur : temps d'ajustement + déclencheur de passe latérale
  if (oppCarrier) {
    if (
      mem.lastOppCarrierId &&
      mem.lastOppCarrierId !== oppCarrier.id &&
      (mem.time - mem.lastOppCarrierAt) < 2.4
    ) {
      mem.pressCooldown = Math.max(mem.pressCooldown, inBox ? 0.15 : 0.55);
      const dx = Math.abs(oppCarrier.x - mem.lastOppCarrierX);
      const dy = Math.abs(oppCarrier.y - mem.lastOppCarrierY);
      if (ball.x < 8.0 && pressLevel >= 0.45 && dx < 9.0 && dy > 7.5) {
        mem.lateralTriggerTimer = 1.4;
      }
    }
    mem.lastOppCarrierId = oppCarrier.id;
    mem.lastOppCarrierX = oppCarrier.x;
    mem.lastOppCarrierY = oppCarrier.y;
    mem.lastOppCarrierAt = mem.time;
  }

  // Anti-lob : le CB (ou FB) le plus proche court vers le point de chute aérien
  let aerialChaserId = null;
  if (ball.isFlying && ball.mode === 'LOB' && ball.targetX != null && ball.targetY != null && ball.targetX < 18.0) {
    let bestAerial = null;
    let bestScore = Infinity;
    for (let i = 0; i < fieldPlayers.length; i++) {
      const p = fieldPlayers[i];
      const d = dist(p.x, p.y, ball.targetX, ball.targetY);
      const bonus = p.role === 'CB' ? -7.0 : (p.role === 'FB' ? -3.0 : (p.role === 'CDM' ? -1.0 : 5.0));
      if (d + bonus < bestScore) {
        bestScore = d + bonus;
        bestAerial = p;
      }
    }
    if (bestAerial) {
      aerialChaserId = bestAerial.id;
      results.set(bestAerial.id, {
        x: clamp(ball.targetX - 1.2, -halfL + 3.0, halfL - 5.0),
        y: clamp(ball.targetY, -halfW + 2.0, halfW - 2.0),
        role: bestAerial.role,
        state: 'RUN',
        shouldPress: false,
        speedMult: 1.08,
        laneOpen: 0,
      });
    }
  }

  // Activation du pressing selon la stratégie
  const nearTouchline = Math.abs(ball.y) > halfW * 0.68 && ball.x < (pressLevel >= 0.65 ? 16.0 : 4.0);
  const carrierAdvancing = Boolean(oppCarrier && oppCarrier.vx < -0.8 && ball.x < 8.0 && pressLevel >= 0.55);
  const pressZoneX = -16.0 + pressLevel * 32.0;
  const pressActive =
    inBox ||
    ball.isLoose ||
    ball.x < pressZoneX ||
    nearTouchline ||
    mem.lateralTriggerTimer > 0 ||
    carrierAdvancing;

  // 1. Sélection du PRESSEUR UNIQUE par zone et par couloir
  let presser = null;
  let bestPressScore = Infinity;
  const pressCandidates = fieldPlayers.filter((p) => p.id !== aerialChaserId);
  const pressScoreById = new Map();

  for (let i = 0; i < pressCandidates.length; i++) {
    const p = pressCandidates[i];
    const d = dist(p.x, p.y, ball.x, ball.y);
    const pSide = Math.abs(p.baseY) < 2.0 ? 0 : (p.baseY >= 0 ? 1 : -1);
    const wrongSide = isWide && pSide !== 0 && pSide !== ballSide;
    let roleBonus = 0;

    if (!inBox) {
      if (isHighZone) {
        if (isWide && p.role === 'W' && !wrongSide) roleBonus = -7.0;
        else if (p.role === 'ST' || p.role === 'CAM') roleBonus = -9.0;
        else if (p.role === 'CM' || p.role === 'CDM') roleBonus = 16.0;
        else if (p.role === 'CB' || p.role === 'FB') roleBonus = 24.0;
        if (wrongSide) roleBonus += 9.0;
      } else if (isMidZone) {
        if (isWide) {
          if ((p.role === 'W' || p.role === 'FB') && !wrongSide) roleBonus = -8.5;
          else if (p.role === 'CM' || p.role === 'CDM') roleBonus = wrongSide ? 9.0 : 1.0;
          else if (p.role === 'ST') roleBonus = 12.0;
          else if (p.role === 'CB') roleBonus = 15.0;
          if (wrongSide) roleBonus += 8.0;
        } else {
          if (p.role === 'CM' || p.role === 'CDM' || p.role === 'CAM') roleBonus = -9.5;
          else if (p.role === 'ST') roleBonus = 11.5;
          else if (p.role === 'W') roleBonus = 6.0;
          else if (p.role === 'CB' || p.role === 'FB') roleBonus = 14.0;
          if (pSide !== 0 && pSide !== ballSide && Math.abs(ball.y) > 8.0) roleBonus += 5.0;
        }
      } else {
        if (isWide) {
          if (p.role === 'FB' && !wrongSide) roleBonus = -9.5;
          else if (p.role === 'W' && !wrongSide) roleBonus = -4.5;
          else if (p.role === 'CB') roleBonus = 10.0;
          else if (p.role === 'ST') roleBonus = 20.0;
          if (wrongSide) roleBonus += 10.0;
        } else {
          if (p.role === 'CDM' || p.role === 'CM') roleBonus = -7.5;
          else if (p.role === 'CB') roleBonus = ball.x < -27.0 ? -3.0 : 7.0;
          else if (p.role === 'FB') roleBonus = 5.0;
          else if (p.role === 'ST' || p.role === 'W') roleBonus = 18.0;
        }
      }
    }

    const score = d + roleBonus;
    pressScoreById.set(p.id, score);
    if (score < bestPressScore) {
      bestPressScore = score;
      presser = p;
    }
  }

  if (mem.pressId && mem.pressUntil > mem.time && pressScoreById.has(mem.pressId)) {
    if (pressScoreById.get(mem.pressId) < bestPressScore + 5.0) {
      presser = pressCandidates.find((p) => p.id === mem.pressId) || presser;
    }
  }
  if (presser && presser.id !== mem.pressId) {
    mem.pressId = presser.id;
    mem.pressUntil = mem.time + PRESS_LOCK_SECONDS;
  }

  // 2. Sélection de la COUVERTURE (reste en écran sur une vraie ligne de passe)
  const useCover = pressActive && (inBox || pressLevel >= 0.45);
  const dangerousReceivers = useCover
    ? opponents
      .filter((o) => {
        if (o.role === 'GK' || (oppCarrier && o.id === oppCarrier.id)) return false;
        const dBall = dist(o.x, o.y, ball.x, ball.y);
        return inBox ? dBall <= 24.0 : (dBall >= 7.5 && dBall <= 28.0);
      })
      .map((o) => {
        const dBall = dist(o.x, o.y, ball.x, ball.y);
        const threat = (35.0 - Math.min(dBall, 35.0)) + (-o.x * 0.42);
        return { o, threat };
      })
      .sort((a, b) => b.threat - a.threat)
    : [];

  const primaryThreat = dangerousReceivers[0] ? dangerousReceivers[0].o : null;
  let coverPlayer = null;
  const coverCandidates = pressCandidates.filter((p) => !presser || p.id !== presser.id);
  if (inBox && coverCandidates.length) {
    coverPlayer = coverCandidates
      .slice()
      .sort((a, b) => dist(a.x, a.y, ball.x, ball.y) - dist(b.x, b.y, ball.x, ball.y))[0];
  } else if (useCover && primaryThreat && coverCandidates.length) {
    const screenX = ball.x * 0.25 + primaryThreat.x * 0.75 - 2.2;
    const screenY = ball.y * 0.25 + primaryThreat.y * 0.75;
    const coverScoreById = new Map();
    let bestCoverScore = Infinity;

    for (let i = 0; i < coverCandidates.length; i++) {
      const p = coverCandidates[i];
      const d = dist(p.x, p.y, screenX, screenY);
      const cbPenalty = (!inBox && !isLowZone && p.role === 'CB') ? 14.0 : 0;
      const stPenalty = (isLowZone && p.role === 'ST') ? 14.0 : 0;
      const score = d + cbPenalty + stPenalty;
      coverScoreById.set(p.id, score);
      if (score < bestCoverScore) {
        bestCoverScore = score;
        coverPlayer = p;
      }
    }

    if (mem.coverId && mem.coverUntil > mem.time && coverScoreById.has(mem.coverId)) {
      if (coverScoreById.get(mem.coverId) < bestCoverScore + 4.5) {
        coverPlayer = coverCandidates.find((p) => p.id === mem.coverId) || coverPlayer;
      }
    }
    if (coverPlayer && coverPlayer.id !== mem.coverId) {
      mem.coverId = coverPlayer.id;
      mem.coverUntil = mem.time + COVER_LOCK_SECONDS;
    }
  }

  // 3. Hauteur de bloc espacée (16 m entre les lignes) + largeur conservée
  const rawDefLineX = ball.x * 0.38 - 31.0 + pressLevel * 5.0 + lineShift * 0.25;
  const defLineX = clamp(Math.min(rawDefLineX, Math.max(-halfL + 8.5, ball.x - 6.0)), -halfL + 8.5, -10.0);
  const midLineX = clamp(defLineX + clamp(17.0 - pressLevel * 1.4, 14.5, 17.5), -halfL + 21.0, 10.0);
  const attLineX = clamp(midLineX + 16.0, -8.0, 28.0);
  const blockShiftY = clamp(ball.y * 0.25, -8.0, 8.0);
  const oppStrikers = opponents.filter((o) => o.role === 'ST');
  const holdMinBallDist = inBox
    ? 5.0
    : (pressLevel >= 0.85 ? 9.2 : (pressLevel >= 0.45 ? 10.5 : 11.5));

  let presserTarget = null;
  if (pressActive && presser) {
    const dPresser = dist(presser.x, presser.y, ball.x, ball.y);
    const softContain = isHighZone && pressLevel < 0.75 && !ball.isLoose;
    const canCloseDown = !softContain && (inBox || ball.isLoose || (mem.pressCooldown <= 0 && dPresser < 17.5));
    const pushOutY = Math.abs(ball.y) > 3.0 ? -Math.sign(ball.y) * 1.15 : 0;
    const backOffset = inBox ? 0.75 : (softContain ? 4.2 : (isHighZone ? 2.6 : 2.2));
    presserTarget = {
      x: clamp(ball.x - backOffset, -halfL + 3.0, halfL - 4.0),
      y: clamp(ball.y + pushOutY, -halfW + 1.5, halfW - 1.5),
      shouldPress: canCloseDown,
      speedMult: canCloseDown ? clamp(0.82 + Math.min(1.0, pressLevel) * 0.14, 0.82, 0.96) : 0.74,
    };
  }

  for (let i = 0; i < fieldPlayers.length; i++) {
    const p = fieldPlayers[i];
    if (p.id === aerialChaserId) continue;

    // A. PRESSEUR UNIQUE
    if (presserTarget && presser && p.id === presser.id) {
      results.set(p.id, {
        x: presserTarget.x,
        y: presserTarget.y,
        role: p.role,
        state: presserTarget.shouldPress ? 'PRESS' : 'HOLD',
        shouldPress: presserTarget.shouldPress,
        boxCollapse: inBox,
        speedMult: presserTarget.speedMult,
        laneOpen: 0,
      });
      continue;
    }

    // B. COUVERTURE (en retrait vertical et écartée du presseur)
    if (useCover && coverPlayer && p.id === coverPlayer.id && (inBox || primaryThreat)) {
      let cx = inBox ? ball.x - 1.8 : ball.x * 0.25 + primaryThreat.x * 0.75 - 2.2;
      let cy = inBox ? ball.y + (p.baseY >= 0 ? 3.5 : -3.5) : ball.y * 0.25 + primaryThreat.y * 0.75;
      if (!inBox && presserTarget) {
        const sep = enforceDefensiveClearance(cx, cy, presserTarget.x, presserTarget.y, 6.5, p.role, p.baseY, halfL, halfW);
        cx = sep.x; cy = sep.y;
      }
      const clr = enforceDefensiveClearance(cx, cy, ball.x, ball.y, inBox ? 5.0 : 9.0, p.role, p.baseY, halfL, halfW);
      results.set(p.id, {
        x: clr.x,
        y: clr.y,
        role: p.role,
        state: inBox ? 'PRESS' : 'HOLD',
        shouldPress: inBox,
        boxCollapse: inBox,
        speedMult: inBox ? 0.94 : 0.76,
        laneOpen: 0,
      });
      continue;
    }

    // C. ÉQUILIBRE DU BLOC (lignes échelonnées + largeur préservée)
    let tx = p.baseX;
    let ty = p.baseY;

    if (p.role === 'CB') {
      const slotY = clamp(p.baseY * 0.72, -13.0, 13.0);
      const assignedSt = oppStrikers.find(
        (s) => s.x < defLineX + 10.0 && Math.abs(s.y - slotY) < 14.0
      );
      if (assignedSt) {
        tx = clamp(Math.min(defLineX + 2.0, assignedSt.x - 2.5), -halfL + 7.0, -10.0);
        ty = clamp(assignedSt.y * 0.85, -16.0, 16.0);
      } else {
        tx = defLineX;
        ty = clamp(slotY + blockShiftY * 0.40, -18.0, 18.0);
      }
    } else if (p.role === 'FB') {
      const side = p.baseY < 0 ? -1 : 1;
      const isBallSide = (side < 0 && ball.y < 0) || (side > 0 && ball.y >= 0);
      const wideY = myCBCount === 0 ? (isBallSide ? 14.0 : 9.0) : (isBallSide ? 22.0 : 15.0);
      tx = defLineX + (isBallSide ? 2.5 : -1.0);
      ty = clamp(side * wideY + blockShiftY * 0.30, -halfW + 3.0, halfW - 3.0);
    } else if (p.role === 'CDM' || p.role === 'CM' || p.role === 'CAM') {
      tx = midLineX + (p.role === 'CDM' ? -3.5 : (p.role === 'CAM' ? 4.5 : 0));
      ty = clamp(p.baseY * 0.88 + blockShiftY * 0.30, -halfW + 5.0, halfW - 5.0);
    } else if (p.role === 'ST') {
      tx = isHighZone ? attLineX : clamp(Math.max(attLineX, ball.x + 9.5), -6.0, 30.0);
      ty = clamp(p.baseY * 0.92 + blockShiftY * 0.20, -halfW + 5.0, halfW - 5.0);
    } else {
      tx = attLineX;
      ty = clamp(p.baseY * 0.92 + blockShiftY * 0.20, -halfW + 4.0, halfW - 4.0);
    }

    if (!inBox && presserTarget) {
      const sepP = enforceDefensiveClearance(tx, ty, presserTarget.x, presserTarget.y, 7.5, p.role, p.baseY, halfL, halfW);
      tx = sepP.x; ty = sepP.y;
    }
    const clrBall = enforceDefensiveClearance(tx, ty, ball.x, ball.y, holdMinBallDist, p.role, p.baseY, halfL, halfW);

    results.set(p.id, {
      x: clrBall.x,
      y: clrBall.y,
      role: p.role,
      state: 'HOLD',
      shouldPress: false,
      boxCollapse: false,
      speedMult: 0.74,
      laneOpen: 0,
    });
  }
}

export function computeTactics(input) {
  const team = input.team === 'away' ? 'away' : 'home';
  const isAway = team === 'away';
  const halfL = input.fieldHalfL || DEFAULT_HALF_L;
  const halfW = input.fieldHalfW || DEFAULT_HALF_W;
  const safeDt = clamp(input.dt || 0.016, 0, 0.1);
  const strat = input.strat || {};
  const mem = MEMORY[team];

  mem.time += safeDt;
  mem.lateralTriggerTimer = Math.max(0, mem.lateralTriggerTimer - safeDt);
  mem.pressCooldown = Math.max(0, mem.pressCooldown - safeDt);

  const activePlayers = (input.players || [])
    .filter((p) => p && !p.hidden)
    .map((p) => {
      const m = {
        id: p.id,
        index: p.index,
        isGK: Boolean(p.isGK),
        x: mirrorX(p.x, isAway),
        y: mirrorY(p.y, isAway),
        vx: mirrorX(p.vx || 0, isAway),
        vy: mirrorY(p.vy || 0, isAway),
        baseX: mirrorX(p.baseX != null ? p.baseX : p.x, isAway),
        baseY: mirrorY(p.baseY != null ? p.baseY : p.y, isAway),
        sprintHeld: Boolean(p.sprintHeld),
      };
      m.role = inferRole(m, input.formationId, halfW);
      return m;
    });

  const activeOpps = (input.opponents || [])
    .filter((o) => o && !o.hidden)
    .map((o) => {
      const m = {
        id: o.id,
        index: o.index,
        isGK: Boolean(o.isGK),
        x: mirrorX(o.x, isAway),
        y: mirrorY(o.y, isAway),
        vx: mirrorX(o.vx || 0, isAway),
        vy: mirrorY(o.vy || 0, isAway),
        baseX: mirrorX(o.baseX != null ? o.baseX : o.x, isAway),
        baseY: mirrorY(o.baseY != null ? o.baseY : o.y, isAway),
      };
      m.role = inferRole(m, input.oppFormationId, halfW);
      return m;
    });

  const bIn = input.ball || { x: 0, y: 0 };
  const ball = {
    x: mirrorX(bIn.x || 0, isAway),
    y: mirrorY(bIn.y || 0, isAway),
    ownerId: bIn.ownerId != null ? bIn.ownerId : null,
    ownerTeam: bIn.ownerTeam || null,
    mode: bIn.mode || 'NONE',
    isFlying: Boolean(bIn.isFlying),
    isLoose: Boolean(bIn.isLoose),
    targetX: bIn.targetX != null ? mirrorX(bIn.targetX, isAway) : null,
    targetY: bIn.targetY != null ? mirrorY(bIn.targetY, isAway) : null,
  };

  const rawOffsideCanonical = input.offsideLineX != null
    ? mirrorX(input.offsideLineX, isAway)
    : halfL - 14.0;
  const offsideCap = Math.min(halfL - 2.2, Math.max(0, rawOffsideCanonical, ball.x) - 1.2);

  let myCarrier = null;
  let oppCarrier = null;
  if (ball.ownerId != null) {
    if (ball.ownerTeam === team) {
      myCarrier = activePlayers.find((p) => p.id === ball.ownerId) || null;
    } else if (ball.ownerTeam && ball.ownerTeam !== team) {
      oppCarrier = activeOpps.find((o) => o.id === ball.ownerId) || null;
    }
  }

  const results = new Map();
  if (myCarrier) {
    applyOffensiveDynamics(results, activePlayers, activeOpps, ball, myCarrier, offsideCap, strat, mem, halfL, halfW);
  } else {
    applyDefensiveTriad(results, activePlayers, activeOpps, ball, oppCarrier, strat, mem, halfL, halfW);
  }

  const out = {};
  results.forEach((val, id) => {
    out[id] = {
      x: clamp(mirrorX(val.x, isAway), -halfL + 1.5, halfL - 1.5),
      y: clamp(mirrorY(val.y, isAway), -halfW + 1.5, halfW - 1.5),
      role: val.role,
      state: val.state,
      shouldPress: val.shouldPress,
      boxCollapse: Boolean(val.boxCollapse),
      speedMult: val.speedMult,
      laneOpen: val.laneOpen,
    };
  });
  return out;
}
