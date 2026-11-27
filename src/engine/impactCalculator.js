import { INTERVENTION_CATALOG, estimatePm25FromAqi } from '../data/airQualityData.js';

const WHO_24H_PM25_GUIDELINE = 15; // µg/m³ (WHO 2021 24-hour guideline)
const CIGARETTE_PM25_EQUIVALENT = 22; // ~22 µg/m³ daily PM2.5 ≈ 1 cigarette/day (Berkeley Earth)
const MAX_REDUCTION_PCT = 82;
const MIN_INDOOR_PM25 = 6;

const INTERVENTION_MAP = new Map(INTERVENTION_CATALOG.map((item) => [item.id, item]));

const INFILTRATION_FACTORS = Object.freeze({
  drafty_older: 0.82,
  standard_apartment: 0.68,
  modern_sealed: 0.54
});

const INDOOR_SOURCE_PENALTIES = Object.freeze({
  wood_biomass: 48,
  gas_stove: 16,
  electric_induction: 0
});

const COMMUTE_EXPOSURE_RATES = Object.freeze({
  car_solo: 0.14,
  walk_bike: 0.22,
  public_transit: 0.11,
  remote_wfh: 0
});

/**
 * Computes baseline and mitigated daily PM2.5 exposure and weekly emission savings
 * for a given user profile and active set of interventions.
 *
 * @param {object} profile - Normalized user profile.
 * @param {string[]} [activeInterventionIds=[]] - IDs of enabled interventions.
 * @returns {object} Quantified impact breakdown and plain-language explanations.
 */
export function calculateImpact(profile, activeInterventionIds = []) {
  const outdoorPm25 = profile.pm25 || estimatePm25FromAqi(profile.aqi);
  const infiltrationFactor = INFILTRATION_FACTORS[profile.homeType] ?? 0.68;
  const indoorSourcePenalty = INDOOR_SOURCE_PENALTIES[profile.heatingCooking] ?? 0;
  const durationFactor = Math.max(0.25, Math.min(2.5, (profile.outdoorMinutes ?? 45) / 45));
  const commuteRate = COMMUTE_EXPOSURE_RATES[profile.commute] ?? 0;
  const commuteExposurePenalty = outdoorPm25 * commuteRate * durationFactor;

  const baselineExposurePm25 = Math.round(
    outdoorPm25 * infiltrationFactor + indoorSourcePenalty + commuteExposurePenalty
  );

  // Multiplicative diminishing-returns model capped at MAX_REDUCTION_PCT
  let remainingFraction = 1.0;
  let weeklyPm25Raw = 0;
  let weeklyCo2eRaw = 0;
  let appliedCount = 0;

  const seenIds = new Set();
  for (const id of activeInterventionIds) {
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const item = INTERVENTION_MAP.get(id);
    if (!item) continue;
    remainingFraction *= 1 - item.exposureReductionPct / 100;
    weeklyPm25Raw += item.weeklyPm25AvoidedGrams;
    weeklyCo2eRaw += item.weeklyCo2eAvoidedKg;
    appliedCount += 1;
  }

  // Scale household emission savings gently by household size (1-6+)
  const householdMultiplier = Math.max(1, Math.min(4, 1 + (profile.householdSize - 1) * 0.35));
  const weeklyPm25AvoidedGrams = Number((weeklyPm25Raw * householdMultiplier).toFixed(1));
  const weeklyCo2eAvoidedKg = Number((weeklyCo2eRaw * householdMultiplier).toFixed(1));

  const totalReductionPct = Math.min(MAX_REDUCTION_PCT, Math.round((1 - remainingFraction) * 100));
  const mitigatedExposurePm25 = Math.max(
    MIN_INDOOR_PM25,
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
    appliedCount,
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
