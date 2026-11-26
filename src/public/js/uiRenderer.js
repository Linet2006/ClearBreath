/**
 * Safe DOM rendering utilities.
 * Uses document.createElement and textContent exclusively (never raw innerHTML)
 * to guarantee zero XSS exposure.
 */

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * Appends inline formatted text (**bold**, *italic*, _italic_, `code`) safely using DOM nodes.
 */
function appendFormattedInline(parent, text) {
  const segments = String(text || '').split(/<br\s*\/?>/gi);
  segments.forEach((segment, idx) => {
    if (idx > 0) {
      parent.appendChild(document.createElement('br'));
    }
    const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_|`[^`]+`)/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenRegex.exec(segment)) !== null) {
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
  return cells.length >= 2 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

/**
 * Renders structured markdown-like assistant text into safe DOM elements.
 */
export function renderAssistantContent(container, markdownText) {
  const lines = String(markdownText || '').split(/\r?\n/);
  let currentList = null;

  const flushList = () => {
    if (currentList) {
      container.appendChild(currentList);
      currentList = null;
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) {
      flushList();
      continue;
    }

    // Markdown table block (skip any blank lines between header, separator, and body rows)
    if (line.startsWith('|')) {
      let nextIdx = i + 1;
      while (nextIdx < lines.length && !lines[nextIdx].trim()) {
        nextIdx += 1;
      }
      if (nextIdx < lines.length && isTableSeparator(lines[nextIdx])) {
        flushList();
        const wrap = createEl('div', 'table-wrap');
        const table = createEl('table', 'md-table');
        const thead = createEl('thead');
        const headRow = createEl('tr');
        for (const cell of parseTableRow(line)) {
          const th = createEl('th');
          appendFormattedInline(th, cell);
          headRow.appendChild(th);
        }
        thead.appendChild(headRow);
        table.appendChild(thead);

        const tbody = createEl('tbody');
        i = nextIdx + 1;
        while (i < lines.length) {
          const rowLine = lines[i].trim();
          if (!rowLine) {
            // Look ahead: if next non-empty line is still a table row, continue table
            let lookAhead = i + 1;
            while (lookAhead < lines.length && !lines[lookAhead].trim()) {
              lookAhead += 1;
            }
            if (lookAhead < lines.length && lines[lookAhead].trim().startsWith('|')) {
              i = lookAhead;
              continue;
            }
            break;
          }
          if (!rowLine.startsWith('|')) {
            break;
          }
          const tr = createEl('tr');
          for (const cell of parseTableRow(rowLine)) {
            const td = createEl('td');
            appendFormattedInline(td, cell);
            tr.appendChild(td);
          }
          tbody.appendChild(tr);
          i += 1;
        }
        i -= 1; // Step back one so outer loop increments cleanly
        table.appendChild(tbody);
        wrap.appendChild(table);
        container.appendChild(wrap);
        continue;
      }
    }

    if (/^[-*_]{3,}$/.test(line)) {
      flushList();
      container.appendChild(createEl('hr'));
      continue;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const h = createEl('h3');
      appendFormattedInline(h, headingMatch[2]);
      container.appendChild(h);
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

    if (/^\d+\.\s+/.test(line)) {
      if (!currentList || currentList.tagName !== 'OL') {
        flushList();
        currentList = createEl('ol');
      }
      const li = createEl('li');
      appendFormattedInline(li, line.replace(/^\d+\.\s+/, ''));
      currentList.appendChild(li);
      continue;
    }

    flushList();
    const p = createEl('p');
    appendFormattedInline(p, line);
    container.appendChild(p);
  }
  flushList();
}

export function renderImpactSection(plan) {
  const { profile, impact } = plan;

  const badge = document.getElementById('aqi-badge');
  badge.textContent = `AQI ${profile.aqi} · ${profile.aqiBand.label}`;
  badge.style.backgroundColor = profile.aqiBand.bgColor;
  badge.style.color = profile.aqiBand.color;

  document.getElementById('location-notes').textContent =
    `${profile.locationName} · ${profile.dominantPollutant} · Peak Smog: ${profile.inversionWindow}`;

  const whoPill = document.getElementById('who-ratio-pill');
  whoPill.textContent = `${impact.whoRatioAfter}x WHO 24h Guideline`;
  whoPill.className = impact.whoRatioAfter <= 2 ? 'pill pill-good' : 'pill pill-warn';

  document.getElementById('metric-exposure').textContent = `${impact.mitigatedExposurePm25} µg/m³`;
  document.getElementById('metric-exposure-sub').textContent = `Baseline: ${impact.baselineExposurePm25} µg/m³`;
  document.getElementById('metric-reduction').textContent = `−${impact.totalReductionPct}%`;
  document.getElementById('metric-cig-sub').textContent =
    `Cigarette eq: ${impact.baselineCigaretteEq} → ${impact.mitigatedCigaretteEq}/day`;
  document.getElementById('metric-pm25-avoided').textContent = `${impact.weeklyPm25AvoidedGrams} g`;
  document.getElementById('metric-co2-avoided').textContent = `${impact.weeklyCo2eAvoidedKg} kg`;

  const bulletList = document.getElementById('direct-impact-list');
  bulletList.replaceChildren();
  for (const statement of impact.directImpactSummary) {
    bulletList.appendChild(createEl('li', '', statement));
  }
}

export function renderInterventionsList(interventions, activeIds, onToggle) {
  const container = document.getElementById('interventions-list');
  container.replaceChildren();
  const activeSet = new Set(activeIds);

  for (const item of interventions) {
    const label = createEl('label', 'intervention-item');
    const checkbox = createEl('input');
    checkbox.type = 'checkbox';
    checkbox.checked = activeSet.has(item.id);
    checkbox.value = item.id;
    checkbox.addEventListener('change', () => onToggle(item.id, checkbox.checked));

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
    container.appendChild(label);
  }
}

export function renderPlanTabs(plan) {
  // 1. Daily Routine
  const routinePanel = document.getElementById('panel-routine');
  routinePanel.replaceChildren();
  for (const block of plan.dailyRoutine) {
    const card = createEl('article', 'plan-block');
    const header = createEl('div', 'plan-block-header');
    header.appendChild(createEl('h3', '', `${block.period} (${block.timeWindow})`));
    header.appendChild(createEl('span', 'pill pill-neutral', block.riskLevel));
    card.appendChild(header);

    const ul = createEl('ul');
    for (const action of block.actions) {
      ul.appendChild(createEl('li', '', action));
    }
    card.appendChild(ul);
    card.appendChild(createEl('p', 'plan-why', `Direct Impact: ${block.whyItMatters}`));
    routinePanel.appendChild(card);
  }

  // 2. Indoor Air Hacks
  const indoorPanel = document.getElementById('panel-indoor');
  indoorPanel.replaceChildren();
  for (const hack of plan.indoorHacks) {
    const card = createEl('article', 'plan-block');
    const header = createEl('div', 'plan-block-header');
    header.appendChild(createEl('h3', '', hack.title));
    header.appendChild(createEl('span', 'pill pill-good', hack.impact));
    card.appendChild(header);
    card.appendChild(createEl('p', '', hack.howTo));
    card.appendChild(createEl('p', 'plan-why', `Why it matters: ${hack.reason}`));
    indoorPanel.appendChild(card);
  }

  // 3. Sustainable Alternatives
  const altPanel = document.getElementById('panel-alternatives');
  altPanel.replaceChildren();
  for (const alt of plan.sustainableAlternatives) {
    const card = createEl('article', 'plan-block');
    const header = createEl('div', 'plan-block-header');
    header.appendChild(createEl('h3', '', alt.domain));
    header.appendChild(createEl('span', 'pill pill-neutral', `Current: ${alt.currentChoice}`));
    card.appendChild(header);
    card.appendChild(createEl('p', '', `Sustainable Alternative: ${alt.sustainableSwap}`));
    card.appendChild(createEl('p', 'plan-why', `Direct Impact: ${alt.directImpact}`));
    altPanel.appendChild(card);
  }
}

export function appendChatMessage(role, content) {
  const container = document.getElementById('chat-messages');
  const msgEl = createEl('div', `msg ${role === 'user' ? 'msg-user' : 'msg-assistant'}`);

  if (role === 'user') {
    msgEl.textContent = content;
  } else {
    renderAssistantContent(msgEl, content);
  }

  container.appendChild(msgEl);
  container.scrollTop = container.scrollHeight;
}

export function renderQuickPrompts(prompts, onSelectPrompt) {
  const container = document.getElementById('quick-prompts');
  container.replaceChildren();

  for (const promptText of prompts) {
    const btn = createEl('button', 'quick-prompt-btn', promptText);
    btn.type = 'button';
    btn.addEventListener('click', () => onSelectPrompt(promptText));
    container.appendChild(btn);
  }
}
