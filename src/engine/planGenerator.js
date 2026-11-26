import {
  INTERVENTION_CATALOG,
  LOCATION_PROFILES,
  estimatePm25FromAqi,
  getAqiBand
} from '../data/airQualityData.js';
import { calculateImpact } from './impactCalculator.js';

/**
 * Resolves a normalized user profile by merging defaults, city presets, and user overrides.
 * If a user types a custom city name that differs from the selected preset, avoids leaking
 * the previous preset's city-specific winter notes/inversion data.
 * @param {object} rawProfile - User-provided profile fields.
 * @returns {object} Normalized profile.
 */
export function normalizeProfile(rawProfile = {}) {
  let locationId = rawProfile.locationId && LOCATION_PROFILES[rawProfile.locationId]
    ? rawProfile.locationId
    : 'delhi-ncr';

  const customName = rawProfile.customCityName?.trim() || '';
  if (customName) {
    const lowerCustom = customName.toLowerCase();
    const matchedEntry = Object.entries(LOCATION_PROFILES).find(
      ([id, loc]) => id !== 'custom' && lowerCustom.includes(loc.name.split(',')[0].toLowerCase())
    );
    if (matchedEntry) {
      locationId = matchedEntry[0];
    } else if (!lowerCustom.includes(LOCATION_PROFILES[locationId].name.split(',')[0].toLowerCase())) {
      locationId = 'custom';
    }
  }

  const preset = LOCATION_PROFILES[locationId];

  const aqi = typeof rawProfile.aqi === 'number' && !Number.isNaN(rawProfile.aqi)
    ? Math.max(10, Math.min(500, Math.round(rawProfile.aqi)))
    : preset.aqi;

  const pm25 = typeof rawProfile.pm25 === 'number' && !Number.isNaN(rawProfile.pm25)
    ? Math.max(2, Math.round(rawProfile.pm25))
    : (locationId === 'custom' || rawProfile.aqi !== undefined ? estimatePm25FromAqi(aqi) : preset.pm25);

  const sensitivities = Array.isArray(rawProfile.sensitivities) && rawProfile.sensitivities.length > 0
    ? rawProfile.sensitivities
    : ['children'];

  const outdoorMinutes = typeof rawProfile.outdoorMinutes === 'number' && !Number.isNaN(rawProfile.outdoorMinutes)
    ? Math.max(0, Math.min(720, Math.round(rawProfile.outdoorMinutes)))
    : 45;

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
    householdSize: Math.max(1, Math.min(12, Number(rawProfile.householdSize) || 4)),
    outdoorMinutes,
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
 * Generates a complete, tailored winter-smog action plan for the family/community.
 * @param {object} rawProfile - Raw user profile.
 * @param {string[]|null} selectedInterventions - Optional custom intervention IDs.
 * @returns {object} Tailored daily routine, indoor hacks, sustainable alternatives, and impact.
 */
export function generateTailoredPlan(rawProfile = {}, selectedInterventions = null) {
  const profile = normalizeProfile(rawProfile);
  const activeIds = Array.isArray(selectedInterventions)
    ? selectedInterventions
    : getRecommendedInterventionIds(profile);

  const impact = calculateImpact(profile, activeIds);

  const dailyRoutine = buildDailyRoutine(profile);
  const indoorHacks = buildIndoorHacks(profile);
  const sustainableAlternatives = buildSustainableAlternatives(profile);

  return {
    profile,
    activeInterventionIds: activeIds,
    interventions: INTERVENTION_CATALOG,
    impact,
    dailyRoutine,
    indoorHacks,
    sustainableAlternatives
  };
}

function buildDailyRoutine(profile) {
  const isHazardous = profile.aqi >= 250;
  const isUnhealthy = profile.aqi >= 150 && profile.aqi < 250;
  const isModerateOrGood = profile.aqi <= 100;
  const hasKidsOrAsthma = profile.sensitivities.includes('children') || profile.sensitivities.includes('asthma');

  const commuteAdvice = {
    car_solo: isModerateOrGood
      ? `For your ~${profile.outdoorMinutes} min/day commute in ${profile.locationName}, combine errands or carpool once a week to cut cold-start urban emissions.`
      : `For your ~${profile.outdoorMinutes} min/day solo drive, set cabin AC to Recirculate (never Fresh Air), avoid cold-start idling, or switch to Metro/carpool.`,
    public_transit: isModerateOrGood
      ? `Your transit commute in ${profile.locationName} already cuts per-person emissions by ~70%—wait upwind of diesel bus lanes.`
      : `Wear a snug N95/KF94 during your ~${profile.outdoorMinutes} min/day transit wait and choose enclosed rail/metro cars over open-curb stops.`,
    walk_bike: isHazardous
      ? `Pause outdoor cycling/walking in ${profile.locationName} (AQI ${profile.aqi}) and switch to enclosed transit with an N95 mask.`
      : isModerateOrGood
        ? `Great day for your ~${profile.outdoorMinutes} min walk/cycle—prefer greenways or side streets away from arterial traffic.`
        : `Shift your ~${profile.outdoorMinutes} min walk/bike route onto low-traffic side streets and wear a breathable N95/KF94 mask.`,
    remote_wfh: `Working from home avoids peak ${profile.inversionWindow.split(' and ')[0]} traffic exposure; schedule any outdoor errands for ${profile.bestVentilationWindow}.`
  }[profile.commute] || 'Minimize roadside waiting during peak inversion hours.';

  const morningFirstAction = isModerateOrGood
    ? `Morning air in ${profile.locationName} (AQI ${profile.aqi} · ${profile.aqiBand.label}) is relatively manageable—still avoid heavy exertion right next to busy roads (${profile.dominantPollutant}).`
    : isUnhealthy
      ? `Keep exterior windows closed during ${profile.locationName}'s morning inversion (${profile.inversionWindow.split(' and ')[0]}) to block ${profile.dominantPollutant}.`
      : `Emergency protocol for ${profile.locationName} (AQI ${profile.aqi}): keep all windows/balconies sealed during ${profile.inversionWindow.split(' and ')[0]} and run indoor filtration continuously.`;

  const afternoonActions = isModerateOrGood
    ? [
        `Open opposite windows in ${profile.locationName} for 20–30 minutes during ${profile.bestVentilationWindow} for full natural cross-ventilation.`,
        'Ideal window for outdoor school play, dog walks, and brisk exercise.',
        'Air out bedding and flush any cooking moisture before evening cooling.'
      ]
    : isUnhealthy
      ? [
          `Cross-ventilate briefly (10–15 minutes) during ${profile.bestVentilationWindow} when boundary-layer mixing peaks, then close up.`,
          'Schedule grocery runs, pharmacy pickups, and light outdoor errands in this window.',
          'Wet-mop hard floors to capture settled soot before evening inversion returns.'
        ]
      : [
          `At AQI ${profile.aqi}, keep windows closed even during ${profile.bestVentilationWindow} unless outdoor monitors drop below 150; rely on HEPA/DIY filtration.`,
          'Keep children and seniors indoors; handle essential errands via consolidated trips with N95 protection.',
          'Wet-mop entryways and high-touch surfaces to remove tracked-in fine particulates.'
        ];

  const eveningHeatingNote = profile.heatingCooking === 'wood_biomass'
    ? 'Avoid lighting wood/biomass stoves—use an electric radiator so indoor PM2.5 does not spike overnight.'
    : profile.heatingCooking === 'gas_stove'
      ? 'Run your kitchen exhaust on high while cooking dinner and keep bedroom doors closed.'
      : 'Your electric/induction setup keeps evening indoor NO2 near zero—run HEPA/DIY filter in bedrooms 1 hour before sleep.';

  const notesAction = profile.lifestyleNotes
    ? `Tailored to your note ("${profile.lifestyleNotes}"): keep an N95 + hand-wash kit by the door and run filtration in primary living/sleep zones.`
    : 'Change out of outer street clothes at the entryway and wash face/hands to remove deposited soot.';

  return [
    {
      period: 'Morning Inversion Peak',
      timeWindow: profile.inversionWindow.split(' and ')[0] || '06:00–10:30',
      riskLevel: isHazardous ? 'Critical' : isUnhealthy ? 'High' : 'Low–Moderate',
      actions: [
        morningFirstAction,
        commuteAdvice,
        hasKidsOrAsthma && !isModerateOrGood
          ? 'Keep rescue inhalers accessible, use saline nasal spray before school/work, and move morning PE indoors.'
          : isModerateOrGood
            ? 'Enjoy light outdoor activity, keeping routes away from idling vehicles.'
            : 'Move morning exercise indoors (yoga, bodyweight, or stair climb) to avoid 3x deeper particle inhalation.'
      ],
      whyItMatters: profile.winterNotes
    },
    {
      period: 'Afternoon Dispersion Window',
      timeWindow: profile.bestVentilationWindow,
      riskLevel: isHazardous ? 'Moderate–High' : 'Lowest Daily Risk',
      actions: afternoonActions,
      whyItMatters: 'Solar warming lifts the atmospheric boundary layer, making midday the cleanest window for ventilation and errands.'
    },
    {
      period: 'Evening Smog Return & Sleep',
      timeWindow: profile.inversionWindow.split(' and ')[1] || '18:00–23:00',
      riskLevel: isHazardous ? 'Critical' : isUnhealthy ? 'High' : 'Moderate',
      actions: [
        isModerateOrGood
          ? 'Close roadside-facing windows during evening rush hour if traffic exhaust is noticeable.'
          : 'Seal door gaps with rolled towels or weatherstripping before dusk.',
        eveningHeatingNote,
        notesAction
      ],
      whyItMatters: 'Creating an 8-hour clean-air sleep sanctuary gives lungs overnight recovery time and lowers morning respiratory inflammation.'
    }
  ];
}

function buildIndoorHacks(profile) {
  const isModerateOrGood = profile.aqi <= 100;
  const isDrafty = profile.homeType === 'drafty_older';
  const isSealed = profile.homeType === 'modern_sealed';
  const homeLabel = profile.homeType.replace(/_/g, ' ');

  const filtrationHack = profile.budget === 'zero_cost'
    ? {
        title: `Zone-Based Clean Room & Towel Draft Sealing (${profile.locationName})`,
        impact: '−30% to −45% indoor PM2.5',
        howTo: `Consolidate ${profile.householdSize} family members in the most interior room during ${profile.inversionWindow}; seal ${isDrafty ? 'older window gaps' : 'door bottoms'} with dampened cloths/towels.`,
        reason: `Zero-cost barrier against ${profile.locationName}'s ${profile.dominantPollutant} when outdoor PM2.5 is ~${profile.pm25} µg/m³.`
      }
    : profile.budget === 'flexible'
      ? {
          title: `True HEPA + Activated Carbon Filtration for ${profile.locationName}`,
          impact: '−55% to −75% indoor PM2.5 & NO2',
          howTo: `Run a True HEPA + activated-carbon purifier sized for your ${homeLabel} bedroom/living room on medium-high during ${profile.inversionWindow}.`,
          reason: `Carbon media captures gaseous ${profile.dominantPollutant} alongside ultrafine winter soot (~${profile.pm25} µg/m³ outdoors).`
        }
      : {
          title: `DIY Corsi-Rosenthal Box in Main Bedroom (${profile.locationName})`,
          impact: '−35% to −60% indoor PM2.5',
          howTo: 'Tape four MERV-13 furnace filters into a cube with a 20-inch box fan on top (~$65). Run 1 hour before sleep.',
          reason: `Delivers commercial-grade CADR for ${homeLabel} homes facing ${profile.pm25} µg/m³ outdoor PM2.5.`
        };

  const ventilationOrDustHack = isSealed
    ? {
        title: isModerateOrGood ? 'Timed Cross-Ventilation & CO₂ Flush' : 'Brief Midday Purge + Wet Microfiber Mopping',
        impact: '−15% to −22% indoor CO₂ & settled soot',
        howTo: isModerateOrGood
          ? `Open windows for 20–30 min during ${profile.bestVentilationWindow} to flush indoor CO₂ in your sealed home, then damp-mop entryways.`
          : `Crack opposite windows for only 10 min during ${profile.bestVentilationWindow} while running filtration, and damp-mop floors instead of dry sweeping.`,
        reason: 'Modern sealed homes trap indoor CO₂ and tracked-in soot; wet cleaning prevents resuspension at child breathing height.'
      }
    : {
        title: isDrafty ? 'Weatherstripping Drafts + Zero-Resuspension Wet Mopping' : 'Zero-Resuspension Wet Cleaning',
        impact: '−15% to −25% indoor dust & infiltration',
        howTo: isDrafty
          ? `Apply foam weatherstripping or door sweeps on exterior doors before ${profile.inversionWindow.split(' and ')[1] || 'dusk'}, and replace dry brooms with damp microfiber mopping.`
          : 'Replace dry brooms and non-HEPA vacuums with damp microfiber mopping and wet-cloth dusting daily.',
        reason: `Dry sweeping launches toxic winter soot back into indoor air; sealing ${homeLabel} gaps blocks ${profile.locationName} smog seepage.`
      };

  const cookingHack = {
    title: 'Cooking Exhaust & Moisture Discipline',
    impact: profile.heatingCooking === 'electric_induction' ? '−10% to −15% cooking aerosols' : '−20% to −35% indoor NO2 & ultrafine spikes',
    howTo: profile.heatingCooking === 'electric_induction'
      ? 'Use pot lids, run your exhaust hood on medium during high-heat searing, and avoid smoke-point oil charring.'
      : 'Run range hood on high before igniting gas, offload boiling/simmering to an electric kettle or rice cooker, and keep bedroom doors closed.',
    reason: `In ${profile.locationName} (AQI ${profile.aqi}), keeping windows shut makes indoor cooking spikes linger for hours.`
  };

  const hacks = [filtrationHack, ventilationOrDustHack, cookingHack];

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

  const commuteSwap = {
    car_solo: isSevere
      ? `Shift solo car trips (${profile.outdoorMinutes} min/day) in ${profile.locationName} to Metro/rail or a 3-family carpool with cabin air on Recirculate.`
      : `Replace 3+ solo car trips/week in ${profile.locationName} with Metro/bus, a 3-person carpool, or e-bike on AQI < 120 days.`,
    public_transit: `Keep using transit in ${profile.locationName} (~${profile.outdoorMinutes} min/day) and pair with electric/low-emission feeder shuttles or off-peak scheduling.`,
    walk_bike: isSevere
      ? `Temporarily swap outdoor cycling/walking at AQI ${profile.aqi} for enclosed electric transit or carpool, returning to cycling when AQI drops below 120.`
      : `Continue zero-emission walking/cycling along low-traffic greenways in ${profile.locationName} (~${profile.outdoorMinutes} min/day).`,
    remote_wfh: `Batch your ${profile.locationName} errands into 1 consolidated trip during ${profile.bestVentilationWindow} or use consolidated neighborhood delivery.`
  }[profile.commute] || 'Shift solo vehicle trips to shared transit or carpool.';

  const heatingSwap = {
    wood_biomass: 'Replace wood/biomass stoves with an electric heat pump or oil-filled radiator + induction cooktop.',
    gas_stove: 'Pair your gas setup with an electric kettle/induction hotplate + insulated thermal curtains (cuts winter heating load ~20%).',
    electric_induction: 'Your electric/induction setup is already clean at point-of-use—pair it with thermal curtains and off-peak/green electricity tariffs.'
  }[profile.heatingCooking] || 'Upgrade to induction cooking and draft-sealed thermal curtains.';

  return [
    {
      domain: `Commute & School Runs (${profile.locationName})`,
      currentChoice: `${commuteLabel} (~${profile.outdoorMinutes} min/day)`,
      sustainableSwap: commuteSwap,
      directImpact: 'Avoids ~4.6 g PM2.5 and ~24.5 kg CO₂e per week per commuter.'
    },
    {
      domain: 'Home Heating & Cooking',
      currentChoice: heatingLabel,
      sustainableSwap: heatingSwap,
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
