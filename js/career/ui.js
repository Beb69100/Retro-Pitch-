import { COUNTRIES, COUNTRY_ORDER, WEATHER_TYPES } from '../data/countries.js';
import { loadCareerSlot } from '../storage.js';
import { getEligibleStarterClubs, computeTeamOvr } from './generator.js';
import {
  getActiveCareer,
  createNewCareer,
  openCareerFromSlot,
  removeCareerSlot,
  autoFixUnavailableStarters,
  getUnavailableStarters,
  getUserClub,
  getUserLeague,
  getNextFixture,
  simulateNextCareerMatch,
  startSeason1FromIntro,
  enterOffseason,
  confirmSackedReboundClub,
  toEngineTeamPayload,
  resolveInternationalBreak,
  dismissBreakReport,
} from './state.js';
import { getWindowLabel, INFRA_DEFS } from './market.js';
import { getEuroCompMeta } from './europe.js';
import { isSeasonOver } from './season.js';
import { esc, fmtMoney, kitBadge } from './ui/helpers.js';
import {
  renderPitchVisual,
  renderSquadTab,
  renderPlayerModal,
  bindSquadEvents,
  bindPlayerModalEvents,
} from './ui/squad.js';
import { renderMarketTab, bindMarketEvents } from './ui/market.js';
import { renderClubTab, bindClubEvents } from './ui/club.js';
import {
  renderTableTab,
  bindTableEvents,
  renderShootoutView,
  renderReportView,
  renderOffseasonView,
} from './ui/season.js';

let rootEl = null;
let onPlayMatchCb = null;
let onCloseCb = null;
let selectedSlot = 1;
let createCountry = 'FRA';
let createClubId = null;
let view = 'SLOTS';

const ui = {
  currentTab: 'HOME',
  homeSubTab: 'NEXT',
  squadSubTab: 'COMPO',
  tableSubTab: 'LEAGUE',
  marketSubTab: 'BUY',
  marketPos: 'ALL',
  marketQuery: '',
  noticeMsg: '',
  detailPlayerId: null,
  detailNotice: '',
  inspectClubId: null,
  inspectClubSubTab: 'COMPO',
  menuOpen: false,
  coachModalOpen: false,
  guideModalOpen: false,
  pickSwapIdx: null,
  _lastScrollKey: '',
  _savedScrollTop: 0,
};

export function initCareerUI({ container, onPlayMatch, onClose }) {
  rootEl = container;
  onPlayMatchCb = onPlayMatch;
  onCloseCb = onClose;
}

export async function openCareerScreen() {
  if (!rootEl) return;
  rootEl.classList.add('open');
  view = 'SLOTS';
  ui.detailPlayerId = null;
  ui.detailNotice = '';
  ui.inspectClubId = null;
  ui.menuOpen = false;
  ui.coachModalOpen = false;
  ui.guideModalOpen = false;
  ui.noticeMsg = '';
  await render();
}

export function closeCareerScreen() {
  if (!rootEl) return;
  rootEl.classList.remove('open');
  if (onCloseCb) onCloseCb();
}

export async function returnToCareerFromMatch(report) {
  if (!rootEl) return;
  const career = getActiveCareer();
  rootEl.classList.add('open');
  if (career?.pendingShootout) view = 'SHOOTOUT';
  else if (career?.board?.sacked && Array.isArray(career?.sackedOffers)) view = 'SACKED';
  else view = report ? 'REPORT' : 'HUB';
  ui.detailPlayerId = null;
  ui.detailNotice = '';
  ui.inspectClubId = null;
  ui.menuOpen = false;
  ui.coachModalOpen = false;
  ui.guideModalOpen = false;
  ui.noticeMsg = '';
  await render();
}

const goHub = () => {
  const career = getActiveCareer();
  if (career?.board?.sacked && Array.isArray(career?.sackedOffers)) {
    view = 'SACKED';
  } else {
    view = 'HUB';
    ui.currentTab = 'HOME';
  }
  ui.menuOpen = false;
  ui.coachModalOpen = false;
  ui.guideModalOpen = false;
  render();
};

function getScrollKey() {
  if (view !== 'HUB') return view;
  const sub = ui.currentTab === 'HOME'
    ? ui.homeSubTab
    : ui.currentTab === 'SQUAD'
      ? ui.squadSubTab
      : ui.currentTab === 'MARKET'
        ? ui.marketSubTab
        : ui.currentTab === 'TABLE'
          ? ui.tableSubTab
          : ui.clubSubTab || 'OVERVIEW';
  return `HUB_${ui.currentTab}_${sub}`;
}

async function render() {
  if (!rootEl) return;
  const prevScrollEl = rootEl.querySelector('.cr-scroll');
  const key = getScrollKey();
  if (prevScrollEl && ui._lastScrollKey === key) {
    ui._savedScrollTop = prevScrollEl.scrollTop;
  } else {
    ui._savedScrollTop = 0;
  }
  ui._lastScrollKey = key;

  if (view === 'SLOTS') await renderSlots();
  else if (view === 'CREATE') renderCreate();
  else if (view === 'SACKED') renderSackedView();
  else if (view === 'SHOOTOUT') {
    renderShootoutView(rootEl, {
      onGoReport: () => { view = 'REPORT'; render(); },
      onGoHub: goHub,
      rerender: render,
    });
  } else if (view === 'REPORT') {
    renderReportView(rootEl, {
      onGoHub: goHub,
      onGoShootout: () => { view = 'SHOOTOUT'; render(); },
      onGoOffseason: () => { view = 'OFFSEASON'; render(); },
    });
  } else if (view === 'OFFSEASON') {
    renderOffseasonView(rootEl, {
      onGoHub: goHub,
      onGoSlots: () => { view = 'SLOTS'; render(); },
    });
  } else renderHub();

  const nextScrollEl = rootEl.querySelector('.cr-scroll');
  if (nextScrollEl && ui._savedScrollTop > 0) {
    nextScrollEl.scrollTop = ui._savedScrollTop;
  }
}

function renderSackedView() {
  const career = getActiveCareer();
  const club = getUserClub();
  const offers = career?.sackedOffers || [];
  rootEl.innerHTML = `
    <div class="cr-head">
      <div>
        <h2>Licenciement</h2>
        <div class="cr-head-sub">Le conseil de ${esc(club?.name || 'ton club')} a mis fin à ton contrat</div>
      </div>
      <span class="cr-badge loss">CONFIANCE ${career?.board?.confidence ?? 0}%</span>
    </div>
    <div class="cr-scroll">
      <div class="cr-panel accent-red">
        <label class="cr-lbl">Décision du conseil</label>
        <div class="cr-meta">Objectif : ${esc(career?.board?.label || 'Résultats insuffisants')}. Tu peux rebondir dans un nouveau club ou revenir aux sauvegardes.</div>
      </div>
      <label class="cr-lbl" style="margin:6px 0 4px 2px;">Offres de rebond</label>
      <div class="cr-stack">
        ${offers.map((o) => `
          <div class="cr-card">
            ${kitBadge(o)}
            <div class="cr-grow">
              <strong>${esc(o.name)}</strong>
              <span class="cr-meta">${COUNTRIES[o.countryId]?.flag || ''} D${o.div} · OVR ${o.ovr} · Budget ${fmtMoney(o.budget)}</span>
            </div>
            <button class="cr-btn-primary sm" data-rebound="${o.clubId}">Signer</button>
          </div>
        `).join('')}
      </div>
    </div>
    <div class="cr-footer-cta">
      <button class="cr-btn-ghost full" id="crSackedSlots">Retour aux sauvegardes</button>
    </div>
  `;
  rootEl.querySelectorAll('[data-rebound]').forEach((b) => {
    b.onclick = async () => {
      await confirmSackedReboundClub(b.dataset.rebound);
      view = 'HUB';
      ui.currentTab = 'HOME';
      render();
    };
  });
  rootEl.querySelector('#crSackedSlots')?.addEventListener('click', () => { view = 'SLOTS'; render(); });
}

async function renderSlots() {
  const slots = [];
  for (const s of [1, 2, 3]) slots.push({ slot: s, save: await loadCareerSlot(s) });

  rootEl.innerHTML = `
    <div class="cr-head">
      <div class="cr-head-brand">
        <span class="cr-brand-dot">⚽</span>
        <div>
          <h2>Mode Carrière</h2>
          <div class="cr-head-sub">3 emplacements · sauvegarde locale</div>
        </div>
      </div>
      <button class="cr-btn-ghost" id="crCloseBtn">← Accueil</button>
    </div>
    <div class="cr-scroll">
      <div class="cr-intro-banner">
        <strong>Construis ta dynastie</strong>
        <span>272 clubs dans 7 pays, mercato avec scouting, coupes nationales & européennes, promotions et retraites.</span>
      </div>
      <div class="cr-stack">
        ${slots.map(({ slot, save }) => {
          if (!save) {
            return `
              <div class="cr-card cr-slot empty">
                <div class="cr-slot-num">${slot}</div>
                <div class="cr-grow">
                  <strong>Emplacement vide</strong>
                  <span class="cr-meta">Démarre une nouvelle aventure</span>
                </div>
                <button class="cr-btn-primary sm" data-new="${slot}">Créer</button>
              </div>
            `;
          }
          const d = save.data || {};
          const club = d.clubs?.[d.userClubId];
          const clubName = d.clubName || club?.name || 'Club';
          const phaseTxt = d.pendingShootout
            ? `Tirs au but en cours · S${d.season}`
            : d.board?.sacked && Array.isArray(d.sackedOffers)
              ? `Licencié · S${d.season}`
              : d.phase === 'INTRO'
                ? 'Intro · 2 matchs'
                : d.phase === 'OFFSEASON'
                  ? `Intersaison · S${d.season}`
                  : `Saison ${d.season} · J${Math.min((d.roundIdx || 0) + 1, d.totalRounds || 30)}`;
          return `
            <div class="cr-card cr-slot">
              ${club ? kitBadge(club) : `<div class="cr-slot-num">${slot}</div>`}
              <div class="cr-grow">
                <strong>${esc(clubName)}</strong>
                <span class="cr-meta">${phaseTxt} · ${esc(d.manager?.name || 'Coach')}</span>
              </div>
              <div class="cr-actions-inline">
                <button class="cr-btn-primary sm" data-load="${slot}">Reprendre</button>
                <button class="cr-btn-danger sm" data-del="${slot}" title="Supprimer">✕</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  rootEl.querySelector('#crCloseBtn')?.addEventListener('click', closeCareerScreen);
  rootEl.querySelectorAll('[data-new]').forEach((b) => {
    b.onclick = () => {
      selectedSlot = Number(b.dataset.new);
      const elig = getEligibleStarterClubs(createCountry);
      createClubId = elig[0]?.id || null;
      view = 'CREATE';
      render();
    };
  });
  rootEl.querySelectorAll('[data-load]').forEach((b) => {
    b.onclick = async () => {
      const ok = await openCareerFromSlot(Number(b.dataset.load));
      if (ok) {
        if (ok.pendingShootout) view = 'SHOOTOUT';
        else if (ok.board?.sacked && Array.isArray(ok.sackedOffers)) view = 'SACKED';
        else if (ok.phase === 'OFFSEASON') view = 'OFFSEASON';
        else view = 'HUB';
        ui.currentTab = 'HOME';
        render();
      }
    };
  });
  rootEl.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = async () => {
      await removeCareerSlot(Number(b.dataset.del));
      await render();
    };
  });
}

function renderCreate() {
  const elig = getEligibleStarterClubs(createCountry);
  if (!createClubId || !elig.some((c) => c.id === createClubId)) createClubId = elig[0]?.id || null;

  rootEl.innerHTML = `
    <div class="cr-head">
      <div>
        <h2>Nouvelle Carrière</h2>
        <div class="cr-head-sub">Emplacement #${selectedSlot}</div>
      </div>
      <button class="cr-btn-ghost" id="crBackSlots">← Retour</button>
    </div>
    <div class="cr-panel">
      <label class="cr-lbl">Nom du coach</label>
      <input id="crMgrName" class="cr-input" maxlength="22" placeholder="Coach" value="Coach" />
    </div>
    <div class="cr-panel">
      <label class="cr-lbl">Pays de départ</label>
      <div class="cr-pill-row">
        ${COUNTRY_ORDER.map((cid) => `
          <button class="cr-pill ${createCountry === cid ? 'active' : ''}" data-cid="${cid}">${COUNTRIES[cid].flag} ${cid}</button>
        `).join('')}
      </div>
    </div>
    <div class="cr-scroll">
      <label class="cr-lbl" style="margin:0 0 6px 2px;">Choisis ton club (bas de D1 & D2)</label>
      <div class="cr-stack">
        ${elig.map((c) => `
          <div class="cr-card selectable ${createClubId === c.id ? 'picked' : ''}" data-pick="${c.id}">
            ${kitBadge(c)}
            <div class="cr-grow">
              <strong>${esc(c.name)}</strong>
              <span class="cr-meta">Division ${c.div} · Réputation ${c.rep}</span>
            </div>
            <span class="cr-badge ${createClubId === c.id ? 'gold' : ''}">D${c.div}</span>
          </div>
        `).join('')}
      </div>
    </div>
    <div class="cr-footer-cta">
      <button class="cr-btn-primary full" id="crStartBtn">Prendre les commandes →</button>
    </div>
  `;

  rootEl.querySelector('#crBackSlots')?.addEventListener('click', () => { view = 'SLOTS'; render(); });
  rootEl.querySelectorAll('[data-cid]').forEach((b) => {
    b.onclick = () => { createCountry = b.dataset.cid; createClubId = null; render(); };
  });
  rootEl.querySelectorAll('[data-pick]').forEach((el) => {
    el.onclick = () => { createClubId = el.dataset.pick; render(); };
  });
  rootEl.querySelector('#crStartBtn')?.addEventListener('click', async () => {
    const name = rootEl.querySelector('#crMgrName')?.value || 'Coach';
    if (!createClubId) return;
    await createNewCareer({ slot: selectedSlot, managerName: name, clubId: createClubId });
    goHub();
  });
}

function renderCalendarView(career, club) {
  const rounds = career.roundFixtures || [];
  const curIdx = career.roundIdx || 0;
  const hist = Array.isArray(career.history) ? career.history : [];
  const euro = career.europe;
  const cup = career.cup;
  const euroMeta = euro?.active && euro.userComp ? getEuroCompMeta(euro.userComp) : null;
  const euroRounds = euro?.active && euro.userComp ? (euro.triggerRounds || [4, 8, 12, 16, 20, 24, 28]) : [];
  const cupRounds = cup?.active ? (cup.triggerRounds || [6, 12, 18, 24, 30]) : [];
  const euroHist = hist.filter((h) => h.s === career.season && h.r === 'E').slice().reverse();
  const cupHist = hist.filter((h) => h.s === career.season && h.r === 'C').slice().reverse();

  const items = [];
  rounds.forEach((rf, idx) => {
    const pair = (rf.pairs || []).find(([h, a]) => h === club.id || a === club.id);
    if (pair) {
      const isHome = pair[0] === club.id;
      const oppId = isHome ? pair[1] : pair[0];
      const opp = career.clubs[oppId];
      const wx = WEATHER_TYPES[rf.weather] || WEATHER_TYPES.CLEAR;
      const isPast = idx < curIdx;
      const isNext = idx === curIdx && !euro?.pendingMatch && !cup?.pendingMatch;
      const rec = isPast ? hist.find((h) => h.s === career.season && h.r === rf.round) : null;
      let scoreBadge = `<span class="cr-badge">${isNext ? 'Suivant' : 'À venir'}</span>`;
      if (rec) {
        const myG = isHome ? rec.hg : rec.ag;
        const opG = isHome ? rec.ag : rec.hg;
        const cls = myG > opG ? 'win' : myG < opG ? 'loss' : 'draw';
        scoreBadge = `<span class="cr-badge ${cls}">${rec.hg} - ${rec.ag}</span>`;
      } else if (isPast) {
        scoreBadge = `<span class="cr-badge">Joué</span>`;
      }
      items.push({
        badge: `J${rf.round}`,
        badgeCls: isNext ? 'gold' : '',
        title: `${isHome ? 'Dom.' : 'Ext.'} · ${esc(opp?.name || oppId)}`,
        sub: `${wx.icon} ${wx.label} · OVR ${opp ? computeTeamOvr(opp) : '?'}`,
        oppId,
        isPast,
        isNext,
        scoreBadge,
      });
    }

    const rNum = idx + 1;
    const eIdx = euroRounds.indexOf(rNum);
    if (eIdx >= 0 && euroMeta && (!euro.eliminated || euroHist[eIdx])) {
      const rec = euroHist[eIdx] || null;
      const isPending = Boolean(euro.pendingMatch) && rNum === curIdx;
      const isPast = Boolean(rec) || (rNum < curIdx && !isPending);
      const stageLabels = ['Phase ligue J1', 'Phase ligue J2', 'Phase ligue J3', 'Phase ligue J4', 'Quart', 'Demi', 'Finale'];
      const oppId = !isPast && isPending ? euro.opponentId : (rec ? (rec.oppId || null) : (euro.opponentId && !euro.eliminated && eIdx === (euro.stage || 1) - 1 ? euro.opponentId : null));
      const opp = oppId ? career.clubs?.[oppId] : null;
      let scoreBadge = `<span class="cr-badge">${isPending ? 'Suivant' : 'Europe'}</span>`;
      if (rec) {
        const myG = rec.isHome === false ? rec.ag : rec.hg;
        const opG = rec.isHome === false ? rec.hg : rec.ag;
        const cls = myG > opG ? 'win' : myG < opG ? 'loss' : 'draw';
        scoreBadge = `<span class="cr-badge ${cls}">${rec.hg} - ${rec.ag}</span>`;
      }
      items.push({
        badge: euroMeta.short || 'EUR',
        badgeCls: isPending ? 'gold' : '',
        title: `${euroMeta.icon} ${stageLabels[eIdx] || 'Match européen'}${opp ? ` · ${esc(opp.name)}` : ''}`,
        sub: `${euroMeta.name}${opp ? ` · OVR ${computeTeamOvr(opp)}` : ' · Tirage à venir'}`,
        oppId: opp ? oppId : null,
        isPast,
        isNext: isPending,
        scoreBadge,
        accent: 'border-left:3px solid #60a5fa;',
      });
    }

    const cIdx = cupRounds.indexOf(rNum);
    if (cIdx >= 0 && (!cup.eliminated || cupHist[cIdx])) {
      const rec = cupHist[cIdx] || null;
      const isPending = Boolean(cup.pendingMatch) && rNum === curIdx;
      const isPast = Boolean(rec) || (rNum < curIdx && !isPending);
      const oppId = isPending ? cup.opponentId : (rec?.oppId || null);
      const opp = oppId ? career.clubs?.[oppId] : null;
      let scoreBadge = `<span class="cr-badge">${isPending ? 'Suivant' : 'Coupe'}</span>`;
      if (rec) {
        scoreBadge = `<span class="cr-badge">${rec.hg} - ${rec.ag}</span>`;
      }
      items.push({
        badge: 'CP',
        badgeCls: isPending ? 'gold' : '',
        title: `🏅 Coupe nat.${opp ? ` · ${esc(opp.name)}` : ''}`,
        sub: `${isPending ? esc(cup.roundName || 'Tour à jouer') : 'Coupe nationale'}${opp ? ` · OVR ${computeTeamOvr(opp)}` : ''}`,
        oppId: opp ? oppId : null,
        isPast,
        isNext: isPending,
        scoreBadge,
        accent: 'border-left:3px solid #eab308;',
      });
    }
  });

  return `
    <div class="cr-panel">
      <label class="cr-lbl">Calendrier · ${career.phase === 'INTRO' ? 'Intro' : `Saison ${career.season}`} (${items.length} matchs)</label>
      <div class="cr-meta">Championnat, Coupe d'Europe et Coupe nat. · Touche un adversaire pour inspecter sa compo.</div>
    </div>
    <div class="cr-stack">
      ${items.map((r) => `
        <div class="cr-card ${r.isNext ? 'picked' : ''}" style="${r.isPast ? 'opacity:0.78;' : ''}${r.oppId ? 'cursor:pointer;' : ''}${r.accent || ''}" ${r.oppId ? `data-club-id="${r.oppId}"` : ''}>
          <span class="cr-badge ${r.badgeCls}">${r.badge}</span>
          <div class="cr-grow">
            <strong>${r.title}</strong>
            <span class="cr-meta">${r.sub}</span>
          </div>
          ${r.scoreBadge}
        </div>
      `).join('')}
    </div>
  `;
}

function renderHomeTab(career, club, lg, fix, unavail, seasonDone, euroMeta) {
  const sub = ui.homeSubTab || 'NEXT';
  const wx = fix ? (WEATHER_TYPES[fix.weather] || WEATHER_TYPES.CLEAR) : WEATHER_TYPES.CLEAR;
  const rankPos = lg.table.findIndex((r) => r.clubId === club.id) + 1;
  const board = career.board;
  const boardConf = board?.confidence ?? 70;
  const boardCls = boardConf >= 60 ? 'pos' : boardConf <= 30 ? 'neg' : '';
  const incomingCount = (career.incomingOffers || []).length;
  const br = !career.pendingBreak ? career.lastBreakReport : null;

  const subNav = `
    <div class="cr-seg" style="margin-bottom:6px;">
      <button class="${sub === 'NEXT' ? 'active' : ''}" data-hsub="NEXT">Prochain match</button>
      <button class="${sub === 'CALENDAR' ? 'active' : ''}" data-hsub="CALENDAR">📅 Calendrier</button>
    </div>
  `;

  if (sub === 'CALENDAR') return `${subNav}${renderCalendarView(career, club)}`;

  return `
    ${subNav}
    <div class="cr-kpis">
      <div class="cr-kpi"><span>Budget</span><strong class="${club.budget >= 0 ? 'pos' : 'neg'}">${fmtMoney(club.budget)}</strong></div>
      <div class="cr-kpi"><span>Classement</span><strong>${rankPos > 0 ? `${rankPos}e` : '—'}</strong></div>
      <div class="cr-kpi"><span>Confiance</span><strong class="${boardCls}">${career.phase === 'INTRO' ? '—' : `${boardConf}%`}</strong></div>
    </div>

    ${br ? `
      <div class="cr-panel accent-gold">
        <div class="cr-kv" style="margin-bottom:4px;">
          <label class="cr-lbl" style="margin:0;">🌍 Bilan de la trêve internationale</label>
          <button class="cr-btn-ghost xs" id="crDismissBreakBtn">✕</button>
        </div>
        ${br.calledPlayers?.length ? `
          <div class="cr-note-list" style="margin-bottom:6px;">
            ${br.calledPlayers.map((p) => `<div><b>${esc(p.name)}</b> (${p.pos}) : ${p.goals ? `${p.goals}⚽ ` : ''}${p.assists ? `${p.assists}PD ` : ''}moral +${p.morGain}</div>`).join('')}
          </div>
        ` : `<div class="cr-meta" style="margin-bottom:6px;">Aucun joueur du club appelé (forme +18 % pour tout le groupe).</div>`}
        ${br.fixtures?.length ? `
          <div class="cr-mini-scores">
            ${br.fixtures.map((f) => `<span>${f.aFlag} <b>${f.ga}-${f.gb}</b> ${f.bFlag}</span>`).join('')}
          </div>
        ` : ''}
      </div>
    ` : ''}

    ${incomingCount > 0 ? `
      <div class="cr-panel accent-gold">
        <div class="cr-kv">
          <strong>💼 ${incomingCount} offre(s) reçue(s) pour tes joueurs</strong>
          <button class="cr-btn-primary xs" id="crGoIncomingBtn">Voir</button>
        </div>
      </div>
    ` : ''}

    ${(() => {
      if (career.phase !== 'SEASON') return '';
      const unhappyStar = club.roster.slice(11).find((p) => p.ovr >= computeTeamOvr(club) - 1 && (p.mor ?? 75) <= 55 && p.inj === 0 && p.sus === 0);
      const hotYouth = !unhappyStar && club.roster.find((p) => p.age <= 21 && (p.gs?.[1] || 0) >= 6 && (p.con ?? 2) <= 2);
      if (unhappyStar) {
        return `<div class="cr-panel"><div class="cr-kv"><span>🗣️ <b>${esc(unhappyStar.n)}</b> (OVR ${unhappyStar.ovr}) réclame du temps de jeu</span><button class="cr-btn-ghost xs" data-detail="${unhappyStar.id}">Voir</button></div></div>`;
      }
      if (hotYouth) {
        return `<div class="cr-panel"><div class="cr-kv"><span>⭐ <b>${esc(hotYouth.n)}</b> explose (${hotYouth.gs[1]} buts) et vise une prolongation</span><button class="cr-btn-ghost xs" data-detail="${hotYouth.id}">Voir</button></div></div>`;
      }
      return '';
    })()}

    ${unavail.length > 0 ? `
      <div class="cr-panel accent-red">
        <div class="cr-kv">
          <strong>⚠️ ${unavail.length} titulaire(s) indisponible(s)</strong>
          <button class="cr-btn-primary xs" id="crAutoFixBtn">Auto-remplacer</button>
        </div>
        <div class="cr-meta" style="margin-top:4px;">${unavail.map((p) => `${esc(p.n)} (${p.inj > 0 ? `🚑 ${p.inj}s` : '🟥 susp.'})`).join(', ')}</div>
      </div>
    ` : ''}

    ${career.pendingShootout ? `
      <div class="cr-match-hero">
        <div class="cr-hero-top"><span class="cr-badge gold">⚽ TIRS AU BUT EN ATTENTE</span></div>
        <p class="cr-meta" style="margin:6px 0 12px;">Termine la séance face à ${esc(career.pendingShootout.oppName)} avant de poursuivre.</p>
        <button class="cr-btn-gold full" id="crResumeShootoutBtn">Jouer les tirs au but</button>
      </div>
    ` : career.pendingBreak ? `
      <div class="cr-match-hero">
        <div class="cr-hero-top"><span class="cr-badge gold">🌍 TRÊVE INTERNATIONALE</span></div>
        <p class="cr-meta" style="margin:6px 0 12px;">Tes meilleurs joueurs partent en sélection ; les autres récupèrent de la forme physique.</p>
        <div class="cr-row-2">
          <button class="cr-btn-primary" id="crBreakCampBtn">Stage tactique</button>
          <button class="cr-btn-ghost" id="crBreakRestBtn">Repos simple</button>
        </div>
      </div>
    ` : fix ? `
      <div class="cr-match-hero">
        <div class="cr-hero-top">
          <span class="cr-badge ${fix.comp === 'EURO' ? 'gold' : fix.comp === 'CUP' ? 'win' : ''}">${esc(fix.compLabel)}</span>
          <span class="cr-badge">${wx.icon} ${wx.label}</span>
        </div>
        <div class="cr-versus">
          <div class="cr-team-col" data-club-id="${fix.homeClub.id}" style="cursor:pointer;">
            ${kitBadge(fix.homeClub, true)}
            <span class="cr-team-name">${esc(fix.homeClub.name)}</span>
            <span class="cr-meta">OVR ${computeTeamOvr(fix.homeClub)}</span>
          </div>
          <div class="cr-vs-pill">VS</div>
          <div class="cr-team-col" data-club-id="${fix.awayClub.id}" style="cursor:pointer;">
            ${kitBadge(fix.awayClub, true)}
            <span class="cr-team-name">${esc(fix.awayClub.name)}</span>
            <span class="cr-meta">OVR ${computeTeamOvr(fix.awayClub)}</span>
          </div>
        </div>
        ${club.adaptLeft > 0 ? `<div class="cr-hero-note">Rodage tactique : ${club.adaptLeft} match(s) restant(s)</div>` : ''}
        <div class="cr-row-2">
          <button class="cr-btn-primary" id="crPlayBtn" ${unavail.length > 0 ? 'disabled' : ''}>⚽ Jouer</button>
          <button class="cr-btn-ghost" id="crSimBtn" ${unavail.length > 0 ? 'disabled' : ''}>Simuler</button>
        </div>
      </div>
    ` : seasonDone ? `
      <div class="cr-match-hero">
        <div class="cr-hero-top"><span class="cr-badge gold">🏁 FIN DE SAISON ${career.season}</span></div>
        <p class="cr-meta" style="margin:6px 0 12px;">Tous tes matchs sont terminés. Ouvre le bilan pour découvrir les montées, les jeunes et les offres d'autres clubs.</p>
        <button class="cr-btn-gold full" id="crOpenOffseasonBtn">Ouvrir le bilan & l'intersaison</button>
      </div>
    ` : `
      <div class="cr-match-hero">
        <p class="cr-meta" style="margin-bottom:10px;">Prêt pour la suite de la carrière.</p>
        <button class="cr-btn-primary full" id="crNextSeasonBtn">Démarrer la Saison 1</button>
      </div>
    `}

    <div class="cr-panel">
      <label class="cr-lbl">Saison & Conseil</label>
      ${board && career.phase === 'SEASON' ? `<div class="cr-kv"><span>Objectif conseil</span><strong>${esc(board.label)}</strong></div>` : ''}
      <div class="cr-kv"><span>Championnat</span><strong>${COUNTRIES[career.countryId].flag} ${esc(lg.name)}</strong></div>
      <div class="cr-kv"><span>Coupe Nationale</span><span>${career.cup?.won ? '🏆 Vainqueur' : career.cup?.eliminated ? 'Éliminé' : career.cup?.active ? esc(career.cup.roundName) : 'Saison 1+'}</span></div>
      <div class="cr-kv"><span>Europe</span><span>${euroMeta ? (career.europe.won ? '🏆 Vainqueur' : career.europe.eliminated ? 'Éliminé' : `${euroMeta.icon} ${esc(career.europe.roundName)}`) : 'Non qualifié'}</span></div>
      <div class="cr-kv"><span>Mercato</span><span>${getWindowLabel(career)}</span></div>
    </div>
  `;
}

function renderClubInspectModal(career, userClub) {
  if (!ui.inspectClubId) return '';
  const target = career.clubs?.[ui.inspectClubId];
  if (!target) { ui.inspectClubId = null; return ''; }
  const sub = ui.inspectClubSubTab || 'COMPO';
  const flag = COUNTRIES[target.country]?.flag || '';
  const totalVal = (target.roster || []).reduce((s, p) => s + (p.val || 0), 0);

  const inner = sub === 'COMPO'
    ? `
      <div class="cr-meta" style="margin-bottom:4px;">Touche un joueur pour ouvrir sa fiche (ou l'observer / l'acheter).</div>
      ${renderPitchVisual(target, { editable: false, userClub })}
    `
    : `
      <div class="cr-kpis">
        <div class="cr-kpi"><span>Effectif</span><strong>${target.roster.length}</strong></div>
        <div class="cr-kpi"><span>Stade</span><strong>${Math.round((target.stadiumCap || 10000) / 1000)}k</strong></div>
        <div class="cr-kpi"><span>Budget</span><strong>${fmtMoney(target.budget)}</strong></div>
      </div>
      <div class="cr-panel">
        <label class="cr-lbl">Identité du club</label>
        <div class="cr-kv"><span>Pays & Division</span><strong>${flag} Division ${target.div}</strong></div>
        <div class="cr-kv"><span>Niveau moyen (XI)</span><strong>OVR ${computeTeamOvr(target)}</strong></div>
        <div class="cr-kv"><span>Réputation</span><strong>${target.rep}/99</strong></div>
        <div class="cr-kv"><span>Valeur de l'effectif</span><strong>${fmtMoney(totalVal)}</strong></div>
        <div class="cr-kv"><span>Formation</span><strong>${target.form.replace('_DIAMOND', ' ♦')}</strong></div>
      </div>
      <div class="cr-panel">
        <label class="cr-lbl">Infrastructures</label>
        ${INFRA_DEFS.map((d) => `
          <div class="cr-kv"><span>${esc(d.label)}</span><strong>Niv. ${target.infra?.[d.key] || 1}/5</strong></div>
        `).join('')}
      </div>
    `;

  return `
    <div class="cr-modal-bg" id="crInspectClubBg">
      <div class="cr-modal">
        <div class="cr-head" style="padding-bottom:8px;">
          <div class="cr-head-brand">
            ${kitBadge(target)}
            <div>
              <h2 style="font-size:16px;">${esc(target.name)}</h2>
              <div class="cr-head-sub">${flag} D${target.div} · ${target.form.replace('_DIAMOND', ' ♦')} · OVR ${computeTeamOvr(target)}</div>
            </div>
          </div>
          <span class="cr-badge gold">Rép. ${target.rep}</span>
        </div>
        <div class="cr-seg">
          <button class="${sub === 'COMPO' ? 'active' : ''}" data-ic-sub="COMPO">Compo</button>
          <button class="${sub === 'CLUB' ? 'active' : ''}" data-ic-sub="CLUB">Club</button>
        </div>
        ${inner}
        <button class="cr-btn-ghost full" id="crInspectClubClose" style="margin-top:6px;">Fermer</button>
      </div>
    </div>
  `;
}

function renderCoachHistoryModal(career) {
  if (!ui.coachModalOpen) return '';
  const archive = Array.isArray(career.seasonArchive) ? career.seasonArchive : [];
  const trophies = Array.isArray(career.manager?.trophies) ? career.manager.trophies : [];
  const totalSpent = archive.reduce((s, a) => s + (a.spent || 0), 0);
  const totalEarned = archive.reduce((s, a) => s + (a.earned || 0), 0);

  return `
    <div class="cr-modal-bg top" id="crCoachBg">
      <div class="cr-modal">
        <div class="cr-head" style="padding-bottom:8px;">
          <div>
            <h2 style="font-size:16px;">👤 ${esc(career.manager?.name || 'Coach')}</h2>
            <div class="cr-head-sub">${career.manager?.age || 38} ans · Réputation ${career.manager?.rep || 50}/99</div>
          </div>
          <span class="cr-badge gold">${trophies.length} 🏆</span>
        </div>

        <div class="cr-kpis">
          <div class="cr-kpi"><span>Saisons</span><strong>${archive.length}</strong></div>
          <div class="cr-kpi"><span>Achats</span><strong class="neg">-${fmtMoney(totalSpent)}</strong></div>
          <div class="cr-kpi"><span>Ventes</span><strong class="pos">+${fmtMoney(totalEarned)}</strong></div>
        </div>

        ${trophies.length ? `
          <div class="cr-panel accent-gold">
            <label class="cr-lbl">Palmarès</label>
            <div class="cr-note-list">${trophies.map((t) => `<div>🏆 ${esc(t)}</div>`).join('')}</div>
          </div>
        ` : ''}

        <div class="cr-panel">
          <label class="cr-lbl">Parcours saison par saison</label>
          ${archive.length ? `
            <div class="cr-stack" style="margin-top:4px;">
              ${archive.map((a) => `
                <div class="cr-kv" style="border-bottom:1px solid rgba(255,255,255,0.06);padding:6px 0;">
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

        <button class="cr-btn-ghost full" id="crCoachClose" style="margin-top:6px;">Fermer</button>
      </div>
    </div>
  `;
}

function renderManagerGuideModal() {
  if (!ui.guideModalOpen) return '';
  return `
    <div class="cr-modal-bg top" id="crGuideBg">
      <div class="cr-modal">
        <div class="cr-head" style="padding-bottom:8px;">
          <div>
            <h2 style="font-size:16px;">📖 Guide du Manager</h2>
            <div class="cr-head-sub">L'essentiel en 30 secondes</div>
          </div>
        </div>
        <div class="cr-panel">
          <label class="cr-lbl">👕 Compo & Tactique</label>
          <div class="cr-meta">Glisse-dépose les joueurs pour changer ton XI ou ton banc (touche un nom pour ouvrir sa fiche). Choisis tes <b>tireurs attitrés</b> en bas de la compo. <b>Contre-attaque</b> ouvre des espaces dans le dos adverse ; <b>Pressing haut / All-In</b> joue plus haut mais expose ta défense.</div>
        </div>
        <div class="cr-panel">
          <label class="cr-lbl">⚡ Entraînement & Centre de formation</label>
          <div class="cr-meta">Mets une étoile (<b>★ Focus</b>) sur un jeune dans <i>Effectif</i> pour doubler sa progression. Chaque été, ton centre de formation sort des jeunes adaptés à ta <b>formation</b> et à ta <b>stratégie</b>.</div>
        </div>
        <div class="cr-panel">
          <label class="cr-lbl">💼 Mercato & Scouting</label>
          <div class="cr-meta">Tes recruteurs remplissent ta <b>banque d'observation</b> chaque semaine. Scanne un joueur pour voir ses vraies stats, ses plafonds et son Trait avant de l'acheter ou de le prendre en prêt.</div>
        </div>
        <div class="cr-panel">
          <label class="cr-lbl">🏟️ Club, Staff & Conseil</label>
          <div class="cr-meta">Rénove tes infrastructures si leur état chute sous 35 %. Surveille ta <b>Confiance conseil</b> : trop de défaites peuvent mener au licenciement (avec offres de rebond).</div>
        </div>
        <button class="cr-btn-primary full" id="crGuideClose" style="margin-top:6px;">Compris !</button>
      </div>
    </div>
  `;
}

function renderCareerMenuModal(club) {
  if (!ui.menuOpen) return '';
  return `
    <div class="cr-modal-bg top" id="crMenuBg">
      <div class="cr-modal" style="max-width:340px;">
        <div class="cr-head" style="padding-bottom:8px;">
          <div>
            <h2 style="font-size:16px;">Menu Carrière</h2>
            <div class="cr-head-sub">${esc(club.name)}</div>
          </div>
        </div>
        <div class="cr-stack">
          <button class="cr-btn-gold full" id="crMenuCoach">👤 Carrière du Coach</button>
          <button class="cr-btn-ghost full" id="crMenuGuide">📖 Guide du Manager</button>
          <button class="cr-btn-primary full" id="crMenuResume">Continuer la carrière</button>
          <button class="cr-btn-ghost full" id="crMenuSlots">Changer de sauvegarde (Slots)</button>
          <button class="cr-btn-danger full" id="crMenuHome">Quitter vers l'accueil</button>
        </div>
      </div>
    </div>
  `;
}

function renderHub() {
  const career = getActiveCareer();
  const club = getUserClub();
  const lg = getUserLeague();
  if (!career || !club || !lg) { view = 'SLOTS'; render(); return; }
  rootEl._userClub = club;

  const fix = getNextFixture();
  const unavail = getUnavailableStarters();
  const seasonDone = isSeasonOver(career) && !career.cup?.pendingMatch && !career.europe?.pendingMatch;
  const phaseLabel = career.phase === 'INTRO' ? 'Intro' : `S${career.season}`;
  const euroMeta = career.europe?.active ? getEuroCompMeta(career.europe.userComp) : null;

  let body = '';
  if (ui.currentTab === 'HOME') body = renderHomeTab(career, club, lg, fix, unavail, seasonDone, euroMeta);
  else if (ui.currentTab === 'SQUAD') body = renderSquadTab(career, club, ui);
  else if (ui.currentTab === 'MARKET') body = renderMarketTab(career, club, ui);
  else if (ui.currentTab === 'TABLE') body = renderTableTab(career, club, lg, ui);
  else body = renderClubTab(career, club, fix, ui);

  rootEl.innerHTML = `
    <div class="cr-head">
      <div class="cr-head-brand">
        ${kitBadge(club)}
        <div>
          <h2>${esc(club.name)}</h2>
          <div class="cr-head-sub">${phaseLabel} · ${COUNTRIES[career.countryId].flag} D${career.div} · OVR ${computeTeamOvr(club)}</div>
        </div>
      </div>
      <button class="cr-btn-ghost" id="crMenuBtn" title="Menu">☰ Menu</button>
    </div>
    <div class="cr-scroll">${body}</div>
    <nav class="cr-tabs">
      <button data-tab="HOME" class="${ui.currentTab === 'HOME' ? 'active' : ''}"><i>⚽</i><span>Match</span></button>
      <button data-tab="SQUAD" class="${ui.currentTab === 'SQUAD' ? 'active' : ''}"><i>👕</i><span>Équipe</span></button>
      <button data-tab="MARKET" class="${ui.currentTab === 'MARKET' ? 'active' : ''}"><i>💼</i><span>Mercato</span></button>
      <button data-tab="TABLE" class="${ui.currentTab === 'TABLE' ? 'active' : ''}"><i>🏆</i><span>Class.</span></button>
      <button data-tab="CLUB" class="${ui.currentTab === 'CLUB' ? 'active' : ''}"><i>🏟️</i><span>Club</span></button>
    </nav>
    ${renderClubInspectModal(career, club)}
    ${renderPlayerModal(career, club, ui)}
    ${renderCoachHistoryModal(career)}
    ${renderManagerGuideModal()}
    ${renderCareerMenuModal(club)}
  `;

  rootEl.querySelector('#crMenuBtn')?.addEventListener('click', () => { ui.menuOpen = true; render(); });
  const menuBg = rootEl.querySelector('#crMenuBg');
  if (menuBg) menuBg.onclick = (e) => { if (e.target === menuBg) { ui.menuOpen = false; render(); } };
  rootEl.querySelector('#crMenuCoach')?.addEventListener('click', () => { ui.menuOpen = false; ui.coachModalOpen = true; render(); });
  rootEl.querySelector('#crMenuGuide')?.addEventListener('click', () => { ui.menuOpen = false; ui.guideModalOpen = true; render(); });
  rootEl.querySelector('#crMenuResume')?.addEventListener('click', () => { ui.menuOpen = false; render(); });
  rootEl.querySelector('#crMenuSlots')?.addEventListener('click', () => {
    ui.menuOpen = false; view = 'SLOTS'; ui.detailPlayerId = null; ui.inspectClubId = null; ui.coachModalOpen = false; ui.guideModalOpen = false; ui.noticeMsg = ''; render();
  });
  rootEl.querySelector('#crMenuHome')?.addEventListener('click', () => { ui.menuOpen = false; closeCareerScreen(); });

  const coachBg = rootEl.querySelector('#crCoachBg');
  if (coachBg) coachBg.onclick = (e) => { if (e.target === coachBg) { ui.coachModalOpen = false; render(); } };
  rootEl.querySelector('#crCoachClose')?.addEventListener('click', () => { ui.coachModalOpen = false; render(); });

  const guideBg = rootEl.querySelector('#crGuideBg');
  if (guideBg) guideBg.onclick = (e) => { if (e.target === guideBg) { ui.guideModalOpen = false; render(); } };
  rootEl.querySelector('#crGuideClose')?.addEventListener('click', () => { ui.guideModalOpen = false; render(); });

  rootEl.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = () => {
      ui.currentTab = b.dataset.tab; ui.pickSwapIdx = null; ui.detailPlayerId = null; ui.inspectClubId = null; ui.coachModalOpen = false; ui.guideModalOpen = false; ui.noticeMsg = ''; render();
    };
  });

  rootEl.querySelectorAll('[data-club-id]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      ui.inspectClubId = el.dataset.clubId;
      ui.inspectClubSubTab = 'COMPO';
      render();
    });
  });
  const inspBg = rootEl.querySelector('#crInspectClubBg');
  if (inspBg) inspBg.onclick = (e) => { if (e.target === inspBg) { ui.inspectClubId = null; render(); } };
  rootEl.querySelector('#crInspectClubClose')?.addEventListener('click', () => { ui.inspectClubId = null; render(); });
  rootEl.querySelectorAll('[data-ic-sub]').forEach((b) => {
    b.onclick = () => { ui.inspectClubSubTab = b.dataset.icSub; render(); };
  });

  if (ui.currentTab === 'HOME') {
    rootEl.querySelectorAll('[data-hsub]').forEach((b) => { b.onclick = () => { ui.homeSubTab = b.dataset.hsub; render(); }; });
    rootEl.querySelectorAll('[data-detail]').forEach((b) => {
      b.onclick = (e) => { e.stopPropagation(); ui.detailPlayerId = b.dataset.detail; ui.detailNotice = ''; render(); };
    });
    rootEl.querySelector('#crDismissBreakBtn')?.addEventListener('click', async () => { await dismissBreakReport(); render(); });
    rootEl.querySelector('#crGoIncomingBtn')?.addEventListener('click', () => { ui.currentTab = 'MARKET'; ui.marketSubTab = 'SELL'; render(); });
    rootEl.querySelector('#crAutoFixBtn')?.addEventListener('click', () => { autoFixUnavailableStarters(); render(); });
    rootEl.querySelector('#crResumeShootoutBtn')?.addEventListener('click', () => { view = 'SHOOTOUT'; render(); });
    rootEl.querySelector('#crBreakCampBtn')?.addEventListener('click', async () => { await resolveInternationalBreak(true); render(); });
    rootEl.querySelector('#crBreakRestBtn')?.addEventListener('click', async () => { await resolveInternationalBreak(false); render(); });
    rootEl.querySelector('#crOpenOffseasonBtn')?.addEventListener('click', async () => { await enterOffseason(); view = 'OFFSEASON'; render(); });

    const playBtn = rootEl.querySelector('#crPlayBtn');
    if (playBtn && fix && onPlayMatchCb) {
      playBtn.onclick = () => {
        rootEl.classList.remove('open');
        onPlayMatchCb({ homePayload: toEngineTeamPayload(fix.homeClub), awayPayload: toEngineTeamPayload(fix.awayClub), fixture: fix });
      };
    }
    rootEl.querySelector('#crSimBtn')?.addEventListener('click', async () => {
      const rep = await simulateNextCareerMatch();
      if (rep?.boardSacked && Array.isArray(getActiveCareer()?.sackedOffers)) view = 'SACKED';
      else view = 'REPORT';
      render();
    });
    rootEl.querySelector('#crNextSeasonBtn')?.addEventListener('click', async () => { await startSeason1FromIntro(); render(); });
  } else if (ui.currentTab === 'SQUAD') {
    bindSquadEvents(rootEl, ui, render);
  } else if (ui.currentTab === 'MARKET') {
    bindMarketEvents(rootEl, career, ui, render);
  } else if (ui.currentTab === 'TABLE') {
    bindTableEvents(rootEl, ui, render);
  } else {
    bindClubEvents(rootEl, career, club, ui, render);
  }

  if (ui.inspectClubId) {
    rootEl.querySelectorAll('#crInspectClubBg [data-detail]').forEach((el) => {
      el.onclick = (e) => { e.stopPropagation(); ui.detailPlayerId = el.dataset.detail; ui.detailNotice = ''; render(); };
    });
  }
  if (ui.detailPlayerId) bindPlayerModalEvents(rootEl, career, ui, render);
}
