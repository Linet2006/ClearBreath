import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { config as defaultConfig } from '../config/env.js';
import { handleApiRoute, sendJson } from './router.js';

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
const MAX_RATE_LIMIT_IPS = 2000;

/**
 * O(1) time and memory fixed-window rate limiter keyed by client IP.
 */
class RateLimiter {
  constructor(windowMs, maxRequests) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.buckets = new Map();
  }

  /**
   * Checks and records a single request from clientIp.
   * @param {string} clientIp
   * @returns {boolean} True if allowed, false if rate-limited.
   */
  allow(clientIp) {
    const now = Date.now();
    let bucket = this.buckets.get(clientIp);

    if (!bucket || now >= bucket.resetAt) {
      if (this.buckets.size >= MAX_RATE_LIMIT_IPS) {
        this.pruneExpired(now);
      }
      bucket = { count: 1, resetAt: now + this.windowMs };
      this.buckets.set(clientIp, bucket);
      return true;
    }

    if (bucket.count >= this.maxRequests) {
      return false;
    }

    bucket.count += 1;
    return true;
  }

  pruneExpired(now) {
    for (const [key, bucket] of this.buckets.entries()) {
      if (now >= bucket.resetAt) {
        this.buckets.delete(key);
      }
    }
  }
}

/**
 * Applies strict HTTP security headers to every response.
 */
function applySecurityHeaders(res) {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
}

/**
 * Loads a static asset from memory cache (or reads, hashes, and optionally gzips once).
 */
async function getStaticAsset(resolved, cache) {
  const cached = cache.get(resolved);
  if (cached) {
    return cached;
  }

  const stat = await fs.stat(resolved);
  if (!stat.isFile()) {
    return null;
  }

  const ext = path.extname(resolved).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const raw = await fs.readFile(resolved);
  const etag = `W/"${crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 16)}"`;
  const gzipped = COMPRESSIBLE_EXTS.has(ext) && raw.length >= 256 ? zlib.gzipSync(raw) : null;

  const entry = { contentType, raw, gzipped, etag };
  if (cache.size < 100) {
    cache.set(resolved, entry);
  }
  return entry;
}

/**
 * Serves static files from publicDir with path traversal protection, ETag 304, and gzip.
 */
async function serveStatic(req, res, pathname, publicDir, assetCache) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(publicDir, '.' + safePath);
  const rootWithSep = publicDir.endsWith(path.sep) ? publicDir : publicDir + path.sep;

  if (!resolved.startsWith(rootWithSep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  try {
    const asset = await getStaticAsset(resolved, assetCache);
    if (!asset) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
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
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

/**
 * Creates the configured Node HTTP server (without binding a port yet, for clean testing).
 * @param {object} [customConfig]
 * @returns {http.Server}
 */
export function createAppServer(customConfig = defaultConfig) {
  const limiter = new RateLimiter(
    customConfig.rateLimitWindowMs,
    customConfig.rateLimitMaxRequests
  );
  const assetCache = new Map();

  return http.createServer(async (req, res) => {
    applySecurityHeaders(res);

    try {
      const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(parsedUrl.pathname);

      if (pathname.startsWith('/api/')) {
        if (!limiter.allow(getClientIp(req))) {
          sendJson(res, 429, { error: 'Too many requests. Please wait a moment.' });
          return;
        }

        const handled = await handleApiRoute(req, res, pathname, customConfig);
        if (!handled) {
          sendJson(res, 404, { error: 'API endpoint not found.' });
        }
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      await serveStatic(req, res, pathname, customConfig.publicDir, assetCache);
    } catch (err) {
      const status = err?.statusCode || 500;
      const message = status >= 500 ? 'Internal server error.' : err.message;
      if (!res.headersSent) {
        sendJson(res, status, { error: message });
      }
    }
  });
}
