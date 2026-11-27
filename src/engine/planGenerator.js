import { INTERVENTION_CATALOG } from '../data/airQualityData.js';
import { buildIndoorHacks, buildSustainableAlternatives } from './hacksAndSwapsBuilder.js';
import { calculateImpact } from './impactCalculator.js';
import { getRecommendedInterventionIds, normalizeProfile } from './profileNormalizer.js';
import { buildDailyRoutine } from './routineBuilder.js';

export { getRecommendedInterventionIds, normalizeProfile };

const PLAN_CACHE = new Map();
const MAX_PLAN_CACHE_ENTRIES = 200;

/**
 * Generates a complete, tailored winter-smog action plan with bounded LRU memoization.
 * @param {object} [rawProfile={}] - Raw user profile.
 * @param {string[]|null} [selectedInterventions=null] - Optional custom intervention IDs.
 * @param {number} [maxCacheEntries=MAX_PLAN_CACHE_ENTRIES] - Cache capacity limit.
 * @returns {object} Tailored daily routine, indoor hacks, sustainable alternatives, and impact.
 */
export function generateTailoredPlan(
  rawProfile = {},
  selectedInterventions = null,
  maxCacheEntries = MAX_PLAN_CACHE_ENTRIES
) {
  const profile = normalizeProfile(rawProfile);
  const activeIds = Array.isArray(selectedInterventions)
    ? [...new Set(selectedInterventions)]
    : getRecommendedInterventionIds(profile);

  const cacheKey = JSON.stringify([
    profile.locationId,
    profile.locationName,
    profile.aqi,
    profile.pm25,
    profile.householdSize,
    profile.outdoorMinutes,
    profile.lifestyleNotes,
    profile.sensitivities,
    profile.commute,
    profile.homeType,
    profile.heatingCooking,
    profile.budget,
    activeIds
  ]);

  const cached = PLAN_CACHE.get(cacheKey);
  if (cached) {
    PLAN_CACHE.delete(cacheKey);
    PLAN_CACHE.set(cacheKey, cached);
    return cached;
  }

  const plan = {
    profile,
    activeInterventionIds: activeIds,
    interventions: INTERVENTION_CATALOG,
    impact: calculateImpact(profile, activeIds),
    dailyRoutine: buildDailyRoutine(profile),
    indoorHacks: buildIndoorHacks(profile),
    sustainableAlternatives: buildSustainableAlternatives(profile)
  };

  while (PLAN_CACHE.size >= maxCacheEntries) {
    const oldestKey = PLAN_CACHE.keys().next().value;
    PLAN_CACHE.delete(oldestKey);
  }
  PLAN_CACHE.set(cacheKey, plan);
  return plan;
}
