import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import { initDatabase } from './db.ts';
import { registerRoutes } from './routes.ts';
import { runAutoAbsenceJob } from './pointsAndAttendance.ts';
import { runScheduledTelegramCron } from './telegram.ts';
import { ensureExpiredChallengesDrawn } from './challenges.ts';

let initPromise: Promise<void> | null = null;
let cachedApp: Express | null = null;
let lastAutoCheckAt = 0;

export function ensureAppInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = initDatabase().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

const PRIVATE_GUIDE_VIDEO_PATH = path.resolve(
  process.cwd(),
  '.aistudio/artifacts/brain/f07abbcd-b2a5-4d75-bd48-24c812381d75/student_and_parent_guide.mp4'
);

const FULL_PLATFORM_GUIDE_PATHS = [
  path.resolve(process.cwd(), '.aistudio/artifacts/brain/a7e1cf7a-1b8c-4481-afe1-d36f429c285f/platform_all_features_guide.mp4'),
  path.resolve(process.cwd(), 'public/platform-all-features-guide.mp4'),
];

function resolveFullGuideVideoPath(): string | null {
  for (const p of FULL_PLATFORM_GUIDE_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function streamMp4File(req: Request, res: Response, filePath: string, downloadFilename: string) {
  if (!fs.existsSync(filePath)) {
    res.status(404).send('Video not found');
    return;
  }
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const isDownload = req.query.download === '1';
  if (isDownload) {
    res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}"`);
  }
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Accept-Ranges', 'bytes');

  const range = req.headers.range;
  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    if (Number.isNaN(start) || start >= fileSize || end >= fileSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Content-Length': chunkSize,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, { 'Content-Length': fileSize });
  fs.createReadStream(filePath).pipe(res);
}

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', true);
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        if (
          req.path === '/api/ai/ask-stream' ||
          req.headers.accept?.includes('text/event-stream')
        ) {
          return false;
        }
        return compression.filter(req, res);
      },
    })
  );
  app.use(express.json({ limit: '16mb' }));
  app.use(express.urlencoded({ extended: false }));

  app.get('/api/platform-guide-video', (req, res) => {
    const p = resolveFullGuideVideoPath();
    if (!p) {
      res.status(404).send('Video not found');
      return;
    }
    streamMp4File(req, res, p, 'platform_all_features_guide.mp4');
  });

  app.get('/api/platform-guide-player', (_req, res) => {
    const p = resolveFullGuideVideoPath();
    const sizeMb = p && fs.existsSync(p) ? (fs.statSync(p).size / (1024 * 1024)).toFixed(1) : '—';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>الفيديو الشامل لجميع مميزات المنصة — 12 مشهداً</title>
  <style>
    body{margin:0;background:#0F172A;color:#F8FAFC;font-family:system-ui,-apple-system,sans-serif;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;}
    .wrap{width:100%;max-width:980px;background:#1E293B;border:1px solid #334155;border-radius:20px;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,0.45);}
    h1{margin:0 0 8px;font-size:20px;font-weight:800;}
    p{margin:0 0 16px;font-size:13.5px;color:#CBD5E1;line-height:1.6;}
    video{width:100%;border-radius:14px;background:#000;outline:none;max-height:74vh;}
    .actions{margin-top:16px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;}
    .btn{display:inline-flex;align-items:center;gap:8px;background:#059669;color:#fff;text-decoration:none;font-weight:800;font-size:14px;padding:11px 20px;border-radius:12px;}
    .btn:hover{background:#047857;}
  </style>
</head>
<body>
  <div class="wrap">
    <h1>الدليل التفاعلي الشامل لجميع مميزات منصة الشيخ عمارة السعدني رحمه الله</h1>
    <p>فيديو عالي الدقة يغطي الـ 12 شاشة وميزة: دخول الصلاحيات، الإدارة السريعة، التسميع، 49 قارئاً للتلاوة وأوضاع الترديد، التنفيذ الفوري بالذكاء الاصطناعي والكاميرا، لوحة الشرف وتليجرام، وأدوات فريق التطوير.</p>
    <video controls playsinline preload="metadata" src="/api/platform-guide-video"></video>
    <div class="actions">
      <a class="btn" href="/api/platform-guide-video?download=1" download="platform_all_features_guide.mp4">⬇️ تحميل الفيديو الكامل (MP4 - ${sizeMb} MB)</a>
    </div>
  </div>
</body>
</html>`);
  });

  app.get('/api/private-guide-video', (req, res) => {
    streamMp4File(req, res, PRIVATE_GUIDE_VIDEO_PATH, 'student_and_parent_guide.mp4');
  });

  app.get('/api/private-guide-player', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>فيديو الشرح التفاعلي — الطالب وولي الأمر</title>
  <style>
    body{margin:0;background:#0F172A;color:#F8FAFC;font-family:system-ui,-apple-system,sans-serif;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;}
    .wrap{width:100%;max-width:960px;background:#1E293B;border:1px solid #334155;border-radius:20px;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,0.45);}
    h1{margin:0 0 8px;font-size:20px;font-weight:800;}
    p{margin:0 0 16px;font-size:13.5px;color:#CBD5E1;line-height:1.6;}
    video{width:100%;border-radius:14px;background:#000;outline:none;max-height:72vh;}
    .actions{margin-top:16px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;}
    .btn{display:inline-flex;align-items:center;gap:8px;background:#059669;color:#fff;text-decoration:none;font-weight:800;font-size:14px;padding:11px 20px;border-radius:12px;}
    .btn:hover{background:#047857;}
  </style>
</head>
<body>
  <div class="wrap">
    <h1>فيديو الشرح التفاعلي الكامل (الطالب + ولي الأمر)</h1>
    <p>منصة الشيخ عمارة السعدني رحمه الله — شرح صوتي ومرئي لنموذج طالب بالذكاء الاصطناعي وخطوات ولي الأمر على تليجرام.</p>
    <video controls playsinline preload="metadata" src="/api/private-guide-video"></video>
    <div class="actions">
      <a class="btn" href="/api/private-guide-video?download=1" download="student_and_parent_guide.mp4">⬇️ تحميل الفيديو (MP4 - 9.3 MB)</a>
    </div>
  </div>
</body>
</html>`);
  });

  app.get('/.well-known/assetlinks.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

    const envFingerprints = (process.env.TWA_SHA256_FINGERPRINTS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const envPackage = (process.env.TWA_PACKAGE_NAME || '').trim();

    if (envFingerprints.length > 0) {
      res.json([
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: envPackage || 'app.vercel.v20_rouge_nine.twa',
            sha256_cert_fingerprints: envFingerprints,
          },
        },
      ]);
      return;
    }

    const candidates = [
      path.resolve(process.cwd(), 'public/.well-known/assetlinks.json'),
      path.resolve(process.cwd(), 'dist/.well-known/assetlinks.json'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        res.sendFile(candidate);
        return;
      }
    }

    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'app.vercel.v20_rouge_nine.twa',
          sha256_cert_fingerprints: [
            '8D:B2:96:D0:B9:2B:4A:53:DC:A7:3D:05:5B:16:BB:15:85:55:D8:17:CD:BA:FB:66:A0:4C:5F:8C:9B:B7:99:3F',
          ],
        },
      },
    ]);
  });

  app.get('/robots.txt', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const candidates = [
      path.resolve(process.cwd(), 'public/robots.txt'),
      path.resolve(process.cwd(), 'dist/robots.txt'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        res.sendFile(candidate);
        return;
      }
    }
    res.send('User-agent: *\nAllow: /\n');
  });

  app.get('/sitemap.xml', (_req, res) => {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const candidates = [
      path.resolve(process.cwd(), 'public/sitemap.xml'),
      path.resolve(process.cwd(), 'dist/sitemap.xml'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        res.sendFile(candidate);
        return;
      }
    }
    res.status(404).send('Sitemap not found');
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      status: 'healthy',
      runtime: process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME ? 'serverless' : 'dedicated',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.use((_req, _res, next) => {
    ensureAppInitialized().then(() => next(), next);
  });

  const isServerless = Boolean(
    process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME
  );
  if (isServerless) {
    app.use((req, _res, next) => {
      if (
        req.path === '/api/cron/run' ||
        req.path === '/api/admin/telegram/cron-tick' ||
        req.path === '/api/telegram/webhook' ||
        req.path.startsWith('/api/auth/') ||
        req.path.startsWith('/api/student-devices/') ||
        req.path.startsWith('/api/device-accounts/') ||
        req.path.startsWith('/api/public/')
      ) {
        next();
        return;
      }
      const now = Date.now();
      if (now - lastAutoCheckAt >= 60_000) {
        let waitUntilFn: ((p: Promise<unknown>) => void) | undefined;
        try {
          const ctxSymbol = Symbol.for('@vercel/request-context');
          const vercelCtx = (globalThis as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } }>)[ctxSymbol]?.get?.();
          waitUntilFn = vercelCtx?.waitUntil?.bind(vercelCtx);
        } catch {
          waitUntilFn = undefined;
        }
        if (waitUntilFn) {
          lastAutoCheckAt = now;
          const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
            .split(',')[0]
            .trim()
            .toLowerCase();
          const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
            .split(',')[0]
            .trim();
          const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : '';
          const originUrl =
            safeHost && forwardedProto === 'https'
              ? `https://${safeHost}`
              : (process.env.APP_URL || '').trim().replace(/\/+$/, '') || null;

          const jobPromise = Promise.allSettled([
            ensureExpiredChallengesDrawn().catch((err) => {
              console.error('Serverless reward challenge auto-draw error:', err);
            }),
            runAutoAbsenceJob({ forceRun: false }).catch((err) => {
              console.error('Serverless auto-absence check error:', err);
            }),
            runScheduledTelegramCron({ originUrl }).catch((err) => {
              console.error('Serverless Telegram cron check error:', err);
            }),
          ]);
          try {
            waitUntilFn(jobPromise);
          } catch {
            // Fallback silently if waitUntil invocation fails
          }
        }
      }
      next();
    });
  }

  registerRoutes(app);

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled API error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        error: 'حدث خطأ غير متوقع في الخادم. يرجى المحاولة مرة أخرى.',
      });
    }
  });

  return app;
}

export function getApiApp(): Express {
  if (!cachedApp) {
    cachedApp = createApiApp();
  }
  return cachedApp;
}
