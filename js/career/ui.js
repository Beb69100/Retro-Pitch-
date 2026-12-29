import { COUNTRIES, COUNTRY_ORDER, WEATHER_TYPES } from '../data/countries.js';
import {
  FORMATIONS_LIST,
  STRATEGIES_LIST,
  getEligibleStarterClubs,
} from './generator.js';
import {
  getActiveCareer,
  createNewCareer,
  openCareerFromSlot,
  removeCareerSlot,
  renameClub,
  swapSquadPlayers,
  autoFixUnavailableStarters,
  getUnavailableStarters,
  setClubTactics,
  setTrainingPlan,
  setFocusPlayer,
  getRenewalCost,
  renewPlayerContract,
  getUserClub,
  getUserLeague,
  getNextFixture,
  simulateNextCareerMatch,
  startSeason1FromIntro,
  enterOffseason,
  confirmNextSeason,
  takeShootoutKick,
  simulatePendingShootout,
  getCareerGlobalStats,
  toEngineTeamPayload,
  saveActiveCareer,
  resolveInternationalBreak,
} from './state.js';
import {
  isTransferWindowOpen,
  getWindowLabel,
  getScoutsRemaining,
  getScoutedOvrDisplay,
  scoutPlayer,
  ensureFreeAgents,
  searchMarketPlayers,
  buyPlayer,
  loanPlayer,
  signFreeAgent,
  sellPlayer,
  INFRA_DEFS,
  getInfraUpgradeCost,
  getInfraRenovateCost,
  upgradeInfra,
  renovateInfra,
  computeWeeklyFinance,
} from './market.js';
import { EURO_COMPS, getEuroCompMeta, getTableZone } from './europe.js';
import { isSeasonOver } from './season.js';
import { loadCareerSlot } from '../storage.js';

let rootEl = null;
let onPlayMatchCb = null;
let onCloseCb = null;
let currentTab = 'HOME'; // HOME | SQUAD | MARKET | TABLE | CLUB
let tableSubTab = 'LEAGUE'; // LEAGUE | EUROPE | WORLD
let marketSubTab = 'SEARCH'; // SEARCH | FREE | SELL
let marketPos = 'ALL';
let marketQuery = '';
let noticeMsg = '';
let detailPlayerId = null;
let detailNotice = '';
let selectedSlot = 1;
let createCountry = 'FRA';
let createClubId = null;
let pickSwapIdx = null;
let view = 'SLOTS'; // SLOTS | CREATE | HUB | REPORT | OFFSEASON | SHOOTOUT

const TRAIN_LABELS = {
  BALANCED: 'Équilibré',
  FITNESS: 'Physique',
  ATTACK: 'Attaque',
  DEFENSE: 'Défense',
  TACTICAL: 'Tactique',
  REST: 'Repos',
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const fmtMoney = (n) => {
  const abs = Math.abs(n || 0);
  const sign = (n || 0) < 0 ? '-' : '';
  if (abs >= 1000000) return `${sign}${(abs / 1000000).toFixed(2)} M€`;
  return `${sign}${Math.round(abs / 1000)} k€`;
};

const posGroup = (pos) => {
  if (pos === 'GK') return 'gk';
  if (['DC', 'DG', 'DD'].includes(pos)) return 'def';
  if (['MDC', 'MC', 'MOC'].includes(pos)) return 'mid';
  return 'att';
};

const ovrClass = (ovr) => (ovr >= 80 ? 'hi' : ovr >= 70 ? 'mid' : 'lo');
const statTone = (v) => (v >= 80 ? 'hi' : v >= 68 ? 'mid' : 'lo');

const kitBadge = (club, lg = false) => {
  const shirt = club?.homeKit?.shirt || club?.shirt || '#1d4ed8';
  const num = club?.homeKit?.num || club?.num || '#ffffff';
  const short = esc(club?.short || 'CLB');
  return `<span class="cr-kit${lg ? ' lg' : ''}" style="background:${shirt};color:${num};">${short}</span>`;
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
  detailPlayerId = null;
  detailNotice = '';
  noticeMsg = '';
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
  else view = report ? 'REPORT' : 'HUB';
  detailPlayerId = null;
  detailNotice = '';
  noticeMsg = '';
  await render();
}

async function render() {
  if (!rootEl) return;
  if (view === 'SLOTS') await renderSlots();
  else if (view === 'CREATE') renderCreate();
  else if (view === 'SHOOTOUT') renderShootout();
  else if (view === 'REPORT') renderReport();
  else if (view === 'OFFSEASON') renderOffseason();
  else renderHub();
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
        else if (ok.phase === 'OFFSEASON') view = 'OFFSEASON';
        else view = 'HUB';
        currentTab = 'HOME';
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
    view = 'HUB';
    currentTab = 'HOME';
    render();
  });
}

function renderShootout() {
  const career = getActiveCareer();
  const club = getUserClub();
  const so = career?.pendingShootout;
  if (!so || !club) {
    view = career?.lastMatchReport ? 'REPORT' : 'HUB';
    render();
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
      if (!getActiveCareer()?.pendingShootout) view = 'REPORT';
      render();
    };
  });
  rootEl.querySelector('#crSimShootoutBtn')?.addEventListener('click', async () => {
    await simulatePendingShootout();
    view = 'REPORT';
    render();
  });
}

function renderReport() {
  const career = getActiveCareer();
  const r = career?.lastMatchReport;
  if (!r) { view = 'HUB'; render(); return; }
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
          ${r.scorers?.length ? r.scorers.map((s) => `<span>⚽ ${s.min}' ${esc(s.name)}</span>`).join('') : '<span>Aucun but inscrit</span>'}
        </div>
      </div>

      ${r.finance ? `
        <div class="cr-panel">
          <label class="cr-lbl">Bilan financier hebdo</label>
          <div class="cr-kv"><span>Droits TV</span><span class="pos">+${fmtMoney(r.finance.tv)}</span></div>
          <div class="cr-kv"><span>Billetterie</span><span class="pos">+${fmtMoney(r.finance.tickets)}</span></div>
          <div class="cr-kv"><span>Masse salariale (${r.finance.playerCount || '—'} joueurs)</span><span class="neg">-${fmtMoney(r.finance.wages)}</span></div>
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

  rootEl.querySelector('#crGoShootoutBtn')?.addEventListener('click', () => { view = 'SHOOTOUT'; render(); });
  rootEl.querySelector('#crContBtn')?.addEventListener('click', () => { view = 'HUB'; currentTab = 'HOME'; render(); });
  rootEl.querySelector('#crGoS1Btn')?.addEventListener('click', async () => { await startSeason1FromIntro(); view = 'HUB'; currentTab = 'HOME'; render(); });
  rootEl.querySelector('#crGoOffseasonBtn')?.addEventListener('click', async () => { await enterOffseason(); view = 'OFFSEASON'; render(); });
}

function renderOffseason() {
  const career = getActiveCareer();
  const s = career?.offseasonSummary;
  if (!s) { view = 'HUB'; render(); return; }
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
          <div class="cr-meta" style="margin-top:4px;">Ouvre la fiche joueur (bouton <b>i</b> dans Équipe) pour prolonger.</div>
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
    view = 'HUB'; currentTab = 'HOME'; render();
  });
  rootEl.querySelectorAll('[data-accept]').forEach((b) => {
    b.onclick = async () => {
      await confirmNextSeason(b.dataset.accept);
      view = 'HUB'; currentTab = 'HOME'; render();
    };
  });
  rootEl.querySelector('#crRetireExitBtn')?.addEventListener('click', () => { view = 'SLOTS'; render(); });
}

function renderPlayerModal(career, club) {
  if (!detailPlayerId) return '';
  const p = club.roster.find((x) => x.id === detailPlayerId);
  if (!p) { detailPlayerId = null; return ''; }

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

        ${detailNotice ? `<div class="cr-toast">${esc(detailNotice)}</div>` : ''}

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

function renderMarketTab(career, club) {
  const open = isTransferWindowOpen(career);
  const scoutsLeft = getScoutsRemaining(career);
  let content = '';

  if (marketSubTab === 'SEARCH') {
    const hits = searchMarketPlayers(career, { pos: marketPos, query: marketQuery });
    content = `
      <div class="cr-search-row">
        <input id="mkSearchInput" class="cr-input" placeholder="Nom du joueur ou club..." value="${esc(marketQuery)}" />
        <button class="cr-btn-primary sm" id="mkSearchBtn">OK</button>
      </div>
      <div class="cr-pill-row">
        ${['ALL', 'GK', 'DC', 'MC', 'BU'].map((pos) => `<button class="cr-pill ${marketPos === pos ? 'active' : ''}" data-mpos="${pos}">${pos === 'ALL' ? 'Tous' : pos}</button>`).join('')}
      </div>
      <div class="cr-stack">
        ${hits.map(({ player: p, club: c }) => {
          const ovrTxt = getScoutedOvrDisplay(p, club);
          const buyPrice = Math.round((p.val * 1.1) / 10000) * 10000;
          return `
            <div class="cr-card">
              <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
              <div class="cr-grow">
                <strong>${esc(p.n)} <span class="cr-ovr-pill ${p.known ? ovrClass(p.ovr) : 'fog'}">${ovrTxt}</span></strong>
                <span class="cr-meta">${p.age} ans · ${esc(c.name)} · ${fmtMoney(buyPrice)}</span>
              </div>
              <div class="cr-actions-inline">
                ${!p.known ? `<button class="cr-btn-ghost xs" data-scout="${p.id}" title="Observer">👁️</button>` : ''}
                ${open ? `<button class="cr-btn-primary xs" data-buy="${p.id}" data-from="${c.id}">Acheter</button>` : ''}
                ${open && p.age <= 23 && p.ovr < 82 ? `<button class="cr-btn-ghost xs" data-loan="${p.id}" data-from="${c.id}">Prêt</button>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  } else if (marketSubTab === 'FREE') {
    const freeList = ensureFreeAgents(career);
    content = `
      <div class="cr-stack">
        ${freeList.map((p) => {
          const ovrTxt = getScoutedOvrDisplay(p, club);
          return `
            <div class="cr-card">
              <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
              <div class="cr-grow">
                <strong>${esc(p.n)} <span class="cr-ovr-pill ${p.known ? ovrClass(p.ovr) : 'fog'}">${ovrTxt}</span></strong>
                <span class="cr-meta">${p.age} ans · Libre · ${fmtMoney(p.sal)}/sem</span>
              </div>
              <div class="cr-actions-inline">
                ${!p.known ? `<button class="cr-btn-ghost xs" data-scout="${p.id}">👁️</button>` : ''}
                <button class="cr-btn-primary xs" data-signfree="${p.id}">Signer</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  } else {
    content = `
      <div class="cr-stack">
        ${club.roster.map((p) => {
          const salePrice = Math.max(50000, Math.round((p.val * 0.85) / 10000) * 10000);
          return `
            <div class="cr-card">
              <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
              <div class="cr-grow">
                <strong>${esc(p.n)} <span class="cr-ovr-pill ${ovrClass(p.ovr)}">${p.ovr}</span></strong>
                <span class="cr-meta">${p.age} ans · ${p.onLoanFrom ? 'En prêt' : `Revente ~${fmtMoney(salePrice)}`}</span>
              </div>
              ${open && !p.onLoanFrom ? `<button class="cr-btn-danger xs" data-sell="${p.id}">Vendre</button>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  return `
    <div class="cr-panel">
      <div class="cr-kv" style="margin-bottom:6px;">
        <strong>Budget : <span class="${club.budget >= 0 ? 'pos' : 'neg'}">${fmtMoney(club.budget)}</span></strong>
        <span class="cr-badge ${open ? 'win' : ''}">${getWindowLabel(career)}</span>
      </div>
      <div class="cr-meta" style="margin-bottom:8px;">👁️ ${scoutsLeft} observation(s) restante(s) cette semaine</div>
      <div class="cr-seg">
        <button class="${marketSubTab === 'SEARCH' ? 'active' : ''}" data-msub="SEARCH">Rechercher</button>
        <button class="${marketSubTab === 'FREE' ? 'active' : ''}" data-msub="FREE">Libres</button>
        <button class="${marketSubTab === 'SELL' ? 'active' : ''}" data-msub="SELL">Vendre</button>
      </div>
    </div>
    ${noticeMsg ? `<div class="cr-toast">${esc(noticeMsg)}</div>` : ''}
    ${content}
  `;
}

function renderTableTab(career, club, lg) {
  let inner = '';

  if (tableSubTab === 'LEAGUE') {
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
    `;
  } else if (tableSubTab === 'EUROPE') {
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
        <label class="cr-lbl">Meilleurs buteurs (saison)</label>
        ${gs.topScorers?.length
          ? gs.topScorers.map((p, idx) => `
              <div class="cr-kv ${p.isMine ? 'pos' : ''}">
                <span>${idx + 1}. ${esc(p.name)} <small class="cr-meta">(${esc(p.club)}, ${p.apps}m)</small></span>
                <strong>${p.goals} ⚽</strong>
              </div>
            `).join('')
          : `<div class="cr-meta">Aucun but enregistré pour le moment.</div>`}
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
          <div class="cr-kv ${p.isMine ? 'pos' : ''}">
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
      <button class="${tableSubTab === 'LEAGUE' ? 'active' : ''}" data-tsub="LEAGUE">Championnat</button>
      <button class="${tableSubTab === 'EUROPE' ? 'active' : ''}" data-tsub="EUROPE">Europe</button>
      <button class="${tableSubTab === 'WORLD' ? 'active' : ''}" data-tsub="WORLD">Monde</button>
    </div>
    ${inner}
  `;
}

function renderHub() {
  const career = getActiveCareer();
  const club = getUserClub();
  const lg = getUserLeague();
  if (!career || !club || !lg) { view = 'SLOTS'; render(); return; }

  const fix = getNextFixture();
  const unavail = getUnavailableStarters();
  const seasonDone = isSeasonOver(career) && !career.cup?.pendingMatch && !career.europe?.pendingMatch;
  const phaseLabel = career.phase === 'INTRO' ? 'Intro · Sans enjeu' : `Saison ${career.season}`;
  const euroMeta = career.europe?.active ? getEuroCompMeta(career.europe.userComp) : null;
  const expiringCount = club.roster.filter((p) => !p.onLoanFrom && (p.con ?? 2) <= 1).length;
  let body = '';

  if (currentTab === 'HOME') {
    const wx = fix ? (WEATHER_TYPES[fix.weather] || WEATHER_TYPES.CLEAR) : WEATHER_TYPES.CLEAR;
    const rankPos = lg.table.findIndex((r) => r.clubId === club.id) + 1;
    body = `
      <div class="cr-kpis">
        <div class="cr-kpi"><span>Budget</span><strong class="${club.budget >= 0 ? 'pos' : 'neg'}">${fmtMoney(club.budget)}</strong></div>
        <div class="cr-kpi"><span>Classement</span><strong>${rankPos > 0 ? `${rankPos}e` : '—'}</strong></div>
        <div class="cr-kpi"><span>Réputation</span><strong>${career.manager.rep}</strong></div>
      </div>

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
            <div class="cr-team-col">
              ${kitBadge(fix.homeClub, true)}
              <span class="cr-team-name">${esc(fix.homeClub.name)}</span>
            </div>
            <div class="cr-vs-pill">VS</div>
            <div class="cr-team-col">
              ${kitBadge(fix.awayClub, true)}
              <span class="cr-team-name">${esc(fix.awayClub.name)}</span>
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
        <label class="cr-lbl">Saison en cours</label>
        <div class="cr-kv"><span>Championnat</span><strong>${COUNTRIES[career.countryId].flag} ${esc(lg.name)}</strong></div>
        <div class="cr-kv"><span>Coupe Nationale</span><span>${career.cup?.won ? '🏆 Vainqueur' : career.cup?.eliminated ? 'Éliminé' : career.cup?.active ? esc(career.cup.roundName) : 'Saison 1+'}</span></div>
        <div class="cr-kv"><span>Europe</span><span>${euroMeta ? (career.europe.won ? '🏆 Vainqueur' : career.europe.eliminated ? 'Éliminé' : `${euroMeta.icon} ${esc(career.europe.roundName)}`) : 'Non qualifié'}</span></div>
        <div class="cr-kv"><span>Mercato</span><span>${getWindowLabel(career)}</span></div>
      </div>
    `;
  } else if (currentTab === 'SQUAD') {
    body = `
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
            <div class="cr-prow ${pickSwapIdx === idx ? 'picked' : ''} ${idx === 10 ? 'xi-sep' : ''}" data-swap="${idx}">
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
  } else if (currentTab === 'MARKET') {
    body = renderMarketTab(career, club);
  } else if (currentTab === 'TABLE') {
    body = renderTableTab(career, club, lg);
  } else {
    const fin = computeWeeklyFinance(career, Boolean(fix?.isHome));
    body = `
      ${noticeMsg ? `<div class="cr-toast">${esc(noticeMsg)}</div>` : ''}
      <div class="cr-panel">
        <label class="cr-lbl">Finances hebdomadaires (${fix?.isHome ? 'prochain match à domicile' : 'prochain match à l\'extérieur'})</label>
        <div class="cr-kv"><span>Trésorerie</span><strong class="${club.budget >= 0 ? 'pos' : 'neg'}">${fmtMoney(club.budget)}</strong></div>
        <div class="cr-kv"><span>Droits TV</span><span class="pos">+${fmtMoney(fin.tv)}</span></div>
        <div class="cr-kv"><span>Billetterie ${fix?.isHome ? '(dom.)' : '(ext.)'}</span><span class="${fin.tickets > 0 ? 'pos' : 'cr-meta'}">${fin.tickets > 0 ? `+${fmtMoney(fin.tickets)}` : '0 €'}</span></div>
        <div class="cr-kv"><span>Masse salariale (${fin.playerCount} joueurs)</span><span class="neg">-${fmtMoney(fin.wages)}</span></div>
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

  rootEl.innerHTML = `
    <div class="cr-head">
      <div class="cr-head-brand">
        ${kitBadge(club)}
        <div>
          <h2>${esc(club.name)}</h2>
          <div class="cr-head-sub">${phaseLabel} · ${COUNTRIES[career.countryId].flag} D${career.div}</div>
        </div>
      </div>
      <button class="cr-btn-ghost" id="crExitBtn">← Slots</button>
    </div>
    <div class="cr-scroll">${body}</div>
    <nav class="cr-tabs">
      <button data-tab="HOME" class="${currentTab === 'HOME' ? 'active' : ''}"><i>⚽</i><span>Match</span></button>
      <button data-tab="SQUAD" class="${currentTab === 'SQUAD' ? 'active' : ''}"><i>👕</i><span>Équipe</span></button>
      <button data-tab="MARKET" class="${currentTab === 'MARKET' ? 'active' : ''}"><i>💼</i><span>Mercato</span></button>
      <button data-tab="TABLE" class="${currentTab === 'TABLE' ? 'active' : ''}"><i>🏆</i><span>Class.</span></button>
      <button data-tab="CLUB" class="${currentTab === 'CLUB' ? 'active' : ''}"><i>🏟️</i><span>Club</span></button>
    </nav>
    ${renderPlayerModal(career, club)}
  `;

  rootEl.querySelector('#crExitBtn')?.addEventListener('click', () => { view = 'SLOTS'; detailPlayerId = null; noticeMsg = ''; render(); });
  rootEl.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = () => { currentTab = b.dataset.tab; pickSwapIdx = null; detailPlayerId = null; noticeMsg = ''; render(); };
  });
  rootEl.querySelectorAll('[data-tsub]').forEach((b) => {
    b.onclick = () => { tableSubTab = b.dataset.tsub; render(); };
  });

  rootEl.querySelector('#crAutoFixBtn')?.addEventListener('click', () => { autoFixUnavailableStarters(); render(); });
  rootEl.querySelector('#crResumeShootoutBtn')?.addEventListener('click', () => { view = 'SHOOTOUT'; render(); });
  rootEl.querySelector('#crBreakCampBtn')?.addEventListener('click', async () => { await resolveInternationalBreak(true); render(); });
  rootEl.querySelector('#crBreakRestBtn')?.addEventListener('click', async () => { await resolveInternationalBreak(false); render(); });
  rootEl.querySelector('#crOpenOffseasonBtn')?.addEventListener('click', async () => { await enterOffseason(); view = 'OFFSEASON'; render(); });

  const playBtn = rootEl.querySelector('#crPlayBtn');
  if (playBtn && fix && onPlayMatchCb) {
    playBtn.onclick = () => {
      rootEl.classList.remove('open');
      onPlayMatchCb({
        homePayload: toEngineTeamPayload(fix.homeClub),
        awayPayload: toEngineTeamPayload(fix.awayClub),
        fixture: fix,
      });
    };
  }
  rootEl.querySelector('#crSimBtn')?.addEventListener('click', async () => {
    await simulateNextCareerMatch();
    view = 'REPORT';
    render();
  });
  rootEl.querySelector('#crNextSeasonBtn')?.addEventListener('click', async () => { await startSeason1FromIntro(); render(); });

  rootEl.querySelectorAll('[data-form]').forEach((b) => { b.onclick = () => { setClubTactics({ form: b.dataset.form }); render(); }; });
  rootEl.querySelectorAll('[data-strat]').forEach((b) => { b.onclick = () => { setClubTactics({ stratIdx: Number(b.dataset.strat) }); render(); }; });
  rootEl.querySelectorAll('[data-train]').forEach((b) => { b.onclick = () => { setTrainingPlan(b.dataset.train); render(); }; });
  rootEl.querySelectorAll('[data-focus]').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); setFocusPlayer(b.dataset.focus); render(); };
  });
  rootEl.querySelectorAll('[data-detail]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      detailPlayerId = b.dataset.detail;
      detailNotice = '';
      render();
    };
  });
  rootEl.querySelectorAll('[data-swap]').forEach((el) => {
    el.onclick = () => {
      const idx = Number(el.dataset.swap);
      if (pickSwapIdx === null) pickSwapIdx = idx;
      else if (pickSwapIdx === idx) pickSwapIdx = null;
      else { swapSquadPlayers(pickSwapIdx, idx); pickSwapIdx = null; }
      render();
    };
  });

  // Listeners fiche joueur
  const backdrop = rootEl.querySelector('#crModalBackdrop');
  if (backdrop) {
    backdrop.onclick = (e) => {
      if (e.target === backdrop) { detailPlayerId = null; detailNotice = ''; render(); }
    };
  }
  rootEl.querySelector('#crDetailClose')?.addEventListener('click', () => { detailPlayerId = null; detailNotice = ''; render(); });
  rootEl.querySelector('#crDetailFocusBtn')?.addEventListener('click', () => {
    if (!detailPlayerId) return;
    setFocusPlayer(detailPlayerId);
    render();
  });
  rootEl.querySelector('#crRenewBtn')?.addEventListener('click', async () => {
    if (!detailPlayerId) return;
    const res = await renewPlayerContract(detailPlayerId, 2);
    detailNotice = res.msg;
    render();
  });

  // Listeners mercato
  rootEl.querySelectorAll('[data-msub]').forEach((b) => { b.onclick = () => { marketSubTab = b.dataset.msub; noticeMsg = ''; render(); }; });
  rootEl.querySelectorAll('[data-mpos]').forEach((b) => { b.onclick = () => { marketPos = b.dataset.mpos; render(); }; });
  const runMarketSearch = () => {
    marketQuery = rootEl.querySelector('#mkSearchInput')?.value || '';
    render();
  };
  rootEl.querySelector('#mkSearchBtn')?.addEventListener('click', runMarketSearch);
  rootEl.querySelector('#mkSearchInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runMarketSearch();
  });
  rootEl.querySelectorAll('[data-scout]').forEach((b) => {
    b.onclick = async () => { noticeMsg = scoutPlayer(career, b.dataset.scout).msg; await saveActiveCareer(); render(); };
  });
  rootEl.querySelectorAll('[data-buy]').forEach((b) => {
    b.onclick = async () => { noticeMsg = buyPlayer(career, b.dataset.buy, b.dataset.from).msg; await saveActiveCareer(); render(); };
  });
  rootEl.querySelectorAll('[data-loan]').forEach((b) => {
    b.onclick = async () => { noticeMsg = loanPlayer(career, b.dataset.loan, b.dataset.from).msg; await saveActiveCareer(); render(); };
  });
  rootEl.querySelectorAll('[data-signfree]').forEach((b) => {
    b.onclick = async () => { noticeMsg = signFreeAgent(career, b.dataset.signfree).msg; await saveActiveCareer(); render(); };
  });
  rootEl.querySelectorAll('[data-sell]').forEach((b) => {
    b.onclick = async () => { noticeMsg = sellPlayer(career, b.dataset.sell).msg; await saveActiveCareer(); render(); };
  });

  // Listeners club
  rootEl.querySelectorAll('[data-reninfra]').forEach((b) => {
    b.onclick = async () => { noticeMsg = renovateInfra(career, b.dataset.reninfra).msg; await saveActiveCareer(); render(); };
  });
  rootEl.querySelector('#crRenameBtn')?.addEventListener('click', () => {
    const val = rootEl.querySelector('#crRenameInput')?.value;
    if (renameClub(club.id, val)) render();
  });
}
