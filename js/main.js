import {
  saveSettings,
  loadCareerSlot,
  exportCareerJson,
  importCareerJson,
} from './storage.js';
import { initPWA } from './pwa.js';
import { initCareerUI, openCareerScreen, returnToCareerFromMatch } from './career/ui.js';
import { PITCH_LAYOUTS } from './career/ui/squad.js';
import { recordCareerMatchResult } from './career/state.js';
import { WEATHER_TYPES, COUNTRIES, COUNTRY_ORDER } from './data/countries.js';
import { sfx } from './match/audio.js';
import {
  HALF_L,
  HALF_W,
  GOAL_HALF_W,
  TUTO_STEPS,
  FORMATIONS,
  STRATEGIES,
  PRESET_TEAMS,
  CLUB_LIST,
  clamp,
  getTeamById,
  getTeamAvgOvr,
  buildSquadFromPreset,
  buildCareerSquad,
  createEmptyMatchStats,
} from './match/data.js';
import {
  settings,
  game,
  getTeamSize,
  applyActiveTeamSize,
  getTeamMeta,
  resolveMatchKits,
  rollPlayedMatchEvents,
  spawnParticles,
  syncHudControls,
  updateCamera,
  toScreen,
  toCanon,
  showBanner,
  showCoachTip,
} from './match/state.js';
import { initRenderer, render } from './match/renderer.js';
import {
  bindGameplayHooks,
  startWave,
  doDirectPass,
  computeShotAimY,
  doShotFromSwipe,
  doDribble,
  startPitchShootout,
  handleShootoutSaveInput,
  step,
} from './match/gameplay.js';

initPWA({
  bannerEl: document.getElementById('installBanner'),
  textEl: document.getElementById('installText'),
  installBtn: document.getElementById('installBtn'),
  closeBtn: document.getElementById('installCloseBtn'),
});

const canvas = document.getElementById('pitch');
const stageWrap = document.getElementById('stageWrap');
initRenderer(canvas, stageWrap);

let pendingImportSlot = 1;
let tacticsReturnTo = 'PAUSE'; // PAUSE | HALF_TIME

/* =========================================================================
   WIDGET MATCH (CHANGEMENTS RAPIDES 60e)
   ========================================================================= */
function ensureMatchFloatingWidgets() {
  if (!stageWrap) return;

  if (!document.getElementById('quickSubBar')) {
    const bar = document.createElement('div');
    bar.id = 'quickSubBar';
    bar.style.cssText = 'position:absolute;left:10px;right:10px;bottom:12px;z-index:9;display:none;flex-direction:column;gap:6px;background:rgba(14,22,29,0.95);border:2px solid #eab308;border-radius:10px;padding:9px 10px;box-shadow:0 6px 18px rgba(0,0,0,0.55);';
    bar.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;font-weight:900;color:#fde047;">
        <span id="qSubTitle">🔄 60' · CHANGEMENTS RAPIDES</span>
        <button id="qSubCloseBtn" style="flex:0 0 auto;padding:2px 7px;font-size:10px;background:transparent;border:1px solid rgba(255,255,255,0.25);">✕</button>
      </div>
      <div class="row" style="gap:6px;">
        <button id="qSubAttBtn" class="primary" style="padding:8px 6px;font-size:11px;">⚡ Offensif</button>
        <button id="qSubDefBtn" style="padding:8px 6px;font-size:11px;background:#1e3a5f;border-color:#60a5fa;">🛡️ Défensif</button>
      </div>
    `;
    stageWrap.appendChild(bar);
    bar.querySelector('#qSubCloseBtn').onclick = () => { bar.style.display = 'none'; };
    bar.querySelector('#qSubAttBtn').onclick = () => { applyQuickAutoSubs('ATT'); bar.style.display = 'none'; };
    bar.querySelector('#qSubDefBtn').onclick = () => { applyQuickAutoSubs('DEF'); bar.style.display = 'none'; };
  }
}

function hideMatchFloatingWidgets() {
  const qb = document.getElementById('quickSubBar');
  if (qb) qb.style.display = 'none';
}

function showQuickSubPrompt(titleText = "🔄 60' · CHANGEMENTS RAPIDES") {
  ensureMatchFloatingWidgets();
  const qb = document.getElementById('quickSubBar');
  const titleEl = document.getElementById('qSubTitle');
  if (titleEl) titleEl.textContent = titleText;
  if (qb) qb.style.display = 'flex';
}

function getSlotGroup(role) {
  if (['DC', 'DG', 'DD'].includes(role)) return 'DEF';
  if (['MDC', 'MC', 'MOC', 'MG', 'MD'].includes(role)) return 'MID';
  if (['BU', 'AG', 'AD'].includes(role)) return 'ATT';
  return 'MID';
}
function isFullbackRole(role) { return role === 'DG' || role === 'DD'; }
function isWingerSlot(role) { return ['AG', 'AD', 'MG', 'MD'].includes(role); }
function isAttRole(role) { return ['BU', 'AG', 'AD', 'MOC', 'MG', 'MD'].includes(role); }
function isDefRole(role) { return ['DC', 'DG', 'DD', 'MDC'].includes(role); }

function getSlotLabelForIndex(idx, player) {
  const layout = PITCH_LAYOUTS[game.homeFormation] || PITCH_LAYOUTS['433'];
  return (layout[idx] && layout[idx][0]) || player.role || 'MC';
}

function getBenchDefenseRating(b) {
  return b.stats?.defense ?? b.stats?.defending ?? b.ovr ?? 70;
}
function getBenchOffenseRating(b) {
  return b.stats?.offense ?? b.stats?.shooting ?? b.ovr ?? 70;
}

function applyQuickAutoSubs(mode) {
  const pitch = game.homeSquad.pitch;
  const bench = game.homeSquad.bench;
  if (!bench.length) return;

  const maxSubs = game.maxSubs || 3;
  const remainingTotal = Math.max(0, maxSubs - (game.subsMade || 0));
  const waveLimit = Math.min(3, remainingTotal);
  if (waveLimit <= 0) return;

  const starters = pitch
    .map((p, idx) => ({ p, idx, slot: getSlotLabelForIndex(idx, p), grp: getSlotGroup(getSlotLabelForIndex(idx, p)) }))
    .filter(({ p, idx }) => idx > 0 && !p.hidden && !p.sentOff);

  let candidatesOut;
  if (mode === 'ATT') {
    // Priorité : attaquants / ailiers / milieux offensifs fatigués, jamais remplacer un DC par un BU
    candidatesOut = starters
      .filter(({ slot, grp }) => grp === 'ATT' || ['MOC', 'MG', 'MD', 'MC'].includes(slot))
      .sort((a, b) => {
        const aPri = a.grp === 'ATT' ? -12 : (['MOC', 'MG', 'MD'].includes(a.slot) ? -6 : 0);
        const bPri = b.grp === 'ATT' ? -12 : (['MOC', 'MG', 'MD'].includes(b.slot) ? -6 : 0);
        return (a.p.stamina + aPri) - (b.p.stamina + bPri);
      });
  } else {
    // DEF : priorité aux défenseurs et milieux fatigués, et ailiers (remplacés par latéraux frais si dispo)
    candidatesOut = starters
      .filter(({ slot, grp }) => grp === 'DEF' || grp === 'MID' || isWingerSlot(slot))
      .sort((a, b) => {
        const aPri = a.grp === 'DEF' ? -10 : (a.grp === 'MID' ? -6 : 0);
        const bPri = b.grp === 'DEF' ? -10 : (b.grp === 'MID' ? -6 : 0);
        return (a.p.stamina + aPri) - (b.p.stamina + bPri);
      });
  }

  let made = 0;
  for (const { p: pOut, idx: pitchIdx, slot, grp } of candidatesOut) {
    if (made >= waveLimit || !bench.length) break;
    let bestBIdx = -1;
    let bestScore = -999;

    bench.forEach((b, bIdx) => {
      const nat = b.naturalRole && b.naturalRole !== 'SUB' ? b.naturalRole : b.role;
      if (nat === 'GK' || (b.stats?.gk || 0) >= 55) return;
      const bGrp = getSlotGroup(nat);
      const stam = b.stamina ?? 100;
      const defStat = getBenchDefenseRating(b);
      const offStat = getBenchOffenseRating(b);
      const ovr = b.ovr || 70;

      // Ne pas faire entrer un joueur nettement moins frais que le titulaire
      if (stam < Math.min(62, (pOut.stamina ?? 100) + 4)) return;

      let sc = -999;
      if (mode === 'ATT') {
        // Strict : pour un poste ATT ou ailier, il faut un joueur offensif (jamais un défenseur en attaque)
        if (grp === 'ATT' && !isAttRole(nat)) return;
        if (grp === 'MID' && bGrp === 'DEF') return;
        const exactBonus = nat === slot ? 28 : (bGrp === grp ? 16 : (isAttRole(nat) ? 8 : 0));
        sc = stam * 0.45 + offStat * 0.8 + ovr * 0.35 + exactBonus;
      } else {
        // DEF :
        // - Poste défensif : uniquement un défenseur (ou MDC en dernier recours pour DC)
        if (grp === 'DEF' && !isDefRole(nat)) return;
        // - Ailier : on privilégie un latéral frais (DG/DD) pour verrouiller le couloir
        if (isWingerSlot(slot)) {
          if (!isFullbackRole(nat) && nat !== slot && nat !== 'MDC') return;
          const fbBonus = isFullbackRole(nat) ? 26 : 10;
          sc = stam * 0.45 + defStat * 0.85 + ovr * 0.3 + fbBonus;
        } else if (grp === 'MID') {
          // Milieu : joueur frais avec la meilleure note en défense (MDC/MC/latéral selon profil)
          if (bGrp === 'ATT' && !['MOC', 'MG', 'MD'].includes(nat)) return;
          const midBonus = nat === 'MDC' ? 24 : (bGrp === 'MID' ? 14 : (bGrp === 'DEF' ? 12 : 0));
          sc = stam * 0.45 + defStat * 0.9 + ovr * 0.3 + midBonus;
        } else {
          // Défense pure
          const exactBonus = nat === slot ? 30 : (bGrp === 'DEF' ? 18 : 6);
          sc = stam * 0.45 + defStat * 0.85 + ovr * 0.3 + exactBonus;
        }
      }

      if (sc > bestScore) { bestScore = sc; bestBIdx = bIdx; }
    });

    if (bestBIdx < 0) continue;
    const pIn = bench[bestBIdx];
    pIn.x = pOut.x; pIn.y = pOut.y; pIn.role = pOut.role; pOut.role = 'SUB';
    pIn.hidden = pOut.hidden; pOut.hidden = false;
    pitch[pitchIdx] = pIn;
    bench[bestBIdx] = pOut;
    if (game.ball.ownerId === pOut.id) game.ball.ownerId = pIn.id;
    made += 1;
    game.subsMade = (game.subsMade || 0) + 1;
  }

  if (mode === 'ATT') game.homeStratIdx = Math.min(STRATEGIES.length - 1, Math.max(game.homeStratIdx, 2));
  else game.homeStratIdx = 0;

  if (made > 0) {
    sfx.whistle(false);
    const left = Math.max(0, (game.maxSubs || 3) - (game.subsMade || 0));
    showBanner(
      mode === 'ATT' ? 'CHANGEMENTS OFFENSIFS' : 'CHANGEMENTS DÉFENSIFS',
      `${made} entrant(s) ciblé(s) · ${left} changement(s) restant(s)`,
      'setpiece',
      1400
    );
  }
}

/* =========================================================================
   SAUVEGARDES & TUTORIEL
   ========================================================================= */
async function renderSaveSlots() {
  const wrap = document.getElementById('saveSlotsList');
  if (!wrap) return;
  wrap.innerHTML = '';
  for (const slot of [1, 2, 3]) {
    const save = await loadCareerSlot(slot);
    const row = document.createElement('div');
    row.className = 'save-slot-row';
    const meta = document.createElement('div');
    meta.className = 'save-slot-meta';
    if (save) {
      const dateStr = save.savedAt ? new Date(save.savedAt).toLocaleDateString('fr-FR') : '';
      const label = save.data?.clubName || save.data?.clubs?.[save.data?.userClubId]?.name || 'Carrière enregistrée';
      meta.innerHTML = `<strong>Emplacement ${slot} · ${label}</strong><span>Sauvegardé le ${dateStr}</span>`;
    } else {
      meta.innerHTML = `<strong>Emplacement ${slot} · Vide</strong><span>Prêt pour le mode Carrière</span>`;
    }
    const btns = document.createElement('div');
    btns.className = 'save-slot-btns';
    if (save) {
      const expBtn = document.createElement('button');
      expBtn.textContent = 'Exporter';
      expBtn.onclick = async () => {
        const json = await exportCareerJson(slot);
        if (!json) return;
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `pitch-wave-carriere-${slot}.json`;
        a.click();
        URL.revokeObjectURL(url);
      };
      btns.appendChild(expBtn);
    }
    const impBtn = document.createElement('button');
    impBtn.textContent = 'Importer';
    impBtn.onclick = () => {
      pendingImportSlot = slot;
      document.getElementById('importFileInput').click();
    };
    btns.appendChild(impBtn);
    row.appendChild(meta);
    row.appendChild(btns);
    wrap.appendChild(row);
  }
}

document.getElementById('importFileInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    await importCareerJson(pendingImportSlot, text);
    await renderSaveSlots();
    showBanner('IMPORTÉ', `Sauvegarde chargée dans l'emplacement ${pendingImportSlot}`, 'setpiece', 1400);
  } catch {
    showBanner('ERREUR', 'Fichier de sauvegarde invalide', 'conceded', 1400);
  }
});

function setupTutoDrill(stepIdx) {
  const st = TUTO_STEPS[stepIdx];
  game.tuto.phase = 0; game.tuto.runnerId = null; game.tuto.dribbledCount = 0;
  game.waveWaiting = false; game.kickOffWaiting = false; game.shootout = null; game.preshotMateId = null;
  hideMatchFloatingWidgets();
  game.ball.z = 0; game.ball.vx = 0; game.ball.vy = 0; game.ball.trail = [];
  game.ball.mode = 'NONE'; game.ball.prevMode = 'NONE'; game.ball.looseTimer = 0;
  game.ball.passerId = null; game.ball.targetPlayerId = null; game.ball.isOneTwoPass = false;
  game.pendingStopReport = null; game.slingshot = null; game.shotPreview = null; game.goalPause = 0;
  game.activePointers.clear();
  game.pendingSetPiece = null; game.pendingLoss = null; game.inputLockTimer = 0;
  document.getElementById('goalFlash').classList.remove('show');

  game.home.forEach((p, i) => {
    p.hidden = true;
    p.callRunTimer = 0; p.runOffsetX = 0; p.runOffsetY = 0; p.graceTimer = 5; p.contactTimer = 0; p.boxTimer = 0;
    p.dribbleBoost = 0; p.kickTimer = 0; p.stopped = false; p.sprintHeld = false; p.autoRun = false; p.rushing = false;
    p.fallTimer = 0; p.fallDir = 1; p.oneTwoTarget = false; p.vx = 0; p.vy = 0; p.speed = 0;
    p.x = i === 0 ? -49 : -43; p.y = 0;
  });
  game.away.forEach((p) => {
    p.hidden = true;
    p.tackleTimer = 0; p.fallTimer = 0; p.fallDir = 1; p.diveTimer = 0; p.diveDelay = 0;
    p.rushing = false; p.vx = 0; p.vy = 0; p.speed = 0;
    p.x = HALF_L - 1.6; p.y = 0;
  });

  const owner = game.home[7], mate = game.home[9];
  owner.hidden = false;

  if (st.id === 'PASS') { mate.hidden = false; owner.x = -6; owner.y = 2; mate.x = 16; mate.y = -10; }
  else if (st.id === 'LOB') { mate.hidden = false; game.away[2].hidden = false; owner.x = -10; owner.y = 4; mate.x = 22; mate.y = -8; game.away[2].x = 6; game.away[2].y = -2; }
  else if (st.id === 'STOP' || st.id === 'SPRINT') { owner.x = -24; owner.y = 0; owner.autoRun = true; }
  else if (st.id === 'DRIBBLE') { game.away[2].hidden = false; game.away[3].hidden = false; owner.x = -28; owner.y = 0; owner.autoRun = true; game.away[2].x = -2; game.away[2].y = 0; game.away[3].x = 20; game.away[3].y = 1.5; }
  else if (st.id === 'SHOT') { game.away[0].hidden = false; owner.x = 25; owner.y = 0; game.away[0].x = HALF_L - 1.6; game.away[0].y = 0; }

  game.ball.x = owner.x + 1.4; game.ball.y = owner.y; game.ball.ownerId = owner.id; game.ball.ownerTeam = 'home';
  updateCamera(0, true);
  document.getElementById('tutoHudTitle').textContent = `Étape ${stepIdx + 1}/${TUTO_STEPS.length} · ${st.title}`;
  document.getElementById('tutoHudGoal').textContent = st.hud;
  document.getElementById('tutoStepHud').classList.add('show');
}

function launchTutoStep(stepIdx) {
  game.tuto.stepIdx = stepIdx;
  document.getElementById('tutoModal').classList.remove('open');
  setupTutoDrill(stepIdx);
  game.tuto.awaitingAction = true;
}

function showTutoModal(mode, reason = '') {
  const st = TUTO_STEPS[game.tuto.stepIdx];
  const box = document.getElementById('tutoBox');
  const retryBtn = document.getElementById('tutoModalRetryBtn');
  const reminder = document.getElementById('tutoReminder');
  game.tuto.awaitingAction = false;
  game.slingshot = null; game.shotPreview = null; game.activePointers.clear();
  document.getElementById('tutoStepHud').classList.remove('show');
  box.classList.remove('fail');
  retryBtn.style.display = 'none';
  reminder.classList.remove('show');

  if (mode === 'INTRO') {
    document.getElementById('tutoModalBadge').textContent = `ÉTAPE ${game.tuto.stepIdx + 1} / ${TUTO_STEPS.length}`;
    document.getElementById('tutoModalTitle').textContent = st.title;
    document.getElementById('tutoModalDesc').textContent = st.desc;
    document.getElementById('tutoModalBtn').textContent = 'Essayer';
    document.getElementById('tutoModalBtn').onclick = () => launchTutoStep(game.tuto.stepIdx);
  } else if (mode === 'FAIL') {
    box.classList.add('fail');
    document.getElementById('tutoModalBadge').textContent = `ÉTAPE ${game.tuto.stepIdx + 1} · À REFAIRE`;
    document.getElementById('tutoModalTitle').textContent = 'Raté !';
    document.getElementById('tutoModalDesc').textContent = reason || 'Ce n\'était pas le bon geste.';
    reminder.innerHTML = `<strong>Rappel de la consigne :</strong><br/>${st.desc}`;
    reminder.classList.add('show');
    document.getElementById('tutoModalBtn').textContent = 'Réessayer';
    document.getElementById('tutoModalBtn').onclick = () => launchTutoStep(game.tuto.stepIdx);
  } else if (mode === 'PASS') {
    const isLast = game.tuto.stepIdx >= TUTO_STEPS.length - 1;
    document.getElementById('tutoModalBadge').textContent = isLast ? 'TUTORIEL TERMINÉ' : `ÉTAPE ${game.tuto.stepIdx + 1} RÉUSSIE`;
    document.getElementById('tutoModalTitle').textContent = isLast ? 'Prêt pour le terrain !' : 'Bien joué !';
    document.getElementById('tutoModalDesc').textContent = isLast
      ? 'Tu connais tous les gestes ! Maintenant, place à un match d\'entraînement.'
      : (reason || 'Passe à l\'étape suivante ou recommence celle-ci.');
    document.getElementById('tutoModalBtn').textContent = isLast ? 'Lancer le match tuto' : 'Étape suivante';
    document.getElementById('tutoModalBtn').onclick = () => {
      if (isLast) { endTutorial(); startTutoMatch(); }
      else { game.tuto.stepIdx += 1; showTutoModal('INTRO'); }
    };
    retryBtn.style.display = 'block';
    retryBtn.onclick = () => launchTutoStep(game.tuto.stepIdx);
  }
  document.getElementById('tutoModal').classList.add('open');
}

function reportTutoAction(actionId, customPassText = '', delayMs = 520) {
  if (!game.tuto.active || !game.tuto.awaitingAction) return;
  const st = TUTO_STEPS[game.tuto.stepIdx];
  game.tuto.awaitingAction = false;
  if (st.id === actionId) {
    if (actionId !== 'SHOT') sfx.whistle(false);
    setTimeout(() => { if (game.tuto.active) showTutoModal('PASS', customPassText); }, delayMs);
  } else {
    sfx.tackle();
    setTimeout(() => { if (game.tuto.active) showTutoModal('FAIL', 'Ce n\'était pas l\'action demandée.'); }, 360);
  }
}

function startTutorial() {
  document.getElementById('homeScreen').classList.remove('open');
  game.tutoMatch = { active: false, seenDefenseTip: false, seenBackTip: false };
  game.tuto = { active: true, stepIdx: 0, awaitingAction: false, phase: 0, runnerId: null, dribbledCount: 0 };
  game.state = 'TUTORIAL';
  game.careerFixture = null; game.careerMeta = null; game.weather = 'CLEAR'; game.matchScorers = []; game.shootout = null;
  game.homeTeamId = 'FRA'; game.awayTeamId = 'ITA';
  game.homeSquad = buildSquadFromPreset('FRA', 'home');
  game.awaySquad = buildSquadFromPreset('ITA', 'away');
  syncHudControls();
  showTutoModal('INTRO');
}

function startTutoMatch() {
  game.tutoMatch = { active: true, seenDefenseTip: false, seenBackTip: false };
  game.careerFixture = null; game.careerMeta = null; game.weather = 'CLEAR'; game.matchScorers = []; game.shootout = null;
  game.homeTeamId = 'FRA'; game.awayTeamId = 'ITA';
  game.homeFormation = '442'; game.awayFormation = '532';
  game.homeStratIdx = 1; game.awayStratIdx = 0;
  game.score = { home: 0, away: 0 }; game.wave = 0; game.lastSetPieceWave = -3;
  game.homeSquad = buildSquadFromPreset('FRA', 'home');
  game.awaySquad = buildSquadFromPreset('ITA', 'away');
  startHalf(1);
  showCoachTip('Match tuto · Attaque', 'Tu as la main sur toutes tes attaques ! Remonte et marque.');
}

function endTutorial() {
  game.tuto.active = false; game.tuto.awaitingAction = false;
  document.getElementById('tutoModal').classList.remove('open');
  document.getElementById('tutoStepHud').classList.remove('show');
  document.getElementById('goalFlash').classList.remove('show');
}

function showHomeScreen() {
  endTutorial(); closePauseMenu(); closeSettingsModal(); closeFullTimeModal();
  hideMatchFloatingWidgets();
  game.tutoMatch.active = false;
  game.careerFixture = null; game.careerMeta = null; game.weather = 'CLEAR'; game.matchScorers = []; game.shootout = null;
  game.waveWaiting = false; game.pendingSetPiece = null; game.pendingLoss = null; game.inputLockTimer = 0;
  document.getElementById('tacticsDrawer').classList.remove('open');
  document.getElementById('overlay').classList.remove('open');
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('homeScreen').classList.add('open');
  game.state = 'HOME';
  syncHudControls();
}

function openTeamSelect() {
  game.tutoMatch.active = false;
  game.careerFixture = null; game.careerMeta = null; game.weather = 'CLEAR'; game.matchScorers = []; game.shootout = null;
  document.getElementById('homeScreen').classList.remove('open');
  game.state = 'PRE_MATCH';
  syncHudControls();
  openOverlay('PRE_MATCH');
}

function closeFullTimeModal() {
  clearTimeout(game.fullTimeTimer);
  game.fullTimeTimer = null;
  game.pendingFullTime = null;
  document.getElementById('fullTimeModal')?.classList.remove('open');
}

function computeMotm(ft) {
  const winH = ft.score.home > ft.score.away;
  const winA = ft.score.away > ft.score.home;
  let best = null, bestScore = -1;
  for (const ps of Object.values(ft.stats.players)) {
    const winBonus = (ps.team === 'home' && winH) || (ps.team === 'away' && winA) ? 0.6 : 0;
    const csBonus = ps.role === 'GK' && ((ps.team === 'home' && ft.score.away === 0) || (ps.team === 'away' && ft.score.home === 0)) ? 0.8 : 0;
    const raw = 6.0 + ps.goals * 1.45 + ps.assists * 0.85 + ps.saves * 0.65 + ps.dribbles * 0.35 + ps.onTarget * 0.25 + ps.tackles * 0.4 + ps.passesOk * 0.08 + winBonus + csBonus;
    if (raw > bestScore) { bestScore = raw; best = { ...ps, rating: clamp(raw, 6.0, 9.9) }; }
  }
  if (!best) {
    const gk = ft.score.away <= ft.score.home ? game.home[0] : game.away[0];
    return { name: gk?.name || 'Gardien', num: gk?.num || 1, team: ft.score.away <= ft.score.home ? 'home' : 'away', rating: 6.8, detail: 'Match fermé' };
  }
  const bits = [];
  if (best.goals) bits.push(`${best.goals} but${best.goals > 1 ? 's' : ''}`);
  if (best.assists) bits.push(`${best.assists} passe${best.assists > 1 ? 's' : ''} déc.`);
  if (best.saves) bits.push(`${best.saves} arrêt${best.saves > 1 ? 's' : ''}`);
  return { ...best, detail: bits.slice(0, 3).join(' · ') || 'Influence décisive' };
}

function buildCrowdReaction(ft) {
  const h = ft.score.home, a = ft.score.away, diff = h - a;
  if (diff >= 3) return { mood: '5/5 ★', title: 'Le stade est en fusion', text: `Ovation debout au coup de sifflet final !` };
  if (diff > 0 && a === 0) return { mood: '4.5/5 ★', title: 'Solide des deux côtés', text: `Clean sheet et victoire méritée !` };
  if (diff > 0) return { mood: '4/5 ★', title: 'Soirée réussie', text: `Le public salue l'intensité et la victoire.` };
  if (diff === 0) return { mood: '3/5 ★', title: 'Match serré', text: `Chaque équipe a eu ses temps forts.` };
  return { mood: '2/5 ★', title: 'Revers amer', text: `Le groupe va devoir réagir au prochain match.` };
}

function statBarHtml(label, hDisp, aDisp, hVal, aVal) {
  const sum = Math.max(0.01, hVal + aVal);
  const hp = (hVal === 0 && aVal === 0) ? 50 : Math.round((hVal / sum) * 100);
  return `<div><div class="ft-stat-top"><span>${hDisp}</span><span>${label}</span><span>${aDisp}</span></div><div class="ft-bar"><i class="h" style="width:${hp}%"></i><i class="a" style="width:${100 - hp}%"></i></div></div>`;
}

function renderFullTimeModal(ft) {
  const h = ft.score.home, a = ft.score.away;
  const badge = document.getElementById('ftBadge');
  const wonPen = ft.penResult ? ft.penResult.won : null;
  badge.className = `ft-res ${(h > a || wonPen === true) ? 'win' : ((h < a || wonPen === false) ? 'loss' : 'draw')}`;
  badge.textContent = ft.penResult
    ? (wonPen ? `VICTOIRE AUX T.A.B. (${ft.penResult.myScore}-${ft.penResult.oppScore})` : `DÉFAITE AUX T.A.B. (${ft.penResult.myScore}-${ft.penResult.oppScore})`)
    : (h > a ? 'FIN · VICTOIRE' : (h < a ? 'FIN · DÉFAITE' : 'FIN · MATCH NUL'));
  const wInfo = WEATHER_TYPES[ft.weather || 'CLEAR'];
  document.getElementById('ftMeta').textContent = ft.isCareer ? `${ft.fix.comp || 'Carrière'} · ${wInfo?.icon || ''} ${wInfo?.label || ''}` : `${wInfo?.icon || '☀️'} Match rapide`;

  document.getElementById('ftScoreboard').innerHTML = `
    <div class="ft-team"><div class="ft-shirt" style="background:${ft.kits.homeKit.shirt};color:${ft.kits.homeKit.num};">${ft.homeMeta.short}</div><div class="ft-tname">${ft.homeMeta.name}</div></div>
    <div class="ft-score">${h} - ${a}</div>
    <div class="ft-team"><div class="ft-shirt" style="background:${ft.kits.awayKit.shirt};color:${ft.kits.awayKit.num};">${ft.awayMeta.short}</div><div class="ft-tname">${ft.awayMeta.name}</div></div>`;

  const hGoals = ft.scorers.filter((s) => s.team === 'home').sort((x, y) => x.min - y.min).map((s) => `⚽ ${s.name} ${s.min}'`).join('<br/>');
  const aGoals = ft.scorers.filter((s) => s.team === 'away').sort((x, y) => x.min - y.min).map((s) => `${s.min}' ${s.name} ⚽`).join('<br/>');
  document.getElementById('ftScorers').innerHTML = `<div>${hGoals || '<span style="opacity:.45;">—</span>'}</div><div>${aGoals || '<span style="opacity:.45;">—</span>'}</div>`;

  const motm = computeMotm(ft);
  document.getElementById('ftMotm').innerHTML = `<div><div class="ft-motm-tag">★ Homme du match</div><div class="ft-motm-name">#${motm.num} ${motm.name}</div><div class="ft-motm-sub">${motm.detail}</div></div><div class="ft-motm-rating">${motm.rating.toFixed(1)}</div>`;

  const hs = ft.stats.home, as = ft.stats.away;
  const totalPoss = Math.max(0.01, hs.possTime + as.possTime);
  const hPoss = Math.round((hs.possTime / totalPoss) * 100);
  document.getElementById('ftStats').innerHTML = [
    statBarHtml('Possession', `${hPoss}%`, `${100 - hPoss}%`, hPoss, 100 - hPoss),
    statBarHtml('Tirs (cadrés)', `${hs.shots} (${hs.onTarget})`, `${as.shots} (${as.onTarget})`, hs.shots, as.shots),
    statBarHtml('Passes réussies', `${hs.passesOk}/${Math.max(hs.passes, hs.passesOk)}`, `${as.passesOk}/${Math.max(as.passes, as.passesOk)}`, hs.passesOk, as.passesOk),
    statBarHtml('Récupérations', hs.tackles, as.tackles, hs.tackles, as.tackles),
    statBarHtml('Arrêts gardien', hs.saves, as.saves, hs.saves, as.saves),
  ].join('');

  const crowd = buildCrowdReaction(ft);
  document.getElementById('ftCrowd').innerHTML = `<div class="ft-crowd-head"><span>Réaction du public</span><span>${crowd.mood}</span></div><div class="ft-crowd-title">${crowd.title}</div><div class="ft-crowd-text">${crowd.text}</div>`;

  const evEl = document.getElementById('ftEvents');
  const lines = [];
  ft.events.injuries.forEach((inj) => lines.push(`🏥 Blessure : ${inj.name} (${inj.weeks} sem.)`));
  ft.events.cards.forEach((c) => lines.push(`${c.type === 'R' ? '🟥 Carton rouge' : '🟨 Carton jaune'} : ${c.name}`));
  if (lines.length) { evEl.style.display = 'block'; evEl.innerHTML = lines.join('<br/>'); }
  else evEl.style.display = 'none';

  const pBtn = document.getElementById('ftPrimaryBtn');
  const sBtn = document.getElementById('ftSecondaryBtn');
  const hBtn = document.getElementById('ftHomeBtn');

  if (ft.isCareer) {
    pBtn.textContent = 'Retour à la carrière';
    sBtn.style.display = 'none';
    hBtn.style.display = 'none';
    pBtn.onclick = () => {
      if (ft.committed) return;
      ft.committed = true;
      const { fix, hg, ag, scorers, events, penResult } = ft;
      const effHg = penResult ? (fix.isHome ? (penResult.won ? hg + 1 : hg) : (penResult.won ? hg : hg + 1)) : hg;
      const effAg = penResult ? (fix.isHome ? (penResult.won ? ag : ag + 1) : (penResult.won ? ag + 1 : ag)) : ag;
      game.careerFixture = null; game.careerMeta = null; game.weather = 'CLEAR'; game.matchScorers = [];
      closeFullTimeModal();
      recordCareerMatchResult({
        homeId: fix.homeId, awayId: fix.awayId, hg: effHg, ag: effAg, scorers,
        playerStats: ft.stats.players, injuries: events.injuries, cards: events.cards,
        weather: fix.weather, comp: fix.comp, simulated: false,
      }).then((report) => {
        if (report && penResult) report.penScore = `${penResult.myScore}-${penResult.oppScore}`;
        returnToCareerFromMatch(report);
      });
    };
  } else {
    pBtn.textContent = 'Rejouer';
    sBtn.style.display = '';
    hBtn.style.display = '';
    pBtn.onclick = () => {
      closeFullTimeModal();
      game.score = { home: 0, away: 0 }; game.wave = 0; game.lastSetPieceWave = -3;
      game.homeSquad = buildSquadFromPreset(game.homeTeamId, 'home');
      game.awaySquad = buildSquadFromPreset(game.awayTeamId, 'away');
      startHalf(1);
    };
    sBtn.onclick = () => { closeFullTimeModal(); game.state = 'PRE_MATCH'; openOverlay('PRE_MATCH'); };
    hBtn.onclick = () => showHomeScreen();
  }
}

function queueFullTimeScreen(penResult = null) {
  hideMatchFloatingWidgets();
  sfx.whistle(true);
  if (game.score.home > game.score.away || penResult?.won) sfx.crowdReact('GOAL');
  else if (game.score.home < game.score.away || penResult?.won === false) sfx.crowdReact('CONCEDE');
  else sfx.crowdReact('DRIBBLE');

  document.getElementById('overlay').classList.remove('open');
  document.getElementById('simCard').classList.remove('show', 'offside', 'safe');
  document.getElementById('tickerCard').classList.remove('show', 'offside', 'safe');

  const isCareer = Boolean(game.careerFixture);
  const fix = game.careerFixture;
  const ft = {
    isCareer, fix, penResult,
    hg: isCareer ? (fix.isHome ? game.score.home : game.score.away) : game.score.home,
    ag: isCareer ? (fix.isHome ? game.score.away : game.score.home) : game.score.away,
    score: { ...game.score },
    scorers: [...game.matchScorers],
    stats: { home: { ...game.matchStats.home }, away: { ...game.matchStats.away }, players: { ...game.matchStats.players } },
    events: rollPlayedMatchEvents(isCareer),
    homeMeta: getTeamMeta('home'), awayMeta: getTeamMeta('away'),
    kits: resolveMatchKits(game.homeTeamId, game.awayTeamId),
    weather: game.weather, committed: false,
  };
  game.pendingFullTime = ft;
  game.state = 'FULL_TIME';
  syncHudControls();

  const flashKind = (ft.score.home > ft.score.away || penResult?.won) ? 'goal' : ((ft.score.home < ft.score.away || penResult?.won === false) ? 'conceded' : 'setpiece');
  showBanner('FIN DU MATCH', `${ft.homeMeta.short} ${ft.score.home} - ${ft.score.away} ${ft.awayMeta.short}`, flashKind, 1050);

  clearTimeout(game.fullTimeTimer);
  game.fullTimeTimer = setTimeout(() => {
    if (game.state !== 'FULL_TIME' || !game.pendingFullTime) return;
    renderFullTimeModal(game.pendingFullTime);
    document.getElementById('fullTimeModal').classList.add('open');
  }, 1100);
}

function openOverlay(mode) {
  hideMatchFloatingWidgets();
  if (mode === 'FULL_TIME') {
    const fix = game.careerFixture;
    if (fix && (fix.comp === 'CUP' || fix.comp === 'EURO') && game.score.home === game.score.away) {
      startPitchShootout((penResult) => queueFullTimeScreen(penResult));
      return;
    }
    queueFullTimeScreen(null);
    return;
  }
  if (mode !== 'PRE_MATCH') sfx.whistle(true);
  const ov = document.getElementById('overlay'), title = document.getElementById('ovTitle'), btn = document.getElementById('ovBtn');
  const grid = document.getElementById('selectGrid'), dual = document.getElementById('squadsDetails'), hero = document.getElementById('matchupHero');

  let htSubBtn = document.getElementById('htSubsBtn');
  if (!htSubBtn && btn?.parentElement) {
    htSubBtn = document.createElement('button');
    htSubBtn.id = 'htSubsBtn';
    htSubBtn.className = 'sec-btn';
    btn.parentElement.insertBefore(htSubBtn, btn);
  }

  if (mode === 'PRE_MATCH') {
    title.textContent = 'Match rapide';
    grid.style.display = 'flex'; if (dual) { dual.style.display = 'block'; dual.open = false; } hero.style.display = 'grid';
    btn.textContent = 'Coup d\'envoi';
    if (htSubBtn) htSubBtn.style.display = 'none';
    renderTeamPicker();
  } else if (mode === 'HALF_TIME') {
    title.textContent = `Mi-temps (${game.score.home} - ${game.score.away})`;
    grid.style.display = 'none'; if (dual) dual.style.display = 'none'; hero.style.display = 'grid';
    btn.textContent = '2e Mi-temps';
    if (htSubBtn) {
      const tiredCount = game.home.filter((p, i) => i > 0 && !p.hidden && p.stamina < 55).length;
      htSubBtn.style.display = '';
      htSubBtn.textContent = tiredCount > 0 ? `🔄 Rempl. (${tiredCount} ⚠️)` : '🔄 Remplacements';
      htSubBtn.onclick = () => {
        ov.classList.remove('open');
        openTacticsDrawer('HALF_TIME');
      };
    }
    renderTeamPicker();
  } else {
    title.textContent = `Fin du match (${game.score.home} - ${game.score.away})`;
    grid.style.display = 'flex'; if (dual) dual.style.display = 'none'; hero.style.display = 'grid';
    btn.textContent = 'Rejouer';
    if (htSubBtn) htSubBtn.style.display = 'none';
    renderTeamPicker();
  }
  ov.classList.add('open');
  syncHudControls();
}

function startHalf(n) {
  sfx.whistle(false);
  hideMatchFloatingWidgets();
  game.half = n; game.elapsed = 0; game.shootout = null; game.preshotMateId = null;
  game.fatigueSubPrompted = false;
  if (n === 1) {
    game.quickSubPrompted = false;
    game.subWave = 0;
    game.subsMade = 0;
    game.matchScorers = [];
    game.matchStats = createEmptyMatchStats();
  } else if (n === 2) {
    game.home.forEach((p) => { p.stamina = clamp(p.stamina + 20, 0, 100); });
  }
  document.getElementById('overlay').classList.remove('open');
  startWave(true);
}

function restartFullMatch() {
  closePauseMenu();
  game.score = { home: 0, away: 0 }; game.matchScorers = []; game.wave = 0; game.lastSetPieceWave = -3;
  if (game.careerFixture && game.careerMeta) {
    game.homeSquad = buildCareerSquad(game.careerMeta.home, 'home');
    game.awaySquad = buildCareerSquad(game.careerMeta.away, 'away');
  } else {
    game.homeSquad = buildSquadFromPreset(game.homeTeamId, 'home');
    game.awaySquad = buildSquadFromPreset(game.awayTeamId, 'away');
  }
  startHalf(1);
}

function openPauseMenu() { if (['HOME', 'PRE_MATCH', 'HALF_TIME', 'FULL_TIME', 'TUTORIAL'].includes(game.state)) return; game.paused = true; document.getElementById('pauseMenu').classList.add('open'); }
function closePauseMenu() { game.paused = false; document.getElementById('pauseMenu').classList.remove('open'); }

function openTacticsDrawer(returnTo = 'PAUSE') {
  tacticsReturnTo = returnTo;
  document.getElementById('pauseMenu').classList.remove('open');
  game.subPick = { pitchIdx: null, benchIdx: null };
  renderTacticsDrawer();
  document.getElementById('tacticsDrawer').classList.add('open');
}

function openSettingsModal() { syncSettingsUi(); renderSaveSlots(); document.getElementById('settingsModal').classList.add('open'); }
function closeSettingsModal() { document.getElementById('settingsModal').classList.remove('open'); }

function ensureTeamSizeSettingUI() {
  if (document.getElementById('teamSizeSettingWrap')) return;
  const refBtn = document.getElementById('defModePitchBtn');
  const refRow = refBtn?.parentElement;
  const refHint = document.getElementById('defModeHint');
  if (!refBtn || !refRow || !refHint || !refHint.parentElement) return;
  const baseCls = refBtn.className.replace(/\bactive\b/g, '').trim();
  const wrap = document.createElement('div');
  wrap.id = 'teamSizeSettingWrap';
  wrap.style.marginTop = '12px';
  const lbl = document.createElement('div');
  lbl.textContent = 'Format sur le terrain';
  lbl.style.cssText = 'font-size:12px;font-weight:800;margin-bottom:6px;opacity:0.9;';
  const row = document.createElement('div');
  row.className = refRow.className;
  [8, 9, 11].forEach((sz) => {
    const b = document.createElement('button');
    b.type = 'button'; b.id = `teamSize${sz}Btn`;
    if (baseCls) b.className = baseCls;
    b.textContent = `${sz}v${sz}`;
    b.onclick = () => { settings.teamSize = sz; saveSettings(settings); applyActiveTeamSize(); syncSettingsUi(); };
    row.appendChild(b);
  });
  const hint = document.createElement('div');
  hint.id = 'teamSizeHint'; hint.className = refHint.className;
  wrap.appendChild(lbl); wrap.appendChild(row); wrap.appendChild(hint);
  refHint.insertAdjacentElement('afterend', wrap);
}

function syncSettingsUi() {
  document.getElementById('defModePitchBtn').classList.toggle('active', settings.defMode === 'PITCH');
  document.getElementById('defModeTickerBtn').classList.toggle('active', settings.defMode === 'TICKER');
  document.getElementById('defModeHint').textContent = settings.defMode === 'PITCH'
    ? 'Tu regardes les contre-attaques adverses se dérouler sur le terrain (contrôles verrouillés).'
    : 'Un bandeau commenté défile en direct pendant l\'attaque adverse.';
  document.getElementById('setSoundOnBtn').classList.toggle('active', settings.sound);
  document.getElementById('setSoundOffBtn').classList.toggle('active', !settings.sound);
  ensureTeamSizeSettingUI();
  const sz = getTeamSize();
  [8, 9, 11].forEach((n) => { document.getElementById(`teamSize${n}Btn`)?.classList.toggle('active', sz === n); });
  const szHint = document.getElementById('teamSizeHint');
  if (szHint) szHint.textContent = sz === 8 ? 'Terrain très aéré (8v8).' : sz === 9 ? 'Compromis équilibré (9v9).' : 'Format complet 11v11.';
  syncHudControls();
}

/* =========================================================================
   ÉCRAN DES REMPLACEMENTS (VISUEL TERRAIN DESSINÉ + BANC HORIZONTAL)
   ========================================================================= */
function doMatchSubSwap(pitchIdx, benchIdx) {
  const maxSubs = game.maxSubs || 3;
  if ((game.subsMade || 0) >= maxSubs) {
    game.subPick = { pitchIdx: null, benchIdx: null };
    renderTacticsDrawer();
    return;
  }
  const pOut = game.homeSquad.pitch[pitchIdx];
  const pIn = game.homeSquad.bench[benchIdx];
  if (!pOut || !pIn || pOut.sentOff) return;
  pIn.x = pOut.x; pIn.y = pOut.y; pIn.role = pOut.role; pOut.role = 'SUB';
  pIn.hidden = pOut.hidden; pOut.hidden = false;
  game.homeSquad.pitch[pitchIdx] = pIn;
  game.homeSquad.bench[benchIdx] = pOut;
  if (game.ball.ownerId === pOut.id) game.ball.ownerId = pIn.id;
  game.subsMade = (game.subsMade || 0) + 1;
  game.subPick = { pitchIdx: null, benchIdx: null };
  renderTacticsDrawer();
}

function renderTacticsDrawer() {
  const maxSubs = game.maxSubs || 3;
  const subsMade = game.subsMade || 0;
  const subsLeft = Math.max(0, maxSubs - subsMade);
  const badgeEl = document.getElementById('subsLeftBadge');
  if (badgeEl) {
    badgeEl.textContent = subsLeft > 0 ? `${subsLeft}/${maxSubs} rempl. restants` : `${maxSubs}/${maxSubs} · LIMITE`;
  }
  const applyBtn = document.getElementById('applySubBtn');
  if (applyBtn) {
    const ready = subsLeft > 0 && game.subPick.pitchIdx !== null && game.subPick.benchIdx !== null;
    applyBtn.disabled = !ready;
    applyBtn.style.opacity = ready ? '1' : '0.5';
    applyBtn.textContent = subsLeft > 0 ? 'Permuter sélection' : 'Limite atteinte (3/3)';
  }

  const fRow = document.getElementById('drawerFormRow');
  fRow.innerHTML = '';
  FORMATIONS.forEach((f) => {
    const b = document.createElement('button'); b.textContent = f.label;
    if (f.id === game.homeFormation) b.classList.add('active');
    b.onclick = () => { game.homeFormation = f.id; applyActiveTeamSize(); renderTacticsDrawer(); };
    fRow.appendChild(b);
  });
  const sRow = document.getElementById('drawerStratRow');
  sRow.innerHTML = '';
  STRATEGIES.forEach((s, idx) => {
    const b = document.createElement('button'); b.textContent = s.label;
    if (idx === game.homeStratIdx) b.classList.add('active');
    b.onclick = () => { game.homeStratIdx = idx; renderTacticsDrawer(); };
    sRow.appendChild(b);
  });

  const subGrid = document.querySelector('#tacticsDrawer .sub-grid');
  if (!subGrid) return;
  subGrid.style.display = 'block';

  const layout = PITCH_LAYOUTS[game.homeFormation] || PITCH_LAYOUTS['433'];
  const { homeKit } = resolveMatchKits(game.homeTeamId, game.awayTeamId);
  const shirt = homeKit?.shirt || '#1d4ed8';
  const numCol = homeKit?.num || '#ffffff';
  const hintTxt = subsLeft <= 0
    ? 'Limite de 3 remplacements atteinte pour ce match.'
    : game.subPick.pitchIdx !== null
      ? 'Titulaire sélectionné · touche maintenant un remplaçant ci-dessous.'
      : game.subPick.benchIdx !== null
        ? 'Remplaçant sélectionné · touche maintenant un titulaire sur le terrain.'
        : `Touche un titulaire puis un remplaçant (${subsLeft} restant(s)) · ⚠️ = fatigue < 55 %`;

  subGrid.innerHTML = `
    <div style="font-size:10px;color:${subsLeft <= 0 ? '#fca5a5' : '#a8b7c4'};margin-bottom:6px;font-weight:700;">
      ${hintTxt}
    </div>
    <div class="cr-pitch" style="max-height:320px;margin-bottom:8px;">
      <div class="cr-pitch-line-mid"></div>
      <div class="cr-pitch-circle"></div>
      <div class="cr-pitch-box top"></div>
      <div class="cr-pitch-6m top"></div>
      <div class="cr-pitch-box bot"></div>
      <div class="cr-pitch-6m bot"></div>
      ${game.homeSquad.pitch.map((p, idx) => {
        const [slotLabel, leftPct, topPct] = layout[idx] || ['MC', 50, 50];
        const stam = Math.round(p.stamina ?? 100);
        const fitCol = stam >= 72 ? 'good' : stam >= 55 ? 'warn' : 'low';
        const isGk = idx === 0;
        const disabled = subsLeft <= 0 || Boolean(p.sentOff);
        const picked = game.subPick.pitchIdx === idx;
        return `
          <div class="cr-node ${picked ? 'picked' : ''} ${disabled ? 'disabled' : ''}" role="button" tabindex="0" data-mpitch="${idx}" style="left:${leftPct}%;top:${topPct}%;">
            <span class="cr-node-jersey" style="background:${isGk ? '#f59e0b' : shirt};color:${isGk ? '#111827' : numCol};">
              ${p.num}
              <span class="cr-node-ovr">${p.ovr}</span>
              ${p.sentOff ? `<span class="cr-node-flag">🟥</span>` : (stam < 55 ? `<span class="cr-node-flag">⚠️</span>` : '')}
            </span>
            <span class="cr-node-name">${p.name}</span>
            <span class="cr-node-role">${slotLabel} · ${stam}%</span>
            <span class="cr-node-fit"><i class="${fitCol}" style="width:${stam}%;"></i></span>
          </div>
        `;
      }).join('')}
    </div>
    <div class="cr-bench-strip">
      ${game.homeSquad.bench.map((p, idx) => {
        const stam = Math.round(p.stamina ?? 100);
        const fitCol = stam >= 72 ? 'good' : stam >= 55 ? 'warn' : 'low';
        const disabled = subsLeft <= 0;
        const picked = game.subPick.benchIdx === idx;
        const pos = p.naturalRole && p.naturalRole !== 'SUB' ? p.naturalRole : 'SUB';
        return `
          <div class="cr-bench-card ${picked ? 'picked' : ''} ${disabled ? 'disabled' : ''}" role="button" tabindex="0" data-mbench="${idx}">
            <div class="cr-bench-top">
              <span class="badge" style="font-size:9px;">${pos}</span>
              <span style="font-size:10px;font-weight:900;color:#fde047;">${p.ovr}</span>
            </div>
            <div class="cr-bench-name">#${p.num} ${p.name}</div>
            <div class="cr-fit" style="width:100%;"><i class="${fitCol}" style="width:${stam}%;"></i></div>
            <div style="font-size:9px;color:#a8b7c4;">${stam}%</div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  // Délégation fiable : un clic sur n'importe quel sous-élément (maillot, nom, OVR) est toujours capté
  subGrid.onclick = (e) => {
    if (subsLeft <= 0) return;
    const pitchEl = e.target.closest('[data-mpitch]');
    if (pitchEl) {
      const idx = Number(pitchEl.dataset.mpitch);
      const p = game.homeSquad.pitch[idx];
      if (!p || p.sentOff) return;
      if (game.subPick.benchIdx !== null) doMatchSubSwap(idx, game.subPick.benchIdx);
      else {
        game.subPick.pitchIdx = game.subPick.pitchIdx === idx ? null : idx;
        renderTacticsDrawer();
      }
      return;
    }
    const benchEl = e.target.closest('[data-mbench]');
    if (benchEl) {
      const idx = Number(benchEl.dataset.mbench);
      if (game.subPick.pitchIdx !== null) doMatchSubSwap(game.subPick.pitchIdx, idx);
      else {
        game.subPick.benchIdx = game.subPick.benchIdx === idx ? null : idx;
        renderTacticsDrawer();
      }
    }
  };
}

/* =========================================================================
   CONTRÔLES TACTILES DU TERRAIN (APPUI MAINTENU = SPRINT)
   ========================================================================= */
function findTappedMateScreen(sx, sy, ownerId, maxPx = 44) {
  let best = null, bestD = maxPx;
  for (const m of game.home) {
    if (m.hidden || m.id === ownerId || m.role === 'GK') continue;
    const sp = toScreen(m.x, m.y);
    const d = Math.hypot(sx - sp.sx, sy - sp.sy);
    if (d < bestD) { bestD = d; best = m; }
  }
  if (best && ownerId) {
    const owner = game.home.find((m) => !m.hidden && m.id === ownerId);
    if (owner) {
      const osp = toScreen(owner.x, owner.y);
      if (Math.hypot(sx - osp.sx, sy - osp.sy) + 5 < bestD) return null;
    }
  }
  return best;
}

function isSwipeAimedAtGoal(owner, dx, dy, isPenalty) {
  const len = Math.hypot(dx, dy);
  if (!owner || len < 20) return false;
  if (isPenalty) return dy < -8;

  const curTutoId = game.tuto.active ? TUTO_STEPS[game.tuto.stepIdx]?.id : null;
  if (curTutoId === 'DRIBBLE') return false;

  // À l'écran : -dy pousse vers le but adverse (+X monde), dx pousse latéralement (+Y monde)
  const wx = -dy, wy = dx;
  if (wx <= 3) return false;

  const distGoalX = Math.max(1.2, HALF_L - owner.x);
  const angL = Math.atan2(-GOAL_HALF_W - owner.y, distGoalX);
  const angR = Math.atan2(GOAL_HALF_W - owner.y, distGoalX);
  const angSwipe = Math.atan2(wy, wx);

  const isFK = game.state === 'SET_PIECE' && game.setPieceType === 'FREE_KICK';
  const inAttackZone = isFK || curTutoId === 'SHOT' || owner.x >= HALF_L - 35;
  if (inAttackZone) {
    const margin = 0.26; // ~15° de tolérance autour de chaque poteau, même excentré
    return angSwipe >= angL - margin && angSwipe <= angR + margin;
  }
  return owner.x >= 2 && dy < -18 && angSwipe >= angL - 0.12 && angSwipe <= angR + 0.12;
}

function computeThroughSwipeWorld(mate, dx, dy) {
  const len = Math.hypot(dx, dy);
  const reachM = clamp((len - 18) / 92, 0.25, 1.0) * 11.5;
  const inv = 1 / Math.max(1, len);
  const targetX = clamp(mate.x + (-dy * inv) * reachM, -HALF_L + 2.5, HALF_L - 3.5);
  const targetY = clamp(mate.y + (dx * inv) * reachM, -HALF_W + 2.0, HALF_W - 2.0);
  return { targetX, targetY, dxWorld: targetX - mate.x, dyWorld: targetY - mate.y };
}

canvas.addEventListener('pointerdown', (e) => {
  if (game.state === 'SIM_DEFENSE' || game.paused || game.inputLockTimer > 0 || game.pendingSetPiece || game.pendingLoss) return;
  const r = canvas.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;

  if (game.shootout?.active && game.shootout.phase === 'SAVE') {
    handleShootoutSaveInput(clamp(sx / Math.max(1, r.width), 0, 1));
    return;
  }

  const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);
  const isPenalty = game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY';
  const isCorner = game.state === 'SET_PIECE' && game.setPieceType === 'CORNER';

  if (!isPenalty && !owner && ['PASS', 'LOB', 'THROUGH'].includes(game.ball.mode)) {
    const preshotMate = findTappedMateScreen(sx, sy, game.ball.targetPlayerId, 48);
    if (preshotMate) {
      game.preshotMateId = preshotMate.id;
      spawnParticles(preshotMate.x, preshotMate.y, 4, 'rgba(250,204,21,0.85)');
    }
    return;
  }

  if (game.waveWaiting && game.state === 'WAVE_ATTACK') {
    game.waveWaiting = false;
    if (owner) owner.graceTimer = Math.max(owner.graceTimer, 1.05);
  }

  const directMate = (!isPenalty && game.ball.ownerTeam === 'home' && owner)
    ? findTappedMateScreen(sx, sy, owner.id, 44)
    : null;

  const pt = {
    sx, sy, startX: sx, startY: sy,
    mateId: directMate ? directMate.id : null,
    isHoldSprint: false,
    holdTimer: null,
  };
  game.activePointers.set(e.pointerId, pt);

  if (!isPenalty && !isCorner && game.ball.ownerTeam === 'home' && owner) {
    game.selectedMateId = directMate ? directMate.id : null;
    if (!directMate) {
      // Appui maintenu (~200 ms sans glisser) = Sprint
      pt.holdTimer = setTimeout(() => {
        pt.holdTimer = null;
        if (!game.activePointers.has(e.pointerId)) return;
        const curOwner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);
        if (!curOwner || game.ball.ownerTeam !== 'home' || game.shotPreview) return;
        if (Math.hypot(pt.sx - pt.startX, pt.sy - pt.startY) >= 16) return;
        game.pendingStopReport = null;
        curOwner.sprintHeld = true;
        curOwner.stopped = false;
        pt.isHoldSprint = true;
        reportTutoAction('SPRINT', 'Parfait ! Ton joueur accélère nettement.', 620);
      }, 200);
    }
  }
});

canvas.addEventListener('pointermove', (e) => {
  const pt = game.activePointers.get(e.pointerId); if (!pt) return;
  if (game.inputLockTimer > 0 || game.pendingSetPiece || game.pendingLoss) {
    game.shotPreview = null; game.throughPreview = null; return;
  }
  const r = canvas.getBoundingClientRect(); pt.sx = e.clientX - r.left; pt.sy = e.clientY - r.top;
  const dx = pt.sx - pt.startX, dy = pt.sy - pt.startY, len = Math.hypot(dx, dy);
  if (len > 16) {
    game.pendingStopReport = null;
    if (pt.holdTimer) { clearTimeout(pt.holdTimer); pt.holdTimer = null; }
  }

  const isPenalty = game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY';
  const isCorner = game.state === 'SET_PIECE' && game.setPieceType === 'CORNER';
  const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);

  if (pt.mateId && !isPenalty && !isCorner && !pt.isHoldSprint && owner && game.ball.ownerTeam === 'home') {
    if (game.shotPreview && game.shotPreview.pointerId === e.pointerId) game.shotPreview = null;
    const mate = game.home.find((m) => !m.hidden && m.id === pt.mateId);
    if (mate && len >= 22 && !game.tuto.active) {
      const thr = computeThroughSwipeWorld(mate, dx, dy);
      game.throughPreview = { pointerId: e.pointerId, mateId: mate.id, targetX: thr.targetX, targetY: thr.targetY };
    } else if (game.throughPreview && game.throughPreview.pointerId === e.pointerId) {
      game.throughPreview = null;
    }
    return;
  }

  if (game.throughPreview && game.throughPreview.pointerId === e.pointerId) game.throughPreview = null;

  if (!isCorner && !pt.isHoldSprint && owner && game.ball.ownerTeam === 'home' && isSwipeAimedAtGoal(owner, dx, dy, isPenalty)) {
    game.shotPreview = {
      pointerId: e.pointerId,
      dx,
      dy,
      aimY: computeShotAimY(owner, dx, dy),
      power: clamp((len - 18) / 145, 0.2, 1.0),
    };
  } else if (game.shotPreview && game.shotPreview.pointerId === e.pointerId) {
    game.shotPreview = null;
  }
});

function clearPointer(pointerId) {
  const pt = game.activePointers.get(pointerId);
  if (pt?.holdTimer) clearTimeout(pt.holdTimer);
  game.activePointers.delete(pointerId);
  if (game.shotPreview && game.shotPreview.pointerId === pointerId) game.shotPreview = null;
  if (game.throughPreview && game.throughPreview.pointerId === pointerId) game.throughPreview = null;
}

canvas.addEventListener('pointercancel', (e) => {
  const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);
  if (owner) owner.sprintHeld = false;
  clearPointer(e.pointerId);
});

canvas.addEventListener('pointerup', (e) => {
  const pt = game.activePointers.get(e.pointerId);
  if (pt?.holdTimer) clearTimeout(pt.holdTimer);
  game.activePointers.delete(e.pointerId);
  if (game.shotPreview && game.shotPreview.pointerId === e.pointerId) game.shotPreview = null;
  if (game.throughPreview && game.throughPreview.pointerId === e.pointerId) game.throughPreview = null;
  if (!pt) return;
  if (game.inputLockTimer > 0 || game.pendingSetPiece || game.pendingLoss) {
    game.activePointers.clear(); game.shotPreview = null; game.throughPreview = null; return;
  }
  const dx = pt.sx - pt.startX, dy = pt.sy - pt.startY, len = Math.hypot(dx, dy);
  const owner = game.home.find((m) => !m.hidden && m.id === game.ball.ownerId);

  if (owner) {
    owner.sprintHeld = false;
    if (pt.isHoldSprint) { game.selectedMateId = null; return; }
    const isPenalty = game.state === 'SET_PIECE' && game.setPieceType === 'PENALTY';
    const isCorner = game.state === 'SET_PIECE' && game.setPieceType === 'CORNER';

    if (isCorner) {
      if (pt.mateId) {
        const mate = game.home.find((m) => !m.hidden && m.id === pt.mateId);
        if (mate) doDirectPass(mate, true);
      }
      game.selectedMateId = null; return;
    }

    if (pt.mateId && !isPenalty) {
      const mate = game.home.find((m) => !m.hidden && m.id === pt.mateId);
      if (mate) {
        if (len >= 22 && !game.tuto.active) {
          game.pendingPass = null;
          const thr = computeThroughSwipeWorld(mate, dx, dy);
          doDirectPass(mate, false, thr);
        } else if (game.pendingPass && game.pendingPass.mateId === mate.id) {
          game.pendingPass = null;
          doDirectPass(mate, true);
        } else {
          if (game.pendingPass) {
            const prevMate = game.home.find((m) => !m.hidden && m.id === game.pendingPass.mateId);
            game.pendingPass = null;
            if (prevMate) doDirectPass(prevMate, false);
          }
          game.pendingPass = { mateId: mate.id, timer: 0.24 };
        }
      }
      game.selectedMateId = null; return;
    }

    if (!isPenalty && len < 20) {
      const curTutoId = game.tuto.active ? TUTO_STEPS[game.tuto.stepIdx]?.id : null;
      if (curTutoId !== 'SPRINT') {
        owner.stopped = !owner.stopped; owner.autoRun = false;
        if (owner.stopped) {
          sfx.control(); spawnParticles(owner.x, owner.y, 5, 'rgba(220,235,205,0.7)');
          if (game.tuto.active) game.pendingStopReport = { timer: 0.16 };
        }
      }
      game.selectedMateId = null; return;
    }

    if (isSwipeAimedAtGoal(owner, dx, dy, isPenalty)) {
      doShotFromSwipe(dx, dy, len);
    } else if (!isPenalty && Math.abs(dx) > 16 && len >= 24) {
      doDribble(dx > 0 ? 1 : -1);
    }
  }
  game.selectedMateId = null;
});

/* =========================================================================
   SÉLECTION D'ÉQUIPES (MATCH RAPIDE) & INITIALISATION
   ========================================================================= */
const picker = { side: 'home', mode: 'NATIONS', country: 'ALL', div: 'ALL', query: '' };
const normTxt = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function selectTeamForSide(side, teamId) {
  const t = getTeamById(teamId);
  if (!t) return;
  if (side === 'home') {
    game.homeTeamId = t.id; game.homeFormation = t.formation; game.homeStratIdx = t.stratIdx;
    game.homeSquad = buildSquadFromPreset(t.id, 'home');
  } else {
    game.awayTeamId = t.id; game.awayFormation = t.formation; game.awayStratIdx = t.stratIdx;
    game.awaySquad = buildSquadFromPreset(t.id, 'away');
  }
  syncHudControls(); renderTeamPicker();
}

function getFilteredPickerTeams() {
  if (picker.mode === 'NATIONS') return Object.values(PRESET_TEAMS);
  const q = normTxt(picker.query.trim());
  return CLUB_LIST.filter((c) => {
    if (picker.country !== 'ALL' && c.country !== picker.country) return false;
    if (picker.div !== 'ALL' && String(c.div) !== picker.div) return false;
    if (q && !normTxt(c.name).includes(q) && !normTxt(c.short).includes(q)) return false;
    return true;
  }).sort((a, b) => (b.rep - a.rep) || a.name.localeCompare(b.name, 'fr'));
}

function renderPickerList() {
  const listEl = document.getElementById('pickerList'), countEl = document.getElementById('pickerCount');
  if (!listEl) return;
  const teams = getFilteredPickerTeams();
  const activeId = picker.side === 'home' ? game.homeTeamId : game.awayTeamId;
  const sideCls = picker.side === 'home' ? 'sel-home' : 'sel-away';
  if (countEl) countEl.textContent = `${teams.length} équipe(s) · clique pour définir ${picker.side === 'home' ? 'Domicile' : 'Extérieur'}`;
  listEl.innerHTML = '';
  if (!teams.length) { listEl.innerHTML = '<div style="text-align:center;font-size:11px;opacity:0.7;padding:14px;">Aucun club trouvé.</div>'; return; }
  teams.forEach((t) => {
    const isClub = Boolean(t.country);
    const meta = isClub ? `${COUNTRIES[t.country]?.flag || ''} ${COUNTRIES[t.country]?.name || ''} · D${t.div} · ${t.short}` : t.style;
    const rating = isClub ? t.rep : getTeamAvgOvr(t);
    const card = document.createElement('div');
    card.className = `team-card ${activeId === t.id ? sideCls : ''}`;
    card.innerHTML = `<div><strong>${t.name}</strong><span>${meta}</span></div><span class="qm-card-right"><span class="qm-ovr">${rating}</span><span class="kit-dots"><i class="kit-dot" style="background:${t.homeKit.shirt};"></i><i class="kit-dot" style="background:${t.awayKit.shirt};"></i></span></span>`;
    card.onclick = () => selectTeamForSide(picker.side, t.id);
    listEl.appendChild(card);
  });
}

function initTeamPickerControls() {
  const nBtn = document.getElementById('modeNationsBtn'), cBtn = document.getElementById('modeClubsBtn');
  if (nBtn) nBtn.textContent = `Sélections (${Object.keys(PRESET_TEAMS).length})`;
  if (cBtn) cBtn.textContent = `Clubs (${CLUB_LIST.length})`;
  const cSel = document.getElementById('clubCountrySel');
  if (cSel && !cSel.options.length) {
    cSel.innerHTML = '<option value="ALL">Tous les pays</option>' + COUNTRY_ORDER.map((cid) => `<option value="${cid}">${COUNTRIES[cid].flag} ${COUNTRIES[cid].name}</option>`).join('');
    cSel.onchange = () => { picker.country = cSel.value; renderPickerList(); };
  }
  const dSel = document.getElementById('clubDivSel'); if (dSel) dSel.onchange = () => { picker.div = dSel.value; renderPickerList(); };
  const search = document.getElementById('clubSearchInput'); if (search) search.oninput = () => { picker.query = search.value; renderPickerList(); };
  const pH = document.getElementById('pickHomeBtn'), pA = document.getElementById('pickAwayBtn');
  if (pH) pH.onclick = () => { picker.side = 'home'; renderTeamPicker(); };
  if (pA) pA.onclick = () => { picker.side = 'away'; renderTeamPicker(); };
  if (nBtn) nBtn.onclick = () => { picker.mode = 'NATIONS'; renderTeamPicker(); };
  if (cBtn) cBtn.onclick = () => { picker.mode = 'CLUBS'; renderTeamPicker(); };
  const swap = document.getElementById('swapTeamsBtn');
  if (swap) swap.onclick = () => {
    [game.homeTeamId, game.awayTeamId] = [game.awayTeamId, game.homeTeamId];
    [game.homeFormation, game.awayFormation] = [game.awayFormation, game.homeFormation];
    [game.homeStratIdx, game.awayStratIdx] = [game.awayStratIdx, game.homeStratIdx];
    [game.homeSquad, game.awaySquad] = [game.awaySquad, game.homeSquad];
    syncHudControls(); renderTeamPicker();
  };
  const rnd = document.getElementById('randomMatchBtn');
  if (rnd) rnd.onclick = () => {
    let pool = getFilteredPickerTeams();
    if (pool.length < 2) pool = picker.mode === 'NATIONS' ? Object.values(PRESET_TEAMS) : CLUB_LIST;
    const i1 = Math.floor(Math.random() * pool.length);
    let i2 = Math.floor(Math.random() * (pool.length - 1));
    if (i2 >= i1) i2 += 1;
    selectTeamForSide('home', pool[i1].id);
    selectTeamForSide('away', pool[i2].id);
  };
}

function renderTeamPicker() {
  const pH = document.getElementById('pickHomeBtn'), pA = document.getElementById('pickAwayBtn');
  if (pH) pH.className = `qm-side-btn ${picker.side === 'home' ? 'active home' : ''}`;
  if (pA) pA.className = `qm-side-btn ${picker.side === 'away' ? 'active away' : ''}`;
  document.getElementById('modeNationsBtn')?.classList.toggle('active', picker.mode === 'NATIONS');
  document.getElementById('modeClubsBtn')?.classList.toggle('active', picker.mode === 'CLUBS');
  const filters = document.getElementById('clubFilters');
  if (filters) filters.style.display = picker.mode === 'CLUBS' ? 'grid' : 'none';

  const hp = getTeamMeta('home'), ap = getTeamMeta('away');
  const { homeKit, awayKit, awayUsesAlt } = resolveMatchKits(game.homeTeamId, game.awayTeamId);
  const hMeta = hp.country ? `${COUNTRIES[hp.country]?.flag || ''} D${hp.div} · ${hp.rep}` : (hp.homeKit?.name || 'Dom.');
  const aMeta = ap.country ? `${COUNTRIES[ap.country]?.flag || ''} D${ap.div} · ${ap.rep}` : (ap.homeKit?.name || 'Dom.');
  const hForm = (game.state === 'HALF_TIME' ? game.homeFormation : hp.formation) || game.homeFormation || '433';
  const aForm = (game.state === 'HALF_TIME' ? game.awayFormation : ap.formation) || game.awayFormation || '442';

  document.getElementById('matchupHero').innerHTML = `
    <div class="mh-side"><div class="mh-jersey" style="background:${homeKit.shirt};color:${homeKit.num};">${hp.short}</div><div><div class="mh-name">${hp.name}</div><div class="mh-meta">${hMeta} · ${hForm.replace('_DIAMOND',' ♦')}</div></div></div>
    <div class="mh-vs">VS</div>
    <div class="mh-side away"><div class="mh-jersey" style="background:${awayKit.shirt};color:${awayKit.num};">${ap.short}</div><div><div class="mh-name">${ap.name}</div><div class="mh-meta">${aMeta}${awayUsesAlt ? ' (Ext.)' : ''} · ${aForm.replace('_DIAMOND',' ♦')}</div></div></div>`;

  document.getElementById('homeRosterBox').innerHTML = `<div style="font-weight:900;color:var(--gold);margin-bottom:3px;">${hp.name}</div>` + game.home.map((p) => `<div class="squad-row"><span>#${p.num} ${p.name}</span><span>${p.ovr}</span></div>`).join('');
  document.getElementById('awayRosterBox').innerHTML = `<div style="font-weight:900;color:#fca5a5;margin-bottom:3px;">${ap.name}</div>` + game.away.map((p) => `<div class="squad-row"><span>#${p.num} ${p.name}</span><span>${p.ovr}</span></div>`).join('');

  if (game.state !== 'HALF_TIME') renderPickerList();
}

bindGameplayHooks({
  showTutoModal,
  reportTutoAction,
  openOverlay,
  onQuickSubPrompt: showQuickSubPrompt,
});
initTeamPickerControls();
renderTeamPicker();
syncHudControls();
syncSettingsUi();

document.getElementById('quickMatchBtn').onclick = () => openTeamSelect();
document.getElementById('openTutoBtn').onclick = () => startTutorial();
document.getElementById('homeSettingsBtn').onclick = () => openSettingsModal();
document.getElementById('ovSettingsBtn').onclick = () => openSettingsModal();
document.getElementById('pauseSettingsBtn').onclick = () => openSettingsModal();
document.getElementById('closeSettingsBtn').onclick = () => closeSettingsModal();
document.getElementById('defModePitchBtn').onclick = () => { settings.defMode = 'PITCH'; saveSettings(settings); syncSettingsUi(); };
document.getElementById('defModeTickerBtn').onclick = () => { settings.defMode = 'TICKER'; saveSettings(settings); syncSettingsUi(); };
document.getElementById('setSoundOnBtn').onclick = () => { sfx.setEnabled(true); syncSettingsUi(); };
document.getElementById('setSoundOffBtn').onclick = () => { sfx.setEnabled(false); syncSettingsUi(); };

document.getElementById('tutoExitBtn').onclick = () => {
  if (game.tutoMatch.active) { game.tutoMatch.active = false; document.getElementById('tutoStepHud').classList.remove('show'); }
  else showHomeScreen();
};
document.getElementById('tutoModalQuitBtn').onclick = () => showHomeScreen();
document.getElementById('ovBackHomeBtn').onclick = () => showHomeScreen();
document.getElementById('pauseBtn').onclick = () => openPauseMenu();
document.getElementById('resumeBtn').onclick = () => closePauseMenu();
document.getElementById('openTacticsBtn').onclick = () => openTacticsDrawer('PAUSE');
document.getElementById('closeTacticsBtn').onclick = () => {
  document.getElementById('tacticsDrawer').classList.remove('open');
  if (tacticsReturnTo === 'HALF_TIME') document.getElementById('overlay').classList.add('open');
  else document.getElementById('pauseMenu').classList.add('open');
};
document.getElementById('applySubBtn').onclick = () => {
  const { pitchIdx, benchIdx } = game.subPick;
  if (pitchIdx === null || benchIdx === null) return;
  doMatchSubSwap(pitchIdx, benchIdx);
};
document.getElementById('restartMatchBtn').onclick = () => restartFullMatch();
document.getElementById('homeScreenBtn').onclick = () => showHomeScreen();
document.getElementById('ovBtn').onclick = () => {
  if (game.state === 'PRE_MATCH' || game.state === 'FULL_TIME') {
    game.score = { home: 0, away: 0 }; game.matchScorers = []; game.wave = 0; game.lastSetPieceWave = -3;
    game.homeSquad = buildSquadFromPreset(game.homeTeamId, 'home');
    game.awaySquad = buildSquadFromPreset(game.awayTeamId, 'away');
    startHalf(1);
  } else { startHalf(2); }
};

initCareerUI({
  container: document.getElementById('careerScreen'),
  onPlayMatch: ({ homePayload, awayPayload, fixture }) => {
    const userPayload = fixture.isHome ? homePayload : awayPayload;
    const oppPayload = fixture.isHome ? awayPayload : homePayload;
    game.careerFixture = fixture;
    game.weather = fixture.weather || 'CLEAR';
    game.careerMeta = { home: userPayload, away: oppPayload };
    game.matchScorers = [];
    document.getElementById('homeScreen').classList.remove('open');
    game.homeTeamId = userPayload.id; game.awayTeamId = oppPayload.id;
    game.homeFormation = userPayload.formation; game.awayFormation = oppPayload.formation;
    game.homeStratIdx = userPayload.stratIdx; game.awayStratIdx = oppPayload.stratIdx;
    game.homeSquad = buildCareerSquad(userPayload, 'home');
    game.awaySquad = buildCareerSquad(oppPayload, 'away');
    game.score = { home: 0, away: 0 }; game.wave = 0; game.lastSetPieceWave = -3;
    startHalf(1);
  },
  onClose: () => {
    game.careerFixture = null; game.careerMeta = null; game.weather = 'CLEAR'; game.matchScorers = []; game.shootout = null;
    showHomeScreen();
  },
});

document.getElementById('careerBtn')?.addEventListener('click', () => { openCareerScreen(); });

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  step(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
