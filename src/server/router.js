import { LOCATION_PROFILES } from '../data/airQualityData.js';
import { generateAssistantReply } from '../engine/assistantEngine.js';
import { generateTailoredPlan } from '../engine/planGenerator.js';
import { validateChatPayload, validateInterventionIds, validateProfileInput } from './validators.js';

// Pre-serialize immutable locations payload once for zero-allocation GET /api/locations responses.
const LOCATIONS_RESPONSE_BUF = Buffer.from(
  JSON.stringify({ locations: Object.values(LOCATION_PROFILES) }),
  'utf8'
);

/**
 * Sends a JSON response with proper headers.
 * @param {import('node:http').ServerResponse} res
 * @param {number} statusCode
 * @param {unknown} payload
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
 * Reads and parses a JSON request body with strict byte limits.
 * @param {import('node:http').IncomingMessage} req
 * @param {number} maxBytes
 * @returns {Promise<object>} Parsed JSON object.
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
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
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
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {string} pathname
 * @param {object} config
 * @returns {Promise<boolean>} True if a route matched.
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
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'Content-Length': String(LOCATIONS_RESPONSE_BUF.length)
    });
    res.end(LOCATIONS_RESPONSE_BUF);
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

    sendJson(res, 200, generateTailoredPlan(profileRes.value, interventionsRes.value));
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
