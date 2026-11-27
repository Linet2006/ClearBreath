/**
 * Lightweight, timeout-safe API client for ClearBreath backend endpoints.
 */

const REQUEST_TIMEOUT_MS = 12000;

async function parseJsonSafe(response) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return {};
  }
  const raw = await response.text();
  if (!raw) {
    return {};
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON response (${err.message})`);
  }
}

/**
 * Executes a JSON fetch with automatic timeout and optional external AbortSignal.
 * @param {string} url - Endpoint URL.
 * @param {RequestInit & { externalSignal?: AbortSignal }} [options={}] - Fetch options.
 * @returns {Promise<object>} Parsed JSON payload.
 */
async function requestJson(url, options = {}) {
  const { externalSignal, ...fetchOptions } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(fetchOptions.headers || {})
      }
    });

    const data = await parseJsonSafe(response);
    if (!response.ok) {
      throw new Error(data.error || `Request failed (${response.status})`);
    }
    return data;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Fetches available winter-smog preset locations.
 * @returns {Promise<{ locations: Array<object> }>}
 */
export function fetchLocations() {
  return requestJson('/api/locations', { method: 'GET' });
}

/**
 * Fetches a tailored winter-smog plan and quantified impact breakdown.
 * @param {object} profile - Household/location profile.
 * @param {string[]|null} activeInterventions - Active intervention IDs.
 * @param {AbortSignal} [signal] - Optional abort signal for superseding stale requests.
 * @returns {Promise<object>}
 */
export function fetchTailoredPlan(profile, activeInterventions, signal) {
  return requestJson('/api/plan', {
    method: 'POST',
    externalSignal: signal,
    body: JSON.stringify({ profile, activeInterventions })
  });
}

/**
 * Sends a conversational message to the ClearBreath GenAI assistant.
 * @param {object} params - Message, profile, active interventions, and history.
 * @returns {Promise<object>}
 */
export function sendChatMessage({ message, profile, activeInterventions, history }) {
  return requestJson('/api/chat', {
    method: 'POST',
    body: JSON.stringify({ message, profile, activeInterventions, history })
  });
}
