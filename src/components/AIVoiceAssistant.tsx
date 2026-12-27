import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  MessageCircle,
  MessageSquarePlus,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  SwitchCamera,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest, getImpersonationId, getMemoryToken } from '../lib/api';
import type { PendingWhatsappAction } from '../types';

const AI_API_BASE = (
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL || ''
).replace(/\/+$/, '');

interface ExecutedAction {
  tool: string;
  label: string;
  ok: boolean;
  summary: string;
}

interface PendingImageAttachment {
  base64: string;
  mimeType: string;
  previewDataUrl: string;
  name?: string;
}

interface QuranRecitationTrack {
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  reciterId?: string;
  reciterName?: string;
  audioUrl: string;
  startTimeMs?: number | null;
  endTimeMs?: number | null;
  ayahText: string | null;
}

type RecitationPauseMode = 'none' | 'fixed' | 'auto_ayah';

interface QuranRecitationPayload {
  reciterId?: string;
  reciterName: string;
  isMultiReciter?: boolean;
  isRandomSelection?: boolean;
  surahNumber: number;
  surahName: string;
  fromAyah: number;
  toAyah: number;
  pauseMode?: RecitationPauseMode;
  pauseSeconds?: number | null;
  tracks: QuranRecitationTrack[];
}

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  viaVoice?: boolean;
  imageDataUrl?: string | null;
  failed?: boolean;
  streaming?: boolean;
  retryPrompt?: { text: string; image?: PendingImageAttachment | null };
  actions?: ExecutedAction[];
  recitation?: QuranRecitationPayload | null;
  pendingWhatsapp?: PendingWhatsappAction | null;
  pendingWhatsappStatus?: 'pending' | 'sending' | 'sent' | 'cancelled' | 'error';
  pendingWhatsappResult?: string | null;
  audioBase64?: string | null;
  createdAt: string;
}

interface AIVoiceAssistantProps {
  isSheikh: boolean;
  isTeam: boolean;
  aiEnabled: boolean;
  userKey?: string;
  onActionsExecuted?: () => Promise<void> | void;
}

const MAX_PERSISTED_MESSAGES = 60;

function makeWelcomeMessage(isSheikh: boolean): ChatItem {
  return {
    id: 'welcome',
    role: 'assistant',
    text: isSheikh
      ? 'أهلاً بكم فضيلة الشيخ! أنا المساعد الذكي الشامل (مثل ChatGPT في جميع الأسئلة العلمية والبرمجية والعامة) والمنفذ المباشر لأوامر المنصة، مع مكتبة تضم أكثر من 125 قارئاً من العالم وإمكانية قراءة كل آية بصوت شيخ أو تلاوة عشوائية على ذوقي.'
      : 'أهلاً بك! أنا المساعد الذكي الشامل: اسألني في أي مجال كـ ChatGPT تماماً (علوم، برمجة، دراسة، ثقافة، وتفسير)، أو اطلب تلاوة أي سورة بأي قارئ في العالم، أو كل آية بصوت شيخ مختلف، أو قل لي «اقرأ لي حاجة على ذوقك»!',
    createdAt: new Date().toISOString(),
  };
}

function getChatStorageKey(userKey?: string): string {
  const safeKey = (userKey || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `omara_ai_chat_v1:${safeKey}`;
}

function loadPersistedMessages(storageKey: string, isSheikh: boolean): ChatItem[] {
  if (typeof window === 'undefined') return [makeWelcomeMessage(isSheikh)];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [makeWelcomeMessage(isSheikh)];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [makeWelcomeMessage(isSheikh)];
    const cleaned = parsed
      .filter((item): item is ChatItem => Boolean(item && typeof item.id === 'string' && (item.role === 'user' || item.role === 'assistant')))
      .map((item) => ({
        ...item,
        streaming: false,
        audioBase64: null,
      }));
    return cleaned.length > 0 ? cleaned.slice(-MAX_PERSISTED_MESSAGES) : [makeWelcomeMessage(isSheikh)];
  } catch {
    return [makeWelcomeMessage(isSheikh)];
  }
}

function savePersistedMessages(storageKey: string, items: ChatItem[]): void {
  if (typeof window === 'undefined') return;
  const serializable = items
    .filter((m) => !m.streaming)
    .slice(-MAX_PERSISTED_MESSAGES)
    .map((m) => ({
      ...m,
      streaming: false,
      audioBase64: null,
      retryPrompt: undefined,
    }));
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(serializable));
  } catch {
    // Fallback without image thumbnails if storage quota is full
    try {
      const compact = serializable.map((m) => ({ ...m, imageDataUrl: null }));
      window.localStorage.setItem(storageKey, JSON.stringify(compact));
    } catch {
      // Ignore unavailable storage
    }
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const idx = dataUrl.indexOf(',');
      resolve(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة التسجيل الصوتي.'));
    reader.readAsDataURL(blob);
  });
}

function compressImageDataUrl(dataUrl: string, name?: string): Promise<PendingImageAttachment> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('تعذر تجهيز الصورة للمعالجة.'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const compressedUrl = canvas.toDataURL('image/jpeg', 0.82);
      const commaIdx = compressedUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? compressedUrl.slice(commaIdx + 1) : compressedUrl;
      resolve({
        base64,
        mimeType: 'image/jpeg',
        previewDataUrl: compressedUrl,
        name,
      });
    };
    img.onerror = () => reject(new Error('تعذر قراءة الصورة المختارة.'));
    img.src = dataUrl;
  });
}

function readFileAsCompressedImage(file: File): Promise<PendingImageAttachment> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('يرجى اختيار ملف صورة صالح فقط.'));
      return;
    }
    const reader = new FileReader();
    reader.onloadend = async () => {
      try {
        const rawUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!rawUrl) throw new Error('تعذر قراءة الصورة.');
        const compressed = await compressImageDataUrl(rawUrl, file.name);
        resolve(compressed);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('تعذر تجهيز الصورة.'));
      }
    };
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });
}

export const AIVoiceAssistant: React.FC<AIVoiceAssistantProps> = ({
  isSheikh,
  isTeam,
  aiEnabled,
  userKey,
  onActionsExecuted,
}) => {
  const storageKey = getChatStorageKey(userKey || (isSheikh ? 'sheikh' : isTeam ? 'team' : 'student'));
  const loadedStorageKeyRef = useRef<string>(storageKey);
  const [messages, setMessages] = useState<ChatItem[]>(() =>
    loadPersistedMessages(storageKey, isSheikh)
  );
  const [prompt, setPrompt] = useState('');
  const [pendingImage, setPendingImage] = useState<PendingImageAttachment | null>(null);
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [remoteRecording, setRemoteRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  // Live Camera Modal State
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraStarting, setCameraStarting] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const pendingImageRef = useRef<PendingImageAttachment | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const cancelRecordRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<ChatItem[]>(messages);
  messagesRef.current = messages;
  const handlersRef = useRef<{
    onRemoteEvent: (detail: Record<string, unknown>) => void;
  }>({ onRemoteEvent: () => undefined });

  const emitAiSync = (detail: Record<string, unknown>) => {
    try {
      window.dispatchEvent(new CustomEvent('dar:ai-sync-out', { detail }));
    } catch {
      // Ignore event dispatch failure
    }
  };

  useEffect(() => {
    pendingImageRef.current = pendingImage;
  }, [pendingImage]);

  // Reload saved conversation if the logged-in account changes
  useEffect(() => {
    if (loadedStorageKeyRef.current !== storageKey) {
      loadedStorageKeyRef.current = storageKey;
      setMessages(loadPersistedMessages(storageKey, isSheikh));
    }
  }, [storageKey, isSheikh]);

  // Automatically persist messages per user whenever conversation updates
  useEffect(() => {
    if (loadedStorageKeyRef.current !== storageKey) return;
    if (messages.some((m) => m.streaming)) return;
    savePersistedMessages(storageKey, messages);
  }, [messages, storageKey]);

  useEffect(() => {
    const latest = messages[messages.length - 1];
    let pipLine: string | null = null;
    if (recording) {
      pipLine = '🎙️ جاري التحدث الصوتي مع المساعد الذكي...';
    } else if (remoteRecording) {
      pipLine = '🎙️ يتم التحدث الصوتي الآن من الجهاز الآخر...';
    } else if (latest && latest.id !== 'welcome' && latest.text) {
      const prefix = latest.role === 'user' ? 'سؤال: ' : 'رد المساعد: ';
      pipLine = `${prefix}${latest.text.replace(/\s+/g, ' ').trim().slice(0, 140)}`;
    }
    try {
      window.dispatchEvent(new CustomEvent('dar:pip-context', { detail: { line: pipLine } }));
    } catch {
      // Ignore
    }
  }, [messages, recording, remoteRecording]);

  useEffect(() => {
    const onRemoteAiEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<Record<string, unknown>>).detail;
      if (detail) {
        handlersRef.current.onRemoteEvent(detail);
      }
    };
    window.addEventListener('dar:ai-sync-in', onRemoteAiEvent);
    return () => {
      window.removeEventListener('dar:ai-sync-in', onRemoteAiEvent);
      try {
        window.dispatchEvent(new CustomEvent('dar:pip-context', { detail: { line: null } }));
      } catch {
        // Ignore
      }
    };
  }, []);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const stopCameraStream = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  interface DecodedClip {
    buffer: AudioBuffer;
    trimStartSec: number;
    trimEndSec: number;
  }

  const audioCtxRef = useRef<AudioContext | null>(null);
  const decodedClipCacheRef = useRef<Map<string, Promise<DecodedClip | null>>>(new Map());
  const activeWebSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const webScheduleTimerRef = useRef<number | null>(null);
  const currentWebPlayRef = useRef<{
    msgId: string;
    recitation: QuranRecitationPayload;
    trackIdx: number;
    startedAtCtxTime: number;
    baseOffsetSec: number;
    pausedOffsetSec?: number;
  } | null>(null);

  const recitationAudioRef = useRef<HTMLAudioElement | null>(null);
  const preloadedAudiosRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const preloadedMsgIdRef = useRef<string | null>(null);
  const segmentMonitorTimerRef = useRef<number | null>(null);
  const playbackTokenRef = useRef(0);
  const activeTimedRangeRef = useRef<{
    msgId: string;
    recitation: QuranRecitationPayload;
    startIdx: number;
    endIdx: number;
    endSec: number;
  } | null>(null);
  const [activeRecitation, setActiveRecitation] = useState<{
    msgId: string;
    trackIndex: number;
    isPlaying: boolean;
  } | null>(null);

  const getAudioContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    if (!audioCtxRef.current) {
      const w = window as unknown as {
        __darSharedAudioCtx?: AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      if (w.__darSharedAudioCtx) {
        audioCtxRef.current = w.__darSharedAudioCtx;
      } else {
        const Ctor = window.AudioContext || w.webkitAudioContext;
        if (!Ctor) return null;
        audioCtxRef.current = new Ctor();
        w.__darSharedAudioCtx = audioCtxRef.current;
      }
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => undefined);
    }
    return audioCtxRef.current;
  };

  const trimSilenceBounds = (buffer: AudioBuffer): DecodedClip => {
    const sr = buffer.sampleRate || 44100;
    const data = buffer.getChannelData(0);
    const len = data.length;
    const threshold = 0.008; // ~ -42dB silence threshold
    let firstIdx = 0;
    let lastIdx = len - 1;

    for (let i = 0; i < len; i += 32) {
      if (Math.abs(data[i]) > threshold) {
        firstIdx = Math.max(0, i - 32);
        break;
      }
    }
    for (let i = len - 1; i >= firstIdx; i -= 32) {
      if (Math.abs(data[i]) > threshold) {
        lastIdx = Math.min(len - 1, i + 32);
        break;
      }
    }

    const trimStartSec = Math.max(0, firstIdx / sr - 0.012);
    const trimEndSec = Math.min(buffer.duration, (lastIdx + 1) / sr + 0.018);
    if (trimEndSec - trimStartSec < 0.18) {
      return { buffer, trimStartSec: 0, trimEndSec: buffer.duration };
    }
    return { buffer, trimStartSec, trimEndSec };
  };

  const canUseWebAudioForTrack = (track: QuranRecitationTrack): boolean => {
    const isTimed =
      typeof track.startTimeMs === 'number' &&
      typeof track.endTimeMs === 'number' &&
      track.endTimeMs > track.startTimeMs;
    if (isTimed) return false;
    if (track.audioUrl.includes('cdn.islamic.network')) return false;
    return true;
  };

  const fetchAndDecodeClip = (track: QuranRecitationTrack): Promise<DecodedClip | null> => {
    if (!canUseWebAudioForTrack(track)) return Promise.resolve(null);
    const cached = decodedClipCacheRef.current.get(track.audioUrl);
    if (cached) return cached;

    const ctx = getAudioContext();
    if (!ctx) return Promise.resolve(null);

    const promise = (async (): Promise<DecodedClip | null> => {
      try {
        const res = await fetch(track.audioUrl, { mode: 'cors' });
        if (!res.ok) return null;
        const ab = await res.arrayBuffer();
        const audioBuffer = await ctx.decodeAudioData(ab);
        return trimSilenceBounds(audioBuffer);
      } catch {
        return null;
      }
    })();

    if (decodedClipCacheRef.current.size >= 45) {
      const oldestKey = decodedClipCacheRef.current.keys().next().value;
      if (oldestKey) decodedClipCacheRef.current.delete(oldestKey);
    }
    decodedClipCacheRef.current.set(track.audioUrl, promise);
    return promise;
  };

  const clearSegmentMonitor = () => {
    if (segmentMonitorTimerRef.current !== null) {
      window.clearInterval(segmentMonitorTimerRef.current);
      segmentMonitorTimerRef.current = null;
    }
  };

  const clearWebScheduleTimer = () => {
    if (webScheduleTimerRef.current !== null) {
      window.clearTimeout(webScheduleTimerRef.current);
      webScheduleTimerRef.current = null;
    }
  };

  const stopAllWebSources = () => {
    clearWebScheduleTimer();
    activeWebSourcesRef.current.forEach((src) => {
      src.onended = null;
      try {
        src.stop();
      } catch {
        // ignore if already stopped
      }
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    });
    activeWebSourcesRef.current.clear();
  };

  const clearPreloadedAudios = () => {
    preloadedAudiosRef.current.forEach((el) => {
      el.onended = null;
      el.onerror = null;
      el.pause();
    });
    preloadedAudiosRef.current.clear();
    preloadedMsgIdRef.current = null;
  };

  const preloadUpcomingTracks = (msgId: string, recitation: QuranRecitationPayload, fromIdx: number) => {
    if (preloadedMsgIdRef.current !== msgId) {
      clearPreloadedAudios();
      preloadedMsgIdRef.current = msgId;
    }
    for (let offset = 1; offset <= 4; offset++) {
      const nextTrack = recitation.tracks[fromIdx + offset];
      if (!nextTrack) continue;
      if (canUseWebAudioForTrack(nextTrack)) {
        void fetchAndDecodeClip(nextTrack);
        continue;
      }
      if (nextTrack.startTimeMs != null && nextTrack.endTimeMs != null) {
        if (offset <= 2) {
          const preKey = `${nextTrack.audioUrl}#${nextTrack.startTimeMs}`;
          if (!preloadedAudiosRef.current.has(preKey)) {
            const pre = new Audio(nextTrack.audioUrl);
            pre.preload = 'auto';
            const targetSec = Math.max(0, nextTrack.startTimeMs / 1000);
            const seekOnMeta = () => {
              pre.removeEventListener('loadedmetadata', seekOnMeta);
              try {
                pre.currentTime = targetSec;
              } catch {
                // ignore
              }
            };
            pre.addEventListener('loadedmetadata', seekOnMeta);
            pre.load();
            preloadedAudiosRef.current.set(preKey, pre);
          }
        }
        continue;
      }
      if (!preloadedAudiosRef.current.has(nextTrack.audioUrl)) {
        const pre = new Audio(nextTrack.audioUrl);
        pre.preload = 'auto';
        pre.load();
        preloadedAudiosRef.current.set(nextTrack.audioUrl, pre);
      }
    }
  };

  const stopRecitationPlayback = () => {
    playbackTokenRef.current += 1;
    clearSegmentMonitor();
    stopAllWebSources();
    currentWebPlayRef.current = null;
    activeTimedRangeRef.current = null;
    if (recitationAudioRef.current) {
      recitationAudioRef.current.onended = null;
      recitationAudioRef.current.onerror = null;
      recitationAudioRef.current.pause();
      recitationAudioRef.current.currentTime = 0;
      recitationAudioRef.current = null;
    }
    clearPreloadedAudios();
    setActiveRecitation(null);
  };

  useEffect(() => {
    return () => {
      playbackTokenRef.current += 1;
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (segmentMonitorTimerRef.current !== null) {
        window.clearInterval(segmentMonitorTimerRef.current);
      }
      stopAllWebSources();
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      stopCameraStream();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (recitationAudioRef.current) {
        recitationAudioRef.current.pause();
        recitationAudioRef.current = null;
      }
      clearPreloadedAudios();
    };
  }, []);

  const stopAudioPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setPlayingId(null);
  };

  const attachContinuousTimedMonitor = (
    audio: HTMLAudioElement,
    token: number,
    msgId: string,
    recitation: QuranRecitationPayload,
    startIdx: number,
    endIdx: number,
    endSec: number
  ) => {
    clearSegmentMonitor();
    activeTimedRangeRef.current = { msgId, recitation, startIdx, endIdx, endSec };
    let lastShownIdx = startIdx;
    let finished = false;
    segmentMonitorTimerRef.current = window.setInterval(() => {
      if (playbackTokenRef.current !== token || recitationAudioRef.current !== audio || finished) {
        clearSegmentMonitor();
        return;
      }
      const curMs = audio.currentTime * 1000;
      // Dynamically update highlighted ayah as single continuous audio crosses ayah boundaries
      for (let k = startIdx; k <= endIdx; k++) {
        const tr = recitation.tracks[k];
        if (tr && typeof tr.startTimeMs === 'number' && curMs >= tr.startTimeMs - 30) {
          if (k > lastShownIdx) {
            lastShownIdx = k;
            setActiveRecitation((prev) =>
              prev && prev.msgId === msgId ? { ...prev, trackIndex: k, isPlaying: true } : prev
            );
          }
        }
      }
      if (!audio.paused && audio.currentTime >= endSec - 0.025) {
        finished = true;
        clearSegmentMonitor();
        activeTimedRangeRef.current = null;
        audio.pause();
        if (endIdx + 1 >= recitation.tracks.length) {
          setActiveRecitation({ msgId, trackIndex: 0, isPlaying: false });
        } else {
          playRecitationTrackInternal(msgId, recitation, endIdx + 1, 0, token);
        }
      }
    }, 45);
  };

  const playHtmlAudioTrack = (
    msgId: string,
    recitation: QuranRecitationPayload,
    trackIdx: number,
    token: number
  ) => {
    const track = recitation.tracks[trackIdx];
    if (!track || playbackTokenRef.current !== token) return;

    clearSegmentMonitor();
    activeTimedRangeRef.current = null;
    if (recitationAudioRef.current) {
      recitationAudioRef.current.onended = null;
      recitationAudioRef.current.onerror = null;
      recitationAudioRef.current.pause();
      recitationAudioRef.current = null;
    }

    const isTimed =
      typeof track.startTimeMs === 'number' &&
      typeof track.endTimeMs === 'number' &&
      track.endTimeMs > track.startTimeMs;

    if (isTimed) {
      // Merge consecutive ayahs sharing the SAME audioUrl into one continuous zero-gap stream
      let endIdx = trackIdx;
      while (
        endIdx + 1 < recitation.tracks.length &&
        recitation.tracks[endIdx + 1].audioUrl === track.audioUrl &&
        typeof recitation.tracks[endIdx + 1].startTimeMs === 'number' &&
        typeof recitation.tracks[endIdx + 1].endTimeMs === 'number'
      ) {
        endIdx++;
      }

      const startSec = Math.max(0, (track.startTimeMs || 0) / 1000);
      const endSec = (recitation.tracks[endIdx].endTimeMs || track.endTimeMs || 0) / 1000;
      const preKey = `${track.audioUrl}#${track.startTimeMs}`;
      const preAudio = preloadedAudiosRef.current.get(preKey);
      if (preAudio) {
        preloadedAudiosRef.current.delete(preKey);
      }
      const audio = preAudio || new Audio(track.audioUrl);
      audio.preload = 'auto';
      recitationAudioRef.current = audio;
      setActiveRecitation({ msgId, trackIndex: trackIdx, isPlaying: true });
      preloadUpcomingTracks(msgId, recitation, endIdx);

      audio.onerror = () => {
        if (playbackTokenRef.current !== token) return;
        clearSegmentMonitor();
        setLocalError(
          `تعذر تحميل صوت ${track.reciterName || reciterFallbackName(recitation)} حالياً، تأكد من اتصال الإنترنت.`
        );
        setActiveRecitation((prev) => (prev ? { ...prev, isPlaying: false } : null));
      };

      const startContinuousTimed = () => {
        if (playbackTokenRef.current !== token || recitationAudioRef.current !== audio) return;
        if (Math.abs(audio.currentTime - startSec) > 0.08) {
          try {
            audio.currentTime = startSec;
          } catch {
            // ignore if seek not ready
          }
        }
        attachContinuousTimedMonitor(audio, token, msgId, recitation, trackIdx, endIdx, endSec);
        audio.play().catch(() => {
          if (playbackTokenRef.current === token) {
            setActiveRecitation({ msgId, trackIndex: trackIdx, isPlaying: false });
          }
        });
      };

      if (audio.readyState >= 1) {
        startContinuousTimed();
      } else {
        const onMeta = () => {
          audio.removeEventListener('loadedmetadata', onMeta);
          startContinuousTimed();
        };
        audio.addEventListener('loadedmetadata', onMeta);
        audio.load();
      }
      return;
    }

    const cached = preloadedAudiosRef.current.get(track.audioUrl);
    const audio = cached || new Audio(track.audioUrl);
    if (!cached) {
      audio.preload = 'auto';
      preloadedAudiosRef.current.set(track.audioUrl, audio);
    } else {
      try {
        audio.currentTime = 0;
      } catch {
        // ignore
      }
    }

    let finished = false;
    const onDone = () => {
      if (finished || playbackTokenRef.current !== token) return;
      finished = true;
      if (trackIdx + 1 >= recitation.tracks.length) {
        setActiveRecitation({ msgId, trackIndex: 0, isPlaying: false });
      } else {
        playRecitationTrackInternal(msgId, recitation, trackIdx + 1, 0, token);
      }
    };

    recitationAudioRef.current = audio;
    setActiveRecitation({ msgId, trackIndex: trackIdx, isPlaying: true });
    preloadUpcomingTracks(msgId, recitation, trackIdx);
    audio.onended = onDone;
    audio.onerror = () => {
      if (playbackTokenRef.current !== token) return;
      setLocalError(
        `تعذر تحميل صوت ${track.reciterName || reciterFallbackName(recitation)} حالياً، تأكد من اتصال الإنترنت.`
      );
      setActiveRecitation((prev) => (prev ? { ...prev, isPlaying: false } : null));
    };
    audio.play().catch(() => {
      if (playbackTokenRef.current === token) {
        setActiveRecitation({ msgId, trackIndex: trackIdx, isPlaying: false });
      }
    });
  };

  const scheduleWebAudioChain = async (
    msgId: string,
    recitation: QuranRecitationPayload,
    trackIdx: number,
    startAtCtxTime: number | null,
    offsetInTrackSec: number,
    token: number,
    preScheduledSource: AudioBufferSourceNode | null = null,
    preScheduledClip: DecodedClip | null = null
  ) => {
    if (playbackTokenRef.current !== token) return;
    const track = recitation.tracks[trackIdx];
    if (!track) {
      setActiveRecitation({ msgId, trackIndex: 0, isPlaying: false });
      return;
    }

    const ctx = getAudioContext();
    if (!ctx) {
      playHtmlAudioTrack(msgId, recitation, trackIdx, token);
      return;
    }

    const clip = preScheduledClip || (await fetchAndDecodeClip(track));
    if (playbackTokenRef.current !== token) return;

    if (!clip) {
      playHtmlAudioTrack(msgId, recitation, trackIdx, token);
      return;
    }

    const safeOffset = Math.max(0, offsetInTrackSec);
    const playOffset = clip.trimStartSec + safeOffset;
    const playDuration = Math.max(0.04, clip.trimEndSec - playOffset);
    const actualStartAt = startAtCtxTime !== null ? startAtCtxTime : ctx.currentTime + 0.015;
    const exactEndAt = actualStartAt + playDuration;

    let src = preScheduledSource;
    if (!src) {
      src = ctx.createBufferSource();
      src.buffer = clip.buffer;
      src.connect(ctx.destination);
      src.start(actualStartAt, playOffset, playDuration);
    }
    activeWebSourcesRef.current.add(src);
    src.onended = () => {
      activeWebSourcesRef.current.delete(src!);
      try {
        src!.disconnect();
      } catch {
        // ignore
      }
    };

    currentWebPlayRef.current = {
      msgId,
      recitation,
      trackIdx,
      startedAtCtxTime: actualStartAt,
      baseOffsetSec: safeOffset,
    };
    setActiveRecitation({ msgId, trackIndex: trackIdx, isPlaying: true });
    preloadUpcomingTracks(msgId, recitation, trackIdx);

    const nextIdx = trackIdx + 1;
    if (nextIdx >= recitation.tracks.length) {
      const msUntilEnd = Math.max(10, (exactEndAt - ctx.currentTime) * 1000);
      clearWebScheduleTimer();
      webScheduleTimerRef.current = window.setTimeout(() => {
        if (playbackTokenRef.current !== token) return;
        currentWebPlayRef.current = null;
        setActiveRecitation({ msgId, trackIndex: 0, isPlaying: false });
      }, msUntilEnd);
      return;
    }

    const nextTrack = recitation.tracks[nextIdx];
    const nextClipPromise = fetchAndDecodeClip(nextTrack);

    void nextClipPromise.then((nextClip) => {
      if (playbackTokenRef.current !== token) return;
      const nowCtx = ctx.currentTime;

      if (nextClip && exactEndAt > nowCtx + 0.01) {
        // Sample-accurate zero-gap scheduling directly on AudioContext clock!
        const nextDur = Math.max(0.04, nextClip.trimEndSec - nextClip.trimStartSec);
        const nextSrc = ctx.createBufferSource();
        nextSrc.buffer = nextClip.buffer;
        nextSrc.connect(ctx.destination);
        nextSrc.start(exactEndAt, nextClip.trimStartSec, nextDur);
        activeWebSourcesRef.current.add(nextSrc);

        const msUntilNext = Math.max(0, (exactEndAt - nowCtx) * 1000);
        clearWebScheduleTimer();
        webScheduleTimerRef.current = window.setTimeout(() => {
          void scheduleWebAudioChain(msgId, recitation, nextIdx, exactEndAt, 0, token, nextSrc, nextClip);
        }, msUntilNext);
      } else {
        const msUntilEnd = Math.max(0, (exactEndAt - nowCtx) * 1000);
        clearWebScheduleTimer();
        webScheduleTimerRef.current = window.setTimeout(() => {
          if (playbackTokenRef.current !== token) return;
          currentWebPlayRef.current = null;
          playRecitationTrackInternal(msgId, recitation, nextIdx, 0, token);
        }, msUntilEnd);
      }
    });
  };

  const playRecitationTrackInternal = (
    msgId: string,
    recitation: QuranRecitationPayload,
    trackIdx: number,
    offsetSec: number,
    existingToken?: number
  ) => {
    const track = recitation.tracks[trackIdx];
    if (!track) {
      stopRecitationPlayback();
      return;
    }
    const token = existingToken ?? ++playbackTokenRef.current;
    if (existingToken === undefined) {
      stopAudioPlayback();
      clearSegmentMonitor();
      stopAllWebSources();
      currentWebPlayRef.current = null;
      activeTimedRangeRef.current = null;
      if (recitationAudioRef.current) {
        recitationAudioRef.current.onended = null;
        recitationAudioRef.current.onerror = null;
        recitationAudioRef.current.pause();
        recitationAudioRef.current = null;
      }
    }
    if (preloadedMsgIdRef.current !== msgId) {
      clearPreloadedAudios();
      preloadedMsgIdRef.current = msgId;
    }

    if (canUseWebAudioForTrack(track) && getAudioContext()) {
      void scheduleWebAudioChain(msgId, recitation, trackIdx, null, offsetSec, token);
    } else {
      playHtmlAudioTrack(msgId, recitation, trackIdx, token);
    }
  };

  const playRecitationTrack = (
    msgId: string,
    recitation: QuranRecitationPayload,
    trackIdx = 0,
    fromRemote = false
  ) => {
    if (!fromRemote) {
      emitAiSync({ type: 'recitation_ctrl', action: 'play_track', msgId, trackIndex: trackIdx });
    }
    playRecitationTrackInternal(msgId, recitation, trackIdx, 0);
  };

  function reciterFallbackName(rec: QuranRecitationPayload): string {
    return rec.reciterName || 'القارئ';
  }

  const toggleRecitationPlay = (
    msgId: string,
    recitation: QuranRecitationPayload,
    fromRemote = false
  ) => {
    if (!fromRemote) {
      emitAiSync({ type: 'recitation_ctrl', action: 'toggle', msgId, trackIndex: activeRecitation?.trackIndex || 0 });
    }
    // Handle pause/resume for Web Audio API gapless playback
    if (
      activeRecitation?.msgId === msgId &&
      currentWebPlayRef.current &&
      currentWebPlayRef.current.msgId === msgId
    ) {
      const ctx = getAudioContext();
      if (activeRecitation.isPlaying) {
        const cur = currentWebPlayRef.current;
        const elapsed = ctx ? Math.max(0, ctx.currentTime - cur.startedAtCtxTime) : 0;
        const pausedAt = cur.baseOffsetSec + elapsed;
        playbackTokenRef.current += 1;
        stopAllWebSources();
        currentWebPlayRef.current = { ...cur, pausedOffsetSec: pausedAt };
        setActiveRecitation({ msgId, trackIndex: cur.trackIdx, isPlaying: false });
      } else {
        stopAudioPlayback();
        const cur = currentWebPlayRef.current;
        const resumeOffset = cur.pausedOffsetSec ?? 0;
        currentWebPlayRef.current = null;
        playRecitationTrackInternal(msgId, recitation, cur.trackIdx, resumeOffset);
      }
      return;
    }

    // Handle pause/resume for HTML5 <audio> fallback/MP3Quran playback
    if (activeRecitation?.msgId === msgId && recitationAudioRef.current) {
      const audio = recitationAudioRef.current;
      if (activeRecitation.isPlaying) {
        clearSegmentMonitor();
        audio.pause();
        setActiveRecitation({ ...activeRecitation, isPlaying: false });
      } else {
        stopAudioPlayback();
        const timed = activeTimedRangeRef.current;
        if (timed && timed.msgId === msgId) {
          const tok = playbackTokenRef.current;
          attachContinuousTimedMonitor(
            audio,
            tok,
            msgId,
            recitation,
            timed.startIdx,
            timed.endIdx,
            timed.endSec
          );
        }
        audio.play().then(
          () => setActiveRecitation({ ...activeRecitation, isPlaying: true }),
          () => playRecitationTrack(msgId, recitation, activeRecitation.trackIndex, fromRemote)
        );
      }
      return;
    }
    playRecitationTrack(msgId, recitation, 0, true);
  };

  const playBase64Wav = (msgId: string, base64: string) => {
    stopRecitationPlayback();
    stopAudioPlayback();
    try {
      const audio = new Audio(`data:audio/wav;base64,${base64}`);
      audioRef.current = audio;
      setPlayingId(msgId);
      audio.onended = () => setPlayingId(null);
      audio.onerror = () => setPlayingId(null);
      audio.play().catch(async () => {
        // WebAudio fallback using already unlocked AudioContext (works reliably after LiveSync toggle)
        try {
          const ctx = getAudioContext();
          if (!ctx) {
            setPlayingId(null);
            return;
          }
          const bin = atob(base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
          const src = ctx.createBufferSource();
          src.buffer = decoded;
          src.connect(ctx.destination);
          activeWebSourcesRef.current.add(src);
          src.onended = () => {
            activeWebSourcesRef.current.delete(src);
            setPlayingId((prev) => (prev === msgId ? null : prev));
          };
          src.start(0);
        } catch {
          setPlayingId(null);
        }
      });
    } catch {
      setPlayingId(null);
    }
  };

  const handlePlayOrFetchTts = async (
    item: ChatItem,
    silentOnFailure = false,
    fromRemote = false
  ) => {
    if (playingId === item.id) {
      stopAudioPlayback();
      if (!fromRemote) {
        emitAiSync({ type: 'tts_toggle', msgId: item.id, stopOnly: true });
      }
      return;
    }
    if (!fromRemote && !silentOnFailure) {
      emitAiSync({
        type: 'tts_toggle',
        msgId: item.id,
        text: item.text.slice(0, 1800),
        stopOnly: false,
      });
    }
    if (item.audioBase64) {
      playBase64Wav(item.id, item.audioBase64);
      return;
    }
    try {
      const res = await apiRequest<{ audioBase64: string }>('/api/ai/tts', {
        method: 'POST',
        timeoutMs: silentOnFailure ? 20_000 : 30_000,
        body: JSON.stringify({ text: item.text, fast: silentOnFailure }),
      });
      if (res.audioBase64) {
        setMessages((prev) =>
          prev.map((m) => (m.id === item.id ? { ...m, audioBase64: res.audioBase64 } : m))
        );
        playBase64Wav(item.id, res.audioBase64);
      }
    } catch (err) {
      if (!silentOnFailure) {
        setLocalError(err instanceof Error ? err.message : 'تعذر تشغيل الصوت.');
      }
    }
  };

  const isDisabledForUser = !aiEnabled && !isSheikh;

  const buildHistoryPayload = () => {
    const valid = messages.filter((m) => m.id !== 'welcome' && !m.failed && m.text.trim().length > 0);
    const alternating: Array<{ role: 'user' | 'assistant'; text: string }> = [];
    for (const item of valid.slice(-8)) {
      if (alternating.length === 0 && item.role !== 'user') continue;
      const last = alternating[alternating.length - 1];
      if (last && last.role === item.role) {
        last.text = `${last.text}\n${item.text.trim()}`;
      } else {
        alternating.push({ role: item.role, text: item.text.trim() });
      }
    }
    return alternating;
  };

  const handleClearChat = (fromRemote = false) => {
    stopAudioPlayback();
    stopRecitationPlayback();
    setLocalError(null);
    setPendingImage(null);
    const fresh = [makeWelcomeMessage(isSheikh)];
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage failure
    }
    setMessages(fresh);
    if (!fromRemote) {
      emitAiSync({ type: 'clear_chat' });
    }
  };

  const handleImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLocalError(null);
    try {
      const attached = await readFileAsCompressedImage(file);
      setPendingImage(attached);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر إرفاق الصورة.');
    }
  };

  const startLiveCamera = async (facing: 'environment' | 'user' = cameraFacingMode) => {
    if (isDisabledForUser || sending) return;
    setLocalError(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      nativeCameraInputRef.current?.click();
      return;
    }

    stopCameraStream();
    setCameraOpen(true);
    setCameraStarting(true);

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch {
      stopCameraStream();
      setCameraOpen(false);
      // Fallback to native file/camera chooser when direct webcam access is blocked or unavailable
      nativeCameraInputRef.current?.click();
    } finally {
      setCameraStarting(false);
    }
  };

  const handleCaptureCameraFrame = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setLocalError('الكاميرا ليست جاهزة بعد، انتظر لحظة ثم حاول مجدداً.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const rawDataUrl = canvas.toDataURL('image/jpeg', 0.9);
    try {
      const compressed = await compressImageDataUrl(rawDataUrl, 'camera_capture.jpg');
      setPendingImage(compressed);
      stopCameraStream();
      setCameraOpen(false);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'تعذر التقاط الصورة.');
    }
  };

  const handleCloseCamera = () => {
    stopCameraStream();
    setCameraOpen(false);
  };

  const sendTextPrompt = async (
    textToSend: string,
    overrideImage?: PendingImageAttachment | null,
    retryUserMsgId?: string
  ) => {
    const clean = textToSend.trim();
    const attached = overrideImage !== undefined ? overrideImage : pendingImage;
    if ((!clean && !attached) || sending || isDisabledForUser) return;

    const displayText = clean || 'اقرأ هذه الصورة وساعدني فيما فيها.';
    setLocalError(null);
    const historySnapshot = buildHistoryPayload();
    const userMsgId = retryUserMsgId || `u_${Date.now()}`;
    const assistantMsgId = `a_${Date.now() + 1}`;

    const compactSyncRecitation = (
      rec?: QuranRecitationPayload | null
    ): QuranRecitationPayload | null => {
      if (!rec || !rec.tracks?.length) return null;
      const trimmed: QuranRecitationPayload = {
        ...rec,
        tracks: rec.tracks.slice(0, 8),
      };
      try {
        if (JSON.stringify(trimmed).length > 3500) {
          return { ...trimmed, tracks: trimmed.tracks.slice(0, 3) };
        }
      } catch {
        return null;
      }
      return trimmed;
    };

    if (retryUserMsgId) {
      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === retryUserMsgId ? { ...m, failed: false, retryPrompt: undefined } : m
        ),
        {
          id: assistantMsgId,
          role: 'assistant',
          text: '',
          streaming: true,
          createdAt: new Date().toISOString(),
        },
      ]);
    } else {
      const userMsg: ChatItem = {
        id: userMsgId,
        role: 'user',
        text: displayText,
        imageDataUrl: attached?.previewDataUrl || null,
        createdAt: new Date().toISOString(),
      };
      const placeholderAssistant: ChatItem = {
        id: assistantMsgId,
        role: 'assistant',
        text: '',
        streaming: true,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg, placeholderAssistant]);
      setPrompt('');
      setPendingImage(null);
      emitAiSync({
        type: 'chat_start',
        userMsg: {
          id: userMsg.id,
          role: 'user',
          text: userMsg.text.slice(0, 800),
          createdAt: userMsg.createdAt,
        },
        assistantMsgId,
      });
    }

    setSending(true);

    interface AskResponsePayload {
      reply: string;
      actionsExecuted?: ExecutedAction[];
      recitation?: QuranRecitationPayload | null;
      pendingWhatsapp?: PendingWhatsappAction | null;
      audioBase64?: string | null;
    }

    const requestBodyJson = JSON.stringify({
      prompt: clean,
      imageBase64: attached?.base64 || undefined,
      imageMimeType: attached?.mimeType || undefined,
      history: historySnapshot,
      speakReply: autoSpeak,
    });

    const finalizeAssistantMessage = (res: AskResponsePayload) => {
      const finalReply = (res.reply || '').trim();
      const completedMsg: ChatItem = {
        id: assistantMsgId,
        role: 'assistant',
        text: finalReply,
        streaming: false,
        actions: res.actionsExecuted || [],
        recitation: res.recitation || null,
        pendingWhatsapp: res.pendingWhatsapp || null,
        pendingWhatsappStatus: res.pendingWhatsapp ? 'pending' : undefined,
        audioBase64: res.audioBase64 || null,
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) =>
        prev.map((m) => (m.id === assistantMsgId ? completedMsg : m))
      );

      const autoPlayMode: 'recitation' | 'tts' | 'none' =
        res.recitation && res.recitation.tracks.length > 0
          ? 'recitation'
          : autoSpeak && finalReply
          ? 'tts'
          : 'none';

      emitAiSync({
        type: 'chat_commit',
        userMsg: {
          id: userMsgId,
          role: 'user',
          text: displayText.slice(0, 800),
          createdAt: new Date().toISOString(),
        },
        assistantMsg: {
          id: completedMsg.id,
          role: 'assistant',
          text: finalReply.slice(0, 2200),
          streaming: false,
          actions: (res.actionsExecuted || []).slice(0, 4),
          recitation: compactSyncRecitation(res.recitation),
          createdAt: completedMsg.createdAt,
        },
        autoPlay: autoPlayMode,
      });

      if (res.recitation && res.recitation.tracks.length > 0) {
        playRecitationTrack(assistantMsgId, res.recitation, 0, true);
      } else if (autoSpeak && finalReply) {
        if (res.audioBase64) {
          playBase64Wav(assistantMsgId, res.audioBase64);
        } else {
          void handlePlayOrFetchTts(completedMsg, true, true);
        }
      }
      if ((res.actionsExecuted || []).some((a) => a.ok) && onActionsExecuted) {
        void Promise.resolve(onActionsExecuted()).catch(() => undefined);
      }
    };

    let streamedText = '';
    try {
      let finalPayload: AskResponsePayload | null = null;
      let streamNonRetryableError: Error | null = null;

      try {
        const headers = new Headers({
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          'X-Requested-With': 'fetch',
        });
        const tok = getMemoryToken();
        if (tok) headers.set('Authorization', `Bearer ${tok}`);
        const imp = getImpersonationId();
        if (imp) headers.set('X-Impersonate-Session', String(imp));

        const streamAbort = new AbortController();
        const streamTimeout = window.setTimeout(() => streamAbort.abort(), 65_000);

        let streamRes: Response;
        try {
          streamRes = await fetch(`${AI_API_BASE}/api/ai/ask-stream`, {
            method: 'POST',
            cache: 'no-store',
            credentials: 'include',
            headers,
            signal: streamAbort.signal,
            body: requestBodyJson,
          });
        } finally {
          window.clearTimeout(streamTimeout);
        }

        if (!streamRes.ok) {
          const errJson = (await streamRes.json().catch(() => ({}))) as { error?: string };
          const errMsg = errJson?.error || `تعذر الاتصال بالمساعد (${streamRes.status}).`;
          if (streamRes.status >= 400 && streamRes.status < 500) {
            streamNonRetryableError = new Error(errMsg);
          }
          throw new Error(errMsg);
        }

        const ctype = streamRes.headers.get('content-type') || '';
        if (ctype.includes('application/json')) {
          finalPayload = (await streamRes.json()) as AskResponsePayload;
        } else if (streamRes.body) {
          const reader = streamRes.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let lineBuffer = '';

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            lineBuffer += decoder.decode(value, { stream: true });
            const lines = lineBuffer.split(/\r?\n/);
            lineBuffer = lines.pop() ?? '';

            for (const rawLine of lines) {
              const trimmedLine = rawLine.trim();
              if (!trimmedLine.startsWith('data:')) continue;
              const jsonPart = trimmedLine.slice(5).trim();
              if (!jsonPart) continue;
              let evt: {
                type?: string;
                text?: string;
                reply?: string;
                actionsExecuted?: ExecutedAction[];
                recitation?: QuranRecitationPayload | null;
                pendingWhatsapp?: PendingWhatsappAction | null;
                audioBase64?: string | null;
                error?: string;
              };
              try {
                evt = JSON.parse(jsonPart);
              } catch {
                continue;
              }
              if (evt.type === 'chunk' && typeof evt.text === 'string' && evt.text.length > 0) {
                streamedText += evt.text;
                const liveText = streamedText;
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantMsgId ? { ...m, text: liveText } : m))
                );
              } else if (evt.type === 'done') {
                finalPayload = {
                  reply: evt.reply || streamedText,
                  actionsExecuted: evt.actionsExecuted || [],
                  recitation: evt.recitation || null,
                  pendingWhatsapp: evt.pendingWhatsapp || null,
                  audioBase64: evt.audioBase64 || null,
                };
              } else if (evt.type === 'error') {
                throw new Error(evt.error || 'تعذر الحصول على رد من المساعد الذكي.');
              }
            }
          }
        }
      } catch (streamErr) {
        if (streamNonRetryableError) {
          throw streamNonRetryableError;
        }
        // If partial streamed text is already substantial, recover gracefully; otherwise fallback to standard /api/ai/ask
        if (!finalPayload && streamedText.trim().length > 20) {
          finalPayload = { reply: streamedText.trim(), actionsExecuted: [], recitation: null };
        } else if (!finalPayload) {
          finalPayload = await apiRequest<AskResponsePayload>('/api/ai/ask', {
            method: 'POST',
            timeoutMs: 65_000,
            body: requestBodyJson,
          });
        }
        if (!finalPayload) {
          throw streamErr;
        }
      }

      if (!finalPayload || (!finalPayload.reply?.trim() && !(finalPayload.actionsExecuted?.length))) {
        throw new Error('لم يتم استلام رد من المساعد الذكي. يرجى إعادة المحاولة.');
      }

      finalizeAssistantMessage(finalPayload);
    } catch (err) {
      setMessages((prev) =>
        prev
          .filter((m) => m.id !== assistantMsgId || m.text.trim().length > 0)
          .map((m) =>
            m.id === userMsgId
              ? { ...m, failed: true, retryPrompt: { text: clean, image: attached || null } }
              : m.id === assistantMsgId
              ? { ...m, streaming: false }
              : m
          )
      );
      setLocalError(err instanceof Error ? err.message : 'تعذر تنفيذ الطلب عبر المساعد الذكي.');
    } finally {
      setSending(false);
    }
  };

  const startVoiceRecording = async () => {
    if (isDisabledForUser) return;
    setLocalError(null);
    stopAudioPlayback();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setLocalError('المتصفح لا يدعم تسجيل الصوت أو لم يتم منح إذن الميكروفون.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      chunksRef.current = [];
      cancelRecordRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setRecording(false);
        setRecordSeconds(0);
        emitAiSync({ type: 'voice_recording', active: false });

        if (cancelRecordRef.current) return;

        const actualMime = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0];
        const blob = new Blob(chunksRef.current, { type: actualMime });
        if (blob.size < 400) {
          setLocalError('التسجيل الصوتي قصير جداً، حاول التحدث بوضوح.');
          return;
        }

        const attached = pendingImageRef.current;
        setPendingImage(null);
        setSending(true);
        try {
          const base64 = await blobToBase64(blob);
          const res = await apiRequest<{
            transcript: string;
            reply: string;
            actionsExecuted?: ExecutedAction[];
            recitation?: QuranRecitationPayload | null;
            pendingWhatsapp?: PendingWhatsappAction | null;
            audioBase64?: string | null;
          }>('/api/ai/voice', {
            method: 'POST',
            timeoutMs: 65_000,
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: actualMime,
              imageBase64: attached?.base64 || undefined,
              imageMimeType: attached?.mimeType || undefined,
              history: buildHistoryPayload(),
              speakReply: autoSpeak,
            }),
          });

          const userMsg: ChatItem = {
            id: `uv_${Date.now()}`,
            role: 'user',
            text: res.transcript,
            viaVoice: true,
            imageDataUrl: attached?.previewDataUrl || null,
            createdAt: new Date().toISOString(),
          };
          const assistantMsg: ChatItem = {
            id: `av_${Date.now() + 1}`,
            role: 'assistant',
            text: res.reply,
            actions: res.actionsExecuted || [],
            recitation: res.recitation || null,
            pendingWhatsapp: res.pendingWhatsapp || null,
            pendingWhatsappStatus: res.pendingWhatsapp ? 'pending' : undefined,
            audioBase64: res.audioBase64 || null,
            createdAt: new Date().toISOString(),
          };

          setMessages((prev) => [...prev, userMsg, assistantMsg]);

          const autoPlayMode: 'recitation' | 'tts' | 'none' =
            res.recitation && res.recitation.tracks.length > 0
              ? 'recitation'
              : autoSpeak && res.reply
              ? 'tts'
              : 'none';

          const syncedRecitation =
            res.recitation && res.recitation.tracks?.length
              ? { ...res.recitation, tracks: res.recitation.tracks.slice(0, 8) }
              : null;

          emitAiSync({
            type: 'chat_commit',
            userMsg: {
              id: userMsg.id,
              role: 'user',
              viaVoice: true,
              text: userMsg.text.slice(0, 800),
              createdAt: userMsg.createdAt,
            },
            assistantMsg: {
              id: assistantMsg.id,
              role: 'assistant',
              text: assistantMsg.text.slice(0, 2200),
              streaming: false,
              actions: (assistantMsg.actions || []).slice(0, 4),
              recitation:
                syncedRecitation && JSON.stringify(syncedRecitation).length <= 3500
                  ? syncedRecitation
                  : syncedRecitation
                  ? { ...syncedRecitation, tracks: syncedRecitation.tracks.slice(0, 3) }
                  : null,
              createdAt: assistantMsg.createdAt,
            },
            autoPlay: autoPlayMode,
          });

          if (res.recitation && res.recitation.tracks.length > 0) {
            playRecitationTrack(assistantMsg.id, res.recitation, 0, true);
          } else if (autoSpeak) {
            if (res.audioBase64) {
              playBase64Wav(assistantMsg.id, res.audioBase64);
            } else {
              void handlePlayOrFetchTts(assistantMsg, true, true);
            }
          }
          if ((res.actionsExecuted || []).some((a) => a.ok) && onActionsExecuted) {
            void Promise.resolve(onActionsExecuted()).catch(() => undefined);
          }
        } catch (err) {
          setLocalError(err instanceof Error ? err.message : 'تعذر معالجة الرسالة الصوتية.');
        } finally {
          setSending(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      emitAiSync({ type: 'voice_recording', active: true });
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      emitAiSync({ type: 'voice_recording', active: false });
      setLocalError('يرجى السماح بالوصول إلى الميكروفون من إعدادات المتصفح.');
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    cancelRecordRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  handlersRef.current.onRemoteEvent = (ev) => {
    const kind = String(ev.type || '');
    if (kind === 'voice_recording') {
      setRemoteRecording(Boolean(ev.active));
      return;
    }
    if (kind === 'clear_chat') {
      handleClearChat(true);
      return;
    }
    if (kind === 'auto_speak') {
      const nextVal = Boolean(ev.enabled);
      if (!nextVal) stopAudioPlayback();
      setAutoSpeak(nextVal);
      return;
    }
    if (kind === 'prompt_set') {
      setPrompt(String(ev.prompt || ''));
      return;
    }
    if (kind === 'chat_start') {
      const u = ev.userMsg as ChatItem | undefined;
      const aId = typeof ev.assistantMsgId === 'string' ? ev.assistantMsgId : `a_${Date.now()}`;
      if (!u) return;
      setPrompt('');
      setPendingImage(null);
      setMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== u.id && m.id !== aId);
        return [
          ...filtered,
          u,
          {
            id: aId,
            role: 'assistant',
            text: '',
            streaming: true,
            createdAt: new Date().toISOString(),
          },
        ];
      });
      return;
    }
    if (kind === 'chat_commit') {
      setRemoteRecording(false);
      const u = ev.userMsg as ChatItem | undefined;
      const a = ev.assistantMsg as ChatItem | undefined;
      if (!a) return;
      setMessages((prev) => {
        const next = [...prev];
        if (u && !next.some((m) => m.id === u.id)) {
          next.push(u);
        }
        const aIdx = next.findIndex((m) => m.id === a.id);
        if (aIdx >= 0) {
          next[aIdx] = a;
        } else {
          next.push(a);
        }
        return next;
      });
      const autoPlay = String(ev.autoPlay || 'none');
      if (autoPlay === 'recitation' && a.recitation && a.recitation.tracks?.length > 0) {
        playRecitationTrack(a.id, a.recitation, 0, true);
      } else if (autoPlay === 'tts' && a.text) {
        void handlePlayOrFetchTts(a, true, true);
      }
      if ((a.actions || []).some((act) => act.ok) && onActionsExecuted) {
        void Promise.resolve(onActionsExecuted()).catch(() => undefined);
      }
      return;
    }
    if (kind === 'tts_toggle') {
      const msgId = String(ev.msgId || '');
      if (ev.stopOnly) {
        stopAudioPlayback();
        return;
      }
      const existing = messagesRef.current.find((m) => m.id === msgId);
      const targetItem: ChatItem = existing || {
        id: msgId || `tts_${Date.now()}`,
        role: 'assistant',
        text: String(ev.text || ''),
        createdAt: new Date().toISOString(),
      };
      if (targetItem.text) {
        void handlePlayOrFetchTts(targetItem, true, true);
      }
      return;
    }
    if (kind === 'recitation_ctrl') {
      const msgId = String(ev.msgId || '');
      const existing = messagesRef.current.find((m) => m.id === msgId);
      if (!existing?.recitation) return;
      const trackIdx = typeof ev.trackIndex === 'number' ? ev.trackIndex : 0;
      if (ev.action === 'toggle') {
        toggleRecitationPlay(msgId, existing.recitation, true);
      } else {
        playRecitationTrack(msgId, existing.recitation, trackIdx, true);
      }
    }
  };

  const handleUpdatePendingWhatsappText = (msgId: string, nextText: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.pendingWhatsapp
          ? { ...m, pendingWhatsapp: { ...m.pendingWhatsapp, message: nextText } }
          : m
      )
    );
  };

  const handleConfirmPendingWhatsapp = async (msgId: string, action: PendingWhatsappAction) => {
    const cleanText = action.message.trim();
    if (!cleanText) return;
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, pendingWhatsappStatus: 'sending', pendingWhatsappResult: null } : m
      )
    );
    try {
      const res = await apiRequest<{ ok: boolean; summary: string }>('/api/ai/confirm-whatsapp', {
        method: 'POST',
        timeoutMs: 65_000,
        body: JSON.stringify({ ...action, message: cleanText }),
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                pendingWhatsappStatus: res.ok ? 'sent' : 'error',
                pendingWhatsappResult: res.summary || (res.ok ? 'تم الإرسال بنجاح.' : 'تعذر الإرسال.'),
              }
            : m
        )
      );
      if (res.ok && onActionsExecuted) {
        void Promise.resolve(onActionsExecuted()).catch(() => undefined);
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                pendingWhatsappStatus: 'error',
                pendingWhatsappResult: err instanceof Error ? err.message : 'تعذر إرسال رسالة الواتساب.',
              }
            : m
        )
      );
    }
  };

  const handleCancelPendingWhatsapp = (msgId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              pendingWhatsappStatus: 'cancelled',
              pendingWhatsappResult: 'تم إلغاء الإرسال دون إرسال أي رسالة.',
            }
          : m
      )
    );
  };

  const quickCommands =
    isSheikh || isTeam
      ? [
          'اعرض لي ملخص المنصة والطلاب والحضور اليوم',
          'جهز رسالة واتساب تهنئة لكل أولياء الأمور بمناسبة التفوق',
          'جهز رسالة تذكير لجروب الواتساب الرئيسي بموعد الحلقة',
          'اعرض لي التحديات والجوائز الحالية',
        ]
      : [
          'اقرأ لي حاجة على ذوقك',
          'اقرأ سورة الفاتحة كل آية بصوت شيخ مختلف',
          'اقرأ آية الكرسي بصوت إدريس أبكر',
          'اشرح لي نظرية النسبية ببساطة',
        ];

  return (
    <div className="w-full max-w-full overflow-x-hidden flex flex-col h-[calc(100dvh-11.5rem)] min-h-[420px] lg:h-auto lg:min-h-0 rounded-3xl border border-slate-100 bg-white p-3 sm:p-6 shadow-[0_10px_34px_-12px_rgba(15,23,42,0.08)] gap-2.5 sm:gap-4">
      {/* Hidden file inputs for image attach & native camera fallback */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleImageFileSelected}
        className="hidden"
      />
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleImageFileSelected}
        className="hidden"
      />

      {/* Header */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 sm:gap-3 border-b border-slate-100 pb-2.5 sm:pb-4">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E1F4FD] text-[#0096D6]">
            <Bot className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h3 className="text-sm sm:text-lg font-extrabold text-slate-900 truncate">
                المساعد الذكي {isSheikh ? '(تحت أمر الشيخ)' : ''}
              </h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] sm:text-[11px] font-bold shrink-0 ${
                  aiEnabled || isSheikh ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {aiEnabled || isSheikh ? 'جاهز' : 'معطّل'}
              </span>
            </div>
            <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
              {isSheikh
                ? 'اسألني عن أي شيء في العالم مثل ChatGPT، أو تحكم في المنصة، أو اطلب أي سورة بأي قارئ أو كل آية بشيخ.'
                : isTeam
                ? 'محادثة ذكية شاملة مثل ChatGPT مع تلاوات قرآنية بأكثر من 125 قارئاً حول العالم.'
                : 'اسألني أي سؤال عام أو علمي أو دراسي مثل ChatGPT، أو اطلب تلاوة أي سورة بأي قارئ أو «على ذوقك».'}
            </p>
          </div>
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            data-sync-self-managed="true"
            onClick={() => handleClearChat(false)}
            className="el-btn-press inline-flex items-center gap-1 sm:gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-extrabold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap min-h-[34px] cursor-pointer"
            title="بدء محادثة جديدة وحذف الرسائل السابقة"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            محادثة جديدة
          </button>
          <button
            type="button"
            data-sync-self-managed="true"
            onClick={() => {
              const next = !autoSpeak;
              if (!next) stopAudioPlayback();
              setAutoSpeak(next);
              emitAiSync({ type: 'auto_speak', enabled: next });
            }}
            className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-bold transition whitespace-nowrap min-h-[34px] cursor-pointer ${
              autoSpeak ? 'bg-sky-50 text-[#0086BA] border border-sky-200' : 'bg-slate-100 text-slate-600'
            }`}
            title={autoSpeak ? 'الرد الصوتي التلقائي: مُفعّل' : 'الرد الصوتي التلقائي: صامت'}
          >
            {autoSpeak ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            <span className="sm:hidden">{autoSpeak ? 'صوتي' : 'صامت'}</span>
            <span className="hidden sm:inline">{autoSpeak ? 'الرد الصوتي التلقائي: مُفعّل' : 'الرد الصوتي التلقائي: صامت'}</span>
          </button>
        </div>
      </div>

      {isDisabledForUser && (
        <div className="shrink-0 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900">
          المساعد الذكي معطّل حالياً من إعدادات المنصة. يمكن للشيخ المالك استخدامه دائماً أو إعادة تفعيله للطلاب والمعلمين.
        </div>
      )}

      {/* Quick Commands */}
      <div className="shrink-0 no-scrollbar flex items-center gap-1.5 overflow-x-auto sm:flex-wrap py-0.5">
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-slate-400 ml-1">
          <Sparkles className="h-3.5 w-3.5 text-[#0096D6]" />
          <span className="hidden sm:inline">أوامر سريعة:</span>
        </span>
        {quickCommands.map((cmd) => (
          <button
            key={cmd}
            type="button"
            data-sync-self-managed="true"
            disabled={isDisabledForUser}
            onClick={() => {
              setPrompt(cmd);
              emitAiSync({ type: 'prompt_set', prompt: cmd });
            }}
            className="shrink-0 whitespace-nowrap rounded-xl border border-slate-200 bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#00A8E8] hover:bg-sky-50 disabled:opacity-50 cursor-pointer"
          >
            {cmd}
          </button>
        ))}
      </div>

      {localError && (
        <div className="shrink-0 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800">
          {localError}
        </div>
      )}

      {/* Conversation Thread */}
      <div className="flex-1 min-h-0 overflow-y-auto lg:max-h-96 space-y-3 rounded-2xl border border-slate-100 bg-[#F8FAFC] p-3 sm:p-4">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === 'user' ? 'items-start' : 'items-end'}`}
          >
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 text-[15px] sm:text-sm leading-relaxed shadow-2xs break-words ${
                m.role === 'user'
                  ? m.failed
                    ? 'bg-rose-600 text-white'
                    : 'bg-[#00A8E8] text-white'
                  : 'bg-white border border-slate-200/80 text-slate-800'
              }`}
            >
              {m.viaVoice && (
                <div className="mb-1 inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold">
                  <Mic className="h-3 w-3" /> رسالة صوتية
                </div>
              )}
              {m.imageDataUrl && (
                <div className="mb-2">
                  <button
                    type="button"
                    onClick={() => setZoomedImageUrl(m.imageDataUrl || null)}
                    className="block overflow-hidden rounded-xl border border-white/30 bg-black/10 cursor-zoom-in"
                    title="اضغط لتكبير الصورة"
                  >
                    <img
                      src={m.imageDataUrl}
                      alt="صورة مرفقة"
                      className="max-h-48 max-w-full object-contain"
                    />
                  </button>
                </div>
              )}
              {m.streaming && !m.text ? (
                <div className="flex items-center gap-2 text-xs font-bold text-[#0086BA]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  جاري التفكير وتجهيز الإجابة...
                </div>
              ) : (
                <div className="whitespace-pre-wrap">
                  {m.text}
                  {m.streaming && (
                    <span className="inline-block mr-1 h-3.5 w-1.5 align-middle bg-[#00A8E8] animate-pulse rounded-xs" />
                  )}
                </div>
              )}
              {m.failed && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] font-bold text-rose-100">
                  <span>تعذر إرسال هذه الرسالة</span>
                  {m.retryPrompt && !sending && (
                    <button
                      type="button"
                      onClick={() =>
                        void sendTextPrompt(m.retryPrompt!.text, m.retryPrompt!.image ?? null, m.id)
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-white/20 px-2 py-0.5 text-[11px] font-extrabold text-white hover:bg-white/30 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      إعادة المحاولة
                    </button>
                  )}
                </div>
              )}

              {m.actions && m.actions.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2">
                  {m.actions.map((act, idx) => (
                    <span
                      key={`${m.id}_act_${idx}`}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                        act.ok
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-rose-50 text-rose-800 border border-rose-200'
                      }`}
                    >
                      {act.ok ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                      {act.label}: {act.summary}
                    </span>
                  ))}
                </div>
              )}

              {m.pendingWhatsapp && (
                <div className="mt-3 rounded-2xl border-2 border-emerald-300 bg-emerald-50/80 p-3.5 space-y-2.5 text-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-950">
                      <MessageCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>معاينة رسالة واتساب قبل الإرسال</span>
                    </div>
                    <span className="rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-emerald-800 border border-emerald-200">
                      {m.pendingWhatsapp.targetLabel} · {m.pendingWhatsapp.recipientCount}{' '}
                      {m.pendingWhatsapp.kind === 'group' ? 'جروب' : 'رقم'}
                    </span>
                  </div>
                  {m.pendingWhatsapp.sharedFamilyPhonesCount ? (
                    <div className="text-[11px] font-bold text-emerald-800">
                      تم دمج الإخوة المشتركين في {m.pendingWhatsapp.sharedFamilyPhonesCount} أسرة برسالة واحدة مخصصة.
                    </div>
                  ) : null}
                  <textarea
                    rows={5}
                    value={m.pendingWhatsapp.message}
                    disabled={
                      m.pendingWhatsappStatus === 'sending' ||
                      m.pendingWhatsappStatus === 'sent' ||
                      m.pendingWhatsappStatus === 'cancelled'
                    }
                    onChange={(e) => handleUpdatePendingWhatsappText(m.id, e.target.value)}
                    className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs sm:text-sm leading-relaxed focus:border-emerald-500 focus:outline-none disabled:opacity-75"
                  />
                  {m.pendingWhatsappStatus === 'sent' && (
                    <div className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{m.pendingWhatsappResult || 'تم إرسال الرسالة بنجاح عبر واتساب.'}</span>
                    </div>
                  )}
                  {m.pendingWhatsappStatus === 'cancelled' && (
                    <div className="rounded-xl bg-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700">
                      {m.pendingWhatsappResult || 'تم إلغاء الإرسال.'}
                    </div>
                  )}
                  {m.pendingWhatsappStatus === 'error' && (
                    <div className="rounded-xl bg-rose-100 border border-rose-200 px-3 py-2 text-xs font-bold text-rose-800">
                      {m.pendingWhatsappResult || 'تعذر الإرسال، يمكنك تعديل النص والمحاولة مرة أخرى.'}
                    </div>
                  )}
                  {(m.pendingWhatsappStatus === 'pending' ||
                    m.pendingWhatsappStatus === 'error' ||
                    m.pendingWhatsappStatus === 'sending') && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={m.pendingWhatsappStatus === 'sending' || !m.pendingWhatsapp.message.trim()}
                        onClick={() => void handleConfirmPendingWhatsapp(m.id, m.pendingWhatsapp!)}
                        className="el-btn-press inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                      >
                        {m.pendingWhatsappStatus === 'sending' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        {m.pendingWhatsappStatus === 'sending' ? 'جاري الإرسال...' : 'تأكيد وإرسال الآن'}
                      </button>
                      <button
                        type="button"
                        disabled={m.pendingWhatsappStatus === 'sending'}
                        onClick={() => handleCancelPendingWhatsapp(m.id)}
                        className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  )}
                </div>
              )}

              {m.recitation && m.recitation.tracks.length > 0 && (() => {
                const rec = m.recitation;
                const isMsgActive = activeRecitation?.msgId === m.id;
                const currentIdx = isMsgActive ? activeRecitation.trackIndex : 0;
                const isPlaying = isMsgActive && activeRecitation.isPlaying;
                const currentTrack = rec.tracks[currentIdx] || rec.tracks[0];

                return (
                  <div className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-700 text-white">
                          <BookOpen className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold text-emerald-950">
                            <span>
                              {rec.isMultiReciter
                                ? `${currentTrack?.reciterName || rec.reciterName} — سورة ${rec.surahName}`
                                : `${rec.reciterName} — سورة ${rec.surahName}`}
                            </span>
                            {rec.isRandomSelection && (
                              <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                على ذوقي
                              </span>
                            )}
                            {rec.isMultiReciter && (
                              <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                                تلاوة متنوعة
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                            {rec.tracks.length === 1
                              ? `الآية ${rec.fromAyah}`
                              : rec.fromAyah === rec.toAyah
                              ? `الآية ${rec.fromAyah} · ${rec.tracks.length} قارئاً`
                              : `الآية ${currentTrack.ayahNumber} (من ${rec.fromAyah} إلى ${rec.toAyah})`}
                            {rec.isMultiReciter && rec.reciterName ? ` · ${rec.reciterName}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {rec.tracks.length > 1 && (
                          <button
                            type="button"
                            data-sync-self-managed="true"
                            disabled={currentIdx <= 0}
                            onClick={() => playRecitationTrack(m.id, rec, Math.max(0, currentIdx - 1))}
                            title="الآية السابقة"
                            className="rounded-lg border border-emerald-200 bg-white p-1.5 text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 cursor-pointer"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          data-sync-self-managed="true"
                          onClick={() => toggleRecitationPlay(m.id, rec)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {isPlaying ? (
                            <>
                              <Pause className="h-3.5 w-3.5 fill-current" /> إيقاف مؤقت
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5 fill-current" /> تشغيل التلاوة
                            </>
                          )}
                        </button>
                        {rec.tracks.length > 1 && (
                          <button
                            type="button"
                            data-sync-self-managed="true"
                            disabled={currentIdx >= rec.tracks.length - 1}
                            onClick={() =>
                              playRecitationTrack(m.id, rec, Math.min(rec.tracks.length - 1, currentIdx + 1))
                            }
                            title="الآية التالية"
                            className="rounded-lg border border-emerald-200 bg-white p-1.5 text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 cursor-pointer"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {currentTrack?.ayahText && (
                      <div className="rounded-xl border border-emerald-200/80 bg-white px-3.5 py-2.5 text-sm sm:text-base leading-loose font-serif text-slate-900">
                        ﴿ {currentTrack.ayahText} ﴾{' '}
                        <span className="text-xs font-sans font-bold text-emerald-700">
                          [{rec.surahName}: {currentTrack.ayahNumber}]
                        </span>
                      </div>
                    )}

                    {rec.tracks.length > 1 && (
                      <div className="max-h-36 overflow-y-auto flex flex-wrap gap-1 pt-0.5 pr-0.5">
                        {rec.tracks.map((tr, idx) => {
                          const isCurrent = idx === currentIdx && isMsgActive;
                          const shortReciter =
                            rec.isMultiReciter && tr.reciterName
                              ? tr.reciterName.replace(/^الشيخ\s+/, '').split('(')[0].trim()
                              : '';
                          const isSameAyahMultiReciters = rec.fromAyah === rec.toAyah && rec.isMultiReciter;
                          return (
                            <button
                              key={`${m.id}_tr_${idx}_${tr.reciterId}_${tr.ayahNumber}`}
                              type="button"
                              data-sync-self-managed="true"
                              onClick={() => playRecitationTrack(m.id, rec, idx)}
                              className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition cursor-pointer ${
                                isCurrent
                                  ? 'bg-emerald-700 text-white'
                                  : 'bg-white border border-emerald-200 text-emerald-900 hover:bg-emerald-100'
                              }`}
                            >
                              {isSameAyahMultiReciters
                                ? `${idx + 1}. ${shortReciter || `آية ${tr.ayahNumber}`}`
                                : `آية ${tr.ayahNumber}${shortReciter ? ` · ${shortReciter}` : ''}`}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {m.role === 'assistant' && !m.recitation && !m.streaming && m.text.trim().length > 0 && (
                <div className="mt-2 flex items-center justify-end">
                  <button
                    type="button"
                    data-sync-self-managed="true"
                    onClick={() => handlePlayOrFetchTts(m)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-sky-50 hover:text-[#0086BA] cursor-pointer"
                  >
                    {playingId === m.id ? (
                      <>
                        <Square className="h-3 w-3 fill-current" /> إيقاف الصوت
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5" /> استماع للرد
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}

        {sending && !messages.some((m) => m.streaming) && (
          <div className="flex items-center gap-2 text-xs font-bold text-[#0086BA] px-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            جاري المعالجة والتنفيذ...
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Pending Image Attachment Preview */}
      {pendingImage && (
        <div className="shrink-0 flex items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50/70 px-3 py-2">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={pendingImage.previewDataUrl}
              alt="معاينة الصورة المرفقة"
              className="h-12 w-12 sm:h-14 sm:w-14 rounded-xl border border-sky-200 object-cover bg-white shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 truncate">
                صورة جاهزة للإرسال مع الرسالة
              </div>
              <div className="hidden sm:block text-[11px] text-slate-500">
                يمكنك كتابة سؤالك أو إرسال الصورة مباشرة أو التسجيل الصوتي معها.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPendingImage(null)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-100 hover:text-rose-700 cursor-pointer shrink-0"
            title="إزالة الصورة"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Remote Peer Voice Recording Banner */}
      {remoteRecording && !recording && (
        <div className="shrink-0 flex items-center gap-2.5 rounded-2xl border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-extrabold text-sky-800">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-ping shrink-0" />
          <span>يتم الآن التحدث صوتياً من الجهاز المتصل الآخر — سيصل السؤال والرد على الجهازين معاً...</span>
        </div>
      )}

      {/* Input, Image, Camera & Voice Bar */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 pt-0.5">
        {recording ? (
          <div className="flex flex-1 items-center justify-between gap-3 rounded-2xl border-2 border-rose-400 bg-rose-50 px-4 py-2.5">
            <div className="flex items-center gap-2.5 text-rose-700">
              <span className="h-3 w-3 rounded-full bg-rose-600 animate-ping" />
              <span className="text-xs sm:text-sm font-extrabold">
                جاري تسجيل صوتك... ({String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:
                {String(recordSeconds % 60).padStart(2, '0')})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-sync-self-managed="true"
                onClick={() => stopVoiceRecording(true)}
                className="rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                data-sync-self-managed="true"
                onClick={() => stopVoiceRecording(false)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                إرسال الصوت
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendTextPrompt(prompt);
            }}
            className="flex flex-1 flex-wrap items-center gap-2"
          >
            <button
              type="button"
              data-sync-self-managed="true"
              disabled={sending || isDisabledForUser}
              onClick={startVoiceRecording}
              title="اضغط للتحدث بالصوت"
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-[#00A8E8] px-3 sm:px-3.5 text-xs font-bold text-white shadow-xs hover:bg-[#0094CD] disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Mic className="h-4 w-4" />
              <span className="hidden sm:inline">تحدث صوتياً</span>
            </button>
            <button
              type="button"
              disabled={sending || isDisabledForUser}
              onClick={() => startLiveCamera(cameraFacingMode)}
              title="التقاط صورة بالكاميرا وإرسالها للمساعد الذكي"
              className="inline-flex h-11 w-11 sm:w-auto items-center justify-center gap-1.5 rounded-2xl border border-sky-200 bg-sky-50 sm:px-3 text-xs font-bold text-[#0086BA] hover:bg-sky-100 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Camera className="h-4 w-4" />
              <span className="hidden sm:inline">تصوير</span>
            </button>
            <button
              type="button"
              disabled={sending || isDisabledForUser}
              onClick={() => fileInputRef.current?.click()}
              title="إرفاق صورة من الجهاز"
              className="inline-flex h-11 w-11 sm:w-auto items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 sm:px-3 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <ImagePlus className="h-4 w-4" />
              <span className="hidden sm:inline">إرفاق صورة</span>
            </button>
            <input
              type="text"
              data-sync-id="ai-prompt-input"
              placeholder={
                isDisabledForUser
                  ? 'المساعد الذكي معطّل حالياً من إدارة المنصة'
                  : isSheikh
                  ? 'اكتب طلبك أو سؤالك للشيخ...'
                  : pendingImage
                  ? 'اكتب سؤالك حول الصورة...'
                  : 'اكتب سؤالك هنا...'
              }
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={sending || isDisabledForUser}
              className="flex-1 min-w-0 sm:min-w-[180px] h-11 max-w-full rounded-2xl border border-slate-200 bg-[#F8FAFC] px-3.5 sm:px-4 text-sm focus:border-[#00A8E8] focus:bg-white focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              data-sync-self-managed="true"
              disabled={sending || isDisabledForUser || (!prompt.trim() && !pendingImage)}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-emerald-700 px-3.5 sm:px-4 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">إرسال</span>
            </button>
          </form>
        )}
      </div>

      {/* Live Camera Capture Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4">
          <div className="animate-pop-in w-[92vw] sm:w-full max-w-lg rounded-3xl border border-slate-700 bg-slate-900 p-4 text-white shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold">
                <Camera className="h-4 w-4 text-sky-400" />
                تصوير صورة للمساعد الذكي
              </div>
              <button
                type="button"
                onClick={handleCloseCamera}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-white cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black flex items-center justify-center">
              {cameraStarting && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60 z-10 text-xs font-bold gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  جاري تشغيل الكاميرا...
                </div>
              )}
              <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = cameraFacingMode === 'environment' ? 'user' : 'environment';
                  setCameraFacingMode(next);
                  void startLiveCamera(next);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 cursor-pointer"
              >
                <SwitchCamera className="h-4 w-4" />
                تبديل الكاميرا
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    handleCloseCamera();
                    nativeCameraInputRef.current?.click();
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  اختيار ملف
                </button>
                <button
                  type="button"
                  onClick={handleCaptureCameraFrame}
                  disabled={cameraStarting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#00A8E8] px-4 py-2 text-xs font-bold text-white hover:bg-[#0094CD] disabled:opacity-50 cursor-pointer"
                >
                  <Camera className="h-4 w-4" />
                  التقاط الصورة
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox Modal */}
      {zoomedImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setZoomedImageUrl(null)}
        >
          <div className="relative max-w-3xl max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setZoomedImageUrl(null)}
              className="absolute -top-3 -left-3 rounded-full bg-white p-1.5 text-slate-900 shadow-lg hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={zoomedImageUrl}
              alt="عرض الصورة بالحجم الكامل"
              className="max-h-[85vh] max-w-full rounded-2xl border border-white/20 bg-white object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};
