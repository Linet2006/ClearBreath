import assert from 'node:assert/strict';
import test from 'node:test';
import {
  sanitizeText,
  validateChatPayload,
  validateIntRange,
  validateInterventionIds,
  validateProfileInput
} from '../src/server/validators.js';

test('sanitizeText strips control chars and clamps length', () => {
  const dirty = 'Hello\u0000\u0007World';
  assert.equal(sanitizeText(dirty, 20), 'Hello  World');
  assert.equal(sanitizeText('abcdef', 3), 'abc');
});

test('validateProfileInput rejects out-of-range AQI and invalid types', () => {
  assert.equal(validateProfileInput('not-an-object').ok, false);
  assert.equal(validateProfileInput({ aqi: 999 }).ok, false);
  assert.equal(validateProfileInput({ aqi: -5 }).ok, false);
  assert.equal(validateProfileInput({ householdSize: 0 }).ok, false);

  const valid = validateProfileInput({
    locationId: 'seoul',
    aqi: 165,
    householdSize: 3,
    sensitivities: ['children', 'unknown_tag']
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.value.sensitivities, ['children']);
});

test('validateInterventionIds filters out unknown IDs', () => {
  const res = validateInterventionIds(['hepa_clean_room', 'malicious_id']);
  assert.equal(res.ok, true);
  assert.deepEqual(res.value, ['hepa_clean_room']);
});

test('validateChatPayload requires non-empty message', () => {
  assert.equal(validateChatPayload({ message: '   ' }).ok, false);
  assert.equal(validateChatPayload({ message: 'Valid question', profile: { locationId: 'london' } }).ok, true);
});

test('validateIntRange validates bounds, rounds decimals, and applies fallback', () => {
  assert.deepEqual(
    validateIntRange(undefined, { min: 1, max: 10, fallback: 4, label: 'Count' }),
    { ok: true, value: 4 }
  );
  assert.deepEqual(
    validateIntRange(5.6, { min: 1, max: 10, fallback: 4, label: 'Count' }),
    { ok: true, value: 6 }
  );
  assert.equal(
    validateIntRange(99, { min: 1, max: 10, fallback: 4, label: 'Count' }).ok,
    false
  );
});
