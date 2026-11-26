import { INTERVENTION_CATALOG, estimatePm25FromAqi } from '../data/airQualityData.js';

const WHO_24H_PM25_GUIDELINE = 15; // µg/m³ (WHO 2021 24-hour guideline)
const CIGARETTE_PM25_EQUIVALENT = 22; // ~22 µg/m³ daily PM2.5 ≈ 1 cigarette/day (Berkeley Earth)

const INTERVENTION_MAP = new Map(INTERVENTION_CATALOG.map((item) => [item.id, item]));

/**
 * Computes baseline and mitigated daily PM2.5 exposure and weekly emission savings
 * for a given user profile and active set of interventions.
 *
 * @param {object} profile - Normalized user profile.
 * @param {string[]} activeInterventionIds - IDs of enabled interventions.
 * @returns {object} Quantified impact breakdown and plain-language explanations.
 */
export function calculateImpact(profile, activeInterventionIds = []) {
  const outdoorPm25 = profile.pm25 || estimatePm25FromAqi(profile.aqi);

  // Indoor infiltration baseline depends on home type and cooking/heating fuel
  let infiltrationFactor = 0.68;
  if (profile.homeType === 'drafty_older') infiltrationFactor = 0.82;
  if (profile.homeType === 'modern_sealed') infiltrationFactor = 0.54;

  let indoorSourcePenalty = 0;
  if (profile.heatingCooking === 'wood_biomass') indoorSourcePenalty = 48;
  else if (profile.heatingCooking === 'gas_stove') indoorSourcePenalty = 16;

  const durationFactor = Math.max(0.25, Math.min(2.5, (profile.outdoorMinutes ?? 45) / 45));
  let commuteExposurePenalty = 0;
  if (profile.commute === 'car_solo') commuteExposurePenalty = outdoorPm25 * 0.14 * durationFactor;
  else if (profile.commute === 'walk_bike') commuteExposurePenalty = outdoorPm25 * 0.22 * durationFactor;
  else if (profile.commute === 'public_transit') commuteExposurePenalty = outdoorPm25 * 0.11 * durationFactor;

  const baselineExposurePm25 = Math.round(
    outdoorPm25 * infiltrationFactor + indoorSourcePenalty + commuteExposurePenalty
  );

  // Multiplicative diminishing-returns model so combined reductions never exceed realistic bounds (max 82%)
  let remainingFraction = 1.0;
  let weeklyPm25AvoidedGrams = 0;
  let weeklyCo2eAvoidedKg = 0;
  const appliedInterventions = [];

  const uniqueIds = [...new Set(activeInterventionIds)];
  for (const id of uniqueIds) {
    const item = INTERVENTION_MAP.get(id);
    if (!item) continue;
    remainingFraction *= 1 - item.exposureReductionPct / 100;
    weeklyPm25AvoidedGrams += item.weeklyPm25AvoidedGrams;
    weeklyCo2eAvoidedKg += item.weeklyCo2eAvoidedKg;
    appliedInterventions.push(item);
  }

  // Scale household emission savings gently by household size (1-6+)
  const householdMultiplier = Math.max(1, Math.min(4, 1 + (profile.householdSize - 1) * 0.35));
  weeklyPm25AvoidedGrams = Number((weeklyPm25AvoidedGrams * householdMultiplier).toFixed(1));
  weeklyCo2eAvoidedKg = Number((weeklyCo2eAvoidedKg * householdMultiplier).toFixed(1));

  const totalReductionPct = Math.min(82, Math.round((1 - remainingFraction) * 100));
  const mitigatedExposurePm25 = Math.max(
    6,
    Math.round(baselineExposurePm25 * (1 - totalReductionPct / 100))
  );
  const pm25ReducedUg = Math.max(0, baselineExposurePm25 - mitigatedExposurePm25);

  const baselineCigaretteEq = Number((baselineExposurePm25 / CIGARETTE_PM25_EQUIVALENT).toFixed(1));
  const mitigatedCigaretteEq = Number((mitigatedExposurePm25 / CIGARETTE_PM25_EQUIVALENT).toFixed(1));
  const whoRatioAfter = Number((mitigatedExposurePm25 / WHO_24H_PM25_GUIDELINE).toFixed(1));

  return {
    outdoorPm25,
    baselineExposurePm25,
    mitigatedExposurePm25,
    pm25ReducedUg,
    totalReductionPct,
    weeklyPm25AvoidedGrams,
    weeklyCo2eAvoidedKg,
    baselineCigaretteEq,
    mitigatedCigaretteEq,
    whoRatioAfter,
    appliedCount: appliedInterventions.length,
    directImpactSummary: buildDirectImpactSummary({
      profile,
      baselineExposurePm25,
      mitigatedExposurePm25,
      totalReductionPct,
      weeklyPm25AvoidedGrams,
      weeklyCo2eAvoidedKg,
      baselineCigaretteEq,
      mitigatedCigaretteEq
    })
  };
}

/**
 * Builds concise, human-readable explanations of the direct impact of the user's choices.
 * @param {object} metrics - Calculated impact metrics.
 * @returns {string[]} Array of direct impact statements.
 */
function buildDirectImpactSummary(metrics) {
  const {
    profile,
    baselineExposurePm25,
    mitigatedExposurePm25,
    totalReductionPct,
    weeklyPm25AvoidedGrams,
    weeklyCo2eAvoidedKg,
    baselineCigaretteEq,
    mitigatedCigaretteEq
  } = metrics;

  const statements = [
    `Personal Exposure Drop: Your selected actions cut daily inhaled PM2.5 from ${baselineExposurePm25} µg/m³ to ${mitigatedExposurePm25} µg/m³ (−${totalReductionPct}%).`,
    `Health Equivalent: Reduces passive smoke-equivalent burden for your household from ~${baselineCigaretteEq} to ~${mitigatedCigaretteEq} cigarettes/day.`
  ];

  if (weeklyPm25AvoidedGrams > 0 || weeklyCo2eAvoidedKg > 0) {
    statements.push(
      `Community Air Contribution: Prevents ${weeklyPm25AvoidedGrams} g of primary PM2.5 and ${weeklyCo2eAvoidedKg} kg CO₂e from entering ${profile.locationName}'s winter airshed each week.`
    );
  }

  if (profile.sensitivities.includes('asthma') || profile.sensitivities.includes('children')) {
    statements.push(
      `Vulnerable Group Protection: Lowering peak indoor PM2.5 directly reduces airway inflammation triggers for ${profile.sensitivities.join(' & ')} during overnight temperature inversions.`
    );
  }

  return statements;
}
