import { renameClub, saveActiveCareer } from '../state.js';
import {
  INFRA_DEFS,
  getInfraUpgradeCost,
  getInfraRenovateCost,
  upgradeInfra,
  renovateInfra,
  computeWeeklyFinance,
} from '../market.js';
import {
  COACH_ROLES,
  PHYSIO_DEF,
  ensureClubStaff,
  getMaxPhysios,
  getCoachHireCost,
  getCoachWage,
  hireOrUpgradeCoach,
  fireCoach,
  hirePhysio,
  upgradePhysio,
  firePhysio,
  getStaffEffects,
  getWeeklyStaffWage,
} from '../staff.js';
import { esc, fmtMoney } from './helpers.js';

export function renderClubTab(career, club, fix, ui) {
  ensureClubStaff(club);
  const fin = computeWeeklyFinance(career, Boolean(fix?.isHome));
  const expiringCount = club.roster.filter((p) => !p.onLoanFrom && (p.con ?? 2) <= 1).length;
  const staffWage = fin.staffWages ?? getWeeklyStaffWage(club);
  const staffFx = getStaffEffects(club);
  const maxPhysios = getMaxPhysios(club);
  const physios = club.staff.physios || [];
  const riskReductionPct = Math.round((1 - staffFx.injuryRiskMult) * 100);

  return `
    ${ui.noticeMsg ? `<div class="cr-toast">${esc(ui.noticeMsg)}</div>` : ''}
    <div class="cr-panel">
      <label class="cr-lbl">Finances hebdomadaires (${fix?.isHome ? 'prochain match à domicile' : 'prochain match à l\'extérieur'})</label>
      <div class="cr-kv"><span>Trésorerie</span><strong class="${club.budget >= 0 ? 'pos' : 'neg'}">${fmtMoney(club.budget)}</strong></div>
      <div class="cr-kv"><span>Droits TV</span><span class="pos">+${fmtMoney(fin.tv)}</span></div>
      <div class="cr-kv"><span>Billetterie ${fix?.isHome ? '(dom.)' : '(ext.)'}</span><span class="${fin.tickets > 0 ? 'pos' : 'cr-meta'}">${fin.tickets > 0 ? `+${fmtMoney(fin.tickets)}` : '0 €'}</span></div>
      <div class="cr-kv"><span>Masse salariale (${fin.playerCount} joueurs)</span><span class="neg">-${fmtMoney(fin.wages)}</span></div>
      <div class="cr-kv"><span>Salaires staff</span><span class="neg">-${fmtMoney(staffWage)}</span></div>
      <div class="cr-kv"><span>Entretien infras</span><span class="neg">-${fmtMoney(fin.upkeep)}</span></div>
      <div class="cr-note-list" style="margin:2px 0 6px 6px;opacity:0.85;">
        ${(fin.upkeepItems || []).map((it) => `<div style="display:flex;justify-content:space-between;font-size:11px;"><span>${esc(it.label)} (N${it.lvl})</span><span>-${fmtMoney(it.amount)}</span></div>`).join('')}
      </div>
      <div class="cr-kv total"><span>Net estimé / sem.</span><strong class="${fin.net >= 0 ? 'pos' : 'neg'}">${fin.net >= 0 ? '+' : ''}${fmtMoney(fin.net)}</strong></div>
    </div>

    <label class="cr-lbl" style="margin:2px 0 4px 2px;">Infrastructures (Niv. 1 → 5)</label>
    <div class="cr-stack">
      ${INFRA_DEFS.map((d) => {
        const lvl = club.infra?.[d.key] || 1;
        const cond = club.infraCond?.[d.key] ?? 100;
        const cost = getInfraUpgradeCost(d.key, lvl);
        const renoCost = getInfraRenovateCost(d.key, lvl, cond);
        const condCls = cond <= 35 ? 'neg' : cond <= 65 ? '' : 'pos';
        return `
          <div class="cr-card">
            <div class="cr-grow">
              <strong>${esc(d.label)}</strong>
              <span class="cr-meta">${esc(d.desc)} · État <b class="${condCls}">${cond}%</b></span>
              <div class="cr-pips">${[1, 2, 3, 4, 5].map((n) => `<i class="${n <= lvl ? 'on' : ''}"></i>`).join('')}</div>
            </div>
            <div class="cr-actions-inline">
              ${renoCost ? `<button class="cr-btn-ghost xs" data-reninfra="${d.key}">Rénov. ${fmtMoney(renoCost)}</button>` : ''}
              ${cost ? `<button class="cr-btn-primary xs" data-upinfra="${d.key}">${fmtMoney(cost)}</button>` : `<span class="cr-badge gold">MAX</span>`}
            </div>
          </div>
        `;
      }).join('')}
    </div>

    <label class="cr-lbl" style="margin:6px 0 4px 2px;">Staff technique · Entraîneurs</label>
    <div class="cr-stack">
      ${COACH_ROLES.map((r) => {
        const lvl = club.staff.coaches[r.key] || 0;
        const nextCost = getCoachHireCost(r.key, lvl + 1);
        const wage = lvl > 0 ? getCoachWage(r.key, lvl) : 0;
        return `
          <div class="cr-card">
            <div class="cr-grow">
              <strong>${esc(r.label)} ${lvl > 0 ? `<span class="cr-badge gold">Niv. ${lvl}/5</span>` : `<span class="cr-badge">Libre</span>`}</strong>
              <span class="cr-meta">${esc(r.desc)}${wage > 0 ? ` · ${fmtMoney(wage)}/sem` : ''}</span>
              <div class="cr-pips">${[1, 2, 3, 4, 5].map((n) => `<i class="${n <= lvl ? 'on' : ''}"></i>`).join('')}</div>
            </div>
            <div class="cr-actions-inline">
              ${lvl > 0 ? `<button class="cr-btn-danger xs" data-firecoach="${r.key}" title="Licencier">✕</button>` : ''}
              ${nextCost ? `<button class="cr-btn-primary xs" data-hirecoach="${r.key}">${lvl === 0 ? 'Recruter' : 'Up'} ${fmtMoney(nextCost)}</button>` : `<span class="cr-badge gold">MAX</span>`}
            </div>
          </div>
        `;
      }).join('')}
    </div>

    <label class="cr-lbl" style="margin:6px 0 4px 2px;">Staff médical · Kinés (${physios.length}/${maxPhysios})</label>
    <div class="cr-panel" style="margin-bottom:4px;">
      <div class="cr-kv"><span>Réduction risque blessure</span><strong class="pos">-${riskReductionPct}%</strong></div>
      <div class="cr-kv"><span>Récup. forme / sem.</span><strong class="pos">+${staffFx.extraFitRecovery}%</strong></div>
      <div class="cr-kv"><span>Guérison accélérée</span><strong>+${Math.round(staffFx.extraHealChance * 100)}%</strong></div>
    </div>
    <div class="cr-stack">
      ${physios.map((pLvl, idx) => {
        const upCost = pLvl < 5 ? PHYSIO_DEF.hireCosts[pLvl] : null;
        const wage = PHYSIO_DEF.weeklyWages[pLvl - 1] || 0;
        return `
          <div class="cr-card">
            <div class="cr-grow">
              <strong>Kiné #${idx + 1} <span class="cr-badge gold">Niv. ${pLvl}/5</span></strong>
              <span class="cr-meta">Salaire ${fmtMoney(wage)}/sem</span>
              <div class="cr-pips">${[1, 2, 3, 4, 5].map((n) => `<i class="${n <= pLvl ? 'on' : ''}"></i>`).join('')}</div>
            </div>
            <div class="cr-actions-inline">
              <button class="cr-btn-danger xs" data-firephysio="${idx}" title="Licencier">✕</button>
              ${upCost ? `<button class="cr-btn-primary xs" data-upphysio="${idx}">Up ${fmtMoney(upCost)}</button>` : `<span class="cr-badge gold">MAX</span>`}
            </div>
          </div>
        `;
      }).join('')}
      ${physios.length < maxPhysios ? `
        <div class="cr-card">
          <div class="cr-grow">
            <strong>Recruter un kiné (Niv. 1)</strong>
            <span class="cr-meta">Salaire ${fmtMoney(PHYSIO_DEF.weeklyWages[0])}/sem · Places : ${physios.length}/${maxPhysios}</span>
          </div>
          <button class="cr-btn-primary xs" data-hirephysio="1">Recruter ${fmtMoney(PHYSIO_DEF.hireCosts[0])}</button>
        </div>
      ` : ''}
    </div>

    <div class="cr-panel">
      <label class="cr-lbl">Coach, Contrats & Palmarès</label>
      <div class="cr-kv"><span>Coach</span><strong>${esc(career.manager.name)} (${career.manager.age} ans)</strong></div>
      <div class="cr-kv"><span>Stade</span><strong>${(club.stadiumCap || 10000).toLocaleString('fr-FR')} places</strong></div>
      <div class="cr-kv"><span>Contrats ≤ 1 an</span><strong class="${expiringCount > 0 ? 'neg' : ''}">${expiringCount} joueur(s)</strong></div>
      <div class="cr-kv"><span>Trophées</span><strong>${career.manager.trophies?.length || 0}</strong></div>
      ${career.manager.trophies?.length ? `<div class="cr-note-list" style="margin-top:6px;">${career.manager.trophies.map((t) => `<div>🏆 ${esc(t)}</div>`).join('')}</div>` : ''}
    </div>

    <div class="cr-panel">
      <label class="cr-lbl">Renommer le club</label>
      <div class="cr-search-row">
        <input id="crRenameInput" class="cr-input" value="${esc(club.name)}" maxlength="26" />
        <button class="cr-btn-primary sm" id="crRenameBtn">OK</button>
      </div>
    </div>
  `;
}

export function bindClubEvents(rootEl, career, club, ui, rerender) {
  rootEl.querySelectorAll('[data-upinfra]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = upgradeInfra(career, b.dataset.upinfra).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-reninfra]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = renovateInfra(career, b.dataset.reninfra).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-hirecoach]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = hireOrUpgradeCoach(career, b.dataset.hirecoach).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-firecoach]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = fireCoach(career, b.dataset.firecoach).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-hirephysio]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = hirePhysio(career, Number(b.dataset.hirephysio || 1)).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-upphysio]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = upgradePhysio(career, Number(b.dataset.upphysio)).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-firephysio]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = firePhysio(career, Number(b.dataset.firephysio)).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelector('#crRenameBtn')?.addEventListener('click', () => {
    const val = rootEl.querySelector('#crRenameInput')?.value;
    if (renameClub(club.id, val)) rerender();
  });
}
