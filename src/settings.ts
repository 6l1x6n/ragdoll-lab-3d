export type Quality = 'high' | 'low';

export interface Settings {
  blood: boolean;
  sound: boolean;
  quality: Quality;
  follow: boolean;
  shake: boolean;
}

const KEY = 'ragdoll-lab-3d/settings/v1';

const defaults: Settings = {
  blood: true,
  sound: true,
  quality: 'high',
  follow: true,
  shake: true,
};

export const settings: Settings = load();

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...defaults };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...defaults, ...parsed };
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage can be unavailable */
  }
}

const BEST_KEY = 'ragdoll-lab-3d/best-drop/v1';

export function getBestDrop(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY) ?? '0') || 0;
  } catch {
    return 0;
  }
}

export function setBestDrop(value: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(Math.round(value)));
  } catch {
    /* ignore */
  }
}
