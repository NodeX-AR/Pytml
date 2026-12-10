import express from 'express';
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

app.use(express.json({ limit: '1mb' }));

// Static MIME types & direct source guard for protected .py files
app.use(async (req, res, next) => {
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
app.all('/api/chat', (req, res) => chatHandler(req, res));
app.all('/api/badge', (req, res) => badgeHandler(req, res));
app.all('/api/count', (req, res) => countHandler(req, res));
app.all('/api/secure', (req, res) => secureHandler(req, res));
app.all('/api/seal', (req, res) => sealHandler(req, res));

// Pretty routes matching GitHub Pages / Vercel
app.get('/bot', (req, res) => res.sendFile(path.join(__dirname, 'bot.html')));
app.get('/seal', (req, res) => res.sendFile(path.join(__dirname, 'seal.html')));
app.get('/HOF', (req, res) => {
  res.type('text/plain; charset=utf-8');
  res.sendFile(path.join(__dirname, 'HOF'));
});

app.use(express.static(__dirname, {
  extensions: ['html']
}));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Pytml 2.7.0 server listening on http://0.0.0.0:${PORT}`);
});
