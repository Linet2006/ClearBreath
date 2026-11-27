import { renderAssistantContent } from './markdownRenderer.js';

const DOM_CACHE = new Map();

function getEl(id) {
  let el = DOM_CACHE.get(id);
  if (!el || !el.isConnected) {
    el = document.getElementById(id);
    if (el) DOM_CACHE.set(id, el);
  }
  return el;
}

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * Updates the quantified impact banner and AQI badge.
 * @param {object} plan - Generated plan payload.
 */
export function renderImpactSection(plan) {
  const { profile, impact } = plan;

  const badge = getEl('aqi-badge');
  badge.textContent = `AQI ${profile.aqi} · ${profile.aqiBand.label}`;
  badge.style.backgroundColor = profile.aqiBand.bgColor;
  badge.style.color = profile.aqiBand.color;

  getEl('location-notes').textContent =
    `${profile.locationName} · ${profile.dominantPollutant} · Peak Smog: ${profile.inversionWindow}`;

  const whoPill = getEl('who-ratio-pill');
  whoPill.textContent = `${impact.whoRatioAfter}x WHO 24h Guideline`;
  whoPill.className = impact.whoRatioAfter <= 2 ? 'pill pill-good' : 'pill pill-warn';

  getEl('metric-exposure').textContent = `${impact.mitigatedExposurePm25} µg/m³`;
  getEl('metric-exposure-sub').textContent = `Baseline: ${impact.baselineExposurePm25} µg/m³`;
  getEl('metric-reduction').textContent = `−${impact.totalReductionPct}%`;
  getEl('metric-cig-sub').textContent =
    `Cigarette eq: ${impact.baselineCigaretteEq} → ${impact.mitigatedCigaretteEq}/day`;
  getEl('metric-pm25-avoided').textContent = `${impact.weeklyPm25AvoidedGrams} g`;
  getEl('metric-co2-avoided').textContent = `${impact.weeklyCo2eAvoidedKg} kg`;

  const bulletList = getEl('direct-impact-list');
  const fragment = document.createDocumentFragment();
  for (const statement of impact.directImpactSummary) {
    fragment.appendChild(createEl('li', '', statement));
  }
  bulletList.replaceChildren(fragment);
}

/**
 * Renders or updates simulator checkboxes in place so keyboard focus is preserved on toggles.
 * @param {Array<object>} interventions - Catalog of interventions.
 * @param {string[]} activeIds - Currently enabled intervention IDs.
 * @param {Function} onToggle - Callback invoked with (id, checked).
 */
export function renderInterventionsList(interventions, activeIds, onToggle) {
  const container = getEl('interventions-list');
  const activeSet = new Set(activeIds);

  if (container.dataset.initialized === 'true') {
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    for (const checkbox of checkboxes) {
      const shouldCheck = activeSet.has(checkbox.value);
      if (checkbox.checked !== shouldCheck) {
        checkbox.checked = shouldCheck;
      }
    }
    return;
  }

  container.addEventListener('change', (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.type === 'checkbox') {
      onToggle(target.value, target.checked);
    }
  });

  const fragment = document.createDocumentFragment();
  for (const item of interventions) {
    const label = createEl('label', 'intervention-item');
    const checkbox = createEl('input');
    checkbox.type = 'checkbox';
    checkbox.checked = activeSet.has(item.id);
    checkbox.value = item.id;

    const textWrap = createEl('div');
    textWrap.appendChild(createEl('span', 'intervention-title', item.title));
    textWrap.appendChild(
      createEl(
        'span',
        'intervention-meta',
        `−${item.exposureReductionPct}% exposure · ${item.effort} · ${item.costTier} cost`
      )
    );

    label.appendChild(checkbox);
    label.appendChild(textWrap);
    fragment.appendChild(label);
  }

  container.replaceChildren(fragment);
  container.dataset.initialized = 'true';
}

function createPlanCard({ title, badgeText, badgeClass, actions, bodyText, footerText }) {
  const card = createEl('article', 'plan-block');
  const header = createEl('div', 'plan-block-header');
  header.appendChild(createEl('h3', '', title));
  header.appendChild(createEl('span', `pill ${badgeClass}`, badgeText));
  card.appendChild(header);

  if (actions) {
    const ul = createEl('ul');
    for (const action of actions) {
      ul.appendChild(createEl('li', '', action));
    }
    card.appendChild(ul);
  }

  if (bodyText) {
    card.appendChild(createEl('p', '', bodyText));
  }

  card.appendChild(createEl('p', 'plan-why', footerText));
  return card;
}

function replacePanelCards(panelId, cards) {
  const panel = getEl(panelId);
  const fragment = document.createDocumentFragment();
  for (const card of cards) {
    fragment.appendChild(card);
  }
  panel.replaceChildren(fragment);
}

/**
 * Renders the three tailored action-plan tab panels using batched fragments.
 * @param {object} plan - Generated plan payload.
 */
export function renderPlanTabs(plan) {
  replacePanelCards(
    'panel-routine',
    plan.dailyRoutine.map((block) => createPlanCard({
      title: `${block.period} (${block.timeWindow})`,
      badgeText: block.riskLevel,
      badgeClass: 'pill-neutral',
      actions: block.actions,
      footerText: `Direct Impact: ${block.whyItMatters}`
    }))
  );

  replacePanelCards(
    'panel-indoor',
    plan.indoorHacks.map((hack) => createPlanCard({
      title: hack.title,
      badgeText: hack.impact,
      badgeClass: 'pill-good',
      bodyText: hack.howTo,
      footerText: `Why it matters: ${hack.reason}`
    }))
  );

  replacePanelCards(
    'panel-alternatives',
    plan.sustainableAlternatives.map((alt) => createPlanCard({
      title: alt.domain,
      badgeText: `Current: ${alt.currentChoice}`,
      badgeClass: 'pill-neutral',
      bodyText: `Sustainable Alternative: ${alt.sustainableSwap}`,
      footerText: `Direct Impact: ${alt.directImpact}`
    }))
  );
}

/**
 * Appends a user or assistant message bubble to the chat log.
 * @param {'user'|'assistant'} role - Message sender role.
 * @param {string} content - Message text or markdown.
 */
export function appendChatMessage(role, content) {
  const container = getEl('chat-messages');
  const msgEl = createEl('div', `msg ${role === 'user' ? 'msg-user' : 'msg-assistant'}`);

  if (role === 'user') {
    msgEl.textContent = content;
  } else {
    renderAssistantContent(msgEl, content);
  }

  container.appendChild(msgEl);
  container.scrollTop = container.scrollHeight;
}

/**
 * Renders quick-prompt buttons using delegated click handling.
 * @param {string[]} prompts - Suggested follow-up prompts.
 * @param {Function} onSelectPrompt - Callback invoked with selected prompt text.
 */
export function renderQuickPrompts(prompts, onSelectPrompt) {
  const container = getEl('quick-prompts');
  if (container.dataset.bound !== 'true') {
    container.addEventListener('click', (event) => {
      const btn = event.target.closest('button.quick-prompt-btn');
      if (btn) {
        onSelectPrompt(btn.textContent);
      }
    });
    container.dataset.bound = 'true';
  }

  const fragment = document.createDocumentFragment();
  for (const promptText of prompts) {
    const btn = createEl('button', 'quick-prompt-btn', promptText);
    btn.type = 'button';
    fragment.appendChild(btn);
  }
  container.replaceChildren(fragment);
}
