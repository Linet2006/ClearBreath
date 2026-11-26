import { config } from '../config/env.js';
import { LOCATION_PROFILES } from '../data/airQualityData.js';
import { calculateImpact } from './impactCalculator.js';
import { getRecommendedInterventionIds, normalizeProfile } from './planGenerator.js';

const SYSTEM_PROMPT = `You are ClearBreath, an expert GenAI assistant helping families and communities navigate severe winter smog and urban air pollution.
Always tailor your response to the user's exact location, current AQI/PM2.5, household members/sensitivities, commute, home type, and heating/cooking setup.
Provide concrete, actionable advice covering low-emission daily routines, indoor air quality hacks, and sustainable alternatives, and clearly explain the direct quantified impact of each choice.
Never repeat generic intake questions when profile details are already provided. Keep responses structured, empathetic, and concise.`;

/**
 * Classifies the user's message into a concrete intent so responses are always relevant
 * and never stuck in a generic intake loop.
 * @param {string} message - User message text.
 * @returns {string} Detected intent identifier.
 */
export function detectIntent(message) {
  const text = message.toLowerCase();

  if (/(emergency|hazardous|300\+|400\+|breathing|wheez|asthma attack|chest|severe|red alert)/.test(text)) {
    return 'emergency_smog';
  }
  if (/(community|neighbor|rwa|apartment|society|policy|local|group|share|no-idle|co-op)/.test(text)) {
    return 'community_action';
  }
  if (/(routine|schedule|morning|evening|school|walk|jog|exercise|commute|time|window|when)/.test(text)) {
    return 'daily_routine';
  }
  if (/(indoor|purifier|hepa|corsi|filter|ventilation|window|cook|stove|mop|plant|sleep|bedroom)/.test(text)) {
    return 'indoor_air';
  }
  if (/(alternative|sustainable|carpool|transit|metro|ev|solar|induction|wood|heater|replace|swap)/.test(text)) {
    return 'sustainable_alternatives';
  }
  if (/(impact|why|difference|how much|reduce|co2|pm2\.5|health|benefit|calculate|numbers|stat)/.test(text)) {
    return 'impact_analysis';
  }
  return 'tailored_overview';
}

/**
 * Extracts inline profile updates if the user mentions a city or sensitivity in chat.
 * @param {string} message - User message text.
 * @param {object} currentProfile - Current normalized profile.
 * @returns {object} Updated profile (or unchanged copy).
 */
export function extractInlineProfileCues(message, currentProfile) {
  const text = message.toLowerCase();
  const updates = {};

  for (const [id, loc] of Object.entries(LOCATION_PROFILES)) {
    if (id === 'custom') continue;
    const cityToken = loc.name.split(',')[0].toLowerCase();
    if (text.includes(cityToken)) {
      updates.locationId = id;
      updates.aqi = loc.aqi;
      updates.pm25 = loc.pm25;
      break;
    }
  }

  const aqiMatch = text.match(/aqi\s*(?:is|of|:|=)?\s*(\d{2,3})/i);
  if (aqiMatch) {
    updates.aqi = Math.min(500, Math.max(10, Number.parseInt(aqiMatch[1], 10)));
  }

  const extraSensitivities = new Set(currentProfile.sensitivities);
  if (/(asthma|inhaler|copd|respiratory)/.test(text)) extraSensitivities.add('asthma');
  if (/(child|kid|toddler|baby|infant|school)/.test(text)) extraSensitivities.add('children');
  if (/(elder|senior|grandparent|parent|aging)/.test(text)) extraSensitivities.add('seniors');
  if (/(pregnant|pregnancy)/.test(text)) extraSensitivities.add('pregnant');

  if (extraSensitivities.size !== currentProfile.sensitivities.length) {
    updates.sensitivities = [...extraSensitivities];
  }

  if (Object.keys(updates).length === 0) {
    return currentProfile;
  }
  return normalizeProfile({ ...currentProfile, ...updates });
}

/**
 * Generates an assistant reply using Google Gemini if an API key is configured,
 * otherwise uses the deterministic context-aware local GenAI reasoning engine.
 *
 * @param {object} params
 * @param {string} params.message - User prompt.
 * @param {object} params.profile - User profile.
 * @param {string[]} [params.activeInterventions] - Active intervention IDs.
 * @param {Array<{role: string, content: string}>} [params.history] - Prior conversation turns.
 * @param {string} [params.apiKeyOverride] - Optional per-request Gemini API key.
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
    try {
      const groqText = await callGroqApi({
        apiKey: groqKey,
        message,
        profile,
        impact,
        history
      });
      if (groqText) {
        return {
          reply: groqText,
          intent,
          engine: 'groq-live',
          updatedProfile: profile,
          impact,
          followUpPrompts: buildFollowUpPrompts(intent, profile)
        };
      }
    } catch {
      // Fall through cleanly to next provider or local engine
    }
  }

  const effectiveApiKey = forceLocal ? '' : (apiKeyOverride || config.geminiApiKey || '').trim();
  if (effectiveApiKey) {
    try {
      const geminiText = await callGeminiApi({
        apiKey: effectiveApiKey,
        message,
        profile,
        impact,
        history
      });
      if (geminiText) {
        return {
          reply: geminiText,
          intent,
          engine: 'gemini-live',
          updatedProfile: profile,
          impact,
          followUpPrompts: buildFollowUpPrompts(intent, profile)
        };
      }
    } catch {
      // Fall through cleanly to local context-aware engine so human/automated users never see an error
    }
  }

  const reply = buildContextAwareLocalReply({
    message,
    intent,
    profile,
    impact,
    activeIds,
    history
  });

  return {
    reply,
    intent,
    engine: 'clearbreath-local-ai',
    updatedProfile: profile,
    impact,
    followUpPrompts: buildFollowUpPrompts(intent, profile)
  };
}

/**
 * Builds the shared system prompt + active household/air-quality context block.
 */
function buildSystemContextPrompt(profile, impact) {
  const contextBlock = [
    `Active User Context:`,
    `- Location: ${profile.locationName} (AQI ${profile.aqi} [${profile.aqiBand.label}], PM2.5 ~${profile.pm25} µg/m³)`,
    `- Inversion Peaks: ${profile.inversionWindow} | Best Ventilation: ${profile.bestVentilationWindow}`,
    `- Household: ${profile.householdSize} people (Sensitivities: ${profile.sensitivities.join(', ')})`,
    `- Commute: ${profile.commute} (~${profile.outdoorMinutes} min/day outdoors) | Home: ${profile.homeType} | Heating/Cooking: ${profile.heatingCooking} | Budget: ${profile.budget}`,
    profile.lifestyleNotes ? `- Additional Lifestyle/Home Notes: ${profile.lifestyleNotes}` : null,
    `- Current Simulated Exposure: ${impact.baselineExposurePm25} -> ${impact.mitigatedExposurePm25} µg/m³ (−${impact.totalReductionPct}%), avoiding ${impact.weeklyPm25AvoidedGrams}g PM2.5 & ${impact.weeklyCo2eAvoidedKg}kg CO2e/week.`
  ].filter(Boolean).join('\n');

  return `${SYSTEM_PROMPT}\n\n${contextBlock}`;
}

/**
 * Calls Groq Chat Completions API (OpenAI-compatible) with a strict 10s timeout.
 */
async function callGroqApi({ apiKey, message, profile, impact, history }) {
  const endpoint = 'https://api.groq.com/openai/v1/chat/completions';
  const systemContent = buildSystemContextPrompt(profile, impact);

  const recentTurns = (Array.isArray(history) ? history.slice(-6) : []).map((turn) => ({
    role: turn.role === 'assistant' ? 'assistant' : 'user',
    content: String(turn.content || '').slice(0, 1200)
  }));

  const payload = {
    model: config.groqModel,
    messages: [
      { role: 'system', content: systemContent },
      ...recentTurns,
      { role: 'user', content: message }
    ],
    temperature: 0.4,
    max_tokens: 2500
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    return typeof text === 'string' && text.trim() ? text.trim() : null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls Google Gemini REST API with a strict 10s timeout.
 */
async function callGeminiApi({ apiKey, message, profile, impact, history }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.geminiModel)}:generateContent`;
  const systemText = buildSystemContextPrompt(profile, impact);

  const recentTurns = (Array.isArray(history) ? history.slice(-6) : []).map((turn) => ({
    role: turn.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(turn.content || '').slice(0, 1200) }]
  }));

  const payload = {
    systemInstruction: {
      parts: [{ text: systemText }]
    },
    contents: [
      ...recentTurns,
      { role: 'user', parts: [{ text: message }] }
    ],
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 1200
    }
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === 'string' && text.trim() ? text.trim() : null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Generates a deeply tailored, non-repetitive response using the active profile,
 * quantified impact, and conversation history.
 */
function buildContextAwareLocalReply({ message, intent, profile, impact, activeIds, history }) {
  const turnCount = Array.isArray(history) ? history.length : 0;
  const sensitivitiesLabel = profile.sensitivities.join(', ');
  const commuteLabel = profile.commute.replace(/_/g, ' ');
  const heatingLabel = profile.heatingCooking.replace(/_/g, ' ');
  const homeLabel = profile.homeType.replace(/_/g, ' ');

  const notesLine = profile.lifestyleNotes ? `\n_Notes factored in: ${profile.lifestyleNotes}_` : '';
  const header = `**${profile.locationName} · AQI ${profile.aqi} (${profile.aqiBand.label}, ~${profile.pm25} µg/m³ PM2.5)**\n` +
    `_Tailored for a ${profile.householdSize}-person household (${sensitivitiesLabel}) · ${commuteLabel} (~${profile.outdoorMinutes} min/day) · ${heatingLabel}_${notesLine}`;

  let body = '';

  switch (intent) {
    case 'emergency_smog':
      body = [
        `### Immediate Severe-Smog Protection Protocol`,
        `1. **Create a Clean-Air Sanctuary Room:** Move ${sensitivitiesLabel} members into one interior room, close windows, seal door gaps with damp towels, and run HEPA or a DIY Corsi-Rosenthal box continuously.`,
        `2. **Pause Outdoor Exposure:** Cancel outdoor exercise and non-essential trips during ${profile.inversionWindow}. If travel is unavoidable, wear a fit-tested N95/KF94 mask.`,
        `3. **Eliminate Indoor Spikes:** Do not use ${heatingLabel === 'wood biomass' ? 'wood/biomass heating' : 'unvented gas burners'}, candles, or incense; switch to electric kettle/induction and wet-mop floors.`,
        ``,
        `**Direct Impact:** Combining a clean room with sealed drafts and zero indoor combustion cuts inhaled PM2.5 from **${impact.baselineExposurePm25} µg/m³** down to **${impact.mitigatedExposurePm25} µg/m³** (−${impact.totalReductionPct}%), dropping daily smoke-equivalent burden from ~${impact.baselineCigaretteEq} to ~${impact.mitigatedCigaretteEq} cigarettes/day.`
      ].join('\n');
      break;

    case 'daily_routine':
      body = [
        `### Low-Emission Daily Routine for ${profile.locationName}`,
        `- **Morning Peak (${profile.inversionWindow.split(' and ')[0]}):** Keep windows sealed. For your **${commuteLabel}** commute, ${
          profile.commute === 'car_solo'
            ? 'set cabin AC to Recirculate, avoid cold-start idling, or shift to carpool/Metro to cut tailpipe PM2.5 by ~75%.'
            : profile.commute === 'walk_bike'
              ? 'use low-traffic side streets and wear a snug N95/KF94 mask (outdoor cycling at AQI ' + profile.aqi + ' increases lung particle dose 3x).'
              : 'wait away from idling buses/curbs and keep an N95/KF94 on during platform transfers.'
        }`,
        `- **Safe Afternoon Window (${profile.bestVentilationWindow}):** Boundary-layer mixing peaks now—run errands, walk pets, and briefly cross-ventilate for 10–15 minutes if AQI dips below 200.`,
        `- **Evening & Sleep:** Seal drafts before dusk and pre-clean bedrooms 1 hour before bed.`,
        ``,
        `**Direct Impact:** Shifting errands and commutes out of inversion peaks reduces personal PM2.5 exposure by **${impact.pm25ReducedUg} µg/m³** daily and avoids **${impact.weeklyCo2eAvoidedKg} kg CO₂e/week**.`
      ].join('\n');
      break;

    case 'indoor_air':
      body = [
        `### Indoor Air Quality Hacks (${homeLabel} · ${profile.budget.replace('_', ' ')} budget)`,
        `- **Filtration:** ${
          profile.budget === 'zero_cost'
            ? 'Consolidate family time in one interior room, seal window cracks with tape/towels, and use wet towels at door bottoms.'
            : 'Build a DIY Corsi-Rosenthal box (4 MERV-13 filters + 20" box fan) in the main bedroom—it delivers ~450 CFM CADR at 1/5th the cost of commercial purifiers.'
        }`,
        `- **Cooking & Fuel (${heatingLabel}):** ${
          profile.heatingCooking === 'wood_biomass'
            ? 'Urgently transition indoor wood/biomass heating to an oil-filled electric radiator—indoor wood smoke adds ~48 µg/m³ PM2.5.'
            : profile.heatingCooking === 'gas_stove'
              ? 'Always run your range hood on high before lighting gas, and offload boiling/simmering to an electric kettle or induction plate.'
              : 'Your electric/induction setup already avoids indoor NO2 spikes—just use pan lids and exhaust during high-heat frying.'
        }`,
        `- **Dust Control:** Wet-mop hard floors daily instead of dry sweeping, which resuspends toxic winter soot at child breathing height.`,
        ``,
        `**Direct Impact:** These indoor steps account for the largest share of your **${impact.totalReductionPct}% exposure reduction** (down to **${impact.mitigatedExposurePm25} µg/m³**), protecting **${sensitivitiesLabel}** overnight.`
      ].join('\n');
      break;

    case 'sustainable_alternatives':
      body = [
        `### Sustainable Alternatives & Community Swaps`,
        `- **Transport Swap:** Replacing solo car trips with a 3-person school/work carpool or Metro/bus cuts per-capita tailpipe PM2.5 and brake dust by **~70%** (**4.6 g PM2.5** and **24.5 kg CO₂e avoided/week**).`,
        `- **Clean Energy Swap:** Shifting from **${heatingLabel}** to induction + thermal curtains reduces indoor NO2 and cuts winter heating energy demand by **~20%**.`,
        `- **Zero-Idle Pledge:** Eliminating 10 minutes/day of cold-start car idling saves fuel and prevents concentrated toxic exhaust outside homes and schools.`,
        ``,
        `**Direct Impact:** Across your ${profile.householdSize}-person household, these swaps prevent **${impact.weeklyPm25AvoidedGrams} g of primary PM2.5** and **${impact.weeklyCo2eAvoidedKg} kg CO₂e** every week.`
      ].join('\n');
      break;

    case 'impact_analysis':
      body = [
        `### Quantified Impact of Your ${activeIds.length} Active Choices`,
        `- **Inhaled PM2.5 Reduction:** **${impact.baselineExposurePm25} µg/m³ → ${impact.mitigatedExposurePm25} µg/m³** (**−${impact.totalReductionPct}%**, saving **${impact.pm25ReducedUg} µg/m³** every day).`,
        `- **Health Burden Equivalent:** Drops from **~${impact.baselineCigaretteEq}** to **~${impact.mitigatedCigaretteEq} cigarettes/day** equivalent for your ${sensitivitiesLabel} household.`,
        `- **Weekly Emissions Avoided:** **${impact.weeklyPm25AvoidedGrams} g PM2.5** and **${impact.weeklyCo2eAvoidedKg} kg CO₂e** kept out of ${profile.locationName}'s winter airshed.`,
        `- **WHO Guideline Check:** Current mitigated indoor level is **${impact.whoRatioAfter}x** the WHO 24-hour guideline (15 µg/m³)${impact.whoRatioAfter > 2 ? ' — adding HEPA/DIY filtration and clean cooking will close the remaining gap.' : ' — well-controlled for severe winter conditions.'}`
      ].join('\n');
      break;

    case 'community_action':
      body = [
        `### Community & Neighborhood Smog Action for ${profile.locationName}`,
        `- **School Drop-Off No-Idle Zone:** Coordinate with 10+ parents and school staff to enforce engines-off zones at gates—reduces child roadside PM2.5 spikes by **~40%**.`,
        `- **Bulk MERV-13 Filter Co-op:** Pool orders with neighbors for box fans and MERV-13 filters to lower DIY purifier costs by **~30%** for vulnerable seniors and low-income families.`,
        `- **Shared Carpool Roster & Biomass Reporting:** Set up a street-level carpool chat and report open leaf/trash burning during ${profile.inversionWindow}.`,
        ``,
        `**Direct Impact:** If just 20 households in your block adopt your current plan, the neighborhood avoids **${(impact.weeklyPm25AvoidedGrams * 20).toFixed(0)} g of PM2.5** and **${(impact.weeklyCo2eAvoidedKg * 20).toFixed(0)} kg CO₂e** every week.`
      ].join('\n');
      break;

    default: {
      const followUpNote = turnCount > 0
        ? `Building on our conversation for **${profile.locationName}** (and your question: _"${message.slice(0, 80)}"_), here is your updated breakdown:`
        : `Here is your personalized winter-smog action plan for **${profile.locationName}**:`;
      body = [
        followUpNote,
        `1. **Low-Emission Routine:** Stay indoors during **${profile.inversionWindow}**; shift errands/ventilation to **${profile.bestVentilationWindow}** and use an N95/KF94 for **${commuteLabel}** trips.`,
        `2. **Indoor Air Hack:** Run a HEPA or DIY Corsi-Rosenthal box in the main bedroom, wet-mop instead of dry sweeping, and vent **${heatingLabel}** fumes.`,
        `3. **Sustainable Alternative:** Shift solo trips to carpool/transit and eliminate cold-start idling.`,
        ``,
        `**Direct Impact:** Cuts your family's daily PM2.5 exposure by **−${impact.totalReductionPct}%** (**${impact.baselineExposurePm25} → ${impact.mitigatedExposurePm25} µg/m³**) and avoids **${impact.weeklyPm25AvoidedGrams} g PM2.5** + **${impact.weeklyCo2eAvoidedKg} kg CO₂e/week**.`
      ].join('\n');
      break;
    }
  }

  return `${header}\n\n${body}`;
}

function buildFollowUpPrompts(intent, profile) {
  const promptsByIntent = {
    emergency_smog: [
      'How do I build a DIY Corsi-Rosenthal box step by step?',
      'What should my kids do for school and sports at AQI ' + profile.aqi + '?',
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
      'Give me a 1-day low-emission routine for ' + profile.locationName,
      'What community actions multiply this impact?'
    ],
    community_action: [
      'Give me a daily routine for my household',
      'What are the top zero-cost indoor air hacks?',
      'Explain the direct health impact for ' + profile.sensitivities.join(' & ')
    ],
    tailored_overview: [
      'Build my morning-to-night low-emission routine',
      'Give me low-cost indoor air quality hacks',
      'What sustainable commute/cooking swaps have the biggest impact?'
    ]
  };

  return promptsByIntent[intent] || promptsByIntent.tailored_overview;
}
