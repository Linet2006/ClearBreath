/**
 * Builds AQI-tiered, lifestyle-aware morning, afternoon, and evening daily routines.
 */

function getRoutineTier(aqi) {
  if (aqi <= 100) return 'moderate';
  if (aqi < 250) return 'unhealthy';
  return 'hazardous';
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

/**
 * Generates three tailored time-window blocks for the household's daily routine.
 * @param {object} profile - Normalized user profile.
 * @returns {Array<object>} Ordered daily routine periods.
 */
export function buildDailyRoutine(profile) {
  const tier = getRoutineTier(profile.aqi);
  return [
    buildMorningPeriod(profile, tier),
    buildAfternoonPeriod(profile, tier),
    buildEveningPeriod(profile, tier)
  ];
}
