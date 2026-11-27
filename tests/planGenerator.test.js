import assert from 'node:assert/strict';
import test from 'node:test';
import { generateTailoredPlan } from '../src/engine/planGenerator.js';

test('generateTailoredPlan tailors output to distinct cities and lifestyles', () => {
  const delhiPlan = generateTailoredPlan({
    locationId: 'delhi-ncr',
    commute: 'car_solo',
    heatingCooking: 'gas_stove',
    budget: 'low_cost',
    sensitivities: ['children', 'asthma']
  });

  const londonPlan = generateTailoredPlan({
    locationId: 'london',
    commute: 'walk_bike',
    heatingCooking: 'wood_biomass',
    budget: 'zero_cost',
    sensitivities: ['seniors']
  });

  assert.equal(delhiPlan.profile.locationName, 'Delhi-NCR, India');
  assert.equal(londonPlan.profile.locationName, 'London, UK');
  assert.notEqual(delhiPlan.profile.aqi, londonPlan.profile.aqi);

  // Urgent wood/biomass hack should appear for London wood_biomass user
  assert.ok(
    londonPlan.indoorHacks.some((h) => h.title.toLowerCase().includes('wood/biomass'))
  );
  assert.ok(
    !delhiPlan.indoorHacks.some((h) => h.title.toLowerCase().includes('wood/biomass'))
  );

  // Zero-cost budget should recommend zero-cost clean room instead of paid DIY fan
  assert.ok(
    londonPlan.indoorHacks.some((h) => h.title.toLowerCase().includes('towel draft sealing'))
  );
  assert.ok(
    delhiPlan.indoorHacks.some((h) => h.title.toLowerCase().includes('corsi-rosenthal'))
  );
});

test('generateTailoredPlan supports custom city and custom AQI', () => {
  const customPlan = generateTailoredPlan({
    locationId: 'delhi-ncr',
    customCityName: 'Kanpur',
    aqi: 280,
    lifestyleNotes: 'Near busy highway'
  });

  assert.equal(customPlan.profile.locationId, 'custom');
  assert.equal(customPlan.profile.locationName, 'Kanpur');
  assert.equal(customPlan.profile.aqi, 280);
  assert.equal(customPlan.profile.aqiBand.id, 'very_unhealthy');
  assert.equal(customPlan.dailyRoutine.length, 3);
  assert.ok(JSON.stringify(customPlan.dailyRoutine).includes('Near busy highway'));
});

test('generateTailoredPlan produces distinct daily routines across AQI tiers and cities', () => {
  const moderateLondon = generateTailoredPlan({
    locationId: 'london',
    aqi: 75,
    commute: 'walk_bike',
    heatingCooking: 'electric_induction'
  });

  const hazardousDelhi = generateTailoredPlan({
    locationId: 'delhi-ncr',
    aqi: 360,
    commute: 'walk_bike',
    heatingCooking: 'wood_biomass'
  });

  assert.notEqual(
    JSON.stringify(moderateLondon.dailyRoutine),
    JSON.stringify(hazardousDelhi.dailyRoutine)
  );
  assert.notEqual(
    JSON.stringify(moderateLondon.indoorHacks),
    JSON.stringify(hazardousDelhi.indoorHacks)
  );
  assert.notEqual(
    JSON.stringify(moderateLondon.sustainableAlternatives),
    JSON.stringify(hazardousDelhi.sustainableAlternatives)
  );
  assert.equal(moderateLondon.dailyRoutine[0].riskLevel, 'Low–Moderate');
  assert.equal(hazardousDelhi.dailyRoutine[0].riskLevel, 'Critical');
});

test('generateTailoredPlan memoizes identical profile and intervention inputs', () => {
  const first = generateTailoredPlan({ locationId: 'seoul', aqi: 158 }, ['hepa_clean_room']);
  const second = generateTailoredPlan({ locationId: 'seoul', aqi: 158 }, ['hepa_clean_room']);
  assert.equal(first, second);
});
