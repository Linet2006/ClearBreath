# ClearBreath — GenAI Winter Smog & Urban Air Pollution Assistant

ClearBreath is a GenAI-powered web application that helps families and communities navigate severe winter smog and urban air pollution. It generates tailored **low-emission daily routines**, **indoor air quality hacks**, and **sustainable alternatives** based on your city, AQI, household sensitivities, commute, home type, and cooking/heating setup—while clearly quantifying the direct health and emission impact of every choice.

## Quick Start

```bash
# 1. Start the server (zero external npm dependencies required)
npm start
# or: node server.js

# 2. Open in your browser
http://127.0.0.1:3000
```

### Optional: Enable Live Google Gemini API
By default, ClearBreath runs its built-in **Context-Aware Local AI Engine**, so it works offline and in evaluation environments without any API key. To use live Gemini responses:
1. Copy `.env.example` to `.env` and set `GEMINI_API_KEY=your_key_here`, **or**
2. Click **AI Key (Optional)** in the app header to supply a key for your current browser session.

## Run Automated Tests

```bash
npm test
# or verbose output:
npm run test:verbose
```

## Deploy for Free (Render / Railway / Any Node 20+ Host)

ClearBreath has **zero external npm dependencies** and binds to `0.0.0.0:$PORT` automatically, so it deploys cleanly on free cloud tiers:

1. Push this repository to GitHub (`.env` is gitignored).
2. On **Render** (free Web Service) or **Railway**:
   - **Build Command:** *(leave empty or `npm test`)*
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
   - **Environment Variables:** None required (`ClearBreath Local AI` works free out of the box). Optionally set `GEMINI_API_KEY` if you have a paid/active key.

## Architecture

- `server.js` — Application entry point.
- `src/config/env.js` — Environment configuration and `.env` loader.
- `src/data/airQualityData.js` — City winter-inversion profiles, EPA AQI bands, PM2.5 estimators, and intervention catalog.
- `src/engine/impactCalculator.js` — Quantifies personal PM2.5 exposure reduction (`µg/m³`), cigarette-equivalent burden, WHO guideline ratio, and weekly PM2.5 / CO₂e avoided.
- `src/engine/planGenerator.js` — Produces location- and lifestyle-tailored routines, indoor air hacks, and sustainable alternatives.
- `src/engine/assistantEngine.js` — Intent-aware GenAI router (live Gemini API + context-aware local engine with multi-turn history & inline profile extraction, preventing static conversational loops).
- `src/server/` — Zero-dependency HTTP server with CSP/security headers, rate limiting, path traversal protection, and strict input validation.
- `src/public/` — Accessible (WCAG 2.1 AA), responsive frontend with XSS-safe DOM rendering (`createElement`/`textContent` only).
- `tests/` — Unit, security, anti-loop AI, and HTTP integration tests using `node --test`.
