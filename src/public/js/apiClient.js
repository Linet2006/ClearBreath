/**
 * Lightweight, timeout-safe API client for ClearBreath backend endpoints.
 */

const REQUEST_TIMEOUT_MS = 12000;

async function requestJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || `Request failed (${response.status})`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export function fetchLocations() {
  return requestJson('/api/locations', { method: 'GET' });
}

export function fetchTailoredPlan(profile, activeInterventions) {
  return requestJson('/api/plan', {
    method: 'POST',
    body: JSON.stringify({ profile, activeInterventions })
  });
}

export function sendChatMessage({ message, profile, activeInterventions, history, geminiApiKey }) {
  const headers = geminiApiKey ? { 'x-gemini-api-key': geminiApiKey } : {};
  return requestJson('/api/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, profile, activeInterventions, history })
  });
}
