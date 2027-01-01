import { COUNTRIES } from '../../data/countries.js';
import { saveActiveCareer } from '../state.js';
import { TRAIT_LIST, getTraitMeta } from '../traits.js';
import { acceptIncomingOffer, rejectIncomingOffer, counterIncomingOffer } from '../world.js';
import {
  ALL_POSITIONS,
  STAT_FILTER_DEFS,
  isTransferWindowOpen,
  getWindowLabel,
  getScoutsRemaining,
  getScoutedOvrDisplay,
  scoutPlayer,
  ensureFreeAgents,
  getBuyPrice,
  searchMarketPlayers,
  getLoanEligibility,
  getBaseLoanFee,
  evaluateLoanOffer,
  buyPlayer,
  negotiateBuyPlayer,
  loanPlayer,
  signFreeAgent,
  getPlayerTransferOffers,
  requestTransferOffers,
  acceptTransferOffer,
  rejectTransferOffer,
  counterTransferOffer,
} from '../market.js';
import { esc, fmtMoney, posGroup, ovrClass } from './helpers.js';

const PRICE_OPTIONS = [
  [999999999, 'Sans limite'],
  [500000, '≤ 500 k€'],
  [1500000, '≤ 1,5 M€'],
  [5000000, '≤ 5 M€'],
  [15000000, '≤ 15 M€'],
  [40000000, '≤ 40 M€'],
  [80000000, '≤ 80 M€'],
];

const AGE_OPTIONS = [
  [99, 'Tous âges'],
  [21, '≤ 21 ans'],
  [23, '≤ 23 ans'],
  [27, '≤ 27 ans'],
  [30, '≤ 30 ans'],
];

const OVR_OPTIONS = [
  [0, 'Toutes notes'],
  [60, '≥ 60'],
  [68, '≥ 68'],
  [75, '≥ 75'],
  [80, '≥ 80'],
  [85, '≥ 85'],
];

const STAT_MIN_OPTIONS = [
  [0, '—'],
  [65, '≥ 65'],
  [72, '≥ 72'],
  [78, '≥ 78'],
  [84, '≥ 84'],
];

const SORT_OPTIONS = [
  ['VAL_DESC', 'Prix ↓'],
  ['VAL_ASC', 'Prix ↑'],
  ['OVR_DESC', 'Note ↓ (obs.)'],
  ['AGE_ASC', 'Plus jeunes ↑'],
  ['AGE_DESC', 'Plus âgés ↓'],
];

function ensureMarketUiState(ui) {
  if (!ui.marketSubTab || !['BUY', 'SELL'].includes(ui.marketSubTab)) ui.marketSubTab = 'BUY';
  if (typeof ui.marketMaxPrice !== 'number') ui.marketMaxPrice = 999999999;
  if (typeof ui.marketMaxAge !== 'number') ui.marketMaxAge = 99;
  if (typeof ui.marketMinOvr !== 'number') ui.marketMinOvr = 0;
  if (!ui.marketStatKey) ui.marketStatKey = 'NONE';
  if (typeof ui.marketStatMin !== 'number') ui.marketStatMin = 0;
  if (!ui.marketTrait) ui.marketTrait = 'ALL';
  if (!ui.marketSort) ui.marketSort = 'VAL_DESC';
  if (typeof ui.marketOnlyKnown !== 'boolean') ui.marketOnlyKnown = false;
  if (typeof ui.marketOnlyLoanable !== 'boolean') ui.marketOnlyLoanable = false;
  if (typeof ui.marketOnlyListed !== 'boolean') ui.marketOnlyListed = false;
  if (typeof ui.marketOnlyFree !== 'boolean') ui.marketOnlyFree = false;
  if (typeof ui.marketShowFilters !== 'boolean') ui.marketShowFilters = false;
}

function renderTraitTag(player, forceReveal = false) {
  if (!forceReveal && !player?.known && (player?.sc || 0) < 100) return '';
  const tm = getTraitMeta(player?.trait);
  if (!tm) return '';
  return `<span class="cr-badge" style="color:${tm.tierColor};border:1px solid ${tm.tierColor}44;margin-left:3px;" title="${esc(tm.label)} (${tm.tierLabel})">${tm.icon}</span>`;
}

function renderLoanNegoModal(career, ui) {
  const nego = ui.loanNego;
  if (!nego) return '';
  const seller = career.clubs?.[nego.fromClubId];
  const player = seller?.roster?.find((p) => p.id === nego.playerId);
  if (!seller || !player) { ui.loanNego = null; return ''; }

  const ev = evaluateLoanOffer(career, player, seller, nego);
  const verdictCls = ev.verdict === 'VERY_LIKELY' || ev.verdict === 'LIKELY' ? 'win' : ev.verdict === 'HARD' ? 'gold' : 'loss';

  return `
    <div class="cr-modal-bg top" id="crLoanBackdrop">
      <div class="cr-modal">
        <div class="cr-head" style="padding-bottom:8px;">
          <div class="cr-head-brand">
            <span class="cr-pos ${posGroup(player.pos)}">${player.pos}</span>
            <div>
              <h2 style="font-size:15px;">Prêt · ${esc(player.n)}</h2>
              <div class="cr-head-sub">${esc(seller.name)} · Base ${fmtMoney(getBaseLoanFee(player))}</div>
            </div>
          </div>
          <span class="cr-badge ${verdictCls}">${esc(ev.verdictLabel)}</span>
        </div>

        ${nego.notice ? `<div class="cr-toast">${esc(nego.notice)}</div>` : ''}

        <div class="cr-kpis">
          <div class="cr-kpi"><span>Indemnité</span><strong>${fmtMoney(ev.loanFee)}</strong></div>
          <div class="cr-kpi"><span>Salaire/sem</span><strong>${fmtMoney(ev.weeklyWagePaid)}</strong></div>
          <div class="cr-kpi"><span>Option</span><strong>${ev.hasOption ? fmtMoney(ev.optionPrice) : 'Aucune'}</strong></div>
        </div>

        <div class="cr-panel">
          <label class="cr-lbl">Indemnité de prêt</label>
          <div class="cr-pill-row">
            ${[[0.75, '-25%'], [1.0, 'Normale'], [1.2, '+20%'], [1.4, '+40%']].map(([v, lbl]) => `
              <button class="cr-pill ${Math.abs(nego.feeMult - v) < 0.01 ? 'active' : ''}" data-lfee="${v}">${lbl}</button>
            `).join('')}
          </div>

          <label class="cr-lbl" style="margin-top:8px;">Part de salaire prise en charge</label>
          <div class="cr-pill-row">
            ${[[0.5, '50%'], [0.75, '75%'], [1.0, '100%']].map(([v, lbl]) => `
              <button class="cr-pill ${Math.abs(nego.wageShare - v) < 0.01 ? 'active' : ''}" data-lwage="${v}">${lbl}</button>
            `).join('')}
          </div>

          <label class="cr-lbl" style="margin-top:8px;">Option d'achat</label>
          <div class="cr-pill-row">
            <button class="cr-pill ${!nego.hasOption ? 'active' : ''}" data-lopt="0">Sans</button>
            <button class="cr-pill ${nego.hasOption && Math.abs(nego.optionMult - 1.05) < 0.01 ? 'active' : ''}" data-lopt="1.05">105%</button>
            <button class="cr-pill ${nego.hasOption && Math.abs(nego.optionMult - 1.2) < 0.01 ? 'active' : ''}" data-lopt="1.2">120%</button>
            <button class="cr-pill ${nego.hasOption && Math.abs(nego.optionMult - 1.35) < 0.01 ? 'active' : ''}" data-lopt="1.35">135%</button>
          </div>
        </div>

        ${nego.counterTerms ? `
          <div class="cr-counter-box">
            <label class="cr-lbl" style="margin:0;">Contre-offre de ${esc(seller.name)}</label>
            <div class="cr-meta">
              Indemnité <b>${fmtMoney(nego.counterTerms.loanFee)}</b> ·
              Salaire <b>${Math.round(nego.counterTerms.wageShare * 100)}%</b> (${fmtMoney(nego.counterTerms.weeklyWagePaid)}/sem)
              ${nego.counterTerms.hasOption ? ` · Option <b>${fmtMoney(nego.counterTerms.optionPrice)}</b>` : ''}
            </div>
            <button class="cr-btn-gold full sm" id="crAcceptLoanCounter">Accepter la contre-offre</button>
          </div>
        ` : ''}

        <div class="cr-row-2">
          <button class="cr-btn-ghost" id="crLoanClose">Annuler</button>
          <button class="cr-btn-primary" id="crLoanSubmit" ${ev.ok ? '' : 'disabled'}>Proposer (${fmtMoney(ev.loanFee)})</button>
        </div>
      </div>
    </div>
  `;
}

function renderBuyNegoModal(career, ui) {
  const nego = ui.buyNego;
  if (!nego) return '';
  const seller = career.clubs?.[nego.fromClubId];
  const player = seller?.roster?.find((p) => p.id === nego.playerId);
  if (!seller || !player) { ui.buyNego = null; return ''; }

  const ask = getBuyPrice(player);
  const p85 = Math.max(40000, Math.round((ask * 0.85) / 10000) * 10000);
  const p90 = Math.max(40000, Math.round((ask * 0.90) / 10000) * 10000);

  return `
    <div class="cr-modal-bg top" id="crBuyBackdrop">
      <div class="cr-modal">
        <div class="cr-head" style="padding-bottom:8px;">
          <div class="cr-head-brand">
            <span class="cr-pos ${posGroup(player.pos)}">${player.pos}</span>
            <div>
              <h2 style="font-size:15px;">Offre · ${esc(player.n)}</h2>
              <div class="cr-head-sub">${esc(seller.name)} · Prix demandé ${fmtMoney(ask)}</div>
            </div>
          </div>
        </div>
        ${nego.notice ? `<div class="cr-toast">${esc(nego.notice)}</div>` : ''}
        ${nego.counterPrice ? `
          <div class="cr-counter-box">
            <label class="cr-lbl" style="margin:0;">Contre-offre de ${esc(seller.name)}</label>
            <div class="cr-meta">Montant demandé : <b>${fmtMoney(nego.counterPrice)}</b></div>
            <button class="cr-btn-gold full sm" id="crAcceptBuyCounter">Accepter (${fmtMoney(nego.counterPrice)})</button>
          </div>
        ` : `
          <div class="cr-panel">
            <label class="cr-lbl">Choisis ton offre</label>
            <div class="cr-stack" style="gap:6px;margin-top:6px;">
              <button class="cr-btn-ghost full" data-buy-pct="85">-15 % · ${fmtMoney(p85)} <small class="cr-meta">(risqué)</small></button>
              <button class="cr-btn-ghost full" data-buy-pct="90">-10 % · ${fmtMoney(p90)} <small class="cr-meta">(équilibré)</small></button>
              <button class="cr-btn-primary full" data-buy-pct="100">Prix affiché · ${fmtMoney(ask)} <small>(immédiat)</small></button>
            </div>
          </div>
        `}
        <button class="cr-btn-ghost full" id="crBuyClose" style="margin-top:6px;">Annuler</button>
      </div>
    </div>
  `;
}

export function renderMarketTab(career, club, ui) {
  ensureMarketUiState(ui);
  const open = isTransferWindowOpen(career);
  const scoutsLeft = getScoutsRemaining(career);
  const incoming = Array.isArray(career.incomingOffers) ? career.incomingOffers : [];
  const news = Array.isArray(career.transferNews) ? career.transferNews.slice(0, 6) : [];
  let content = '';

  if (ui.marketSubTab === 'BUY') {
    const activeFilterCount = (ui.marketMaxPrice < 999999999 ? 1 : 0)
      + (ui.marketMaxAge < 99 ? 1 : 0) + (ui.marketMinOvr > 0 ? 1 : 0)
      + (ui.marketStatKey !== 'NONE' && ui.marketStatMin > 0 ? 1 : 0)
      + (ui.marketTrait !== 'ALL' ? 1 : 0) + (ui.marketOnlyKnown ? 1 : 0)
      + (ui.marketOnlyLoanable ? 1 : 0) + (ui.marketOnlyListed ? 1 : 0);

    let listHtml = '';
    let resultCount = 0;

    if (ui.marketOnlyFree) {
      const q = (ui.marketQuery || '').trim().toLowerCase();
      const freeList = ensureFreeAgents(career).filter((p) => {
        if (ui.marketPos !== 'ALL' && p.pos !== ui.marketPos) return false;
        if ((p.age || 25) > ui.marketMaxAge) return false;
        if (q && !(p.n || '').toLowerCase().includes(q)) return false;
        return true;
      });
      resultCount = freeList.length;
      listHtml = freeList.length ? freeList.map((p) => {
        const ovrTxt = getScoutedOvrDisplay(p, club);
        return `
          <div class="cr-card">
            <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
            <div class="cr-grow" data-detail="${p.id}" style="cursor:pointer;">
              <strong>${esc(p.n)} <span class="cr-ovr-pill ${p.known ? ovrClass(p.ovr) : 'fog'}">${ovrTxt}</span>${renderTraitTag(p)}</strong>
              <span class="cr-meta">${p.age} ans · Libre (0 €) · ${fmtMoney(p.sal)}/sem</span>
            </div>
            <div class="cr-actions-inline">
              ${!p.known ? `<button class="cr-btn-ghost xs" data-scout="${p.id}" title="Observer">👁️</button>` : ''}
              <button class="cr-btn-primary xs" data-signfree="${p.id}">Signer</button>
            </div>
          </div>
        `;
      }).join('') : `<div class="cr-panel"><div class="cr-meta">Aucun joueur libre ne correspond à ces filtres.</div></div>`;
    } else {
      let hits = searchMarketPlayers(career, {
        pos: ui.marketPos, maxPrice: ui.marketMaxPrice, maxAge: ui.marketMaxAge,
        minOvr: ui.marketMinOvr, statKey: ui.marketStatKey, statMin: ui.marketStatMin,
        trait: ui.marketTrait, onlyKnown: ui.marketOnlyKnown, onlyLoanable: ui.marketOnlyLoanable,
        sortBy: ui.marketSort, query: ui.marketQuery,
      });
      if (ui.marketOnlyListed) {
        hits = hits.filter(({ player, club: c }) => player.transferListed || (c.roster.indexOf(player) >= 14 && (player.con ?? 2) <= 1));
      }
      resultCount = hits.length;
      listHtml = hits.length ? hits.map(({ player: p, club: c }) => {
        const ovrTxt = getScoutedOvrDisplay(p, club);
        const buyPrice = getBuyPrice(p);
        const canLoan = open && getLoanEligibility(career, p, c).ok;
        const isListed = p.transferListed || (c.roster.indexOf(p) >= 14 && (p.con ?? 2) <= 1);
        return `
          <div class="cr-card">
            <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
            <div class="cr-grow" data-detail="${p.id}" style="cursor:pointer;">
              <strong>${esc(p.n)} <span class="cr-ovr-pill ${p.known ? ovrClass(p.ovr) : 'fog'}">${ovrTxt}</span>${renderTraitTag(p)}${isListed ? ` <span class="cr-tag warn">🏷️</span>` : ''}</strong>
              <span class="cr-meta">${p.age} ans · <span data-club-id="${c.id}" style="text-decoration:underline;cursor:pointer;">${esc(c.name)}</span> · ${fmtMoney(buyPrice)}</span>
            </div>
            <div class="cr-actions-inline">
              ${!p.known ? `<button class="cr-btn-ghost xs" data-scout="${p.id}" title="Observer">👁️</button>` : ''}
              ${open ? `<button class="cr-btn-primary xs" data-buy="${p.id}" data-from="${c.id}">Acheter</button>` : ''}
              ${canLoan ? `<button class="cr-btn-ghost xs" data-loan-open="${p.id}" data-from="${c.id}">Prêt</button>` : ''}
            </div>
          </div>
        `;
      }).join('') : `<div class="cr-panel"><div class="cr-meta">Aucun joueur ne correspond à ces filtres.</div></div>`;
    }

    content = `
      <div class="cr-search-row">
        <input id="mkSearchInput" class="cr-input" placeholder="Nom du joueur ou club..." value="${esc(ui.marketQuery)}" />
        <button class="cr-btn-primary sm" id="mkSearchBtn">OK</button>
        <button class="cr-btn-ghost sm" id="mkToggleFilters">${ui.marketShowFilters ? '▲' : '⚙'}${activeFilterCount ? ` ${activeFilterCount}` : ''}</button>
      </div>

      <div class="cr-pill-row">
        <button class="cr-pill ${ui.marketOnlyFree ? 'active' : ''}" id="mkOnlyFree">🆓 Libres (0 €)</button>
        <button class="cr-pill ${ui.marketOnlyListed ? 'active' : ''}" id="mkQuickListed">🏷️ Sur liste</button>
        <button class="cr-pill ${ui.marketOnlyLoanable ? 'active' : ''}" id="mkQuickLoan">🔄 Prêtables</button>
      </div>

      <div class="cr-pos-scroll">
        ${ALL_POSITIONS.map((pos) => `<button class="cr-pill ${ui.marketPos === pos ? 'active' : ''}" data-mpos="${pos}">${pos === 'ALL' ? 'Tous' : pos}</button>`).join('')}
      </div>

      ${ui.marketShowFilters ? `
        <div class="cr-panel">
          <div class="cr-filter-grid">
            <div class="cr-field"><label>Prix max</label><select id="mkMaxPrice" class="cr-select">${PRICE_OPTIONS.map(([v, lbl]) => `<option value="${v}" ${ui.marketMaxPrice === v ? 'selected' : ''}>${lbl}</option>`).join('')}</select></div>
            <div class="cr-field"><label>Trier par</label><select id="mkSortBy" class="cr-select">${SORT_OPTIONS.map(([v, lbl]) => `<option value="${v}" ${ui.marketSort === v ? 'selected' : ''}>${lbl}</option>`).join('')}</select></div>
            <div class="cr-field"><label>Âge max</label><select id="mkMaxAge" class="cr-select">${AGE_OPTIONS.map(([v, lbl]) => `<option value="${v}" ${ui.marketMaxAge === v ? 'selected' : ''}>${lbl}</option>`).join('')}</select></div>
            <div class="cr-field"><label>Note min (obs.)</label><select id="mkMinOvr" class="cr-select">${OVR_OPTIONS.map(([v, lbl]) => `<option value="${v}" ${ui.marketMinOvr === v ? 'selected' : ''}>${lbl}</option>`).join('')}</select></div>
            <div class="cr-field"><label>Attribut (obs.)</label><select id="mkStatKey" class="cr-select"><option value="NONE" ${ui.marketStatKey === 'NONE' ? 'selected' : ''}>Aucun</option>${STAT_FILTER_DEFS.map((d) => `<option value="${d.key}" ${ui.marketStatKey === d.key ? 'selected' : ''}>${d.label}</option>`).join('')}</select></div>
            <div class="cr-field"><label>Seuil attribut</label><select id="mkStatMin" class="cr-select">${STAT_MIN_OPTIONS.map(([v, lbl]) => `<option value="${v}" ${ui.marketStatMin === v ? 'selected' : ''}>${lbl}</option>`).join('')}</select></div>
          </div>
          <div class="cr-field" style="margin-top:6px;">
            <label>Trait (joueurs observés)</label>
            <select id="mkTrait" class="cr-select">
              <option value="ALL" ${ui.marketTrait === 'ALL' ? 'selected' : ''}>Tous les joueurs</option>
              <option value="ANY" ${ui.marketTrait === 'ANY' ? 'selected' : ''}>★ Avec un trait</option>
              ${TRAIT_LIST.map((t) => `<option value="${t.id}" ${ui.marketTrait === t.id ? 'selected' : ''}>${t.icon} ${esc(t.label)}</option>`).join('')}
            </select>
          </div>
          <div class="cr-pill-row" style="margin-top:8px;">
            <button class="cr-pill ${ui.marketOnlyKnown ? 'active' : ''}" id="mkOnlyKnown">Observés uniquement</button>
            <button class="cr-pill" id="mkResetFilters">Réinit.</button>
          </div>
        </div>
      ` : ''}

      <div class="cr-meta" style="padding:0 2px;">${resultCount} résultat(s) · touche un nom pour ouvrir sa fiche</div>
      <div class="cr-stack">${listHtml}</div>
    `;
  } else {
    content = `
      ${incoming.length ? `
        <div class="cr-panel accent-gold">
          <label class="cr-lbl">Offres spontanées reçues (${incoming.length})</label>
          <div class="cr-stack" style="margin-top:4px;">
            ${incoming.map((o) => {
              const suggestedM = ((o.amount * 1.15) / 1e6).toFixed(2);
              return `
              <div class="cr-card" style="flex-direction:column;align-items:stretch;gap:6px;padding:8px 10px;">
                <div style="display:flex;align-items:center;gap:8px;">
                  <div class="cr-grow" data-detail="${o.playerId}" style="cursor:pointer;">
                    <strong>${esc(o.playerName)} <span class="cr-ovr-pill ${ovrClass(o.playerOvr)}">${o.playerOvr}</span></strong>
                    <span class="cr-meta"><span data-club-id="${o.buyerId}" style="text-decoration:underline;cursor:pointer;">${o.buyerFlag} ${esc(o.buyerName)}</span> · <b class="pos">${fmtMoney(o.amount)}</b>${o.status === 'ACCEPTED' ? ' · <i>Accepté</i>' : o.status === 'COUNTER' ? ' · <i>Dernière offre</i>' : ''}</span>
                  </div>
                  <div class="cr-actions-inline">
                    <button class="cr-btn-primary xs" data-inc-acc="${o.id}">Accepter</button>
                    <button class="cr-btn-danger xs" data-inc-rej="${o.id}">Refuser</button>
                  </div>
                </div>
                ${o.status !== 'ACCEPTED' ? `
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  ${!o.countered ? `<button class="cr-btn-ghost xs" data-inc-pct="${o.id}" data-pct="15">+15%</button>` : ''}
                  ${!o.countered ? `<button class="cr-btn-ghost xs" data-inc-pct="${o.id}" data-pct="30">+30%</button>` : ''}
                  <input type="number" step="0.1" min="${(o.amount / 1e6 + 0.1).toFixed(2)}" value="${suggestedM}" data-inc-input="${o.id}" class="cr-input" style="flex:1;min-width:80px;padding:4px 6px;font-size:11px;" aria-label="Contre-proposition en M€" />
                  <button class="cr-btn-gold xs" data-inc-custom="${o.id}">Proposer M€</button>
                </div>
                ` : ''}
              </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      <div class="cr-meta" style="padding:0 2px;">Place un joueur sur liste (🏷️) pour attirer plus d'offres, ou touche son nom pour résilier / prêter.</div>
      <div class="cr-stack">
        ${club.roster.map((p) => {
          const offers = getPlayerTransferOffers(career, p.id);
          return `
            <div class="cr-card" style="flex-direction:column;align-items:stretch;gap:6px;">
              <div style="display:flex;align-items:center;gap:10px;">
                <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
                <div class="cr-grow" data-detail="${p.id}" style="cursor:pointer;">
                  <strong>${esc(p.n)} <span class="cr-ovr-pill ${ovrClass(p.ovr)}">${p.ovr}</span>${renderTraitTag(p, true)}${p.transferListed ? ` <span class="cr-tag warn">🏷️</span>` : ''}</strong>
                  <span class="cr-meta">${p.age} ans · ${p.onLoanFrom ? 'En prêt' : `Valeur ${fmtMoney(p.val)} · ${p.con ?? 0}a`}</span>
                </div>
                <div class="cr-actions-inline">
                  ${!p.onLoanFrom ? `<button class="cr-btn-ghost xs" data-mk-tlist="${p.id}" title="Liste des transferts">${p.transferListed ? '🏷️' : '＋🏷️'}</button>` : ''}
                  ${open && !p.onLoanFrom ? `<button class="cr-btn-primary xs" data-ask-offers="${p.id}">${offers.length ? `Offres (${offers.length})` : 'Offres'}</button>` : ''}
                </div>
              </div>
              ${offers.length ? `
                <div class="cr-offer-box">
                  ${offers.map((o) => `
                    <div class="cr-offer-row ${o.status === 'ACCEPTED' ? 'accepted' : ''}">
                      <div class="cr-offer-head">
                        <span><strong>${esc(o.buyerName)}</strong> <small class="cr-meta">${COUNTRIES[o.buyerCountry]?.flag || ''} D${o.buyerDiv}</small></span>
                        <strong class="pos">${fmtMoney(o.amount)}</strong>
                      </div>
                      <div class="cr-offer-btns">
                        <button class="cr-btn-primary xs" data-off-acc="${o.id}" data-pid="${p.id}">Accepter</button>
                        ${!o.countered ? `<button class="cr-btn-ghost xs" data-off-cnt="${o.id}" data-pid="${p.id}" data-pct="12">+12%</button>` : ''}
                        ${!o.countered ? `<button class="cr-btn-ghost xs" data-off-cnt="${o.id}" data-pid="${p.id}" data-pct="20">+20%</button>` : ''}
                        <button class="cr-btn-danger xs" data-off-rej="${o.id}" data-pid="${p.id}">Refuser</button>
                      </div>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  const newsBlock = news.length ? `
    <div class="cr-panel" style="margin-top:8px;">
      <label class="cr-lbl">Fil des transferts (monde)</label>
      <div class="cr-note-list">
        ${news.map((n) => `<div>${n.toFlag || ''} <b>${esc(n.playerName)}</b> (${n.pos} ${n.ovr}) : ${esc(n.fromName)} → ${esc(n.toName)} · <span class="pos">${fmtMoney(n.amount)}</span></div>`).join('')}
      </div>
    </div>
  ` : '';

  return `
    <div class="cr-panel">
      <div class="cr-kv" style="margin-bottom:6px;">
        <strong>Budget : <span class="${club.budget >= 0 ? 'pos' : 'neg'}">${fmtMoney(club.budget)}</span></strong>
        <span class="cr-badge ${open ? 'win' : ''}">${getWindowLabel(career)}</span>
      </div>
      <div class="cr-meta" style="margin-bottom:8px;">👁️ ${scoutsLeft} crédit(s) d'observation${incoming.length ? ` · <b>${incoming.length} offre(s) reçue(s)</b>` : ''}</div>
      <div class="cr-seg">
        <button class="${ui.marketSubTab === 'BUY' ? 'active' : ''}" data-msub="BUY">Acheter</button>
        <button class="${ui.marketSubTab === 'SELL' ? 'active' : ''}" data-msub="SELL">Vendre${incoming.length ? ` (${incoming.length})` : ''}</button>
      </div>
    </div>
    ${ui.noticeMsg ? `<div class="cr-toast">${esc(ui.noticeMsg)}</div>` : ''}
    ${content}
    ${newsBlock}
    ${renderLoanNegoModal(career, ui)}
    ${renderBuyNegoModal(career, ui)}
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
  rootEl.querySelector('#mkToggleFilters')?.addEventListener('click', () => {
    ui.marketShowFilters = !ui.marketShowFilters;
    rerender();
  });
  rootEl.querySelector('#mkOnlyFree')?.addEventListener('click', () => {
    ui.marketOnlyFree = !ui.marketOnlyFree;
    if (ui.marketOnlyFree) { ui.marketOnlyListed = false; ui.marketOnlyLoanable = false; }
    rerender();
  });
  rootEl.querySelector('#mkQuickListed')?.addEventListener('click', () => {
    ui.marketOnlyListed = !ui.marketOnlyListed;
    if (ui.marketOnlyListed) ui.marketOnlyFree = false;
    rerender();
  });
  rootEl.querySelector('#mkQuickLoan')?.addEventListener('click', () => {
    ui.marketOnlyLoanable = !ui.marketOnlyLoanable;
    if (ui.marketOnlyLoanable) ui.marketOnlyFree = false;
    rerender();
  });

  rootEl.querySelector('#mkMaxPrice')?.addEventListener('change', (e) => { ui.marketMaxPrice = Number(e.target.value); rerender(); });
  rootEl.querySelector('#mkSortBy')?.addEventListener('change', (e) => { ui.marketSort = e.target.value; rerender(); });
  rootEl.querySelector('#mkMaxAge')?.addEventListener('change', (e) => { ui.marketMaxAge = Number(e.target.value); rerender(); });
  rootEl.querySelector('#mkMinOvr')?.addEventListener('change', (e) => { ui.marketMinOvr = Number(e.target.value); rerender(); });
  rootEl.querySelector('#mkStatKey')?.addEventListener('change', (e) => {
    ui.marketStatKey = e.target.value;
    if (ui.marketStatKey !== 'NONE' && ui.marketStatMin === 0) ui.marketStatMin = 72;
    rerender();
  });
  rootEl.querySelector('#mkStatMin')?.addEventListener('change', (e) => { ui.marketStatMin = Number(e.target.value); rerender(); });
  rootEl.querySelector('#mkTrait')?.addEventListener('change', (e) => { ui.marketTrait = e.target.value; rerender(); });
  rootEl.querySelector('#mkOnlyKnown')?.addEventListener('click', () => { ui.marketOnlyKnown = !ui.marketOnlyKnown; rerender(); });
  rootEl.querySelector('#mkResetFilters')?.addEventListener('click', () => {
    ui.marketPos = 'ALL'; ui.marketMaxPrice = 999999999; ui.marketMaxAge = 99; ui.marketMinOvr = 0;
    ui.marketStatKey = 'NONE'; ui.marketStatMin = 0; ui.marketTrait = 'ALL'; ui.marketSort = 'VAL_DESC';
    ui.marketOnlyKnown = false; ui.marketOnlyLoanable = false; ui.marketOnlyListed = false; ui.marketOnlyFree = false; ui.marketQuery = '';
    rerender();
  });

  rootEl.querySelectorAll('[data-mk-tlist]').forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const userClub = career?.clubs?.[career.userClubId];
      const p = userClub?.roster?.find((x) => x.id === b.dataset.mkTlist);
      if (p) {
        p.transferListed = !p.transferListed;
        ui.noticeMsg = p.transferListed ? `${p.n} placé sur la liste des transferts.` : `${p.n} retiré de la liste.`;
        await saveActiveCareer();
        rerender();
      }
    };
  });

  rootEl.querySelectorAll('[data-detail]').forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      ui.detailPlayerId = el.dataset.detail;
      ui.detailNotice = '';
      ui.confirmReleaseId = null;
      rerender();
    };
  });
  rootEl.querySelectorAll('[data-scout]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = scoutPlayer(career, b.dataset.scout).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-buy]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      ui.buyNego = { playerId: b.dataset.buy, fromClubId: b.dataset.from, counterPrice: null, counterPct: 100, notice: '' };
      rerender();
    };
  });
  const buyBg = rootEl.querySelector('#crBuyBackdrop');
  if (buyBg) buyBg.onclick = (e) => { if (e.target === buyBg) { ui.buyNego = null; rerender(); } };
  rootEl.querySelector('#crBuyClose')?.addEventListener('click', () => { ui.buyNego = null; rerender(); });
  rootEl.querySelectorAll('[data-buy-pct]').forEach((b) => {
    b.onclick = async () => {
      if (!ui.buyNego) return;
      const res = negotiateBuyPlayer(career, ui.buyNego.playerId, ui.buyNego.fromClubId, Number(b.dataset.buyPct));
      if (res.ok) { ui.noticeMsg = res.msg; ui.buyNego = null; await saveActiveCareer(); rerender(); }
      else if (res.status === 'COUNTER') { ui.buyNego.notice = res.msg; ui.buyNego.counterPrice = res.counterPrice; ui.buyNego.counterPct = res.counterPct; rerender(); }
      else { ui.buyNego.notice = res.msg; rerender(); }
    };
  });
  rootEl.querySelector('#crAcceptBuyCounter')?.addEventListener('click', async () => {
    if (!ui.buyNego) return;
    const res = negotiateBuyPlayer(career, ui.buyNego.playerId, ui.buyNego.fromClubId, ui.buyNego.counterPct || 100);
    ui.noticeMsg = res.msg;
    ui.buyNego = null;
    await saveActiveCareer();
    rerender();
  });

  rootEl.querySelectorAll('[data-loan-open]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      ui.loanNego = {
        playerId: b.dataset.loanOpen, fromClubId: b.dataset.from,
        feeMult: 1.0, wageShare: 0.75, hasOption: false, optionMult: 1.2,
        counterTerms: null, notice: '',
      };
      rerender();
    };
  });
  rootEl.querySelectorAll('[data-signfree]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = signFreeAgent(career, b.dataset.signfree).msg; await saveActiveCareer(); rerender(); };
  });

  rootEl.querySelectorAll('[data-inc-acc]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = acceptIncomingOffer(career, b.dataset.incAcc).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-inc-rej]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = rejectIncomingOffer(career, b.dataset.incRej).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-inc-pct]').forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const offer = (career.incomingOffers || []).find((o) => o.id === b.dataset.incPct);
      if (!offer) return;
      const pct = Number(b.dataset.pct) || 15;
      const amt = Math.round((offer.amount * (1 + pct / 100)) / 10000) * 10000;
      ui.noticeMsg = counterIncomingOffer(career, offer.id, amt).msg;
      await saveActiveCareer(); rerender();
    };
  });
  rootEl.querySelectorAll('[data-inc-custom]').forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const id = b.dataset.incCustom;
      const inp = rootEl.querySelector(`[data-inc-input="${id}"]`);
      const mVal = parseFloat(String(inp?.value || '').replace(',', '.'));
      if (!Number.isFinite(mVal) || mVal <= 0) { ui.noticeMsg = 'Montant invalide.'; rerender(); return; }
      ui.noticeMsg = counterIncomingOffer(career, id, Math.round(mVal * 1e6)).msg;
      await saveActiveCareer(); rerender();
    };
  });

  rootEl.querySelectorAll('[data-ask-offers]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = requestTransferOffers(career, b.dataset.askOffers).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-off-acc]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = acceptTransferOffer(career, b.dataset.pid, b.dataset.offAcc).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-off-rej]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = rejectTransferOffer(career, b.dataset.pid, b.dataset.offRej).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-off-cnt]').forEach((b) => {
    b.onclick = async (e) => { e.stopPropagation(); ui.noticeMsg = counterTransferOffer(career, b.dataset.pid, b.dataset.offCnt, Number(b.dataset.pct)).msg; await saveActiveCareer(); rerender(); };
  });

  const loanBg = rootEl.querySelector('#crLoanBackdrop');
  if (loanBg) loanBg.onclick = (e) => { if (e.target === loanBg) { ui.loanNego = null; rerender(); } };
  rootEl.querySelector('#crLoanClose')?.addEventListener('click', () => { ui.loanNego = null; rerender(); });
  rootEl.querySelectorAll('[data-lfee]').forEach((b) => {
    b.onclick = () => { if (!ui.loanNego) return; ui.loanNego.feeMult = Number(b.dataset.lfee); ui.loanNego.counterTerms = null; ui.loanNego.notice = ''; rerender(); };
  });
  rootEl.querySelectorAll('[data-lwage]').forEach((b) => {
    b.onclick = () => { if (!ui.loanNego) return; ui.loanNego.wageShare = Number(b.dataset.lwage); ui.loanNego.counterTerms = null; ui.loanNego.notice = ''; rerender(); };
  });
  rootEl.querySelectorAll('[data-lopt]').forEach((b) => {
    b.onclick = () => {
      if (!ui.loanNego) return;
      const v = Number(b.dataset.lopt);
      ui.loanNego.hasOption = v > 0;
      if (v > 0) ui.loanNego.optionMult = v;
      ui.loanNego.counterTerms = null; ui.loanNego.notice = ''; rerender();
    };
  });
  rootEl.querySelector('#crLoanSubmit')?.addEventListener('click', async () => {
    if (!ui.loanNego) return;
    const { playerId, fromClubId, feeMult, wageShare, hasOption, optionMult } = ui.loanNego;
    const res = loanPlayer(career, playerId, fromClubId, { feeMult, wageShare, hasOption, optionMult });
    if (res.ok) { ui.noticeMsg = res.msg; ui.loanNego = null; await saveActiveCareer(); rerender(); }
    else if (res.status === 'COUNTER') { ui.loanNego.notice = res.msg; ui.loanNego.counterTerms = res.counterTerms; rerender(); }
    else { ui.loanNego.notice = res.msg; rerender(); }
  });
  rootEl.querySelector('#crAcceptLoanCounter')?.addEventListener('click', async () => {
    if (!ui.loanNego?.counterTerms) return;
    const { playerId, fromClubId, counterTerms } = ui.loanNego;
    const res = loanPlayer(career, playerId, fromClubId, counterTerms, { forceAccept: true });
    if (res.ok) { ui.noticeMsg = res.msg; ui.loanNego = null; await saveActiveCareer(); rerender(); }
    else { ui.loanNego.notice = res.msg; rerender(); }
  });
}
