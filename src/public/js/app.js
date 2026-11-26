import { fetchLocations, fetchTailoredPlan, sendChatMessage } from './apiClient.js';
import {
  appendChatMessage,
  renderImpactSection,
  renderInterventionsList,
  renderPlanTabs,
  renderQuickPrompts
} from './uiRenderer.js';

const state = {
  locationsById: new Map(),
  activeInterventions: null,
  history: [],
  isSending: false
};

function readProfileFromForm() {
  const locationId = document.getElementById('location-select').value;
  const customCityName = document.getElementById('custom-city-input').value.trim();
  const aqiRaw = document.getElementById('aqi-input').value;
  const householdSize = Number(document.getElementById('household-size-input').value) || 4;
  const outdoorRaw = document.getElementById('outdoor-minutes-input')?.value;
  const lifestyleNotes = document.getElementById('lifestyle-notes-input')?.value.trim() || '';
  const commute = document.getElementById('commute-select').value;
  const homeType = document.getElementById('home-type-select').value;
  const heatingCooking = document.getElementById('heating-select').value;
  const budget = document.getElementById('budget-select').value;

  const sensitivities = Array.from(
    document.querySelectorAll('input[name="sensitivities"]:checked')
  ).map((el) => el.value);

  return {
    locationId,
    customCityName,
    aqi: aqiRaw === '' ? undefined : Number(aqiRaw),
    householdSize,
    outdoorMinutes: outdoorRaw === '' || outdoorRaw === undefined ? 45 : Number(outdoorRaw),
    lifestyleNotes,
    sensitivities: sensitivities.length > 0 ? sensitivities : ['general_adult'],
    commute,
    homeType,
    heatingCooking,
    budget
  };
}

async function refreshPlan({ resetInterventions = false } = {}) {
  if (resetInterventions) {
    state.activeInterventions = null;
  }

  const profile = readProfileFromForm();
  try {
    const plan = await fetchTailoredPlan(profile, state.activeInterventions);
    state.activeInterventions = plan.activeInterventionIds;

    renderImpactSection(plan);
    renderInterventionsList(plan.interventions, plan.activeInterventionIds, handleInterventionToggle);
    renderPlanTabs(plan);
  } catch (err) {
    appendChatMessage('assistant', `Unable to refresh plan: ${err.message}`);
  }
}

function handleInterventionToggle(id, isChecked) {
  const current = new Set(state.activeInterventions || []);
  if (isChecked) {
    current.add(id);
  } else {
    current.delete(id);
  }
  state.activeInterventions = [...current];
  refreshPlan({ resetInterventions: false });
}

async function handleSendMessage(messageText) {
  const trimmed = messageText.trim();
  if (!trimmed || state.isSending) return;

  state.isSending = true;
  const submitBtn = document.getElementById('chat-submit-btn');
  const inputEl = document.getElementById('chat-input');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Thinking...';

  appendChatMessage('user', trimmed);
  inputEl.value = '';

  const profile = readProfileFromForm();

  try {
    const response = await sendChatMessage({
      message: trimmed,
      profile,
      activeInterventions: state.activeInterventions,
      history: state.history
    });

    state.history.push({ role: 'user', content: trimmed });
    state.history.push({ role: 'assistant', content: response.reply });
    if (state.history.length > 16) {
      state.history = state.history.slice(-16);
    }

    const engineBadge = document.getElementById('engine-badge');
    if (response.engine === 'groq-live') engineBadge.textContent = 'Groq Live AI';
    else if (response.engine === 'gemini-live') engineBadge.textContent = 'Gemini Live AI';
    else engineBadge.textContent = 'ClearBreath Local AI';

    appendChatMessage('assistant', response.reply);
    renderQuickPrompts(response.followUpPrompts || [], handleSendMessage);

    // Sync UI if the user mentioned a new city or AQI directly in chat
    if (response.updatedProfile && response.updatedProfile.locationId !== profile.locationId) {
      document.getElementById('location-select').value = response.updatedProfile.locationId;
      document.getElementById('aqi-input').value = response.updatedProfile.aqi;
      await refreshPlan({ resetInterventions: true });
    }
  } catch (err) {
    appendChatMessage('assistant', `Sorry, I could not process that request: ${err.message}`);
  } finally {
    state.isSending = false;
    submitBtn.disabled = false;
    submitBtn.textContent = 'Send';
    inputEl.focus();
  }
}

function setupTabs() {
  const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
  const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));

  function activateTab(selectedTab) {
    for (const tab of tabs) {
      const isSelected = tab === selectedTab;
      tab.setAttribute('aria-selected', String(isSelected));
      tab.classList.toggle('active', isSelected);
    }
    for (const panel of panels) {
      panel.hidden = panel.id !== selectedTab.getAttribute('aria-controls');
    }
  }

  tabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => activateTab(tab));
    tab.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight') {
        const next = tabs[(idx + 1) % tabs.length];
        next.focus();
        activateTab(next);
      } else if (event.key === 'ArrowLeft') {
        const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
        prev.focus();
        activateTab(prev);
      }
    });
  });
}

async function init() {
  setupTabs();

  try {
    const data = await fetchLocations();
    for (const loc of data.locations || []) {
      state.locationsById.set(loc.id, loc);
    }
  } catch {
    // Non-fatal: static select options still work
  }

  const locationSelect = document.getElementById('location-select');
  const customCityInput = document.getElementById('custom-city-input');
  const aqiInput = document.getElementById('aqi-input');

  locationSelect.addEventListener('change', () => {
    const locId = locationSelect.value;
    const preset = state.locationsById.get(locId);
    if (preset) {
      aqiInput.value = preset.aqi;
      if (locId !== 'custom') {
        customCityInput.value = preset.name;
      }
    }
    refreshPlan({ resetInterventions: true });
  });

  let inputDebounceTimer = null;
  const scheduleRefresh = () => {
    clearTimeout(inputDebounceTimer);
    inputDebounceTimer = setTimeout(() => refreshPlan({ resetInterventions: false }), 350);
  };

  customCityInput.addEventListener('input', scheduleRefresh);
  document.getElementById('lifestyle-notes-input')?.addEventListener('input', scheduleRefresh);

  document.getElementById('profile-form').addEventListener('change', (event) => {
    if (event.target !== locationSelect) {
      refreshPlan({ resetInterventions: true });
    }
  });

  document.getElementById('chat-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = document.getElementById('chat-input');
    handleSendMessage(input.value);
  });

  await refreshPlan({ resetInterventions: true });

  const initialPrompts = [
    'Build my morning-to-night low-emission routine',
    'What indoor air quality hacks work best for my home?',
    'Explain the direct impact of carpooling & clean cooking',
    'What should we do during a severe AQI 300+ emergency?'
  ];
  renderQuickPrompts(initialPrompts, handleSendMessage);

  appendChatMessage(
    'assistant',
    'Welcome to **ClearBreath**. Your action plan and exposure simulator above are already tailored to your selected city and household profile. Ask any question below—or click a quick prompt—to get specific routines, DIY indoor filtration steps, or community initiatives.'
  );
}

init();
