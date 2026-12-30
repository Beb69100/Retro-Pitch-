const SETTINGS_KEY = 'pitchwave_settings_v1';
const DB_NAME = 'pitchwave_db';
const DB_VERSION = 1;
const STORE_NAME = 'career_slots';

export const defaultSettings = {
  defMode: 'PITCH',
  sound: true,
  teamSize: 9,
};

export function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    const ts = Number(raw?.teamSize);
    return {
      defMode: raw?.defMode === 'TICKER' ? 'TICKER' : 'PITCH',
      sound: typeof raw?.sound === 'boolean' ? raw.sound : true,
      teamSize: [8, 9, 11].includes(ts) ? ts : 9,
    };
  } catch {
    return { ...defaultSettings };
  }
}

export function saveSettings(next) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {}
}

function openDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB non supporté'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCareerSlot(slot, data) {
  const payload = {
    schemaVersion: 2,
    savedAt: new Date().toISOString(),
    data,
  };
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(payload, `slot_${slot}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    try { localStorage.setItem(`pitchwave_career_slot_${slot}`, JSON.stringify(payload)); } catch {}
  }
}

export async function loadCareerSlot(slot) {
  try {
    const db = await openDB();
    const res = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(`slot_${slot}`);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (res && res.data) return res;
  } catch {}

  try {
    const parsed = JSON.parse(localStorage.getItem(`pitchwave_career_slot_${slot}`) || 'null');
    if (parsed && parsed.data) return parsed;
  } catch {}
  return null;
}

export async function deleteCareerSlot(slot) {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(`slot_${slot}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
  try { localStorage.removeItem(`pitchwave_career_slot_${slot}`); } catch {}
}

export async function exportCareerJson(slot) {
  const save = await loadCareerSlot(slot);
  if (!save) return null;
  return JSON.stringify(save, null, 2);
}

export async function importCareerJson(slot, jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object' || !parsed.data) {
    throw new Error('Sauvegarde invalide');
  }
  await saveCareerSlot(slot, parsed.data);
}
