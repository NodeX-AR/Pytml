import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const MAX_FILES = 3;
const MAX_TEXT_FILE_BYTES = 200 * 1024; // 200 KB per text/code file
const MAX_BINARY_FILE_BYTES = Math.floor(1.5 * 1024 * 1024); // 1.5 MB per image/PDF
const MAX_TOTAL_BYTES = 3 * 1024 * 1024; // 3 MB total decoded attachments
const MAX_MESSAGE_CHARS = 16000;
const MAX_HISTORY_TURNS = 10;

const TEXT_MIME_TYPES = new Set([
  'text/plain',
  'text/html',
  'text/css',
  'text/javascript',
  'application/javascript',
  'application/json',
  'text/markdown',
  'text/x-markdown',
  'text/csv',
  'text/x-python',
  'application/x-python-code',
  'application/xml',
  'text/xml',
  'image/svg+xml'
]);

const TEXT_EXTENSIONS = new Set([
  '.py', '.html', '.htm', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.css', '.json', '.md', '.txt', '.csv', '.xml', '.svg', '.yml', '.yaml'
]);

const BINARY_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'application/pdf'
]);

const SYSTEM_PROMPT = `You are a fast, helpful support assistant for "Pytml" – a lightweight library that runs Python in the browser using Pyodide and WebAssembly.
Your job is to help users with installation, usage, debugging, and best practices for Pytml, including analyzing any code, HTML, screenshots, or files they attach.

Key facts about Pytml 2.5:
- Include <script src="https://pytml.vercel.app/pytml.js"></script> in any HTML page.
- Write inline Python inside <py>...</py> or numbered isolated blocks like <py1>...</py1>, <py2>...</py2>.
- Built-in numbered UI controls inside <pyN>: <btn1>Label</btn1>, <txt1>, <input1> (compiled into real DOM controls preserving indentation).
- Ordinary HTML IDs work in Python: btn.on("click", fn), out.text = "Hello" (uses safe textContent by default; pytml.escape() sanitizes raw HTML if element.html is used).
- Built-in browser input(), print(), stdout/stderr tracebacks with line numbers, and local file:// support for inline Python.
- Packages: import micropip; await micropip.install("numpy") (supports NumPy, pandas, Matplotlib, etc. in Pyodide).
- External Python files: <py src="app.py"></py> over HTTP/HTTPS.
- Official website: https://pytml.js.org | Demos: https://pytml.js.org/demo.html | GitHub: https://github.com/nodex-ar/pytml
- Created and maintained by Aswanth R (NodeX-AR) – student and ethical hacker (https://a-r.is-a.dev, https://github.com/nodex-ar, Wikidata Q140290370).
- When mentioning Aswanth R, you may include: ![Aswanth R](https://github.com/nodex-ar.png?size=200)

Response style:
- Be concise, accurate, and practical. Lead with working code or the exact fix when users paste or attach files.
- Use clear Markdown and fenced code blocks (\`\`\`html or \`\`\`python).
- If the user asks about something completely unrelated to Pytml/web/Python coding, politely note that you focus on Pytml support.
- Only include the avatar image URL above when discussing Aswanth R; do not invent other image URLs.`;

let cachedAi = null;
let cachedApiKey = null;

function getAiClient(apiKey) {
  if (!cachedAi || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
  }
  return cachedAi;
}

function getFileExtension(name) {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function sanitizeFileName(name) {
  return String(name || 'attachment')
    .replace(/[\r\n\0<>]/g, '')
    .slice(0, 120) || 'attachment';
}

function validateAndConvertAttachments(rawAttachments) {
  if (rawAttachments == null) return { parts: [], error: null };
  if (!Array.isArray(rawAttachments)) {
    return { parts: [], error: 'Invalid attachments format.' };
  }
  if (rawAttachments.length > MAX_FILES) {
    return { parts: [], error: `Too many attachments. Maximum is ${MAX_FILES} files per message.` };
  }

  const parts = [];
  let totalBytes = 0;

  for (const item of rawAttachments) {
    if (!item || typeof item !== 'object') {
      return { parts: [], error: 'Invalid attachment item.' };
    }

    const fileName = sanitizeFileName(item.name);
    const mimeRaw = String(item.mimeType || item.type || '').toLowerCase().split(';')[0].trim();
    const ext = getFileExtension(fileName);
    const kind = item.kind === 'text' ? 'text' : item.kind === 'binary' ? 'binary' : null;

    const isAllowedText =
      kind !== 'binary' && (TEXT_MIME_TYPES.has(mimeRaw) || TEXT_EXTENSIONS.has(ext));
    const isAllowedBinary = kind !== 'text' && BINARY_MIME_TYPES.has(mimeRaw);

    if (isAllowedText) {
      if (typeof item.content !== 'string') {
        return { parts: [], error: `Attachment "${fileName}" must contain text content.` };
      }
      const byteLen = Buffer.byteLength(item.content, 'utf8');
      if (byteLen > MAX_TEXT_FILE_BYTES) {
        return { parts: [], error: `Text/code file "${fileName}" exceeds the 200 KB limit.` };
      }
      totalBytes += byteLen;
      if (totalBytes > MAX_TOTAL_BYTES) {
        return { parts: [], error: 'Combined attachments exceed the 3 MB total limit.' };
      }
      parts.push({
        text: `[Attached file: ${fileName} (${mimeRaw || ext || 'text'})]\n\`\`\`\n${item.content}\n\`\`\``
      });
    } else if (isAllowedBinary) {
      const normalizedMime = mimeRaw === 'image/jpg' ? 'image/jpeg' : mimeRaw;
      if (typeof item.data !== 'string' || !item.data.length) {
        return { parts: [], error: `Attachment "${fileName}" is missing file data.` };
      }
      const cleanBase64 = item.data.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
        return { parts: [], error: `Attachment "${fileName}" has invalid encoding.` };
      }
      const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
      if (approxBytes > MAX_BINARY_FILE_BYTES) {
        return { parts: [], error: `File "${fileName}" exceeds the 1.5 MB limit.` };
      }
      totalBytes += approxBytes;
      if (totalBytes > MAX_TOTAL_BYTES) {
        return { parts: [], error: 'Combined attachments exceed the 3 MB total limit.' };
      }
      parts.push({
        inlineData: {
          mimeType: normalizedMime,
          data: cleanBase64
        }
      });
    } else {
      return {
        parts: [],
        error: `Unsupported file type for "${fileName}". Allowed: .py, .html, .js, .css, .json, .md, .txt, images (PNG/JPG/WEBP/GIF), and PDF.`
      };
    }
  }

  return { parts, error: null };
}

function buildConversationContents(rawHistory, currentParts) {
  const contents = [];

  if (Array.isArray(rawHistory)) {
    const recent = rawHistory.slice(-MAX_HISTORY_TURNS);
    for (const turn of recent) {
      if (!turn || typeof turn !== 'object') continue;
      const role = turn.role === 'model' ? 'model' : turn.role === 'user' ? 'user' : null;
      const text = typeof turn.text === 'string' ? turn.text.trim().slice(0, 4000) : '';
      if (!role || !text) continue;
      contents.push({ role, parts: [{ text }] });
    }
  }

  contents.push({
    role: 'user',
    parts: currentParts
  });

  return contents;
}

export default async function handler(req, res) {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders);
    return res.end();
  }

  if (req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json', ...corsHeaders });
    return res.end(
      JSON.stringify({
        status: 'ok',
        info: 'POST JSON { message, attachments?, history?, stream? } to /api/chat',
        limits: {
          maxFiles: MAX_FILES,
          maxTextBytes: MAX_TEXT_FILE_BYTES,
          maxBinaryBytes: MAX_BINARY_FILE_BYTES,
          maxTotalBytes: MAX_TOTAL_BYTES
        }
      })
    );
  }

  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json', ...corsHeaders });
    return res.end(JSON.stringify({ error: 'Method not allowed' }));
  }

  const sendJson = (status, payload) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...corsHeaders });
    res.end(JSON.stringify(payload));
  };

  // Rate Limiting (Upstash or Memory Fallback)
  const ip =
    (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '')
      .split(',')[0]
      ?.trim() || 'unknown';
  const RATE_LIMIT = 20;
  const WINDOW_SECONDS = 60 * 60;

  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  try {
    if (upstashUrl && upstashToken) {
      const { Redis } = await import('@upstash/redis');
      const redis = new Redis({ url: upstashUrl, token: upstashToken });
      const key = `pytml:rate:${ip}`;
      const count = await redis.incr(key);
      if (count === 1) await redis.expire(key, WINDOW_SECONDS);
      if (count > RATE_LIMIT) {
        return sendJson(429, { error: 'Rate limit exceeded: 20 requests per hour per IP.' });
      }
    } else {
      if (!global._pytml_rate) global._pytml_rate = new Map();
      const entry = global._pytml_rate.get(ip) || { count: 0, first: Date.now() };
      if (Date.now() - entry.first > WINDOW_SECONDS * 1000) {
        entry.count = 0;
        entry.first = Date.now();
      }
      entry.count += 1;
      global._pytml_rate.set(ip, entry);
      if (entry.count > RATE_LIMIT) {
        return sendJson(429, { error: 'Rate limit exceeded: 20 requests per hour per IP.' });
      }
    }
  } catch (err) {
    console.error('Rate limit check error:', err);
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  const { parts: attachmentParts, error: attachmentError } = validateAndConvertAttachments(body.attachments);

  if (attachmentError) {
    return sendJson(400, { error: attachmentError });
  }

  if (!rawMessage && attachmentParts.length === 0) {
    return sendJson(400, { error: 'Please enter a message or attach a file.' });
  }

  if (rawMessage.length > MAX_MESSAGE_CHARS) {
    return sendJson(400, { error: `Message is too long (max ${MAX_MESSAGE_CHARS} characters).` });
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.GIMINI_API;
  if (!apiKey) {
    return sendJson(500, { error: 'Server missing GEMINI_API_KEY configuration.' });
  }

  const promptText =
    rawMessage || 'Please inspect the attached file(s) and explain or help improve them for Pytml.';
  const currentParts = [...attachmentParts, { text: promptText }];
  const contents = buildConversationContents(body.history, currentParts);
  const wantStream = body.stream === true;

  const ai = getAiClient(apiKey);
  const modelName = 'gemini-4-hydrogen';
  const genParams = {
    model: modelName,
    contents,
    config: {
      systemInstruction: SYSTEM_PROMPT,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }
    }
  };

  if (wantStream) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      ...corsHeaders
    });
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const writeEvent = (obj) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(obj)}\n\n`);
      }
    };

    try {
      const stream = await ai.models.generateContentStream(genParams);
      let emittedAny = false;
      for await (const chunk of stream) {
        const delta = chunk?.text;
        if (delta) {
          emittedAny = true;
          writeEvent({ delta });
        }
      }
      if (!emittedAny) {
        writeEvent({ delta: 'No response generated.' });
      }
      writeEvent({ done: true });
      return res.end();
    } catch (err) {
      console.error('Gemini stream error:', err);
      writeEvent({ error: formatGeminiError(err) });
      return res.end();
    }
  }

  try {
    const response = await ai.models.generateContent(genParams);
    const reply = response?.text || 'No response generated.';
    return sendJson(200, { reply });
  } catch (err) {
    console.error('Gemini chat error:', err);
    return sendJson(502, {
      error: formatGeminiError(err)
    });
  }
}

function formatGeminiError(err) {
  let rawMsg = err?.message || 'Unable to generate a response right now.';
  try {
    if (typeof rawMsg === 'string' && rawMsg.trim().startsWith('{')) {
      const parsed = JSON.parse(rawMsg);
      if (parsed?.error?.message) rawMsg = parsed.error.message;
    }
  } catch (_) {}
  const status = err?.status || err?.code;
  if (status === 403 || status === 400 || /API key/i.test(rawMsg)) {
    return `${rawMsg} Please check your API key in Settings > Secrets.`;
  }
  if (status === 429) {
    return 'Rate limit or quota reached. Please try again in a moment.';
  }
  return rawMsg;
}
