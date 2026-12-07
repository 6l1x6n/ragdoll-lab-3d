import type { DamageSnapshot, RagdollGroupName } from './ragdoll';
import type { ToolName } from './tools';
import { settings, saveSettings, getBestDrop } from './settings';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

export interface UICallbacks {
  onStart: () => void;
  onReset: () => void;
  onDrop: () => void;
  onTool: (tool: ToolName) => void;
  onMuscle: () => void;
  onSlow: () => void;
  onFollow: () => void;
  onSound: () => void;
  onPause: () => void;
  onResume: () => void;
  onQuality: (quality: 'high' | 'low') => void;
  onSettingsChange: () => void;
}

export class UI {
  private cb: UICallbacks;
  private toastTimer = 0;
  private hudTimer = 0;
  private fpsTimer = 0;
  private lastSnapshot: DamageSnapshot | null = null;
  private lastFps = 60;
  private lastBodies = 0;
  private lastBalls = 0;

  constructor(cb: UICallbacks) {
    this.cb = cb;
    this.bind();
    this.syncSettings();
  }

  private bind(): void {
    $<HTMLButtonElement>('startBtn').addEventListener('click', () => this.cb.onStart());
    $<HTMLButtonElement>('introHelpBtn').addEventListener('click', () => this.openModal('help'));
    $<HTMLButtonElement>('resetBtn').addEventListener('click', () => this.cb.onReset());
    $<HTMLButtonElement>('dropBtn').addEventListener('click', () => this.cb.onDrop());
    $<HTMLButtonElement>('muscleBtn').addEventListener('click', () => this.cb.onMuscle());
    $<HTMLButtonElement>('slowBtn').addEventListener('click', () => this.cb.onSlow());
    $<HTMLButtonElement>('followBtn').addEventListener('click', () => this.cb.onFollow());
    $<HTMLButtonElement>('soundBtn').addEventListener('click', () => this.cb.onSound());
    $<HTMLButtonElement>('helpBtn').addEventListener('click', () => this.openModal('help'));
    $<HTMLButtonElement>('settingsBtn').addEventListener('click', () => this.openModal('settings'));
    $<HTMLButtonElement>('resumeBtn').addEventListener('click', () => this.cb.onResume());
    $<HTMLButtonElement>('pauseResetBtn').addEventListener('click', () => this.cb.onReset());

    for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tool]'))) {
      btn.addEventListener('click', () => {
        const tool = btn.dataset.tool as ToolName;
        this.cb.onTool(tool);
      });
    }

    for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-close]'))) {
      btn.addEventListener('click', () => this.closeModals());
    }

    for (const screen of Array.from(document.querySelectorAll<HTMLElement>('.modal-screen'))) {
      screen.addEventListener('click', (e) => {
        if (e.target === screen) this.closeModals();
      });
    }

    $<HTMLInputElement>('setBlood').addEventListener('change', (e) => {
      settings.blood = (e.target as HTMLInputElement).checked;
      saveSettings();
      this.cb.onSettingsChange();
    });
    $<HTMLInputElement>('setSound').addEventListener('change', (e) => {
      settings.sound = (e.target as HTMLInputElement).checked;
      saveSettings();
      this.setSound(settings.sound);
      this.cb.onSettingsChange();
    });
    $<HTMLInputElement>('setFollow').addEventListener('change', (e) => {
      settings.follow = (e.target as HTMLInputElement).checked;
      saveSettings();
      this.setFollow(settings.follow);
      this.cb.onSettingsChange();
    });
    $<HTMLInputElement>('setShake').addEventListener('change', (e) => {
      settings.shake = (e.target as HTMLInputElement).checked;
      saveSettings();
      this.cb.onSettingsChange();
    });
    $<HTMLSelectElement>('setQuality').addEventListener('change', (e) => {
      settings.quality = (e.target as HTMLSelectElement).value as 'high' | 'low';
      saveSettings();
      this.cb.onQuality(settings.quality);
    });
  }

  syncSettings(): void {
    $<HTMLInputElement>('setBlood').checked = settings.blood;
    $<HTMLInputElement>('setSound').checked = settings.sound;
    $<HTMLInputElement>('setFollow').checked = settings.follow;
    $<HTMLInputElement>('setShake').checked = settings.shake;
    $<HTMLSelectElement>('setQuality').value = settings.quality;
    this.setSound(settings.sound);
    this.setFollow(settings.follow);
  }

  setLoading(progress: number, text?: string): void {
    $<HTMLElement>('loadingBar').style.width = `${Math.round(progress * 100)}%`;
    if (text) $<HTMLElement>('loadingText').textContent = text;
  }

  hideLoading(): void {
    $('loading').classList.add('hidden');
  }

  showIntro(): void {
    $('intro').classList.remove('hidden');
  }

  hideIntro(): void {
    $('intro').classList.add('hidden');
  }

  showHud(): void {
    $('hud').classList.remove('hidden');
  }

  showPause(): void {
    $('pauseModal').classList.remove('hidden');
  }

  hidePause(): void {
    $('pauseModal').classList.add('hidden');
  }

  openModal(which: 'settings' | 'help'): void {
    document.querySelectorAll('.modal-screen').forEach((el) => el.classList.add('hidden'));
    $(which === 'settings' ? 'settingsModal' : 'helpModal').classList.remove('hidden');
    if (which === 'help' && this.lastSnapshot) this.renderHelpLive(this.lastSnapshot, this.lastFps, this.lastBodies);
  }

  closeModals(): void {
    document.querySelectorAll('.modal-screen').forEach((el) => el.classList.add('hidden'));
  }

  isModalOpen(): boolean {
    return ['settingsModal', 'helpModal'].some((id) => !document.getElementById(id)?.classList.contains('hidden'));
  }

  setTool(tool: ToolName): void {
    for (const btn of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tool]'))) {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    }
  }

  setMuscle(active: boolean): void {
    $('muscleBtn').classList.toggle('active', active);
    $('muscleBtn').title = active ? 'Мышечный тонус включён (M)' : 'Мышечный тонус выключен (M)';
  }

  setSlow(on: boolean): void {
    $('slowBtn').classList.toggle('active', on);
  }

  setFollow(on: boolean): void {
    $('followBtn').classList.toggle('active', on);
    $<HTMLInputElement>('setFollow').checked = on;
  }

  setSound(on: boolean): void {
    $('soundBtn').classList.toggle('active', on);
    $<HTMLInputElement>('setSound').checked = on;
  }

  setBodies(count: number): void {
    this.lastBodies = count;
    $('bodies').textContent = String(count);
  }

  setBestDrop(value: number): void {
    $('bestDrop').textContent = value > 0 ? `${value.toFixed(0)}%` : '—';
  }

  update(snapshot: DamageSnapshot, fps: number, bodies: number, balls: number, now: number): void {
    this.lastSnapshot = snapshot;
    this.lastBodies = bodies;
    this.lastBalls = balls;

    if (now - this.hudTimer > 90) {
      this.hudTimer = now;
      $('totalDamage').textContent = String(Math.round(snapshot.total));
      $('lastForce').textContent = formatForce(snapshot.lastForce);
      $('bestDrop').textContent = getBestDrop() > 0 ? `${getBestDrop().toFixed(0)}%` : '—';
      $('stateLabel').textContent = `СОСТОЯНИЕ: ${snapshot.state}`;

      const groups = snapshot.groups;
      for (const key of Object.keys(groups) as RagdollGroupName[]) {
        const value = groups[key];
        const bar = document.getElementById(`bar-${key}`);
        const val = document.getElementById(`val-${key}`);
        const svg = document.getElementById(`svg-${key}`);
        const color = damageColor(value);
        if (bar) {
          bar.style.width = `${Math.min(100, value)}%`;
          bar.style.background = color;
        }
        if (val) {
          val.textContent = String(Math.round(value));
          val.style.color = value > 55 ? '#c53a1f' : '';
        }
        if (svg) {
          svg.style.stroke = color;
          if (key === 'head' || key === 'torso') {
            svg.style.fill = value > 8 ? color : 'transparent';
            svg.style.fillOpacity = value > 8 ? '0.16' : '0';
          }
        }
      }
      this.renderHelpLive(snapshot, fps, bodies);
    }

    if (now - this.fpsTimer > 260) {
      this.fpsTimer = now;
      this.lastFps = fps;
      $('fps').textContent = String(Math.round(fps));
    }
  }

  private renderHelpLive(snapshot: DamageSnapshot, fps: number, bodies: number): void {
    const el = document.getElementById('helpLive');
    if (el) {
      el.textContent = `${fps.toFixed(0)} FPS · ${bodies} тел · урон ${snapshot.total.toFixed(1)}% · F ${formatForce(snapshot.lastForce)}`;
    }
  }

  toast(message: string, duration = 2200): void {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.remove('show'), duration);
  }

  hitFlash(strength: number): void {
    const el = $('hitflash');
    el.style.opacity = String(Math.min(0.9, strength));
    window.setTimeout(() => {
      el.style.opacity = '0';
    }, 70);
  }

  showFatal(message: string): void {
    const fatal = $('fatal');
    const text = $('fatalText');
    text.textContent = message;
    fatal.classList.remove('hidden');
  }

  setCrosshair(visible: boolean, grabbing = false): void {
    const el = $('crosshair');
    el.classList.toggle('visible', visible);
    el.classList.toggle('grab', grabbing);
  }
}

function formatForce(force: number): string {
  if (!force || force < 1) return '—';
  if (force >= 1_000_000) return `${(force / 1_000_000).toFixed(2)} МН`;
  if (force >= 1000) return `${(force / 1000).toFixed(1)} кН`;
  return `${Math.round(force)} Н`;
}

function damageColor(value: number): string {
  const t = Math.max(0, Math.min(1, value / 100));
  // mint -> sun -> tomato
  const stops = [
    [124, 227, 187],
    [255, 194, 71],
    [255, 90, 54],
  ] as const;
  let a: readonly [number, number, number];
  let b: readonly [number, number, number];
  let local: number;
  if (t < 0.5) {
    a = stops[0];
    b = stops[1];
    local = t * 2;
  } else {
    a = stops[1];
    b = stops[2];
    local = (t - 0.5) * 2;
  }
  const r = Math.round(a[0] + (b[0] - a[0]) * local);
  const g = Math.round(a[1] + (b[1] - a[1]) * local);
  const b2 = Math.round(a[2] + (b[2] - a[2]) * local);
  return `rgb(${r},${g},${b2})`;
}
