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
  const depthPx = Math.max(14, Math.min(34, (game.camScale || 6) * 3.1));
  const netTop = isTop ? pL.sy - depthPx : pL.sy;
  const shakeVal = isTop ? game.netShake : game.botNetShake;
  const shake = (Math.random() - 0.5) * shakeVal * 8;

  ctx.save();
  ctx.fillStyle = 'rgba(245, 245, 240, 0.16)';
  ctx.fillRect(pL.sx, netTop + shake, pR.sx - pL.sx, depthPx);
  ctx.strokeStyle = 'rgba(255, 255, 250, 0.52)'; ctx.lineWidth = 0.9;
  for (let i = 0; i <= 10; i++) {
    const gx = pL.sx + ((pR.sx - pL.sx) * i) / 10;
    ctx.beginPath(); ctx.moveTo(gx, netTop + shake); ctx.lineTo(gx, isTop ? pL.sy : pL.sy + depthPx + shake); ctx.stroke();
  }
  for (let r = 0; r <= 4; r++) {
    const gy = netTop + (depthPx * r) / 4 + shake;
    ctx.beginPath(); ctx.moveTo(pL.sx, gy); ctx.lineTo(pR.sx, gy); ctx.stroke();
  }
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(pL.sx, pL.sy); ctx.lineTo(pR.sx, pR.sy); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(pL.sx, pL.sy + (isTop ? 2 : -2)); ctx.lineTo(pR.sx, pR.sy + (isTop ? 2 : -2)); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(pL.sx, pL.sy, 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(pR.sx, pR.sy, 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawPlayerFigure(p, kit, isHome, isOwner, isSel) {
  const { sx, sy } = toScreen(p.x, p.y);
  const fView = getFieldRect();
  if (sx < fView.fx - 30 || sx > fView.fx + fView.fw + 30 || sy < fView.fy - 30 || sy > fView.fy + fView.fh + 30) return;
  const fallenNow = p.fallTimer > 0;
  const moveRatio = clamp(p.speed / 10, 0, 1.35);
  const isIdle = fallenNow || moveRatio < 0.08 || (isOwner && p.stopped && !p.sprintHeld);
  const swing = isIdle ? 0 : Math.sin(p.stride) * (3.2 + moveRatio * 2.0);
  const bob = fallenNow ? 3.5 : (isIdle
    ? Math.sin(game.clockAnim * 3.2 + p.idlePhase) * 0.55
    : -Math.abs(Math.sin(p.stride)) * (1.4 + moveRatio * 1.15));
  const lean = isIdle ? 0 : clamp((p.vy / 18) * 0.16, -0.18, 0.18);
  const kickLunge = p.kickTimer > 0 ? Math.sin((p.kickTimer / 0.3) * Math.PI) * 7.5 : 0;
  const divingNow = p.role === 'GK' && p.diveTimer > 0 && p.diveDelay <= 0;
  const tacklingNow = p.tackleTimer > 0;

  ctx.save();
  ctx.translate(sx, sy);
  const figScale = clamp((game.camScale || 6.5) / 7.0, 0.80, 1.04);
  ctx.scale(figScale, figScale);

  ctx.fillStyle = 'rgba(8, 22, 10, 0.42)';
  ctx.beginPath(); ctx.ellipse(0, 7.6, (divingNow || fallenNow) ? 16 : (tacklingNow ? 13.5 : 9.5), fallenNow ? 4.8 : 4.0, 0, 0, Math.PI * 2); ctx.fill();

  if (p.oneTwoTarget) {
    const pulse = 1 + Math.sin(game.clockAnim * 10) * 0.12;
    ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(0, 4, 15 * pulse, 7.2 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (isSel) {
    ctx.strokeStyle = '#93c5fd'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.ellipse(0, 4, 14, 6.5, 0, 0, Math.PI * 2); ctx.stroke();
  }
  if (isOwner) {
    ctx.strokeStyle = p.sprintHeld ? '#60a5fa' : (p.stopped ? '#f87171' : '#facc15');
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(0, 4, 12.5, 5.8, 0, 0, Math.PI * 2); ctx.stroke();
  }
  if (p.trait?.id === 'MAESTRO' || p.trait?.id === 'ROCKET') {
    ctx.strokeStyle = p.trait.id === 'MAESTRO'
      ? (p.trait.tier === 'GOLD' ? 'rgba(250, 204, 21, 0.72)' : 'rgba(125, 211, 252, 0.6)')
      : 'rgba(96, 165, 250, 0.58)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(0, 4, 16, 7.6, 0, 0, Math.PI * 2); ctx.stroke();
  }

  ctx.translate(0, bob);
  if (fallenNow) ctx.rotate((p.fallDir || 1) * 1.48);
  else if (tacklingNow) ctx.rotate((p.tackleDirY >= 0 ? 1 : -1) * 0.92);
  else if (divingNow) ctx.rotate(p.diveDir * 1.05);
  else ctx.rotate(lean);

  if (p.callRunTimer > 0 && !fallenNow) {
    const arrowBob = Math.sin(game.clockAnim * 9) * 2;
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(0, -23 + arrowBob); ctx.lineTo(-4.8, -16 + arrowBob); ctx.lineTo(4.8, -16 + arrowBob);
    ctx.closePath(); ctx.fill();
  }

  if (divingNow) {
    ctx.strokeStyle = isHome ? '#f59e0b' : '#22c55e'; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(p.diveDir * 6, -4); ctx.lineTo(p.diveDir * 21, -5); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(p.diveDir * 22, -5, 3.2, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.strokeStyle = p.skin; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8.2, -4.5); ctx.lineTo(-9.5, 0.5 + swing * 0.45);
    ctx.moveTo(8.2, -4.5); ctx.lineTo(9.5, 0.5 - swing * 0.45);
    ctx.stroke();
  }

  ctx.strokeStyle = p.role === 'GK' ? '#1f2937' : kit.socks;
  ctx.lineWidth = 3.2; ctx.lineCap = 'round';
  ctx.beginPath();
  if (tacklingNow || fallenNow) {
    ctx.moveTo(-2, 3); ctx.lineTo(-10, 8.5);
    ctx.moveTo(2, 3); ctx.lineTo(11, 10);
  } else {
    ctx.moveTo(-3.2, 2.5); ctx.lineTo(-3.2 - swing * 0.42, 9.6 - Math.max(0, swing * 0.25));
    ctx.moveTo(3.2, 2.5); ctx.lineTo(3.2 + swing * 0.42 + kickLunge * 0.55, 9.6 - Math.max(0, -swing * 0.25) - kickLunge * 0.45);
  }
  ctx.stroke();

  if (!tacklingNow && !divingNow && !fallenNow) {
    ctx.fillStyle = '#111827';
    ctx.beginPath(); ctx.arc(-3.2 - swing * 0.42, 9.8 - Math.max(0, swing * 0.25), 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(3.2 + swing * 0.42 + kickLunge * 0.55, 9.8 - Math.max(0, -swing * 0.25) - kickLunge * 0.45, 1.9, 0, Math.PI * 2); ctx.fill();
  }

  ctx.fillStyle = p.role === 'GK' ? '#1f2937' : kit.shorts;
  ctx.fillRect(-6.5, 1.4, 13, 3.8);

  const shirtColor = p.role === 'GK' ? (isHome ? '#f59e0b' : '#22c55e') : kit.shirt;
  ctx.fillStyle = shirtColor;
  ctx.strokeStyle = 'rgba(0,0,0,0.48)'; ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(divingNow ? -14 : -8.5, -8.2, divingNow ? 28 : 17, 11, 4);
  ctx.fill(); ctx.stroke();

  if (p.role !== 'GK' && !divingNow) {
    ctx.fillStyle = kit.trim;
    ctx.fillRect(-8, -8, 16, 2.3);
  }

  const headX = divingNow ? p.diveDir * 13 : 0;
  ctx.fillStyle = p.skin;
  ctx.beginPath(); ctx.arc(headX, -11.5, 4.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = p.hair;
  ctx.beginPath(); ctx.arc(headX, -12.6, 4.2, Math.PI, Math.PI * 2); ctx.fill();

  ctx.fillStyle = p.role === 'GK' ? '#ffffff' : kit.num;
  ctx.font = '900 7.5px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(String(p.num), 0, 0.2);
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

  ctx.save();
  ctx.font = '700 8px sans-serif'; ctx.textAlign = 'center';
  const tw = ctx.measureText(p.name).width;
  ctx.fillStyle = 'rgba(12, 20, 14, 0.65)';
  ctx.fillRect(sx - tw / 2 - 2.5, sy + 11.4, tw + 5, 9.2);
  ctx.fillStyle = (p.callRunTimer > 0 || p.oneTwoTarget) ? '#fde047' : '#f8f6ef';
  ctx.fillText(p.name, sx, sy + 18.4);
  ctx.restore();
}

function drawFootball(x, y, z) {
  const shadow = toScreen(x, y, 0);
  const ballPos = toScreen(x, y, z);
  const shadowScale = clamp(1 - z * 0.022, 0.42, 1);

  ctx.save();
  if (game.ball.mode === 'LOB' && z > 0.4) {
    const t = clamp(game.ball.flightTime / Math.max(0.01, game.ball.flightDur), 0, 1);
    const land = toScreen(game.ball.targetX, game.ball.targetY, 0);
    const ringR = 5 + (1 - t) * 14;
    ctx.strokeStyle = `rgba(125, 211, 252, ${0.3 + t * 0.55})`;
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

  ctx.fillStyle = '#1e5025';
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
    ctx.fillStyle = i % 2 === 0 ? '#2f8239' : '#287231';
    ctx.fillRect(fLeft, sTop, fWidth, sBot - sTop + 1);
  }
  if (turfPattern) {
    ctx.fillStyle = turfPattern;
    ctx.fillRect(fLeft, fTop, fWidth, fHeight);
  }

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

  game.particles.forEach((pt) => {
    const sp = toScreen(pt.x, pt.y);
    ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.fillRect(sp.sx - 1.5, sp.sy - 1.5, 3, 3);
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

  if (game.ball.trail.length > 1) {
    ctx.strokeStyle = game.ball.mode === 'LOB' ? 'rgba(125, 211, 252, 0.88)' : 'rgba(253, 224, 71, 0.72)';
    ctx.lineWidth = game.ball.mode === 'LOB' ? 2.8 : 2.2;
    ctx.beginPath();
    game.ball.trail.forEach((pt, idx) => {
      const sp = toScreen(pt.x, pt.y, pt.z);
      if (idx === 0) ctx.moveTo(sp.sx, sp.sy); else ctx.lineTo(sp.sx, sp.sy);
    });
    ctx.stroke();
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

  if (owner && game.shotPreview && !game.slingshot) {
    const sp = game.shotPreview;
    const p0 = toScreen(owner.x, owner.y);
    const goalSy = toScreen(HALF_L, 0).sy;
    const ang = Math.atan2(sp.dy, sp.dx);
    const maxLen = Math.min(20 + sp.power * 26, Math.max(12, p0.sy - (goalSy + 18)));
    const ex = p0.sx + Math.cos(ang) * maxLen;
    const ey = Math.max(goalSy + 18, p0.sy + Math.sin(ang) * maxLen);
    const col = sp.power > 0.8 ? '#f87171' : (sp.power > 0.55 ? '#facc15' : '#86efac');
    ctx.save();
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(p0.sx, p0.sy); ctx.lineTo(ex, ey); ctx.stroke();
    const head = 7;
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

  ctx.restore();

  document.getElementById('clockText').textContent = `${getMinute()}'`;
  document.getElementById('scoreText').textContent = `${game.score.home} - ${game.score.away}`;
  const stateLabel = {
    HOME: 'ACCUEIL', PRE_MATCH: 'AVANT-MATCH',
    SET_PIECE: game.setPieceType === 'PENALTY' ? 'PÉNALTY' : (game.setPieceType === 'FREE_KICK' ? 'COUP FRANC' : 'ENGAGEMENT'),
    WAVE_ATTACK: game.waveWaiting ? 'PRÊT' : 'ATTAQUE', SIM_DEFENSE: 'DÉFENSE', HALF_TIME: 'MI-TEMPS',
    FULL_TIME: 'TERMINÉ', TUTORIAL: 'TUTORIEL',
  };
  document.getElementById('stateBadge').textContent = stateLabel[game.state] || game.state;
  document.getElementById('halfBadge').textContent = `MT${game.half}`;
}
