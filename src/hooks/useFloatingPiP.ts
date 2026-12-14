import { useCallback, useEffect, useRef, useState } from 'react';

export interface FloatingPiPContext {
  academyName: string;
  userName: string;
  tabLabel: string;
  summaryText: string;
  syncEnabled: boolean;
  aiLiveLine?: string | null;
}

interface DocumentPiPApi {
  requestWindow: (opts?: { width?: number; height?: number }) => Promise<Window>;
  window?: Window | null;
}

function getDocumentPiP(): DocumentPiPApi | null {
  const w = window as unknown as { documentPictureInPicture?: DocumentPiPApi };
  return w.documentPictureInPicture || null;
}

function wrapArabicCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.length > 0 && current && lines[maxLines - 1] !== current) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, Math.max(0, lines[maxLines - 1].length - 3))}...`;
  }
  return lines;
}

export function useFloatingPiP(baseContext: FloatingPiPContext) {
  const [isPiPOpen, setIsPiPOpen] = useState(false);
  const [pipError, setPipError] = useState<string | null>(null);
  const [aiOverrideLine, setAiOverrideLine] = useState<string | null>(null);

  const mergedContext: FloatingPiPContext = {
    ...baseContext,
    aiLiveLine: aiOverrideLine || baseContext.aiLiveLine || null,
  };

  const contextRef = useRef<FloatingPiPContext>(mergedContext);
  contextRef.current = mergedContext;

  const docPipWinRef = useRef<Window | null>(null);
  const docPipElsRef = useRef<{
    academyEl: HTMLElement;
    userEl: HTMLElement;
    statusEl: HTMLElement;
    tabEl: HTMLElement;
    summaryEl: HTMLElement;
    aiBoxEl: HTMLElement;
    aiTextEl: HTMLElement;
    clockEl: HTMLElement;
  } | null>(null);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const paintTimerRef = useRef<number | null>(null);

  const piPSupported =
    typeof window !== 'undefined' &&
    (Boolean(getDocumentPiP()) ||
      (typeof document !== 'undefined' &&
        (Boolean((document as unknown as { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled) ||
          typeof HTMLVideoElement !== 'undefined')));

  // Allow AI assistant & sub-views to stream live updates into the floating window
  useEffect(() => {
    const onPipContext = (evt: Event) => {
      const detail = (evt as CustomEvent<{ line?: string | null }>).detail;
      if (detail && 'line' in detail) {
        setAiOverrideLine(detail.line ? String(detail.line).trim() : null);
      }
    };
    window.addEventListener('dar:pip-context', onPipContext);
    return () => window.removeEventListener('dar:pip-context', onPipContext);
  }, []);

  const syncDocumentPiPDom = useCallback(() => {
    const els = docPipElsRef.current;
    const ctxData = contextRef.current;
    if (!els) return;
    els.academyEl.textContent = ctxData.academyName || 'منصة الشيخ عمارة السعدني';
    els.userEl.textContent = ctxData.userName || '';
    els.statusEl.textContent = ctxData.syncEnabled ? '● مزامنة متبادلة نشطة' : '● عرض عائم مباشر';
    els.statusEl.style.background = ctxData.syncEnabled ? '#dcfce7' : '#e0f2fe';
    els.statusEl.style.color = ctxData.syncEnabled ? '#166534' : '#0369a1';
    els.tabEl.textContent = ctxData.tabLabel || 'الشاشة الحالية';
    els.summaryEl.textContent = ctxData.summaryText || 'تعمل المنصة الآن في الخلفية';
    if (ctxData.aiLiveLine) {
      els.aiBoxEl.style.display = 'block';
      els.aiTextEl.textContent = ctxData.aiLiveLine;
    } else {
      els.aiBoxEl.style.display = 'none';
      els.aiTextEl.textContent = '';
    }
    els.clockEl.textContent = new Date().toLocaleTimeString('ar-EG');
  }, []);

  const paintVideoCanvas = useCallback(() => {
    const canvas = canvasElRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const data = contextRef.current;
    const w = canvas.width;
    const h = canvas.height;

    // Clean light background matching calm sky/emerald identity
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);

    // Header gradient bar
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#0284c7');
    grad.addColorStop(1, '#047857');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, 92);

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';

    // Academy title & user
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
    ctx.fillText(data.academyName.slice(0, 36), w - 28, 42);

    ctx.fillStyle = '#e0f2fe';
    ctx.font = '600 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(data.userName.slice(0, 40), w - 28, 72);

    // Clock top-left
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 19px system-ui, -apple-system, sans-serif';
    ctx.fillText(new Date().toLocaleTimeString('ar-EG'), 28, 42);

    ctx.fillStyle = data.syncEnabled ? '#bbf7d0' : '#bae6fd';
    ctx.font = 'bold 15px system-ui, -apple-system, sans-serif';
    ctx.fillText(data.syncEnabled ? '● مزامنة مباشرة' : '● نافذة عائمة', 28, 70);

    // Active section card
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(24, 114, w - 48, 250, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0369a1';
    ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
    ctx.fillText('الشاشة المفتوحة حالياً:', w - 48, 148);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
    ctx.fillText((data.tabLabel || 'المنصة').slice(0, 34), w - 48, 188);

    // AI live line or summary
    const bodyText = data.aiLiveLine || data.summaryText || 'متابعة المنصة مستمرة فوق المواقع الأخرى';
    const isAi = Boolean(data.aiLiveLine);
    ctx.fillStyle = isAi ? '#065f46' : '#334155';
    ctx.font = isAi ? 'bold 21px system-ui, -apple-system, sans-serif' : '600 21px system-ui, -apple-system, sans-serif';
    const lines = wrapArabicCanvasText(ctx, bodyText, w - 96, 3);
    lines.forEach((line, idx) => {
      ctx.fillText(line, w - 48, 240 + idx * 32);
    });

    // Bottom status note
    ctx.fillStyle = '#64748b';
    ctx.font = '600 17px system-ui, -apple-system, sans-serif';
    ctx.fillText('مستمر في العرض أثناء تصفحك لأي موقع أو تطبيق آخر', w - 28, h - 20);
  }, []);

  const closePiP = useCallback(async () => {
    if (paintTimerRef.current !== null) {
      window.clearInterval(paintTimerRef.current);
      paintTimerRef.current = null;
    }
    if (docPipWinRef.current && !docPipWinRef.current.closed) {
      try {
        docPipWinRef.current.close();
      } catch {
        // Ignore
      }
    }
    docPipWinRef.current = null;
    docPipElsRef.current = null;

    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      }
    } catch {
      // Ignore
    }
    if (videoElRef.current) {
      try {
        videoElRef.current.pause();
        videoElRef.current.srcObject = null;
        videoElRef.current.remove();
      } catch {
        // Ignore
      }
      videoElRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    canvasElRef.current = null;
    setIsPiPOpen(false);
  }, []);

  const openVideoCanvasPiP = useCallback(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 410;
    canvasElRef.current = canvas;
    paintVideoCanvas();

    const stream = canvas.captureStream(5);
    streamRef.current = stream;

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = stream;
    video.style.position = 'fixed';
    video.style.width = '1px';
    video.style.height = '1px';
    video.style.opacity = '0.01';
    video.style.pointerEvents = 'none';
    video.style.bottom = '0';
    video.style.right = '0';
    document.body.appendChild(video);
    videoElRef.current = video;

    await video.play();

    const vAny = video as HTMLVideoElement & {
      requestPictureInPicture?: () => Promise<PictureInPictureWindow>;
      webkitSetPresentationMode?: (mode: string) => void;
    };

    if (typeof vAny.requestPictureInPicture === 'function') {
      await vAny.requestPictureInPicture();
    } else if (typeof vAny.webkitSetPresentationMode === 'function') {
      vAny.webkitSetPresentationMode('picture-in-picture');
    } else {
      throw new Error('المتصفح الحالي لا يدعم النافذة العائمة (Picture-in-Picture).');
    }

    video.addEventListener('leavepictureinpicture', () => {
      void closePiP();
    });

    if (paintTimerRef.current !== null) {
      window.clearInterval(paintTimerRef.current);
    }
    paintTimerRef.current = window.setInterval(paintVideoCanvas, 1000);
    setIsPiPOpen(true);
  }, [closePiP, paintVideoCanvas]);

  const openPiP = useCallback(async () => {
    setPipError(null);
    await closePiP();

    const docPiP = getDocumentPiP();
    if (docPiP) {
      try {
        const pipWin = await docPiP.requestWindow({ width: 380, height: 270 });
        docPipWinRef.current = pipWin;
        const doc = pipWin.document;
        doc.documentElement.dir = 'rtl';
        doc.documentElement.lang = 'ar';
        doc.body.style.margin = '0';
        doc.body.style.fontFamily = 'system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif';
        doc.body.style.background = '#f8fafc';
        doc.body.style.color = '#0f172a';

        const root = doc.createElement('div');
        root.style.cssText = 'display:flex;flex-direction:column;min-height:100vh;box-sizing:border-box;';

        const header = doc.createElement('div');
        header.style.cssText =
          'background:linear-gradient(135deg,#0284c7,#047857);color:#fff;padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:8px;';

        const titleWrap = doc.createElement('div');
        const academyEl = doc.createElement('div');
        academyEl.style.cssText = 'font-size:13px;font-weight:800;';
        const userEl = doc.createElement('div');
        userEl.style.cssText = 'font-size:11px;opacity:0.9;margin-top:2px;';
        titleWrap.append(academyEl, userEl);

        const clockEl = doc.createElement('div');
        clockEl.style.cssText = 'font-size:12px;font-weight:700;white-space:nowrap;';
        header.append(titleWrap, clockEl);

        const body = doc.createElement('div');
        body.style.cssText = 'padding:12px 14px;flex:1;display:flex;flex-direction:column;gap:8px;';

        const badgeRow = doc.createElement('div');
        badgeRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';

        const statusEl = doc.createElement('span');
        statusEl.style.cssText = 'font-size:11px;font-weight:800;padding:3px 9px;border-radius:999px;';

        const backBtn = doc.createElement('button');
        backBtn.type = 'button';
        backBtn.textContent = 'العودة للمنصة ↗';
        backBtn.style.cssText =
          'border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:8px;padding:4px 9px;font-size:11px;font-weight:700;cursor:pointer;';
        backBtn.onclick = () => {
          try {
            window.focus();
          } catch {
            // Ignore
          }
        };
        badgeRow.append(statusEl, backBtn);

        const card = doc.createElement('div');
        card.style.cssText =
          'background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;box-shadow:0 2px 6px rgba(15,23,42,0.04);';
        const tabCaption = doc.createElement('div');
        tabCaption.textContent = 'الشاشة المفتوحة حالياً';
        tabCaption.style.cssText = 'font-size:10px;color:#64748b;font-weight:700;';
        const tabEl = doc.createElement('div');
        tabEl.style.cssText = 'font-size:15px;font-weight:800;color:#0369a1;margin-top:2px;';
        const summaryEl = doc.createElement('div');
        summaryEl.style.cssText = 'font-size:12px;color:#334155;margin-top:6px;line-height:1.5;';
        card.append(tabCaption, tabEl, summaryEl);

        const aiBoxEl = doc.createElement('div');
        aiBoxEl.style.cssText =
          'background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:9px 12px;display:none;';
        const aiTextEl = doc.createElement('div');
        aiTextEl.style.cssText = 'font-size:12px;font-weight:700;color:#065f46;line-height:1.5;';
        aiBoxEl.append(aiTextEl);

        body.append(badgeRow, card, aiBoxEl);
        root.append(header, body);
        doc.body.append(root);

        docPipElsRef.current = {
          academyEl,
          userEl,
          statusEl,
          tabEl,
          summaryEl,
          aiBoxEl,
          aiTextEl,
          clockEl,
        };
        syncDocumentPiPDom();

        paintTimerRef.current = window.setInterval(syncDocumentPiPDom, 1000);
        pipWin.addEventListener('pagehide', () => {
          void closePiP();
        });
        setIsPiPOpen(true);
        return;
      } catch {
        // Fallback smoothly to Video-Canvas PiP
      }
    }

    try {
      await openVideoCanvasPiP();
    } catch (err) {
      setPipError(
        err instanceof Error
          ? err.message
          : 'تعذر فتح النافذة العائمة؛ اسمح بالـ Picture-in-Picture في إعدادات المتصفح.'
      );
      await closePiP();
    }
  }, [closePiP, openVideoCanvasPiP, syncDocumentPiPDom]);

  const togglePiP = useCallback(async () => {
    if (isPiPOpen) {
      await closePiP();
    } else {
      await openPiP();
    }
  }, [closePiP, isPiPOpen, openPiP]);

  // Live-update open PiP window whenever tab, stats, or AI replies change
  useEffect(() => {
    if (!isPiPOpen) return;
    if (docPipElsRef.current) {
      syncDocumentPiPDom();
    }
    if (canvasElRef.current) {
      paintVideoCanvas();
    }
  }, [
    isPiPOpen,
    mergedContext.academyName,
    mergedContext.userName,
    mergedContext.tabLabel,
    mergedContext.summaryText,
    mergedContext.syncEnabled,
    mergedContext.aiLiveLine,
    syncDocumentPiPDom,
    paintVideoCanvas,
  ]);

  useEffect(() => {
    return () => {
      void closePiP();
    };
  }, [closePiP]);

  return {
    isPiPOpen,
    piPSupported,
    pipError,
    openPiP,
    closePiP,
    togglePiP,
  };
}
