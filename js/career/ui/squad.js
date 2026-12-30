import { FORMATIONS_LIST, STRATEGIES_LIST, generatePlayerStatCaps } from '../generator.js';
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
  getLoanEligibility,
  getBaseLoanFee,
  getReleaseCompensation,
  scoutPlayer,
  buyPlayer,
  signFreeAgent,
  releasePlayer,
  exerciseLoanOption,
} from '../market.js';
import { TRAIN_LABELS, esc, fmtMoney, posGroup, ovrClass, statTone } from './helpers.js';
import { getTraitMeta } from '../traits.js';

const TRAIN_DESCS = {
  BALANCED: 'Progression équilibrée (Vitesse, Force, Offensif, Défensif) · +6% forme.',
  FITNESS: 'Charge physique ciblée Vitesse/Endurance & Force · -4% forme.',
  ATTACK: 'Accent sur Offensif (tirs, passes, contrôle, appels) · +6% forme.',
  DEFENSE: 'Accent sur Défensif (placement, marquage, tacles) · +6% forme.',
  TACTICAL: 'Offensif/Défensif selon poste · accélère la fin du rodage tactique.',
  REST: 'Récupération prioritaire · +16% forme, +2% moral.',
};

const PITCH_LAYOUTS = {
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

function renderPlayerRow(p, idx, career, ui) {
  const isFocus = career.focusPlayerId === p.id;
  const fit = p.fit ?? 100;
  const fitCol = fit >= 78 ? 'good' : fit >= 58 ? 'warn' : 'low';
  const gs = Array.isArray(p.gs) ? p.gs : [0, 0, 0];
  const tm = getTraitMeta(p.trait);

  return `
    <div class="cr-prow ${ui.pickSwapIdx === idx ? 'picked' : ''} ${idx === 10 ? 'xi-sep' : ''}" data-swap="${idx}">
      <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
      <div class="cr-grow">
        <div class="cr-pname">
          #${p.num} ${esc(p.n)}
          ${tm ? `<span title="${esc(tm.label)}">${tm.icon}</span>` : ''}
          ${p.inj > 0 ? `<span class="cr-tag red">🚑${p.inj}s</span>` : ''}
          ${p.sus > 0 ? `<span class="cr-tag red">🟥</span>` : ''}
          ${p.onLoanFrom ? `<span class="cr-tag warn">Prêt</span>` : ''}
        </div>
        <div class="cr-pmeta">
          <span>${p.age}a</span>
          <span class="cr-fit"><i class="${fitCol}" style="width:${fit}%;"></i></span>
          <span>${fit}%</span>
          ${gs[1] ? `<span>${gs[1]}⚽</span>` : ''}
          ${gs[2] ? `<span>${gs[2]} PD</span>` : ''}
        </div>
      </div>
      <button class="cr-info-btn" data-detail="${p.id}" title="Fiche joueur">i</button>
      <button class="cr-star ${isFocus ? 'on' : ''}" data-focus="${p.id}" title="Focus entraînement">${isFocus ? '★' : '☆'}</button>
      <span class="cr-ovr-pill ${ovrClass(p.ovr)}">${p.ovr}</span>
    </div>
  `;
}

function renderCompoSubTab(career, club, ui) {
  const layout = PITCH_LAYOUTS[club.form] || PITCH_LAYOUTS['433'];
  const xi = club.roster.slice(0, 11);
  const bench = club.roster.slice(11);
  const pickedPlayer = ui.pickSwapIdx !== null ? club.roster[ui.pickSwapIdx] : null;
  const shirt = club.homeKit?.shirt || '#1d4ed8';
  const numCol = club.homeKit?.num || '#ffffff';

  return `
    <div class="cr-panel">
      <label class="cr-lbl">Formation (${club.adaptLeft > 0 ? `rodage ${club.adaptLeft}m` : 'maîtrisée'})</label>
      <div class="cr-pill-row">
        ${FORMATIONS_LIST.map((f) => `<button class="cr-pill ${club.form === f.id ? 'active' : ''}" data-form="${f.id}">${f.label}</button>`).join('')}
      </div>
      <label class="cr-lbl" style="margin-top:8px;">Stratégie</label>
      <div class="cr-pill-row">
        ${STRATEGIES_LIST.map((s, idx) => `<button class="cr-pill ${club.stratIdx === idx ? 'active' : ''}" data-strat="${idx}">${s.label}</button>`).join('')}
      </div>
    </div>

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
    ` : `<div class="cr-meta" style="padding:0 2px;">Touche 2 joueurs pour permuter · <b>i</b> pour ouvrir la fiche.</div>`}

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
        return `
          <button type="button" class="cr-node ${ui.pickSwapIdx === idx ? 'picked' : ''}" data-swap="${idx}" style="left:${leftPct}%;top:${topPct}%;">
            <span class="cr-node-jersey" style="background:${bg};color:${fg};">
              ${p.num}
              <span class="cr-node-ovr">${p.ovr}</span>
              ${flag ? `<span class="cr-node-flag">${flag}</span>` : ''}
            </span>
            <span class="cr-node-name">${esc(shortName)}</span>
            <span class="cr-node-role ${mismatch ? 'warn' : ''}">${roleTxt}</span>
            <span class="cr-node-fit"><i class="${fitCol}" style="width:${fit}%;"></i></span>
          </button>
        `;
      }).join('')}
    </div>

    <div class="cr-sub-head">
      <span>Banc & réserves (${bench.length})</span>
      <span>${club.roster.length} joueurs</span>
    </div>
    <div class="cr-stack">
      ${bench.map((p, bi) => renderPlayerRow(p, 11 + bi, career, ui)).join('')}
    </div>
  `;
}

function renderRosterSubTab(career, club, ui) {
  return `
    <div class="cr-meta" style="padding:0 2px;">Titulaires (1–11) puis banc · ★ = focus · <b>i</b> = fiche détaillée</div>
    <div class="cr-stack">
      ${club.roster.map((p, idx) => renderPlayerRow(p, idx, career, ui)).join('')}
    </div>
  `;
}

function renderTrainSubTab(career, club) {
  const trainLvl = club.infra?.training || 1;
  const trainCond = club.infraCond?.training ?? 100;
  const condCls = trainCond <= 35 ? 'neg' : trainCond <= 65 ? '' : 'pos';
  const focusP = career.focusPlayerId ? club.roster.find((x) => x.id === career.focusPlayerId) : null;
  const plan = career.trainingPlan || 'BALANCED';

  return `
    <div class="cr-panel">
      <label class="cr-lbl">Programme hebdomadaire</label>
      <div class="cr-pill-row">
        ${Object.entries(TRAIN_LABELS).map(([k, lbl]) => `<button class="cr-pill ${plan === k ? 'active' : ''}" data-train="${k}">${lbl}</button>`).join('')}
      </div>
      <div class="cr-train-hint">${esc(TRAIN_DESCS[plan] || '')}</div>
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
    <div class="cr-meta" style="padding:0 2px;">Triés par durée de contrat restante · clique sur un joueur pour prolonger ou résilier.</div>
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
            ${low ? `<span class="cr-badge loss">À prolonger</span>` : `<button class="cr-btn-ghost xs" data-detail="${p.id}">Gérer</button>`}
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
  else if (sub === 'ROSTER') inner = renderRosterSubTab(career, club, ui);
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
        ${!p.onLoanFrom ? `<button class="cr-btn-danger sm" id="crReleaseAsk">Résilier (${fmtMoney(releaseComp)})</button>` : `<span class="cr-badge">En prêt</span>`}
      </div>
      ${confirmingRelease ? `
        <div class="cr-danger-box" style="margin-top:6px;">
          <div class="cr-meta">Résilier <b>${esc(p.n)}</b> ? Indemnité : <b class="neg">${fmtMoney(releaseComp)}</b>. Il rejoindra les joueurs libres.</div>
          <div class="cr-row-2">
            <button class="cr-btn-ghost sm" id="crReleaseCancel">Annuler</button>
            <button class="cr-btn-danger sm" id="crReleaseConfirm">Confirmer</button>
          </div>
        </div>
      ` : ''}
    `;
  } else {
    const open = isTransferWindowOpen(career);
    const scoutsLeft = getScoutsRemaining(career);
    const buyPrice = Math.round(((p.val || 0) * 1.1) / 10000) * 10000;
    const loanFee = getBaseLoanFee(p);
    const loanElig = (!isFree && ownerClub) ? getLoanEligibility(career, p, ownerClub) : { ok: false };
    const btns = [];
    if (!revealed) {
      btns.push(`<button class="cr-btn-ghost" data-mscout="${p.id}" ${scoutsLeft <= 0 ? 'disabled' : ''}>👁️ Observer (${scoutsLeft})</button>`);
    }
    if (isFree) {
      btns.push(`<button class="cr-btn-primary" data-msign="${p.id}">Signer (gratuit)</button>`);
    } else if (open && ownerClub) {
      btns.push(`<button class="cr-btn-primary" data-mbuy="${p.id}" data-from="${ownerClub.id}">Acheter (${fmtMoney(buyPrice)})</button>`);
      if (loanElig.ok) {
        btns.push(`<button class="cr-btn-ghost" data-mloan-open="${p.id}" data-from="${ownerClub.id}">Prêt (~${fmtMoney(loanFee)})</button>`);
      }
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
            <div class="cr-fog-box">🔒 Attributs détaillés masqués. Envoie un recruteur observer <b>${esc(p.n)}</b> pour révéler sa note et ses plafonds.</div>
            <div class="cr-stat-list" style="margin-top:8px;">
              ${statRows.map(([lbl]) => `
                <div class="cr-stat-row">
                  <span>${lbl}</span>
                  <div class="cr-stat-bar"><i class="fog" style="width:55%;"></i></div>
                  <b>?</b>
                </div>
              `).join('')}
            </div>
          `}
        </div>

        <div class="cr-panel">
          <label class="cr-lbl">Statistiques & infos</label>
          ${traitMeta ? `
          <div class="cr-kv">
            <span>Trait (${traitMeta.tierLabel})</span>
            <strong style="color:${traitMeta.tierColor};">${traitMeta.icon} ${esc(traitMeta.label)}</strong>
          </div>
          <div class="cr-meta" style="margin:-2px 0 6px;">${esc(traitMeta.desc)}</div>
        ` : ''}
          <div class="cr-kv"><span>Matchs / Buts / Passes déc.</span><strong>${gs[0] || 0} m · ${gs[1] || 0} b · ${gs[2] || 0} pd</strong></div>
          <div class="cr-kv"><span>Cartons (saison)</span><span>🟨 ${gs[4] || 0} (${p.yc || 0}/5) · 🟥 ${gs[5] || 0}</span></div>
          ${isMine ? `<div class="cr-kv"><span>Valeur marchande</span><span>${fmtMoney(p.val)}</span></div>` : ''}
          ${p.inj > 0 ? `<div class="cr-kv"><span>Infirmerie</span><strong class="neg">🚑 ${p.inj} sem.</strong></div>` : ''}
          ${p.sus > 0 ? `<div class="cr-kv"><span>Statut</span><strong class="neg">🟥 Suspendu</strong></div>` : ''}
        </div>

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
  rootEl.querySelector('#crCancelSwapBtn')?.addEventListener('click', () => {
    ui.pickSwapIdx = null;
    rerender();
  });
  rootEl.querySelectorAll('[data-form]').forEach((b) => {
    b.onclick = () => { setClubTactics({ form: b.dataset.form }); rerender(); };
  });
  rootEl.querySelectorAll('[data-strat]').forEach((b) => {
    b.onclick = () => { setClubTactics({ stratIdx: Number(b.dataset.strat) }); rerender(); };
  });
  rootEl.querySelectorAll('[data-train]').forEach((b) => {
    b.onclick = () => { setTrainingPlan(b.dataset.train); rerender(); };
  });
  rootEl.querySelectorAll('[data-focus]').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); setFocusPlayer(b.dataset.focus); rerender(); };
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
  rootEl.querySelectorAll('[data-swap]').forEach((el) => {
    el.onclick = () => {
      const idx = Number(el.dataset.swap);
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
    ui.detailPlayerId = null;
    ui.detailNotice = '';
    ui.confirmReleaseId = null;
    rerender();
  });
  rootEl.querySelector('#crDetailFocusBtn')?.addEventListener('click', () => {
    if (!ui.detailPlayerId) return;
    setFocusPlayer(ui.detailPlayerId);
    rerender();
  });
  rootEl.querySelectorAll('[data-renew-yrs]').forEach((b) => {
    b.onclick = async () => {
      if (!ui.detailPlayerId) return;
      const yrs = Number(b.dataset.renewYrs || 2);
      const res = await renewPlayerContract(ui.detailPlayerId, yrs);
      ui.detailNotice = res.msg;
      rerender();
    };
  });
  rootEl.querySelector('#crExerciseOptBtn')?.addEventListener('click', async () => {
    if (!ui.detailPlayerId) return;
    const res = exerciseLoanOption(career, ui.detailPlayerId);
    ui.detailNotice = res.msg;
    ui.noticeMsg = res.msg;
    await saveActiveCareer();
    rerender();
  });
  rootEl.querySelector('#crReleaseAsk')?.addEventListener('click', () => {
    ui.confirmReleaseId = ui.detailPlayerId;
    rerender();
  });
  rootEl.querySelector('#crReleaseCancel')?.addEventListener('click', () => {
    ui.confirmReleaseId = null;
    rerender();
  });
  rootEl.querySelector('#crReleaseConfirm')?.addEventListener('click', async () => {
    if (!ui.detailPlayerId) return;
    const res = releasePlayer(career, ui.detailPlayerId);
    ui.confirmReleaseId = null;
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
  rootEl.querySelectorAll('[data-mscout]').forEach((b) => {
    b.onclick = async () => {
      ui.detailNotice = scoutPlayer(career, b.dataset.mscout).msg;
      await saveActiveCareer();
      rerender();
    };
  });
  rootEl.querySelectorAll('[data-mbuy]').forEach((b) => {
    b.onclick = async () => {
      const res = buyPlayer(career, b.dataset.mbuy, b.dataset.from);
      ui.detailNotice = res.msg;
      ui.noticeMsg = res.msg;
      await saveActiveCareer();
      rerender();
    };
  });
  rootEl.querySelectorAll('[data-mloan-open]').forEach((b) => {
    b.onclick = () => {
      const pid = b.dataset.mloanOpen;
      const fromId = b.dataset.from;
      ui.detailPlayerId = null;
      ui.detailNotice = '';
      ui.inspectClubId = null;
      ui.currentTab = 'MARKET';
      ui.marketSubTab = 'SEARCH';
      ui.loanNego = {
        playerId: pid,
        fromClubId: fromId,
        feeMult: 1.0,
        wageShare: 0.75,
        hasOption: false,
        optionMult: 1.2,
        counterTerms: null,
        notice: '',
      };
      rerender();
    };
  });
  rootEl.querySelectorAll('[data-msign]').forEach((b) => {
    b.onclick = async () => {
      const res = signFreeAgent(career, b.dataset.msign);
      ui.detailNotice = res.msg;
      ui.noticeMsg = res.msg;
      await saveActiveCareer();
      rerender();
    };
  });
}
