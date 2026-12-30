import { renameClub, saveActiveCareer } from '../state.js';
import { computeTeamOvr } from '../generator.js';
import {
  INFRA_DEFS,
  getInfraUpgradeCost,
  getInfraRenovateCost,
  upgradeInfra,
  renovateInfra,
  computeWeeklyFinance,
  getScoutBankCap,
  getScoutWeeklyGain,
  getScoutsRemaining,
} from '../market.js';
import {
  COACH_ROLES,
  PHYSIO_DEF,
  SCOUT_DEF,
  ensureClubStaff,
  getMaxPhysios,
  getMaxScouts,
  getCoachWage,
  getStaffTrainCost,
  trainCoach,
  trainPhysio,
  trainScout,
  ensureStaffMarket,
  hireStaffCandidate,
  fireCoach,
  firePhysio,
  fireScout,
  getStaffEffects,
  getWeeklyStaffWage,
} from '../staff.js';
import { esc, fmtMoney } from './helpers.js';

function buildSparklineSvg(points, color, fmtVal) {
  if (!points.length) return '';
  const w = 280;
  const h = 68;
  const padX = 20;
  const padY = 14;
  const vals = points.map((p) => p.v);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.max(1, maxV - minV);

  const coords = points.map((p, i) => {
    const x = points.length === 1 ? w / 2 : padX + (i / (points.length - 1)) * (w - padX * 2);
    const y = h - padY - ((p.v - minV) / span) * (h - padY * 2);
    return { x, y, ...p };
  });

  const poly = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  return `
    <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:72px;display:block;overflow:visible;">
      ${coords.length > 1 ? `<polyline fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${poly}" />` : ''}
      ${coords.map((c) => `
        <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3.5" fill="${color}" />
        <text x="${c.x.toFixed(1)}" y="${(c.y - 7).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="9" font-weight="700">${fmtVal(c.v)}</text>
        <text x="${c.x.toFixed(1)}" y="${h - 1}" text-anchor="middle" fill="#94a3b8" font-size="8">S${c.s}</text>
      `).join('')}
    </svg>
  `;
}

function renderClubProgressionCharts(career, club) {
  const archive = [...(career.seasonArchive || [])].reverse();
  const ovrPts = archive
    .filter((a) => a.clubName === club.name && typeof a.ovr === 'number')
    .map((a) => ({ s: a.season, v: a.ovr }));
  const curOvr = computeTeamOvr(club);
  if (!ovrPts.length || ovrPts[ovrPts.length - 1].s !== (career.season || 1)) {
    ovrPts.push({ s: career.season || 1, v: curOvr });
  }

  const budPts = archive
    .filter((a) => a.clubName === club.name && typeof a.budget === 'number')
    .map((a) => ({ s: a.season, v: a.budget }));
  if (!budPts.length || budPts[budPts.length - 1].s !== (career.season || 1)) {
    budPts.push({ s: career.season || 1, v: club.budget || 0 });
  }

  return `
    <div class="cr-panel">
      <label class="cr-lbl">📈 Progression OVR (${esc(club.name)})</label>
      ${buildSparklineSvg(ovrPts.slice(-6), '#facc15', (v) => `${v}`)}
      <label class="cr-lbl" style="margin-top:8px;">💰 Évolution trésorerie</label>
      ${buildSparklineSvg(budPts.slice(-6), '#4ade80', (v) => `${(v / 1e6).toFixed(1)}M`)}
    </div>
  `;
}

function renderTransfersBySeason(transfers) {
  if (!transfers.length) {
    return `<div class="cr-meta">Aucun mouvement enregistré pour l'instant.</div>`;
  }
  const bySeason = new Map();
  for (const t of transfers) {
    const s = t.season || 1;
    if (!bySeason.has(s)) bySeason.set(s, []);
    bySeason.get(s).push(t);
  }
  const seasons = [...bySeason.keys()].sort((a, b) => b - a);
  return seasons.map((s) => {
    const list = bySeason.get(s);
    let spent = 0;
    let earned = 0;
    for (const t of list) {
      const amt = Number(t.amount || 0);
      if (t.type === 'IN' || t.type === 'LOAN_IN') spent += Math.max(0, amt);
      else if (t.type === 'OUT' || t.type === 'LOAN_OUT') {
        if (amt >= 0) earned += amt;
        else spent += Math.abs(amt);
      }
    }
    const net = earned - spent;
    return `
      <div class="cr-panel" style="margin-top:6px;">
        <div class="cr-kv" style="margin-bottom:4px;">
          <label class="cr-lbl" style="margin:0;">Saison ${s} (${list.length} mouv.)</label>
          <span class="cr-badge ${net >= 0 ? 'win' : 'loss'}">Solde ${net >= 0 ? '+' : ''}${fmtMoney(net)}</span>
        </div>
        <div class="cr-kv" style="font-size:11px;margin-bottom:6px;">
          <span>Achats : <b class="neg">-${fmtMoney(spent)}</b></span>
          <span>Ventes : <b class="pos">+${fmtMoney(earned)}</b></span>
        </div>
        <div class="cr-note-list">
          ${list.map((t) => {
            const icon = t.type === 'IN' ? '🟢' : t.type === 'OUT' ? '🔴' : t.type === 'LOAN_IN' ? '🔵' : '🟡';
            const lbl = t.type === 'IN' ? 'Achat' : t.type === 'OUT' ? 'Vente' : t.type === 'LOAN_IN' ? 'Prêt (in)' : 'Prêt (out)';
            return `<div>${icon} ${lbl} <b>${esc(t.playerName)}</b> (${t.pos} ${t.ovr}) · ${esc(t.otherClub)} · ${fmtMoney(Math.abs(t.amount || 0))}</div>`;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');
}

export function renderClubTab(career, club, fix, ui) {
  ensureClubStaff(club);
  if (!ui.clubSubTab) ui.clubSubTab = 'OVERVIEW';
  if (!ui.staffFilter) ui.staffFilter = 'ALL';
  if (!ui.historySubTab) ui.historySubTab = 'CLUB';

  const fin = computeWeeklyFinance(career, Boolean(fix?.isHome));
  const staffWage = fin.staffWages ?? getWeeklyStaffWage(club);
  const staffFx = getStaffEffects(club);
  const maxPhysios = getMaxPhysios(club);
  const maxScouts = getMaxScouts(club);
  const physios = club.staff.physios || [];
  const scouts = club.staff.scouts || [];
  const riskReductionPct = Math.round((1 - staffFx.injuryRiskMult) * 100);
  const expiringCount = club.roster.filter((p) => !p.onLoanFrom && (p.con ?? 2) <= 1).length;
  const scoutBank = getScoutsRemaining(career);
  const scoutCap = getScoutBankCap(club);
  const scoutGain = getScoutWeeklyGain(club);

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
        <div class="cr-kv"><span>Banque observation</span><strong>👁️ ${scoutBank}/${scoutCap} (+${scoutGain}/sem.)</strong></div>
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
        <label class="cr-lbl">Impact du staff & Banque d'observation</label>
        <div class="cr-kv"><span>Coût staff / sem.</span><strong class="neg">-${fmtMoney(staffWage)}</strong></div>
        <div class="cr-kv"><span>Risque blessure / Récup. forme</span><strong class="pos">-${riskReductionPct}% · +${staffFx.extraFitRecovery}%</strong></div>
        <div class="cr-kv"><span>Banque observation mercato</span><strong class="pos">👁️ ${scoutBank}/${scoutCap} (+${scoutGain}/sem.)</strong></div>
        <div class="cr-meta" style="margin-top:4px;">Tes crédits s'accumulent automatiquement chaque semaine pour scanner des joueurs au mercato (note exacte, stats + plafonds et Trait).</div>
      </div>

      <label class="cr-lbl" style="margin:4px 0 4px 2px;">Mon staff en poste (formations disponibles)</label>
      <div class="cr-stack">
        ${COACH_ROLES.map((r) => {
          const lvl = club.staff.coaches[r.key] || 0;
          const name = club.staff.coachNames?.[r.key] || '';
          const wage = lvl > 0 ? getCoachWage(r.key, lvl) : 0;
          const trainCost = lvl > 0 ? getStaffTrainCost('COACH', r.key, lvl) : null;
          return `
            <div class="cr-card">
              <div class="cr-grow">
                <strong>${esc(r.label)} ${lvl > 0 ? `<span class="cr-badge gold">N${lvl}/5</span>` : `<span class="cr-badge">Poste libre</span>`}</strong>
                <span class="cr-meta">${lvl > 0 ? `${esc(name || 'Titulaire')} · ${fmtMoney(wage)}/sem` : esc(r.desc)}</span>
              </div>
              <div class="cr-actions-inline">
                ${trainCost ? `<button class="cr-btn-primary xs" data-traincoach="${r.key}" title="Payer une formation (+1 niv.)">🎓 ${fmtMoney(trainCost)}</button>` : ''}
                ${lvl > 0 ? `<button class="cr-btn-danger xs" data-firecoach="${r.key}" title="Licencier">✕</button>` : ''}
              </div>
            </div>
          `;
        }).join('')}

        ${physios.map((p, idx) => {
          const trainCost = getStaffTrainCost('PHYSIO', null, p.lvl);
          return `
            <div class="cr-card">
              <div class="cr-grow">
                <strong>Kiné · ${esc(p.name)} <span class="cr-badge gold">N${p.lvl}/5</span></strong>
                <span class="cr-meta">Place ${idx + 1}/${maxPhysios} · ${fmtMoney(PHYSIO_DEF.weeklyWages[p.lvl - 1] || 0)}/sem</span>
              </div>
              <div class="cr-actions-inline">
                ${trainCost ? `<button class="cr-btn-primary xs" data-trainphysio="${idx}" title="Payer une formation">🎓 ${fmtMoney(trainCost)}</button>` : ''}
                <button class="cr-btn-danger xs" data-firephysio="${idx}">✕</button>
              </div>
            </div>
          `;
        }).join('')}

        ${scouts.map((s, idx) => {
          const trainCost = getStaffTrainCost('SCOUT', null, s.lvl);
          return `
            <div class="cr-card">
              <div class="cr-grow">
                <strong>Recruteur · ${esc(s.name)} <span class="cr-badge gold">N${s.lvl}/5</span></strong>
                <span class="cr-meta">Place ${idx + 1}/${maxScouts} · +${SCOUT_DEF.obsBonusByLvl[s.lvl - 1] || 1} créd./sem · ${fmtMoney(SCOUT_DEF.weeklyWages[s.lvl - 1] || 0)}/sem</span>
              </div>
              <div class="cr-actions-inline">
                ${trainCost ? `<button class="cr-btn-primary xs" data-trainscout="${idx}" title="Payer une formation">🎓 ${fmtMoney(trainCost)}</button>` : ''}
                <button class="cr-btn-danger xs" data-firescout="${idx}">✕</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="cr-kv" style="margin:10px 2px 4px;">
        <label class="cr-lbl" style="margin:0;">Candidats disponibles (${filteredMarket.length})</label>
        <span class="cr-meta">Renouvelé tous les 4 matchs</span>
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
        `).join('') : `<div class="cr-panel"><div class="cr-meta">Aucun candidat dans cette catégorie pour le moment.</div></div>`}
      </div>
    `;
  } else {
    const archive = Array.isArray(career.seasonArchive) ? career.seasonArchive : [];
    const transfers = Array.isArray(career.clubTransfers) ? career.clubTransfers : [];
    const hSub = ui.historySubTab;

    body = `
      <div class="cr-seg" style="margin-bottom:6px;">
        <button class="${hSub === 'CLUB' ? 'active' : ''}" data-histsub="CLUB">Club</button>
        <button class="${hSub === 'COACH' ? 'active' : ''}" data-histsub="COACH">Coach</button>
        <button class="${hSub === 'TRANSFERS' ? 'active' : ''}" data-histsub="TRANSFERS">Transferts</button>
      </div>
      ${hSub === 'CLUB' ? `
        ${renderClubProgressionCharts(career, club)}
        <div class="cr-panel">
          <label class="cr-lbl">Saisons de ${esc(club.name)} (${archive.filter((a) => a.clubName === club.name).length})</label>
          ${archive.length ? `
            <div class="cr-stack" style="margin-top:4px;">
              ${archive.map((a) => `
                <div class="cr-kv" style="border-bottom:1px solid rgba(255,255,255,0.06);padding:5px 0;">
                  <span><b>S${a.season}</b> · ${esc(a.clubName)} (D${a.div})</span>
                  <span><b>${a.rank}e</b> (${a.pts} pts) · ${esc(a.euroPerf || '—')}</span>
                </div>
              `).join('')}
            </div>
          ` : `<div class="cr-meta">Termine ta première saison pour alimenter l'historique.</div>`}
        </div>
      ` : hSub === 'COACH' ? `
        <div class="cr-panel accent-gold">
          <label class="cr-lbl">Carrière de ${esc(career.manager.name)}</label>
          <div class="cr-kv"><span>Âge / Réputation</span><strong>${career.manager.age} ans · Rép. ${career.manager.rep || 50}/99</strong></div>
          <div class="cr-kv"><span>Saisons complètes</span><strong>${archive.length}</strong></div>
          <div class="cr-kv"><span>Trophées remportés</span><strong>${career.manager.trophies?.length || 0}</strong></div>
        </div>
        <div class="cr-panel">
          <label class="cr-lbl">Parcours saison par saison</label>
          ${archive.length ? `
            <div class="cr-stack" style="margin-top:4px;">
              ${archive.map((a) => `
                <div class="cr-kv" style="border-bottom:1px solid rgba(255,255,255,0.06);padding:5px 0;">
                  <div>
                    <div><b>S${a.season}</b> · ${esc(a.clubName)} <small class="cr-meta">(D${a.div})</small></div>
                    <div class="cr-meta">${a.w}V · ${a.d}N · ${a.l}D · Europe : ${esc(a.euroPerf || '—')}</div>
                    <div class="cr-meta">Achats : -${fmtMoney(a.spent || 0)} · Ventes : +${fmtMoney(a.earned || 0)}</div>
                  </div>
                  <span class="cr-badge ${a.rank === 1 ? 'gold' : ''}">${a.rank}e</span>
                </div>
              `).join('')}
            </div>
          ` : `<div class="cr-meta">Aucune saison archivée pour le moment.</div>`}
        </div>
      ` : `
        ${renderTransfersBySeason(transfers)}
      `}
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
  rootEl.querySelectorAll('[data-histsub]').forEach((b) => {
    b.onclick = () => { ui.historySubTab = b.dataset.histsub; rerender(); };
  });
  rootEl.querySelectorAll('[data-stfilter]').forEach((b) => {
    b.onclick = () => { ui.staffFilter = b.dataset.stfilter; rerender(); };
  });
  rootEl.querySelectorAll('[data-hirecand]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = hireStaffCandidate(career, b.dataset.hirecand).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-traincoach]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = trainCoach(career, b.dataset.traincoach).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-trainphysio]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = trainPhysio(career, Number(b.dataset.trainphysio)).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-trainscout]').forEach((b) => {
    b.onclick = async () => { ui.noticeMsg = trainScout(career, Number(b.dataset.trainscout)).msg; await saveActiveCareer(); rerender(); };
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
