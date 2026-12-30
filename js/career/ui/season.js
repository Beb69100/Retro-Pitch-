import { COUNTRIES, WEATHER_TYPES } from '../../data/countries.js';
import { EURO_COMPS, getTableZone } from '../europe.js';
import { getLeagueStats } from '../season.js';
import {
  getActiveCareer,
  getUserClub,
  getCareerGlobalStats,
  startSeason1FromIntro,
  enterOffseason,
  confirmNextSeason,
  takeShootoutKick,
  simulatePendingShootout,
} from '../state.js';
import { esc, fmtMoney, ovrClass, kitBadge } from './helpers.js';

export function renderTableTab(career, club, lg, ui) {
  let inner = '';

  if (ui.tableSubTab === 'LEAGUE') {
    const ls = getLeagueStats(career, career.countryId, career.div);
    inner = `
      <div class="cr-panel flush">
        <div class="cr-trow head"><span>#</span><span>Club</span><span>J</span><span>DB</span><span>Pts</span></div>
        ${lg.table.map((r, idx) => {
          const c = career.clubs[r.clubId];
          const zone = getTableZone(career.div, idx + 1, lg.table.length);
          const me = r.clubId === club.id;
          return `
            <div class="cr-trow ${me ? 'me' : ''} ${zone ? `z-${zone.toLowerCase()}` : ''}">
              <span class="cr-rk">${idx + 1}</span>
              <span class="cr-tname">${esc(c?.name || r.clubId)}</span>
              <span>${r.p}</span>
              <span>${r.gf - r.ga >= 0 ? '+' : ''}${r.gf - r.ga}</span>
              <strong>${r.pts}</strong>
            </div>
          `;
        }).join('')}
      </div>
      <div class="cr-legend">
        ${career.div === 1
          ? `<span><i class="dot ucl"></i>LDC</span><span><i class="dot uel"></i>EL</span><span><i class="dot uecl"></i>CONF</span><span><i class="dot rel"></i>Relég.</span>`
          : `<span><i class="dot promo"></i>Montée D1</span>`}
      </div>

      <div class="cr-panel">
        <label class="cr-lbl">Meilleurs buteurs (${esc(lg.name)})</label>
        ${ls.topScorers.length
          ? ls.topScorers.map((p, idx) => `
              <div class="cr-leader-row ${p.isMine ? 'me' : ''}" data-detail="${p.id}">
                <span>${idx + 1}. ${esc(p.name)} <small class="cr-meta">(${esc(p.clubShort)}, ${p.apps}m)</small></span>
                <strong>${p.goals} ⚽</strong>
              </div>
            `).join('')
          : `<div class="cr-meta">Aucun but enregistré cette saison.</div>`}
      </div>

      <div class="cr-panel">
        <label class="cr-lbl">Meilleurs passeurs (${esc(lg.name)})</label>
        ${ls.topAssists.length
          ? ls.topAssists.map((p, idx) => `
              <div class="cr-leader-row ${p.isMine ? 'me' : ''}" data-detail="${p.id}">
                <span>${idx + 1}. ${esc(p.name)} <small class="cr-meta">(${esc(p.clubShort)}, ${p.apps}m)</small></span>
                <strong>${p.assists} PD</strong>
              </div>
            `).join('')
          : `<div class="cr-meta">Aucune passe décisive enregistrée cette saison.</div>`}
      </div>
    `;
  } else if (ui.tableSubTab === 'EUROPE') {
    const euro = career.europe;
    inner = `
      ${['UCL', 'UEL', 'UECL'].map((key) => {
        const meta = EURO_COMPS[key];
        const ids = euro?.comps?.[key] || [];
        const isMine = euro?.userComp === key;
        const champId = euro?.champions?.[key];
        return `
          <div class="cr-panel ${isMine ? 'accent-gold' : ''}">
            <div class="cr-kv">
              <strong>${meta.icon} ${meta.name}</strong>
              ${isMine
                ? `<span class="cr-badge gold">${euro.won ? 'Vainqueur !' : euro.eliminated ? 'Éliminé' : esc(euro.roundName)}</span>`
                : `<span class="cr-badge">${ids.length} clubs</span>`}
            </div>
            ${champId && career.clubs[champId] ? `<div class="cr-meta" style="margin-top:4px;">Tenant : <b>${esc(career.clubs[champId].name)}</b></div>` : ''}
            ${ids.length ? `
              <div class="cr-chip-grid" style="margin-top:8px;">
                ${ids.slice(0, 12).map((id) => `<span class="cr-chip ${id === club.id ? 'me' : ''}">${esc(career.clubs[id]?.short || id)}</span>`).join('')}
              </div>
            ` : `<div class="cr-meta" style="margin-top:4px;">Qualifications ouvertes dès la Saison 1.</div>`}
          </div>
        `;
      }).join('')}
    `;
  } else {
    const gs = getCareerGlobalStats();
    inner = `
      <div class="cr-kpis">
        <div class="cr-kpi"><span>Saisons</span><strong>${gs.seasonsPlayed}</strong></div>
        <div class="cr-kpi"><span>Bilan</span><strong>${gs.totalW}V ${gs.totalD}N</strong></div>
        <div class="cr-kpi"><span>Trophées</span><strong>${gs.trophies.length}</strong></div>
      </div>
      <div class="cr-panel">
        <label class="cr-lbl">Meilleurs buteurs (monde)</label>
        ${gs.topScorers?.length
          ? gs.topScorers.map((p, idx) => `
              <div class="cr-leader-row ${p.isMine ? 'me' : ''}" data-detail="${p.id}">
                <span>${idx + 1}. ${esc(p.name)} <small class="cr-meta">(${esc(p.club)}, ${p.apps}m)</small></span>
                <strong>${p.goals} ⚽</strong>
              </div>
            `).join('')
          : `<div class="cr-meta">Aucun but enregistré pour le moment.</div>`}
      </div>
      <div class="cr-panel">
        <label class="cr-lbl">Meilleurs passeurs (monde)</label>
        ${gs.topAssists?.length
          ? gs.topAssists.map((p, idx) => `
              <div class="cr-leader-row ${p.isMine ? 'me' : ''}" data-detail="${p.id}">
                <span>${idx + 1}. ${esc(p.name)} <small class="cr-meta">(${esc(p.club)}, ${p.apps}m)</small></span>
                <strong>${p.assists} PD</strong>
              </div>
            `).join('')
          : `<div class="cr-meta">Aucune passe décisive enregistrée pour le moment.</div>`}
      </div>
      <div class="cr-panel">
        <label class="cr-lbl">Leaders des 7 championnats (D1)</label>
        ${gs.leaguesSnapshot.map((l) => `
          <div class="cr-kv"><span>${l.flag} ${esc(l.name)}</span><span><b>${esc(l.leaderName)}</b> (${l.leaderPts} pts)</span></div>
        `).join('')}
      </div>
      <div class="cr-panel">
        <label class="cr-lbl">Top 10 joueurs du monde</label>
        ${gs.topPlayers.map((p, idx) => `
          <div class="cr-leader-row ${p.isMine ? 'me' : ''}" data-detail="${p.id}">
            <span>${idx + 1}. ${esc(p.name)} <small class="cr-meta">(${p.pos}, ${esc(p.club)})</small></span>
            <span class="cr-ovr-pill ${ovrClass(p.ovr)}">${p.ovr}</span>
          </div>
        `).join('')}
      </div>
      ${gs.archive.length ? `
        <div class="cr-panel">
          <label class="cr-lbl">Historique des saisons</label>
          ${gs.archive.map((a) => `
            <div class="cr-kv"><span>S${a.season} · ${esc(a.clubName)} (D${a.div})</span><strong>${a.rank}e · ${a.pts} pts</strong></div>
          `).join('')}
        </div>
      ` : ''}
    `;
  }

  return `
    <div class="cr-seg">
      <button class="${ui.tableSubTab === 'LEAGUE' ? 'active' : ''}" data-tsub="LEAGUE">Championnat</button>
      <button class="${ui.tableSubTab === 'EUROPE' ? 'active' : ''}" data-tsub="EUROPE">Europe</button>
      <button class="${ui.tableSubTab === 'WORLD' ? 'active' : ''}" data-tsub="WORLD">Monde</button>
    </div>
    ${inner}
  `;
}

export function bindTableEvents(rootEl, ui, rerender) {
  rootEl.querySelectorAll('[data-tsub]').forEach((b) => {
    b.onclick = () => { ui.tableSubTab = b.dataset.tsub; rerender(); };
  });
  rootEl.querySelectorAll('[data-detail]').forEach((el) => {
    el.onclick = () => {
      ui.detailPlayerId = el.dataset.detail;
      ui.detailNotice = '';
      rerender();
    };
  });
}

export function renderShootoutView(rootEl, { onGoReport, onGoHub, rerender }) {
  const career = getActiveCareer();
  const club = getUserClub();
  const so = career?.pendingShootout;
  if (!so || !club) {
    if (career?.lastMatchReport) onGoReport();
    else onGoHub();
    return;
  }

  const isShoot = so.phase === 'SHOOT';
  const compLabel = so.comp === 'EURO' ? 'Coupe d\'Europe' : 'Coupe Nationale';
  const myLog = (so.log || []).filter((x) => x.side === 'MY');
  const oppLog = (so.log || []).filter((x) => x.side === 'OPP');

  rootEl.innerHTML = `
    <div class="cr-head">
      <div>
        <h2>Tirs au but</h2>
        <div class="cr-head-sub">${compLabel} · ${esc(club.name)} vs ${esc(so.oppName)}</div>
      </div>
      <span class="cr-badge gold">${isShoot ? '⚽ TON TIR' : '🧤 TON ARRÊT'}</span>
    </div>
    <div class="cr-scroll">
      <div class="cr-match-hero report">
        <div class="cr-hero-top">
          <span class="cr-badge ${isShoot ? 'win' : 'draw'}">${isShoot ? 'Choisis où frapper' : 'Choisis où plonger'}</span>
        </div>
        <div class="cr-versus">
          <div class="cr-team-col">
            <span class="cr-team-name">${esc(club.short)}</span>
            <div class="cr-so-log">${myLog.map((x) => `<span class="${x.scored ? 'ok' : 'ko'}">${x.label}</span>`).join('') || '<span class="cr-meta">—</span>'}</div>
          </div>
          <div class="cr-score-box">${so.myScore} - ${so.oppScore}</div>
          <div class="cr-team-col">
            <span class="cr-team-name">${esc(so.oppName)}</span>
            <div class="cr-so-log">${oppLog.map((x) => `<span class="${x.scored ? 'ok' : 'ko'}">${x.label}</span>`).join('') || '<span class="cr-meta">—</span>'}</div>
          </div>
        </div>
        <div class="cr-hero-note">${esc(so.lastResult || 'Choisis une direction !')}</div>
        <div class="cr-so-dirs">
          <button class="cr-btn-primary" data-pendir="L">← Gauche</button>
          <button class="cr-btn-primary" data-pendir="C">↑ Centre</button>
          <button class="cr-btn-primary" data-pendir="R">Droite →</button>
        </div>
      </div>
      <div class="cr-panel">
        <div class="cr-kv"><span>Tirs effectués</span><strong>${so.myKicks} — ${so.oppKicks}</strong></div>
        <div class="cr-kv"><span>Ton tireur / Gardien adverse</span><span>${so.myAttOvr} / ${so.oppGkOvr}</span></div>
        <div class="cr-kv"><span>Ton gardien / Tireur adverse</span><span>${so.myGkOvr} / ${so.oppAttOvr}</span></div>
      </div>
    </div>
    <div class="cr-footer-cta">
      <button class="cr-btn-ghost full" id="crSimShootoutBtn">Simuler la fin de la séance</button>
    </div>
  `;

  rootEl.querySelectorAll('[data-pendir]').forEach((b) => {
    b.onclick = async () => {
      await takeShootoutKick(b.dataset.pendir);
      if (!getActiveCareer()?.pendingShootout) onGoReport();
      else rerender();
    };
  });
  rootEl.querySelector('#crSimShootoutBtn')?.addEventListener('click', async () => {
    await simulatePendingShootout();
    onGoReport();
  });
}

export function renderReportView(rootEl, { onGoHub, onGoShootout, onGoOffseason }) {
  const career = getActiveCareer();
  const r = career?.lastMatchReport;
  if (!r) { onGoHub(); return; }
  const wx = WEATHER_TYPES[r.weather] || WEATHER_TYPES.CLEAR;
  const compTxt = r.comp === 'EURO' ? 'Coupe d\'Europe' : r.comp === 'CUP' ? 'Coupe Nationale' : `Journée ${r.round}`;
  const hasShootout = Boolean(career?.pendingShootout);
  const outBadge = hasShootout ? 'gold' : r.outcome === 'W' ? 'win' : r.outcome === 'L' ? 'loss' : 'draw';
  const outLabel = hasShootout ? 'TIRS AU BUT' : r.outcome === 'W' ? 'VICTOIRE' : r.outcome === 'L' ? 'DÉFAITE' : 'NUL';

  rootEl.innerHTML = `
    <div class="cr-head">
      <div>
        <h2>${compTxt}</h2>
        <div class="cr-head-sub">${r.simulated ? 'Match simulé' : 'Match joué'} · Saison ${r.season}</div>
      </div>
      <span class="cr-badge">${wx.icon} ${wx.label}</span>
    </div>
    <div class="cr-scroll">
      <div class="cr-match-hero report">
        <div class="cr-hero-top">
          <span class="cr-badge ${outBadge}">${outLabel}</span>
        </div>
        <div class="cr-versus">
          <div class="cr-team-col">
            <span class="cr-kit lg" style="background:${r.homeShirt || '#1d4ed8'};color:${r.homeNum || '#fff'};">${esc(r.homeShort || 'DOM')}</span>
            <span class="cr-team-name">${esc(r.homeName)}</span>
          </div>
          <div class="cr-score-box">${r.hg} - ${r.ag}</div>
          <div class="cr-team-col">
            <span class="cr-kit lg" style="background:${r.awayShirt || '#b91c1c'};color:${r.awayNum || '#fff'};">${esc(r.awayShort || 'EXT')}</span>
            <span class="cr-team-name">${esc(r.awayName)}</span>
          </div>
        </div>
        ${r.penScore ? `<div class="cr-meta" style="margin-bottom:4px;">Tirs au but : <b>${esc(r.penScore)}</b></div>` : ''}
        ${r.cupNote ? `<div class="cr-hero-note">${esc(r.cupNote)}</div>` : ''}
        <div class="cr-scorers">
          ${r.scorers?.length
            ? r.scorers.map((s) => `<span>⚽ ${s.min}' ${esc(s.name)}${s.assist ? ` <small class="cr-meta">(${esc(s.assist)})</small>` : ''}</span>`).join('')
            : '<span>Aucun but inscrit</span>'}
        </div>
      </div>

      ${r.traitNotes?.length ? `
        <div class="cr-panel accent-gold">
          <label class="cr-lbl">Traits décisifs</label>
          <div class="cr-note-list">${r.traitNotes.map((t) => `<div>${esc(t)}</div>`).join('')}</div>
        </div>
      ` : ''}

      ${r.finance ? `
        <div class="cr-panel">
          <label class="cr-lbl">Bilan financier hebdo</label>
          <div class="cr-kv"><span>Droits TV</span><span class="pos">+${fmtMoney(r.finance.tv)}</span></div>
          <div class="cr-kv"><span>Billetterie</span><span class="pos">+${fmtMoney(r.finance.tickets)}</span></div>
          <div class="cr-kv"><span>Masse salariale (${r.finance.playerCount || '—'} joueurs)</span><span class="neg">-${fmtMoney(r.finance.wages)}</span></div>
          ${r.finance.staffWages ? `<div class="cr-kv"><span>Salaires staff</span><span class="neg">-${fmtMoney(r.finance.staffWages)}</span></div>` : ''}
          <div class="cr-kv"><span>Entretien infras</span><span class="neg">-${fmtMoney(r.finance.upkeep)}</span></div>
          <div class="cr-kv total"><span>Solde net</span><span class="${r.finance.net >= 0 ? 'pos' : 'neg'}">${r.finance.net >= 0 ? '+' : ''}${fmtMoney(r.finance.net)}</span></div>
        </div>
      ` : ''}

      ${r.trainingNotes?.length ? `
        <div class="cr-panel accent-green">
          <label class="cr-lbl">Progression entraînement</label>
          <div class="cr-note-list">${r.trainingNotes.map((t) => `<div>▲ ${esc(t)}</div>`).join('')}</div>
        </div>
      ` : ''}

      ${r.injuries?.length ? `
        <div class="cr-panel accent-red">
          <label class="cr-lbl">Infirmerie</label>
          <div class="cr-note-list">${r.injuries.map((x) => `<div>🚑 ${esc(x.name)} (${x.weeks} sem.)</div>`).join('')}</div>
        </div>
      ` : ''}

      ${r.cards?.length ? `
        <div class="cr-panel accent-gold">
          <label class="cr-lbl">Discipline</label>
          <div class="cr-note-list">${r.cards.map((x) => `<div>${x.type === 'R' ? '🟥' : '🟨'} ${esc(x.name)}</div>`).join('')}</div>
        </div>
      ` : ''}

      ${r.otherResults?.length ? `
        <div class="cr-panel">
          <label class="cr-lbl">Autres scores de la journée</label>
          <div class="cr-mini-scores">
            ${r.otherResults.slice(0, 8).map((o) => `<span>${esc(o.homeShort)} <b>${o.hg}-${o.ag}</b> ${esc(o.awayShort)}</span>`).join('')}
          </div>
        </div>
      ` : ''}
    </div>

    <div class="cr-footer-cta">
      ${hasShootout
        ? `<button class="cr-btn-gold full" id="crGoShootoutBtn">⚽ Jouer les tirs au but</button>`
        : r.finishedIntro
          ? `<button class="cr-btn-primary full" id="crGoS1Btn">🏆 Démarrer la Saison 1</button>`
          : r.seasonFinished
            ? `<button class="cr-btn-gold full" id="crGoOffseasonBtn">🌴 Bilan de saison & Intersaison</button>`
            : `<button class="cr-btn-primary full" id="crContBtn">Continuer</button>`}
    </div>
  `;

  rootEl.querySelector('#crGoShootoutBtn')?.addEventListener('click', onGoShootout);
  rootEl.querySelector('#crContBtn')?.addEventListener('click', onGoHub);
  rootEl.querySelector('#crGoS1Btn')?.addEventListener('click', async () => { await startSeason1FromIntro(); onGoHub(); });
  rootEl.querySelector('#crGoOffseasonBtn')?.addEventListener('click', async () => { await enterOffseason(); onGoOffseason(); });
}

export function renderOffseasonView(rootEl, { onGoHub, onGoSlots }) {
  const career = getActiveCareer();
  const s = career?.offseasonSummary;
  if (!s) { onGoHub(); return; }
  const movedTxt = s.userMoved === 'PROMOTED'
    ? '⬆️ PROMOTION EN D1 !'
    : s.userMoved === 'RELEGATED'
      ? '⬇️ Relégation en D2'
      : `Maintien en D${s.newDiv}`;

  rootEl.innerHTML = `
    <div class="cr-head">
      <div>
        <h2>Intersaison · S${s.season}</h2>
        <div class="cr-head-sub">Vacances, bilan & offres de clubs</div>
      </div>
      <span class="cr-badge gold">🌴</span>
    </div>
    <div class="cr-scroll">
      <div class="cr-match-hero report">
        <div class="cr-hero-top">
          <span class="cr-badge ${s.userMoved === 'PROMOTED' ? 'win' : s.userMoved === 'RELEGATED' ? 'loss' : 'gold'}">${movedTxt}</span>
        </div>
        <div style="font-size:26px;font-weight:900;color:var(--cr-gold);margin:4px 0;">${s.rank}e · ${s.pts} pts</div>
        <div class="cr-meta">${esc(s.clubName)} — ${esc(s.leagueName)} (${s.w}V · ${s.d}N · ${s.l}D)</div>
        <div class="cr-hero-note">Prime de classement : +${fmtMoney(s.prizeMoney)}${s.euroNextName ? ` · Qualifié : ${esc(s.euroNextName)}` : ''}</div>
      </div>

      ${s.managerRetired ? `
        <div class="cr-panel accent-gold">
          <label class="cr-lbl">Retraite du coach</label>
          <div class="cr-meta">Tu as atteint ton âge de retraite (${career.manager.age} ans). Tu peux repartir sur un nouveau slot ou continuer une dernière saison.</div>
        </div>
      ` : ''}

      <div class="cr-panel">
        <label class="cr-lbl">Mouvements d'effectif</label>
        <div class="cr-kv"><span>Jeunes promus</span><span>${s.youthPromoted?.length || 0}</span></div>
        ${s.youthPromoted?.length ? `<div class="cr-note-list">${s.youthPromoted.map((y) => `<div>🌱 ${esc(y)}</div>`).join('')}</div>` : ''}
        ${s.progressedNames?.length ? `<div class="cr-note-list" style="margin-top:6px;">${s.progressedNames.map((y) => `<div>▲ ${esc(y)}</div>`).join('')}</div>` : ''}
        ${s.retiredNames?.length ? `<div class="cr-note-list" style="margin-top:6px;">${s.retiredNames.map((y) => `<div>🏁 Retraite : ${esc(y)}</div>`).join('')}</div>` : ''}
      </div>

      ${s.infraAlerts?.length ? `
        <div class="cr-panel accent-red">
          <label class="cr-lbl">État des infrastructures</label>
          <div class="cr-note-list">${s.infraAlerts.map((a) => `<div>🏚️ ${esc(a)}</div>`).join('')}</div>
        </div>
      ` : ''}

      ${s.expiringContracts?.length ? `
        <div class="cr-panel accent-gold">
          <label class="cr-lbl">Contrats à prolonger</label>
          <div class="cr-note-list">${s.expiringContracts.map((c) => `<div>📝 ${esc(c)}</div>`).join('')}</div>
          <div class="cr-meta" style="margin-top:4px;">Ouvre l'onglet <b>Équipe → Entraîn.</b> ou la fiche joueur pour prolonger.</div>
        </div>
      ` : ''}

      ${s.euroChampions && Object.keys(s.euroChampions).length ? `
        <div class="cr-panel">
          <label class="cr-lbl">Champions d'Europe S${s.season}</label>
          ${Object.entries(s.euroChampions).map(([k, name]) => `
            <div class="cr-kv"><span>${EURO_COMPS[k]?.icon || '🏆'} ${EURO_COMPS[k]?.name || k}</span><strong>${esc(name)}</strong></div>
          `).join('')}
        </div>
      ` : ''}

      <label class="cr-lbl" style="margin:4px 0 6px 2px;">Offres pour la Saison ${s.season + 1}</label>
      <div class="cr-stack">
        ${(s.jobOffers || []).map((o) => `
          <div class="cr-card">
            ${kitBadge(o)}
            <div class="cr-grow">
              <strong>${esc(o.name)}</strong>
              <span class="cr-meta">${COUNTRIES[o.countryId]?.flag || ''} D${o.div} · OVR ${o.ovr} · Budget ${fmtMoney(o.budget)}</span>
            </div>
            <button class="cr-btn-ghost sm" data-accept="${o.clubId}">Signer</button>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="cr-footer-cta cr-row-2">
      <button class="cr-btn-primary" id="crStayBtn">Rester à ${esc(s.clubName)}</button>
      ${s.managerRetired ? `<button class="cr-btn-ghost" id="crRetireExitBtn">← Slots</button>` : ''}
    </div>
  `;

  rootEl.querySelector('#crStayBtn')?.addEventListener('click', async () => {
    await confirmNextSeason(null);
    onGoHub();
  });
  rootEl.querySelectorAll('[data-accept]').forEach((b) => {
    b.onclick = async () => {
      await confirmNextSeason(b.dataset.accept);
      onGoHub();
    };
  });
  rootEl.querySelector('#crRetireExitBtn')?.addEventListener('click', onGoSlots);
}
