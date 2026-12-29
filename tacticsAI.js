/**
 * js/tacticsAI.js
 * Couche tactique dynamique autonome pour Match rapide & Mode Carrière.
 * Repère canonique interne : l'équipe évaluée attaque vers +X et défend -X.
 * Compatible script classique (window.TacticsAI, sans type="module").
 */
(function (global) {
  'use strict';

  const DEFAULT_HALF_L = 52.5;
  const DEFAULT_HALF_W = 34.0;
  const LOCK_SECONDS = 1.65;
  const PRESS_LOCK_SECONDS = 0.45;
  const COVER_LOCK_SECONDS = 0.50;

  const ROLE_MAP = {
    GK: 'GK', G: 'GK', GB: 'GK', GAR: 'GK',
    CB: 'CB', DC: 'CB', LCB: 'CB', RCB: 'CB', SW: 'CB', LIB: 'CB',
    LB: 'LB', LWB: 'LB', DG: 'LB', DLG: 'LB',
    RB: 'RB', RWB: 'RB', DD: 'RB', DLD: 'RB',
    CDM: 'CDM', DM: 'CDM', MDC: 'CDM', MDEF: 'CDM', MDF: 'CDM',
    CM: 'CM', MC: 'CM', LCM: 'CM', RCM: 'CM',
    CAM: 'CAM', AM: 'CAM', MOC: 'CAM', MO: 'CAM', AP: 'CAM', SS: 'CAM',
    LW: 'LW', LM: 'LW', AG: 'LW', MG: 'LW', MLG: 'LW',
    RW: 'RW', RM: 'RW', AD: 'RW', MD: 'RW', MLD: 'RW',
    ST: 'ST', CF: 'ST', BU: 'ST', ATT: 'ST', AC: 'ST', FW: 'ST', FS: 'ST',
  };

  const ATTACK_PRIORITY = {
    ST: 1, LW: 2, RW: 2, CAM: 3, CM: 4, CDM: 5, LB: 6, RB: 6, CB: 7, GK: 9,
  };

  function createMemory() {
    return {
      time: 0,
      locks: new Map(),
      pressId: null,
      pressUntil: 0,
      coverId: null,
      coverUntil: 0,
      lastOppCarrierId: null,
      lastOppCarrierX: 0,
      lastOppCarrierY: 0,
      lateralTriggerTimer: 0,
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

  function reset(team) {
    if (team === 'home' || team === 'away') {
      MEMORY[team] = createMemory();
      return;
    }
    MEMORY.home = createMemory();
    MEMORY.away = createMemory();
  }

  /**
   * Détermine le rôle à partir de player.role/pos/position,
   * avec repli automatique sur la position de formation (compatible 8v8 / 9v9 / 11v11).
   */
  function inferRoles(players, halfW) {
    const roles = new Map();
    const unknown = [];

    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const raw = (p.role || p.pos || p.position || '').toString().trim().toUpperCase();
      if (ROLE_MAP[raw]) {
        roles.set(p.id, ROLE_MAP[raw]);
      } else if (i === 0 && p.isGK !== false) {
        roles.set(p.id, 'GK');
      } else {
        unknown.push(p);
      }
    }

    if (unknown.length === 0) return roles;

    const outfield = players.filter((p) => roles.get(p.id) !== 'GK');
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < outfield.length; i++) {
      if (outfield[i].baseX < minX) minX = outfield[i].baseX;
      if (outfield[i].baseX > maxX) maxX = outfield[i].baseX;
    }
    const span = Math.max(12, maxX - minX);

    for (let i = 0; i < unknown.length; i++) {
      const p = unknown[i];
      const depth = (p.baseX - minX) / span;
      const absY = Math.abs(p.baseY) / halfW;

      if (depth < 0.24) {
        roles.set(p.id, absY > 0.40 ? (p.baseY < 0 ? 'LB' : 'RB') : 'CB');
      } else if (depth < 0.48) {
        roles.set(p.id, 'CDM');
      } else if (depth < 0.74) {
        roles.set(p.id, absY > 0.54 ? (p.baseY < 0 ? 'LW' : 'RW') : 'CM');
      } else {
        roles.set(p.id, absY > 0.40 ? (p.baseY < 0 ? 'LW' : 'RW') : 'ST');
      }
    }

    return roles;
  }

  /**
   * Évalue l'ouverture d'une ligne de passe [carrier -> (tx, ty)]
   * en intégrant le cône d'ombre de chaque adversaire.
   * Retourne entre 0 (bouché) et 1 (ouvert).
   */
  function evaluatePassLaneOpenness(carrier, tx, ty, opponents) {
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
      const shadowRadius = 1.5 + distBehindOpp * 0.16;

      if (perpDist < shadowRadius) {
        const blockage = 1.0 - perpDist / shadowRadius;
        openness = Math.min(openness, Math.max(0, 1.0 - blockage * 1.15));
      }
    }

    return openness;
  }

  function scoreAttackCandidate(pt, ctx) {
    const {
      player, carrier, allocatedTargets, opponents,
      offsideCap, preferForward, lockedPt, halfL, halfW,
    } = ctx;

    const x = clamp(pt.x, -halfL + 6.0, Math.min(halfL - 2.5, offsideCap));
    const y = clamp(pt.y, -halfW + 2.0, halfW - 2.0);

    // 1. Ligne de passe ouverte (critère principal)
    const laneOpen = evaluatePassLaneOpenness(carrier, x, y, opponents);
    let score = laneOpen * 42.0;

    // 2. Espace libre autour du point
    let minOppDist = Infinity;
    for (let i = 0; i < opponents.length; i++) {
      const d = dist(x, y, opponents[i].x, opponents[i].y);
      if (d < minOppDist) minOppDist = d;
    }
    score += Math.min(minOppDist, 9.5) * 3.0;

    // 3. Anti-empilement avec les coéquipiers déjà placés
    for (let i = 0; i < allocatedTargets.length; i++) {
      const other = allocatedTargets[i];
      if (other.id === player.id) continue;
      const d = dist(x, y, other.x, other.y);
      if (d < 8.0) {
        score -= (8.0 - d) * 6.5;
      }
    }

    // 4. Distance jouable depuis le porteur
    const dCarrier = dist(carrier.x, carrier.y, x, y);
    if (dCarrier < 6.5) score -= (6.5 - dCarrier) * 5.0;
    if (dCarrier > 33.0) score -= (dCarrier - 33.0) * 1.2;

    // 5. Bonus de progression vers le but
    if (preferForward) {
      score += clamp((x - carrier.x) * 0.65, -8.0, 14.0);
    }

    // 6. Hystérésis légère vers l'appel déjà verrouillé
    if (lockedPt) {
      const dLock = dist(x, y, lockedPt.x, lockedPt.y);
      score += Math.max(0, 9.0 - dLock * 0.9);
    }

    return { x, y, score, laneOpen };
  }

  function pickBestCandidate(candidates, ctx, mem) {
    const prev = mem.locks.get(ctx.player.id);
    let validLock = null;

    if (prev && prev.until > mem.time && prev.carrierId === ctx.carrier.id) {
      const carrierJump = dist(ctx.carrier.x, ctx.carrier.y, prev.carrierX, prev.carrierY);
      const carrierAdvanced = ctx.carrier.x - prev.carrierX;
      const isCMBehind = (ctx.player.role === 'CM' || ctx.player.role === 'CAM') && prev.x < ctx.carrier.x + 1.5;
      const staysOnside = prev.x <= ctx.offsideCap + 0.5;

      if (carrierJump < 7.5 && carrierAdvanced < 4.5 && !isCMBehind && staysOnside) {
        const laneOpenLock = evaluatePassLaneOpenness(ctx.carrier, prev.x, prev.y, ctx.opponents);
        if (laneOpenLock > 0.30) {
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
      });
      return { x: best.x, y: best.y, laneOpen: best.laneOpen };
    }

    return { x: ctx.player.baseX, y: ctx.player.baseY, laneOpen: 0.5 };
  }

  function applyOffensiveDynamics(results, players, opponents, ball, carrier, offsideCap, mem, halfL, halfW) {
    const allocated = [{ id: carrier.id, x: carrier.x, y: carrier.y }];
    const carrierUnderPressure = opponents.some(
      (o) => o.role !== 'GK' && dist(o.x, o.y, carrier.x, carrier.y) < 5.2
    );
    const oppCBs = opponents
      .filter((o) => o.role === 'CB')
      .sort((a, b) => a.y - b.y);
    const ballSideSign = ball.y >= 0 ? 1 : -1;
    const isDeepCarrier =
      carrier.role === 'CDM' || carrier.role === 'CB' ||
      carrier.role === 'LB' || carrier.role === 'RB';
    const carrierAdvancing = carrier.vx > 0.3 || carrier.x > -10.0 || Boolean(carrier.sprintHeld);
    const wingers = players.filter((p) => p.role === 'LW' || p.role === 'RW');

    // Allocation priorisée : attaquants -> milieux -> défenseurs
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
      let state = 'SUPPORT';

      if (p.role === 'CM' || p.role === 'CAM') {
        const floorX = isDeepCarrier && carrierAdvancing
          ? carrier.x + (sameSideAsBall ? 8.5 : 13.5)
          : Math.max(p.baseX, carrier.x + (sameSideAsBall ? 4.5 : 9.0));

        candidates = [
          { x: floorX, y: clamp(ball.y * 0.45 + anchorSide * 9.0, -halfW + 7, halfW - 7) },
          { x: floorX + 4.5, y: clamp(anchorSide * 13.0, -halfW + 6, halfW - 6) },
          { x: carrier.x + 6.5, y: clamp(carrier.y + anchorSide * 10.0, -halfW + 7, halfW - 7) },
          { x: carrier.x + 11.5, y: clamp(-ballSideSign * 9.0, -halfW + 8, halfW - 8) },
        ];
        state = floorX > p.x + 3.0 ? 'RUN' : 'SUPPORT';
      } else if (p.role === 'CDM') {
        preferForward = false;
        const anchorX = clamp(carrier.x - 7.5, -halfL + 12, halfL - 22);
        candidates = [
          { x: anchorX, y: clamp(carrier.y - ballSideSign * 8.0, -halfW + 10, halfW - 10) },
          { x: anchorX, y: clamp(carrier.y + ballSideSign * 7.5, -halfW + 10, halfW - 10) },
          { x: anchorX + 4.0, y: clamp(-ball.y * 0.35, -14, 14) },
          { x: clamp(carrier.x - 11.5, -halfL + 10, halfL - 28), y: clamp(carrier.y * 0.45, -15, 15) },
        ];
        state = 'SUPPORT';
      } else if (p.role === 'LW' || p.role === 'RW') {
        const wingSide = p.role === 'LW' ? -1 : 1;
        const isBallSide = wingSide === ballSideSign;
        const dCarrier = dist(p.x, p.y, carrier.x, carrier.y);

        if (isBallSide) {
          if (carrierUnderPressure || dCarrier > 23.0) {
            candidates = [
              { x: carrier.x + 8.5, y: wingSide * (halfW * 0.56) },
              { x: carrier.x + 5.5, y: wingSide * (halfW * 0.74) },
              { x: carrier.x + 12.5, y: wingSide * (halfW * 0.42) },
            ];
            state = 'SUPPORT';
          } else {
            const runX = Math.min(offsideCap, Math.max(carrier.x + 15.0, offsideCap - 1.5));
            candidates = [
              { x: runX, y: wingSide * (halfW * 0.64) },
              { x: runX, y: wingSide * (halfW * 0.38) },
              { x: carrier.x + 13.5, y: wingSide * (halfW * 0.78) },
            ];
            state = 'RUN';
          }
        } else {
          const finalThird = ball.x > halfL * 0.34;
          const targetX = finalThird
            ? Math.min(offsideCap, ball.x + 9.0)
            : Math.min(offsideCap, Math.max(p.baseX, carrier.x + 10.0));
          candidates = [
            { x: targetX, y: wingSide * (finalThird ? 11.0 : halfW * 0.74) },
            { x: targetX - 3.0, y: wingSide * (finalThird ? 16.0 : halfW * 0.82) },
          ];
          state = finalThird ? 'RUN' : 'HOLD';
        }
      } else if (p.role === 'ST') {
        const followY = clamp(ball.y * 0.55, -13.0, 13.0);
        const gapY = oppCBs.length >= 2 ? (oppCBs[0].y + oppCBs[1].y) * 0.5 : followY;
        const splitOffset = Math.abs(p.baseY) >= 2.0 ? anchorSide * 5.0 : 0;
        const dCarrier = dist(p.x, p.y, carrier.x, carrier.y);

        const lineX = Math.min(offsideCap, Math.max(carrier.x + 12.0, offsideCap - 0.8));
        const checkX = clamp(carrier.x + 9.0, -10.0, offsideCap - 2.0);
        const checkingIn = dCarrier < 21.0 && carrierUnderPressure;

        candidates = [
          { x: lineX, y: clamp((followY + gapY) * 0.5 + splitOffset, -16, 16) },
          { x: lineX, y: clamp(followY + ballSideSign * 5.0, -17, 17) },
          { x: checkingIn ? checkX : lineX - 2.5, y: clamp(followY + splitOffset * 0.5, -15, 15) },
        ];
        state = checkingIn ? 'SUPPORT' : 'RUN';
      } else if (p.role === 'CB') {
        preferForward = false;
        const supportX = clamp(ball.x - (sameSideAsBall ? 11.0 : 15.5), -halfL + 10.0, 4.0);
        candidates = [
          { x: supportX, y: sameSideAsBall ? anchorSide * 12.0 : anchorSide * 5.0 },
          { x: supportX - 3.0, y: sameSideAsBall ? anchorSide * 16.0 : anchorSide * 3.0 },
        ];
        state = sameSideAsBall ? 'SUPPORT' : 'HOLD';
      } else if (p.role === 'LB' || p.role === 'RB') {
        const side = p.baseY < 0 ? -1 : 1;
        const isBallSide = side === ballSideSign;
        const sameWinger = wingers.find((w) => (side < 0 ? w.baseY < 0 : w.baseY >= 0));
        const wingerInside = Boolean(sameWinger && Math.abs(sameWinger.y) < halfW * 0.52);

        if (isBallSide) {
          const fbX = clamp(carrier.x + (wingerInside ? 6.0 : -4.5), -halfL + 16.0, Math.min(halfL - 14.0, offsideCap));
          const fbY = side * (wingerInside ? halfW * 0.80 : halfW * 0.50);
          candidates = [
            { x: fbX, y: fbY },
            { x: fbX - 4.0, y: side * (halfW * 0.70) },
          ];
          state = wingerInside ? 'RUN' : 'SUPPORT';
        } else {
          preferForward = false;
          candidates = [{ x: clamp(ball.x - 13.0, -halfL + 13.0, 2.0), y: side * 14.0 }];
          state = 'HOLD';
        }
      }

      const chosen = pickBestCandidate(
        candidates,
        { player: p, carrier, allocatedTargets: allocated, opponents, offsideCap, preferForward, halfL, halfW },
        mem
      );

      results.set(p.id, {
        x: chosen.x,
        y: chosen.y,
        role: p.role,
        state,
        shouldPress: false,
        speedMult: state === 'RUN' ? 1.12 : (state === 'SUPPORT' ? 0.98 : 0.86),
        dashPower: state === 'RUN' ? 90 : (state === 'SUPPORT' ? 76 : 62),
        laneOpen: chosen.laneOpen,
      });
      allocated.push({ id: p.id, x: chosen.x, y: chosen.y });
    }
  }

  function applyDefensiveTriad(results, players, opponents, ball, oppCarrier, strat, mem, halfL, halfW) {
    const fieldPlayers = players.filter((p) => p.role !== 'GK');
    const pressLevel = clamp(strat.press == null ? 0.65 : strat.press, 0.25, 1.35);
    const lineShift = clamp(strat.lineShift || 0, -14.0, 14.0);

    // Détection de passe latérale adverse (déclencheur de pressing)
    if (oppCarrier) {
      if (mem.lastOppCarrierId && mem.lastOppCarrierId !== oppCarrier.id) {
        const dx = Math.abs(oppCarrier.x - mem.lastOppCarrierX);
        const dy = Math.abs(oppCarrier.y - mem.lastOppCarrierY);
        if (dx < 7.0 && dy > 7.5) {
          mem.lateralTriggerTimer = 2.0;
        }
      }
      mem.lastOppCarrierId = oppCarrier.id;
      mem.lastOppCarrierX = oppCarrier.x;
      mem.lastOppCarrierY = oppCarrier.y;
    } else {
      mem.lastOppCarrierId = null;
    }

    // Anti-lob : suivi prioritaire du point de chute sur ballon aérien adverse
    let aerialChaserId = null;
    if (ball.isFlying && ball.targetX != null && ball.targetY != null && ball.targetX < halfL * 0.22) {
      let bestAerial = null;
      let bestAerialScore = Infinity;
      for (let i = 0; i < fieldPlayers.length; i++) {
        const p = fieldPlayers[i];
        const d = dist(p.x, p.y, ball.targetX, ball.targetY);
        const roleBonus = p.role === 'CB' ? -6.0 : (p.role === 'LB' || p.role === 'RB' ? -2.0 : 4.0);
        if (d + roleBonus < bestAerialScore) {
          bestAerialScore = d + roleBonus;
          bestAerial = p;
        }
      }
      if (bestAerial) {
        aerialChaserId = bestAerial.id;
        results.set(bestAerial.id, {
          x: clamp(ball.targetX - 1.5, -halfL + 4.0, halfL - 5.0),
          y: clamp(ball.targetY, -halfW + 2.0, halfW - 2.0),
          role: bestAerial.role,
          state: 'RUN',
          shouldPress: false,
          speedMult: 1.10,
          dashPower: 98,
          laneOpen: 0,
        });
      }
    }

    // Déclencheurs de pressing actifs (modulés par strat.press)
    const nearTouchline = Math.abs(ball.y) > halfW * 0.64;
    const carrierAdvancing = Boolean(oppCarrier && oppCarrier.vx < -0.9);
    const inBox = ball.x < -halfL + 19.0 && Math.abs(ball.y) < 16.0;
    const highPressZone = pressLevel >= 0.85 && ball.x < halfL * 0.62;
    const pressActive =
      inBox ||
      ball.x < 6.0 ||
      nearTouchline ||
      mem.lateralTriggerTimer > 0 ||
      carrierAdvancing ||
      highPressZone;

    // 1. Sélection du PRESSEUR (avec bonus de zone au milieu et hystérésis)
    let presser = null;
    let bestPressScore = Infinity;
    const pressCandidates = fieldPlayers.filter((p) => p.id !== aerialChaserId);
    const pressScoreById = new Map();

    for (let i = 0; i < pressCandidates.length; i++) {
      const p = pressCandidates[i];
      const d = dist(p.x, p.y, ball.x, ball.y);
      let roleBonus = 0;

      if (!inBox && ball.x > -halfL * 0.45 && ball.x < halfL * 0.36) {
        if (p.role === 'CM' || p.role === 'CDM') roleBonus = -7.5;
        else if (p.role === 'CB') roleBonus = 10.0;
      }
      if (Math.abs(ball.y) > halfW * 0.54 && (p.role === 'LB' || p.role === 'RB' || p.role === 'LW' || p.role === 'RW')) {
        roleBonus -= 4.5;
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

    // 2. Sélection de la COUVERTURE (2e défenseur)
    const dangerousReceivers = opponents
      .filter((o) => o.role !== 'GK' && (!oppCarrier || o.id !== oppCarrier.id))
      .map((o) => {
        const dBall = dist(o.x, o.y, ball.x, ball.y);
        const threat = (35.0 - Math.min(dBall, 35.0)) + (-o.x * 0.4);
        return { o, threat };
      })
      .sort((a, b) => b.threat - a.threat);

    const primaryThreat = dangerousReceivers[0] ? dangerousReceivers[0].o : null;
    let coverPlayer = null;
    if (primaryThreat) {
      const screenX = ball.x * 0.55 + primaryThreat.x * 0.45 - 1.2;
      const screenY = ball.y * 0.55 + primaryThreat.y * 0.45;
      const coverCandidates = pressCandidates.filter((p) => !presser || p.id !== presser.id);
      const coverDistById = new Map();
      let bestCoverDist = Infinity;

      for (let i = 0; i < coverCandidates.length; i++) {
        const p = coverCandidates[i];
        const d = dist(p.x, p.y, screenX, screenY);
        coverDistById.set(p.id, d);
        if (d < bestCoverDist) {
          bestCoverDist = d;
          coverPlayer = p;
        }
      }

      if (mem.coverId && mem.coverUntil > mem.time && coverDistById.has(mem.coverId)) {
        if (coverDistById.get(mem.coverId) < bestCoverDist + 4.5) {
          coverPlayer = coverCandidates.find((p) => p.id === mem.coverId) || coverPlayer;
        }
      }
      if (coverPlayer && coverPlayer.id !== mem.coverId) {
        mem.coverId = coverPlayer.id;
        mem.coverUntil = mem.time + COVER_LOCK_SECONDS;
      }
    }

    // 3. Hauteur de bloc et coulissage latéral (ÉQUILIBRE)
    const defLineX = clamp(ball.x - (16.5 - pressLevel * 4.5) + lineShift * 0.55, -halfL + 9.5, -10.0);
    const midLineX = clamp(defLineX + clamp(13.5 - pressLevel * 1.5, 11.0, 14.5), -halfL + 20.0, 8.0);
    const blockShiftY = clamp(ball.y * 0.55, -halfW * 0.48, halfW * 0.48);
    const oppStrikers = opponents.filter((o) => o.role === 'ST');

    for (let i = 0; i < fieldPlayers.length; i++) {
      const p = fieldPlayers[i];
      if (p.id === aerialChaserId) continue;

      // A. PRESSEUR : cadrage orienté vers la touche
      if (pressActive && presser && p.id === presser.id) {
        const pushOutY = Math.abs(ball.y) > 3.0 ? -Math.sign(ball.y) * 1.15 : 0;
        const backOffset = inBox ? 0.7 : 1.2;
        results.set(p.id, {
          x: clamp(ball.x - backOffset, -halfL + 3.0, halfL - 4.0),
          y: clamp(ball.y + pushOutY, -halfW + 1.5, halfW - 1.5),
          role: p.role,
          state: 'PRESS',
          shouldPress: true,
          speedMult: clamp(0.98 + pressLevel * 0.12, 0.96, 1.12),
          dashPower: 95,
          laneOpen: 0,
        });
        continue;
      }

      // B. COUVERTURE : coupe la ligne de passe la plus dangereuse
      if (pressActive && coverPlayer && primaryThreat && p.id === coverPlayer.id) {
        results.set(p.id, {
          x: clamp(ball.x * 0.55 + primaryThreat.x * 0.45 - 1.2, -halfL + 6.0, halfL - 12.0),
          y: clamp(ball.y * 0.55 + primaryThreat.y * 0.45, -halfW + 3.0, halfW - 3.0),
          role: p.role,
          state: 'PRESS',
          shouldPress: false,
          speedMult: 0.99,
          dashPower: 84,
          laneOpen: 0,
        });
        continue;
      }

      // C. RESTE DU BLOC : compacité + passation de marquage des CB
      const anchorSideY = Math.abs(p.baseY) < 2.0 ? 0 : (p.baseY >= 0 ? 1 : -1);
      let tx = p.baseX;
      let ty = p.baseY;

      if (p.role === 'CB') {
        const slotY = anchorSideY * 6.0;
        const assignedSt = oppStrikers.find(
          (s) => s.x < defLineX + 10.0 && Math.abs(s.y - slotY) < 14.0
        );
        if (assignedSt) {
          tx = clamp(Math.min(defLineX + 2.0, assignedSt.x - 2.5), -halfL + 7.0, -10.0);
          ty = clamp(assignedSt.y * 0.85, -16.0, 16.0);
        } else {
          tx = defLineX;
          ty = clamp(slotY + blockShiftY * 0.5, -18.0, 18.0);
        }
      } else if (p.role === 'LB' || p.role === 'RB') {
        const side = p.baseY < 0 ? -1 : 1;
        const isBallSide = (side < 0 && ball.y < 0) || (side > 0 && ball.y >= 0);
        tx = defLineX + (isBallSide ? 2.5 : -1.0);
        ty = clamp(side * (isBallSide ? 19.0 : 12.0) + blockShiftY * 0.45, -halfW + 3.0, halfW - 3.0);
      } else if (p.role === 'CDM' || p.role === 'CM' || p.role === 'CAM') {
        tx = midLineX + (p.role === 'CDM' ? -3.5 : (p.role === 'CAM' ? 4.5 : 0));
        ty = clamp(p.baseY * 0.45 + blockShiftY * 0.75, -halfW + 6.0, halfW - 6.0);
      } else {
        tx = clamp(midLineX + 11.5, -14.0, halfL * 0.5);
        ty = clamp(p.baseY * 0.50 + blockShiftY * 0.50, -halfW + 6.0, halfW - 6.0);
      }

      results.set(p.id, {
        x: clamp(tx, -halfL + 2.5, halfL - 2.5),
        y: clamp(ty, -halfW + 2.0, halfW - 2.0),
        role: p.role,
        state: 'HOLD',
        shouldPress: false,
        speedMult: 0.88,
        dashPower: 68,
        laneOpen: 0,
      });
    }
  }

  /**
   * Point d'entrée principal : calcule un dictionnaire { [playerId]: target }
   * en coordonnées MONDE pour l'équipe demandée.
   */
  function compute(input) {
    const team = input.team === 'away' ? 'away' : 'home';
    const isAway = team === 'away';
    const halfL = input.fieldHalfL || DEFAULT_HALF_L;
    const halfW = input.fieldHalfW || DEFAULT_HALF_W;
    const safeDt = clamp(input.dt || 0.016, 0, 0.1);
    const strat = input.strat || {};
    const mem = MEMORY[team];

    mem.time += safeDt;
    mem.lateralTriggerTimer = Math.max(0, mem.lateralTriggerTimer - safeDt);

    const activePlayers = (input.players || [])
      .filter((p) => p && !p.hidden)
      .map((p) => ({
        id: p.id,
        x: mirrorX(p.x, isAway),
        y: mirrorY(p.y, isAway),
        vx: mirrorX(p.vx || 0, isAway),
        vy: mirrorY(p.vy || 0, isAway),
        baseX: mirrorX(p.baseX != null ? p.baseX : p.x, isAway),
        baseY: mirrorY(p.baseY != null ? p.baseY : p.y, isAway),
        role: p.role,
        pos: p.pos,
        position: p.position,
        isGK: p.isGK,
        sprintHeld: p.sprintHeld,
      }));

    const activeOpps = (input.opponents || [])
      .filter((o) => o && !o.hidden)
      .map((o) => ({
        id: o.id,
        x: mirrorX(o.x, isAway),
        y: mirrorY(o.y, isAway),
        vx: mirrorX(o.vx || 0, isAway),
        vy: mirrorY(o.vy || 0, isAway),
        baseX: mirrorX(o.baseX != null ? o.baseX : o.x, isAway),
        baseY: mirrorY(o.baseY != null ? o.baseY : o.y, isAway),
        role: o.role,
        pos: o.pos,
        position: o.position,
        isGK: o.isGK,
      }));

    const pRoles = inferRoles(activePlayers, halfW);
    const oRoles = inferRoles(activeOpps, halfW);
    for (let i = 0; i < activePlayers.length; i++) activePlayers[i].role = pRoles.get(activePlayers[i].id);
    for (let i = 0; i < activeOpps.length; i++) activeOpps[i].role = oRoles.get(activeOpps[i].id);

    const bIn = input.ball || { x: 0, y: 0 };
    const ball = {
      x: mirrorX(bIn.x || 0, isAway),
      y: mirrorY(bIn.y || 0, isAway),
      ownerId: bIn.ownerId != null ? bIn.ownerId : null,
      ownerTeam: bIn.ownerTeam || null,
      isFlying: Boolean(bIn.isFlying),
      targetX: bIn.targetX != null ? mirrorX(bIn.targetX, isAway) : null,
      targetY: bIn.targetY != null ? mirrorY(bIn.targetY, isAway) : null,
    };

    const rawOffsideCanonical = input.offsideLineX != null
      ? mirrorX(input.offsideLineX, isAway)
      : halfL - 14.0;
    // Loi du hors-jeu : pas de hors-jeu dans sa propre moitié ni derrière le ballon
    const offsideCap = Math.min(halfL - 2.0, Math.max(0, rawOffsideCanonical, ball.x) - 0.8);

    let myCarrier = null;
    let oppCarrier = null;
    if (ball.ownerId != null) {
      if (!ball.ownerTeam || ball.ownerTeam === team) {
        myCarrier = activePlayers.find((p) => p.id === ball.ownerId) || null;
      }
      if (!myCarrier && (!ball.ownerTeam || ball.ownerTeam !== team)) {
        oppCarrier = activeOpps.find((o) => o.id === ball.ownerId) || null;
      }
    }

    const results = new Map();
    if (myCarrier) {
      applyOffensiveDynamics(results, activePlayers, activeOpps, ball, myCarrier, offsideCap, mem, halfL, halfW);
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
        speedMult: val.speedMult,
        dashPower: val.dashPower,
        laneOpen: val.laneOpen,
      };
    });
    return out;
  }

  global.TacticsAI = {
    compute,
    reset,
    evaluatePassLaneOpenness,
  };
})(window);
