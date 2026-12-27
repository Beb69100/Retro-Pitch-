const DISMISS_KEY = 'pitchwave_install_dismissed_v1';

export function initPWA({ bannerEl, textEl, installBtn, closeBtn }) {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  if (navigator.storage?.persist) {
    navigator.storage.persist().catch(() => {});
  }

  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  if (standalone || localStorage.getItem(DISMISS_KEY) === '1' || !bannerEl) return;

  let deferredPrompt = null;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (textEl) textEl.textContent = "Installer Pitch Wave sur l'écran d'accueil ?";
    if (installBtn) installBtn.style.display = 'inline-block';
    bannerEl.classList.add('show');
  });

  installBtn?.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    bannerEl.classList.remove('show');
    if (outcome === 'accepted') localStorage.setItem(DISMISS_KEY, '1');
  });

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  if (isIOS) {
    if (textEl) textEl.textContent = "Sur iPhone : Partager puis « Sur l'écran d'accueil ».";
    if (installBtn) installBtn.style.display = 'none';
    bannerEl.classList.add('show');
  }

  closeBtn?.addEventListener('click', () => {
    bannerEl.classList.remove('show');
    localStorage.setItem(DISMISS_KEY, '1');
  });
}
