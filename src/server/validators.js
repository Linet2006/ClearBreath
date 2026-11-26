import { INTERVENTION_CATALOG, LOCATION_PROFILES } from '../data/airQualityData.js';

const VALID_COMMUTES = new Set(['car_solo', 'public_transit', 'walk_bike', 'remote_wfh']);
const VALID_HOME_TYPES = new Set(['standard_apartment', 'drafty_older', 'modern_sealed']);
const VALID_HEATING = new Set(['gas_stove', 'electric_induction', 'wood_biomass']);
const VALID_BUDGETS = new Set(['zero_cost', 'low_cost', 'flexible']);
const VALID_SENSITIVITIES = new Set(['children', 'seniors', 'asthma', 'pregnant', 'general_adult']);
const VALID_INTERVENTION_IDS = new Set(INTERVENTION_CATALOG.map((item) => item.id));

/**
 * Sanitizes a short plain-text string by stripping control characters and clamping length.
 * @param {unknown} value
 * @param {number} maxLen
 * @returns {string}
 */
export function sanitizeText(value, maxLen = 400) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

/**
 * Validates and normalizes an incoming profile payload.
 * @param {unknown} raw
 * @returns {{ ok: boolean, value?: object, error?: string }}
 */
export function validateProfileInput(raw) {
  if (raw !== undefined && (typeof raw !== 'object' || raw === null || Array.isArray(raw))) {
    return { ok: false, error: 'Profile must be a JSON object.' };
  }

  const input = raw || {};
  const locationId = typeof input.locationId === 'string' && LOCATION_PROFILES[input.locationId]
    ? input.locationId
    : 'delhi-ncr';

  let aqi;
  if (input.aqi !== undefined && input.aqi !== null && input.aqi !== '') {
    const parsed = Number(input.aqi);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 500) {
      return { ok: false, error: 'AQI must be a number between 0 and 500.' };
    }
    aqi = Math.round(parsed);
  }

  let householdSize = 4;
  if (input.householdSize !== undefined) {
    const parsedSize = Number(input.householdSize);
    if (!Number.isFinite(parsedSize) || parsedSize < 1 || parsedSize > 20) {
      return { ok: false, error: 'Household size must be between 1 and 20.' };
    }
    householdSize = Math.round(parsedSize);
  }

  const sensitivities = Array.isArray(input.sensitivities)
    ? input.sensitivities.filter((item) => typeof item === 'string' && VALID_SENSITIVITIES.has(item))
    : ['children'];

  let outdoorMinutes = 45;
  if (input.outdoorMinutes !== undefined && input.outdoorMinutes !== null && input.outdoorMinutes !== '') {
    const parsedMinutes = Number(input.outdoorMinutes);
    if (!Number.isFinite(parsedMinutes) || parsedMinutes < 0 || parsedMinutes > 720) {
      return { ok: false, error: 'Daily outdoor/commute minutes must be between 0 and 720.' };
    }
    outdoorMinutes = Math.round(parsedMinutes);
  }

  return {
    ok: true,
    value: {
      locationId,
      customCityName: sanitizeText(input.customCityName, 100),
      aqi,
      householdSize,
      outdoorMinutes,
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
 * @param {unknown} rawIds
 * @returns {{ ok: boolean, value?: string[]|null, error?: string }}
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
 * @param {unknown} body
 * @returns {{ ok: boolean, value?: object, error?: string }}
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
  if (!profileResult.ok) {
    return profileResult;
  }

  const interventionsResult = validateInterventionIds(body.activeInterventions);
  if (!interventionsResult.ok) {
    return interventionsResult;
  }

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
