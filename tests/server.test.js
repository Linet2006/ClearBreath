import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../src/config/env.js';
import { createAppServer } from '../src/server/httpServer.js';

async function withServer(run) {
  const server = createAppServer({ ...config, groqApiKey: '', geminiApiKey: '' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('GET /api/health and /api/locations return 200 with security headers', async () => {
  await withServer(async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'ok');

    const locRes = await fetch(`${baseUrl}/api/locations`);
    assert.equal(locRes.status, 200);
    const locJson = await locRes.json();
    assert.ok(Array.isArray(locJson.locations) && locJson.locations.length >= 6);
  });
});

test('POST /api/plan and POST /api/chat return tailored responses and reject bad input', async () => {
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

    const badChat = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '' })
    });
    assert.equal(badChat.status, 400);
  });
});

test('Static serving delivers index.html, supports ETag 304, and blocks path traversal', async () => {
  await withServer(async (baseUrl) => {
    const indexRes = await fetch(`${baseUrl}/`);
    assert.equal(indexRes.status, 200);
    const etag = indexRes.headers.get('etag');
    assert.ok(etag);
    const html = await indexRes.text();
    assert.ok(html.includes('ClearBreath'));

    const cachedRes = await fetch(`${baseUrl}/`, {
      headers: { 'If-None-Match': etag }
    });
    assert.equal(cachedRes.status, 304);

    const traversalRes = await fetch(`${baseUrl}/../../package.json`);
    assert.ok(traversalRes.status === 403 || traversalRes.status === 404);
  });
});

test('API rate limiter returns 429 when request limit is exceeded', async () => {
  const server = createAppServer({
    ...config,
    groqApiKey: '',
    geminiApiKey: '',
    rateLimitWindowMs: 60000,
    rateLimitMaxRequests: 2
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    assert.equal((await fetch(`${baseUrl}/api/health`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/health`)).status, 200);
    const limited = await fetch(`${baseUrl}/api/health`);
    assert.equal(limited.status, 429);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
