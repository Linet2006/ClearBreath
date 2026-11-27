import { config } from '../config/env.js';

const SYSTEM_PROMPT = `You are ClearBreath, an expert GenAI assistant helping families and communities navigate severe winter smog and urban air pollution.
Always tailor your response to the user's exact location, current AQI/PM2.5, household members/sensitivities, commute, home type, and heating/cooking setup.
Provide concrete, actionable advice covering low-emission daily routines, indoor air quality hacks, and sustainable alternatives, and clearly explain the direct quantified impact of each choice.
Never repeat generic intake questions when profile details are already provided. Keep responses structured, empathetic, and concise.`;

const EXTERNAL_LLM_TIMEOUT_MS = 10000;
const MAX_HISTORY_TURNS = 6;
const MAX_HISTORY_CHARS = 1200;

/**
 * Builds the shared system prompt and active household/air-quality context block.
 * @param {object} profile - Normalized user profile.
 * @param {object} impact - Calculated exposure/emission impact metrics.
 * @returns {string} Combined system instruction.
 */
export function buildSystemContextPrompt(profile, impact) {
  const contextLines = [
    'Active User Context:',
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
  if (!Array.isArray(history)) {
    return [];
  }
  return history.slice(-MAX_HISTORY_TURNS).map((turn) => ({
    role: turn.role === 'assistant' ? assistantRole : 'user',
    text: String(turn.content || '').slice(0, MAX_HISTORY_CHARS)
  }));
}

/**
 * Performs a timeout-guarded JSON POST request and returns null on non-OK or network errors.
 * @param {string} url - Provider endpoint URL.
 * @param {Record<string, string>} headers - Request headers.
 * @param {object} payload - JSON payload.
 * @param {number} [timeoutMs=10000] - Abort timeout in milliseconds.
 * @returns {Promise<object|null>} Parsed response JSON or null on fallback condition.
 */
export async function fetchJsonWithTimeout(url, headers, payload, timeoutMs = EXTERNAL_LLM_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!res.ok) {
      return null;
    }
    return await res.json();
  } catch (err) {
    if (err?.name === 'AbortError' || err instanceof TypeError || err instanceof SyntaxError) {
      return null;
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls the Groq OpenAI-compatible Chat Completions endpoint.
 * @param {object} params - Provider key, prompt context, message, and history.
 * @returns {Promise<string|null>} Generated reply or null when unavailable.
 */
export async function callGroqApi({ apiKey, message, profile, impact, history }) {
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

/**
 * Calls the Google Gemini generateContent endpoint.
 * @param {object} params - Provider key, prompt context, message, and history.
 * @returns {Promise<string|null>} Generated reply or null when unavailable.
 */
export async function callGeminiApi({ apiKey, message, profile, impact, history }) {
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
