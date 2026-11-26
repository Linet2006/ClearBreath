import { LOCATION_PROFILES } from '../data/airQualityData.js';
import { generateAssistantReply } from '../engine/assistantEngine.js';
import { generateTailoredPlan } from '../engine/planGenerator.js';
import { validateChatPayload, validateInterventionIds, validateProfileInput } from './validators.js';

/**
 * Sends a JSON response with proper headers.
 */
export function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

/**
 * Reads and parses a JSON request body with strict size limits.
 */
export function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let totalBytes = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        reject(Object.assign(new Error('Request payload too large.'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload.'), { statusCode: 400 }));
      }
    });

    req.on('error', () => {
      reject(Object.assign(new Error('Failed to read request body.'), { statusCode: 400 }));
    });
  });
}

/**
 * Handles all /api/* routes.
 */
export async function handleApiRoute(req, res, pathname, config) {
  if (req.method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, {
      status: 'ok',
      service: 'clearbreath-winter-smog-assistant',
      groqConfigured: Boolean(config.groqApiKey),
      geminiConfigured: Boolean(config.geminiApiKey),
      timestamp: new Date().toISOString()
    });
    return true;
  }

  if (req.method === 'GET' && pathname === '/api/locations') {
    sendJson(res, 200, {
      locations: Object.values(LOCATION_PROFILES)
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/plan') {
    const body = await readJsonBody(req, config.maxBodyBytes);
    const profileRes = validateProfileInput(body?.profile);
    if (!profileRes.ok) {
      sendJson(res, 400, { error: profileRes.error });
      return true;
    }
    const interventionsRes = validateInterventionIds(body?.activeInterventions);
    if (!interventionsRes.ok) {
      sendJson(res, 400, { error: interventionsRes.error });
      return true;
    }

    const plan = generateTailoredPlan(profileRes.value, interventionsRes.value);
    sendJson(res, 200, plan);
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/chat') {
    const body = await readJsonBody(req, config.maxBodyBytes);
    const chatRes = validateChatPayload(body);
    if (!chatRes.ok) {
      sendJson(res, 400, { error: chatRes.error });
      return true;
    }

    const rawHeaderKey = req.headers['x-gemini-api-key'];
    const apiKeyOverride = typeof rawHeaderKey === 'string' ? rawHeaderKey.trim().slice(0, 128) : '';

    const result = await generateAssistantReply({
      ...chatRes.value,
      apiKeyOverride
    });
    sendJson(res, 200, result);
    return true;
  }

  return false;
}
