import { saveActiveCareer } from '../state.js';
import {
  isTransferWindowOpen,
  getWindowLabel,
  getScoutsRemaining,
  getScoutedOvrDisplay,
  scoutPlayer,
  ensureFreeAgents,
  searchMarketPlayers,
  getLoanEligibility,
  buyPlayer,
  loanPlayer,
  signFreeAgent,
  sellPlayer,
} from '../market.js';
import { esc, fmtMoney, posGroup, ovrClass } from './helpers.js';

export function renderMarketTab(career, club, ui) {
  const open = isTransferWindowOpen(career);
  const scoutsLeft = getScoutsRemaining(career);
  let content = '';

  if (ui.marketSubTab === 'SEARCH') {
    const hits = searchMarketPlayers(career, { pos: ui.marketPos, query: ui.marketQuery });
    content = `
      <div class="cr-search-row">
        <input id="mkSearchInput" class="cr-input" placeholder="Nom du joueur ou club..." value="${esc(ui.marketQuery)}" />
        <button class="cr-btn-primary sm" id="mkSearchBtn">OK</button>
      </div>
      <div class="cr-pill-row">
        ${['ALL', 'GK', 'DC', 'MC', 'BU'].map((pos) => `<button class="cr-pill ${ui.marketPos === pos ? 'active' : ''}" data-mpos="${pos}">${pos === 'ALL' ? 'Tous' : pos}</button>`).join('')}
      </div>
      <div class="cr-stack">
        ${hits.map(({ player: p, club: c }) => {
          const ovrTxt = getScoutedOvrDisplay(p, club);
          const buyPrice = Math.round((p.val * 1.1) / 10000) * 10000;
          const canLoan = open && getLoanEligibility(career, p, c).ok;
          return `
            <div class="cr-card">
              <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
              <div class="cr-grow" data-detail="${p.id}" style="cursor:pointer;">
                <strong>${esc(p.n)} <span class="cr-ovr-pill ${p.known ? ovrClass(p.ovr) : 'fog'}">${ovrTxt}</span></strong>
                <span class="cr-meta">${p.age} ans · ${esc(c.name)} · ${fmtMoney(buyPrice)}</span>
              </div>
              <div class="cr-actions-inline">
                <button class="cr-info-btn" data-detail="${p.id}" title="Fiche joueur">i</button>
                ${!p.known ? `<button class="cr-btn-ghost xs" data-scout="${p.id}" title="Observer">👁️</button>` : ''}
                ${open ? `<button class="cr-btn-primary xs" data-buy="${p.id}" data-from="${c.id}">Acheter</button>` : ''}
                ${canLoan ? `<button class="cr-btn-ghost xs" data-loan="${p.id}" data-from="${c.id}">Prêt</button>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  } else if (ui.marketSubTab === 'FREE') {
    const freeList = ensureFreeAgents(career);
    content = `
      <div class="cr-stack">
        ${freeList.map((p) => {
          const ovrTxt = getScoutedOvrDisplay(p, club);
          return `
            <div class="cr-card">
              <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
              <div class="cr-grow" data-detail="${p.id}" style="cursor:pointer;">
                <strong>${esc(p.n)} <span class="cr-ovr-pill ${p.known ? ovrClass(p.ovr) : 'fog'}">${ovrTxt}</span></strong>
                <span class="cr-meta">${p.age} ans · Libre · ${fmtMoney(p.sal)}/sem</span>
              </div>
              <div class="cr-actions-inline">
                <button class="cr-info-btn" data-detail="${p.id}" title="Fiche joueur">i</button>
                ${!p.known ? `<button class="cr-btn-ghost xs" data-scout="${p.id}" title="Observer">👁️</button>` : ''}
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
              <div class="cr-grow" data-detail="${p.id}" style="cursor:pointer;">
                <strong>${esc(p.n)} <span class="cr-ovr-pill ${ovrClass(p.ovr)}">${p.ovr}</span></strong>
                <span class="cr-meta">${p.age} ans · ${p.onLoanFrom ? 'En prêt' : `Revente ~${fmtMoney(salePrice)}`}</span>
              </div>
              <div class="cr-actions-inline">
                <button class="cr-info-btn" data-detail="${p.id}" title="Fiche joueur">i</button>
                ${open && !p.onLoanFrom ? `<button class="cr-btn-danger xs" data-sell="${p.id}">Vendre</button>` : ''}
              </div>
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
      <div class="cr-meta" style="margin-bottom:8px;">👁️ ${scoutsLeft} observation(s) restante(s) · touche un joueur ou <b>i</b> pour sa fiche</div>
      <div class="cr-seg">
        <button class="${ui.marketSubTab === 'SEARCH' ? 'active' : ''}" data-msub="SEARCH">Rechercher</button>
        <button class="${ui.marketSubTab === 'FREE' ? 'active' : ''}" data-msub="FREE">Libres</button>
        <button class="${ui.marketSubTab === 'SELL' ? 'active' : ''}" data-msub="SELL">Vendre</button>
      </div>
    </div>
    ${ui.noticeMsg ? `<div class="cr-toast">${esc(ui.noticeMsg)}</div>` : ''}
    ${content}
  `;
}

export function bindMarketEvents(rootEl, career, ui, rerender) {
  rootEl.querySelectorAll('[data-msub]').forEach((b) => {
    b.onclick = () => { ui.marketSubTab = b.dataset.msub; ui.noticeMsg = ''; rerender(); };
  });
  rootEl.querySelectorAll('[data-mpos]').forEach((b) => {
    b.onclick = () => { ui.marketPos = b.dataset.mpos; rerender(); };
  });
  const runMarketSearch = () => {
    ui.marketQuery = rootEl.querySelector('#mkSearchInput')?.value || '';
    rerender();
  };
  rootEl.querySelector('#mkSearchBtn')?.addEventListener('click', runMarketSearch);
  rootEl.querySelector('#mkSearchInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runMarketSearch();
  });
  rootEl.querySelectorAll('[data-detail]').forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      ui.detailPlayerId = el.dataset.detail;
      ui.detailNotice = '';
      rerender();
    };
  });
  rootEl.querySelectorAll('[data-scout]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = scoutPlayer(career, b.dataset.scout).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-buy]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = buyPlayer(career, b.dataset.buy, b.dataset.from).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-loan]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = loanPlayer(career, b.dataset.loan, b.dataset.from).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-signfree]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = signFreeAgent(career, b.dataset.signfree).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-sell]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = sellPlayer(career, b.dataset.sell).msg; await saveActiveCareer(); rerender(); };
  });
}
