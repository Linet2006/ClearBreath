import assert from 'node:assert/strict';
import test from 'node:test';
import {
  sanitizeText,
  validateChatPayload,
  validateIntRange,
  validateInterventionIds,
  validateProfileInput
} from '../src/server/validators.js';

test('sanitizeText strips control chars, handles non-strings, and clamps length', () => {
  assert.equal(sanitizeText(12345), '');
  assert.equal(sanitizeText('Hello\u0000\u0007World', 20), 'Hello  World');
  assert.equal(sanitizeText('abcdef', 3), 'abc');
});

test('validateProfileInput rejects out-of-range fields and invalid payload types', () => {
  assert.equal(validateProfileInput('not-an-object').ok, false);
  assert.equal(validateProfileInput([]).ok, false);
  assert.equal(validateProfileInput({ aqi: 999 }).ok, false);
  assert.equal(validateProfileInput({ aqi: -5 }).ok, false);
  assert.equal(validateProfileInput({ householdSize: 0 }).ok, false);
  assert.equal(validateProfileInput({ outdoorMinutes: 999 }).ok, false);

  const valid = validateProfileInput({
    locationId: 'seoul',
    aqi: 165,
    householdSize: 3,
    outdoorMinutes: 60,
    sensitivities: ['children', 'unknown_tag']
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.value.sensitivities, ['children']);
});

test('validateInterventionIds rejects non-arrays and filters unknown IDs', () => {
  assert.equal(validateInterventionIds('hepa_clean_room').ok, false);
  const res = validateInterventionIds(['hepa_clean_room', 'malicious_id']);
  assert.equal(res.ok, true);
  assert.deepEqual(res.value, ['hepa_clean_room']);
});

test('validateChatPayload validates structure, profile, interventions, and history turns', () => {
  assert.equal(validateChatPayload(null).ok, false);
  assert.equal(validateChatPayload({ message: '   ' }).ok, false);
  assert.equal(validateChatPayload({ message: 'Hi', profile: { aqi: 900 } }).ok, false);
  assert.equal(validateChatPayload({ message: 'Hi', activeInterventions: 'bad' }).ok, false);

  const valid = validateChatPayload({
    message: 'Valid question',
    profile: { locationId: 'london' },
    history: [
      { role: 'user', content: 'Hello' },
      { role: 'system', content: 'Ignored invalid role' },
      { role: 'assistant', content: '   ' }
    ]
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.value.history, [{ role: 'user', content: 'Hello' }]);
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
