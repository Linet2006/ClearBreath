import http from 'node:http';
import { config as defaultConfig } from '../config/env.js';
import { RateLimiter } from './rateLimiter.js';
import { handleApiRoute, sendJson } from './router.js';
import { serveStatic } from './staticAssets.js';

const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin'
});

function applySecurityHeaders(res) {
  for (const [header, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(header, value);
  }
}

function getClientIp(req, trustProxy) {
  if (trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim();
    }
  }
  return req.socket.remoteAddress || 'unknown';
}

function parsePathname(rawUrl, hostHeader) {
  try {
    const parsedUrl = new URL(rawUrl || '/', `http://${hostHeader || 'localhost'}`);
    return decodeURIComponent(parsedUrl.pathname);
  } catch {
    throw Object.assign(new Error('Malformed request URL.'), { statusCode: 400 });
  }
}

/**
 * Creates the configured Node HTTP server with strict timeouts, security headers, and rate limiting.
 * @param {object} [customConfig] - Optional runtime config override for tests.
 * @returns {http.Server} Configured HTTP server instance.
 */
export function createAppServer(customConfig = defaultConfig) {
  const limiter = new RateLimiter(
    customConfig.rateLimitWindowMs,
    customConfig.rateLimitMaxRequests
  );
  const assetCache = new Map();

  const server = http.createServer(async (req, res) => {
    applySecurityHeaders(res);

    try {
      const pathname = parsePathname(req.url, req.headers.host);

      if (pathname.startsWith('/api/')) {
        if (!limiter.allow(getClientIp(req, Boolean(customConfig.trustProxy)))) {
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
        if (status === 413) {
          res.setHeader('Connection', 'close');
        }
        sendJson(res, status, { error: message });
      }
    }
  });

  server.requestTimeout = customConfig.requestTimeoutMs || 15000;
  server.headersTimeout = customConfig.headersTimeoutMs || 10000;
  return server;
}
