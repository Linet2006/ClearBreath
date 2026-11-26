import assert from 'node:assert/strict';
import test from 'node:test';
import { detectIntent, generateAssistantReply } from '../src/engine/assistantEngine.js';

test('detectIntent routes different user questions to distinct intents', () => {
  assert.equal(detectIntent('What should our morning routine be?'), 'daily_routine');
  assert.equal(detectIntent('How do I build a DIY HEPA purifier for my bedroom?'), 'indoor_air');
  assert.equal(detectIntent('What sustainable carpool or induction swaps help?'), 'sustainable_alternatives');
  assert.equal(detectIntent('Explain the direct PM2.5 impact numbers'), 'impact_analysis');
  assert.equal(detectIntent('AQI is 400+ emergency and my child is wheezing'), 'emergency_smog');
  assert.equal(detectIntent('How can our school and neighborhood community help?'), 'community_action');
});

test('assistant never gets stuck in a static loop across different selections and turns', async () => {
  const delhiReply = await generateAssistantReply({
    message: 'Build my morning-to-night low-emission routine',
    forceLocal: true,
    profile: {
      locationId: 'delhi-ncr',
      householdSize: 5,
      sensitivities: ['children', 'asthma'],
      commute: 'car_solo',
      heatingCooking: 'gas_stove'
    }
  });

  const slcReply = await generateAssistantReply({
    message: 'What indoor air hacks work for my home?',
    forceLocal: true,
    profile: {
      locationId: 'salt-lake-city',
      householdSize: 2,
      sensitivities: ['seniors'],
      commute: 'walk_bike',
      heatingCooking: 'wood_biomass',
      budget: 'zero_cost'
    }
  });

  assert.notEqual(delhiReply.reply, slcReply.reply);
  assert.notEqual(delhiReply.intent, slcReply.intent);
  assert.ok(delhiReply.reply.includes('Delhi-NCR'));
  assert.ok(slcReply.reply.includes('Salt Lake City'));
  assert.ok(slcReply.reply.toLowerCase().includes('wood'));

  // Multi-turn follow-up must advance and not repeat the same output
  const followUp = await generateAssistantReply({
    message: 'Explain the direct impact of these choices on our health',
    forceLocal: true,
    profile: { locationId: 'delhi-ncr', householdSize: 5, sensitivities: ['children', 'asthma'] },
    history: [
      { role: 'user', content: 'Build my morning-to-night low-emission routine' },
      { role: 'assistant', content: delhiReply.reply }
    ]
  });

  assert.equal(followUp.intent, 'impact_analysis');
  assert.notEqual(followUp.reply, delhiReply.reply);
  assert.ok(followUp.reply.includes('µg/m³'));
});

test('assistant extracts inline city mentions from chat message', async () => {
  const res = await generateAssistantReply({
    message: 'We just moved to Lahore and my daughter has asthma. What should we do?',
    forceLocal: true,
    profile: { locationId: 'london' }
  });

  assert.equal(res.updatedProfile.locationId, 'lahore');
  assert.ok(res.updatedProfile.sensitivities.includes('asthma'));
  assert.ok(res.reply.includes('Lahore'));
});
