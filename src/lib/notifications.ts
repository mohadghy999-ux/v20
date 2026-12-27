const MUTE_STORAGE_KEY = 'omara_notif_sound_muted_v1';
const BASE_DOCUMENT_TITLE = 'مكتب الشيخ عمارة السعدني رحمه الله';

let sharedAudioCtx: AudioContext | null = null;

export function isNotifSoundMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setNotifSoundMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export function playNotificationChime(): void {
  if (typeof window === 'undefined' || isNotifSoundMuted()) return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const notes = [
      { freq: 587.33, start: 0, dur: 0.14, gain: 0.08 }, // D5
      { freq: 880.0, start: 0.11, dur: 0.24, gain: 0.07 }, // A5
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);
      g.gain.setValueAtTime(0.0001, now + note.start);
      g.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + note.start);
      osc.stop(now + note.start + note.dur + 0.02);
    }
  } catch {
    // Audio playback may be blocked prior to user interaction
  }
}

export function updateDocumentUnreadBadge(count: number): void {
  if (typeof document === 'undefined') return;
  const safeCount = Math.max(0, Math.trunc(Number(count) || 0));
  document.title = safeCount > 0 ? `(${safeCount}) ${BASE_DOCUMENT_TITLE}` : BASE_DOCUMENT_TITLE;
}

export function updateAppIconBadge(count: number): void {
  if (typeof navigator === 'undefined') return;
  const safeCount = Math.max(0, Math.trunc(Number(count) || 0));
  const nav = navigator as Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (safeCount > 0 && typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(safeCount).catch(() => undefined);
    } else if (safeCount === 0 && typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => undefined);
    }
  } catch {
    // Badging API unsupported in this browser
  }
}

export function syncUnreadBadges(count: number): void {
  updateDocumentUnreadBadge(count);
  updateAppIconBadge(count);
}
