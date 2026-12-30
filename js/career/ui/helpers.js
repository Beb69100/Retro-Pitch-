export const TRAIN_LABELS = {
  BALANCED: 'Équilibré',
  FITNESS: 'Physique',
  ATTACK: 'Attaque',
  DEFENSE: 'Défense',
  TACTICAL: 'Tactique',
  REST: 'Repos',
};

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

export const fmtMoney = (n) => {
  const abs = Math.abs(n || 0);
  const sign = (n || 0) < 0 ? '-' : '';
  if (abs >= 1000000) return `${sign}${(abs / 1000000).toFixed(2)} M€`;
  return `${sign}${Math.round(abs / 1000)} k€`;
};

export const posGroup = (pos) => {
  if (pos === 'GK') return 'gk';
  if (['DC', 'DG', 'DD'].includes(pos)) return 'def';
  if (['MDC', 'MC', 'MOC'].includes(pos)) return 'mid';
  return 'att';
};

export const ovrClass = (ovr) => (ovr >= 80 ? 'hi' : ovr >= 70 ? 'mid' : 'lo');
export const statTone = (v) => (v >= 80 ? 'hi' : v >= 68 ? 'mid' : 'lo');

export const kitBadge = (club, lg = false) => {
  const shirt = club?.homeKit?.shirt || club?.shirt || '#1d4ed8';
  const num = club?.homeKit?.num || club?.num || '#ffffff';
  const short = esc(club?.short || 'CLB');
  return `<span class="cr-kit${lg ? ' lg' : ''}" style="background:${shirt};color:${num};">${short}</span>`;
};
