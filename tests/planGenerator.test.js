import assert from 'node:assert/strict';
import test from 'node:test';
import { generateTailoredPlan } from '../src/engine/planGenerator.js';

test('generateTailoredPlan tailors output to distinct cities, budgets, and home types', () => {
  const delhiPlan = generateTailoredPlan({
    locationId: 'delhi-ncr',
    commute: 'car_solo',
    homeType: 'modern_sealed',
    heatingCooking: 'gas_stove',
    budget: 'flexible',
    sensitivities: ['children', 'asthma']
  });

  const londonPlan = generateTailoredPlan({
    locationId: 'london',
    commute: 'walk_bike',
    homeType: 'drafty_older',
    heatingCooking: 'wood_biomass',
    budget: 'zero_cost',
    sensitivities: ['seniors']
  });

  assert.equal(delhiPlan.profile.locationName, 'Delhi-NCR, India');
  assert.equal(londonPlan.profile.locationName, 'London, UK');
  assert.ok(delhiPlan.indoorHacks.some((h) => h.title.includes('True HEPA')));
  assert.ok(londonPlan.indoorHacks.some((h) => h.title.toLowerCase().includes('wood/biomass')));
  assert.ok(londonPlan.indoorHacks.some((h) => h.title.toLowerCase().includes('towel draft sealing')));
  assert.ok(londonPlan.indoorHacks.some((h) => h.title.toLowerCase().includes('weatherstripping')));
});

test('generateTailoredPlan supports custom city, custom AQI, and remote_wfh/public_transit', () => {
  const customPlan = generateTailoredPlan({
    locationId: 'delhi-ncr',
    customCityName: 'Kanpur',
    aqi: 280,
    commute: 'remote_wfh',
    heatingCooking: 'electric_induction',
    lifestyleNotes: 'Near busy highway'
  });

  assert.equal(customPlan.profile.locationId, 'custom');
  assert.equal(customPlan.profile.locationName, 'Kanpur');
  assert.equal(customPlan.profile.aqi, 280);
  assert.equal(customPlan.profile.aqiBand.id, 'very_unhealthy');
  assert.equal(customPlan.dailyRoutine.length, 3);
  assert.ok(JSON.stringify(customPlan.dailyRoutine).includes('Near busy highway'));
  assert.ok(customPlan.indoorHacks.some((h) => h.title === 'Home-Specific Entryway Buffer'));

  const transitPlan = generateTailoredPlan({ locationId: 'seoul', commute: 'public_transit' });
  assert.ok(JSON.stringify(transitPlan.sustainableAlternatives).includes('transit'));
});

test('generateTailoredPlan produces distinct routines, hacks, and swaps across AQI tiers', () => {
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

  assert.notEqual(JSON.stringify(moderateLondon.dailyRoutine), JSON.stringify(hazardousDelhi.dailyRoutine));
  assert.notEqual(JSON.stringify(moderateLondon.indoorHacks), JSON.stringify(hazardousDelhi.indoorHacks));
  assert.notEqual(
    JSON.stringify(moderateLondon.sustainableAlternatives),
    JSON.stringify(hazardousDelhi.sustainableAlternatives)
  );
  assert.equal(moderateLondon.dailyRoutine[0].riskLevel, 'Low–Moderate');
  assert.equal(hazardousDelhi.dailyRoutine[0].riskLevel, 'Critical');
});

test('generateTailoredPlan LRU cache hits and evicts cleanly when capacity is bounded', () => {
  const first = generateTailoredPlan({ locationId: 'seoul', aqi: 158 }, ['hepa_clean_room'], 2);
  const hit = generateTailoredPlan({ locationId: 'seoul', aqi: 158 }, ['hepa_clean_room'], 2);
  assert.equal(first, hit);

  generateTailoredPlan({ locationId: 'london', aqi: 90 }, ['smart_ventilation'], 2);
  generateTailoredPlan({ locationId: 'beijing', aqi: 180 }, ['wet_mopping_sealing'], 2);
  const recreated = generateTailoredPlan({ locationId: 'seoul', aqi: 158 }, ['hepa_clean_room'], 2);
  assert.notEqual(first, recreated);
});
