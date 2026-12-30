import { FORMATIONS_LIST, STRATEGIES_LIST } from '../generator.js';
import {
  swapSquadPlayers,
  setClubTactics,
  setTrainingPlan,
  setFocusPlayer,
  getRenewalCost,
  renewPlayerContract,
} from '../state.js';
import { TRAIN_LABELS, esc, fmtMoney, posGroup, ovrClass, statTone } from './helpers.js';

export function renderSquadTab(career, club, ui) {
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
      <label class="cr-lbl" style="margin-top:8px;">Entraînement hebdo</label>
      <div class="cr-pill-row">
        ${Object.entries(TRAIN_LABELS).map(([k, lbl]) => `<button class="cr-pill ${career.trainingPlan === k ? 'active' : ''}" data-train="${k}">${lbl}</button>`).join('')}
      </div>
    </div>
    <div class="cr-meta" style="padding:0 2px;">Touche 2 joueurs pour permuter · ★ = focus · <b>i</b> = fiche & contrat</div>
    <div class="cr-stack">
      ${club.roster.map((p, idx) => {
        const isFocus = career.focusPlayerId === p.id;
        const fit = p.fit ?? 100;
        const fitCol = fit >= 78 ? 'good' : fit >= 58 ? 'warn' : 'low';
        const con = p.con ?? 2;
        const lowCon = !p.onLoanFrom && con <= 1;
        return `
          <div class="cr-prow ${ui.pickSwapIdx === idx ? 'picked' : ''} ${idx === 10 ? 'xi-sep' : ''}" data-swap="${idx}">
            <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
            <div class="cr-grow">
              <div class="cr-pname">
                #${p.num} ${esc(p.n)}
                ${p.inj > 0 ? `<span class="cr-tag red">🚑${p.inj}s</span>` : ''}
                ${p.sus > 0 ? `<span class="cr-tag red">🟥</span>` : ''}
                ${lowCon ? `<span class="cr-tag warn">${con}a</span>` : ''}
              </div>
              <div class="cr-pmeta">
                <span>${p.age}a</span>
                <span class="cr-fit"><i class="${fitCol}" style="width:${fit}%;"></i></span>
                <span>${fit}%</span>
                ${p.gs?.[1] ? `<span>${p.gs[1]}⚽</span>` : ''}
              </div>
            </div>
            <button class="cr-info-btn" data-detail="${p.id}" title="Fiche joueur">i</button>
            <button class="cr-star ${isFocus ? 'on' : ''}" data-focus="${p.id}">${isFocus ? '★' : '☆'}</button>
            <span class="cr-ovr-pill ${ovrClass(p.ovr)}">${p.ovr}</span>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderPlayerModal(career, club, ui) {
  if (!ui.detailPlayerId) return '';
  const p = club.roster.find((x) => x.id === ui.detailPlayerId);
  if (!p) { ui.detailPlayerId = null; return ''; }

  const st = Array.isArray(p.st) ? p.st : [60, 60, 60, 60, 60];
  const gs = Array.isArray(p.gs) ? p.gs : [0, 0, 0, 0, 0, 0, 0];
  const isGk = p.pos === 'GK';
  const statRows = isGk
    ? [['Gardien', st[4]], ['Offensif', st[2]], ['Force', st[1]], ['Vitesse', st[0]], ['Défense', st[3]]]
    : [['Vitesse', st[0]], ['Force', st[1]], ['Offensif', st[2]], ['Défense', st[3]]];
  const isFocus = career.focusPlayerId === p.id;
  const con = p.con ?? 2;
  const mor = p.mor ?? 75;
  const fit = p.fit ?? 100;
  const renewCost = getRenewalCost(p);
  const canRenew = !p.onLoanFrom && con < 5;

  return `
    <div class="cr-modal-bg" id="crModalBackdrop">
      <div class="cr-modal">
        <div class="cr-head" style="padding-bottom:8px;">
          <div class="cr-head-brand">
            <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
            <div>
              <h2 style="font-size:16px;">#${p.num} ${esc(p.n)}</h2>
              <div class="cr-head-sub">${p.age} ans · Potentiel ${p.pot || p.ovr}</div>
            </div>
          </div>
          <span class="cr-ovr-pill ${ovrClass(p.ovr)}" style="font-size:14px;padding:4px 9px;">${p.ovr}</span>
        </div>

        ${ui.detailNotice ? `<div class="cr-toast">${esc(ui.detailNotice)}</div>` : ''}

        <div class="cr-kpis">
          <div class="cr-kpi"><span>Forme</span><strong>${fit}%</strong></div>
          <div class="cr-kpi"><span>Moral</span><strong class="${mor >= 75 ? 'pos' : mor <= 45 ? 'neg' : ''}">${mor}%</strong></div>
          <div class="cr-kpi"><span>Contrat</span><strong class="${!p.onLoanFrom && con <= 1 ? 'neg' : ''}">${p.onLoanFrom ? 'Prêt' : `${con} an${con > 1 ? 's' : ''}`}</strong></div>
        </div>

        <div class="cr-panel">
          <label class="cr-lbl">Attributs</label>
          <div class="cr-stat-list">
            ${statRows.map(([lbl, val]) => `
              <div class="cr-stat-row">
                <span>${lbl}</span>
                <div class="cr-stat-bar"><i class="${statTone(val)}" style="width:${Math.min(100, Math.max(5, val || 0))}%;"></i></div>
                <b>${val ?? '—'}</b>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="cr-panel">
          <label class="cr-lbl">Saison & contrat</label>
          <div class="cr-kv"><span>Matchs / Buts</span><strong>${gs[0] || 0} m · ${gs[1] || 0} but(s)</strong></div>
          <div class="cr-kv"><span>Cartons (saison)</span><span>🟨 ${gs[4] || 0} (${p.yc || 0}/5) · 🟥 ${gs[5] || 0}</span></div>
          <div class="cr-kv"><span>Valeur / Salaire</span><span>${fmtMoney(p.val)} · ${fmtMoney(p.sal)}/sem</span></div>
          ${p.inj > 0 ? `<div class="cr-kv"><span>Infirmerie</span><strong class="neg">🚑 ${p.inj} sem.</strong></div>` : ''}
          ${p.sus > 0 ? `<div class="cr-kv"><span>Statut</span><strong class="neg">🟥 Suspendu</strong></div>` : ''}
        </div>

        <div class="cr-row-2">
          <button class="cr-btn-ghost" id="crDetailFocusBtn">${isFocus ? '★ Retirer focus' : '☆ Focus entr.'}</button>
          <button class="cr-btn-primary" id="crRenewBtn" ${canRenew ? '' : 'disabled'}>
            ${p.onLoanFrom ? 'En prêt' : con >= 5 ? 'Max (5 ans)' : `Prolonger (${fmtMoney(renewCost)})`}
          </button>
        </div>
        <button class="cr-btn-ghost full" id="crDetailClose">Fermer</button>
      </div>
    </div>
  `;
}

export function bindSquadEvents(rootEl, ui, rerender) {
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

export function bindPlayerModalEvents(rootEl, ui, rerender) {
  const backdrop = rootEl.querySelector('#crModalBackdrop');
  if (backdrop) {
    backdrop.onclick = (e) => {
      if (e.target === backdrop) { ui.detailPlayerId = null; ui.detailNotice = ''; rerender(); }
    };
  }
  rootEl.querySelector('#crDetailClose')?.addEventListener('click', () => {
    ui.detailPlayerId = null;
    ui.detailNotice = '';
    rerender();
  });
  rootEl.querySelector('#crDetailFocusBtn')?.addEventListener('click', () => {
    if (!ui.detailPlayerId) return;
    setFocusPlayer(ui.detailPlayerId);
    rerender();
  });
  rootEl.querySelector('#crRenewBtn')?.addEventListener('click', async () => {
    if (!ui.detailPlayerId) return;
    const res = await renewPlayerContract(ui.detailPlayerId, 2);
    ui.detailNotice = res.msg;
    rerender();
  });
}
