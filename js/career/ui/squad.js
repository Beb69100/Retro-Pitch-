import { FORMATIONS_LIST, STRATEGIES_LIST, generatePlayerStatCaps, computeTeamOvr } from '../generator.js';
import { COACH_ROLES, ensureClubStaff } from '../staff.js';
import {
  swapSquadPlayers,
  setClubTactics,
  setClubSetPieceTakers,
  setTrainingPlan,
  setFocusPlayer,
  getRenewalCost,
  renewPlayerContract,
  saveActiveCareer,
} from '../state.js';
import {
  getScoutsRemaining,
  getScoutedOvrDisplay,
  isTransferWindowOpen,
  isPlayerRevealed,
  getLoanEligibility,
  getBaseLoanFee,
  getReleaseCompensation,
  scoutPlayer,
  buyPlayer,
  signFreeAgent,
  releasePlayer,
  exerciseLoanOption,
  loanOutPlayer,
} from '../market.js';
import { esc, fmtMoney, posGroup, ovrClass, statTone } from './helpers.js';
import { getTraitMeta } from '../traits.js';

const TRAIN_CARDS = [
  { key: 'BALANCED', icon: '⚖️', label: 'Équilibré', desc: 'Tous les attributs · +8% forme' },
  { key: 'ATTACK', icon: '⚽', label: 'Offensif', desc: 'Tirs, passes, appels · +8% forme' },
  { key: 'DEFENSE', icon: '🛡️', label: 'Défensif', desc: 'Placement, marquage · +8% forme' },
  { key: 'FITNESS', icon: '⚡', label: 'Physique', desc: 'Vitesse & Force · +3% forme' },
  { key: 'TACTICAL', icon: '📋', label: 'Tactique', desc: 'Accélère le rodage · +8% forme' },
  { key: 'REST', icon: '🔋', label: 'Repos', desc: '+18% forme · +2% moral' },
];

export const PITCH_LAYOUTS = {
  '433': [
    ['GK', 50, 89], ['DG', 17, 73], ['DC', 38, 75], ['DC', 62, 75], ['DD', 83, 73],
    ['MC', 26, 51], ['MDC', 50, 57], ['MC', 74, 51],
    ['AG', 18, 28], ['BU', 50, 17], ['AD', 82, 28],
  ],
  '442': [
    ['GK', 50, 89], ['DG', 17, 73], ['DC', 38, 75], ['DC', 62, 75], ['DD', 83, 73],
    ['MG', 16, 48], ['MC', 38, 52], ['MC', 62, 52], ['MD', 84, 48],
    ['BU', 36, 20], ['BU', 64, 20],
  ],
  '352': [
    ['GK', 50, 89], ['DC', 26, 75], ['DC', 50, 77], ['DC', 74, 75],
    ['MG', 13, 52], ['MC', 33, 53], ['MDC', 50, 60], ['MC', 67, 53], ['MD', 87, 52],
    ['BU', 36, 20], ['BU', 64, 20],
  ],
  '343': [
    ['GK', 50, 89], ['DC', 26, 75], ['DC', 50, 77], ['DC', 74, 75],
    ['MG', 15, 52], ['MC', 39, 54], ['MC', 61, 54], ['MD', 85, 52],
    ['AG', 19, 26], ['BU', 50, 17], ['AD', 81, 26],
  ],
  '532': [
    ['GK', 50, 89], ['DG', 13, 66], ['DC', 31, 76], ['DC', 50, 78], ['DC', 69, 76], ['DD', 87, 66],
    ['MC', 28, 49], ['MDC', 50, 55], ['MC', 72, 49],
    ['BU', 36, 19], ['BU', 64, 19],
  ],
  '4231': [
    ['GK', 50, 89], ['DG', 17, 73], ['DC', 38, 75], ['DC', 62, 75], ['DD', 83, 73],
    ['MDC', 35, 58], ['MDC', 65, 58],
    ['MOC', 50, 38], ['AG', 18, 30], ['BU', 50, 16], ['AD', 82, 30],
  ],
  '541': [
    ['GK', 50, 89], ['DG', 13, 68], ['DC', 31, 77], ['DC', 50, 79], ['DC', 69, 77], ['DD', 87, 68],
    ['MG', 16, 47], ['MC', 38, 52], ['MC', 62, 52], ['MD', 84, 47],
    ['BU', 50, 19],
  ],
  '442_DIAMOND': [
    ['GK', 50, 89], ['DG', 17, 73], ['DC', 38, 75], ['DC', 62, 75], ['DD', 83, 73],
    ['MDC', 50, 61], ['MC', 24, 48], ['MC', 76, 48], ['MOC', 50, 35],
    ['BU', 36, 18], ['BU', 64, 18],
  ],
  '415': [
    ['GK', 50, 89], ['DG', 17, 73], ['DC', 38, 75], ['DC', 62, 75], ['DD', 83, 73],
    ['MDC', 50, 57],
    ['MC', 24, 38], ['MC', 76, 38],
    ['AG', 15, 19], ['BU', 50, 13], ['AD', 85, 19],
  ],
};

function isSlotMatch(pos, slotLabel) {
  if (pos === slotLabel) return true;
  if (slotLabel === 'MG' && (pos === 'AG' || pos === 'DG')) return true;
  if (slotLabel === 'MD' && (pos === 'AD' || pos === 'DD')) return true;
  return false;
}

async function applyBestXI(club) {
  if (!club?.roster?.length) return;
  const layout = PITCH_LAYOUTS[club.form] || PITCH_LAYOUTS['433'];
  const pool = [...club.roster];
  const picked = [];

  for (let i = 0; i < 11 && pool.length > 0; i++) {
    const slotLabel = layout[i]?.[0] || 'MC';
    const slotGrp = posGroup(slotLabel);
    let bestIdx = 0;
    let bestScore = -9999;

    pool.forEach((p, idx) => {
      const avail = (p.inj || 0) === 0 && (p.sus || 0) === 0;
      let sc = (p.ovr || 60) + (p.fit ?? 100) * 0.08 + (avail ? 120 : -120);
      if (i === 0) {
        sc += p.pos === 'GK' ? 80 : -60;
      } else {
        if (p.pos === 'GK') sc -= 70;
        else if (isSlotMatch(p.pos, slotLabel)) sc += 20;
        else if (posGroup(p.pos) === slotGrp) sc += 8;
      }
      if (sc > bestScore) { bestScore = sc; bestIdx = idx; }
    });

    picked.push(pool.splice(bestIdx, 1)[0]);
  }

  pool.sort((a, b) => ((b.pos === 'GK' ? 1 : 0) - (a.pos === 'GK' ? 1 : 0)) || ((b.ovr || 0) - (a.ovr || 0)));
  club.roster = [...picked, ...pool];
  await saveActiveCareer();
}

export function renderPitchVisual(club, { editable = false, userClub = null } = {}) {
  const layout = PITCH_LAYOUTS[club.form] || PITCH_LAYOUTS['433'];
  const xi = club.roster.slice(0, 11);
  const bench = club.roster.slice(11);
  const shirt = club.homeKit?.shirt || '#1d4ed8';
  const numCol = club.homeKit?.num || '#ffffff';

  const pitchHtml = `
    <div class="cr-pitch">
      <div class="cr-pitch-line-mid"></div>
      <div class="cr-pitch-circle"></div>
      <div class="cr-pitch-box top"></div>
      <div class="cr-pitch-6m top"></div>
      <div class="cr-pitch-box bot"></div>
      <div class="cr-pitch-6m bot"></div>
      ${xi.map((p, idx) => {
        const [slotLabel, leftPct, topPct] = layout[idx] || ['MC', 50, 50];
        const fit = p.fit ?? 100;
        const fitCol = fit >= 78 ? 'good' : fit >= 58 ? 'warn' : 'low';
        const isGk = idx === 0;
        const bg = isGk ? '#f59e0b' : shirt;
        const fg = isGk ? '#111827' : numCol;
        const shortName = p.n.split(' ').slice(-1)[0];
        const flag = p.inj > 0 ? '🚑' : p.sus > 0 ? '🟥' : '';
        const mismatch = !isSlotMatch(p.pos, slotLabel);
        const roleTxt = mismatch ? `${slotLabel} (${p.pos})` : slotLabel;
        const rev = editable || isPlayerRevealed(p);
        const ovrTxt = rev ? `${p.ovr}` : getScoutedOvrDisplay(p, userClub || club);
        const attrs = editable
          ? `data-swap="${idx}" data-label="#${p.num} ${esc(shortName)} (${p.pos} ${p.ovr})" style="left:${leftPct}%;top:${topPct}%;touch-action:none;user-select:none;"`
          : `data-detail="${p.id}" style="left:${leftPct}%;top:${topPct}%;"`;
        return `
          <div class="cr-node" ${attrs}>
            <span class="cr-node-jersey" style="background:${bg};color:${fg};">
              ${p.num}
              <span class="cr-node-ovr">${ovrTxt}</span>
              ${flag ? `<span class="cr-node-flag">${flag}</span>` : ''}
            </span>
            <span class="cr-node-name" data-detail="${p.id}" title="Voir la fiche">${esc(shortName)}</span>
            <span class="cr-node-role ${mismatch ? 'warn' : ''}">${roleTxt}</span>
            ${editable ? `<span class="cr-node-fit"><i class="${fitCol}" style="width:${fit}%;"></i></span>` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;

  const benchHtml = `
    <div class="cr-sub-head">
      <span>Remplaçants (${bench.length}) — maintenir pour déplacer</span>
      <span>${club.roster.length} joueurs</span>
    </div>
    <div class="cr-bench-strip">
      ${bench.map((p, bi) => {
        const idx = 11 + bi;
        const fit = p.fit ?? 100;
        const fitCol = fit >= 78 ? 'good' : fit >= 58 ? 'warn' : 'low';
        const shortName = p.n.split(' ').slice(-1)[0];
        const rev = editable || isPlayerRevealed(p);
        const ovrTxt = rev ? `${p.ovr}` : getScoutedOvrDisplay(p, userClub || club);
        const attrs = editable
          ? `data-swap="${idx}" data-label="#${p.num} ${esc(shortName)} (${p.pos} ${p.ovr})" style="touch-action:pan-x;user-select:none;"`
          : `data-detail="${p.id}"`;
        return `
          <div class="cr-bench-card" ${attrs}>
            <div class="cr-bench-top">
              <span class="cr-pos ${posGroup(p.pos)}" style="width:28px;font-size:9px;">${p.pos}</span>
              <span class="cr-ovr-pill ${rev ? ovrClass(p.ovr) : 'fog'}" style="min-width:24px;font-size:10px;padding:2px 4px;">${ovrTxt}</span>
            </div>
            <div class="cr-bench-name" data-detail="${p.id}" title="Voir la fiche">#${p.num} ${esc(shortName)}</div>
            ${editable ? `<div class="cr-fit" style="width:100%;"><i class="${fitCol}" style="width:${fit}%;"></i></div>` : ''}
            <div class="cr-meta" style="font-size:9px;">${p.inj > 0 ? `🚑 ${p.inj}s` : p.sus > 0 ? '🟥 susp.' : `${editable ? `${fit}% · ` : ''}${p.age}a`}</div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  return `${pitchHtml}${benchHtml}`;
}

function findPlayerAnywhere(career, userClub, playerId) {
  const mine = userClub?.roster?.find((x) => x.id === playerId);
  if (mine) return { player: mine, club: userClub, isMine: true, isFree: false };

  if (Array.isArray(career?.freeAgents)) {
    const fa = career.freeAgents.find((x) => x.id === playerId);
    if (fa) return { player: fa, club: null, isMine: false, isFree: true };
  }

  for (const c of Object.values(career?.clubs || {})) {
    if (c.id === userClub?.id) continue;
    const found = c.roster?.find((x) => x.id === playerId);
    if (found) return { player: found, club: c, isMine: false, isFree: false };
  }
  return null;
}

function findBestComparisonMate(userClub, target) {
  if (!userClub?.roster?.length || !target) return null;
  const xi = userClub.roster.slice(0, 11);
  const exact = xi.find((p) => p.pos === target.pos);
  if (exact) return exact;
  const grp = posGroup(target.pos);
  const sameGrp = xi.filter((p) => posGroup(p.pos) === grp).sort((a, b) => b.ovr - a.ovr);
  if (sameGrp.length) return sameGrp[0];
  return xi[1] || xi[0];
}

function renderCompareBox(target, mate) {
  if (!target || !mate) return '';
  const isGk = target.pos === 'GK';
  const rows = [
    ['Note OVR', target.ovr, mate.ovr],
    ['Âge', target.age, mate.age, true],
    ...(isGk
      ? [['Gardien', target.st?.[4] || 60, mate.st?.[4] || 60]]
      : [
          ['Vitesse', target.st?.[0] || 60, mate.st?.[0] || 60],
          ['Force', target.st?.[1] || 60, mate.st?.[1] || 60],
          ['Offensif', target.st?.[2] || 60, mate.st?.[2] || 60],
          ['Défensif', target.st?.[3] || 60, mate.st?.[3] || 60],
        ]),
  ];
  return `
    <div class="cr-panel accent-gold">
      <label class="cr-lbl">⚖️ Comparaison · ${esc(target.n)} vs ${esc(mate.n)} (ton ${mate.pos})</label>
      <div class="cr-stack" style="gap:4px;margin-top:4px;">
        ${rows.map(([lbl, v1, v2, lowerBetter]) => {
          const diff = v1 - v2;
          const good = lowerBetter ? diff < 0 : diff > 0;
          const bad = lowerBetter ? diff > 0 : diff < 0;
          const cls = good ? 'pos' : bad ? 'neg' : '';
          const sign = diff > 0 ? `+${diff}` : `${diff}`;
          return `
            <div class="cr-kv" style="font-size:12px;">
              <strong>${v1} ${diff !== 0 ? `<small class="${cls}">(${sign})</small>` : ''}</strong>
              <span class="cr-meta">${lbl}</span>
              <span>${v2}</span>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function renderCompoSubTab(career, club) {
  const outfieldXi = club.roster.slice(1, 11);
  const sp = club.setPieces || { pen: null, fk: null, cor: null };
  const opts = (selectedId) => [
    `<option value="">Auto</option>`,
    ...outfieldXi.map((p) => {
      const shortN = p.n.split(' ').slice(-1)[0];
      return `<option value="${p.id}" ${selectedId === p.id ? 'selected' : ''}>#${p.num} ${esc(shortN)} (${p.pos} · OFF ${p.st?.[2] ?? p.ovr})</option>`;
    }),
  ].join('');

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:0 2px;">
      <span class="cr-meta">Glisse-dépose pour permuter · touche un <b>nom</b> pour sa fiche</span>
      <button class="cr-btn-primary xs" id="crBestXiBtn">✨ Meilleur XI</button>
    </div>

    ${renderPitchVisual(club, { editable: true, userClub: club })}

    <div class="cr-panel" style="margin-top:4px;">
      <div class="cr-kv" style="margin-bottom:4px;">
        <label class="cr-lbl" style="margin:0;">Formation (${club.adaptLeft > 0 ? `rodage ${club.adaptLeft}m` : 'maîtrisée'})</label>
        <span class="cr-badge gold">OVR XI : ${computeTeamOvr(club)}</span>
      </div>
      <div class="cr-pill-row">
        ${FORMATIONS_LIST.map((f) => `<button class="cr-pill ${club.form === f.id ? 'active' : ''}" data-form="${f.id}">${f.label}</button>`).join('')}
      </div>
      <label class="cr-lbl" style="margin-top:8px;">Stratégie</label>
      <div class="cr-pill-row">
        ${STRATEGIES_LIST.map((s, idx) => `<button class="cr-pill ${club.stratIdx === idx ? 'active' : ''}" data-strat="${idx}">${s.label}</button>`).join('')}
      </div>
      <label class="cr-lbl" style="margin-top:10px;">🎯 Tireurs attitrés</label>
      <div style="display:grid;grid-template-columns:1fr;gap:6px;margin-top:4px;">
        <div class="cr-kv"><span>Pénaltys</span><select id="crSpPen" class="cr-input" style="width:62%;padding:5px 8px;font-size:11px;">${opts(sp.pen)}</select></div>
        <div class="cr-kv"><span>Coups francs</span><select id="crSpFk" class="cr-input" style="width:62%;padding:5px 8px;font-size:11px;">${opts(sp.fk)}</select></div>
        <div class="cr-kv"><span>Corners</span><select id="crSpCor" class="cr-input" style="width:62%;padding:5px 8px;font-size:11px;">${opts(sp.cor)}</select></div>
      </div>
    </div>
  `;
}

function renderRosterSubTab(career, club) {
  return `
    <div class="cr-meta" style="padding:0 2px;">Touche un joueur pour sa fiche · ★ = focus · 🏷️ = sur liste des transferts</div>
    <div class="cr-stack">
      ${club.roster.map((p, idx) => {
        const isFocus = career.focusPlayerId === p.id;
        const con = p.con ?? 2;
        const lowCon = !p.onLoanFrom && con <= 1;
        const tm = getTraitMeta(p.trait);
        return `
          <div class="cr-prow ${idx === 10 ? 'xi-sep' : ''}" data-detail="${p.id}">
            <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
            <div class="cr-grow">
              <div class="cr-pname">
                #${p.num} ${esc(p.n)}
                ${tm ? `<span title="${esc(tm.label)}">${tm.icon}</span>` : ''}
                ${p.transferListed ? `<span class="cr-tag warn">🏷️ En vente</span>` : ''}
                ${lowCon ? `<span class="cr-tag red">${con}a</span>` : ''}
                ${p.onLoanFrom ? `<span class="cr-tag warn">Prêt</span>` : ''}
              </div>
              <div class="cr-pmeta">
                <span>${p.age}a</span>
                <span>${fmtMoney(p.val)}</span>
                <span>${fmtMoney(p.sal)}/s</span>
                <span>Moral ${p.mor ?? 75}%</span>
              </div>
            </div>
            ${!p.onLoanFrom ? `<button class="cr-btn-ghost xs" data-tlist="${p.id}" title="Liste des transferts">${p.transferListed ? '🏷️' : '＋🏷️'}</button>` : ''}
            <button class="cr-star ${isFocus ? 'on' : ''}" data-focus="${p.id}" title="Focus entraînement">${isFocus ? '★' : '☆'}</button>
            <span class="cr-ovr-pill ${ovrClass(p.ovr)}">${p.ovr}</span>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderTrainSubTab(career, club) {
  ensureClubStaff(club);
  const trainLvl = club.infra?.training || 1;
  const trainCond = club.infraCond?.training ?? 100;
  const condCls = trainCond <= 35 ? 'neg' : trainCond <= 65 ? '' : 'pos';
  const focusP = career.focusPlayerId ? club.roster.find((x) => x.id === career.focusPlayerId) : null;
  const plan = career.trainingPlan || 'BALANCED';

  return `
    <div class="cr-panel">
      <label class="cr-lbl">Programme hebdomadaire</label>
      <div class="cr-train-grid">
        ${TRAIN_CARDS.map((t) => `
          <button type="button" class="cr-train-card ${plan === t.key ? 'active' : ''}" data-train="${t.key}">
            <strong>${t.icon} ${t.label}</strong>
            <span>${t.desc}</span>
          </button>
        `).join('')}
      </div>
    </div>

    <div class="cr-panel">
      <div class="cr-kv" style="margin-bottom:6px;">
        <label class="cr-lbl" style="margin:0;">Entraîneurs en poste</label>
        <button class="cr-btn-ghost xs" id="crGoStaffBtn">Gérer le staff →</button>
      </div>
      <div class="cr-stack">
        ${COACH_ROLES.map((r) => {
          const lvl = club.staff?.coaches?.[r.key] || 0;
          const name = club.staff?.coachNames?.[r.key] || '';
          const bonusPct = lvl > 0 ? Math.round((r.progBonus[lvl - 1] || 0) * 100) : 0;
          return `
            <div class="cr-kv">
              <span><b>${esc(r.label)}</b> ${lvl > 0 ? `· ${esc(name)}` : '<span class="cr-meta">(poste vacant)</span>'}</span>
              ${lvl > 0 ? `<span class="cr-staff-badge">N${lvl}/5 · +${bonusPct}%</span>` : `<span class="cr-badge">Libre</span>`}
            </div>
          `;
        }).join('')}
      </div>
    </div>

    <div class="cr-panel">
      <label class="cr-lbl">Centre d'entraînement & Focus</label>
      <div class="cr-kv"><span>Niveau du centre</span><strong>Niv. ${trainLvl}/5 (+${trainLvl * 12}% prog.)</strong></div>
      <div class="cr-kv"><span>État des installations</span><strong class="${condCls}">${trainCond}%</strong></div>
      <div class="cr-kv">
        <span>Joueur en focus (×2,2)</span>
        ${focusP
          ? `<span class="cr-actions-inline"><strong>${esc(focusP.n)}</strong><button class="cr-btn-ghost xs" data-focus="${focusP.id}">Retirer</button></span>`
          : `<span class="cr-meta">Aucun (clique ☆ dans Effectif)</span>`}
      </div>
    </div>
  `;
}

function renderContractsSubTab(club) {
  const sorted = [...club.roster].sort((a, b) => (a.con ?? 0) - (b.con ?? 0) || (b.ovr - a.ovr));
  return `
    <div class="cr-meta" style="padding:0 2px;">Triés par durée de contrat restante · touche un joueur pour prolonger ou résilier.</div>
    <div class="cr-stack">
      ${sorted.map((p) => {
        const con = p.con ?? 0;
        const low = !p.onLoanFrom && con <= 1;
        return `
          <div class="cr-card" style="cursor:pointer;" data-detail="${p.id}">
            <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
            <div class="cr-grow">
              <strong>#${p.num} ${esc(p.n)} <span class="cr-ovr-pill ${ovrClass(p.ovr)}">${p.ovr}</span></strong>
              <span class="cr-meta">${fmtMoney(p.sal)}/sem · ${p.onLoanFrom ? 'En prêt' : `${con} an${con > 1 ? 's' : ''} restant${con > 1 ? 's' : ''}`}</span>
            </div>
            ${low ? `<span class="cr-badge loss">À prolonger</span>` : `<span class="cr-badge">${con}a</span>`}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderSquadTab(career, club, ui) {
  const sub = ui.squadSubTab || 'COMPO';
  let inner = '';
  if (sub === 'COMPO') inner = renderCompoSubTab(career, club);
  else if (sub === 'ROSTER') inner = renderRosterSubTab(career, club);
  else if (sub === 'TRAIN') inner = renderTrainSubTab(career, club);
  else inner = renderContractsSubTab(club);

  return `
    <div class="cr-seg">
      <button class="${sub === 'COMPO' ? 'active' : ''}" data-sqsub="COMPO">Compo</button>
      <button class="${sub === 'ROSTER' ? 'active' : ''}" data-sqsub="ROSTER">Effectif</button>
      <button class="${sub === 'TRAIN' ? 'active' : ''}" data-sqsub="TRAIN">Entraîn.</button>
      <button class="${sub === 'CONTRACTS' ? 'active' : ''}" data-sqsub="CONTRACTS">Contrats</button>
    </div>
    ${inner}
  `;
}

export function renderPlayerModal(career, userClub, ui) {
  if (!ui.detailPlayerId) return '';
  const found = findPlayerAnywhere(career, userClub, ui.detailPlayerId);
  if (!found) { ui.detailPlayerId = null; return ''; }

  const { player: p, club: ownerClub, isMine, isFree } = found;
  const st = Array.isArray(p.st) ? p.st : [60, 60, 60, 60, 60];
  const stMax = Array.isArray(p.stMax) && p.stMax.length >= 5
    ? p.stMax
    : generatePlayerStatCaps(p.pos || 'MC', st, p.ovr, p.pot);
  const gs = Array.isArray(p.gs) ? p.gs : [0, 0, 0, 0, 0, 0, 0];
  const isGk = p.pos === 'GK';
  const revealed = isMine || p.known || (p.sc || 0) >= 100;
  const ovrTxt = revealed ? `${p.ovr}` : getScoutedOvrDisplay(p, userClub);
  const traitMeta = revealed ? getTraitMeta(p.trait) : null;
  const statRows = isGk
    ? [['Gardien', st[4], stMax[4]], ['Offensif', st[2], stMax[2]], ['Force', st[1], stMax[1]], ['Vitesse', st[0], stMax[0]], ['Défense', st[3], stMax[3]]]
    : [['Vitesse', st[0], stMax[0]], ['Force', st[1], stMax[1]], ['Offensif', st[2], stMax[2]], ['Défense', st[3], stMax[3]]];
  const con = p.con ?? 2;
  const mor = p.mor ?? 75;
  const fit = p.fit ?? 100;
  const open = isTransferWindowOpen(career);
  const compMate = (!isMine && revealed) ? findBestComparisonMate(userClub, p) : null;

  let footerHtml = '';
  if (isMine) {
    const isFocus = career.focusPlayerId === p.id;
    const baseRenewCost = getRenewalCost(p);
    const canRenew = !p.onLoanFrom && con < 5;
    const maxAddYears = Math.max(0, 5 - con);
    const releaseComp = getReleaseCompensation(p);
    const confirmingRelease = ui.confirmReleaseId === p.id;

    footerHtml = `
      ${p.onLoanFrom && p.loanOption ? `
        <button class="cr-btn-gold full" id="crExerciseOptBtn">Lever l'option d'achat (${fmtMoney(p.loanOption)})</button>
      ` : ''}
      ${canRenew ? `
        <div class="cr-panel" style="margin:6px 0;">
          <label class="cr-lbl">Prolonger le contrat (actuel : ${con} an${con > 1 ? 's' : ''})</label>
          <div class="cr-pill-row">
            ${[1, 2, 3].filter((y) => y <= maxAddYears).map((y) => `
              <button class="cr-btn-primary xs" data-renew-yrs="${y}">+${y} an${y > 1 ? 's' : ''} (${fmtMoney(Math.round(baseRenewCost * (y / 2)))})</button>
            `).join('')}
          </div>
        </div>
      ` : ''}
      <div class="cr-row-2">
        <button class="cr-btn-ghost" id="crDetailFocusBtn">${isFocus ? '★ Retirer focus' : '☆ Focus entr.'}</button>
        ${!p.onLoanFrom ? `<button class="cr-btn-ghost" id="crDetailTlistBtn">${p.transferListed ? '🏷️ Retirer vente' : '🏷️ Mettre en vente'}</button>` : `<span class="cr-badge">En prêt</span>`}
      </div>
      ${!p.onLoanFrom && open ? `
        <button class="cr-btn-ghost full sm" id="crLoanOutBtn" style="margin-top:6px;">Envoyer en prêt cette saison</button>
      ` : ''}
      ${!p.onLoanFrom ? (confirmingRelease ? `
        <div class="cr-danger-box" style="margin-top:6px;">
          <div class="cr-meta">Résilier <b>${esc(p.n)}</b> ? Indemnité : <b class="neg">${fmtMoney(releaseComp)}</b>.</div>
          <div class="cr-row-2">
            <button class="cr-btn-ghost sm" id="crReleaseCancel">Annuler</button>
            <button class="cr-btn-danger sm" id="crReleaseConfirm">Confirmer</button>
          </div>
        </div>
      ` : `<button class="cr-btn-danger full sm" id="crReleaseAsk" style="margin-top:6px;">Résilier le contrat (${fmtMoney(releaseComp)})</button>`) : ''}
    `;
  } else {
    const scoutsLeft = getScoutsRemaining(career);
    const buyPrice = Math.round(((p.val || 0) * 1.1) / 10000) * 10000;
    const loanFee = getBaseLoanFee(p);
    const loanElig = (!isFree && ownerClub) ? getLoanEligibility(career, p, ownerClub) : { ok: false };
    const btns = [];
    if (!revealed) btns.push(`<button class="cr-btn-ghost" data-mscout="${p.id}" ${scoutsLeft <= 0 ? 'disabled' : ''}>👁️ Observer (${scoutsLeft})</button>`);
    if (isFree) btns.push(`<button class="cr-btn-primary" data-msign="${p.id}">Signer (gratuit)</button>`);
    else if (open && ownerClub) {
      btns.push(`<button class="cr-btn-primary" data-mbuy="${p.id}" data-from="${ownerClub.id}">Acheter (${fmtMoney(buyPrice)})</button>`);
      if (loanElig.ok) btns.push(`<button class="cr-btn-ghost" data-mloan-open="${p.id}" data-from="${ownerClub.id}">Prêt (~${fmtMoney(loanFee)})</button>`);
    }
    footerHtml = `
      ${compMate ? `<button class="cr-btn-ghost full sm" id="crToggleCompareBtn" style="margin-bottom:6px;">${ui.compareMode ? '▲ Masquer la comparaison' : `⚖️ Comparer avec ${esc(compMate.n)} (${compMate.pos} ${compMate.ovr})`}</button>` : ''}
      ${btns.length ? `<div class="${btns.length === 2 ? 'cr-row-2' : 'cr-stack'}">${btns.join('')}</div>` : ''}
    `;
  }

  const subLine = isMine
    ? `${p.age} ans · ${p.onLoanFrom ? 'En prêt' : `Contrat ${con} an${con > 1 ? 's' : ''}`}`
    : `${p.age} ans · ${isFree ? 'Sans club' : esc(ownerClub?.name || '—')}${revealed ? '' : ' · Non observé'}`;

  return `
    <div class="cr-modal-bg top" id="crModalBackdrop">
      <div class="cr-modal">
        <div class="cr-head" style="padding-bottom:8px;">
          <div class="cr-head-brand">
            <span class="cr-pos ${posGroup(p.pos)}">${p.pos}</span>
            <div>
              <h2 style="font-size:16px;">#${p.num} ${esc(p.n)}</h2>
              <div class="cr-head-sub">${subLine}</div>
            </div>
          </div>
          <span class="cr-ovr-pill ${revealed ? ovrClass(p.ovr) : 'fog'}" style="font-size:14px;padding:4px 9px;">${ovrTxt}</span>
        </div>

        ${ui.detailNotice ? `<div class="cr-toast">${esc(ui.detailNotice)}</div>` : ''}
        ${ui.compareMode && compMate ? renderCompareBox(p, compMate) : ''}

        ${isMine ? `
          <div class="cr-kpis">
            <div class="cr-kpi"><span>Forme</span><strong>${fit}%</strong></div>
            <div class="cr-kpi"><span>Moral</span><strong class="${mor >= 75 ? 'pos' : mor <= 45 ? 'neg' : ''}">${mor}%</strong></div>
            <div class="cr-kpi"><span>Salaire</span><strong>${fmtMoney(p.sal)}/s</strong></div>
          </div>
        ` : `
          <div class="cr-kpis">
            <div class="cr-kpi"><span>Âge</span><strong>${p.age} ans</strong></div>
            <div class="cr-kpi"><span>Valeur</span><strong>${isFree ? 'Libre' : fmtMoney(p.val)}</strong></div>
            <div class="cr-kpi"><span>Salaire</span><strong>${fmtMoney(p.sal)}/s</strong></div>
          </div>
        `}

        <div class="cr-panel">
          <label class="cr-lbl">Caractéristiques & plafond max</label>
          ${revealed ? `
            <div class="cr-stat-list">
              ${statRows.map(([lbl, val, cap]) => {
                const maxV = Math.max(val || 0, cap || 0);
                const hasRoom = maxV > (val || 0);
                return `
                  <div class="cr-stat-row">
                    <span>${lbl}</span>
                    <div class="cr-stat-bar"><i class="${statTone(val)}" style="width:${Math.min(100, Math.max(5, val || 0))}%;"></i></div>
                    <b>${val ?? '—'}${hasRoom ? `<small style="opacity:0.65;font-weight:600;">→${maxV}</small>` : ''}</b>
                  </div>
                `;
              }).join('')}
            </div>
          ` : `
            <div class="cr-fog-box">🔒 Attributs détaillés masqués. Utilise un crédit d'observation pour révéler <b>${esc(p.n)}</b>.</div>
          `}
        </div>

        <div class="cr-panel">
          <label class="cr-lbl">Statistiques & infos</label>
          ${traitMeta ? `
            <div class="cr-kv"><span>Trait (${traitMeta.tierLabel})</span><strong style="color:${traitMeta.tierColor};">${traitMeta.icon} ${esc(traitMeta.label)}</strong></div>
            <div class="cr-meta" style="margin:-2px 0 6px;">${esc(traitMeta.desc)}</div>
          ` : ''}
          <div class="cr-kv"><span>Championnat</span><strong>${gs[0] || 0} m · ${gs[1] || 0} b · ${gs[2] || 0} pd</strong></div>
          ${(p.gsBy?.EURO?.[0] || 0) > 0 ? `<div class="cr-kv"><span>Coupe d'Europe</span><strong>${p.gsBy.EURO[0]} m · ${p.gsBy.EURO[1]} b · ${p.gsBy.EURO[2]} pd</strong></div>` : ''}
          ${(p.gsBy?.CUP?.[0] || 0) > 0 ? `<div class="cr-kv"><span>Coupe nat.</span><strong>${p.gsBy.CUP[0]} m · ${p.gsBy.CUP[1]} b · ${p.gsBy.CUP[2]} pd</strong></div>` : ''}
          ${(p.gsBy?.NAT?.[0] || 0) > 0 ? `<div class="cr-kv"><span>Sélection</span><strong>${p.gsBy.NAT[0]} m · ${p.gsBy.NAT[1]} b · ${p.gsBy.NAT[2]} pd</strong></div>` : ''}
          <div class="cr-kv"><span>Cartons (champ.)</span><span>🟨 ${gs[4] || 0} (${p.yc || 0}/5) · 🟥 ${gs[5] || 0}</span></div>
          ${isMine ? `<div class="cr-kv"><span>Valeur marchande</span><span>${fmtMoney(p.val)}</span></div>` : ''}
          ${p.inj > 0 ? `<div class="cr-kv"><span>Infirmerie</span><strong class="neg">🚑 ${p.inj} sem.</strong></div>` : ''}
          ${p.sus > 0 ? `<div class="cr-kv"><span>Statut</span><strong class="neg">🟥 Suspendu</strong></div>` : ''}
        </div>

        ${Array.isArray(p.hist) && p.hist.length ? `
          <div class="cr-panel">
            <label class="cr-lbl">Historique par saison</label>
            <div class="cr-note-list">
              ${p.hist.map((h) => `<div><b>S${h.s}</b> · ${esc(h.club)} (OVR ${h.ovr}) : ${h.mp}m · ${h.g}⚽ · ${h.a} PD</div>`).join('')}
            </div>
          </div>
        ` : ''}

        ${footerHtml}
        <button class="cr-btn-ghost full" id="crDetailClose" style="margin-top:6px;">Fermer</button>
      </div>
    </div>
  `;
}

export function bindSquadEvents(rootEl, ui, rerender) {
  rootEl.querySelectorAll('[data-sqsub]').forEach((b) => {
    b.onclick = () => { ui.squadSubTab = b.dataset.sqsub; rerender(); };
  });
  rootEl.querySelector('#crBestXiBtn')?.addEventListener('click', async () => {
    if (rootEl._userClub) {
      await applyBestXI(rootEl._userClub);
      rerender();
    }
  });
  rootEl.querySelector('#crGoStaffBtn')?.addEventListener('click', () => {
    ui.currentTab = 'CLUB';
    ui.clubSubTab = 'STAFF';
    rerender();
  });
  rootEl.querySelectorAll('[data-form]').forEach((b) => { b.onclick = () => { setClubTactics({ form: b.dataset.form }); rerender(); }; });
  rootEl.querySelectorAll('[data-strat]').forEach((b) => { b.onclick = () => { setClubTactics({ stratIdx: Number(b.dataset.strat) }); rerender(); }; });
  rootEl.querySelector('#crSpPen')?.addEventListener('change', (e) => { setClubSetPieceTakers({ pen: e.target.value || null }); });
  rootEl.querySelector('#crSpFk')?.addEventListener('change', (e) => { setClubSetPieceTakers({ fk: e.target.value || null }); });
  rootEl.querySelector('#crSpCor')?.addEventListener('change', (e) => { setClubSetPieceTakers({ cor: e.target.value || null }); });
  rootEl.querySelectorAll('[data-train]').forEach((b) => { b.onclick = () => { setTrainingPlan(b.dataset.train); rerender(); }; });
  rootEl.querySelectorAll('[data-focus]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); setFocusPlayer(b.dataset.focus); rerender(); }; });
  rootEl.querySelectorAll('[data-tlist]').forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const pid = b.dataset.tlist;
      const careerClub = rootEl._userClub;
      const p = careerClub?.roster?.find((x) => x.id === pid);
      if (p) {
        p.transferListed = !p.transferListed;
        await saveActiveCareer();
        rerender();
      }
    };
  });
  rootEl.querySelectorAll('[data-detail]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      ui.detailPlayerId = b.dataset.detail;
      ui.detailNotice = '';
      ui.confirmReleaseId = null;
      ui.compareMode = false;
      rerender();
    };
  });

  // Drag-and-drop tactile complet : titulaire ↔ titulaire, titulaire ↔ banc, banc ↔ banc
  rootEl.querySelectorAll('[data-swap]').forEach((el) => {
    const fromIdx = Number(el.dataset.swap);
    const isBench = fromIdx >= 11;

    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('[data-detail]')) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      const startX = e.clientX;
      const startY = e.clientY;
      let started = false;
      let holdTimer = null;
      let ghost = null;
      let lastHover = null;

      const startDrag = (cx, cy) => {
        if (started) return;
        started = true;
        clearTimeout(holdTimer);
        el.style.opacity = '0.45';
        ghost = document.createElement('div');
        ghost.textContent = el.dataset.label || 'Joueur';
        ghost.style.cssText = 'position:fixed;z-index:9999;pointer-events:none;padding:6px 10px;border-radius:8px;background:#eab308;color:#0f172a;font-size:11px;font-weight:900;box-shadow:0 8px 20px rgba(0,0,0,0.45);transform:translate(-50%,-120%);white-space:nowrap;';
        ghost.style.left = `${cx}px`;
        ghost.style.top = `${cy}px`;
        document.body.appendChild(ghost);
      };

      if (isBench) {
        holdTimer = setTimeout(() => startDrag(startX, startY), 160);
      }

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const dist = Math.hypot(dx, dy);

        if (!started) {
          if (isBench) {
            if (dy < -6 || (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx) * 0.7)) {
              startDrag(ev.clientX, ev.clientY);
            } else if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.4) {
              clearTimeout(holdTimer);
              cleanup();
              return;
            } else {
              return;
            }
          } else {
            if (dist < 6) return;
            startDrag(ev.clientX, ev.clientY);
          }
        }

        if (ev.cancelable) ev.preventDefault();
        if (ghost) {
          ghost.style.left = `${ev.clientX}px`;
          ghost.style.top = `${ev.clientY}px`;
        }
        const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-swap]');
        if (lastHover && lastHover !== hit) lastHover.classList.remove('picked');
        if (hit && hit !== el) {
          hit.classList.add('picked');
          lastHover = hit;
        } else {
          lastHover = null;
        }
      };

      const cleanup = () => {
        clearTimeout(holdTimer);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        el.style.opacity = '';
        if (lastHover) lastHover.classList.remove('picked');
        if (ghost) ghost.remove();
      };

      const onCancel = () => {
        if (started) return;
        cleanup();
      };

      const onUp = (ev) => {
        const wasDragging = started;
        cleanup();
        if (wasDragging) {
          const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-swap]');
          if (hit) {
            const toIdx = Number(hit.dataset.swap);
            if (!Number.isNaN(toIdx) && toIdx !== fromIdx) {
              rootEl._pickSwapIdx = null;
              swapSquadPlayers(fromIdx, toIdx);
              rerender();
            }
          }
          return;
        }
        // Fallback tactile/souris : appui simple sur un joueur puis sur un autre pour échanger
        if (rootEl._pickSwapIdx !== null && rootEl._pickSwapIdx !== undefined) {
          const prev = Number(rootEl._pickSwapIdx);
          rootEl._pickSwapIdx = null;
          if (!Number.isNaN(prev) && prev !== fromIdx) {
            swapSquadPlayers(prev, fromIdx);
            rerender();
            return;
          }
          rerender();
        } else {
          rootEl._pickSwapIdx = fromIdx;
          el.classList.add('picked');
        }
      };

      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    });
  });
}

export function bindPlayerModalEvents(rootEl, career, ui, rerender) {
  const backdrop = rootEl.querySelector('#crModalBackdrop');
  if (backdrop) {
    backdrop.onclick = (e) => {
      if (e.target === backdrop) { ui.detailPlayerId = null; ui.detailNotice = ''; ui.confirmReleaseId = null; ui.compareMode = false; rerender(); }
    };
  }
  rootEl.querySelector('#crDetailClose')?.addEventListener('click', () => {
    ui.detailPlayerId = null; ui.detailNotice = ''; ui.confirmReleaseId = null; ui.compareMode = false; rerender();
  });
  rootEl.querySelector('#crToggleCompareBtn')?.addEventListener('click', () => {
    ui.compareMode = !ui.compareMode;
    rerender();
  });
  rootEl.querySelector('#crDetailFocusBtn')?.addEventListener('click', () => {
    if (!ui.detailPlayerId) return;
    setFocusPlayer(ui.detailPlayerId);
    rerender();
  });
  rootEl.querySelector('#crDetailTlistBtn')?.addEventListener('click', async () => {
    const userClub = career?.clubs?.[career.userClubId];
    const p = userClub?.roster?.find((x) => x.id === ui.detailPlayerId);
    if (!p) return;
    p.transferListed = !p.transferListed;
    ui.detailNotice = p.transferListed ? `${p.n} placé sur la liste des transferts.` : `${p.n} retiré de la liste des transferts.`;
    await saveActiveCareer();
    rerender();
  });
  rootEl.querySelector('#crLoanOutBtn')?.addEventListener('click', async () => {
    if (!ui.detailPlayerId) return;
    const res = loanOutPlayer(career, ui.detailPlayerId);
    if (res.ok) {
      ui.noticeMsg = res.msg;
      ui.detailPlayerId = null;
      ui.detailNotice = '';
    } else {
      ui.detailNotice = res.msg;
    }
    await saveActiveCareer();
    rerender();
  });
  rootEl.querySelectorAll('[data-renew-yrs]').forEach((b) => {
    b.onclick = async () => {
      if (!ui.detailPlayerId) return;
      const res = await renewPlayerContract(ui.detailPlayerId, Number(b.dataset.renewYrs || 2));
      ui.detailNotice = res.msg;
      rerender();
    };
  });
  rootEl.querySelector('#crExerciseOptBtn')?.addEventListener('click', async () => {
    if (!ui.detailPlayerId) return;
    const res = exerciseLoanOption(career, ui.detailPlayerId);
    ui.detailNotice = res.msg; ui.noticeMsg = res.msg;
    await saveActiveCareer(); rerender();
  });
  rootEl.querySelector('#crReleaseAsk')?.addEventListener('click', () => { ui.confirmReleaseId = ui.detailPlayerId; rerender(); });
  rootEl.querySelector('#crReleaseCancel')?.addEventListener('click', () => { ui.confirmReleaseId = null; rerender(); });
  rootEl.querySelector('#crReleaseConfirm')?.addEventListener('click', async () => {
    if (!ui.detailPlayerId) return;
    const res = releasePlayer(career, ui.detailPlayerId);
    ui.confirmReleaseId = null;
    if (res.ok) { ui.noticeMsg = res.msg; ui.detailPlayerId = null; ui.detailNotice = ''; }
    else ui.detailNotice = res.msg;
    await saveActiveCareer(); rerender();
  });
  rootEl.querySelectorAll('[data-mscout]').forEach((b) => {
    b.onclick = async () => { ui.detailNotice = scoutPlayer(career, b.dataset.mscout).msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-mbuy]').forEach((b) => {
    b.onclick = async () => { const res = buyPlayer(career, b.dataset.mbuy, b.dataset.from); ui.detailNotice = res.msg; ui.noticeMsg = res.msg; await saveActiveCareer(); rerender(); };
  });
  rootEl.querySelectorAll('[data-mloan-open]').forEach((b) => {
    b.onclick = () => {
      ui.detailPlayerId = null; ui.detailNotice = ''; ui.inspectClubId = null; ui.compareMode = false;
      ui.currentTab = 'MARKET'; ui.marketSubTab = 'BUY';
      ui.loanNego = { playerId: b.dataset.mloanOpen, fromClubId: b.dataset.from, feeMult: 1.0, wageShare: 0.75, hasOption: false, optionMult: 1.2, counterTerms: null, notice: '' };
      rerender();
    };
  });
  rootEl.querySelectorAll('[data-msign]').forEach((b) => {
    b.onclick = async () => { const res = signFreeAgent(career, b.dataset.msign); ui.detailNotice = res.msg; ui.noticeMsg = res.msg; await saveActiveCareer(); rerender(); };
  });
}
