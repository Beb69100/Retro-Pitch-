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
  setClubTactics,
  setTrainingPlan,
  getUserClub,
  getUserLeague,
  getNextFixture,
  simulateNextCareerMatch,
  startSeason1FromIntro,
  toEngineTeamPayload,
} from './state.js';
import { loadCareerSlot } from '../storage.js';

let rootEl = null;
let onPlayMatchCb = null;
let onCloseCb = null;
let currentTab = 'HOME'; // HOME | SQUAD | TABLE | CLUB
let selectedSlot = 1;
let createCountry = 'FRA';
let createClubId = null;
let pickSwapIdx = null;
let view = 'SLOTS'; // SLOTS | CREATE | HUB | REPORT

const TRAIN_LABELS = {
  BALANCED: 'Équilibré',
  FITNESS: 'Physique',
  ATTACK: 'Attaque',
  DEFENSE: 'Défense',
  TACTICAL: 'Tactique',
  REST: 'Repos',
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
  await render();
}

export function closeCareerScreen() {
  if (!rootEl) return;
  rootEl.classList.remove('open');
  if (onCloseCb) onCloseCb();
}

export async function returnToCareerFromMatch(report) {
  if (!rootEl) return;
  rootEl.classList.add('open');
  if (report) {
    view = 'REPORT';
  } else {
    view = 'HUB';
  }
  await render();
}

async function render() {
  if (!rootEl) return;
  if (view === 'SLOTS') {
    await renderSlots();
  } else if (view === 'CREATE') {
    renderCreate();
  } else if (view === 'REPORT') {
    renderReport();
  } else {
    renderHub();
  }
}

async function renderSlots() {
  const slots = [];
  for (const s of [1, 2, 3]) {
    slots.push({ slot: s, save: await loadCareerSlot(s) });
  }
  rootEl.innerHTML = `
    <div class="cr-head">
      <h2>Mode Carrière</h2>
      <button class="cr-back" id="crCloseBtn">← Accueil</button>
    </div>
    <p class="cr-sub">Choisis un emplacement pour démarrer ou reprendre une carrière.</p>
    <div class="cr-list">
      ${slots.map(({ slot, save }) => {
        if (!save) {
          return `
            <div class="cr-card">
              <div>
                <strong>Emplacement ${slot} · Vide</strong>
                <span>Prêt pour une nouvelle aventure</span>
              </div>
              <button class="primary" data-new="${slot}" style="flex:0 0 auto;">Nouvelle</button>
            </div>
          `;
        }
        const d = save.data || {};
        const clubName = d.clubName || d.clubs?.[d.userClubId]?.name || 'Club';
        const phaseTxt = d.phase === 'INTRO' ? 'Intro (2 matchs)' : `Saison ${d.season}`;
        return `
          <div class="cr-card">
            <div>
              <strong>#${slot} · ${clubName}</strong>
              <span>${phaseTxt} · Coach ${d.manager?.name || 'Coach'}</span>
            </div>
            <div style="display:flex;gap:5px;flex-shrink:0;">
              <button class="primary" data-load="${slot}" style="flex:0 0 auto;">Charger</button>
              <button class="danger" data-del="${slot}" style="flex:0 0 auto;padding:7px 9px;">✕</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
  rootEl.querySelector('#crCloseBtn').onclick = () => closeCareerScreen();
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
      if (ok) { view = 'HUB'; currentTab = 'HOME'; render(); }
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
  if (!createClubId || !elig.some((c) => c.id === createClubId)) {
    createClubId = elig[0]?.id || null;
  }
  rootEl.innerHTML = `
    <div class="cr-head">
      <h2>Nouvelle Carrière (#${selectedSlot})</h2>
      <button class="cr-back" id="crBackSlots">← Retour</button>
    </div>
    <div class="cr-panel">
      <label class="cr-lbl">Nom du coach</label>
      <input id="crMgrName" class="cr-input" maxlength="22" placeholder="Coach" value="Coach" />
    </div>
    <div class="cr-panel">
      <label class="cr-lbl">Pays</label>
      <div class="row">
        ${COUNTRY_ORDER.map((cid) => `
          <button data-cid="${cid}" class="${createCountry === cid ? 'active' : ''}">${COUNTRIES[cid].flag} ${cid}</button>
        `).join('')}
      </div>
    </div>
    <div class="cr-panel" style="flex:1;min-height:0;overflow-y:auto;">
      <label class="cr-lbl">Clubs disponibles (bas de tableau D1 & D2)</label>
      <div class="cr-list" style="margin-top:4px;">
        ${elig.map((c) => `
          <div class="cr-card ${createClubId === c.id ? 'picked' : ''}" data-pick="${c.id}">
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="cr-kit" style="background:${c.homeKit.shirt};color:${c.homeKit.num};">${c.short}</span>
              <div>
                <strong>${c.name}</strong>
                <span>D${c.div} · Rép. ${c.rep}</span>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
    <button class="primary" id="crStartBtn" style="width:100%;flex-shrink:0;">Prendre les commandes</button>
  `;
  rootEl.querySelector('#crBackSlots').onclick = () => { view = 'SLOTS'; render(); };
  rootEl.querySelectorAll('[data-cid]').forEach((b) => {
    b.onclick = () => { createCountry = b.dataset.cid; createClubId = null; render(); };
  });
  rootEl.querySelectorAll('[data-pick]').forEach((el) => {
    el.onclick = () => { createClubId = el.dataset.pick; render(); };
  });
  rootEl.querySelector('#crStartBtn').onclick = async () => {
    const name = rootEl.querySelector('#crMgrName').value || 'Coach';
    if (!createClubId) return;
    await createNewCareer({ slot: selectedSlot, managerName: name, clubId: createClubId });
    view = 'HUB';
    currentTab = 'HOME';
    render();
  };
}

function renderReport() {
  const career = getActiveCareer();
  const r = career?.lastMatchReport;
  if (!r) { view = 'HUB'; render(); return; }
  const wx = WEATHER_TYPES[r.weather] || WEATHER_TYPES.CLEAR;
  rootEl.innerHTML = `
    <div class="cr-head">
      <h2>Résultat · J${r.round}</h2>
      <span class="badge">${wx.icon} ${wx.label}</span>
    </div>
    <div class="cr-panel" style="text-align:center;">
      <div style="font-size:12px;color:var(--muted);">${r.simulated ? 'Match simulé' : 'Match joué'}</div>
      <div style="font-size:20px;font-weight:900;color:var(--gold);margin:6px 0;">
        ${r.homeName} ${r.hg} - ${r.ag} ${r.awayName}
      </div>
      ${r.scorers?.length ? `<div style="font-size:11px;color:var(--cream);">${r.scorers.map((s) => `${s.min}' ${s.name}`).join(' · ')}</div>` : '<div style="font-size:11px;color:var(--muted);">Aucun but inscrit</div>'}
    </div>
    ${r.injuries?.length ? `<div class="cr-panel" style="border-color:#ef4444;"><strong style="font-size:11px;color:#fca5a5;">Blessure :</strong> ${r.injuries.map((x) => `${x.name} (${x.weeks} sem.)`).join(', ')}</div>` : ''}
    ${r.cards?.length ? `<div class="cr-panel" style="border-color:#eab308;"><strong style="font-size:11px;color:#fde047;">Cartons :</strong> ${r.cards.map((x) => `${x.name} (${x.type === 'R' ? 'Rouge' : 'Jaune'})`).join(', ')}</div>` : ''}
    ${r.finishedIntro ? `
      <div class="cr-panel" style="border-color:#38a169;text-align:center;">
        <strong style="color:#86efac;">Intronisation terminée !</strong>
        <p style="font-size:12px;margin:4px 0 0;">Tu es prêt pour la Saison 1 complète.</p>
      </div>
      <button class="primary" id="crGoS1Btn" style="width:100%;">Démarrer la Saison 1</button>
    ` : `<button class="primary" id="crContBtn" style="width:100%;">Continuer</button>`}
  `;
  const cont = rootEl.querySelector('#crContBtn');
  if (cont) cont.onclick = () => { view = 'HUB'; currentTab = 'HOME'; render(); };
  const s1 = rootEl.querySelector('#crGoS1Btn');
  if (s1) s1.onclick = async () => { await startSeason1FromIntro(); view = 'HUB'; currentTab = 'HOME'; render(); };
}

function renderHub() {
  const career = getActiveCareer();
  const club = getUserClub();
  const lg = getUserLeague();
  if (!career || !club || !lg) { view = 'SLOTS'; render(); return; }

  const fix = getNextFixture();
  const phaseLabel = career.phase === 'INTRO' ? 'Intro · Sans enjeu (+7 pts)' : `Saison ${career.season}`;
  let body = '';

  if (currentTab === 'HOME') {
    const wx = fix ? (WEATHER_TYPES[fix.weather] || WEATHER_TYPES.CLEAR) : WEATHER_TYPES.CLEAR;
    body = `
      <div class="cr-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>${club.name}</strong>
          <span class="badge">${phaseLabel}</span>
        </div>
        <div style="font-size:11px;color:var(--muted);">
          ${COUNTRIES[career.countryId].flag} ${lg.name} · Budget ${(club.budget / 1000000).toFixed(2)} M€ · Rép. coach ${career.manager.rep}
        </div>
        ${club.adaptLeft > 0 ? `<div style="font-size:10px;color:#fde047;">Rodage tactique : ${club.adaptLeft} match(s) restant(s)</div>` : ''}
      </div>
      ${fix ? `
        <div class="cr-panel" style="text-align:center;">
          <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--muted);">
            <span>Journée ${fix.round}/${fix.totalRounds}</span>
            <span>${wx.icon} ${wx.label}</span>
          </div>
          <div style="font-size:15px;font-weight:900;margin:8px 0;">
            ${fix.homeClub.name} <span style="color:var(--gold);">VS</span> ${fix.awayClub.name}
          </div>
          <div class="row">
            <button class="primary" id="crPlayBtn">Jouer le match</button>
            <button id="crSimBtn">Simuler</button>
          </div>
        </div>
      ` : `
        <div class="cr-panel" style="text-align:center;">
          <strong>Fin de saison atteinte !</strong>
          <button class="primary" id="crNextSeasonBtn" style="margin-top:8px;">Passer à la saison suivante</button>
        </div>
      `}
    `;
  } else if (currentTab === 'SQUAD') {
    body = `
      <div class="cr-panel">
        <label class="cr-lbl">Formation (${club.adaptLeft > 0 ? `rodage ${club.adaptLeft}m` : 'maîtrisée'})</label>
        <div class="row">
          ${FORMATIONS_LIST.map((f) => `<button data-form="${f.id}" class="${club.form === f.id ? 'active' : ''}">${f.label}</button>`).join('')}
        </div>
        <label class="cr-lbl" style="margin-top:6px;">Stratégie</label>
        <div class="row">
          ${STRATEGIES_LIST.map((s, idx) => `<button data-strat="${idx}" class="${club.stratIdx === idx ? 'active' : ''}">${s.label}</button>`).join('')}
        </div>
        <label class="cr-lbl" style="margin-top:6px;">Entraînement hebdo</label>
        <div class="row">
          ${Object.entries(TRAIN_LABELS).map(([k, lbl]) => `<button data-train="${k}" class="${career.trainingPlan === k ? 'active' : ''}">${lbl}</button>`).join('')}
        </div>
      </div>
      <div class="cr-panel" style="flex:1;min-height:0;overflow-y:auto;">
        <div style="font-size:10px;color:var(--muted);margin-bottom:4px;">Touche deux joueurs pour les permuter (Titulaires / Banc)</div>
        ${club.roster.map((p, idx) => `
          <div class="cr-player ${pickSwapIdx === idx ? 'picked' : ''} ${idx === 10 ? 'sep' : ''}" data-swap="${idx}">
            <span>#${p.num} ${p.n} <small style="color:var(--muted);">(${p.pos}, ${p.age}a${p.inj > 0 ? ' 🚑' : ''}${p.sus > 0 ? ' 🟥' : ''})</small></span>
            <strong>${p.known ? p.ovr : `${Math.max(45, p.ovr - 4)}-${Math.min(96, p.ovr + 4)}`}</strong>
          </div>
        `).join('')}
      </div>
    `;
  } else if (currentTab === 'TABLE') {
    body = `
      <div class="cr-panel" style="flex:1;min-height:0;overflow-y:auto;">
        <div class="cr-table-row head"><span>#</span><span>Club</span><span>J</span><span>DB</span><span>Pts</span></div>
        ${lg.table.map((r, idx) => {
          const c = career.clubs[r.clubId];
          const me = r.clubId === club.id;
          return `<div class="cr-table-row ${me ? 'me' : ''}">
            <span>${idx + 1}</span>
            <span>${c?.name || r.clubId}</span>
            <span>${r.p}</span>
            <span>${r.gf - r.ga}</span>
            <strong>${r.pts}</strong>
          </div>`;
        }).join('')}
      </div>
    `;
  } else {
    body = `
      <div class="cr-panel">
        <label class="cr-lbl">Renommer le club</label>
        <div class="row">
          <input id="crRenameInput" class="cr-input" value="${club.name}" maxlength="26" />
          <button class="primary" id="crRenameBtn" style="flex:0 0 auto;">OK</button>
        </div>
      </div>
      <div class="cr-panel">
        <div style="font-size:11px;display:flex;justify-content:space-between;"><span>Coach</span><strong>${career.manager.name} (${career.manager.age} ans)</strong></div>
        <div style="font-size:11px;display:flex;justify-content:space-between;"><span>Âge de retraite</span><strong>${career.manager.retireAge} ans</strong></div>
        <div style="font-size:11px;display:flex;justify-content:space-between;"><span>Réputation</span><strong>${career.manager.rep} / 99</strong></div>
        <div style="font-size:11px;display:flex;justify-content:space-between;"><span>Stade</span><strong>${club.stadiumCap.toLocaleString('fr-FR')} places</strong></div>
        <div style="font-size:11px;display:flex;justify-content:space-between;"><span>Infrastructures</span><strong>Niv. ${club.infra.training} (Détails au Palier 3)</strong></div>
      </div>
    `;
  }

  rootEl.innerHTML = `
    <div class="cr-head">
      <h2>${club.name}</h2>
      <button class="cr-back" id="crExitBtn">← Slots</button>
    </div>
    <div style="flex:1;min-height:0;display:flex;flex-direction:column;gap:7px;overflow-y:auto;">${body}</div>
    <div class="cr-tabs">
      <button data-tab="HOME" class="${currentTab === 'HOME' ? 'active' : ''}">Match</button>
      <button data-tab="SQUAD" class="${currentTab === 'SQUAD' ? 'active' : ''}">Équipe</button>
      <button data-tab="TABLE" class="${currentTab === 'TABLE' ? 'active' : ''}">Classement</button>
      <button data-tab="CLUB" class="${currentTab === 'CLUB' ? 'active' : ''}">Club</button>
    </div>
  `;

  rootEl.querySelector('#crExitBtn').onclick = () => { view = 'SLOTS'; render(); };
  rootEl.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = () => { currentTab = b.dataset.tab; pickSwapIdx = null; render(); };
  });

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
  const simBtn = rootEl.querySelector('#crSimBtn');
  if (simBtn) {
    simBtn.onclick = async () => {
      await simulateNextCareerMatch();
      view = 'REPORT';
      render();
    };
  }
  const nsBtn = rootEl.querySelector('#crNextSeasonBtn');
  if (nsBtn) {
    nsBtn.onclick = async () => { await startSeason1FromIntro(); render(); };
  }

  rootEl.querySelectorAll('[data-form]').forEach((b) => {
    b.onclick = () => { setClubTactics({ form: b.dataset.form }); render(); };
  });
  rootEl.querySelectorAll('[data-strat]').forEach((b) => {
    b.onclick = () => { setClubTactics({ stratIdx: Number(b.dataset.strat) }); render(); };
  });
  rootEl.querySelectorAll('[data-train]').forEach((b) => {
    b.onclick = () => { setTrainingPlan(b.dataset.train); render(); };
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
  const renameBtn = rootEl.querySelector('#crRenameBtn');
  if (renameBtn) {
    renameBtn.onclick = () => {
      const val = rootEl.querySelector('#crRenameInput').value;
      if (renameClub(club.id, val)) render();
    };
  }
}
