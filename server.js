import express from 'express';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import chatHandler from './api/chat.mjs';
import badgeHandler from './api/badge.js';
import countHandler from './api/count.js';
import secureHandler from './api/secure.mjs';
import sealHandler, { isProtectedPyRequest } from './api/seal.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Rate limiting for filesystem and API endpoints
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false
});
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false
});

// Explicitly allowlisted root static files so source/config files in __dirname are never exposed
const PUBLIC_ROOT_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/demo', 'demo.html'],
  ['/demo.html', 'demo.html'],
  ['/bot', 'bot.html'],
  ['/bot.html', 'bot.html'],
  ['/bot.js', 'bot.js'],
  ['/seal', 'seal.html'],
  ['/seal.html', 'seal.html'],
  ['/local-file-test.html', 'local-file-test.html'],
  ['/local-file-test-local.html', 'local-file-test-local.html'],
  ['/pytml.js', 'pytml.js'],
  ['/pytml.min.js', 'pytml.min.js'],
  ['/script.py', 'script.py'],
  ['/HOF', 'HOF'],
  ['/site.webmanifest', 'site.webmanifest'],
  ['/sitemap.xml', 'sitemap.xml'],
  ['/robots.txt', 'robots.txt'],
  ['/llms.txt', 'llms.txt'],
  ['/llms-full.txt', 'llms-full.txt'],
  ['/11a7f54ede6ebe4f809bce13cc034aef.txt', '11a7f54ede6ebe4f809bce13cc034aef.txt'],
  ['/preview.png', 'preview.png'],
  ['/snake.gif', 'snake.gif'],
  ['/favicon.ico', 'favicon.ico'],
  ['/favicon.svg', 'favicon.svg'],
  ['/favicon-16x16.png', 'favicon-16x16.png'],
  ['/favicon-32x32.png', 'favicon-32x32.png'],
  ['/favicon-48x48.png', 'favicon-48x48.png'],
  ['/apple-touch-icon.png', 'apple-touch-icon.png'],
  ['/apple-touch-icon-152x152.png', 'apple-touch-icon-152x152.png'],
  ['/apple-touch-icon-167x167.png', 'apple-touch-icon-167x167.png'],
  ['/apple-touch-icon-180x180.png', 'apple-touch-icon-180x180.png'],
  ['/android-chrome-192x192.png', 'android-chrome-192x192.png'],
  ['/android-chrome-512x512.png', 'android-chrome-512x512.png'],
  ['/safari-pinned-tab.svg', 'safari-pinned-tab.svg']
]);

// Direct source guard for protected .py files + MIME headers
app.use(limiter, async (req, res, next) => {
  if (req.path.endsWith('.pysec')) {
    res.type('application/json; charset=utf-8');
  } else if (req.path.endsWith('.wasm')) {
    res.type('application/wasm');
  } else if (req.path.toLowerCase().endsWith('.py')) {
    try {
      if (await isProtectedPyRequest(req.path, __dirname)) {
        return res.status(403).type('application/json; charset=utf-8').json({
          ok: false,
          error: 'This Python file is protected by <py sealed="..."> and cannot be downloaded directly.'
        });
      }
    } catch {}
  }
  next();
});

// API routes
app.all('/api/chat', apiLimiter, (req, res) => chatHandler(req, res));
app.all('/api/badge', apiLimiter, (req, res) => badgeHandler(req, res));
app.all('/api/count', apiLimiter, (req, res) => countHandler(req, res));
app.all('/api/secure', apiLimiter, (req, res) => secureHandler(req, res));
app.all('/api/seal', apiLimiter, (req, res) => sealHandler(req, res));

// Pretty routes matching GitHub Pages / Vercel
app.get('/bot', limiter, (req, res) => res.sendFile(path.join(__dirname, 'bot.html')));
app.get('/seal', limiter, (req, res) => res.sendFile(path.join(__dirname, 'seal.html')));
app.get('/HOF', limiter, (req, res) => {
  res.type('text/plain; charset=utf-8');
  res.sendFile(path.join(__dirname, 'HOF'));
});

// Scoped static directories (never expose source root __dirname directly)
app.use('/examples', limiter, express.static(path.join(__dirname, 'examples'), { extensions: ['html'] }));
app.use('/docs', limiter, express.static(path.join(__dirname, 'docs')));
app.use('/dist', limiter, express.static(path.join(__dirname, 'dist')));
app.use('/.well-known', limiter, express.static(path.join(__dirname, '.well-known')));

// Allowlisted root public files
app.get(/^\/[^/]*$/, limiter, (req, res, next) => {
  const safeFile = PUBLIC_ROOT_FILES.get(req.path);
  if (!safeFile) return next();
  if (safeFile === 'HOF') res.type('text/plain; charset=utf-8');
  res.sendFile(path.join(__dirname, safeFile));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Pytml 2.7.2 server listening on http://0.0.0.0:${PORT}`);
});
