import { INTERVENTION_CATALOG, LOCATION_PROFILES } from '../data/airQualityData.js';

const VALID_COMMUTES = new Set(['car_solo', 'public_transit', 'walk_bike', 'remote_wfh']);
const VALID_HOME_TYPES = new Set(['standard_apartment', 'drafty_older', 'modern_sealed']);
const VALID_HEATING = new Set(['gas_stove', 'electric_induction', 'wood_biomass']);
const VALID_BUDGETS = new Set(['zero_cost', 'low_cost', 'flexible']);
const VALID_SENSITIVITIES = new Set(['children', 'seniors', 'asthma', 'pregnant', 'general_adult']);
const VALID_INTERVENTION_IDS = new Set(INTERVENTION_CATALOG.map((item) => item.id));
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

/**
 * Sanitizes a short plain-text string by stripping control characters and clamping length.
 * @param {unknown} value - Raw user input.
 * @param {number} [maxLen=400] - Maximum permitted character length.
 * @returns {string} Sanitized text.
 */
export function sanitizeText(value, maxLen = 400) {
  if (typeof value !== 'string') return '';
  return value.replace(CONTROL_CHARS_RE, ' ').trim().slice(0, maxLen);
}

/**
 * Validates and rounds an optional bounded integer input.
 * @param {unknown} raw - Raw input value.
 * @param {object} opts - Validation bounds and fallback.
 * @param {number} opts.min - Minimum allowed integer.
 * @param {number} opts.max - Maximum allowed integer.
 * @param {number|undefined} opts.fallback - Default value when input is omitted.
 * @param {string} opts.label - Human-readable field label for error reporting.
 * @returns {{ ok: boolean, value?: number|undefined, error?: string }} Validation result.
 */
export function validateIntRange(raw, { min, max, fallback, label }) {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: fallback };
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return { ok: false, error: `${label} must be between ${min} and ${max}.` };
  }
  return { ok: true, value: Math.round(parsed) };
}

/**
 * Validates and normalizes an incoming profile payload.
 * @param {unknown} raw - Raw profile payload.
 * @returns {{ ok: boolean, value?: object, error?: string }} Validation result.
 */
export function validateProfileInput(raw) {
  if (raw !== undefined && (typeof raw !== 'object' || raw === null || Array.isArray(raw))) {
    return { ok: false, error: 'Profile must be a JSON object.' };
  }

  const input = raw || {};
  const locationId = typeof input.locationId === 'string' && LOCATION_PROFILES[input.locationId]
    ? input.locationId
    : 'delhi-ncr';

  const aqiCheck = validateIntRange(input.aqi, {
    min: 0,
    max: 500,
    fallback: undefined,
    label: 'AQI'
  });
  if (!aqiCheck.ok) return aqiCheck;

  const householdCheck = validateIntRange(input.householdSize, {
    min: 1,
    max: 20,
    fallback: 4,
    label: 'Household size'
  });
  if (!householdCheck.ok) return householdCheck;

  const outdoorCheck = validateIntRange(input.outdoorMinutes, {
    min: 0,
    max: 720,
    fallback: 45,
    label: 'Daily outdoor/commute minutes'
  });
  if (!outdoorCheck.ok) return outdoorCheck;

  const sensitivities = Array.isArray(input.sensitivities)
    ? input.sensitivities.filter((item) => typeof item === 'string' && VALID_SENSITIVITIES.has(item))
    : ['children'];

  return {
    ok: true,
    value: {
      locationId,
      customCityName: sanitizeText(input.customCityName, 100),
      aqi: aqiCheck.value,
      householdSize: householdCheck.value,
      outdoorMinutes: outdoorCheck.value,
      lifestyleNotes: sanitizeText(input.lifestyleNotes, 240),
      sensitivities: sensitivities.length > 0 ? [...new Set(sensitivities)] : ['general_adult'],
      commute: VALID_COMMUTES.has(input.commute) ? input.commute : 'car_solo',
      homeType: VALID_HOME_TYPES.has(input.homeType) ? input.homeType : 'standard_apartment',
      heatingCooking: VALID_HEATING.has(input.heatingCooking) ? input.heatingCooking : 'gas_stove',
      budget: VALID_BUDGETS.has(input.budget) ? input.budget : 'low_cost'
    }
  };
}

/**
 * Validates an optional array of intervention IDs.
 * @param {unknown} rawIds - Raw intervention ID list.
 * @returns {{ ok: boolean, value?: string[]|null, error?: string }} Validation result.
 */
export function validateInterventionIds(rawIds) {
  if (rawIds === undefined || rawIds === null) {
    return { ok: true, value: null };
  }
  if (!Array.isArray(rawIds)) {
    return { ok: false, error: 'activeInterventions must be an array of strings.' };
  }
  const filtered = rawIds.filter((id) => typeof id === 'string' && VALID_INTERVENTION_IDS.has(id));
  return { ok: true, value: [...new Set(filtered)] };
}

/**
 * Validates a chat request payload.
 * @param {unknown} body - Parsed JSON body.
 * @returns {{ ok: boolean, value?: object, error?: string }} Validation result.
 */
export function validateChatPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const message = sanitizeText(body.message, 1000);
  if (!message) {
    return { ok: false, error: 'Message is required and cannot be empty.' };
  }

  const profileResult = validateProfileInput(body.profile);
  if (!profileResult.ok) return profileResult;

  const interventionsResult = validateInterventionIds(body.activeInterventions);
  if (!interventionsResult.ok) return interventionsResult;

  const history = Array.isArray(body.history)
    ? body.history
      .slice(-10)
      .filter((t) => t && typeof t === 'object' && (t.role === 'user' || t.role === 'assistant'))
      .map((t) => ({ role: t.role, content: sanitizeText(t.content, 1200) }))
      .filter((t) => t.content.length > 0)
    : [];

  return {
    ok: true,
    value: {
      message,
      profile: profileResult.value,
      activeInterventions: interventionsResult.value,
      history
    }
  };
}
