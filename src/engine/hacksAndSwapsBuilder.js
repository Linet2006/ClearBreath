/**
 * Builds tailored indoor air quality hacks and sustainable lifestyle swaps.
 */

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

/**
 * Generates ranked indoor air quality hacks adapted to home type, budget, fuel, and AQI.
 * @param {object} profile - Normalized user profile.
 * @returns {Array<object>} Tailored indoor hacks.
 */
export function buildIndoorHacks(profile) {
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

/**
 * Generates sustainable commute, heating, and community swaps with quantified impact.
 * @param {object} profile - Normalized user profile.
 * @returns {Array<object>} Tailored sustainable alternative cards.
 */
export function buildSustainableAlternatives(profile) {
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
