import assert from 'node:assert/strict';
import test from 'node:test';
import { detectIntent, extractInlineProfileCues, generateAssistantReply } from '../src/engine/assistantEngine.js';
import { buildSystemContextPrompt, callGeminiApi, callGroqApi } from '../src/engine/llmProviders.js';
import { normalizeProfile } from '../src/engine/profileNormalizer.js';

test('detectIntent routes all 7 distinct user intents accurately', () => {
  assert.equal(detectIntent('What should our morning routine be?'), 'daily_routine');
  assert.equal(detectIntent('How do I build a DIY HEPA purifier for my bedroom?'), 'indoor_air');
  assert.equal(detectIntent('What sustainable carpool or induction swaps help?'), 'sustainable_alternatives');
  assert.equal(detectIntent('Explain the direct PM2.5 impact numbers'), 'impact_analysis');
  assert.equal(detectIntent('AQI is 400+ emergency and my child is wheezing'), 'emergency_smog');
  assert.equal(detectIntent('How can our school and neighborhood community help?'), 'community_action');
  assert.equal(detectIntent('Hello ClearBreath, summarize everything for us'), 'tailored_overview');
});

test('assistant covers every local intent cleanly without repeating an intake loop', async () => {
  const profile = {
    locationId: 'delhi-ncr',
    householdSize: 4,
    sensitivities: ['children', 'asthma'],
    commute: 'car_solo',
    heatingCooking: 'gas_stove',
    lifestyleNotes: '2 kids walk to bus'
  };

  const prompts = [
    ['Build my morning-to-night low-emission routine', 'daily_routine'],
    ['What indoor air hacks work best?', 'indoor_air'],
    ['What sustainable swaps can we adopt?', 'sustainable_alternatives'],
    ['Calculate our exact PM2.5 health impact', 'impact_analysis'],
    ['How can our neighborhood start a no-idle zone?', 'community_action'],
    ['Hazardous 400+ breathing emergency right now', 'emergency_smog'],
    ['Summarize our options', 'tailored_overview']
  ];

  const seenReplies = new Set();
  for (const [message, expectedIntent] of prompts) {
    const res = await generateAssistantReply({
      message,
      profile,
      forceLocal: true,
      history: [{ role: 'user', content: 'Previous turn' }]
    });
    assert.equal(res.intent, expectedIntent);
    assert.equal(res.engine, 'clearbreath-local-ai');
    assert.ok(res.followUpPrompts.length >= 3);
    assert.ok(!seenReplies.has(res.reply));
    seenReplies.add(res.reply);
  }
});

test('extractInlineProfileCues updates city, custom AQI, and sensitivities from chat text', () => {
  const base = normalizeProfile({ locationId: 'london', sensitivities: ['general_adult'] });
  const updated = extractInlineProfileCues(
    'We are in Lahore, aqi is 295 with elderly parents and a pregnant family member with asthma',
    base
  );

  assert.equal(updated.locationId, 'lahore');
  assert.equal(updated.aqi, 295);
  assert.ok(updated.sensitivities.includes('seniors'));
  assert.ok(updated.sensitivities.includes('pregnant'));
  assert.ok(updated.sensitivities.includes('asthma'));
});

test('llmProviders build context prompt and handle Groq/Gemini responses and failures cleanly', async (t) => {
  const profile = normalizeProfile({ locationId: 'beijing', lifestyleNotes: 'Top floor' });
  const impact = {
    baselineExposurePm25: 90,
    mitigatedExposurePm25: 40,
    totalReductionPct: 56,
    weeklyPm25AvoidedGrams: 5.2,
    weeklyCo2eAvoidedKg: 28.1
  };

  const sysPrompt = buildSystemContextPrompt(profile, impact);
  assert.ok(sysPrompt.includes('Beijing'));
  assert.ok(sysPrompt.includes('Top floor'));

  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).includes('groq.com')) {
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'Groq tailored response' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (String(url).includes('generativelanguage')) {
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini tailored response' }] } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('err', { status: 500 });
  });

  const groqOut = await callGroqApi({
    apiKey: 'test-groq',
    message: 'Test',
    profile,
    impact,
    history: [{ role: 'assistant', content: 'Prev' }]
  });
  assert.equal(groqOut, 'Groq tailored response');

  const geminiOut = await callGeminiApi({
    apiKey: 'test-gemini',
    message: 'Test',
    profile,
    impact,
    history: [{ role: 'user', content: 'Prev' }]
  });
  assert.equal(geminiOut, 'Gemini tailored response');

  t.mock.method(globalThis, 'fetch', async () => new Response('Server error', { status: 503 }));
  const failedOut = await callGroqApi({ apiKey: 'test-groq', message: 'Test', profile, impact, history: [] });
  assert.equal(failedOut, null);
});
