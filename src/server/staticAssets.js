import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
});

const COMPRESSIBLE_EXTS = new Set(['.html', '.css', '.js', '.json', '.svg']);
const MIN_GZIP_BYTES = 256;
const MAX_CACHE_ENTRIES = 100;

/**
 * Loads a static asset from memory cache or reads, hashes (SHA-256), and compresses once.
 * @param {string} resolvedPath - Validated absolute file path.
 * @param {Map<string, object>} cache - Bounded asset cache.
 * @returns {Promise<object|null>} Cached asset metadata or null if not a regular file.
 */
export async function getStaticAsset(resolvedPath, cache) {
  const cached = cache.get(resolvedPath);
  if (cached) {
    return cached;
  }

  const stat = await fs.stat(resolvedPath);
  if (!stat.isFile()) {
    return null;
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const raw = await fs.readFile(resolvedPath);
  const digest = crypto.createHash('sha256').update(raw).digest('base64url').slice(0, 16);
  const etag = `W/"${digest}"`;
  const gzipped = COMPRESSIBLE_EXTS.has(ext) && raw.length >= MIN_GZIP_BYTES
    ? zlib.gzipSync(raw)
    : null;

  const entry = { contentType, raw, gzipped, etag };
  if (cache.size < MAX_CACHE_ENTRIES) {
    cache.set(resolvedPath, entry);
  }
  return entry;
}

function sendPlainError(res, statusCode, message) {
  res.writeHead(statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(message);
}

/**
 * Serves static files from publicDir with path traversal protection, ETag 304, and gzip.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {string} pathname - Decoded URL pathname.
 * @param {string} publicDir - Absolute path to static assets root.
 * @param {Map<string, object>} assetCache - In-memory asset cache.
 */
export async function serveStatic(req, res, pathname, publicDir, assetCache) {
  if (pathname.includes('\0')) {
    sendPlainError(res, 400, 'Bad Request');
    return;
  }

  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(publicDir, '.' + safePath);
  const rootWithSep = publicDir.endsWith(path.sep) ? publicDir : publicDir + path.sep;

  if (!resolved.startsWith(rootWithSep)) {
    sendPlainError(res, 403, 'Forbidden');
    return;
  }

  let asset;
  try {
    asset = await getStaticAsset(resolved, assetCache);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      sendPlainError(res, 404, 'Not Found');
      return;
    }
    sendPlainError(res, 500, 'Failed to load asset');
    return;
  }

  if (!asset) {
    sendPlainError(res, 404, 'Not Found');
    return;
  }

  if (req.headers['if-none-match'] === asset.etag) {
    res.writeHead(304, {
      ETag: asset.etag,
      'Cache-Control': 'public, max-age=0, must-revalidate'
    });
    res.end();
    return;
  }

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const useGzip = Boolean(asset.gzipped) && /\bgzip\b/i.test(acceptEncoding);
  const body = useGzip ? asset.gzipped : asset.raw;

  const headers = {
    'Content-Type': asset.contentType,
    'Content-Length': String(body.length),
    ETag: asset.etag,
    'Cache-Control': 'public, max-age=0, must-revalidate',
    Vary: 'Accept-Encoding'
  };
  if (useGzip) {
    headers['Content-Encoding'] = 'gzip';
  }

  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}
