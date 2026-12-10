// CLI to seal external .py files or HTML <py sealed="login.py"> tags into encrypted .pysec bundles
// (or inline data-seal attributes) for zero-server static hosting.
//
// Usage:
//   node tools/seal.mjs login.py [login.pysec] [--key=secret] [--portable] [--strip]
//   node tools/seal.mjs index.html [--key=secret] [--portable] [--inline] [--strip]
//   node tools/seal.mjs dist/ [--key=secret] [--portable] [--inline] [--strip]
import { readFile, writeFile, stat, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

const args = process.argv.slice(2);
const positional = [];
let key = '';
let portable = false;
let inlineMode = false;
let stripMode = false;

for (const a of args) {
  if (a.startsWith('--key=')) key = a.slice(6);
  else if (a === '--portable') portable = true;
  else if (a === '--inline') inlineMode = true;
  else if (a === '--strip') stripMode = true;
  else positional.push(a);
}

if (!positional[0]) {
  console.error('Usage: node tools/seal.mjs <input.py | page.html | dir> [output.pysec] [--key=secret] [--portable] [--inline] [--strip]');
  process.exit(1);
}

const runtimeSrc = await readFile(new URL('../src/pytml-runtime.js', import.meta.url), 'utf8');
const sandbox = {
  crypto: globalThis.crypto,
  TextEncoder,
  TextDecoder,
  Uint8Array,
  Math,
  JSON,
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  setTimeout,
  clearTimeout
};
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
vm.runInNewContext(runtimeSrc, sandbox);

const SEALED_TAG_RE = /(<(?:py\d*|script)\b[^>]*\bsealed\s*=\s*(["'])([^"']+)\2[^>]*>)/gi;
const ATTR_KEY_RE = /\b(?:data-key|key)\s*=\s*(["'])([^"']*)\1/i;

async function sealFileToJson(pyPath, passKey) {
  const source = await readFile(pyPath, 'utf8');
  return await sandbox.Pytml.seal(source, { key: passKey || '', portable });
}

async function processHtmlFile(htmlPath) {
  const original = await readFile(htmlPath, 'utf8');
  const htmlDir = path.dirname(htmlPath);
  const sealedFiles = new Set();
  const matches = [...original.matchAll(SEALED_TAG_RE)];
  if (!matches.length) return 0;

  let updated = '';
  let cursor = 0;
  let count = 0;

  for (const m of matches) {
    const tag = m[1];
    const target = m[3].trim();
    const start = m.index;
    updated += original.slice(cursor, start);
    cursor = start + tag.length;

    if (!target || target.startsWith('{') || /^https?:/i.test(target)) {
      updated += tag;
      continue;
    }

    const cleanRel = target.split(/[?#]/)[0];
    const resolvedInput = path.resolve(htmlDir, cleanRel);
    const pyCandidate = /\.pysec$/i.test(resolvedInput)
      ? resolvedInput.replace(/\.pysec$/i, '.py')
      : resolvedInput;

    let srcPath = null;
    try {
      await stat(pyCandidate);
      srcPath = pyCandidate;
    } catch {
      try {
        await stat(resolvedInput);
        srcPath = resolvedInput;
      } catch {}
    }

    if (!srcPath || /\.pysec$/i.test(srcPath)) {
      updated += tag;
      continue;
    }

    const tagKeyMatch = tag.match(ATTR_KEY_RE);
    const effectiveKey = key || (tagKeyMatch ? tagKeyMatch[2] : '');
    const sealedJson = await sealFileToJson(srcPath, effectiveKey);

    if (inlineMode) {
      const escaped = sealedJson.replace(/'/g, '&#39;');
      const cleanedTag = tag
        .replace(/\s+\bdata-seal(?:ed)?\s*=\s*(["'])[\s\S]*?\1/gi, '')
        .replace(/>$/, ` data-seal='${escaped}'>`);
      updated += cleanedTag;
      console.log(`Inline-sealed ${path.relative(process.cwd(), srcPath)} -> ${path.relative(process.cwd(), htmlPath)}`);
    } else {
      const outPath = srcPath.replace(/\.py$/i, '') + '.pysec';
      await writeFile(outPath, sealedJson, 'utf8');
      updated += tag;
      console.log(`Sealed ${path.relative(process.cwd(), srcPath)} -> ${path.relative(process.cwd(), outPath)} (${sealedJson.length} bytes)`);
    }
    sealedFiles.add(srcPath);
    count += 1;
  }

  updated += original.slice(cursor);
  if (inlineMode && updated !== original) {
    await writeFile(htmlPath, updated, 'utf8');
  }
  if (stripMode) {
    for (const fileToStrip of sealedFiles) {
      await unlink(fileToStrip);
      console.log(`Stripped plaintext source ${path.relative(process.cwd(), fileToStrip)}`);
    }
  }
  return count;
}

async function walkHtml(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  let total = 0;
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await walkHtml(full);
    else if (/\.html?$/i.test(entry.name)) total += await processHtmlFile(full);
  }
  return total;
}

const targetPath = path.resolve(positional[0]);
const info = await stat(targetPath);

if (info.isDirectory()) {
  const sealedCount = await walkHtml(targetPath);
  console.log(`Done: sealed ${sealedCount} HTML <py sealed="..."> target(s) in ${path.relative(process.cwd(), targetPath) || '.'}`);
} else if (/\.html?$/i.test(targetPath)) {
  const sealedCount = await processHtmlFile(targetPath);
  console.log(`Done: sealed ${sealedCount} <py sealed="..."> target(s) in ${path.relative(process.cwd(), targetPath)}`);
} else {
  const outputPath = path.resolve(positional[1] || targetPath.replace(/\.py$/i, '') + '.pysec');
  const sealedJson = await sealFileToJson(targetPath, key);
  await writeFile(outputPath, sealedJson, 'utf8');
  console.log(`Sealed ${path.relative(process.cwd(), targetPath)} -> ${path.relative(process.cwd(), outputPath)} (${sealedJson.length} bytes)`);
  if (stripMode && path.resolve(outputPath) !== path.resolve(targetPath)) {
    await unlink(targetPath);
    console.log(`Stripped plaintext source ${path.relative(process.cwd(), targetPath)}`);
  }
}
