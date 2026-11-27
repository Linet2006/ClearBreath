import { config } from '../config/env.js';
import { LOCATION_PROFILES } from '../data/airQualityData.js';
import { calculateImpact } from './impactCalculator.js';
import { getRecommendedInterventionIds, normalizeProfile } from './planGenerator.js';

const SYSTEM_PROMPT = `You are ClearBreath, an expert GenAI assistant helping families and communities navigate severe winter smog and urban air pollution.
Always tailor your response to the user's exact location, current AQI/PM2.5, household members/sensitivities, commute, home type, and heating/cooking setup.
Provide concrete, actionable advice covering low-emission daily routines, indoor air quality hacks, and sustainable alternatives, and clearly explain the direct quantified impact of each choice.
Never repeat generic intake questions when profile details are already provided. Keep responses structured, empathetic, and concise.`;

const EXTERNAL_LLM_TIMEOUT_MS = 10000;

const INTENT_RULES = Object.freeze([
  ['emergency_smog', /(emergency|hazardous|300\+|400\+|breathing|wheez|asthma attack|chest|severe|red alert)/],
  ['community_action', /(community|neighbor|rwa|apartment|society|policy|local|group|share|no-idle|co-op)/],
  ['daily_routine', /(routine|schedule|morning|evening|school|walk|jog|exercise|commute|time|window|when)/],
  ['indoor_air', /(indoor|purifier|hepa|corsi|filter|ventilation|window|cook|stove|mop|plant|sleep|bedroom)/],
  ['sustainable_alternatives', /(alternative|sustainable|carpool|transit|metro|ev|solar|induction|wood|heater|replace|swap)/],
  ['impact_analysis', /(impact|why|difference|how much|reduce|co2|pm2\.5|health|benefit|calculate|numbers|stat)/]
]);

const CITY_LOOKUP = Object.freeze(
  Object.entries(LOCATION_PROFILES)
    .filter(([id]) => id !== 'custom')
    .map(([id, loc]) => ({
      id,
      cityToken: loc.name.split(',')[0].toLowerCase(),
      aqi: loc.aqi,
      pm25: loc.pm25
    }))
);

const SENSITIVITY_PATTERNS = Object.freeze([
  ['asthma', /(asthma|inhaler|copd|respiratory)/],
  ['children', /(child|kid|toddler|baby|infant|school)/],
  ['seniors', /(elder|senior|grandparent|parent|aging)/],
  ['pregnant', /(pregnant|pregnancy)/]
]);

const AQI_MENTION_RE = /aqi\s*(?:is|of|:|=)?\s*(\d{2,3})/i;

/**
 * Classifies the user's message into a concrete intent so responses are always relevant
 * and never stuck in a generic intake loop.
 * @param {string} message - User message text.
 * @returns {string} Detected intent identifier.
 */
export function detectIntent(message) {
  const text = message.toLowerCase();
  for (const [intent, pattern] of INTENT_RULES) {
    if (pattern.test(text)) {
      return intent;
    }
  }
  return 'tailored_overview';
}

/**
 * Extracts inline profile updates if the user mentions a city, AQI, or sensitivity in chat.
 * @param {string} message - User message text.
 * @param {object} currentProfile - Current normalized profile.
 * @returns {object} Updated profile (or unchanged reference when nothing matched).
 */
export function extractInlineProfileCues(message, currentProfile) {
  const text = message.toLowerCase();
  const updates = {};

  for (const entry of CITY_LOOKUP) {
    if (text.includes(entry.cityToken)) {
      updates.locationId = entry.id;
      updates.aqi = entry.aqi;
      updates.pm25 = entry.pm25;
      break;
    }
  }

  const aqiMatch = text.match(AQI_MENTION_RE);
  if (aqiMatch) {
    updates.aqi = Math.min(500, Math.max(10, Number.parseInt(aqiMatch[1], 10)));
  }

  const extraSensitivities = new Set(currentProfile.sensitivities);
  for (const [tag, pattern] of SENSITIVITY_PATTERNS) {
    if (pattern.test(text)) {
      extraSensitivities.add(tag);
    }
  }
  if (extraSensitivities.size !== currentProfile.sensitivities.length) {
    updates.sensitivities = [...extraSensitivities];
  }

  if (Object.keys(updates).length === 0) {
    return currentProfile;
  }
  return normalizeProfile({ ...currentProfile, ...updates });
}

/**
 * Generates an assistant reply using configured live LLM providers (Groq, Gemini),
 * falling back cleanly to the context-aware local reasoning engine.
 *
 * @param {object} params - Assistant invocation parameters.
 * @returns {Promise<object>} Assistant response payload.
 */
export async function generateAssistantReply({
  message,
  profile: rawProfile,
  activeInterventions = null,
  history = [],
  apiKeyOverride = '',
  forceLocal = false
}) {
  const baseProfile = normalizeProfile(rawProfile);
  const profile = extractInlineProfileCues(message, baseProfile);
  const activeIds = Array.isArray(activeInterventions)
    ? activeInterventions
    : getRecommendedInterventionIds(profile);
  const impact = calculateImpact(profile, activeIds);
  const intent = detectIntent(message);

  const groqKey = forceLocal ? '' : (config.groqApiKey || '').trim();
  if (groqKey) {
    const groqText = await callGroqApi({ apiKey: groqKey, message, profile, impact, history });
    if (groqText) {
      return formatReplyPayload({ reply: groqText, intent, engine: 'groq-live', profile, impact });
    }
  }

  const geminiKey = forceLocal ? '' : (apiKeyOverride || config.geminiApiKey || '').trim();
  if (geminiKey) {
    const geminiText = await callGeminiApi({ apiKey: geminiKey, message, profile, impact, history });
    if (geminiText) {
      return formatReplyPayload({ reply: geminiText, intent, engine: 'gemini-live', profile, impact });
    }
  }

  const localReply = buildContextAwareLocalReply({
    message,
    intent,
    profile,
    impact,
    activeIds,
    history
  });
  return formatReplyPayload({
    reply: localReply,
    intent,
    engine: 'clearbreath-local-ai',
    profile,
    impact
  });
}

function formatReplyPayload({ reply, intent, engine, profile, impact }) {
  return {
    reply,
    intent,
    engine,
    updatedProfile: profile,
    impact,
    followUpPrompts: buildFollowUpPrompts(intent, profile)
  };
}

/**
 * Shared timeout-guarded JSON POST helper for external LLM APIs.
 */
async function fetchJsonWithTimeout(url, headers, payload, timeoutMs = EXTERNAL_LLM_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function buildSystemContextPrompt(profile, impact) {
  const contextLines = [
    `Active User Context:`,
    `- Location: ${profile.locationName} (AQI ${profile.aqi} [${profile.aqiBand.label}], PM2.5 ~${profile.pm25} µg/m³)`,
    `- Inversion Peaks: ${profile.inversionWindow} | Best Ventilation: ${profile.bestVentilationWindow}`,
    `- Household: ${profile.householdSize} people (Sensitivities: ${profile.sensitivities.join(', ')})`,
    `- Commute: ${profile.commute} (~${profile.outdoorMinutes} min/day outdoors) | Home: ${profile.homeType} | Heating/Cooking: ${profile.heatingCooking} | Budget: ${profile.budget}`,
    profile.lifestyleNotes ? `- Additional Lifestyle/Home Notes: ${profile.lifestyleNotes}` : null,
    `- Current Simulated Exposure: ${impact.baselineExposurePm25} -> ${impact.mitigatedExposurePm25} µg/m³ (−${impact.totalReductionPct}%), avoiding ${impact.weeklyPm25AvoidedGrams}g PM2.5 & ${impact.weeklyCo2eAvoidedKg}kg CO2e/week.`
  ].filter(Boolean);

  return `${SYSTEM_PROMPT}\n\n${contextLines.join('\n')}`;
}

function normalizeHistoryTurns(history, assistantRole) {
  if (!Array.isArray(history)) return [];
  return history.slice(-6).map((turn) => ({
    role: turn.role === 'assistant' ? assistantRole : 'user',
    text: String(turn.content || '').slice(0, 1200)
  }));
}

async function callGroqApi({ apiKey, message, profile, impact, history }) {
  const endpoint = 'https://api.groq.com/openai/v1/chat/completions';
  const turns = normalizeHistoryTurns(history, 'assistant').map((t) => ({
    role: t.role,
    content: t.text
  }));

  const data = await fetchJsonWithTimeout(
    endpoint,
    { Authorization: `Bearer ${apiKey}` },
    {
      model: config.groqModel,
      messages: [
        { role: 'system', content: buildSystemContextPrompt(profile, impact) },
        ...turns,
        { role: 'user', content: message }
      ],
      temperature: 0.4,
      max_tokens: 2500
    }
  );

  const text = data?.choices?.[0]?.message?.content;
  return typeof text === 'string' && text.trim() ? text.trim() : null;
}

async function callGeminiApi({ apiKey, message, profile, impact, history }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.geminiModel)}:generateContent`;
  const turns = normalizeHistoryTurns(history, 'model').map((t) => ({
    role: t.role,
    parts: [{ text: t.text }]
  }));

  const data = await fetchJsonWithTimeout(
    endpoint,
    { 'x-goog-api-key': apiKey },
    {
      systemInstruction: { parts: [{ text: buildSystemContextPrompt(profile, impact) }] },
      contents: [...turns, { role: 'user', parts: [{ text: message }] }],
      generationConfig: { temperature: 0.4, maxOutputTokens: 1200 }
    }
  );

  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  return typeof text === 'string' && text.trim() ? text.trim() : null;
}

const LOCAL_INTENT_BUILDERS = Object.freeze({
  emergency_smog({ profile, impact, labels }) {
    const fuelWarning = labels.heating === 'wood biomass' ? 'wood/biomass heating' : 'unvented gas burners';
    return [
      `### Immediate Severe-Smog Protection Protocol`,
      `1. **Create a Clean-Air Sanctuary Room:** Move ${labels.sensitivities} members into one interior room, close windows, seal door gaps with damp towels, and run HEPA or a DIY Corsi-Rosenthal box continuously.`,
      `2. **Pause Outdoor Exposure:** Cancel outdoor exercise and non-essential trips during ${profile.inversionWindow}. If travel is unavoidable, wear a fit-tested N95/KF94 mask.`,
      `3. **Eliminate Indoor Spikes:** Do not use ${fuelWarning}, candles, or incense; switch to electric kettle/induction and wet-mop floors.`,
      ``,
      `**Direct Impact:** Combining a clean room with sealed drafts and zero indoor combustion cuts inhaled PM2.5 from **${impact.baselineExposurePm25} µg/m³** down to **${impact.mitigatedExposurePm25} µg/m³** (−${impact.totalReductionPct}%), dropping daily smoke-equivalent burden from ~${impact.baselineCigaretteEq} to ~${impact.mitigatedCigaretteEq} cigarettes/day.`
    ].join('\n');
  },

  daily_routine({ profile, impact, labels }) {
    const commuteGuidance = {
      car_solo: 'set cabin AC to Recirculate, avoid cold-start idling, or shift to carpool/Metro to cut tailpipe PM2.5 by ~75%.',
      walk_bike: `use low-traffic side streets and wear a snug N95/KF94 mask (outdoor cycling at AQI ${profile.aqi} increases lung particle dose 3x).`,
      public_transit: 'wait away from idling buses/curbs and keep an N95/KF94 on during platform transfers.',
      remote_wfh: 'keep mornings indoors and batch errands into the afternoon dispersion window.'
    }[profile.commute] || 'minimize roadside waiting during peak inversion hours.';

    return [
      `### Low-Emission Daily Routine for ${profile.locationName}`,
      `- **Morning Peak (${profile.inversionWindow.split(' and ')[0]}):** Keep windows sealed. For your **${labels.commute}** commute, ${commuteGuidance}`,
      `- **Safe Afternoon Window (${profile.bestVentilationWindow}):** Boundary-layer mixing peaks now—run errands, walk pets, and briefly cross-ventilate for 10–15 minutes if AQI dips below 200.`,
      `- **Evening & Sleep:** Seal drafts before dusk and pre-clean bedrooms 1 hour before bed.`,
      ``,
      `**Direct Impact:** Shifting errands and commutes out of inversion peaks reduces personal PM2.5 exposure by **${impact.pm25ReducedUg} µg/m³** daily and avoids **${impact.weeklyCo2eAvoidedKg} kg CO₂e/week**.`
    ].join('\n');
  },

  indoor_air({ profile, impact, labels }) {
    const filtrationAdvice = profile.budget === 'zero_cost'
      ? 'Consolidate family time in one interior room, seal window cracks with tape/towels, and use wet towels at door bottoms.'
      : 'Build a DIY Corsi-Rosenthal box (4 MERV-13 filters + 20" box fan) in the main bedroom—it delivers ~450 CFM CADR at 1/5th the cost of commercial purifiers.';

    const fuelAdvice = {
      wood_biomass: 'Urgently transition indoor wood/biomass heating to an oil-filled electric radiator—indoor wood smoke adds ~48 µg/m³ PM2.5.',
      gas_stove: 'Always run your range hood on high before lighting gas, and offload boiling/simmering to an electric kettle or induction plate.',
      electric_induction: 'Your electric/induction setup already avoids indoor NO2 spikes—just use pan lids and exhaust during high-heat frying.'
    }[profile.heatingCooking];

    return [
      `### Indoor Air Quality Hacks (${labels.home} · ${profile.budget.replace('_', ' ')} budget)`,
      `- **Filtration:** ${filtrationAdvice}`,
      `- **Cooking & Fuel (${labels.heating}):** ${fuelAdvice}`,
      `- **Dust Control:** Wet-mop hard floors daily instead of dry sweeping, which resuspends toxic winter soot at child breathing height.`,
      ``,
      `**Direct Impact:** These indoor steps account for the largest share of your **${impact.totalReductionPct}% exposure reduction** (down to **${impact.mitigatedExposurePm25} µg/m³**), protecting **${labels.sensitivities}** overnight.`
    ].join('\n');
  },

  sustainable_alternatives({ profile, impact, labels }) {
    return [
      `### Sustainable Alternatives & Community Swaps`,
      `- **Transport Swap:** Replacing solo car trips with a 3-person school/work carpool or Metro/bus cuts per-capita tailpipe PM2.5 and brake dust by **~70%** (**4.6 g PM2.5** and **24.5 kg CO₂e avoided/week**).`,
      `- **Clean Energy Swap:** Shifting from **${labels.heating}** to induction + thermal curtains reduces indoor NO2 and cuts winter heating energy demand by **~20%**.`,
      `- **Zero-Idle Pledge:** Eliminating 10 minutes/day of cold-start car idling saves fuel and prevents concentrated toxic exhaust outside homes and schools.`,
      ``,
      `**Direct Impact:** Across your ${profile.householdSize}-person household, these swaps prevent **${impact.weeklyPm25AvoidedGrams} g of primary PM2.5** and **${impact.weeklyCo2eAvoidedKg} kg CO₂e** every week.`
    ].join('\n');
  },

  impact_analysis({ profile, impact, activeIds, labels }) {
    const whoGuidance = impact.whoRatioAfter > 2
      ? ' — adding HEPA/DIY filtration and clean cooking will close the remaining gap.'
      : ' — well-controlled for severe winter conditions.';

    return [
      `### Quantified Impact of Your ${activeIds.length} Active Choices`,
      `- **Inhaled PM2.5 Reduction:** **${impact.baselineExposurePm25} µg/m³ → ${impact.mitigatedExposurePm25} µg/m³** (**−${impact.totalReductionPct}%**, saving **${impact.pm25ReducedUg} µg/m³** every day).`,
      `- **Health Burden Equivalent:** Drops from **~${impact.baselineCigaretteEq}** to **~${impact.mitigatedCigaretteEq} cigarettes/day** equivalent for your ${labels.sensitivities} household.`,
      `- **Weekly Emissions Avoided:** **${impact.weeklyPm25AvoidedGrams} g PM2.5** and **${impact.weeklyCo2eAvoidedKg} kg CO₂e** kept out of ${profile.locationName}'s winter airshed.`,
      `- **WHO Guideline Check:** Current mitigated indoor level is **${impact.whoRatioAfter}x** the WHO 24-hour guideline (15 µg/m³)${whoGuidance}`
    ].join('\n');
  },

  community_action({ profile, impact }) {
    return [
      `### Community & Neighborhood Smog Action for ${profile.locationName}`,
      `- **School Drop-Off No-Idle Zone:** Coordinate with 10+ parents and school staff to enforce engines-off zones at gates—reduces child roadside PM2.5 spikes by **~40%**.`,
      `- **Bulk MERV-13 Filter Co-op:** Pool orders with neighbors for box fans and MERV-13 filters to lower DIY purifier costs by **~30%** for vulnerable seniors and low-income families.`,
      `- **Shared Carpool Roster & Biomass Reporting:** Set up a street-level carpool chat and report open leaf/trash burning during ${profile.inversionWindow}.`,
      ``,
      `**Direct Impact:** If just 20 households in your block adopt your current plan, the neighborhood avoids **${(impact.weeklyPm25AvoidedGrams * 20).toFixed(0)} g of PM2.5** and **${(impact.weeklyCo2eAvoidedKg * 20).toFixed(0)} kg CO₂e** every week.`
    ].join('\n');
  },

  tailored_overview({ message, profile, impact, history, labels }) {
    const turnCount = Array.isArray(history) ? history.length : 0;
    const intro = turnCount > 0
      ? `Building on our conversation for **${profile.locationName}** (and your question: _"${message.slice(0, 80)}"_), here is your updated breakdown:`
      : `Here is your personalized winter-smog action plan for **${profile.locationName}**:`;

    return [
      intro,
      `1. **Low-Emission Routine:** Stay indoors during **${profile.inversionWindow}**; shift errands/ventilation to **${profile.bestVentilationWindow}** and use an N95/KF94 for **${labels.commute}** trips.`,
      `2. **Indoor Air Hack:** Run a HEPA or DIY Corsi-Rosenthal box in the main bedroom, wet-mop instead of dry sweeping, and vent **${labels.heating}** fumes.`,
      `3. **Sustainable Alternative:** Shift solo trips to carpool/transit and eliminate cold-start idling.`,
      ``,
      `**Direct Impact:** Cuts your family's daily PM2.5 exposure by **−${impact.totalReductionPct}%** (**${impact.baselineExposurePm25} → ${impact.mitigatedExposurePm25} µg/m³**) and avoids **${impact.weeklyPm25AvoidedGrams} g PM2.5** + **${impact.weeklyCo2eAvoidedKg} kg CO₂e/week**.`
    ].join('\n');
  }
});

function buildContextAwareLocalReply(ctx) {
  const { profile, intent } = ctx;
  const labels = {
    sensitivities: profile.sensitivities.join(', '),
    commute: profile.commute.replace(/_/g, ' '),
    heating: profile.heatingCooking.replace(/_/g, ' '),
    home: profile.homeType.replace(/_/g, ' ')
  };

  const notesLine = profile.lifestyleNotes ? `\n_Notes factored in: ${profile.lifestyleNotes}_` : '';
  const header = `**${profile.locationName} · AQI ${profile.aqi} (${profile.aqiBand.label}, ~${profile.pm25} µg/m³ PM2.5)**\n` +
    `_Tailored for a ${profile.householdSize}-person household (${labels.sensitivities}) · ${labels.commute} (~${profile.outdoorMinutes} min/day) · ${labels.heating}_${notesLine}`;

  const handler = LOCAL_INTENT_BUILDERS[intent] || LOCAL_INTENT_BUILDERS.tailored_overview;
  return `${header}\n\n${handler({ ...ctx, labels })}`;
}

function buildFollowUpPrompts(intent, profile) {
  const promptsByIntent = {
    emergency_smog: [
      'How do I build a DIY Corsi-Rosenthal box step by step?',
      `What should my kids do for school and sports at AQI ${profile.aqi}?`,
      'Show the exact PM2.5 impact of sealing drafts and HEPA'
    ],
    daily_routine: [
      'What indoor air hacks work best for my home?',
      'How can our neighborhood start a no-idle school zone?',
      'Calculate my weekly CO2e and PM2.5 savings'
    ],
    indoor_air: [
      'Build my morning-to-night low-emission routine',
      'What sustainable heating/cooking swaps cut indoor NO2?',
      'How much does wet mopping + filtration lower risk?'
    ],
    sustainable_alternatives: [
      'How can our community organize a shared filter co-op?',
      'Compare my exposure before and after these swaps',
      'What should I do during severe evening inversions?'
    ],
    impact_analysis: [
      'How do I reduce my remaining PM2.5 exposure further?',
      `Give me a 1-day low-emission routine for ${profile.locationName}`,
      'What community actions multiply this impact?'
    ],
    community_action: [
      'Give me a daily routine for my household',
      'What are the top zero-cost indoor air hacks?',
      `Explain the direct health impact for ${profile.sensitivities.join(' & ')}`
    ],
    tailored_overview: [
      'Build my morning-to-night low-emission routine',
      'Give me low-cost indoor air quality hacks',
      'What sustainable commute/cooking swaps have the biggest impact?'
    ]
  };

  return promptsByIntent[intent] || promptsByIntent.tailored_overview;
}
