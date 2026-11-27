/**
 * Safe, batched DOM rendering utilities.
 * Uses document.createElement, DocumentFragment, and textContent exclusively
 * (never raw innerHTML) to guarantee zero XSS exposure and minimal reflows.
 */

const LINE_BREAK_RE = /<br\s*\/?>/gi;
const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_|`[^`]+`)/g;
const TABLE_SEP_CELL_RE = /^:?-{2,}:?$/;
const HR_RE = /^[-*_]{3,}$/;
const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const ORDERED_LIST_RE = /^\d+\.\s+/;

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
 * Appends inline formatted text (**bold**, *italic*, _italic_, `code`, <br>) via safe DOM nodes.
 */
function appendFormattedInline(parent, text) {
  const segments = String(text || '').split(LINE_BREAK_RE);
  segments.forEach((segment, idx) => {
    if (idx > 0) {
      parent.appendChild(document.createElement('br'));
    }

    INLINE_TOKEN_RE.lastIndex = 0;
    let lastIndex = 0;
    let match;

    while ((match = INLINE_TOKEN_RE.exec(segment)) !== null) {
      if (match.index > lastIndex) {
        parent.appendChild(document.createTextNode(segment.slice(lastIndex, match.index)));
      }
      const token = match[0];
      if (token.startsWith('**') && token.endsWith('**')) {
        parent.appendChild(createEl('strong', '', token.slice(2, -2)));
      } else if (
        (token.startsWith('*') && token.endsWith('*')) ||
        (token.startsWith('_') && token.endsWith('_'))
      ) {
        parent.appendChild(createEl('em', '', token.slice(1, -1)));
      } else if (token.startsWith('`') && token.endsWith('`')) {
        parent.appendChild(createEl('code', '', token.slice(1, -1)));
      }
      lastIndex = match.index + token.length;
    }

    if (lastIndex < segment.length) {
      parent.appendChild(document.createTextNode(segment.slice(lastIndex)));
    }
  });
}

function parseTableRow(line) {
  return line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const cells = parseTableRow(trimmed);
  return cells.length >= 2 && cells.every((cell) => TABLE_SEP_CELL_RE.test(cell));
}

function findNextNonEmptyIndex(lines, startIdx) {
  let idx = startIdx;
  while (idx < lines.length && !lines[idx].trim()) {
    idx += 1;
  }
  return idx;
}

function createTableRow(cells, cellTag) {
  const tr = createEl('tr');
  for (const cell of cells) {
    const td = createEl(cellTag);
    appendFormattedInline(td, cell);
    tr.appendChild(td);
  }
  return tr;
}

/**
 * Parses a Markdown table starting at headerIdx, returning { node, nextIndex } or null.
 */
function tryBuildMarkdownTable(lines, headerIdx) {
  const sepIdx = findNextNonEmptyIndex(lines, headerIdx + 1);
  if (sepIdx >= lines.length || !isTableSeparator(lines[sepIdx])) {
    return null;
  }

  const wrap = createEl('div', 'table-wrap');
  const table = createEl('table', 'md-table');
  const thead = createEl('thead');
  thead.appendChild(createTableRow(parseTableRow(lines[headerIdx].trim()), 'th'));
  table.appendChild(thead);

  const tbody = createEl('tbody');
  let cursor = sepIdx + 1;
  while (cursor < lines.length) {
    const nextContentIdx = findNextNonEmptyIndex(lines, cursor);
    if (nextContentIdx >= lines.length || !lines[nextContentIdx].trim().startsWith('|')) {
      break;
    }
    tbody.appendChild(createTableRow(parseTableRow(lines[nextContentIdx].trim()), 'td'));
    cursor = nextContentIdx + 1;
  }

  table.appendChild(tbody);
  wrap.appendChild(table);
  return { node: wrap, nextIndex: cursor - 1 };
}

/**
 * Renders structured markdown-like assistant text into safe DOM elements in one fragment.
 * @param {HTMLElement} container - Target DOM element.
 * @param {string} markdownText - Raw assistant markdown string.
 */
export function renderAssistantContent(container, markdownText) {
  const lines = String(markdownText || '').split(/\r?\n/);
  const fragment = document.createDocumentFragment();
  let currentList = null;

  const flushList = () => {
    if (currentList) {
      fragment.appendChild(currentList);
      currentList = null;
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) {
      flushList();
      continue;
    }

    if (line.startsWith('|')) {
      const tableResult = tryBuildMarkdownTable(lines, i);
      if (tableResult) {
        flushList();
        fragment.appendChild(tableResult.node);
        i = tableResult.nextIndex;
        continue;
      }
    }

    if (HR_RE.test(line)) {
      flushList();
      fragment.appendChild(createEl('hr'));
      continue;
    }

    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      flushList();
      const h = createEl('h3');
      appendFormattedInline(h, headingMatch[2]);
      fragment.appendChild(h);
      continue;
    }

    if (line.startsWith('- ') || line.startsWith('* ') || line.startsWith('• ')) {
      if (!currentList || currentList.tagName !== 'UL') {
        flushList();
        currentList = createEl('ul');
      }
      const li = createEl('li');
      appendFormattedInline(li, line.slice(2));
      currentList.appendChild(li);
      continue;
    }

    if (ORDERED_LIST_RE.test(line)) {
      if (!currentList || currentList.tagName !== 'OL') {
        flushList();
        currentList = createEl('ol');
      }
      const li = createEl('li');
      appendFormattedInline(li, line.replace(ORDERED_LIST_RE, ''));
      currentList.appendChild(li);
      continue;
    }

    flushList();
    const p = createEl('p');
    appendFormattedInline(p, line);
    fragment.appendChild(p);
  }

  flushList();
  container.appendChild(fragment);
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
