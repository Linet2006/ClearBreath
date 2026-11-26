import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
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

/**
 * Simple in-memory sliding-window rate limiter keyed by client IP.
 */
class RateLimiter {
  constructor(windowMs, maxRequests) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.hits = new Map();
  }

  allow(ip) {
    const now = Date.now();
    const windowStart = now - this.windowMs;
    const timestamps = (this.hits.get(ip) || []).filter((ts) => ts > windowStart);

    if (timestamps.length >= this.maxRequests) {
      this.hits.set(ip, timestamps);
      return false;
    }

    timestamps.push(now);
    this.hits.set(ip, timestamps);

    // Periodic pruning to prevent unbounded memory growth
    if (this.hits.size > 2000) {
      for (const [key, list] of this.hits.entries()) {
        if (list.every((ts) => ts <= windowStart)) {
          this.hits.delete(key);
        }
      }
    }
    return true;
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
 * Serves static files from publicDir with path traversal protection.
 */
async function serveStatic(res, pathname, publicDir) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const resolved = path.resolve(publicDir, '.' + safePath);
  const rootWithSep = publicDir.endsWith(path.sep) ? publicDir : publicDir + path.sep;

  if (!resolved.startsWith(rootWithSep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = await fs.readFile(resolved);

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache'
    });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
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

  return http.createServer(async (req, res) => {
    applySecurityHeaders(res);

    try {
      const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(parsedUrl.pathname);

      if (pathname.startsWith('/api/')) {
        const forwarded = req.headers['x-forwarded-for'];
        const clientIp = (typeof forwarded === 'string' && forwarded.split(',')[0].trim())
          || req.socket.remoteAddress
          || 'unknown';
        if (!limiter.allow(clientIp)) {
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

      await serveStatic(res, pathname, customConfig.publicDir);
    } catch (err) {
      const status = err?.statusCode || 500;
      const message = status >= 500 ? 'Internal server error.' : err.message;
      if (!res.headersSent) {
        sendJson(res, status, { error: message });
      }
    }
  });
}
