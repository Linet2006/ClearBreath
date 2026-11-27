import { LOCATION_PROFILES, estimatePm25FromAqi, getAqiBand } from '../data/airQualityData.js';

const PRESET_CITY_TOKENS = Object.freeze(
  Object.entries(LOCATION_PROFILES)
    .filter(([id]) => id !== 'custom')
    .map(([id, loc]) => ({ id, cityToken: loc.name.split(',')[0].toLowerCase() }))
);

/**
 * Clamps a numeric value to [min, max] and returns fallback if not finite.
 * @param {unknown} value - Input numeric candidate.
 * @param {number} min - Lower inclusive bound.
 * @param {number} max - Upper inclusive bound.
 * @param {number} fallback - Default value when input is invalid.
 * @returns {number} Clamped integer.
 */
function clampInt(value, min, max, fallback) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Resolves a normalized user profile by merging defaults, city presets, and user overrides.
 * Avoids leaking a previous preset's city-specific notes when a custom city name is typed.
 * @param {object} [rawProfile={}] - User-provided profile fields.
 * @returns {object} Normalized profile.
 */
export function normalizeProfile(rawProfile = {}) {
  let locationId = rawProfile.locationId && LOCATION_PROFILES[rawProfile.locationId]
    ? rawProfile.locationId
    : 'delhi-ncr';

  const customName = rawProfile.customCityName?.trim() || '';
  if (customName) {
    const lowerCustom = customName.toLowerCase();
    const matched = PRESET_CITY_TOKENS.find((entry) => lowerCustom.includes(entry.cityToken));
    if (matched) {
      locationId = matched.id;
    } else if (!lowerCustom.includes(LOCATION_PROFILES[locationId].name.split(',')[0].toLowerCase())) {
      locationId = 'custom';
    }
  }

  const preset = LOCATION_PROFILES[locationId];
  const aqi = clampInt(rawProfile.aqi, 10, 500, preset.aqi);
  const pm25 = typeof rawProfile.pm25 === 'number' && !Number.isNaN(rawProfile.pm25)
    ? Math.max(2, Math.round(rawProfile.pm25))
    : (locationId === 'custom' || rawProfile.aqi !== undefined ? estimatePm25FromAqi(aqi) : preset.pm25);

  const sensitivities = Array.isArray(rawProfile.sensitivities) && rawProfile.sensitivities.length > 0
    ? rawProfile.sensitivities
    : ['children'];

  return {
    locationId,
    locationName: customName || preset.name,
    aqi,
    pm25,
    aqiBand: getAqiBand(aqi),
    inversionWindow: preset.inversionWindow,
    bestVentilationWindow: preset.bestVentilationWindow,
    dominantPollutant: preset.dominantPollutant,
    winterNotes: preset.winterNotes,
    householdSize: clampInt(Number(rawProfile.householdSize), 1, 12, 4),
    outdoorMinutes: clampInt(rawProfile.outdoorMinutes, 0, 720, 45),
    lifestyleNotes: (rawProfile.lifestyleNotes || '').trim(),
    sensitivities,
    commute: rawProfile.commute || 'car_solo',
    homeType: rawProfile.homeType || 'standard_apartment',
    heatingCooking: rawProfile.heatingCooking || 'gas_stove',
    budget: rawProfile.budget || 'low_cost'
  };
}

/**
 * Selects the default recommended intervention IDs tailored to the user's profile.
 * @param {object} profile - Normalized user profile.
 * @returns {string[]} Recommended intervention IDs.
 */
export function getRecommendedInterventionIds(profile) {
  const ids = ['hepa_clean_room', 'smart_ventilation', 'wet_mopping_sealing'];

  if (profile.aqi >= 120) {
    ids.push('n95_peak_commute', 'off_peak_errands');
  }
  if (profile.heatingCooking === 'gas_stove' || profile.heatingCooking === 'wood_biomass') {
    ids.push('clean_cooking_exhaust');
  }
  if (profile.commute === 'car_solo') {
    ids.push('transit_carpool_shift');
  }
  if (profile.heatingCooking === 'wood_biomass' || profile.aqi >= 150) {
    ids.push('no_wood_no_idle');
  }

  return [...new Set(ids)];
}
