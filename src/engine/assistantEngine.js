import { config } from '../config/env.js';
import { calculateImpact } from './impactCalculator.js';
import { callGeminiApi, callGroqApi } from './llmProviders.js';
import {
  buildContextAwareLocalReply,
  buildFollowUpPrompts,
  detectIntent,
  extractInlineProfileCues
} from './localAssistant.js';
import { getRecommendedInterventionIds, normalizeProfile } from './profileNormalizer.js';

export { detectIntent, extractInlineProfileCues };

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
 * Generates an assistant reply using configured live LLM providers (Groq, Gemini),
 * falling back cleanly to the context-aware local reasoning engine.
 *
 * @param {object} params - Assistant request parameters.
 * @param {string} params.message - User prompt.
 * @param {object} [params.profile] - Household and location profile.
 * @param {string[]|null} [params.activeInterventions=null] - Active intervention IDs.
 * @param {Array<{role: string, content: string}>} [params.history=[]] - Prior turns.
 * @param {boolean} [params.forceLocal=false] - Skip external LLM calls (used in deterministic tests).
 * @returns {Promise<object>} Assistant response payload.
 */
export async function generateAssistantReply({
  message,
  profile: rawProfile,
  activeInterventions = null,
  history = [],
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

  const geminiKey = forceLocal ? '' : (config.geminiApiKey || '').trim();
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
