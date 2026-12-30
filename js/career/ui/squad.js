import { FORMATIONS_LIST, STRATEGIES_LIST, generatePlayerStatCaps, computeTeamOvr } from '../generator.js';
import { COACH_ROLES, ensureClubStaff } from '../staff.js';
import {
  swapSquadPlayers,
  setClubTactics,
  setTrainingPlan,
  setFocusPlayer,
  getRenewalCost,
  renewPlayerContract,
  saveActiveCareer,
} from '../state.js';
import {
  getScoutsRemaining,
  getScoutedOvrDisplay,
  isTransferWindowOpen,
  isPlayerRevealed,
  getLoanEligibility,
  getBaseLoanFee,
  getReleaseCompensation,
  scoutPlayer,
  buyPlayer,
  signFreeAgent,
  releasePlayer,
  exerciseLoanOption,
  loanOutPlayer,
} from '../market.js';
import { esc, fmtMoney, posGroup, ovrClass, statTone } from './helpers.js';
import { getTraitMeta } from '../traits.js';

const TRAIN_CARDS = [
  { key: 'BALANCED', icon: '⚖️', label: 'Équilibré', desc: 'Tous les attributs · +6% forme' },
  { key: 'ATTACK', icon: '⚽', label: 'Offensif', desc: 'Tirs, passes, appels · +6% forme' },
  { key: 'DEFENSE', icon: '🛡️', label: 'Défensif', desc: 'Placement, marquage · +6% forme' },
  { key: 'FITNESS', icon: '⚡', label: 'Physique', desc: 'Vitesse & Force · -4% forme' },
  { key: 'TACTICAL', icon: '📋', label: 'Tactique', desc: 'Accélère le rodage tactique' },
  { key: 'REST', icon: '🔋', label: 'Repos', desc: '+16% forme · +2% moral' },
];

export const PITCH_LAYOUTS = {
  '433': [
    ['GK', 50, 89], ['DG', 17, 73], ['DC', 38, 75], ['DC', 62, 75], ['DD', 83, 73],
    ['MC', 26, 51], ['MDC', 50, 57], ['MC', 74, 51],
    ['AG', 18, 28], ['BU', 50, 17], ['AD', 82, 28],
  ],
  '442': [
    ['GK', 50, 89], ['DG', 17, 73], ['DC', 38, 75], ['DC', 62, 75], ['DD', 83, 73],
    ['MG', 16, 48], ['MC', 38, 52], ['MC', 62, 52], ['MD', 84, 48],
    ['BU', 36, 20], ['BU', 64, 20],
  ],
  '532': [
    ['GK', 50, 89], ['DG', 13, 66], ['DC', 31, 76], ['DC', 50, 78], ['DC', 69, 76], ['DD', 87, 66],
    ['MC', 28, 49], ['MDC', 50, 55], ['MC', 72, 49],
    ['BU', 36, 19], ['BU', 64, 19],
  ],
  '4231': [
    ['GK', 50, 89], ['DG', 17, 73], ['DC', 38, 75], ['DC', 62, 75], ['DD', 83, 73],
    ['MDC', 35, 58], ['MDC', 65, 58],
    ['MOC', 50, 38], ['AG', 18, 30], ['BU', 50, 16], ['AD', 82, 30],
  ],
  '541': [
    ['GK', 50, 89], ['DG', 13, 68], ['DC', 31, 77], ['DC', 50, 79], ['DC', 69, 77], ['DD', 87, 68],
    ['MG', 16, 47], ['MC', 38, 52], ['MC', 62, 52], ['MD', 84, 47],
    ['BU', 50, 19],
  ],
  '442_DIAMOND': [
    ['GK', 50, 89], ['DG', 17, 73], ['DC', 38, 75], ['DC', 62, 75], ['DD', 83, 73],
    ['MDC', 50, 61], ['MC', 24, 48], ['MC', 76, 48], ['MOC', 50, 35],
    ['BU', 36, 18], ['BU', 64, 18],
  ],
  '415': [
    ['GK', 50, 89], ['DG', 17, 73], ['DC', 38, 75], ['DC', 62, 75], ['DD', 83, 73],
    ['MDC', 50, 57],
    ['MC', 24, 38], ['MC', 76, 38],
    ['AG', 15, 19], ['BU', 50, 13], ['AD', 85, 19],
  ],
};

function isSlotMatch(pos, slotLabel) {
  if (pos === slotLabel) return true;
  if (slotLabel === 'MG' && pos === 'AG') return true;
  if (slotLabel === 'MD' && pos === 'AD') return true;
  return false;
}

/**
 * Rendu réutilisable du terrain (11 titulaires) + banc horizontal.
 * Utilisé pour son propre club (avec swap / drag & drop) et pour l'inspection des autres clubs.
 */
export function renderPitchVisual(club, { editable = false, pickSwapIdx = null, userClub = null } = {}) {
  const layout = PITCH_LAYOUTS[club.form] || PITCH_LAYOUTS['433'];
  const xi = club.roster.slice(0, 11);
  const bench = club.roster.slice(11);
  const shirt = club.homeKit?.shirt || '#1d4ed8';
  const numCol = club.homeKit?.num || '#ffffff';

  const pitchHtml = `
    <div class="cr-pitch">
      <div class="cr-pitch-line-mid"></div>
      <div class="cr-pitch-circle"></div>
      <div class="cr-pitch-box top"></div>
      <div class="cr-pitch-6m top"></div>
      <div class="cr-pitch-box bot"></div>
      <div class="cr-pitch-6m bot"></div>
      ${xi.map((p, idx) => {
        const [slotLabel, leftPct, topPct] = layout[idx] || ['MC', 50, 50];
        const fit = p.fit ?? 100;
        const fitCol = fit >= 78 ? 'good' : fit >= 58 ? 'warn' : 'low';
        const isGk = idx === 0;
        const bg = isGk ? '#f59e0b' : shirt;
        const fg = isGk ? '#111827' : numCol;
        const shortName = p.n.split(' ').slice(-1)[0];
        const flag = p.inj > 0 ? '🚑' : p.sus > 0 ? '🟥' : '';
        const mismatch = !isSlotMatch(p.pos, slotLabel);
        const roleTxt = mismatch ? `${slotLabel} (${p.pos})` : slotLabel;
        const rev = editable || isPlayerRevealed(p);
        const ovrTxt = rev ? `${p.ovr}` : getScoutedOvrDisplay(p, userClub || club);
        const attrs = editable
          ? `data-swap="${idx}" draggable="true"`
          : `data-detail="${p.id}"`;
        return `
          <div class="cr-node ${editable && pickSwapIdx === idx ? 'picked' : ''}" ${attrs} style="left:${leftPct}%;top:${topPct}%;">
            <span class="cr-node-jersey" style="background:${bg};color:${fg};">
              ${p.num}
              <span class="cr-node-ovr">${ovrTxt}</span>
              ${flag ? `<span class="cr-node-flag">${flag}</span>` : ''}
            </span>
            <span class="cr-node-name" data-detail="${p.id}" title="Voir la fiche">${esc(shortName)}</span>
            <span class="cr-node-role ${mismatch ? 'warn' : ''}">${roleTxt}</span>
            ${editable ? `<span class="cr-node-fit"><i class="${fitCol}" style="width:${fit}%;"></i></span>` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;

  const benchHtml = `
    <div class="cr-sub-head">
      <span>Remplaçants (${bench.length}) — glisser →</span>
      <span>${club.roster.length} joueurs</span>
    </div>
    <div class="cr-bench-strip">
      ${bench.map((p, bi) => {
        const idx = 11 + bi;
        const fit = p.fit ?? 100;
        const fitCol = fit >= 78 ? 'good' : fit >= 58 ? 'warn' : 'low';
        const shortName = p.n.split(' ').slice(-1)[0];
        const rev = editable || isPlayerRevealed(p);
        const ovrTxt = rev ? `${p.ovr}` : getScoutedOvrDisplay(p, userClub || club);
        const attrs = editable
          ? `data-swap="${idx}" draggable="true"`
          : `data-detail="${p.id}"`;
        return `
          <div class="cr-bench-card ${editable && pickSwapIdx === idx ? 'picked' : ''}" ${attrs}>
            <div class="cr-bench-top">
              <span class="cr-pos ${posGroup(p.pos)}" style="width:28px;font-size:9px;">${p.pos}</span>
              <span class="cr-ovr-pill ${rev ? ovrClass(p.ovr) : 'fog'}" style="min-width:24px;font-size:10px;padding:2px 4px;">${ovrTxt}</span>
            </div>
            <div class="cr-bench-name" data-detail="${p.id}" title="Voir la fiche">#${p.num} ${esc(shortName)}</div>
            ${editable ? `<div class="cr-fit" style="width:100%;"><i class="${fitCol}" style="width:${fit}%;"></i></div>` : ''}
            <div class="cr-meta" style="font-size:9px;">${p.inj > 0 ? `🚑 ${p.inj}s` : p.sus > 0 ? '🟥 susp.' : `${editable ? `${fit}% · ` : ''}${p.age}a`}</div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  return `${pitchHtml}${benchHtml}`;
}

function findPlayerAnywhere(career, userClub, playerId) {
  const mine = userClub?.roster?.find((x) => x.id === playerId);
  if (mine) return { player: mine, club: userClub, isMine: true, isFree: false };

  if (Array.isArray(career?.freeAgents)) {
    const fa = career.freeAgents.find((x) => x.id === playerId);
    if (fa) return { player: fa, club: null, isMine: false, isFree: true };
  }

  for (const c of Object.values(career?.clubs || {})) {
    if (c.id === userClub?.id) continue;
    const found = c.roster?.find((x) => x.id === playerId);
    if (found) return { player: found, club: c, isMine: false, isFree: false };
  }
  return null;
}

function renderCompoSubTab(career, club, ui) {
  const pickedPlayer = ui.pickSwapIdx !== null ? club.roster[ui.pickSwapIdx] : null;

  return `
    ${pickedPlayer ? `
      <div class="cr-sel-bar">
        <div class="cr-sel-bar-info">
          <strong>#${pickedPlayer.num} ${esc(pickedPlayer.n)} (${pickedPlayer.pos} · ${pickedPlayer.ovr})</strong>
          <span>Touche un autre joueur pour permuter</span>
        </div>
        <div class="cr-actions-inline">
          <button class="cr-btn-ghost xs" data-detail="${pickedPlayer.id}">Fiche</button>
          <button class="cr-btn-ghost xs" id="crCancelSwapBtn">✕</button>
        </div>
      </div>
    ` : `<div class="cr-meta" style="padding:0 2px;">Glisse-dépose (ou touche 2 joueurs) pour permuter · touche un <b>nom</b> pour ouvrir sa fiche.</div>`}

    ${renderPitchVisual(club, { editable: true, pickSwapIdx: ui.pickSwapIdx, userClub: club })}

    <div class="cr-panel" style="margin-top:4px;">
      <div class="cr-kv" style="margin-bottom:4px;">
        <label class="cr-lbl" style="margin:0;">Formation (${club.adaptLeft > 0 ? `rodage ${club.adaptLeft}m` : 'maîtrisée'})</label>
        <span class="cr-badge gold">OVR XI : ${computeTeamOvr(club)}</span>
      </div>
      <div class="cr-pill-row">
        ${FORMATIONS_LIST.map((f) => `<button class="cr-pill ${club.form === f.id ? 'active' : ''}" data-form="${f.id}">${f.label}</button>`).join('')}
      </div>
      <label class="cr-lbl" style="margin-top:8px;">Stratégie</label>
      <div class="cr-pill-row">
        ${STRATEGIES_LIST.map((s, idx) => `<button class="cr-pill ${club.stratIdx === idx ? 'active' : ''}" data-strat="${idx}">${s.label}</button>`).join('')}
      </div>
    </div>
  `;
}

function renderRosterSubTab(career, club) {
  return `
    <div class="cr-meta" style="padding:0 2px;">Touche un joueur pour sa fiche · ★ = focus · 🏷️ = sur liste des transferts</div>
    <div class="cr-stack">
      ${club.roster.map((p, idx) => {
        const isFocus = career.focusPlayerId === p.id;
        const con = p.con ?? 2;
        const lowCon = !p.onLoanFrom && con <= 1;
        const tm = getTraitMeta(p.trait);
        return `
          <div class="cr-prow ${idx === 10 ? 'xi-sep' : ''}" data-detail="${p.id}">
            <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
            <div class="cr-grow">
              <div class="cr-pname">
                #${p.num} ${esc(p.n)}
                ${tm ? `<span title="${esc(tm.label)}">${tm.icon}</span>` : ''}
                ${p.transferListed ? `<span class="cr-tag warn">🏷️ En vente</span>` : ''}
                ${lowCon ? `<span class="cr-tag red">${con}a</span>` : ''}
                ${p.onLoanFrom ? `<span class="cr-tag warn">Prêt</span>` : ''}
              </div>
              <div class="cr-pmeta">
                <span>${p.age}a</span>
                <span>${fmtMoney(p.val)}</span>
                <span>${fmtMoney(p.sal)}/s</span>
                <span>Moral ${p.mor ?? 75}%</span>
              </div>
            </div>
            ${!p.onLoanFrom ? `<button class="cr-btn-ghost xs" data-tlist="${p.id}" title="Liste des transferts">${p.transferListed ? '🏷️' : '＋🏷️'}</button>` : ''}
            <button class="cr-star ${isFocus ? 'on' : ''}" data-focus="${p.id}" title="Focus entraînement">${isFocus ? '★' : '☆'}</button>
            <span class="cr-ovr-pill ${ovrClass(p.ovr)}">${p.ovr}</span>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderTrainSubTab(career, club) {
  ensureClubStaff(club);
  const trainLvl = club.infra?.training || 1;
  const trainCond = club.infraCond?.training ?? 100;
  const condCls = trainCond <= 35 ? 'neg' : trainCond <= 65 ? '' : 'pos';
  const focusP = career.focusPlayerId ? club.roster.find((x) => x.id === career.focusPlayerId) : null;
  const plan = career.trainingPlan || 'BALANCED';

  return `
    <div class="cr-panel">
      <label class="cr-lbl">Programme hebdomadaire</label>
      <div class="cr-train-grid">
        ${TRAIN_CARDS.map((t) => `
          <button type="button" class="cr-train-card ${plan === t.key ? 'active' : ''}" data-train="${t.key}">
            <strong>${t.icon} ${t.label}</strong>
            <span>${t.desc}</span>
          </button>
        `).join('')}
      </div>
    </div>

    <div class="cr-panel">
      <div class="cr-kv" style="margin-bottom:6px;">
        <label class="cr-lbl" style="margin:0;">Entraîneurs en poste</label>
        <button class="cr-btn-ghost xs" id="crGoStaffBtn">Gérer le staff →</button>
      </div>
      <div class="cr-stack">
        ${COACH_ROLES.map((r) => {
          const lvl = club.staff?.coaches?.[r.key] || 0;
          const name = club.staff?.coachNames?.[r.key] || '';
          const bonusPct = lvl > 0 ? Math.round((r.progBonus[lvl - 1] || 0) * 100) : 0;
          return `
            <div class="cr-kv">
              <span><b>${esc(r.label)}</b> ${lvl > 0 ? `· ${esc(name)}` : '<span class="cr-meta">(poste vacant)</span>'}</span>
              ${lvl > 0 ? `<span class="cr-staff-badge">N${lvl}/5 · +${bonusPct}%</span>` : `<span class="cr-badge">Libre</span>`}
            </div>
          `;
        }).join('')}
      </div>
    </div>

    <div class="cr-panel">
      <label class="cr-lbl">Centre d'entraînement & Focus</label>
      <div class="cr-kv"><span>Niveau du centre</span><strong>Niv. ${trainLvl}/5 (+${trainLvl * 12}% prog.)</strong></div>
      <div class="cr-kv"><span>État des installations</span><strong class="${condCls}">${trainCond}%</strong></div>
      <div class="cr-kv">
        <span>Joueur en focus (×2,2)</span>
        ${focusP
          ? `<span class="cr-actions-inline"><strong>${esc(focusP.n)}</strong><button class="cr-btn-ghost xs" data-focus="${focusP.id}">Retirer</button></span>`
          : `<span class="cr-meta">Aucun (clique ☆ dans Effectif)</span>`}
      </div>
    </div>
  `;
}

function renderContractsSubTab(club) {
  const sorted = [...club.roster].sort((a, b) => (a.con ?? 0) - (b.con ?? 0) || (b.ovr - a.ovr));
  return `
    <div class="cr-meta" style="padding:0 2px;">Triés par durée de contrat restante · touche un joueur pour prolonger ou résilier.</div>
    <div class="cr-stack">
      ${sorted.map((p) => {
        const con = p.con ?? 0;
        const low = !p.onLoanFrom && con <= 1;
        return `
          <div class="cr-card" style="cursor:pointer;" data-detail="${p.id}">
            <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
            <div class="cr-grow">
              <strong>#${p.num} ${esc(p.n)} <span class="cr-ovr-pill ${ovrClass(p.ovr)}">${p.ovr}</span></strong>
              <span class="cr-meta">${fmtMoney(p.sal)}/sem · ${p.onLoanFrom ? 'En prêt' : `${con} an${con > 1 ? 's' : ''} restant${con > 1 ? 's' : ''}`}</span>
            </div>
            ${low ? `<span class="cr-badge loss">À prolonger</span>` : `<span class="cr-badge">${con}a</span>`}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderSquadTab(career, club, ui) {
  const sub = ui.squadSubTab || 'COMPO';
  let inner = '';
  if (sub === 'COMPO') inner = renderCompoSubTab(career, club, ui);
  else if (sub === 'ROSTER') inner = renderRosterSubTab(career, club);
  else if (sub === 'TRAIN') inner = renderTrainSubTab(career, club);
  else inner = renderContractsSubTab(club);

  return `
    <div class="cr-seg">
      <button class="${sub === 'COMPO' ? 'active' : ''}" data-sqsub="COMPO">Compo</button>
      <button class="${sub === 'ROSTER' ? 'active' : ''}" data-sqsub="ROSTER">Effectif</button>
      <button class="${sub === 'TRAIN' ? 'active' : ''}" data-sqsub="TRAIN">Entraîn.</button>
      <button class="${sub === 'CONTRACTS' ? 'active' : ''}" data-sqsub="CONTRACTS">Contrats</button>
    </div>
    ${inner}
  `;
}

export function renderPlayerModal(career, userClub, ui) {
  if (!ui.detailPlayerId) return '';
  const found = findPlayerAnywhere(career, userClub, ui.detailPlayerId);
  if (!found) { ui.detailPlayerId = null; return ''; }

  const { player: p, club: ownerClub, isMine, isFree } = found;
  const st = Array.isArray(p.st) ? p.st : [60, 60, 60, 60, 60];
  const stMax = Array.isArray(p.stMax) && p.stMax.length >= 5
    ? p.stMax
    : generatePlayerStatCaps(p.pos || 'MC', st, p.ovr, p.pot);
  const gs = Array.isArray(p.gs) ? p.gs : [0, 0, 0, 0, 0, 0, 0];
  const isGk = p.pos === 'GK';
  const revealed = isMine || p.known || (p.sc || 0) >= 100;
  const ovrTxt = revealed ? `${p.ovr}` : getScoutedOvrDisplay(p, userClub);
  const traitMeta = revealed ? getTraitMeta(p.trait) : null;
  const statRows = isGk
    ? [['Gardien', st[4], stMax[4]], ['Offensif', st[2], stMax[2]], ['Force', st[1], stMax[1]], ['Vitesse', st[0], stMax[0]], ['Défense', st[3], stMax[3]]]
    : [['Vitesse', st[0], stMax[0]], ['Force', st[1], stMax[1]], ['Offensif', st[2], stMax[2]], ['Défense', st[3], stMax[3]]];
  const con = p.con ?? 2;
  const mor = p.mor ?? 75;
  const fit = p.fit ?? 100;
  const open = isTransferWindowOpen(career);

  let footerHtml = '';
  if (isMine) {
    const isFocus = career.focusPlayerId === p.id;
    const baseRenewCost = getRenewalCost(p);
    const canRenew = !p.onLoanFrom && con < 5;
    const maxAddYears = Math.max(0, 5 - con);
    const releaseComp = getReleaseCompensation(p);
    const confirmingRelease = ui.confirmReleaseId === p.id;

    footerHtml = `
      ${p.onLoanFrom && p.loanOption ? `
        <button class="cr-btn-gold full" id="crExerciseOptBtn">Lever l'option d'achat (${fmtMoney(p.loanOption)})</button>
      ` : ''}
      ${canRenew ? `
        <div class="cr-panel" style="margin:6px 0;">
          <label class="cr-lbl">Prolonger le contrat (actuel : ${con} an${con > 1 ? 's' : ''})</label>
          <div class="cr-pill-row">
            ${[1, 2, 3].filter((y) => y <= maxAddYears).map((y) => `
              <button class="cr-btn-primary xs" data-renew-yrs="${y}">+${y} an${y > 1 ? 's' : ''} (${fmtMoney(Math.round(baseRenewCost * (y / 2)))})</button>
            `).join('')}
          </div>
        </div>
      ` : ''}
      <div class="cr-row-2">
        <button class="cr-btn-ghost" id="crDetailFocusBtn">${isFocus ? '★ Retirer focus' : '☆ Focus entr.'}</button>
        ${!p.onLoanFrom ? `<button class="cr-btn-ghost" id="crDetailTlistBtn">${p.transferListed ? '🏷️ Retirer vente' : '🏷️ Mettre en vente'}</button>` : `<span class="cr-badge">En prêt</span>`}
      </div>
      ${!p.onLoanFrom && open ? `
        <button class="cr-btn-ghost full sm" id="crLoanOutBtn" style="margin-top:6px;">Envoyer en prêt cette saison</button>
      ` : ''}
      ${!p.onLoanFrom ? (confirmingRelease ? `
        <div class="cr-danger-box" style="margin-top:6px;">
          <div class="cr-meta">Résilier <b>${esc(p.n)}</b> ? Indemnité : <b class="neg">${fmtMoney(releaseComp)}</b>.</div>
          <div class="cr-row-2">
            <button class="cr-btn-ghost sm" id="crReleaseCancel">Annuler</button>
            <button class="cr-btn-danger sm" id="crReleaseConfirm">Confirmer</button>
          </div>
        </div>
      ` : `<button class="cr-btn-danger full sm" id="crReleaseAsk" style="margin-top:6px;">Résilier le contrat (${fmtMoney(releaseComp)})</button>`) : ''}
    `;
  } else {
    const scoutsLeft = getScoutsRemaining(career);
    const buyPrice = Math.round(((p.val || 0) * 1.1) / 10000) * 10000;
    const loanFee = getBaseLoanFee(p);
    const loanElig = (!isFree && ownerClub) ? getLoanEligibility(career, p, ownerClub) : { ok: false };
    const btns = [];
    if (!revealed) btns.push(`<button class="cr-btn-ghost" data-mscout="${p.id}" ${scoutsLeft <= 0 ? 'disabled' : ''}>👁️ Observer (${scoutsLeft})</button>`);
    if (isFree) btns.push(`<button class="cr-btn-primary" data-msign="${p.id}">Signer (gratuit)</button>`);
    else if (open && ownerClub) {
      btns.push(`<button class="cr-btn-primary" data-mbuy="${p.id}" data-from="${ownerClub.id}">Acheter (${fmtMoney(buyPrice)})</button>`);
      if (loanElig.ok) btns.push(`<button class="cr-btn-ghost" data-mloan-open="${p.id}" data-from="${ownerClub.id}">Prêt (~${fmtMoney(loanFee)})</button>`);
    }
    footerHtml = btns.length ? `<div class="${btns.length === 2 ? 'cr-row-2' : 'cr-stack'}">${btns.join('')}</div>` : '';
  }

  const subLine = isMine
    ? `${p.age} ans · ${p.onLoanFrom ? 'En prêt' : `Contrat ${con} an${con > 1 ? 's' : ''}`}`
    : `${p.age} ans · ${isFree ? 'Sans club' : esc(ownerClub?.name || '—')}${revealed ? '' : ' · Non observé'}`;

  return `
    <div class="cr-modal-bg top" id="crModalBackdrop">
      <div class="cr-modal">
        <div class="cr-head" style="padding-bottom:8px;">
          <div class="cr-head-brand">
            <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
            <div>
              <h2 style="font-size:16px;">#${p.num} ${esc(p.n)}</h2>
              <div class="cr-head-sub">${subLine}</div>
            </div>
          </div>
          <span class="cr-ovr-pill ${revealed ? ovrClass(p.ovr) : 'fog'}" style="font-size:14px;padding:4px 9px;">${ovrTxt}</span>
        </div>

        ${ui.detailNotice ? `<div class="cr-toast">${esc(ui.detailNotice)}</div>` : ''}

        ${isMine ? `
          <div class="cr-kpis">
            <div class="cr-kpi"><span>Forme</span><strong>${fit}%</strong></div>
            <div class="cr-kpi"><span>Moral</span><strong class="${mor >= 75 ? 'pos' : mor <= 45 ? 'neg' : ''}">${mor}%</strong></div>
            <div class="cr-kpi"><span>Salaire</span><strong>${fmtMoney(p.sal)}/s</strong></div>
          </div>
        ` : `
          <div class="cr-kpis">
            <div class="cr-kpi"><span>Âge</span><strong>${p.age} ans</strong></div>
            <div class="cr-kpi"><span>Valeur</span><strong>${isFree ? 'Libre' : fmtMoney(p.val)}</strong></div>
            <div class="cr-kpi"><span>Salaire</span><strong>${fmtMoney(p.sal)}/s</strong></div>
          </div>
        `}

        <div class="cr-panel">
          <label class="cr-lbl">Caractéristiques & plafond max</label>
          ${revealed ? `
            <div class="cr-stat-list">
              ${statRows.map(([lbl, val, cap]) => {
                const maxV = Math.max(val || 0, cap || 0);
                const hasRoom = maxV > (val || 0);
                return `
                  <div class="cr-stat-row">
                    <span>${lbl}</span>
                    <div class="cr-stat-bar"><i class="${statTone(val)}" style="width:${Math.min(100, Math.max(5, val || 0))}%;"></i></div>
                    <b>${val ?? '—'}${hasRoom ? `<small style="opacity:0.65;font-weight:600;">→${maxV}</small>` : ''}</b>
                  </div>
                `;
              }).join('')}
            </div>
          ` : `
            <div class="cr-fog-box">🔒 Attributs détaillés masqués. Utilise un crédit d'observation pour révéler <b>${esc(p.n)}</b>.</div>
          `}
        </div>

        <div class="cr-panel">
          <label class="cr-lbl">Statistiques & infos</label>
          ${traitMeta ? `
            <div class="cr-kv"><span>Trait (${traitMeta.tierLabel})</span><strong style="color:${traitMeta.tierColor};">${traitMeta.icon} ${esc(traitMeta.label)}</strong></div>
            <div class="cr-meta" style="margin:-2px 0 6px;">${esc(traitMeta.desc)}</div>
          ` : ''}
          <div class="cr-kv"><span>Matchs / Buts / Passes déc.</span><strong>${gs[0] || 0} m · ${gs[1] || 0} b · ${gs[2] || 0} pd</strong></div>
          <div class="cr-kv"><span>Cartons (saison)</span><span>🟨 ${gs[4] || 0} (${p.yc || 0}/5) · 🟥 ${gs[5] || 0}</span></div>
          ${isMine ? `<div class="cr-kv"><span>Valeur marchande</span><span>${fmtMoney(p.val)}</span></div>` : ''}
          ${p.inj > 0 ? `<div class="cr-kv"><span>Infirmerie</span><strong class="neg">🚑 ${p.inj} sem.</strong></div>` : ''}
          ${p.sus > 0 ? `<div class="cr-kv"><span>Statut</span><strong class="neg">🟥 Suspendu</strong></div>` : ''}
        </div>

        ${Array.isArray(p.hist) && p.hist.length ? `
          <div class="cr-panel">
            <label class="cr-lbl">Historique par saison</label>
            <div class="cr-note-list">
              ${p.hist.map((h) => `<div><b>S${h.s}</b> · ${esc(h.club)} (OVR ${h.ovr}) : ${h.mp}m · ${h.g}⚽ · ${h.a} PD</div>`).join('')}
            </div>
          </div>
        ` : ''}

        ${footerHtml}
        <button class="cr-btn-ghost full" id="crDetailClose" style="margin-top:6px;">Fermer</button>
      </div>
    </div>
  `;
}

export function bindSquadEvents(rootEl, ui, rerender) {
  rootEl.querySelectorAll('[data-sqsub]').forEach((b) => {
    b.onclick = () => { ui.squadSubTab = b.dataset.sqsub; ui.pickSwapIdx = null; rerender(); };
  });
  rootEl.querySelector('#crCancelSwapBtn')?.addEventListener('click', () => { ui.pickSwapIdx = null; rerender(); });
  rootEl.querySelector('#crGoStaffBtn')?.addEventListener('click', () => {
    ui.currentTab = 'CLUB';
    ui.clubSubTab = 'STAFF';
    rerender();
  });
  rootEl.querySelectorAll('[data-form]').forEach((b) => { b.onclick = () => { setClubTactics({ form: b.dataset.form }); rerender(); }; });
  rootEl.querySelectorAll('[data-strat]').forEach((b) => { b.onclick = () => { setClubTactics({ stratIdx: Number(b.dataset.strat) }); rerender(); }; });
  rootEl.querySelectorAll('[data-train]').forEach((b) => { b.onclick = () => { setTrainingPlan(b.dataset.train); rerender(); }; });
  rootEl.querySelectorAll('[data-focus]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); setFocusPlayer(b.dataset.focus); rerender(); }; });
  rootEl.querySelectorAll('[data-tlist]').forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const pid = b.dataset.tlist;
      const careerClub = rootEl._userClub;
      const p = careerClub?.roster?.find((x) => x.id === pid);
      if (p) {
        p.transferListed = !p.transferListed;
        await saveActiveCareer();
        rerender();
      }
    };
  });
  rootEl.querySelectorAll('[data-detail]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      ui.detailPlayerId = b.dataset.detail;
      ui.detailNotice = '';
      ui.confirmReleaseId = null;
      rerender();
    };
  });

  // Glisser-déposer (Drag & Drop) + clic classique pour permuter 2 joueurs
  let dragFromIdx = null;
  rootEl.querySelectorAll('[data-swap]').forEach((el) => {
    const idx = Number(el.dataset.swap);
    el.ondragstart = (e) => {
      dragFromIdx = idx;
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(idx));
      }
      el.classList.add('picked');
    };
    el.ondragend = () => {
      dragFromIdx = null;
      el.classList.remove('picked');
    };
    el.ondragover = (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    };
    el.ondrop = (e) => {
      e.preventDefault();
      const from = dragFromIdx !== null ? dragFromIdx : Number(e.dataTransfer?.getData('text/plain'));
      if (!Number.isNaN(from) && from !== idx) {
        swapSquadPlayers(from, idx);
        ui.pickSwapIdx = null;
        rerender();
      }
      dragFromIdx = null;
    };
    el.onclick = () => {
      if (ui.pickSwapIdx === null) ui.pickSwapIdx = idx;
      else if (ui.pickSwapIdx === idx) ui.pickSwapIdx = null;
      else { swapSquadPlayers(ui.pickSwapIdx, idx); ui.pickSwapIdx = null; }
      rerender();
    };
  });
}

export function bindPlayerModalEvents(rootEl, career, ui, rerender) {
  const backdrop = rootEl.querySelector('#crModalBackdrop');
  if (backdrop) {
    backdrop.onclick = (e) => {
      if (e.target === backdrop) { ui.detailPlayerId = null; ui.detailNotice = ''; ui.confirmReleaseId = null; rerender(); }
    };
  }
  rootEl.querySelector('#crDetailClose')?.addEventListener('click', () => {
    ui.detailPlayerId = null; ui.detailNotice = ''; ui.confirmReleaseId = null; rerender();
  });
  rootEl.querySelector('#crDetailFocusBtn')?.addEventListener('click', () => {
    if (!ui.detailPlayerId) return;
    setFocusPlayer(ui.detailPlayerId);
    rerender();
  });
  rootEl.querySelector('#crDetailTlistBtn')?.addEventListener('click', async () => {
    const userClub = career?.clubs?.[career.userClubId];
    const p = userClub?.roster?.find((x) => x.id === ui.detailPlayerId);
    if (!p) return;
    p.transferListed = !p.transferListed;
    ui.detailNotice = p.transferListed ? `${p.n} placé sur la liste des transferts.` : `${p.n} retiré de la liste des transferts.`;
    await saveActiveCareer();
    rerender();
  });
  rootEl.querySelector('#crLoanOutBtn')?.addEventListener('click', async () => {
    if (!ui.detailPlayerId) return;
    const res = loanOutPlayer(career, ui.detailPlayerId);
    if (res.ok) {
      ui.noticeMsg = res.msg;
      ui.detailPlayerId = null;
      ui.detailNotice = '';
    } else {
      ui.detailNotice = res.msg;
    }
    await saveActiveCareer();
    rerender();
  });
  rootEl.querySelectorAll('[data-renew-yrs]').forEach((b) => {
    b.onclick = async () => {
      if (!ui.detailPlayerId) return;
      const res = await renewPlayerContract(ui.detailPlayerId, Number(b.dataset.renewYrs || 2));
      ui.detailNotice = res.msg;
      rerender();
    };
  });
  rootEl.querySelector('#crExerciseOptBtn')?.addEventListener('click', async () => {
    if (!ui.detailPlayerId) return;
    const res = exerciseLoanOption(career, ui.detailPlayerId);
    ui.detailNotice = res.msg; ui.noticeMsg = res.msg;
    await saveActiveCareer(); rerender();
  });
  rootEl.querySelector('#crReleaseAsk')?.addEventListener('click', () => { ui.confirmReleaseId = ui.detailPlayerId; rerender(); });
  rootEl.querySelector('#crReleaseCancel')?.addEventListener('click', () => { ui.confirmReleaseId = null; rerender(); });
  rootEl.querySelector('#crReleaseConfirm')?.addEventListener('click', async () => {
    if (!ui.detailPlayerId) return;
    const res = releasePlayer(career, ui.detailPlayerId);
    ui.confirmReleaseId = null;
    if (res.ok) { ui.noticeMsg = res.msg; ui.detailPlayerId = null; ui.detailNotice = ''; }
    else ui.detailNotice = res.msg;
    await saveActiveCareer(); rerender();
  });
  rootEl.querySelectorAll('[data-mscout]').forEach((b) => {
    b.onclick = async () => { ui.detailNotice = scoutPlayer(career, b.dataset.mscout).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-mbuy]').forEach((b) => {
    b.onclick = async () => { const res = buyPlayer(career, b.dataset.mbuy, b.dataset.from); ui.detailNotice = res.msg; ui.noticeMsg = res.msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-mloan-open]').forEach((b) => {
    b.onclick = () => {
      ui.detailPlayerId = null; ui.detailNotice = ''; ui.inspectClubId = null;
      ui.currentTab = 'MARKET'; ui.marketSubTab = 'BUY';
      ui.loanNego = { playerId: b.dataset.mloanOpen, fromClubId: b.dataset.from, feeMult: 1.0, wageShare: 0.75, hasOption: false, optionMult: 1.2, counterTerms: null, notice: '' };
      rerender();
    };
  });
  rootEl.querySelectorAll('[data-msign]').forEach((b) => {
    b.onclick = async () => { const res = signFreeAgent(career, b.dataset.msign); ui.detailNotice = res.msg; ui.noticeMsg = res.msg; await saveActiveCareer(); rerender(); };
  });
}
