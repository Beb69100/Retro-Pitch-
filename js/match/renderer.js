import { HALF_L, HALF_W, GOAL_HALF_W, clamp } from './data.js';
import {
  game,
  getFieldRect,
  toScreen,
  computeOffsideLineX,
  resolveMatchKits,
  getMinute,
} from './state.js';

let canvas = null;
let stageWrap = null;
let ctx = null;
let turfPattern = null;

function buildTurfPattern() {
  const tile = document.createElement('canvas');
  tile.width = 96; tile.height = 96;
  const tctx = tile.getContext('2d');
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * 96, y = Math.random() * 96;
    tctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,235,0.035)' : 'rgba(10,35,14,0.06)';
    tctx.fillRect(x, y, 1.5, 2.5);
  }
  turfPattern = ctx.createPattern(tile, 'repeat');
}

function resize() {
  if (!canvas || !stageWrap || !ctx) return;
  const r = stageWrap.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(r.width * dpr));
  canvas.height = Math.max(1, Math.round(r.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!turfPattern) buildTurfPattern();
}

export function initRenderer(canvasEl, stageWrapEl) {
  canvas = canvasEl;
  stageWrap = stageWrapEl;
  ctx = canvas.getContext('2d');
  window.addEventListener('resize', resize);
  if (window.ResizeObserver) new ResizeObserver(() => resize()).observe(stageWrap);
  resize();
}

function drawGoalCage(isTop) {
  const xSign = isTop ? 1 : -1;
  const pL = toScreen(xSign * HALF_L, -GOAL_HALF_W), pR = toScreen(xSign * HALF_L, GOAL_HALF_W);
  const wCage = pR.sx - pL.sx;
  const depthPx = Math.max(15, Math.min(36, (game.camScale || 6) * 3.25));
  const inset = Math.min(6.5, wCage * 0.06);
  const shakeVal = isTop ? game.netShake : game.botNetShake;
  const dirY = isTop ? -1 : 1;
  const backY = pL.sy + dirY * depthPx;
  const backL = pL.sx + inset, backR = pR.sx - inset;

  const impactWorldY = clamp(game.goalImpactY || 0, -GOAL_HALF_W, GOAL_HALF_W);
  const impactSx = toScreen(xSign * HALF_L, impactWorldY).sx;
  const sigma = Math.max(12, wCage * 0.24);
  const osc = shakeVal > 0 ? (0.72 + Math.sin((1 - shakeVal) * 15) * 0.34) * shakeVal : 0;
  const bulgeAt = (sx, depthFrac) => {
    if (osc <= 0.001) return 0;
    const g = Math.exp(-((sx - impactSx) * (sx - impactSx)) / (2 * sigma * sigma));
    return dirY * g * osc * (6 + depthPx * 0.48) * depthFrac;
  };

  ctx.save();
  // Ombre portée de la cage au sol
  ctx.fillStyle = 'rgba(6, 18, 9, 0.30)';
  ctx.beginPath();
  ctx.moveTo(pL.sx, pL.sy);
  ctx.lineTo(pR.sx, pR.sy);
  ctx.lineTo(backR + 3, backY + (isTop ? 2 : -2));
  ctx.lineTo(backL - 3, backY + (isTop ? 2 : -2));
  ctx.closePath();
  ctx.fill();

  // Fond du filet en perspective + bombé élastique à l'impact
  ctx.fillStyle = 'rgba(245, 248, 242, 0.17)';
  ctx.beginPath();
  ctx.moveTo(pL.sx, pL.sy);
  const cols = 12;
  for (let i = 0; i <= cols; i++) {
    const u = i / cols;
    const bx = backL + (backR - backL) * u;
    ctx.lineTo(bx, backY + bulgeAt(bx, 1));
  }
  ctx.lineTo(pR.sx, pR.sy);
  ctx.closePath();
  ctx.fill();

  // Mailles longitudinales
  ctx.strokeStyle = 'rgba(255, 255, 250, 0.50)';
  ctx.lineWidth = 0.85;
  for (let i = 0; i <= cols; i++) {
    const u = i / cols;
    const fx = pL.sx + wCage * u;
    const bx = backL + (backR - backL) * u;
    ctx.beginPath();
    ctx.moveTo(fx, pL.sy);
    ctx.quadraticCurveTo((fx + bx) * 0.5, (pL.sy + backY) * 0.5 + bulgeAt(bx, 0.65), bx, backY + bulgeAt(bx, 1));
    ctx.stroke();
  }
  // Mailles transversales
  const rows = 5;
  for (let r = 1; r <= rows; r++) {
    const v = r / rows;
    const lx = pL.sx + (backL - pL.sx) * v;
    const rx = pR.sx + (backR - pR.sx) * v;
    const baseY = pL.sy + dirY * depthPx * v;
    ctx.beginPath();
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const gx = lx + (rx - lx) * u;
      const gy = baseY + bulgeAt(gx, v);
      if (i === 0) ctx.moveTo(gx, gy);
      else ctx.lineTo(gx, gy);
    }
    ctx.stroke();
  }

  // Arceaux latéraux 2.5D
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(pL.sx, pL.sy); ctx.lineTo(backL, backY + bulgeAt(backL, 1));
  ctx.moveTo(pR.sx, pR.sy); ctx.lineTo(backR, backY + bulgeAt(backR, 1));
  ctx.stroke();

  // Barre transversale & poteaux
  ctx.strokeStyle = 'rgba(0,0,0,0.38)';
  ctx.lineWidth = 4.6;
  ctx.beginPath(); ctx.moveTo(pL.sx, pL.sy + (isTop ? 1.8 : -1.8)); ctx.lineTo(pR.sx, pR.sy + (isTop ? 1.8 : -1.8)); ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4.0;
  ctx.beginPath(); ctx.moveTo(pL.sx, pL.sy); ctx.lineTo(pR.sx, pR.sy); ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(pL.sx, pL.sy, 4.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(pR.sx, pR.sy, 4.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawCornerFlags(fLeft, fTop, fWidth, fHeight) {
  const windFreq = (game.weather === 'WIND' || game.weather === 'STORM') ? 11 : 5.5;
  const windAmp = (game.weather === 'WIND' || game.weather === 'STORM') ? 3.2 : 1.6;
  const corners = [
    [fLeft, fTop, 1],
    [fLeft + fWidth, fTop, -1],
    [fLeft, fTop + fHeight, 1],
    [fLeft + fWidth, fTop + fHeight, -1],
  ];
  ctx.save();
  corners.forEach(([cx, cy, dir], idx) => {
    const wave = Math.sin(game.clockAnim * windFreq + idx * 1.4) * windAmp;
    ctx.strokeStyle = 'rgba(0,0,0,0.32)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 4, cy + 2); ctx.stroke();

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy - 11); ctx.stroke();

    ctx.fillStyle = idx < 2 ? '#ef4444' : '#facc15';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 11);
    ctx.lineTo(cx + dir * 7.5, cy - 8.5 + wave * 0.45);
    ctx.lineTo(cx, cy - 5.8);
    ctx.closePath();
    ctx.fill();
  });
  ctx.restore();
}

function drawPlayerFigure(p, kit, isHome, isOwner, isSel) {
  const { sx, sy } = toScreen(p.x, p.y);
  const fView = getFieldRect();
  if (sx < fView.fx - 32 || sx > fView.fx + fView.fw + 32 || sy < fView.fy - 32 || sy > fView.fy + fView.fh + 32) return;

  const fallenNow = p.fallTimer > 0;
  const divingNow = p.role === 'GK' && p.diveTimer > 0 && p.diveDelay <= 0;
  const tacklingNow = p.tackleTimer > 0;
  const dribblingNow = (p.dribbleTimer || 0) > 0 && !fallenNow && !tacklingNow;
  const dribPhase = dribblingNow ? clamp((p.dribbleTimer || 0) / 0.24, 0, 1) : 0;
  const dribSign = Math.sign(p.dribbleVy || 1) || 1;

  const facing = typeof p.facing === 'number' ? p.facing : (isHome ? 0 : Math.PI);
  const lookX = Math.sin(facing);
  const lookY = -Math.cos(facing);

  const moveRatio = clamp(p.speed / 10, 0, 1.35);
  const isIdle = fallenNow || moveRatio < 0.08 || (isOwner && p.stopped && !p.sprintHeld && !dribblingNow);
  const swing = isIdle ? 0 : Math.sin(p.stride) * (3.3 + moveRatio * 2.1);
  const bob = fallenNow ? 3.5 : (isIdle
    ? Math.sin(game.clockAnim * 3.2 + (p.idlePhase || 0)) * 0.55
    : -Math.abs(Math.sin(p.stride)) * (1.45 + moveRatio * 1.2));
  const dribLean = dribblingNow ? Math.sin(dribPhase * Math.PI) * dribSign * 0.25 : 0;
  const lean = (isIdle ? 0 : clamp((p.vy / 18) * 0.16, -0.18, 0.18)) + dribLean;
  const kickLunge = p.kickTimer > 0 ? Math.sin((p.kickTimer / 0.3) * Math.PI) * 7.8 : 0;

  ctx.save();
  ctx.translate(sx, sy);
  const figScale = clamp((game.camScale || 6.5) / 7.0, 0.80, 1.05);
  ctx.scale(figScale, figScale);

  // Traces d'herbe sur tacle glissé
  if (tacklingNow) {
    const tdx = (p.tackleDirY || 0), tdy = -(p.tackleDirX || 0);
    ctx.strokeStyle = 'rgba(20, 46, 22, 0.45)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-tdx * 3 - 2.5, -tdy * 3 + 5); ctx.lineTo(-tdx * 13 - 2.5, -tdy * 13 + 5);
    ctx.moveTo(-tdx * 3 + 2.5, -tdy * 3 + 6.5); ctx.lineTo(-tdx * 13 + 2.5, -tdy * 13 + 6.5);
    ctx.stroke();
  }

  // Arc d'appui rapide lors d'un crochet (dribble)
  if (dribblingNow) {
    ctx.strokeStyle = `rgba(134, 239, 172, ${0.25 + dribPhase * 0.5})`;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.ellipse(-dribSign * 3.5, 5.5, 12, 5.2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Ombre au sol
  ctx.fillStyle = 'rgba(8, 22, 10, 0.44)';
  ctx.beginPath();
  ctx.ellipse(0, 7.6, (divingNow || fallenNow) ? 16 : (tacklingNow ? 13.8 : 9.6), fallenNow ? 4.8 : 4.1, 0, 0, Math.PI * 2);
  ctx.fill();

  if (p.oneTwoTarget) {
    const pulse = 1 + Math.sin(game.clockAnim * 10) * 0.12;
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(0, 4, 15 * pulse, 7.2 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (isSel) {
    ctx.strokeStyle = '#93c5fd'; ctx.lineWidth = 2.3;
    ctx.beginPath(); ctx.ellipse(0, 4, 14.2, 6.6, 0, 0, Math.PI * 2); ctx.stroke();
  }
  if (isOwner) {
    ctx.strokeStyle = p.sprintHeld ? '#60a5fa' : (p.stopped ? '#f87171' : 'rgba(250, 204, 21, 0.42)');
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(0, 4, 12.6, 5.9, 0, 0, Math.PI * 2); ctx.stroke();

    // Arc d'endurance discret sous le porteur
    const stam = clamp((p.stamina ?? 100) / 100, 0.08, 1);
    ctx.strokeStyle = stam < 0.45 ? '#f87171' : (stam < 0.68 ? '#facc15' : '#4ade80');
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 4, 12.6, 5.9, 0, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * stam);
    ctx.stroke();
  }
  if (p.trait?.id === 'MAESTRO' || p.trait?.id === 'ROCKET') {
    ctx.strokeStyle = p.trait.id === 'MAESTRO'
      ? (p.trait.tier === 'GOLD' ? 'rgba(250, 204, 21, 0.72)' : 'rgba(125, 211, 252, 0.6)')
      : 'rgba(96, 165, 250, 0.58)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(0, 4, 16, 7.6, 0, 0, Math.PI * 2); ctx.stroke();
  }

  ctx.translate(dribblingNow ? dribSign * Math.sin(dribPhase * Math.PI) * 2.1 : 0, bob);
  if (fallenNow) ctx.rotate((p.fallDir || 1) * 1.48);
  else if (tacklingNow) ctx.rotate((p.tackleDirY >= 0 ? 1 : -1) * 0.92);
  else if (divingNow) ctx.rotate(p.diveDir * 1.05);
  else ctx.rotate(lean);

  if (p.callRunTimer > 0 && !fallenNow) {
    const arrowBob = Math.sin(game.clockAnim * 9) * 2;
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(0, -23.5 + arrowBob); ctx.lineTo(-4.8, -16.5 + arrowBob); ctx.lineTo(4.8, -16.5 + arrowBob);
    ctx.closePath(); ctx.fill();
  }

  // Bras (avec bras levé pendant un appel de balle + balancier orienté selon p.facing)
  if (divingNow) {
    ctx.strokeStyle = isHome ? '#f59e0b' : '#22c55e'; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(p.diveDir * 6, -4); ctx.lineTo(p.diveDir * 21, -5); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(p.diveDir * 22, -5, 3.2, 0, Math.PI * 2); ctx.fill();
  } else {
    const callingArm = p.callRunTimer > 0 && !fallenNow && !tacklingNow;
    ctx.strokeStyle = p.skin; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8.0 + lookX * 0.8, -4.5);
    ctx.lineTo(-9.6 + lookX * 1.4, 0.5 + swing * 0.48);
    ctx.moveTo(8.0 + lookX * 0.8, -4.5);
    if (callingArm) {
      const waveX = 10.2 + Math.sin(game.clockAnim * 13) * 1.4;
      ctx.lineTo(waveX, -12.6);
    } else {
      ctx.lineTo(9.6 + lookX * 1.4, 0.5 - swing * 0.48);
    }
    ctx.stroke();
  }

  // Jambes & frappe orientée dans la direction de passe/tir (lookX, lookY)
  const kickX = kickLunge * (lookX * 0.75 + 0.2);
  const kickY = kickLunge * (lookY * 0.65 - 0.15);
  ctx.strokeStyle = p.role === 'GK' ? '#1f2937' : kit.socks;
  ctx.lineWidth = 3.2; ctx.lineCap = 'round';
  ctx.beginPath();
  if (tacklingNow || fallenNow) {
    ctx.moveTo(-2, 3); ctx.lineTo(-10, 8.5);
    ctx.moveTo(2, 3); ctx.lineTo(11, 10);
  } else {
    const lFootX = -3.2 - swing * 0.35 * lookY + swing * 0.28 * lookX;
    const lFootY = 9.6 - Math.max(0, swing * 0.28);
    const rFootX = 3.2 + swing * 0.35 * lookY - swing * 0.28 * lookX + kickX;
    const rFootY = 9.6 - Math.max(0, -swing * 0.28) + kickY;
    ctx.moveTo(-3.2, 2.5); ctx.lineTo(lFootX, lFootY);
    ctx.moveTo(3.2, 2.5); ctx.lineTo(rFootX, rFootY);
  }
  ctx.stroke();

  if (!tacklingNow && !divingNow && !fallenNow) {
    const lFootX = -3.2 - swing * 0.35 * lookY + swing * 0.28 * lookX;
    const lFootY = 9.8 - Math.max(0, swing * 0.28);
    const rFootX = 3.2 + swing * 0.35 * lookY - swing * 0.28 * lookX + kickX;
    const rFootY = 9.8 - Math.max(0, -swing * 0.28) + kickY;
    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(lFootX, lFootY, 1.95, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(rFootX, rFootY, 1.95, 0, Math.PI * 2); ctx.fill();
  }

  // Short & maillot avec relief d'épaules orienté
  ctx.fillStyle = p.role === 'GK' ? '#1f2937' : kit.shorts;
  ctx.fillRect(-6.5 + lookX * 0.4, 1.4, 13, 3.8);

  const shirtColor = p.role === 'GK' ? (isHome ? '#f59e0b' : '#22c55e') : kit.shirt;
  const torsoX = divingNow ? -14 : (-8.5 + lookX * 0.65);
  ctx.fillStyle = shirtColor;
  ctx.strokeStyle = 'rgba(0,0,0,0.50)'; ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(torsoX, -8.2, divingNow ? 28 : 17, 11, 4);
  ctx.fill(); ctx.stroke();

  if (p.role !== 'GK' && !divingNow) {
    ctx.fillStyle = kit.trim;
    ctx.fillRect(torsoX + 0.5, -8, 16, 2.3);
    // Léger reflet d'épaule
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(torsoX + 1, -7.8, 15, 1.2);
  }

  // Tête & coiffure orientées selon le regard (dos vs face vs profil)
  const headX = divingNow ? p.diveDir * 13 : lookX * 1.25;
  const headY = -11.5 + (divingNow ? 0 : lookY * 0.7);
  ctx.fillStyle = p.skin;
  ctx.beginPath(); ctx.arc(headX, headY, 4.45, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = p.hair;
  if (!divingNow && lookY < -0.35) {
    // Joueur vu de trois-quarts dos (court vers le haut) : chevelure plus couvrante
    ctx.beginPath(); ctx.arc(headX - lookX * 0.4, headY - 0.3, 4.35, Math.PI * 0.78, Math.PI * 2.22); ctx.fill();
  } else {
    ctx.beginPath(); ctx.arc(headX - lookX * 0.5, headY - 1.1, 4.2, Math.PI, Math.PI * 2); ctx.fill();
    if (!divingNow && lookY > 0.2) {
      // Yeux discrets quand le joueur fait face à la caméra
      ctx.fillStyle = 'rgba(17, 24, 39, 0.75)';
      ctx.fillRect(headX + lookX * 0.9 - 1.8, headY - 0.5, 1.1, 1.1);
      ctx.fillRect(headX + lookX * 0.9 + 0.8, headY - 0.5, 1.1, 1.1);
    }
  }

  // Numéro de maillot légèrement décalé avec le torse
  const numAlpha = (!divingNow && lookY > 0.55) ? 0.55 : 0.98;
  ctx.globalAlpha = numAlpha;
  ctx.fillStyle = p.role === 'GK' ? '#ffffff' : kit.num;
  ctx.font = '900 7.5px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(String(p.num), -lookX * 0.6, 0.3);
  ctx.globalAlpha = 1;
  ctx.restore();

  if (fallenNow) {
    ctx.save();
    ctx.translate(sx + (p.fallDir || 1) * 14, sy - 6);
    ctx.fillStyle = '#fde047';
    for (let i = 0; i < 2; i++) {
      const a = game.clockAnim * 8 + i * Math.PI;
      ctx.beginPath(); ctx.arc(Math.cos(a) * 5, Math.sin(a) * 2.5, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // Étiquette nom + badge carton jaune éventuel
  ctx.save();
  ctx.font = '700 8px sans-serif'; ctx.textAlign = 'center';
  const tw = ctx.measureText(p.name).width;
  const hasYC = Boolean(p.yellowCard && !p.sentOff);
  const badgeExtra = hasYC ? 7 : 0;
  const boxW = tw + 5 + badgeExtra;
  ctx.fillStyle = 'rgba(12, 20, 14, 0.68)';
  ctx.beginPath();
  ctx.roundRect(sx - boxW / 2, sy + 11.4, boxW, 9.4, 2.5);
  ctx.fill();
  ctx.fillStyle = (p.callRunTimer > 0 || p.oneTwoTarget) ? '#fde047' : '#f8f6ef';
  ctx.fillText(p.name, sx - badgeExtra * 0.45, sy + 18.4);
  if (hasYC) {
    const cxCard = sx + boxW / 2 - 5.2;
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 0.7;
    ctx.fillRect(cxCard, sy + 13.0, 3.8, 5.8);
    ctx.strokeRect(cxCard, sy + 13.0, 3.8, 5.8);
  }
  ctx.restore();
}

function drawFootball(x, y, z) {
  const shadow = toScreen(x, y, 0);
  const ballPos = toScreen(x, y, z);
  const shadowScale = clamp(1 - z * 0.022, 0.42, 1);

  ctx.save();
  if ((game.ball.mode === 'LOB' || game.ball.isSecondBall) && z > 0.35) {
    const landX = game.ball.isSecondBall ? game.ball.dropX : game.ball.targetX;
    const landY = game.ball.isSecondBall ? game.ball.dropY : game.ball.targetY;
    const t = game.ball.isSecondBall
      ? clamp(game.ball.looseTimer / 0.40, 0, 1)
      : clamp(game.ball.flightTime / Math.max(0.01, game.ball.flightDur), 0, 1);
    const land = toScreen(landX, landY, 0);
    const ringR = 5 + (1 - t) * 14;
    ctx.strokeStyle = game.ball.isSecondBall
      ? `rgba(250, 204, 21, ${0.3 + t * 0.5})`
      : `rgba(125, 211, 252, ${0.3 + t * 0.55})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(land.sx, land.sy + 3, ringR, ringR * 0.55, 0, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(shadow.sx, shadow.sy + 2); ctx.lineTo(ballPos.sx, ballPos.sy); ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = 'rgba(8, 20, 10, 0.48)';
  ctx.beginPath(); ctx.ellipse(shadow.sx, shadow.sy + 4.5, 7.2 * shadowScale, 3.6 * shadowScale, 0, 0, Math.PI * 2); ctx.fill();

  const r = 5.6 + z * 0.34;
  ctx.translate(ballPos.sx, ballPos.sy);

  // Halo léger sur frappe lourde
  if (game.ball.mode === 'SHOT' && (game.ball.shotPower || 0) > 0.76) {
    ctx.fillStyle = 'rgba(251, 146, 60, 0.26)';
    ctx.beginPath(); ctx.arc(0, 0, r + 2.8, 0, Math.PI * 2); ctx.fill();
  }

  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = '#fcfbf7'; ctx.fill();
  ctx.strokeStyle = '#18181b'; ctx.lineWidth = 1.6; ctx.stroke();

  ctx.rotate(game.ball.spin);
  ctx.fillStyle = '#18181b';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72, r * 0.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export function render() {
  if (!ctx) return;
  const f = getFieldRect();
  ctx.clearRect(0, 0, f.w, f.h);

  ctx.save();
  if (game.camShake > 0) {
    const amp = game.camShake * 7;
    ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
  }

  ctx.fillStyle = '#1b4721';
  ctx.fillRect(-10, -10, f.w + 20, f.h + 20);

  ctx.save();
  ctx.beginPath();
  ctx.rect(f.fx - 14, f.fy - 28, f.fw + 28, f.fh + 56);
  ctx.clip();

  const s = game.camScale || Math.min(f.fw / (HALF_W * 2), f.fh / (HALF_L * 2));
  const fieldTL = toScreen(HALF_L, -HALF_W), fieldBR = toScreen(-HALF_L, HALF_W);
  const fLeft = fieldTL.sx, fTop = fieldTL.sy;
  const fWidth = fieldBR.sx - fieldTL.sx, fHeight = fieldBR.sy - fieldTL.sy;

  const boardTop = Math.max(fTop + 20, f.fy + 8);
  const boardBot = Math.min(fTop + fHeight - 20, f.fy + f.fh - 8);
  const boardH = Math.max(0, boardBot - boardTop);
  if (boardH > 20) {
    ctx.fillStyle = '#16202a';
    ctx.fillRect(fLeft - 12, boardTop, 9, boardH);
    ctx.fillRect(fLeft + fWidth + 3, boardTop, 9, boardH);
    const boardColors = ['#b91c1c', '#1d4ed8', '#ca8a04', '#f3f4f6'];
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = boardColors[i % boardColors.length];
      const by = boardTop + 4 + i * ((boardH - 8) / 8);
      ctx.fillRect(fLeft - 11, by, 7, ((boardH - 8) / 8) - 4);
      ctx.fillRect(fLeft + fWidth + 4, by, 7, ((boardH - 8) / 8) - 4);
    }
  }

  const stripeWorld = (HALF_L * 2) / 12;
  for (let i = 0; i < 12; i++) {
    const sTop = toScreen(HALF_L - i * stripeWorld, 0).sy;
    const sBot = toScreen(HALF_L - (i + 1) * stripeWorld, 0).sy;
    ctx.fillStyle = i % 2 === 0 ? '#2f843a' : '#277330';
    ctx.fillRect(fLeft, sTop, fWidth, sBot - sTop + 1);
  }
  if (turfPattern) {
    ctx.fillStyle = turfPattern;
    ctx.fillRect(fLeft, fTop, fWidth, fHeight);
  }

  // Usure légère de la pelouse devant les deux cages
  const wearTop = toScreen(HALF_L - 2.6, 0), wearBot = toScreen(-HALF_L + 2.6, 0);
  ctx.fillStyle = 'rgba(138, 114, 68, 0.13)';
  ctx.beginPath(); ctx.ellipse(wearTop.sx, wearTop.sy, 5.8 * s, 2.3 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(wearBot.sx, wearBot.sy, 5.8 * s, 2.3 * s, 0, 0, Math.PI * 2); ctx.fill();

  const rCircle = 9.15 * s;
  const rCorner = 2.0 * s;

  ctx.strokeStyle = 'rgba(252, 250, 240, 0.88)'; ctx.lineWidth = 2;
  ctx.strokeRect(fLeft, fTop, fWidth, fHeight);

  const mid = toScreen(0, 0);
  ctx.beginPath(); ctx.moveTo(fLeft, mid.sy); ctx.lineTo(fLeft + fWidth, mid.sy); ctx.stroke();
  ctx.beginPath(); ctx.arc(mid.sx, mid.sy, rCircle, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#fcfaf0'; ctx.beginPath(); ctx.arc(mid.sx, mid.sy, 2.5, 0, Math.PI * 2); ctx.fill();

  const pTopL = toScreen(HALF_L, -18), pTopR = toScreen(HALF_L - 16.5, 18);
  ctx.strokeRect(pTopL.sx, pTopL.sy, pTopR.sx - pTopL.sx, pTopR.sy - pTopL.sy);
  const sTopL = toScreen(HALF_L, -9), sTopR = toScreen(HALF_L - 5.5, 9);
  ctx.strokeRect(sTopL.sx, sTopL.sy, sTopR.sx - sTopL.sx, sTopR.sy - sTopL.sy);
  const penTop = toScreen(HALF_L - 11, 0);
  ctx.beginPath(); ctx.arc(penTop.sx, penTop.sy, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(penTop.sx, penTop.sy, rCircle, 0.21 * Math.PI, 0.79 * Math.PI); ctx.stroke();

  const pBotL = toScreen(-HALF_L + 16.5, -18), pBotR = toScreen(-HALF_L, 18);
  ctx.strokeRect(pBotL.sx, pBotL.sy, pBotR.sx - pBotL.sx, pBotR.sy - pBotL.sy);
  const sBotL = toScreen(-HALF_L + 5.5, -9), sBotR = toScreen(-HALF_L, 9);
  ctx.strokeRect(sBotL.sx, sBotL.sy, sBotR.sx - sBotL.sx, sBotR.sy - sBotL.sy);
  const penBot = toScreen(-HALF_L + 11, 0);
  ctx.beginPath(); ctx.arc(penBot.sx, penBot.sy, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(penBot.sx, penBot.sy, rCircle, 1.21 * Math.PI, 1.79 * Math.PI); ctx.stroke();

  ctx.beginPath(); ctx.arc(fLeft, fTop, rCorner, 0, Math.PI * 0.5); ctx.stroke();
  ctx.beginPath(); ctx.arc(fLeft + fWidth, fTop, rCorner, Math.PI * 0.5, Math.PI); ctx.stroke();
  ctx.beginPath(); ctx.arc(fLeft, fTop + fHeight, rCorner, -Math.PI * 0.5, 0); ctx.stroke();
  ctx.beginPath(); ctx.arc(fLeft + fWidth, fTop + fHeight, rCorner, Math.PI, Math.PI * 1.5); ctx.stroke();
  if (game.state === 'WAVE_ATTACK') {
    const offX = computeOffsideLineX(), oL = toScreen(offX, -HALF_W), oR = toScreen(offX, HALF_W);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.28)'; ctx.lineWidth = 1.4; ctx.setLineDash([4, 6]);
    ctx.beginPath(); ctx.moveTo(oL.sx, oL.sy); ctx.lineTo(oR.sx, oR.sy); ctx.stroke();
    ctx.setLineDash([]);
  }

  drawGoalCage(true);
  drawGoalCage(false);
  drawCornerFlags(fLeft, fTop, fWidth, fHeight);

  // Ondes d'impact au sol (tirs, dribbles, réceptions de lob, buts)
  if (game.impactRings?.length) {
    ctx.save();
    game.impactRings.forEach((rg) => {
      const prog = 1 - clamp(rg.life / Math.max(0.01, rg.maxLife), 0, 1);
      const curR = 4 + prog * rg.maxR;
      const sp = toScreen(rg.x, rg.y);
      ctx.globalAlpha = (1 - prog) * 0.85;
      ctx.strokeStyle = rg.color;
      ctx.lineWidth = 2.2 - prog * 1.1;
      ctx.beginPath();
      ctx.ellipse(sp.sx, sp.sy + 3.5, curR, curR * 0.52, 0, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.restore();
  }

  game.particles.forEach((pt) => {
    const sp = toScreen(pt.x, pt.y);
    ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(sp.sx, sp.sy, 1.7, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;

  const { homeKit, awayKit } = resolveMatchKits(game.homeTeamId, game.awayTeamId);
  const drawList = [
    ...game.away.filter((p) => !p.hidden).map((p) => ({ p, kit: awayKit, isHome: false })),
    ...game.home.filter((p) => !p.hidden).map((p) => ({ p, kit: homeKit, isHome: true })),
  ].sort((a, b) => {
    const af = a.p.fallTimer > 0 ? 1 : 0;
    const bf = b.p.fallTimer > 0 ? 1 : 0;
    if (af !== bf) return bf - af;
    return b.p.x - a.p.x;
  });
  drawList.forEach(({ p, kit, isHome }) => {
    drawPlayerFigure(p, kit, isHome, isHome && p.id === game.ball.ownerId, isHome && p.id === game.selectedMateId);
  });

  // Traînée du ballon profilée en comète (épaisseur et opacité progressives)
  if (game.ball.trail.length > 1) {
    const n = game.ball.trail.length;
    const isHeavyShot = game.ball.mode === 'SHOT' && (game.ball.shotPower || 0) > 0.76;
    const rgb = game.ball.mode === 'LOB'
      ? '125, 211, 252'
      : (isHeavyShot ? '251, 146, 60' : (game.ball.mode === 'THROUGH' ? '52, 211, 153' : '253, 224, 71'));
    const maxW = game.ball.mode === 'LOB' ? 3.2 : (isHeavyShot ? 3.8 : 2.8);
    ctx.save();
    ctx.lineCap = 'round';
    for (let idx = 1; idx < n; idx++) {
      const frac = idx / (n - 1);
      const pPrev = toScreen(game.ball.trail[idx - 1].x, game.ball.trail[idx - 1].y, game.ball.trail[idx - 1].z);
      const pCur = toScreen(game.ball.trail[idx].x, game.ball.trail[idx].y, game.ball.trail[idx].z);
      ctx.strokeStyle = `rgba(${rgb}, ${(0.10 + frac * 0.75).toFixed(2)})`;
      ctx.lineWidth = 0.7 + frac * maxW;
      ctx.beginPath();
      ctx.moveTo(pPrev.sx, pPrev.sy);
      ctx.lineTo(pCur.sx, pCur.sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);
  if (game.pendingPass) {
    const target = game.home.find((m) => !m.hidden && m.id === game.pendingPass.mateId);
    if (target) {
      const tp = toScreen(target.x, target.y);
      const pulse = 1 + Math.sin(game.clockAnim * 20) * 0.14;
      ctx.save();
      ctx.strokeStyle = '#7dd3fc'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.ellipse(tp.sx, tp.sy + 4, 15 * pulse, 7.2 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  // Aperçu visuel d'une passe en profondeur volontaire (glissement depuis le coéquipier)
  if (owner && game.throughPreview) {
    const tpv = game.throughPreview;
    const mate = game.home.find((m) => !m.hidden && m.id === tpv.mateId);
    if (mate) {
      const pOwner = toScreen(owner.x, owner.y);
      const pMate = toScreen(mate.x, mate.y);
      const pDest = toScreen(tpv.targetX, tpv.targetY);
      const pulse = 1 + Math.sin(game.clockAnim * 14) * 0.12;
      ctx.save();
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.38)';
      ctx.lineWidth = 1.6; ctx.setLineDash([4, 5]);
      ctx.beginPath(); ctx.moveTo(pOwner.sx, pOwner.sy); ctx.lineTo(pDest.sx, pDest.sy); ctx.stroke();

      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.4; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(pMate.sx, pMate.sy + 2); ctx.lineTo(pDest.sx, pDest.sy + 2); ctx.stroke();
      ctx.setLineDash([]);

      const ang = Math.atan2(pDest.sy - pMate.sy, pDest.sx - pMate.sx);
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.moveTo(pDest.sx, pDest.sy + 2);
      ctx.lineTo(pDest.sx - 6.5 * Math.cos(ang - 0.52), pDest.sy + 2 - 6.5 * Math.sin(ang - 0.52));
      ctx.lineTo(pDest.sx - 6.5 * Math.cos(ang + 0.52), pDest.sy + 2 - 6.5 * Math.sin(ang + 0.52));
      ctx.closePath(); ctx.fill();

      ctx.strokeStyle = '#6ee7b7'; ctx.lineWidth = 2.0;
      ctx.beginPath(); ctx.ellipse(pDest.sx, pDest.sy + 3, 11 * pulse, 5.6 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  // Aperçu de tir enrichi (flèche de puissance + ligne de mire vers le but)
  if (owner && game.shotPreview && !game.slingshot) {
    const sp = game.shotPreview;
    const p0 = toScreen(owner.x, owner.y);
    const goalTarget = toScreen(HALF_L, typeof sp.aimY === 'number' ? sp.aimY : 0);
    const goalSy = goalTarget.sy;
    const ang = Math.atan2(sp.dy, sp.dx);
    const maxLen = Math.min(22 + sp.power * 28, Math.max(14, Math.hypot(goalTarget.sx - p0.sx, goalSy - p0.sy) - 8));
    const ex = p0.sx + Math.cos(ang) * maxLen;
    const ey = Math.max(goalSy + 8, p0.sy + Math.sin(ang) * maxLen);
    const col = sp.power > 0.8 ? '#f87171' : (sp.power > 0.55 ? '#facc15' : '#86efac');
    ctx.save();
    // Ligne de mire pointillée vers la cible sur la ligne de but
    ctx.strokeStyle = sp.power > 0.8 ? 'rgba(248, 113, 113, 0.36)' : 'rgba(250, 204, 21, 0.34)';
    ctx.lineWidth = 1.5; ctx.setLineDash([4, 5]);
    ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(goalTarget.sx, goalTarget.sy); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(goalTarget.sx, goalTarget.sy, 3.0, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = col; ctx.lineWidth = 3.1;
    ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(ex, ey); ctx.stroke();
    const head = 7.5;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - head * Math.cos(ang - 0.5), ey - head * Math.sin(ang - 0.5));
    ctx.lineTo(ex - head * Math.cos(ang + 0.5), ey - head * Math.sin(ang + 0.5));
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  drawFootball(game.ball.x, game.ball.y, game.ball.z);
  ctx.restore();

  if (game.state === 'WAVE_ATTACK' && !game.tuto.active) {
    ctx.save();
    for (const p of game.home) {
      if (p.hidden || p.role === 'GK' || p.id === game.ball.ownerId) continue;
      const sp = toScreen(p.x, p.y);
      if (sp.sx >= f.fx + 10 && sp.sx <= f.fx + f.fw - 10) continue;
      const onLeft = sp.sx < f.fx + 10;
      const ix = onLeft ? f.fx + 12 : f.fx + f.fw - 12;
      const iy = clamp(sp.sy, f.fy + 22, f.fy + f.fh - 22);
      ctx.fillStyle = homeKit.shirt;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(onLeft ? ix - 7 : ix + 7, iy);
      ctx.lineTo(onLeft ? ix + 5 : ix - 5, iy - 6.5);
      ctx.lineTo(onLeft ? ix + 5 : ix - 5, iy + 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(p.num), ix, iy + 13);
    }
    ctx.restore();
  }

  if (!game.tuto.active && !game.paused && (game.waveWaiting || (game.kickOffWaiting && game.setPieceType === 'KICKOFF'))) {
    const label = game.waveWaiting ? 'TOUCHE POUR LANCER L\'ACTION' : 'ENGAGEMENT · TOUCHE POUR JOUER';
    ctx.save();
    ctx.globalAlpha = 0.72 + Math.sin(game.clockAnim * 4) * 0.22;
    ctx.font = '800 11px sans-serif';
    const bw = ctx.measureText(label).width + 24;
    const bx = (f.w - bw) / 2, by = f.h - 54;
    ctx.fillStyle = 'rgba(10, 22, 15, 0.82)';
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 24, 12);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.textAlign = 'center';
    ctx.fillText(label, f.w / 2, by + 15.5);
    ctx.restore();
  }

  if (game.weather === 'RAIN' || game.weather === 'STORM' || game.weather === 'SNOW') {
    ctx.save();
    const isSnow = game.weather === 'SNOW';
    const count = game.weather === 'STORM' ? game.rainDrops.length : Math.floor(game.rainDrops.length * 0.65);
    ctx.strokeStyle = game.weather === 'STORM' ? 'rgba(200,225,255,0.42)' : 'rgba(210,232,255,0.32)';
    ctx.fillStyle = 'rgba(245,250,255,0.72)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < count; i++) {
      const d = game.rainDrops[i];
      const rx = ((d.x + game.clockAnim * (isSnow ? 0.03 : 0.14) * d.spd) % 1) * f.w;
      const ry = ((d.y + game.clockAnim * (isSnow ? 0.09 : 0.85) * d.spd) % 1) * f.h;
      if (isSnow) {
        ctx.beginPath();
        ctx.arc(rx, ry, 1.4 + (i % 2) * 0.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 3, ry + 11);
        ctx.stroke();
      }
    }
    ctx.restore();
  } else if (game.weather === 'FOG') {
    ctx.fillStyle = 'rgba(218, 228, 224, 0.20)';
    ctx.fillRect(0, 0, f.w, f.h);
  }

  // Éclairage projecteurs aux coins & léger vignettage "stade"
  if (ctx.createRadialGradient) {
    const beamAlpha = (game.weather === 'RAIN' || game.weather === 'STORM' || game.weather === 'FOG') ? 0.11 : 0.055;
    const beamR = Math.max(f.w, f.h) * 0.42;
    for (const [lx, ly] of [[0, 0], [f.w, 0]]) {
      const gLight = ctx.createRadialGradient(lx, ly, 4, lx, ly, beamR);
      gLight.addColorStop(0, `rgba(255, 250, 224, ${beamAlpha})`);
      gLight.addColorStop(1, 'rgba(255, 250, 224, 0)');
      ctx.fillStyle = gLight;
      ctx.fillRect(0, 0, f.w, f.h);
    }
    const vig = ctx.createRadialGradient(f.w * 0.5, f.h * 0.48, Math.min(f.w, f.h) * 0.34, f.w * 0.5, f.h * 0.5, Math.max(f.w, f.h) * 0.78);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, 'rgba(4, 14, 7, 0.24)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, f.w, f.h);
  }

  ctx.restore();

  document.getElementById('clockText').textContent = `${getMinute()}'`;
  document.getElementById('scoreText').textContent = `${game.score.home} - ${game.score.away}`;
  const stateLabel = {
    HOME: 'ACCUEIL', PRE_MATCH: 'AVANT-MATCH',
    SET_PIECE: game.setPieceType === 'PENALTY' ? 'PÉNALTY' : (game.setPieceType === 'FREE_KICK' ? 'COUP FRANC' : (game.setPieceType === 'CORNER' ? 'CORNER' : 'ENGAGEMENT')),
    WAVE_ATTACK: game.waveWaiting ? 'PRÊT' : 'ATTAQUE', SIM_DEFENSE: 'DÉFENSE', HALF_TIME: 'MI-TEMPS',
    FULL_TIME: 'TERMINÉ', TUTORIAL: 'TUTORIEL',
  };
  document.getElementById('stateBadge').textContent = stateLabel[game.state] || game.state;
  document.getElementById('halfBadge').textContent = `MT${game.half}`;
}
