import { config } from './src/config/env.js';
import { createAppServer } from './src/server/httpServer.js';

const server = createAppServer(config);

server.listen(config.port, config.host, () => {
  console.log(`ClearBreath server running at http://${config.host}:${config.port}`);
  const modeLabel = config.groqApiKey
    ? `GenAI mode: Live Groq (${config.groqModel}) with local fallback`
    : config.geminiApiKey
      ? `GenAI mode: Live Gemini (${config.geminiModel}) with local fallback`
      : 'GenAI mode: Context-aware ClearBreath Local AI (set GROQ_API_KEY or GEMINI_API_KEY in .env for live LLM)';
  console.log(modeLabel);
});
