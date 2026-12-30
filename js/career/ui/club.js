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
  SCOUT_DEF,
  ensureClubStaff,
  getMaxPhysios,
  getMaxScouts,
  getCoachWage,
  ensureStaffMarket,
  refreshStaffMarket,
  hireStaffCandidate,
  fireCoach,
  firePhysio,
  fireScout,
  getStaffEffects,
  getWeeklyStaffWage,
  getExtraScoutObs,
} from '../staff.js';
import { esc, fmtMoney } from './helpers.js';

export function renderClubTab(career, club, fix, ui) {
  ensureClubStaff(club);
  if (!ui.clubSubTab) ui.clubSubTab = 'OVERVIEW';
  if (!ui.staffFilter) ui.staffFilter = 'ALL';

  const fin = computeWeeklyFinance(career, Boolean(fix?.isHome));
  const staffWage = fin.staffWages ?? getWeeklyStaffWage(club);
  const staffFx = getStaffEffects(club);
  const maxPhysios = getMaxPhysios(club);
  const maxScouts = getMaxScouts(club);
  const physios = club.staff.physios || [];
  const scouts = club.staff.scouts || [];
  const riskReductionPct = Math.round((1 - staffFx.injuryRiskMult) * 100);
  const expiringCount = club.roster.filter((p) => !p.onLoanFrom && (p.con ?? 2) <= 1).length;

  let body = '';

  if (ui.clubSubTab === 'OVERVIEW') {
    body = `
      <div class="cr-panel">
        <label class="cr-lbl">Finances hebdomadaires (${fix?.isHome ? 'domicile' : 'extérieur'})</label>
        <div class="cr-kv"><span>Trésorerie</span><strong class="${club.budget >= 0 ? 'pos' : 'neg'}">${fmtMoney(club.budget)}</strong></div>
        <div class="cr-kv"><span>Droits TV</span><span class="pos">+${fmtMoney(fin.tv)}</span></div>
        <div class="cr-kv"><span>Merchandising (N${club.infra?.merch || 1})</span><span class="pos">+${fmtMoney(fin.merch || 0)}</span></div>
        <div class="cr-kv"><span>Billetterie</span><span class="${fin.tickets > 0 ? 'pos' : 'cr-meta'}">${fin.tickets > 0 ? `+${fmtMoney(fin.tickets)}` : '0 €'}</span></div>
        <div class="cr-kv"><span>Salaires joueurs (${fin.playerCount})</span><span class="neg">-${fmtMoney(fin.wages)}</span></div>
        <div class="cr-kv"><span>Salaires staff</span><span class="neg">-${fmtMoney(staffWage)}</span></div>
        <div class="cr-kv"><span>Entretien infras</span><span class="neg">-${fmtMoney(fin.upkeep)}</span></div>
        <div class="cr-kv total"><span>Net estimé / sem.</span><strong class="${fin.net >= 0 ? 'pos' : 'neg'}">${fin.net >= 0 ? '+' : ''}${fmtMoney(fin.net)}</strong></div>
      </div>

      <div class="cr-panel">
        <label class="cr-lbl">Infos du club & Palmarès</label>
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
  } else if (ui.clubSubTab === 'INFRA') {
    body = `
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
                <strong>${esc(d.label)} <span class="cr-badge gold">N${lvl}/5</span></strong>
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
    `;
  } else if (ui.clubSubTab === 'STAFF') {
    const market = ensureStaffMarket(career);
    const filteredMarket = ui.staffFilter === 'ALL' ? market : market.filter((c) => c.type === ui.staffFilter);

    body = `
      <div class="cr-panel">
        <label class="cr-lbl">Impact de ton staff</label>
        <div class="cr-kv"><span>Coût staff / sem.</span><strong class="neg">-${fmtMoney(staffWage)}</strong></div>
        <div class="cr-kv"><span>Risque blessure / Récup. forme</span><strong class="pos">-${riskReductionPct}% · +${staffFx.extraFitRecovery}%</strong></div>
        <div class="cr-kv"><span>Bonus observations mercato</span><strong class="pos">+${getExtraScoutObs(club)} / sem.</strong></div>
      </div>

      <label class="cr-lbl" style="margin:4px 0 4px 2px;">Mon staff en poste</label>
      <div class="cr-stack">
        ${COACH_ROLES.map((r) => {
          const lvl = club.staff.coaches[r.key] || 0;
          const name = club.staff.coachNames?.[r.key] || '';
          const wage = lvl > 0 ? getCoachWage(r.key, lvl) : 0;
          return `
            <div class="cr-card">
              <div class="cr-grow">
                <strong>${esc(r.label)} ${lvl > 0 ? `<span class="cr-badge gold">N${lvl}/5</span>` : `<span class="cr-badge">Poste libre</span>`}</strong>
                <span class="cr-meta">${lvl > 0 ? `${esc(name || 'Titulaire')} · ${fmtMoney(wage)}/sem` : esc(r.desc)}</span>
              </div>
              ${lvl > 0 ? `<button class="cr-btn-danger xs" data-firecoach="${r.key}" title="Licencier">✕</button>` : ''}
            </div>
          `;
        }).join('')}

        ${physios.map((p, idx) => `
          <div class="cr-card">
            <div class="cr-grow">
              <strong>Kiné · ${esc(p.name)} <span class="cr-badge gold">N${p.lvl}/5</span></strong>
              <span class="cr-meta">Place ${idx + 1}/${maxPhysios} · ${fmtMoney(PHYSIO_DEF.weeklyWages[p.lvl - 1] || 0)}/sem</span>
            </div>
            <button class="cr-btn-danger xs" data-firephysio="${idx}">✕</button>
          </div>
        `).join('')}

        ${scouts.map((s, idx) => `
          <div class="cr-card">
            <div class="cr-grow">
              <strong>Recruteur · ${esc(s.name)} <span class="cr-badge gold">N${s.lvl}/5</span></strong>
              <span class="cr-meta">Place ${idx + 1}/${maxScouts} · +${SCOUT_DEF.obsBonusByLvl[s.lvl - 1] || 1} obs/sem · ${fmtMoney(SCOUT_DEF.weeklyWages[s.lvl - 1] || 0)}/sem</span>
            </div>
            <button class="cr-btn-danger xs" data-firescout="${idx}">✕</button>
          </div>
        `).join('')}
      </div>

      <div class="cr-kv" style="margin:10px 2px 4px;">
        <label class="cr-lbl" style="margin:0;">Candidats disponibles (${filteredMarket.length})</label>
        <button class="cr-btn-ghost xs" id="crRefreshStaffBtn">↻ Actualiser</button>
      </div>
      <div class="cr-pill-row" style="margin-bottom:6px;">
        ${[['ALL', 'Tous'], ['COACH', 'Préparateurs'], ['PHYSIO', `Kinés (${physios.length}/${maxPhysios})`], ['SCOUT', `Recruteurs (${scouts.length}/${maxScouts})`]].map(([k, lbl]) => `
          <button class="cr-pill ${ui.staffFilter === k ? 'active' : ''}" data-stfilter="${k}">${lbl}</button>
        `).join('')}
      </div>
      <div class="cr-stack">
        ${filteredMarket.length ? filteredMarket.map((c) => `
          <div class="cr-card">
            <div class="cr-grow">
              <strong>${esc(c.name)} <span class="cr-badge gold">N${c.lvl}/5</span></strong>
              <span class="cr-meta">${esc(c.roleLabel)} · ${fmtMoney(c.wage)}/sem · ${esc(c.desc)}</span>
            </div>
            <button class="cr-btn-primary xs" data-hirecand="${c.id}">Recruter ${fmtMoney(c.cost)}</button>
          </div>
        `).join('') : `<div class="cr-panel"><div class="cr-meta">Aucun candidat dans cette catégorie.</div></div>`}
      </div>
    `;
  } else {
    const archive = Array.isArray(career.seasonArchive) ? career.seasonArchive : [];
    const transfers = Array.isArray(career.clubTransfers) ? career.clubTransfers : [];
    body = `
      <div class="cr-panel">
        <label class="cr-lbl">Historique des saisons (${archive.length})</label>
        ${archive.length ? `
          <div class="cr-stack" style="margin-top:4px;">
            ${archive.map((a) => `
              <div class="cr-kv" style="border-bottom:1px solid rgba(255,255,255,0.06);padding:5px 0;">
                <span><b>S${a.season}</b> · ${esc(a.clubName)} (D${a.div})</span>
                <span><b>${a.rank}e</b> · ${a.pts} pts · ${esc(a.euroPerf || '—')}</span>
              </div>
            `).join('')}
          </div>
        ` : `<div class="cr-meta">Termine ta première saison pour alimenter l'historique du club.</div>`}
      </div>

      <div class="cr-panel">
        <label class="cr-lbl">Historique des transferts (${transfers.length})</label>
        ${transfers.length ? `
          <div class="cr-note-list">
            ${transfers.slice(0, 25).map((t) => {
              const icon = t.type === 'IN' ? '🟢' : t.type === 'OUT' ? '🔴' : t.type === 'LOAN_IN' ? '🔵' : '🟡';
              const lbl = t.type === 'IN' ? 'Achat' : t.type === 'OUT' ? 'Vente' : t.type === 'LOAN_IN' ? 'Prêt (in)' : 'Prêt (out)';
              return `<div>${icon} <b>S${t.season}</b> · ${lbl} <b>${esc(t.playerName)}</b> (${t.pos} ${t.ovr}) · ${esc(t.otherClub)} · ${fmtMoney(Math.abs(t.amount || 0))}</div>`;
            }).join('')}
          </div>
        ` : `<div class="cr-meta">Aucun mouvement enregistré pour l'instant.</div>`}
      </div>
    `;
  }

  return `
    <div class="cr-seg" style="margin-bottom:6px;">
      <button class="${ui.clubSubTab === 'OVERVIEW' ? 'active' : ''}" data-csub="OVERVIEW">Finances</button>
      <button class="${ui.clubSubTab === 'INFRA' ? 'active' : ''}" data-csub="INFRA">Infras</button>
      <button class="${ui.clubSubTab === 'STAFF' ? 'active' : ''}" data-csub="STAFF">Staff</button>
      <button class="${ui.clubSubTab === 'HISTORY' ? 'active' : ''}" data-csub="HISTORY">Histor.</button>
    </div>
    ${ui.noticeMsg ? `<div class="cr-toast">${esc(ui.noticeMsg)}</div>` : ''}
    ${body}
  `;
}

export function bindClubEvents(rootEl, career, club, ui, rerender) {
  rootEl.querySelectorAll('[data-csub]').forEach((b) => {
    b.onclick = () => { ui.clubSubTab = b.dataset.csub; ui.noticeMsg = ''; rerender(); };
  });
  rootEl.querySelectorAll('[data-stfilter]').forEach((b) => {
    b.onclick = () => { ui.staffFilter = b.dataset.stfilter; rerender(); };
  });
  rootEl.querySelector('#crRefreshStaffBtn')?.addEventListener('click', async () => {
    ui.noticeMsg = refreshStaffMarket(career).msg;
    await saveActiveCareer();
    rerender();
  });
  rootEl.querySelectorAll('[data-hirecand]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = hireStaffCandidate(career, b.dataset.hirecand).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-upinfra]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = upgradeInfra(career, b.dataset.upinfra).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-reninfra]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = renovateInfra(career, b.dataset.reninfra).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-firecoach]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = fireCoach(career, b.dataset.firecoach).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-firephysio]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = firePhysio(career, Number(b.dataset.firephysio)).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-firescout]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = fireScout(career, Number(b.dataset.firescout)).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelector('#crRenameBtn')?.addEventListener('click', () => {
    const val = rootEl.querySelector('#crRenameInput')?.value;
    if (renameClub(club.id, val)) rerender();
  });
}
