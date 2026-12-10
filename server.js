import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import chatHandler from './api/chat.mjs';
import countHandler from './api/count.js';
import badgeHandler from './api/badge.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// Allow up to 6MB JSON payloads to accommodate base64-encoded chat attachments (server enforces strict 3MB decoded limit)
app.use(express.json({ limit: '6mb' }));

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.path.endsWith('.wasm')) {
    res.setHeader('Content-Type', 'application/wasm');
  }
  next();
});

app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'Attached files exceed the request size limit. Keep attachments under 3 MB total (max 3 files).'
    });
  }
  return next(err);
});

app.all('/api/chat', (req, res) => chatHandler(req, res));
app.all('/api/count', (req, res) => countHandler(req, res));
app.all('/api/badge', (req, res) => badgeHandler(req, res));

app.get('/bot', (req, res) => {
  res.sendFile(path.join(__dirname, 'bot.html'));
});

app.use(express.static(__dirname, { extensions: ['html'] }));

app.listen(PORT, HOST, () => {
  console.log(`Pytml server listening on http://${HOST}:${PORT}`);
});
