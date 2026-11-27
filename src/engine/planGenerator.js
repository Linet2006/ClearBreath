import {
  INTERVENTION_CATALOG,
  LOCATION_PROFILES,
  estimatePm25FromAqi,
  getAqiBand
} from '../data/airQualityData.js';
import { calculateImpact } from './impactCalculator.js';

const PRESET_CITY_TOKENS = Object.freeze(
  Object.entries(LOCATION_PROFILES)
    .filter(([id]) => id !== 'custom')
    .map(([id, loc]) => ({ id, cityToken: loc.name.split(',')[0].toLowerCase() }))
);

const PLAN_CACHE = new Map();
const MAX_PLAN_CACHE_ENTRIES = 200;

/**
 * Clamps a numeric value to [min, max] and returns fallback if not finite.
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 * @returns {number}
 */
function clampInt(value, min, max, fallback) {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Classifies AQI into three operational routine tiers.
 * @param {number} aqi
 * @returns {'moderate'|'unhealthy'|'hazardous'}
 */
function getRoutineTier(aqi) {
  if (aqi <= 100) return 'moderate';
  if (aqi < 250) return 'unhealthy';
  return 'hazardous';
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

/**
 * Generates a complete, tailored winter-smog action plan with bounded memoization.
 * @param {object} [rawProfile={}] - Raw user profile.
 * @param {string[]|null} [selectedInterventions=null] - Optional custom intervention IDs.
 * @returns {object} Tailored daily routine, indoor hacks, sustainable alternatives, and impact.
 */
export function generateTailoredPlan(rawProfile = {}, selectedInterventions = null) {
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

  if (PLAN_CACHE.size >= MAX_PLAN_CACHE_ENTRIES) {
    const oldestKey = PLAN_CACHE.keys().next().value;
    PLAN_CACHE.delete(oldestKey);
  }
  PLAN_CACHE.set(cacheKey, plan);
  return plan;
}

function getCommuteRoutineAdvice(profile, tier) {
  const isModerate = tier === 'moderate';
  const morningPeak = profile.inversionWindow.split(' and ')[0] || '06:00–10:30';
  const builders = {
    car_solo: () => (isModerate
      ? `For your ~${profile.outdoorMinutes} min/day commute in ${profile.locationName}, combine errands or carpool once a week to cut cold-start urban emissions.`
      : `For your ~${profile.outdoorMinutes} min/day solo drive, set cabin AC to Recirculate (never Fresh Air), avoid cold-start idling, or switch to Metro/carpool.`),
    public_transit: () => (isModerate
      ? `Your transit commute in ${profile.locationName} already cuts per-person emissions by ~70%—wait upwind of diesel bus lanes.`
      : `Wear a snug N95/KF94 during your ~${profile.outdoorMinutes} min/day transit wait and choose enclosed rail/metro cars over open-curb stops.`),
    walk_bike: () => {
      if (tier === 'hazardous') {
        return `Pause outdoor cycling/walking in ${profile.locationName} (AQI ${profile.aqi}) and switch to enclosed transit with an N95 mask.`;
      }
      if (isModerate) {
        return `Great day for your ~${profile.outdoorMinutes} min walk/cycle—prefer greenways or side streets away from arterial traffic.`;
      }
      return `Shift your ~${profile.outdoorMinutes} min walk/bike route onto low-traffic side streets and wear a breathable N95/KF94 mask.`;
    },
    remote_wfh: () => `Working from home avoids peak ${morningPeak} traffic exposure; schedule outdoor errands for ${profile.bestVentilationWindow}.`
  };

  return (builders[profile.commute] || (() => 'Minimize roadside waiting during peak inversion hours.'))();
}

function buildMorningPeriod(profile, tier) {
  const morningPeak = profile.inversionWindow.split(' and ')[0] || '06:00–10:30';
  const hasKidsOrAsthma = profile.sensitivities.includes('children') || profile.sensitivities.includes('asthma');

  const leadActionByTier = {
    moderate: `Morning air in ${profile.locationName} (AQI ${profile.aqi} · ${profile.aqiBand.label}) is relatively manageable—still avoid heavy exertion right next to busy roads (${profile.dominantPollutant}).`,
    unhealthy: `Keep exterior windows closed during ${profile.locationName}'s morning inversion (${morningPeak}) to block ${profile.dominantPollutant}.`,
    hazardous: `Emergency protocol for ${profile.locationName} (AQI ${profile.aqi}): keep all windows/balconies sealed during ${morningPeak} and run indoor filtration continuously.`
  };

  let activityAction = 'Move morning exercise indoors (yoga, bodyweight, or stair climb) to avoid 3x deeper particle inhalation.';
  if (tier === 'moderate') {
    activityAction = 'Enjoy light outdoor activity, keeping routes away from idling vehicles.';
  } else if (hasKidsOrAsthma) {
    activityAction = 'Keep rescue inhalers accessible, use saline nasal spray before school/work, and move morning PE indoors.';
  }

  const riskByTier = { moderate: 'Low–Moderate', unhealthy: 'High', hazardous: 'Critical' };

  return {
    period: 'Morning Inversion Peak',
    timeWindow: morningPeak,
    riskLevel: riskByTier[tier],
    actions: [leadActionByTier[tier], getCommuteRoutineAdvice(profile, tier), activityAction],
    whyItMatters: profile.winterNotes
  };
}

function buildAfternoonPeriod(profile, tier) {
  const actionsByTier = {
    moderate: [
      `Open opposite windows in ${profile.locationName} for 20–30 minutes during ${profile.bestVentilationWindow} for full natural cross-ventilation.`,
      'Ideal window for outdoor school play, dog walks, and brisk exercise.',
      'Air out bedding and flush any cooking moisture before evening cooling.'
    ],
    unhealthy: [
      `Cross-ventilate briefly (10–15 minutes) during ${profile.bestVentilationWindow} when boundary-layer mixing peaks, then close up.`,
      'Schedule grocery runs, pharmacy pickups, and light outdoor errands in this window.',
      'Wet-mop hard floors to capture settled soot before evening inversion returns.'
    ],
    hazardous: [
      `At AQI ${profile.aqi}, keep windows closed even during ${profile.bestVentilationWindow} unless outdoor monitors drop below 150; rely on HEPA/DIY filtration.`,
      'Keep children and seniors indoors; handle essential errands via consolidated trips with N95 protection.',
      'Wet-mop entryways and high-touch surfaces to remove tracked-in fine particulates.'
    ]
  };

  return {
    period: 'Afternoon Dispersion Window',
    timeWindow: profile.bestVentilationWindow,
    riskLevel: tier === 'hazardous' ? 'Moderate–High' : 'Lowest Daily Risk',
    actions: actionsByTier[tier],
    whyItMatters: 'Solar warming lifts the atmospheric boundary layer, making midday the cleanest window for ventilation and errands.'
  };
}

function buildEveningPeriod(profile, tier) {
  const eveningPeak = profile.inversionWindow.split(' and ')[1] || '18:00–23:00';
  const heatingNotes = {
    wood_biomass: 'Avoid lighting wood/biomass stoves—use an electric radiator so indoor PM2.5 does not spike overnight.',
    gas_stove: 'Run your kitchen exhaust on high while cooking dinner and keep bedroom doors closed.',
    electric_induction: 'Your electric/induction setup keeps evening indoor NO2 near zero—run HEPA/DIY filter in bedrooms 1 hour before sleep.'
  };

  const entryAction = profile.lifestyleNotes
    ? `Tailored to your note ("${profile.lifestyleNotes}"): keep an N95 + hand-wash kit by the door and run filtration in primary living/sleep zones.`
    : 'Change out of outer street clothes at the entryway and wash face/hands to remove deposited soot.';

  const riskByTier = { moderate: 'Moderate', unhealthy: 'High', hazardous: 'Critical' };

  return {
    period: 'Evening Smog Return & Sleep',
    timeWindow: eveningPeak,
    riskLevel: riskByTier[tier],
    actions: [
      tier === 'moderate'
        ? 'Close roadside-facing windows during evening rush hour if traffic exhaust is noticeable.'
        : 'Seal door gaps with rolled towels or weatherstripping before dusk.',
      heatingNotes[profile.heatingCooking] || heatingNotes.gas_stove,
      entryAction
    ],
    whyItMatters: 'Creating an 8-hour clean-air sleep sanctuary gives lungs overnight recovery time and lowers morning respiratory inflammation.'
  };
}

function buildDailyRoutine(profile) {
  const tier = getRoutineTier(profile.aqi);
  return [
    buildMorningPeriod(profile, tier),
    buildAfternoonPeriod(profile, tier),
    buildEveningPeriod(profile, tier)
  ];
}

function buildFiltrationHack(profile, homeLabel) {
  const gapTarget = profile.homeType === 'drafty_older' ? 'older window gaps' : 'door bottoms';
  const byBudget = {
    zero_cost: {
      title: `Zone-Based Clean Room & Towel Draft Sealing (${profile.locationName})`,
      impact: '−30% to −45% indoor PM2.5',
      howTo: `Consolidate ${profile.householdSize} family members in the most interior room during ${profile.inversionWindow}; seal ${gapTarget} with dampened cloths/towels.`,
      reason: `Zero-cost barrier against ${profile.locationName}'s ${profile.dominantPollutant} when outdoor PM2.5 is ~${profile.pm25} µg/m³.`
    },
    flexible: {
      title: `True HEPA + Activated Carbon Filtration for ${profile.locationName}`,
      impact: '−55% to −75% indoor PM2.5 & NO2',
      howTo: `Run a True HEPA + activated-carbon purifier sized for your ${homeLabel} bedroom/living room on medium-high during ${profile.inversionWindow}.`,
      reason: `Carbon media captures gaseous ${profile.dominantPollutant} alongside ultrafine winter soot (~${profile.pm25} µg/m³ outdoors).`
    },
    low_cost: {
      title: `DIY Corsi-Rosenthal Box in Main Bedroom (${profile.locationName})`,
      impact: '−35% to −60% indoor PM2.5',
      howTo: 'Tape four MERV-13 furnace filters into a cube with a 20-inch box fan on top (~$65). Run 1 hour before sleep.',
      reason: `Delivers commercial-grade CADR for ${homeLabel} homes facing ${profile.pm25} µg/m³ outdoor PM2.5.`
    }
  };
  return byBudget[profile.budget] || byBudget.low_cost;
}

function buildIndoorHacks(profile) {
  const isModerate = profile.aqi <= 100;
  const homeLabel = profile.homeType.replace(/_/g, ' ');
  const eveningStart = profile.inversionWindow.split(' and ')[1] || 'dusk';

  const dustHackByHome = {
    modern_sealed: {
      title: isModerate ? 'Timed Cross-Ventilation & CO₂ Flush' : 'Brief Midday Purge + Wet Microfiber Mopping',
      impact: '−15% to −22% indoor CO₂ & settled soot',
      howTo: isModerate
        ? `Open windows for 20–30 min during ${profile.bestVentilationWindow} to flush indoor CO₂ in your sealed home, then damp-mop entryways.`
        : `Crack opposite windows for only 10 min during ${profile.bestVentilationWindow} while running filtration, and damp-mop floors instead of dry sweeping.`,
      reason: 'Modern sealed homes trap indoor CO₂ and tracked-in soot; wet cleaning prevents resuspension at child breathing height.'
    },
    drafty_older: {
      title: 'Weatherstripping Drafts + Zero-Resuspension Wet Mopping',
      impact: '−15% to −25% indoor dust & infiltration',
      howTo: `Apply foam weatherstripping or door sweeps on exterior doors before ${eveningStart}, and replace dry brooms with damp microfiber mopping.`,
      reason: `Dry sweeping launches toxic winter soot back into indoor air; sealing ${homeLabel} gaps blocks ${profile.locationName} smog seepage.`
    },
    standard_apartment: {
      title: 'Zero-Resuspension Wet Cleaning',
      impact: '−15% to −25% indoor dust & infiltration',
      howTo: 'Replace dry brooms and non-HEPA vacuums with damp microfiber mopping and wet-cloth dusting daily.',
      reason: `Dry sweeping launches toxic winter soot back into indoor air; wet cleaning keeps ${homeLabel} rooms cleaner.`
    }
  };

  const isElectric = profile.heatingCooking === 'electric_induction';
  const cookingHack = {
    title: 'Cooking Exhaust & Moisture Discipline',
    impact: isElectric ? '−10% to −15% cooking aerosols' : '−20% to −35% indoor NO2 & ultrafine spikes',
    howTo: isElectric
      ? 'Use pot lids, run your exhaust hood on medium during high-heat searing, and avoid smoke-point oil charring.'
      : 'Run range hood on high before igniting gas, offload boiling/simmering to an electric kettle or rice cooker, and keep bedroom doors closed.',
    reason: `In ${profile.locationName} (AQI ${profile.aqi}), keeping windows shut makes indoor cooking spikes linger for hours.`
  };

  const hacks = [
    buildFiltrationHack(profile, homeLabel),
    dustHackByHome[profile.homeType] || dustHackByHome.standard_apartment,
    cookingHack
  ];

  if (profile.heatingCooking === 'wood_biomass') {
    hacks.unshift({
      title: `Urgent: Replace Indoor Wood/Biomass Heating in ${profile.locationName}`,
      impact: '−50% to −75% indoor PM2.5',
      howTo: 'Switch to an oil-filled electric radiator or heat pump; never burn damp wood, charcoal, or waste indoors.',
      reason: 'Indoor biomass combustion adds ~48 µg/m³ PM2.5 directly into your living space.'
    });
  }

  if (profile.lifestyleNotes) {
    hacks.push({
      title: 'Home-Specific Entryway Buffer',
      impact: '−8% to −12% tracked-in particulates',
      howTo: `Based on your note ("${profile.lifestyleNotes}"): keep shoes, outer coats, and wipe-down cloths at the entryway so outdoor soot stays out of living areas.`,
      reason: 'Prevents outdoor winter particulates from transferring onto sofas, bedding, and floors.'
    });
  }

  return hacks;
}

function buildSustainableAlternatives(profile) {
  const isSevere = profile.aqi >= 200;
  const commuteLabel = profile.commute.replace(/_/g, ' ');
  const heatingLabel = profile.heatingCooking.replace(/_/g, ' ');

  const commuteSwaps = {
    car_solo: isSevere
      ? `Shift solo car trips (${profile.outdoorMinutes} min/day) in ${profile.locationName} to Metro/rail or a 3-family carpool with cabin air on Recirculate.`
      : `Replace 3+ solo car trips/week in ${profile.locationName} with Metro/bus, a 3-person carpool, or e-bike on AQI < 120 days.`,
    public_transit: `Keep using transit in ${profile.locationName} (~${profile.outdoorMinutes} min/day) and pair with electric/low-emission feeder shuttles or off-peak scheduling.`,
    walk_bike: isSevere
      ? `Temporarily swap outdoor cycling/walking at AQI ${profile.aqi} for enclosed electric transit or carpool, returning to cycling when AQI drops below 120.`
      : `Continue zero-emission walking/cycling along low-traffic greenways in ${profile.locationName} (~${profile.outdoorMinutes} min/day).`,
    remote_wfh: `Batch your ${profile.locationName} errands into 1 consolidated trip during ${profile.bestVentilationWindow} or use consolidated neighborhood delivery.`
  };

  const heatingSwaps = {
    wood_biomass: 'Replace wood/biomass stoves with an electric heat pump or oil-filled radiator + induction cooktop.',
    gas_stove: 'Pair your gas setup with an electric kettle/induction hotplate + insulated thermal curtains (cuts winter heating load ~20%).',
    electric_induction: 'Your electric/induction setup is already clean at point-of-use—pair it with thermal curtains and off-peak/green electricity tariffs.'
  };

  return [
    {
      domain: `Commute & School Runs (${profile.locationName})`,
      currentChoice: `${commuteLabel} (~${profile.outdoorMinutes} min/day)`,
      sustainableSwap: commuteSwaps[profile.commute] || 'Shift solo vehicle trips to shared transit or carpool.',
      directImpact: 'Avoids ~4.6 g PM2.5 and ~24.5 kg CO₂e per week per commuter.'
    },
    {
      domain: 'Home Heating & Cooking',
      currentChoice: heatingLabel,
      sustainableSwap: heatingSwaps[profile.heatingCooking] || 'Upgrade to induction cooking and draft-sealed thermal curtains.',
      directImpact: profile.heatingCooking === 'electric_induction'
        ? 'Maintains zero indoor NO2 and cuts winter space-heating energy demand by ~20%.'
        : 'Eliminates indoor NO2 spikes, cuts ~1.8 g PM2.5/week, and lowers winter fuel bills.'
    },
    {
      domain: `Community & Neighborhood Action (${profile.locationName})`,
      currentChoice: `${profile.householdSize}-person household coping`,
      sustainableSwap: `Organize a "No-Idle School/Transit Drop-Off Zone" during ${profile.inversionWindow.split(' and ')[0]} + shared bulk MERV-13 filter co-op with 5+ neighbors.`,
      directImpact: 'Cuts school-gate PM2.5 spikes by ~40% and lowers DIY purifier cost by ~30% per family.'
    }
  ];
}
