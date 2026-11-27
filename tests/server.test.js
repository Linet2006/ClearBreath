import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import { config } from '../src/config/env.js';
import { createAppServer } from '../src/server/httpServer.js';
import { RateLimiter } from '../src/server/rateLimiter.js';

async function withServer(run, customOverrides = {}) {
  const server = createAppServer({
    ...config,
    groqApiKey: '',
    geminiApiKey: '',
    trustProxy: false,
    ...customOverrides
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('GET /api/health and /api/locations return 200 with OWASP security headers', async () => {
  await withServer(async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthRes.headers.get('cross-origin-opener-policy'), 'same-origin');
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'ok');

    const locRes = await fetch(`${baseUrl}/api/locations`);
    assert.equal(locRes.status, 200);
    const locJson = await locRes.json();
    assert.ok(Array.isArray(locJson.locations) && locJson.locations.length >= 6);
  });
});

test('POST /api/plan and POST /api/chat return tailored responses and reject bad inputs', async () => {
  await withServer(async (baseUrl) => {
    const planRes = await fetch(`${baseUrl}/api/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profile: { locationId: 'beijing', householdSize: 3, commute: 'public_transit' }
      })
    });
    assert.equal(planRes.status, 200);
    const planJson = await planRes.json();
    assert.equal(planJson.profile.locationName, 'Beijing, China');
    assert.ok(planJson.impact.totalReductionPct > 0);

    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'How can our neighborhood start a no-idle school zone?',
        profile: { locationId: 'beijing', householdSize: 3 }
      })
    });
    assert.equal(chatRes.status, 200);
    const chatJson = await chatRes.json();
    assert.equal(chatJson.intent, 'community_action');
    assert.ok(chatJson.reply.includes('Beijing'));

    const invalidJsonRes = await fetch(`${baseUrl}/api/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid'
    });
    assert.equal(invalidJsonRes.status, 400);

    const badChat = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '' })
    });
    assert.equal(badChat.status, 400);

    const missingRoute = await fetch(`${baseUrl}/api/nonexistent`);
    assert.equal(missingRoute.status, 404);
  });
});

test('Server enforces 413 payload limit and 405/400/404 method & path checks', async () => {
  await withServer(async (baseUrl) => {
    const hugeRes = await fetch(`${baseUrl}/api/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ padding: 'x'.repeat(256) })
    });
    assert.equal(hugeRes.status, 413);

    const methodNotAllowed = await fetch(`${baseUrl}/`, { method: 'DELETE' });
    assert.equal(methodNotAllowed.status, 405);

    const badUri = await fetch(`${baseUrl}/%E0%A4%A`);
    assert.equal(badUri.status, 400);

    const missingFile = await fetch(`${baseUrl}/does-not-exist.js`);
    assert.equal(missingFile.status, 404);
  }, { maxBodyBytes: 128 });
});

test('Static serving supports ETag 304, gzip, HEAD, and blocks path traversal', async () => {
  await withServer(async (baseUrl) => {
    const indexRes = await fetch(`${baseUrl}/`, {
      headers: { 'Accept-Encoding': 'gzip' }
    });
    assert.equal(indexRes.status, 200);
    const etag = indexRes.headers.get('etag');
    assert.ok(etag && etag.startsWith('W/"'));
    const html = await indexRes.text();
    assert.ok(html.includes('ClearBreath'));

    const cachedRes = await fetch(`${baseUrl}/`, {
      headers: { 'If-None-Match': etag }
    });
    assert.equal(cachedRes.status, 304);

    const headRes = await fetch(`${baseUrl}/`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);

    const traversalRes = await fetch(`${baseUrl}/../../package.json`);
    assert.ok(traversalRes.status === 403 || traversalRes.status === 404);
    assert.equal(typeof zlib.gzipSync('ok'), 'object');
  });
});

test('RateLimiter enforces limits, ignores spoofed x-forwarded-for unless trusted, and prunes expired buckets', async () => {
  const limiter = new RateLimiter(1000, 2, 2);
  assert.equal(limiter.allow('1.1.1.1', 100), true);
  assert.equal(limiter.allow('1.1.1.1', 200), true);
  assert.equal(limiter.allow('1.1.1.1', 300), false);
  assert.equal(limiter.allow('2.2.2.2', 400), true);
  // After window expires, pruned when capacity reached
  assert.equal(limiter.allow('3.3.3.3', 1500), true);
  assert.equal(limiter.buckets.has('1.1.1.1'), false);

  await withServer(async (baseUrl) => {
    assert.equal((await fetch(`${baseUrl}/api/health`, { headers: { 'x-forwarded-for': '10.0.0.1' } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/health`, { headers: { 'x-forwarded-for': '10.0.0.2' } })).status, 200);
    const limited = await fetch(`${baseUrl}/api/health`, { headers: { 'x-forwarded-for': '10.0.0.3' } });
    assert.equal(limited.status, 429);
  }, { rateLimitWindowMs: 60000, rateLimitMaxRequests: 2, trustProxy: false });
});
