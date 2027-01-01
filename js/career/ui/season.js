import { COUNTRIES, COUNTRY_ORDER, WEATHER_TYPES } from '../../data/countries.js';
import { computeTeamOvr } from '../generator.js';
import { EURO_COMPS, getTableZone } from '../europe.js';
import { getLeagueStats } from '../season.js';
import { getInternationalHistory } from '../international.js';
import {
  getActiveCareer,
  getUserClub,
  startSeason1FromIntro,
  enterOffseason,
  confirmNextSeason,
  takeShootoutKick,
  simulatePendingShootout,
} from '../state.js';
import { esc, fmtMoney, kitBadge } from './helpers.js';

const CUP_STAGES = [
  { stage: 1, label: '16es de finale' },
  { stage: 2, label: '8es de finale' },
  { stage: 3, label: 'Quarts de finale' },
  { stage: 4, label: 'Demi-finale' },
  { stage: 5, label: 'FINALE' },
];

function ensureTableUiState(career, ui) {
  if (!ui.tableSubTab || !['LEAGUE', 'CUP', 'PLAYERS', 'EUROPE', 'NATIONS', 'BALLON'].includes(ui.tableSubTab)) {
    ui.tableSubTab = 'LEAGUE';
  }
  if (!ui.tableCountry || !career.countries?.[ui.tableCountry]) {
    ui.tableCountry = career.countryId;
  }
  if (ui.tableDiv !== 1 && ui.tableDiv !== 2) {
    ui.tableDiv = career.div || 1;
  }
  if (!ui.euroCompTab || !['UCL', 'UEL', 'UECL'].includes(ui.euroCompTab)) {
    ui.euroCompTab = career.europe?.userComp || 'UCL';
  }
}

function renderLeagueSelector(career, ui) {
  const isMine = ui.tableCountry === career.countryId && ui.tableDiv === career.div;
  return `
    <div class="cr-panel" style="margin-bottom:6px;">
      <div class="cr-kv" style="margin-bottom:6px;">
        <label class="cr-lbl" style="margin:0;">Championnat affiché</label>
        ${!isMine ? `<button class="cr-btn-ghost xs" id="crTableMyLeague">Mon championnat</button>` : `<span class="cr-badge gold">Actuel</span>`}
      </div>
      <div class="cr-pill-row" style="margin-bottom:6px;">
        ${COUNTRY_ORDER.map((cid) => `
          <button class="cr-pill ${ui.tableCountry === cid ? 'active' : ''}" data-tcid="${cid}">${COUNTRIES[cid].flag} ${cid}</button>
        `).join('')}
      </div>
      <div class="cr-seg">
        <button class="${ui.tableDiv === 1 ? 'active' : ''}" data-tdiv="1">Division 1</button>
        <button class="${ui.tableDiv === 2 ? 'active' : ''}" data-tdiv="2">Division 2</button>
      </div>
    </div>
  `;
}

function renderCupSubTab(career, club) {
  const cup = career.cup;
  const flag = COUNTRIES[career.countryId]?.flag || '🏆';
  if (!cup || !cup.active) {
    return `
      <div class="cr-panel">
        <label class="cr-lbl">${flag} Coupe Nationale</label>
        <div class="cr-meta">La Coupe Nationale démarre en Saison 1 (5 tours à élimination directe, des 16es jusqu'à la Finale).</div>
      </div>
    `;
  }

  const log = Array.isArray(cup.log) ? cup.log : [];
  const statusBadge = cup.won
    ? `<span class="cr-badge win">🏆 VAINQUEUR</span>`
    : cup.eliminated
      ? `<span class="cr-badge loss">Éliminé</span>`
      : `<span class="cr-badge gold">${esc(cup.roundName || 'En lice')}</span>`;

  const oppClub = cup.opponentId ? career.clubs?.[cup.opponentId] : null;

  return `
    <div class="cr-panel ${cup.won ? 'accent-gold' : ''}">
      <div class="cr-kv" style="margin-bottom:4px;">
        <strong>${flag} Coupe Nationale · S${career.season}</strong>
        ${statusBadge}
      </div>
      ${!cup.won && !cup.eliminated && oppClub ? `
        <div class="cr-meta">Prochain tour : <b data-club-id="${oppClub.id}" style="cursor:pointer;text-decoration:underline;">${esc(oppClub.name)}</b> (${cup.isHome ? 'Dom.' : 'Ext.'} · OVR ${computeTeamOvr(oppClub)})</div>
      ` : ''}
    </div>

    <div class="cr-panel">
      <label class="cr-lbl">🌳 Parcours de ${esc(club.name)}</label>
      <div class="cr-stack" style="margin-top:6px;">
        ${CUP_STAGES.map(({ stage, label }) => {
          const entry = log.find((x) => x.stage === stage);
          if (entry) {
            return `
              <div class="cr-card" style="cursor:pointer;" data-club-id="${entry.oppId}">
                <span class="cr-badge ${entry.won ? 'win' : 'loss'}">${entry.won ? '✓' : '✕'}</span>
                <div class="cr-grow">
                  <strong>${label}</strong>
                  <span class="cr-meta">${entry.isHome ? 'Dom.' : 'Ext.'} vs ${esc(entry.oppName)}</span>
                </div>
                <span class="cr-badge ${entry.won ? 'win' : 'loss'}">${esc(entry.score || (entry.won ? 'Qualifié' : 'Éliminé'))}</span>
              </div>
            `;
          }
          if (!cup.won && !cup.eliminated && cup.stage === stage && oppClub) {
            return `
              <div class="cr-card picked" style="cursor:pointer;" data-club-id="${oppClub.id}">
                <span class="cr-badge gold">●</span>
                <div class="cr-grow">
                  <strong>${label}</strong>
                  <span class="cr-meta">${cup.isHome ? 'Dom.' : 'Ext.'} vs ${esc(oppClub.name)} (OVR ${computeTeamOvr(oppClub)})</span>
                </div>
                <span class="cr-badge gold">${cup.pendingMatch ? 'À jouer' : 'Qualifié'}</span>
              </div>
            `;
          }
          return `
            <div class="cr-card" style="opacity:0.45;">
              <span class="cr-badge">—</span>
              <div class="cr-grow">
                <strong>${label}</strong>
                <span class="cr-meta">${cup.eliminated ? 'Non atteint' : 'À venir'}</span>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function computeEuroPlayerStats(career, clubIds, userClubId) {
  const scorers = [];
  const assists = [];
  const best = [];
  for (const cid of clubIds || []) {
    const c = career.clubs?.[cid];
    if (!c?.roster) continue;
    const flag = COUNTRIES[c.country]?.flag || '';
    for (const p of c.roster) {
      const gs = Array.isArray(p.gsBy?.EURO) ? p.gsBy.EURO : [0, 0, 0, 0, 0, 0, 0];
      const mp = gs[0] || 0;
      const g = gs[1] || 0;
      const a = gs[2] || 0;
      const base = { id: p.id, name: p.n, clubShort: c.short, flag, mp, isMine: c.id === userClubId };
      if (g > 0) scorers.push({ ...base, goals: g });
      if (a > 0) assists.push({ ...base, assists: a });
      if (mp > 0) {
        const rat = Math.min(9.5, 6.2 + (p.ovr - 70) * 0.03 + (g * 0.45 + a * 0.3) / Math.max(1, mp));
        best.push({ ...base, goals: g, assists: a, rat });
      }
    }
  }
  scorers.sort((a, b) => b.goals - a.goals || a.mp - b.mp);
  assists.sort((a, b) => b.assists - a.assists || a.mp - b.mp);
  best.sort((a, b) => b.rat - a.rat || b.goals - a.goals);
  return {
    scorers: scorers.slice(0, 8),
    assists: assists.slice(0, 8),
    best: best.slice(0, 8),
  };
}

function computeBallonDor(career, userClubId) {
  const list = [];
  for (const club of Object.values(career.clubs || {})) {
    for (const p of club.roster || []) {
      const gs = Array.isArray(p.gs) ? p.gs : [0, 0, 0, 0, 0, 0, 0];
      const mp = gs[0] || 0;
      const goals = gs[1] || 0;
      const assists = gs[2] || 0;
      const ratSum = gs[6] || 0;
      let avgRat = 0;
      if (mp > 0 && ratSum > 0) avgRat = ratSum / mp;
      else if (mp > 0) avgRat = Math.min(9.5, 6.2 + (p.ovr - 70) * 0.03 + (goals * 0.45 + assists * 0.3) / Math.max(1, mp));
      else continue;
      const score = avgRat + (club.div === 1 ? 0.15 : 0);
      list.push({
        id: p.id, name: p.n, pos: p.pos, ovr: p.ovr, club: club.short, clubId: club.id,
        flag: COUNTRIES[club.country]?.flag || '', mp, goals, assists, avgRat, score, isMine: club.id === userClubId,
      });
    }
  }
  return list.sort((a, b) => (b.score - a.score) || (b.goals - a.goals) || (b.ovr - a.ovr)).slice(0, 20);
}

export function renderTableTab(career, club, _userLg, ui) {
  ensureTableUiState(career, ui);
  const selLg = career.countries?.[ui.tableCountry]?.leagues?.[ui.tableDiv];
  let inner = '';

  if (ui.tableSubTab === 'LEAGUE' && selLg) {
    inner = `
      ${renderLeagueSelector(career, ui)}
      <div class="cr-meta" style="padding:0 2px 4px;">${COUNTRIES[ui.tableCountry]?.flag || ''} ${esc(selLg.name)} · touche un club pour voir sa compo</div>
      <div class="cr-panel flush">
        <div class="cr-trow head"><span>#</span><span>Club</span><span>OVR</span><span>J</span><span>DB</span><span>Pts</span></div>
        ${selLg.table.map((r, idx) => {
          const c = career.clubs[r.clubId];
          const zone = getTableZone(ui.tableDiv, idx + 1, selLg.table.length);
          const me = r.clubId === club.id;
          return `
            <div class="cr-trow ${me ? 'me' : ''} ${zone ? `z-${zone.toLowerCase()}` : ''}" data-club-id="${r.clubId}" style="cursor:pointer;">
              <span class="cr-rk">${idx + 1}</span>
              <span class="cr-tname">${esc(c?.name || r.clubId)}</span>
              <span class="cr-meta" style="font-weight:800;">${c ? computeTeamOvr(c) : '—'}</span>
              <span>${r.p}</span>
              <span>${r.gf - r.ga >= 0 ? '+' : ''}${r.gf - r.ga}</span>
              <strong>${r.pts}</strong>
            </div>
          `;
        }).join('')}
      </div>
      <div class="cr-legend">
        ${ui.tableDiv === 1
          ? `<span><i class="dot ucl"></i>LDC</span><span><i class="dot uel"></i>EL</span><span><i class="dot uecl"></i>CONF</span><span><i class="dot rel"></i>Relég.</span>`
          : `<span><i class="dot promo"></i>Montée D1</span>`}
      </div>
    `;
  } else if (ui.tableSubTab === 'CUP') {
    inner = renderCupSubTab(career, club);
  } else if (ui.tableSubTab === 'PLAYERS' && selLg) {
    const ls = getLeagueStats(career, ui.tableCountry, ui.tableDiv);
    inner = `
      ${renderLeagueSelector(career, ui)}
      <div class="cr-panel">
        <label class="cr-lbl">Meilleurs buteurs · ${COUNTRIES[ui.tableCountry]?.flag || ''} ${esc(selLg.name)}</label>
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
        <label class="cr-lbl">Meilleurs passeurs · ${COUNTRIES[ui.tableCountry]?.flag || ''} ${esc(selLg.name)}</label>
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
    const compKey = ui.euroCompTab;
    const meta = EURO_COMPS[compKey] || EURO_COMPS.UCL;
    const ids = euro?.comps?.[compKey] || [];
    const table = euro?.tables?.[compKey] || ids.map((clubId) => ({ clubId, p: 0, gf: 0, ga: 0, pts: 0 }));
    const isMineComp = euro?.userComp === compKey;
    const champId = euro?.champions?.[compKey];
    const eStats = computeEuroPlayerStats(career, ids, club.id);

    inner = `
      <div class="cr-seg" style="margin-bottom:6px;">
        <button class="${compKey === 'UCL' ? 'active' : ''}" data-ecmp="UCL">🏆 LDC</button>
        <button class="${compKey === 'UEL' ? 'active' : ''}" data-ecmp="UEL">🥈 EL</button>
        <button class="${compKey === 'UECL' ? 'active' : ''}" data-ecmp="UECL">🥉 CONF</button>
      </div>

      <div class="cr-panel ${isMineComp ? 'accent-gold' : ''}">
        <div class="cr-kv">
          <strong>${meta.icon} ${meta.name}</strong>
          ${isMineComp
            ? `<span class="cr-badge gold">${euro.won ? 'Vainqueur !' : euro.eliminated ? 'Éliminé' : esc(euro.roundName)}</span>`
            : `<span class="cr-badge">${ids.length} clubs</span>`}
        </div>
        ${isMineComp && euro.opponentId && !euro.eliminated && !euro.won ? `
          <div class="cr-meta" style="margin-top:4px;">Prochain duel : <b data-club-id="${euro.opponentId}" style="text-decoration:underline;cursor:pointer;">${esc(career.clubs?.[euro.opponentId]?.name || '')}</b> (${euro.isHome ? 'Dom.' : 'Ext.'})</div>
        ` : ''}
        ${champId && career.clubs?.[champId] ? `<div class="cr-meta" style="margin-top:4px;">Champion : <b data-club-id="${champId}" style="text-decoration:underline;cursor:pointer;">${esc(career.clubs[champId].name)}</b></div>` : ''}
      </div>

      ${euro?.brackets?.[compKey] ? (() => {
        const br = euro.brackets[compKey];
        const fmtTie = (t) => {
          if (!t) return '';
          const a = career.clubs?.[t.aId]?.short || '—';
          const b = career.clubs?.[t.bId]?.short || '—';
          const sc = t.ga !== null && t.gb !== null ? `<b>${t.ga}-${t.gb}${t.pen ? ' (tab)' : ''}</b>` : '<span class="cr-meta">vs</span>';
          const me = t.aId === club.id || t.bId === club.id;
          const aAttr = t.aId ? `data-club-id="${t.aId}" style="cursor:pointer;text-decoration:underline;"` : '';
          const bAttr = t.bId ? `data-club-id="${t.bId}" style="cursor:pointer;text-decoration:underline;"` : '';
          return `<div class="cr-kv ${me ? 'pos' : ''}" style="font-size:12px;"><span ${aAttr}>${esc(a)}</span>${sc}<span ${bAttr}>${esc(b)}</span></div>`;
        };
        return `
          <div class="cr-panel">
            <label class="cr-lbl">🌳 Tableau éliminatoire (${meta.short})</label>
            <div class="cr-meta" style="margin:4px 0 2px;">Quarts de finale</div>
            ${(br.qf || []).map(fmtTie).join('')}
            ${br.sf?.length ? `<div class="cr-meta" style="margin:6px 0 2px;">Demi-finales</div>${br.sf.map(fmtTie).join('')}` : ''}
            ${br.final ? `<div class="cr-meta" style="margin:6px 0 2px;">FINALE</div>${fmtTie(br.final)}` : ''}
          </div>
        `;
      })() : ''}

      ${table.length ? `
        <div class="cr-meta" style="padding:0 2px;">Phase de Ligue (Top 8 qualifié en Quarts) · touche un club pour voir sa compo</div>
        <div class="cr-panel flush">
          <div class="cr-trow head"><span>#</span><span>Club</span><span>OVR</span><span>J</span><span>DB</span><span>Pts</span></div>
          ${table.map((r, idx) => {
            const c = career.clubs?.[r.clubId];
            const me = r.clubId === club.id;
            const zoneCls = idx < 8 ? 'z-ucl' : '';
            return `
              <div class="cr-trow ${me ? 'me' : ''} ${zoneCls}" data-club-id="${r.clubId}" style="cursor:pointer;">
                <span class="cr-rk">${idx + 1}</span>
                <span class="cr-tname">${COUNTRIES[c?.country]?.flag || ''} ${esc(c?.name || r.clubId)}</span>
                <span class="cr-meta" style="font-weight:800;">${c ? computeTeamOvr(c) : '—'}</span>
                <span>${r.p}</span>
                <span>${r.gf - r.ga >= 0 ? '+' : ''}${r.gf - r.ga}</span>
                <strong>${r.pts}</strong>
              </div>
            `;
          }).join('')}
        </div>
      ` : `<div class="cr-panel"><div class="cr-meta">Les Coupes d'Europe démarrent en Saison 1.</div></div>`}

      <div class="cr-panel">
        <label class="cr-lbl">Buteurs (${meta.short})</label>
        ${eStats.scorers.length
          ? eStats.scorers.map((p, i) => `
              <div class="cr-leader-row ${p.isMine ? 'me' : ''}" data-detail="${p.id}">
                <span>${i + 1}. ${esc(p.name)} <small class="cr-meta">${p.flag} ${esc(p.clubShort)}</small></span>
                <strong>${p.goals} ⚽</strong>
              </div>
            `).join('')
          : `<div class="cr-meta">Aucun but enregistré.</div>`}
      </div>

      <div class="cr-panel">
        <label class="cr-lbl">Passeurs (${meta.short})</label>
        ${eStats.assists.length
          ? eStats.assists.map((p, i) => `
              <div class="cr-leader-row ${p.isMine ? 'me' : ''}" data-detail="${p.id}">
                <span>${i + 1}. ${esc(p.name)} <small class="cr-meta">${p.flag} ${esc(p.clubShort)}</small></span>
                <strong>${p.assists} PD</strong>
              </div>
            `).join('')
          : `<div class="cr-meta">Aucune passe décisive enregistrée.</div>`}
      </div>

      <div class="cr-panel">
        <label class="cr-lbl">Meilleurs joueurs (${meta.short})</label>
        ${eStats.best.length
          ? eStats.best.map((p, i) => `
              <div class="cr-leader-row ${p.isMine ? 'me' : ''}" data-detail="${p.id}">
                <span>${i + 1}. ${esc(p.name)} <small class="cr-meta">${p.flag} ${esc(p.clubShort)} · ${p.goals}⚽ ${p.assists}PD</small></span>
                <strong>${p.rat.toFixed(2)}</strong>
              </div>
            `).join('')
          : `<div class="cr-meta">Aucune note enregistrée.</div>`}
      </div>
    `;
  } else if (ui.tableSubTab === 'NATIONS') {
    const intl = getInternationalHistory(career);
    const fmtTie = (t) => `
      <div class="cr-kv" style="font-size:12px;">
        <span>${t.aFlag} ${esc(t.aName)}</span>
        <b>${t.ga}-${t.gb}${t.pen ? ' (tab)' : ''}</b>
        <span>${esc(t.bName)} ${t.bFlag}</span>
      </div>
    `;
    inner = `
      <div class="cr-panel accent-gold">
        <label class="cr-lbl">🌍 Compétitions Internationales</label>
        <div class="cr-meta">L'Euro se joue tous les étés pairs (S2, S6…) et la Coupe du Monde tous les 4 ans (S4, S8…).</div>
      </div>
      ${intl.length ? intl.map((t) => `
        <div class="cr-panel">
          <div class="cr-kv" style="margin-bottom:4px;">
            <strong>${t.icon} ${esc(t.name)} (S${t.season})</strong>
            <span class="cr-badge gold">${t.winnerFlag} ${esc(t.winnerName)}</span>
          </div>
          <div class="cr-meta" style="margin-bottom:6px;">Finale : ${t.winnerFlag} ${esc(t.winnerName)} ${t.finalScore} ${t.runnerUpFlag} ${esc(t.runnerUpName)} · Buteur : ${esc(t.topScorer)}</div>
          ${t.bracket?.sf?.length ? `<div class="cr-meta" style="margin:4px 0 2px;">Demi-finales</div>${t.bracket.sf.map(fmtTie).join('')}` : ''}
          ${t.bracket?.final ? `<div class="cr-meta" style="margin:4px 0 2px;">Finale</div>${fmtTie(t.bracket.final)}` : ''}
        </div>
      `).join('') : `<div class="cr-panel"><div class="cr-meta">Aucun tournoi d'été disputé pour l'instant (premier Euro à la fin de la Saison 2).</div></div>`}
    `;
  } else {
    const ballon = computeBallonDor(career, club.id);
    inner = `
      <div class="cr-panel accent-gold">
        <label class="cr-lbl">🏅 Course au Ballon d'Or (note moyenne · Monde)</label>
        ${ballon.length
          ? ballon.map((p, idx) => `
              <div class="cr-leader-row ${p.isMine ? 'me' : ''}" data-detail="${p.id}">
                <span>${idx + 1}. ${esc(p.name)} <small class="cr-meta">${p.flag} ${esc(p.club)} · ${p.goals}⚽ ${p.assists}PD</small></span>
                <strong>${p.avgRat.toFixed(2)}</strong>
              </div>
            `).join('')
          : `<div class="cr-meta">Joue quelques matchs pour lancer le classement du Ballon d'Or.</div>`}
      </div>
    `;
  }

  return `
    <div class="cr-seg" style="margin-bottom:6px;">
      <button class="${ui.tableSubTab === 'LEAGUE' ? 'active' : ''}" data-tsub="LEAGUE">Ligue</button>
      <button class="${ui.tableSubTab === 'CUP' ? 'active' : ''}" data-tsub="CUP">Coupe</button>
      <button class="${ui.tableSubTab === 'EUROPE' ? 'active' : ''}" data-tsub="EUROPE">Euro</button>
      <button class="${ui.tableSubTab === 'PLAYERS' ? 'active' : ''}" data-tsub="PLAYERS">Stats</button>
      <button class="${ui.tableSubTab === 'NATIONS' ? 'active' : ''}" data-tsub="NATIONS">🌍</button>
      <button class="${ui.tableSubTab === 'BALLON' ? 'active' : ''}" data-tsub="BALLON">🏅</button>
    </div>
    ${inner}
  `;
}

export function bindTableEvents(rootEl, ui, rerender) {
  const career = getActiveCareer();
  rootEl.querySelectorAll('[data-tsub]').forEach((b) => { b.onclick = () => { ui.tableSubTab = b.dataset.tsub; rerender(); }; });
  rootEl.querySelectorAll('[data-tcid]').forEach((b) => { b.onclick = () => { ui.tableCountry = b.dataset.tcid; rerender(); }; });
  rootEl.querySelectorAll('[data-tdiv]').forEach((b) => { b.onclick = () => { ui.tableDiv = Number(b.dataset.tdiv); rerender(); }; });
  rootEl.querySelectorAll('[data-ecmp]').forEach((b) => { b.onclick = () => { ui.euroCompTab = b.dataset.ecmp; rerender(); }; });
  rootEl.querySelector('#crTableMyLeague')?.addEventListener('click', () => {
    if (!career) return;
    ui.tableCountry = career.countryId; ui.tableDiv = career.div; rerender();
  });
  rootEl.querySelectorAll('[data-detail]').forEach((el) => {
    el.onclick = () => { ui.detailPlayerId = el.dataset.detail; ui.detailNotice = ''; rerender(); };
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
          ${r.finance.merch ? `<div class="cr-kv"><span>Merchandising</span><span class="pos">+${fmtMoney(r.finance.merch)}</span></div>` : ''}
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

      ${s.summerTournament ? `
        <div class="cr-panel accent-gold">
          <label class="cr-lbl">${s.summerTournament.icon} ${esc(s.summerTournament.name)} (Été S${s.season})</label>
          <div class="cr-kv"><span>Vainqueur</span><strong>🏆 ${s.summerTournament.winnerFlag} ${esc(s.summerTournament.winnerName)}</strong></div>
          <div class="cr-kv"><span>Finale</span><span>${s.summerTournament.winnerFlag} ${esc(s.summerTournament.winnerName)} <b>${s.summerTournament.finalScore}</b> ${s.summerTournament.runnerUpFlag} ${esc(s.summerTournament.runnerUpName)}</span></div>
          <div class="cr-kv"><span>Meilleur buteur</span><span>${esc(s.summerTournament.topScorer)}</span></div>
        </div>
      ` : ''}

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
          <div class="cr-meta" style="margin-top:4px;">Ouvre l'onglet <b>Équipe → Contrats</b> pour prolonger.</div>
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
