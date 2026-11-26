const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const paths = require('../config/paths');

const EXT = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
const MIME = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp' };
const MAX_BYTES = 10 * 1024 * 1024;

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } };

async function download(url, logger) {
  const hash = crypto.createHash('sha1').update(url).digest('hex').slice(0, 16);
  const existing = EXT.map((e) => path.join(paths.imageCache, hash + e)).find(isFile);
  if (existing) return existing;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = MIME[type] || path.extname(new URL(url).pathname).toLowerCase();
    if (!EXT.includes(ext)) throw new Error(`not an image (${type || 'unknown type'})`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('image is larger than 10 MB');
    const file = path.join(paths.imageCache, hash + ext);
    fs.writeFileSync(file, buf);
    logger?.info(`Downloaded image ${url}`);
    return file;
  } finally {
    clearTimeout(timer);
  }
}

// raw: names / paths / URLs from Excel. Returns {files:[absolute paths], missing:[raw values]}
async function resolveImages(raw, imageDir, logger, extraDirs = []) {
  const dirs = [imageDir, ...extraDirs].filter(Boolean);
  dirs.push(...dirs.flatMap((d) => [path.join(d, 'images'), path.join(d, 'Images')]));
  const files = [];
  const missing = [];
  for (const item of raw) {
    try {
      let found = null;
      if (/^https?:\/\//i.test(item)) {
        found = await download(item, logger);
      } else {
        const candidates = path.isAbsolute(item) ? [item] : dirs.map((d) => path.join(d, item));
        for (const c of candidates) {
          if (isFile(c)) { found = c; break; }
          const withExt = EXT.map((e) => c + e).find(isFile);
          if (withExt) { found = withExt; break; }
        }
      }
      if (found && EXT.includes(path.extname(found).toLowerCase())) files.push(found);
      else missing.push(item);
    } catch (err) {
      logger?.warn(`Image "${item}" could not be prepared: ${err.message}`);
      missing.push(item);
    }
  }
  return { files, missing, searched: dirs };
}

module.exports = { resolveImages };
