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
  isSending: false,
  planAbortController: null,
  elements: null
};

const ENGINE_LABELS = Object.freeze({
  'groq-live': 'Groq Live AI',
  'gemini-live': 'Gemini Live AI',
  'clearbreath-local-ai': 'ClearBreath Local AI'
});

function getElements() {
  if (!state.elements) {
    state.elements = {
      locationSelect: document.getElementById('location-select'),
      customCityInput: document.getElementById('custom-city-input'),
      aqiInput: document.getElementById('aqi-input'),
      householdSizeInput: document.getElementById('household-size-input'),
      outdoorMinutesInput: document.getElementById('outdoor-minutes-input'),
      lifestyleNotesInput: document.getElementById('lifestyle-notes-input'),
      commuteSelect: document.getElementById('commute-select'),
      homeTypeSelect: document.getElementById('home-type-select'),
      heatingSelect: document.getElementById('heating-select'),
      budgetSelect: document.getElementById('budget-select'),
      profileForm: document.getElementById('profile-form'),
      chatForm: document.getElementById('chat-form'),
      chatInput: document.getElementById('chat-input'),
      chatSubmitBtn: document.getElementById('chat-submit-btn'),
      engineBadge: document.getElementById('engine-badge')
    };
  }
  return state.elements;
}

function readProfileFromForm() {
  const el = getElements();
  const aqiRaw = el.aqiInput.value;
  const outdoorRaw = el.outdoorMinutesInput?.value;

  const sensitivities = Array.from(
    el.profileForm.querySelectorAll('input[name="sensitivities"]:checked')
  ).map((checkbox) => checkbox.value);

  return {
    locationId: el.locationSelect.value,
    customCityName: el.customCityInput.value.trim(),
    aqi: aqiRaw === '' ? undefined : Number(aqiRaw),
    householdSize: Number(el.householdSizeInput.value) || 4,
    outdoorMinutes: outdoorRaw === '' || outdoorRaw === undefined ? 45 : Number(outdoorRaw),
    lifestyleNotes: el.lifestyleNotesInput?.value.trim() || '',
    sensitivities: sensitivities.length > 0 ? sensitivities : ['general_adult'],
    commute: el.commuteSelect.value,
    homeType: el.homeTypeSelect.value,
    heatingCooking: el.heatingSelect.value,
    budget: el.budgetSelect.value
  };
}

async function refreshPlan({ resetInterventions = false } = {}) {
  if (resetInterventions) {
    state.activeInterventions = null;
  }

  if (state.planAbortController) {
    state.planAbortController.abort();
  }
  const controller = new AbortController();
  state.planAbortController = controller;

  const profile = readProfileFromForm();
  try {
    const plan = await fetchTailoredPlan(profile, state.activeInterventions, controller.signal);
    state.activeInterventions = plan.activeInterventionIds;

    renderImpactSection(plan);
    renderInterventionsList(plan.interventions, plan.activeInterventionIds, handleInterventionToggle);
    renderPlanTabs(plan);
  } catch (err) {
    if (err?.name !== 'AbortError') {
      appendChatMessage('assistant', `Unable to refresh plan: ${err.message}`);
    }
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

  const el = getElements();
  state.isSending = true;
  el.chatSubmitBtn.disabled = true;
  el.chatSubmitBtn.textContent = 'Thinking...';

  appendChatMessage('user', trimmed);
  el.chatInput.value = '';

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

    el.engineBadge.textContent = ENGINE_LABELS[response.engine] || 'ClearBreath Local AI';
    appendChatMessage('assistant', response.reply);
    renderQuickPrompts(response.followUpPrompts || [], handleSendMessage);

    // Sync UI if the user mentioned a new city directly in chat
    if (response.updatedProfile && response.updatedProfile.locationId !== profile.locationId) {
      el.locationSelect.value = response.updatedProfile.locationId;
      el.aqiInput.value = response.updatedProfile.aqi;
      await refreshPlan({ resetInterventions: true });
    }
  } catch (err) {
    appendChatMessage('assistant', `Sorry, I could not process that request: ${err.message}`);
  } finally {
    state.isSending = false;
    el.chatSubmitBtn.disabled = false;
    el.chatSubmitBtn.textContent = 'Send';
    el.chatInput.focus();
  }
}

function setupTabs() {
  const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
  const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));

  function activateTab(selectedTab) {
    for (const tab of tabs) {
      const isSelected = tab === selectedTab;
      tab.setAttribute('aria-selected', String(isSelected));
      tab.setAttribute('tabindex', isSelected ? '0' : '-1');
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
      } else if (event.key === 'Home') {
        tabs[0].focus();
        activateTab(tabs[0]);
      } else if (event.key === 'End') {
        tabs[tabs.length - 1].focus();
        activateTab(tabs[tabs.length - 1]);
      }
    });
  });
}

async function init() {
  setupTabs();
  const el = getElements();

  try {
    const data = await fetchLocations();
    for (const loc of data.locations || []) {
      state.locationsById.set(loc.id, loc);
    }
  } catch (err) {
    console.warn('Using built-in location options:', err.message);
  }

  el.locationSelect.addEventListener('change', () => {
    const locId = el.locationSelect.value;
    const preset = state.locationsById.get(locId);
    if (preset) {
      el.aqiInput.value = preset.aqi;
      if (locId !== 'custom') {
        el.customCityInput.value = preset.name;
      }
    }
    refreshPlan({ resetInterventions: true });
  });

  let inputDebounceTimer = null;
  const scheduleRefresh = () => {
    clearTimeout(inputDebounceTimer);
    inputDebounceTimer = setTimeout(() => refreshPlan({ resetInterventions: false }), 350);
  };

  el.customCityInput.addEventListener('input', scheduleRefresh);
  el.lifestyleNotesInput?.addEventListener('input', scheduleRefresh);

  el.profileForm.addEventListener('change', (event) => {
    if (event.target !== el.locationSelect) {
      refreshPlan({ resetInterventions: true });
    }
  });

  el.chatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    handleSendMessage(el.chatInput.value);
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
