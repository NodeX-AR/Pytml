// Pytml 2.7.2 Seal-on-Fetch endpoint & direct .py guard.
// Encrypts <py sealed="login.py"> sources on the server/edge BEFORE sending them
// over the network, while blocking direct GET requests to sealed .py files (403).

import { webcrypto } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const SEALED_TAG_RE = /<(?:py\d*|script)\b[^>]*\bsealed\s*=\s*(["'])([^"']+)\1/gi;
const BLOCKED_DIRS = new Set(['node_modules', '.git', '.vercel', '.netlify', 'api', 'runtime', 'tests', 'tools']);
const IGNORE_SCAN_DIRS = new Set(['node_modules', '.git', '.vercel', '.netlify', 'dist', 'website']);

let cachedTargets = null;
let cachedRoot = '';
let cachedAt = 0;
const CACHE_TTL_MS = 1500;

function deriveStream(seedBytes, len) {
  let s1 = 0x811c9dc5;
  let s2 = 0x9e3779b9;
  const tag = [80, 121, 116, 109, 108, 45, 50, 46, 55];
  for (let i = 0; i < tag.length; i++) {
    s1 = Math.imul(s1 ^ tag[i], 0x01000193) >>> 0;
    s2 = (s2 + Math.imul(tag[i] + i, 0x85ebca6b)) >>> 0;
  }
  for (let i = 0; i < seedBytes.length; i++) {
    s1 = Math.imul(s1 ^ seedBytes[i], 0x01000193) >>> 0;
    s2 = Math.imul(s2 ^ ((seedBytes[i] + i) & 255), 0xc2b2ae35) >>> 0;
  }
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    s1 = (s1 + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s1 ^ (s1 >>> 15), 1 | s1);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    s2 = Math.imul(s2 ^ (s2 >>> 13), 0x27d4eb2d) >>> 0;
    out[i] = ((t ^ (t >>> 14) ^ s2) >>> ((i & 3) * 8)) & 0xff;
  }
  return out;
}

export async function sealPythonSource(source, key = '') {
  const plain = new TextEncoder().encode(String(source));
  const subtle = webcrypto.subtle;
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const keyStr = key ? String(key) : '';

  if (keyStr) {
    const salt = webcrypto.getRandomValues(new Uint8Array(16));
    const base = await subtle.importKey('raw', new TextEncoder().encode(keyStr), 'PBKDF2', false, ['deriveKey']);
    const aesKey = await subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );
    const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plain));
    return {
      magic: 'pytml-sealed-v1',
      alg: 'AES-GCM-PBKDF2',
      salt: Buffer.from(salt).toString('base64'),
      iv: Buffer.from(iv).toString('base64'),
      data: Buffer.from(ct).toString('base64')
    };
  }

  const rawKey = webcrypto.getRandomValues(new Uint8Array(32));
  const mask = webcrypto.getRandomValues(new Uint8Array(16));
  const pad = deriveStream(mask, 32);
  const wrapped = new Uint8Array(32);
  for (let i = 0; i < 32; i++) wrapped[i] = rawKey[i] ^ pad[i];
  const aesKey = await subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plain));
  return {
    magic: 'pytml-sealed-v1',
    alg: 'AES-GCM',
    iv: Buffer.from(iv).toString('base64'),
    m: Buffer.from(mask).toString('base64'),
    k: Buffer.from(wrapped).toString('base64'),
    data: Buffer.from(ct).toString('base64')
  };
}

function normalizePosixRel(rootDir, absPath) {
  return path.relative(rootDir, absPath).split(path.sep).join('/');
}

function safeResolveSiteFile(rootDir, reqPath) {
  let clean = String(reqPath || '').split(/[?#]/)[0];
  try {
    clean = decodeURIComponent(clean);
  } catch {
    return null;
  }
  clean = clean.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('\0') || !/\.py$/i.test(clean)) return null;
  const resolvedRoot = path.resolve(rootDir);
  const abs = path.resolve(resolvedRoot, clean);
  if (abs !== resolvedRoot && !abs.startsWith(resolvedRoot + path.sep)) return null;
  const rel = normalizePosixRel(resolvedRoot, abs);
  const topSeg = rel.split('/')[0];
  if (BLOCKED_DIRS.has(topSeg) || rel.split('/').some((seg) => seg.startsWith('.'))) {
    return { abs, rel, internal: true };
  }
  return { abs, rel, internal: false };
}

async function scanHtmlForSealedPy(dir, rootDir, outSet) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (IGNORE_SCAN_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await scanHtmlForSealedPy(full, rootDir, outSet);
    } else if (/\.html?$/i.test(entry.name)) {
      try {
        const html = await readFile(full, 'utf8');
        let m;
        SEALED_TAG_RE.lastIndex = 0;
        while ((m = SEALED_TAG_RE.exec(html)) !== null) {
          const target = (m[2] || '').trim();
          if (!target || target.startsWith('{') || /^https?:/i.test(target)) continue;
          const relTarget = target.split(/[?#]/)[0];
          const pyRel = /\.pysec$/i.test(relTarget) ? relTarget.replace(/\.pysec$/i, '.py') : relTarget;
          if (!/\.py$/i.test(pyRel)) continue;
          const absTarget = path.resolve(path.dirname(full), pyRel);
          if (absTarget.startsWith(rootDir + path.sep)) {
            outSet.add(normalizePosixRel(rootDir, absTarget));
          }
        }
      } catch {}
    }
  }
}

export async function collectSealedPyTargets(rootDir = process.cwd()) {
  const resolvedRoot = path.resolve(rootDir);
  const now = Date.now();
  if (cachedTargets && cachedRoot === resolvedRoot && now - cachedAt < CACHE_TTL_MS) {
    return cachedTargets;
  }
  const targets = new Set();
  await scanHtmlForSealedPy(resolvedRoot, resolvedRoot, targets);
  cachedTargets = targets;
  cachedRoot = resolvedRoot;
  cachedAt = now;
  return targets;
}

export async function isProtectedPyRequest(reqPath, rootDir = process.cwd()) {
  const resolved = safeResolveSiteFile(rootDir, reqPath);
  if (!resolved) return false;
  if (resolved.internal) return true;
  const targets = await collectSealedPyTargets(rootDir);
  return targets.has(resolved.rel);
}

export default async function handler(req, res, customRoot = '') {
  const rootDir = path.resolve(customRoot || process.cwd());
  const urlObj = new URL(req.url || '/api/seal', 'http://localhost');
  const srcParam = urlObj.searchParams.get('src') || urlObj.searchParams.get('file') || '';
  const directMode = urlObj.searchParams.get('direct') === '1';

  const sendJson = (status, payload, extraHeaders = {}) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders
    });
    res.end(JSON.stringify(payload));
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Pytml-Seal, X-Pytml-Key'
    });
    return res.end();
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return sendJson(405, { ok: false, error: 'Method not allowed' });
  }

  const resolved = safeResolveSiteFile(rootDir, srcParam);
  if (!resolved) {
    return sendJson(400, { ok: false, error: 'Invalid Python source path.' });
  }
  if (resolved.internal) {
    return sendJson(403, { ok: false, error: 'Direct access to internal Python source is forbidden.' });
  }

  const sealedTargets = await collectSealedPyTargets(rootDir);
  const isSealedTarget = sealedTargets.has(resolved.rel);

  // Direct GET /*.py rewritten on Vercel: block sealed sources, serve normal public .py scripts
  if (directMode) {
    if (isSealedTarget) {
      return sendJson(403, {
        ok: false,
        error: 'This Python file is protected by <py sealed="..."> and cannot be downloaded directly.'
      });
    }
    try {
      const info = await stat(resolved.abs);
      if (!info.isFile()) return sendJson(404, { ok: false, error: 'Not found' });
      const text = await readFile(resolved.abs, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/x-python; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(text);
    } catch {
      return sendJson(404, { ok: false, error: 'Not found' });
    }
  }

  // Seal-on-Fetch requires the Pytml runtime header and a declared <py sealed="..."> target
  const sealHeader = String(req.headers?.['x-pytml-seal'] || '').trim();
  if (sealHeader !== '1') {
    return sendJson(403, {
      ok: false,
      error: 'Sealed endpoint requires Pytml runtime handshake.'
    });
  }

  if (!isSealedTarget) {
    return sendJson(403, {
      ok: false,
      error: 'Source is not declared as a <py sealed="..."> target in site HTML.'
    });
  }

  try {
    const info = await stat(resolved.abs);
    if (!info.isFile()) return sendJson(404, { ok: false, error: 'Python source not found.' });
    const sourceText = await readFile(resolved.abs, 'utf8');
    const passKey = String(req.headers?.['x-pytml-key'] || '').trim();
    const bundle = await sealPythonSource(sourceText, passKey);
    return sendJson(200, bundle);
  } catch {
    return sendJson(404, { ok: false, error: 'Python source not found.' });
  }
}
