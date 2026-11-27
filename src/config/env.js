import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

/**
 * Parses a local .env file if present without external dependencies.
 * Existing process.env values take precedence.
 * @param {string} envPath - Absolute path to .env file.
 */
export function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) {
    return;
  }
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim().replace(/^["']|["']$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadDotEnv(path.join(ROOT_DIR, '.env'));

const DEFAULT_PORT = 3000;
const parsedPort = Number.parseInt(process.env.PORT || String(DEFAULT_PORT), 10);

/**
 * Validated, immutable runtime configuration.
 */
export const config = Object.freeze({
  rootDir: ROOT_DIR,
  publicDir: path.join(ROOT_DIR, 'src', 'public'),
  port: Math.min(65535, Math.max(1, Number.isFinite(parsedPort) ? parsedPort : DEFAULT_PORT)),
  host: process.env.HOST || '0.0.0.0',
  trustProxy: process.env.TRUST_PROXY === 'true' || Boolean(process.env.RENDER),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  groqModel: (process.env.GROQ_MODEL || 'openai/gpt-oss-20b').trim(),
  maxBodyBytes: 32 * 1024,
  rateLimitWindowMs: 60 * 1000,
  rateLimitMaxRequests: 120,
  requestTimeoutMs: 15000,
  headersTimeoutMs: 10000
});
