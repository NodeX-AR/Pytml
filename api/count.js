// api/count.js
const REPO = 'NodeX-AR/Pytml';
const PATH = 'count.json';
const FLUSH_MS = 60_000;
const FLUSH_THRESHOLD = 25;

const MAX_TRACKED_ORIGINS = 500;
let buffer = { total: 0, origins: Object.create(null) };
let cachedTotal = 0;
let lastFlush = 0;
let flushing = null;

async function readCount(token) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${PATH}`, {
    headers: { Authorization: `token ${token}`, Accept: 'application/vnd.github.v3+json' }
  });
  if (!r.ok) throw new Error('read failed');
  const data = await r.json();
  const text = Buffer.from(data.content, 'base64').toString('utf-8');
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { parsed = { total: parseInt(text) || 0, origins: {} }; }
  return { data: parsed, sha: data.sha };
}

async function writeCount(token, payload, sha) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${PATH}`, {
    method: 'PUT',
    headers: {
      Authorization: `token ${token}`,
      Accept: 'application/vnd.github.v3+json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      message: `Count: ${payload.total}`,
      content: Buffer.from(JSON.stringify(payload, null, 2)).toString('base64'),
      sha
    })
  });
  if (!r.ok) throw new Error('write failed');
}

function flush() {
  if (flushing || buffer.total === 0) return flushing;
  const token = process.env.GITHUB_TOKEN;
  if (!token) return null;
  const snapshot = buffer;
  buffer = { total: 0, origins: Object.create(null) };
  lastFlush = Date.now();

  flushing = (async () => {
    try {
      const { data, sha } = await readCount(token);
      data.total = (data.total || 0) + snapshot.total;
      const nextOrigins = Object.create(null);
      if (data.origins && typeof data.origins === 'object') {
        for (const [o, n] of Object.entries(data.origins)) {
          if (o === '__proto__' || o === 'constructor' || o === 'prototype') continue;
          nextOrigins[o] = Number(n) || 0;
        }
      }
      for (const [o, n] of Object.entries(snapshot.origins)) {
        nextOrigins[o] = (nextOrigins[o] || 0) + n;
      }
      data.origins = nextOrigins;
      data.lastUpdated = new Date().toISOString();
      await writeCount(token, data, sha);
      cachedTotal = data.total;
    } catch (err) {
      buffer.total += snapshot.total;
      for (const [o, n] of Object.entries(snapshot.origins)) {
        if (Object.keys(buffer.origins).length < MAX_TRACKED_ORIGINS || Object.hasOwn(buffer.origins, o)) {
          buffer.origins[o] = (buffer.origins[o] || 0) + n;
        }
      }
      console.error('flush failed:', err);
    } finally {
      flushing = null;
    }
  })();

  return flushing;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');

  let origin = '';
  const rawOrigin = req.headers.origin || '';
  if (rawOrigin) {
    try { origin = new URL(rawOrigin).origin; } catch {}
  }
  if (!origin && req.headers.referer) {
    try { origin = new URL(req.headers.referer).origin; } catch {}
  }
  if (!origin || origin === 'null' || origin === '__proto__' || origin === 'constructor' || origin === 'prototype') {
    origin = 'unknown';
  }

  buffer.total += 1;
  if (Object.keys(buffer.origins).length < MAX_TRACKED_ORIGINS || Object.hasOwn(buffer.origins, origin)) {
    buffer.origins[origin] = (buffer.origins[origin] || 0) + 1;
  }

  if (buffer.total >= FLUSH_THRESHOLD || Date.now() - lastFlush >= FLUSH_MS) {
    flush().catch(() => {});
  }

  res.status(200).json({
    schemaVersion: 1,
    label: 'pytml loads',
    message: String(cachedTotal + buffer.total),
    color: 'blue'
  });
}
