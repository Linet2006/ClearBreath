import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateImpact } from '../src/engine/impactCalculator.js';
import { normalizeProfile } from '../src/engine/planGenerator.js';

test('calculateImpact returns baseline when no interventions are selected', () => {
  const profile = normalizeProfile({ locationId: 'delhi-ncr', householdSize: 4 });
  const result = calculateImpact(profile, []);

  assert.equal(result.totalReductionPct, 0);
  assert.equal(result.mitigatedExposurePm25, result.baselineExposurePm25);
  assert.equal(result.weeklyPm25AvoidedGrams, 0);
  assert.equal(result.weeklyCo2eAvoidedKg, 0);
  assert.ok(result.directImpactSummary.length >= 2);
});

test('calculateImpact reduces exposure and increases savings as interventions are added', () => {
  const profile = normalizeProfile({
    locationId: 'delhi-ncr',
    householdSize: 4,
    commute: 'car_solo',
    heatingCooking: 'gas_stove',
    sensitivities: ['children', 'asthma']
  });

  const single = calculateImpact(profile, ['hepa_clean_room']);
  const multi = calculateImpact(profile, [
    'hepa_clean_room',
    'smart_ventilation',
    'transit_carpool_shift',
    'clean_cooking_exhaust'
  ]);

  assert.ok(single.mitigatedExposurePm25 < single.baselineExposurePm25);
  assert.ok(multi.mitigatedExposurePm25 < single.mitigatedExposurePm25);
  assert.ok(multi.totalReductionPct > single.totalReductionPct);
  assert.ok(multi.totalReductionPct <= 82);
  assert.ok(multi.weeklyPm25AvoidedGrams > 0);
  assert.ok(multi.weeklyCo2eAvoidedKg > 0);
  assert.ok(
    multi.directImpactSummary.some((line) => line.includes('asthma') || line.includes('children'))
  );
});

test('wood_biomass heating incurs higher baseline indoor exposure than electric_induction', () => {
  const woodProfile = normalizeProfile({ locationId: 'london', heatingCooking: 'wood_biomass' });
  const electricProfile = normalizeProfile({ locationId: 'london', heatingCooking: 'electric_induction' });

  const woodImpact = calculateImpact(woodProfile, []);
  const electricImpact = calculateImpact(electricProfile, []);

  assert.ok(woodImpact.baselineExposurePm25 > electricImpact.baselineExposurePm25);
});
