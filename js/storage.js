const SETTINGS_KEY = 'pitchwave_settings_v1';
const SLOT_PREFIX = 'pitchwave_career_slot_';

export const defaultSettings = {
  defMode: 'PITCH',
  sound: true
};

export function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    return {
      defMode: raw?.defMode === 'TICKER' ? 'TICKER' : 'PITCH',
      sound: typeof raw?.sound === 'boolean' ? raw.sound : true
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

export function saveCareerSlot(slot, data) {
  const payload = {
    schemaVersion: 1,
    savedAt: new Date().toISOString(),
    data
  };
  localStorage.setItem(`${SLOT_PREFIX}${slot}`, JSON.stringify(payload));
}

export function loadCareerSlot(slot) {
  try {
    const parsed = JSON.parse(localStorage.getItem(`${SLOT_PREFIX}${slot}`) || 'null');
    if (!parsed || !parsed.data) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function exportCareerJson(slot) {
  const save = loadCareerSlot(slot);
  if (!save) return null;
  return JSON.stringify(save, null, 2);
}

export function importCareerJson(slot, jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object' || !parsed.data) {
    throw new Error('Sauvegarde invalide');
  }
  localStorage.setItem(`${SLOT_PREFIX}${slot}`, JSON.stringify({
    schemaVersion: 1,
    savedAt: new Date().toISOString(),
    data: parsed.data
  }));
}
