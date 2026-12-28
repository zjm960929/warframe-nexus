import { badge, el } from '../dom.js';
import { icon } from '../icons.js';
import { loadVersionedJson } from '../versioned-data.js';
import {
  KIM_FABLES_START_CONVERSATION,
  KIM_MIN_QUERY_LENGTH,
  KIM_SAVE_SECTIONS,
  buildKimFlowGraph,
  clearAllKimSaves,
  clearKimFablesSave,
  clearKimSectionSave,
  cloneKimState,
  collectKimExternalState,
  createKimFablesSave,
  createKimSectionSave,
  createKimSession,
  findKimRoom,
  getKimFablesMissingPrerequisites,
  getKimRoomLabel,
  getKimSaveSection,
  prepareKimData,
  readKimFablesSave,
  readKimSectionSave,
  searchKim,
  systemText,
  writeKimFablesSave,
  writeKimSectionSave,
} from '../kim.js';

const MAX_GROUPS = 80;
const MAX_MATCHES_PER_GROUP = 4;
const SECTION_RESET_LABEL_KEYS = {
  'hex-contacts': 'kim.reset.hexContacts',
  roundtable: 'kim.reset.roundtable',
  'demon-trio': 'kim.reset.demonTrio',
  fables: 'kim.reset.fables',
};

const EMOJI = {
  RETRO_EMOJI_ANNOYED1: '😒',
  RETRO_EMOJI_ANNOYED2: '😠',
  RETRO_EMOJI_AOICAT: '🐱',
  RETRO_EMOJI_AWHUG: '🤗',
  RETRO_EMOJI_CAT: '🐈',
  RETRO_EMOJI_CHEEKY: '😏',
  RETRO_EMOJI_COOLARMSUP: '😎',
  RETRO_EMOJI_COW: '🐄',
  RETRO_EMOJI_DOG: '🐕',
  RETRO_EMOJI_FLOWERS: '💐',
  RETRO_EMOJI_FOOD: '🍜',
  RETRO_EMOJI_GIVELOVE: '💝',
  RETRO_EMOJI_GLARE: '😠',
  RETRO_EMOJI_HAPPY1: '😄',
  RETRO_EMOJI_HAPPY2: '😁',
  RETRO_EMOJI_HAPPYARMSUP: '🙌',
  RETRO_EMOJI_HAPPYHAND: '✋',
  RETRO_EMOJI_HEART: '❤️',
  RETRO_EMOJI_HORRIFIED: '😱',
  RETRO_EMOJI_JOY: '😂',
  RETRO_EMOJI_KNIFE: '🔪',
  RETRO_EMOJI_MUSIC1: '🎵',
  RETRO_EMOJI_MUSIC2: '🎶',
  RETRO_EMOJI_OHNO: '😧',
  RETRO_EMOJI_PASSGLASSES: '🕶️',
  RETRO_EMOJI_PUMPEDUP: '💪',
  RETRO_EMOJI_SHRUG: '🤷',
  RETRO_EMOJI_SLEEPING: '😴',
  RETRO_EMOJI_SMITTEN: '😍',
  RETRO_EMOJI_SNEAKY: '😏',
  RETRO_EMOJI_STARE: '👀',
  RETRO_EMOJI_SUNGLASSES: '😎',
  RETRO_EMOJI_SWEAT: '😅',
  RETRO_EMOJI_THUMBSUP: '👍',
  RETRO_EMOJI_TINYSMILE: '🙂',
  RETRO_EMOJI_TWOHUGS: '🤗',
  RETRO_EMOJI_WHOA: '😮',
  RETRO_EMOJI_WINK: '😉',
  RETRO_EMOJI_WUT: '😵',
  RETRO_EMOJI_YUM: '😋',
};

function richText(text) {
  const fragment = document.createDocumentFragment();
  const value = String(text ?? '');
  const pattern = /<([A-Z0-9_]+)>/g;
  let last = 0;
  for (const match of value.matchAll(pattern)) {
    if (match.index > last) fragment.append(value.slice(last, match.index));
    const token = match[1];
    const symbol = EMOJI[token];
    if (symbol) {
      const node = el('span', { class: 'kim-emoji', text: symbol, title: token });
      node.setAttribute('role', 'img');
      node.setAttribute('aria-label', token.replaceAll('_', ' ').toLowerCase());
      fragment.append(node);
    } else {
      fragment.append(match[0]);
    }
    last = match.index + match[0].length;
  }
  if (last < value.length) fragment.append(value.slice(last));
  return fragment;
}

function deltaLabel(value) {
  return value > 0 ? `+${value}` : String(value);
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const FLOW_NODE_WIDTH = 228;
const FLOW_NODE_HEIGHT = 104;
const FLOW_PADDING = 28;
const FLOW_MIN_ZOOM = 0.05;
const FLOW_MAX_ZOOM = 1.5;
const FLOW_ZOOM_BUTTON_STEP = 5;
const FLOW_TEXT_MAX_UNITS = 14;

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value != null) node.setAttribute(key, String(value));
  }
  return node;
}

function plainFlowText(text) {
  return String(text ?? '')
    .replace(/<([A-Z0-9_]+)>/g, (token, name) => EMOJI[name] || token)
    .replace(/\r\n?/g, '\n');
}

function flowCharUnits(ch) {
  if (ch.codePointAt(0) >= 0x1f000) return 1;
  if (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u2000-\u206f]/.test(ch)) {
    return 1;
  }
  if (/[ilI1.,'!:;| ]/.test(ch)) return 0.36;
  if (/[MW@%wm]/.test(ch)) return 0.86;
  if (/[A-Z]/.test(ch)) return 0.68;
  return 0.56;
}

function wrapFlowText(value, maxUnits = FLOW_TEXT_MAX_UNITS, maxLines = 3) {
  const paragraphs = plainFlowText(value).split('\n');
  const lines = [];
  for (const paragraph of paragraphs) {
    if (!paragraph) {
      lines.push('');
      continue;
    }
    let line = '';
    let units = 0;
    for (const ch of paragraph) {
      const width = flowCharUnits(ch);
      if (units + width > maxUnits && line) {
        lines.push(line.trimEnd());
        line = '';
        units = 0;
      }
      line += ch;
      units += width;
    }
    if (line) lines.push(line.trimEnd());
  }
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  const chars = [...kept[maxLines - 1]];
  let units = chars.reduce((sum, ch) => sum + flowCharUnits(ch), 0);
  while (chars.length && units + 1 > maxUnits) {
    const removed = chars.pop();
    units -= flowCharUnits(removed);
  }
  kept[maxLines - 1] = `${chars.join('').trimEnd()}…`;
  return kept;
}

function flowEdgePath(from, to) {
  const sx = from.x + FLOW_NODE_WIDTH;
  const sy = from.y + FLOW_NODE_HEIGHT / 2;
  const tx = to.x;
  const ty = to.y + FLOW_NODE_HEIGHT / 2;
  const span = Math.max(50, Math.abs(tx - sx) * 0.42);
  const c1 = sx + span;
  const c2 = tx - span;
  return `M ${sx} ${sy} C ${c1} ${sy}, ${c2} ${ty}, ${tx} ${ty}`;
}

export function createKimPage({ i18n, lang }) {
  const playerName = i18n.t('kim.player');
  let data = null;
  let session = null;
  let fablesSave = readKimFablesSave();
  const sectionSaves = new Map(
    KIM_SAVE_SECTIONS
      .filter((section) => section.kind === 'manual')
      .map((section) => [section.id, readKimSectionSave(section.id)]),
  );
  let view = 'search';
  let initialized = false;
  let alive = true;
  let searchTimer = 0;
  let embeddedData = null;
  let flowOrigin = 'search';
  let flowRoomId = '';
  let flowConvo = '';
  let flowGraph = null;
  let flowSvg = null;
  let flowZoom = 1;
  let flowChartSize = { width: 1, height: 1 };
  let flowSelectedNodeId = null;
  let flowDrag = null;
  let suppressFlowClick = false;
  let suppressFlowClickTimer = 0;

  const loadingPanel = el('div', { class: 'panel kim-loading', attrs: { role: 'status' } },
    el('span', { class: 'kim-loading__mark', attrs: { 'aria-hidden': 'true' } }),
    el('p', { text: i18n.t('common.loading') }),
  );
  const errorPanel = el('div', { class: 'panel kim-error', attrs: { role: 'alert' }, hidden: true });
  const retryButton = el('button', {
    type: 'button',
    class: 'button button--primary',
    text: i18n.t('common.retry'),
    onClick: () => loadData(),
  });

  const searchInput = el('input', {
    id: 'kim-search-input',
    type: 'search',
    class: 'kim-search__input',
    placeholder: i18n.t('kim.search.hint', { min: KIM_MIN_QUERY_LENGTH }),
    autocomplete: 'off',
    spellcheck: false,
    attrs: { 'aria-label': i18n.t('kim.search.label') },
  });
  const clearSearch = el('button', {
    type: 'button',
    class: 'kim-search__clear',
    attrs: { 'aria-label': i18n.t('kim.search.clear') },
    hidden: true,
    onClick: () => {
      searchInput.value = '';
      runSearch();
      searchInput.focus();
    },
  }, icon('close'));
  const searchStatus = el('p', {
    class: 'kim-search__status',
    attrs: { role: 'status', 'aria-live': 'polite' },
    text: i18n.t('kim.search.empty', { min: KIM_MIN_QUERY_LENGTH }),
  });
  const resultsHost = el('div', { class: 'kim-results' });
  const searchPanel = el('section', {
    id: 'kim-search-panel',
    class: 'panel kim-panel',
    attrs: { 'aria-labelledby': 'kim-search-title' },
    hidden: true,
  },
    el('div', { class: 'kim-panel__heading' },
      el('h2', { id: 'kim-search-title', text: i18n.t('kim.search.title') }),
    ),
    el('search', {
      class: 'kim-search',
      attrs: { 'aria-label': i18n.t('kim.search.label') },
    },
      el('div', { class: 'kim-search__field' },
        icon('search', 'icon kim-search__icon'),
        searchInput,
        clearSearch,
      ),
    ),
    searchStatus,
    resultsHost,
  );

  const roomSelect = el('select', { id: 'kim-room-select', class: 'kim-select' });
  const convoSelect = el('select', { id: 'kim-convo-select', class: 'kim-select' });
  const restartButton = el('button', {
    type: 'button',
    class: 'button button--primary',
    onClick: () => restartSimulation(),
  }, icon('refresh'), i18n.t('kim.sim.restart'));
  const flowButton = el('button', {
    type: 'button',
    class: 'button button--ghost',
    onClick: () => openFlowchart(roomSelect.value, convoSelect.value, 'sim'),
  }, icon('layout'), i18n.t('kim.sim.flowchart'));
  const sectionResetLabel = el('span');
  const sectionResetButton = el('button', {
    type: 'button',
    class: 'button button--ghost kim-sim__reset',
    hidden: true,
    onClick: () => resetCurrentSection(),
  }, icon('refresh'), sectionResetLabel);
  const resetAllButton = el('button', {
    type: 'button',
    class: 'button button--ghost kim-sim__reset-all',
    onClick: () => resetAllKimSimulation(),
  }, icon('refresh'), i18n.t('kim.sim.resetAll'));
  const totalChemistry = el('span', { class: 'badge badge--gold kim-chemistry-total', hidden: true });
  const fablesWarning = el('p', {
    class: 'inline-warning kim-sim__warning',
    attrs: { role: 'status', 'aria-live': 'polite' },
    hidden: true,
  });
  const historyHost = el('ol', {
    class: 'kim-chat',
    attrs: { 'aria-live': 'polite', 'aria-label': i18n.t('kim.sim.historyLabel') },
  });
  const choicesHost = el('div', { class: 'kim-choices-host' });
  const simHeading = el('h2', {
    id: 'kim-sim-title',
    attrs: { tabindex: '-1' },
    text: i18n.t('kim.sim.title'),
  });
  const simPanel = el('section', {
    id: 'kim-sim-panel',
    class: 'panel kim-panel kim-sim',
    attrs: { 'aria-labelledby': 'kim-sim-title' },
    hidden: true,
  },
    el('div', { class: 'kim-panel__heading kim-sim__heading' },
      simHeading,
      resetAllButton,
    ),
    el('div', { class: 'kim-sim__controls' },
      el('div', { class: 'kim-field' },
        el('label', { for: 'kim-room-select', text: i18n.t('kim.sim.character') }),
        roomSelect,
      ),
      el('div', { class: 'kim-field' },
        el('label', { for: 'kim-convo-select', text: i18n.t('kim.sim.conversation') }),
        convoSelect,
      ),
      el('div', { class: 'kim-sim__actions' }, restartButton, flowButton, sectionResetButton),
    ),
    fablesWarning,
    el('div', { class: 'kim-sim__status' },
      totalChemistry,
    ),
    historyHost,
    choicesHost,
  );

  const flowHeading = el('h2', {
    id: 'kim-flow-title',
    attrs: { tabindex: '-1' },
    text: i18n.t('kim.flow.title'),
  });
  const flowSubtitle = el('p', { class: 'kim-flowchart__subtitle' });
  const flowBackButton = el('button', {
    type: 'button',
    class: 'button button--ghost',
    onClick: () => backFromFlowchart(),
  }, el('span', { text: '←', attrs: { 'aria-hidden': 'true' } }), i18n.t('kim.flow.back'));
  const flowSimulateButton = el('button', {
    type: 'button',
    class: 'button button--primary',
    onClick: () => simulateFromFlowchart(),
  }, icon('messenger'), i18n.t('kim.search.simulate'));
  const flowZoomOutButton = el('button', {
    type: 'button',
    class: 'kim-flowchart__zoom-button',
    text: '−',
    attrs: { 'aria-label': i18n.t('kim.flow.zoomOut') },
    onClick: () => stepFlowZoom(-FLOW_ZOOM_BUTTON_STEP),
  });
  const flowZoomSlider = el('input', {
    type: 'range',
    min: '5',
    max: '150',
    step: '1',
    value: '100',
    class: 'kim-flowchart__zoom-slider',
    attrs: {
      'aria-label': i18n.t('kim.flow.zoomSliderLabel'),
      'aria-controls': 'kim-flow-viewport',
    },
    onInput: () => changeFlowZoom(Number(flowZoomSlider.value) / 100, { center: true }),
  });
  const flowZoomInButton = el('button', {
    type: 'button',
    class: 'kim-flowchart__zoom-button',
    text: '+',
    attrs: { 'aria-label': i18n.t('kim.flow.zoomIn') },
    onClick: () => stepFlowZoom(FLOW_ZOOM_BUTTON_STEP),
  });
  const flowZoomLabel = el('span', {
    class: 'kim-flowchart__zoom',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const flowSummary = el('p', { class: 'kim-flowchart__summary' });
  const flowViewport = el('div', {
    id: 'kim-flow-viewport',
    class: 'kim-flowchart__viewport',
    attrs: { role: 'region', tabindex: '0', 'aria-label': i18n.t('kim.flow.viewportLabel') },
  });
  const flowOutline = el('div', {
    class: 'visually-hidden',
    attrs: { role: 'region', 'aria-labelledby': 'kim-flow-outline-title' },
  });
  const flowPanel = el('section', {
    id: 'kim-flow-panel',
    class: 'panel kim-panel kim-flowchart-panel',
    attrs: { 'aria-labelledby': 'kim-flow-title' },
    hidden: true,
  },
    el('div', { class: 'kim-flowchart__heading' },
      el('div', { class: 'kim-panel__heading' },
        flowHeading,
        flowSubtitle,
      ),
      el('div', { class: 'kim-flowchart__heading-actions' }, flowBackButton, flowSimulateButton),
    ),
    el('div', { class: 'kim-flowchart__toolbar' },
      el('div', {
        class: 'kim-flowchart__zoom-controls',
        attrs: { role: 'group', 'aria-label': i18n.t('kim.flow.zoomLabel') },
      }, flowZoomOutButton, flowZoomSlider, flowZoomInButton, flowZoomLabel),
      flowSummary,
    ),
    flowViewport,
    flowOutline,
  );

  roomSelect.addEventListener('change', () => {
    selectRoom(roomSelect.value);
  });
  convoSelect.addEventListener('change', () => {
    if (convoSelect.value) startSimulation(roomSelect.value, convoSelect.value);
  });

  const searchTab = el('button', {
    type: 'button',
    class: 'is-active',
    attrs: { 'aria-controls': 'kim-search-panel', 'aria-pressed': 'true' },
    disabled: true,
    text: i18n.t('kim.tab.search'),
    onClick: () => setView('search'),
  });
  const simTab = el('button', {
    type: 'button',
    attrs: { 'aria-controls': 'kim-sim-panel', 'aria-pressed': 'false' },
    disabled: true,
    text: i18n.t('kim.tab.simulator'),
    onClick: () => setView('sim'),
  });
  const modeSwitch = el('div', {
    class: 'switch-group kim-mode-switch',
    attrs: { role: 'group', 'aria-label': i18n.t('kim.tabsLabel') },
  }, searchTab, simTab);

  const header = el('header', { class: 'page-heading kim-heading' },
    el('p', { class: 'eyebrow', text: i18n.t('kim.eyebrow') }),
    el('div', { class: 'page-heading__title' },
      el('h1', { text: i18n.t('kim.title') }),
      modeSwitch,
    ),
  );

  const root = el('div', { class: 'kim-page' },
    header,
    loadingPanel,
    errorPanel,
    searchPanel,
    simPanel,
    flowPanel,
  );

  function setView(next) {
    view = next === 'sim' || next === 'flowchart' ? next : 'search';
    searchPanel.hidden = view !== 'search';
    simPanel.hidden = view !== 'sim';
    flowPanel.hidden = view !== 'flowchart';
    const activeView = view === 'flowchart' ? flowOrigin : view;
    for (const [tab, active] of [[searchTab, activeView === 'search'], [simTab, activeView === 'sim']]) {
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-pressed', String(active));
    }
  }

  function applyData(payload, { background = false } = {}) {
    data = prepareKimData(payload);
    if (!initialized) {
      initialized = true;
      loadingPanel.hidden = true;
      errorPanel.hidden = true;
      searchTab.disabled = false;
      simTab.disabled = false;
      roomSelect.replaceChildren(...data.rooms.map((room) => el('option', {
        value: room.id,
        text: getKimRoomLabel(room, lang),
      })));
      setView('search');
      runSearch();
      selectRoom(data.rooms[0]?.id || '');
    } else {
      runSearch();
      if (view === 'flowchart' && flowRoomId && flowConvo) renderFlowchart();
    }
    if (background) root.dataset.dataUpdated = 'true';
  }

  function showLoadError(error) {
    if (!alive) return;
    console.warn('Could not load KIM data:', error);
    loadingPanel.hidden = true;
    errorPanel.hidden = false;
    errorPanel.replaceChildren(
      el('p', { text: i18n.t('kim.loadError') }),
      el('div', { class: 'button-row' }, retryButton),
    );
  }

  async function loadData() {
    errorPanel.hidden = true;
    if (!initialized) loadingPanel.hidden = false;
    const embedded = globalThis.__WF_NEXUS_EMBEDDED__;
    if (embedded?.kim) {
      embeddedData ||= prepareKimData(embedded.kim);
      applyData(embeddedData);
      return;
    }
    try {
      const payload = await loadVersionedJson({
        cacheKey: 'kim',
        dataPath: './data/kim.json',
        versionsKey: 'kim',
        onUpdate: (fresh) => {
          if (alive) applyData(fresh, { background: true });
        },
      });
      if (alive && payload) applyData(payload);
    } catch (error) {
      showLoadError(error);
    }
  }

  function runSearch() {
    window.clearTimeout(searchTimer);
    searchTimer = 0;
    if (!data) return;
    clearSearch.hidden = !searchInput.value;
    const result = searchKim(data, searchInput.value, lang, playerName);
    if (!result.query) {
      searchStatus.textContent = i18n.t('kim.search.empty', { min: KIM_MIN_QUERY_LENGTH });
      resultsHost.replaceChildren();
      return;
    }
    if (result.tooShort) {
      searchStatus.textContent = i18n.t('kim.search.tooShort', { min: KIM_MIN_QUERY_LENGTH });
      resultsHost.replaceChildren();
      return;
    }
    if (!result.groups.length) {
      searchStatus.textContent = i18n.t('kim.search.noResults', { query: searchInput.value.trim() });
      resultsHost.replaceChildren();
      return;
    }
    searchStatus.textContent = i18n.t('kim.search.count', {
      conversations: result.conversationCount,
      matches: result.matchCount,
    });
    const fragments = [];
    if (result.groups.length > MAX_GROUPS) {
      fragments.push(el('p', {
        class: 'kim-results__capped',
        text: i18n.t('kim.search.capped', { shown: MAX_GROUPS, total: result.groups.length }),
      }));
    }
    for (const group of result.groups.slice(0, MAX_GROUPS)) {
      const visible = group.matches.slice(0, MAX_MATCHES_PER_GROUP);
      const overflow = group.matches.length - visible.length;
      fragments.push(el('article', { class: 'kim-result-card' },
        el('header', { class: 'kim-result-card__head' },
          el('div', {},
            el('p', { class: 'kim-result-card__room', text: group.roomLabel }),
            el('h3', { text: group.convo }),
          ),
          badge(i18n.t('kim.search.matches', { count: group.matches.length }), 'muted'),
        ),
        el('ul', { class: 'kim-result-messages' },
          visible.map((message) => el('li', { class: 'kim-result-message' },
            el('span', {
              class: `kim-message-speaker${message.kind === 'choice' ? ' kim-message-speaker--player' : ''}`,
              text: message.speaker,
            }),
            el('p', { class: 'kim-result-message__text' }, richText(message.text)),
          )),
        ),
        overflow > 0
          ? el('p', {
            class: 'kim-result-card__overflow',
            text: i18n.t('kim.search.moreMatches', { count: overflow }),
          })
          : null,
        el('div', { class: 'kim-result-card__actions' },
          el('button', {
            type: 'button',
            class: 'button button--ghost',
            onClick: () => openFlowchart(group.roomId, group.convo, 'search'),
          }, icon('layout'), i18n.t('kim.search.flowchart')),
          el('button', {
            type: 'button',
            class: 'button button--primary',
            onClick: () => openSimulator(group.roomId, group.convo),
          }, icon('messenger'), i18n.t('kim.search.simulate')),
        ),
      ));
    }
    resultsHost.replaceChildren(...fragments);
  }

  function scheduleSearch() {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(runSearch, 120);
  }

  searchInput.addEventListener('input', scheduleSearch);
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && searchInput.value) {
      searchInput.value = '';
      runSearch();
    }
  });

  function selectRoom(roomId, preferredConvo, { persist = true } = {}) {
    const room = findKimRoom(data, roomId);
    if (!room) return;
    roomSelect.value = room.id;
    const section = getKimSaveSection(room.id);
    const canResetSection = section && section.id !== 'hex-group';
    sectionResetButton.hidden = !canResetSection;
    sectionResetLabel.textContent = canResetSection
      ? i18n.t(SECTION_RESET_LABEL_KEYS[section.id])
      : '';
    convoSelect.replaceChildren(...room.conversations.map((convo) => el('option', {
      value: convo,
      text: convo,
    })));
    let convo = preferredConvo;
    if (!room.conversations.includes(convo)) {
      const savedConvo = room.persistentState && fablesSave.roomId === room.id
        ? fablesSave.lastConversation
        : '';
      convo = room.conversations.includes(savedConvo) ? savedConvo : room.conversations[0];
    }
    if (convo) {
      convoSelect.value = convo;
      startSimulation(room.id, convo, { persist });
    }
  }

  function flowNodeInfo(entry) {
    const node = entry.node;
    if (entry.kind === 'dialogue' || entry.kind === 'choice' || entry.kind === 'actor') {
      return { kind: entry.kind, meta: entry.speaker || '', body: entry.text || '' };
    }
    if (entry.kind === 'start') {
      return { kind: 'start', meta: i18n.t('kim.flow.type.start'), body: node.content || '' };
    }
    if (entry.kind === 'end') {
      return { kind: 'end', meta: i18n.t('kim.flow.type.end'), body: i18n.t('kim.flow.ended') };
    }
    if (entry.kind === 'chemistry') {
      return {
        kind: 'chemistry',
        meta: i18n.t('kim.flow.type.chemistry'),
        body: deltaLabel(node.chemistry || 0),
      };
    }
    if (entry.kind === 'checkBool' || entry.kind === 'checkScript') {
      return {
        kind: 'condition',
        meta: i18n.t('kim.flow.type.condition'),
        body: entry.kind === 'checkBool' ? (node.content || '') : `${node.script?.fn || ''}()`,
      };
    }
    if (entry.kind === 'checkMulti' || entry.kind === 'checkCounter') {
      const expressions = (node.outputs || []).map((output) => output.expression).filter(Boolean);
      const prefix = node.counter ? `${node.counter}: ` : '';
      return { kind: 'condition', meta: i18n.t('kim.flow.type.condition'), body: `${prefix}${expressions.join(' / ')}` };
    }
    if (entry.kind === 'setBool' || entry.kind === 'resetBool') {
      return {
        kind: 'system',
        meta: i18n.t('kim.flow.type.system'),
        body: `${node.content || ''} = ${entry.kind === 'setBool'}`,
      };
    }
    if (entry.kind === 'special') {
      return {
        kind: 'system',
        meta: i18n.t('kim.flow.type.system'),
        body: (node.other || []).map((info) => info.tag).join(' / '),
      };
    }
    if (entry.kind === 'checkpoint') {
      return {
        kind: 'system',
        meta: i18n.t('kim.flow.type.checkpoint'),
        body: node.content || '',
      };
    }
    if (entry.kind === 'wait') {
      return {
        kind: 'system',
        meta: i18n.t('kim.flow.type.wait'),
        body: node.content || node.script?.fn || '',
      };
    }
    return {
      kind: 'system',
      meta: i18n.t('kim.flow.type.system'),
      body: node.content || node.script?.fn || node.counter || entry.kind,
    };
  }

  function selectFlowNode(id) {
    if (!flowGraph) return;
    flowSelectedNodeId = id;
    for (const group of flowViewport.querySelectorAll('.kim-flow-node')) {
      const selected = Number(group.getAttribute('data-node-id')) === id;
      group.classList.toggle('is-selected', selected);
      group.setAttribute('aria-pressed', String(selected));
    }
  }

  function handleFlowPointerDown(event) {
    if (!flowSvg || flowDrag) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    flowDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: flowViewport.scrollLeft,
      scrollTop: flowViewport.scrollTop,
      moved: false,
    };
  }

  function handleFlowPointerMove(event) {
    if (!flowDrag || event.pointerId !== flowDrag.pointerId) return;
    const dx = event.clientX - flowDrag.startX;
    const dy = event.clientY - flowDrag.startY;
    if (!flowDrag.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      flowDrag.moved = true;
      flowViewport.classList.add('is-dragging');
    }
    if (event.cancelable) event.preventDefault();
    flowViewport.scrollLeft = flowDrag.scrollLeft - dx;
    flowViewport.scrollTop = flowDrag.scrollTop - dy;
  }

  function endFlowDrag(event) {
    if (!flowDrag || event.pointerId !== flowDrag.pointerId) return;
    const { moved } = flowDrag;
    flowDrag = null;
    flowViewport.classList.remove('is-dragging');
    if (moved) {
      suppressFlowClick = true;
      window.clearTimeout(suppressFlowClickTimer);
      suppressFlowClickTimer = window.setTimeout(() => {
        suppressFlowClick = false;
      }, 0);
    }
  }

  function cancelFlowDrag() {
    flowDrag = null;
    flowViewport.classList.remove('is-dragging');
  }

  flowViewport.addEventListener('pointerdown', handleFlowPointerDown);
  // Window-level listeners keep panning active across nodes and touch implicit
  // pointer capture, without taking capture away from touch scrolling.
  window.addEventListener('pointermove', handleFlowPointerMove);
  window.addEventListener('pointerup', endFlowDrag);
  window.addEventListener('pointercancel', endFlowDrag);
  window.addEventListener('blur', cancelFlowDrag);
  flowViewport.addEventListener('click', (event) => {
    if (suppressFlowClick) {
      event.preventDefault();
      event.stopPropagation();
      suppressFlowClick = false;
      window.clearTimeout(suppressFlowClickTimer);
    }
  }, true);

  function changeFlowZoom(nextZoom, { center = false } = {}) {
    if (!flowSvg) return;
    const clamped = Math.min(FLOW_MAX_ZOOM, Math.max(FLOW_MIN_ZOOM, nextZoom));
    const oldZoom = flowZoom;
    const centerX = flowViewport.scrollLeft + flowViewport.clientWidth / 2;
    const centerY = flowViewport.scrollTop + flowViewport.clientHeight / 2;
    flowZoom = clamped;
    flowSvg.setAttribute('width', String(Math.ceil(flowChartSize.width * clamped)));
    flowSvg.setAttribute('height', String(Math.ceil(flowChartSize.height * clamped)));
    const percent = Math.round(clamped * 100);
    flowZoomLabel.textContent = `${percent}%`;
    flowZoomSlider.value = String(percent);
    flowZoomSlider.setAttribute('aria-valuetext', `${percent}%`);
    if (center && oldZoom > 0) {
      const ratio = clamped / oldZoom;
      flowViewport.scrollLeft = Math.max(0, centerX * ratio - flowViewport.clientWidth / 2);
      flowViewport.scrollTop = Math.max(0, centerY * ratio - flowViewport.clientHeight / 2);
    }
  }

  function stepFlowZoom(deltaPercent) {
    const currentPercent = Math.round(flowZoom * 100);
    changeFlowZoom((currentPercent + deltaPercent) / 100, { center: true });
  }

  function renderFlowchart() {
    if (!data) return;
    const graph = buildKimFlowGraph(data, flowRoomId, flowConvo, lang, { playerName });
    flowGraph = graph;
    flowSvg = null;
    flowDrag = null;
    flowViewport.classList.remove('is-dragging');
    if (!graph || !graph.nodes.length) {
      flowSubtitle.textContent = '';
      flowSummary.textContent = '';
      flowOutline.replaceChildren();
      flowViewport.replaceChildren(el('p', { class: 'empty-state', text: i18n.t('kim.flow.empty') }));
      return;
    }
    flowSubtitle.textContent = `${graph.roomLabel} · ${graph.convo}`;
    flowSummary.textContent = i18n.t('kim.flow.summary', {
      nodes: graph.nodes.length,
      edges: graph.edges.length,
    });
    flowSelectedNodeId = graph.nodes.find((entry) => entry.kind === 'start')?.id ?? graph.nodes[0].id;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let positioned = 0;
    const coordinates = new Map();
    for (const entry of graph.nodes) {
      const pos = entry.node.pos;
      if (Array.isArray(pos) && Number.isFinite(pos[0]) && Number.isFinite(pos[1])) {
        coordinates.set(entry.id, [pos[0], pos[1]]);
        minX = Math.min(minX, pos[0]);
        minY = Math.min(minY, pos[1]);
        maxX = Math.max(maxX, pos[0]);
        maxY = Math.max(maxY, pos[1]);
        positioned += 1;
      }
    }
    if (!positioned) {
      minX = 0;
      minY = 0;
      maxX = 0;
      maxY = 0;
    }
    let extra = 0;
    for (const entry of graph.nodes) {
      if (coordinates.has(entry.id)) continue;
      const pos = [maxX + FLOW_NODE_WIDTH + 80, minY + extra * (FLOW_NODE_HEIGHT + 36)];
      coordinates.set(entry.id, pos);
      maxX = Math.max(maxX, pos[0]);
      maxY = Math.max(maxY, pos[1]);
      extra += 1;
    }
    for (const entry of graph.nodes) {
      const pos = coordinates.get(entry.id);
      entry.x = pos[0] - minX + FLOW_PADDING;
      entry.y = pos[1] - minY + FLOW_PADDING;
    }
    const chartWidth = maxX - minX + FLOW_NODE_WIDTH + FLOW_PADDING * 2;
    const chartHeight = maxY - minY + FLOW_NODE_HEIGHT + FLOW_PADDING * 2;
    flowChartSize = { width: chartWidth, height: chartHeight };

    const svg = svgEl('svg', {
      class: 'kim-flowchart__svg',
      viewBox: `0 0 ${chartWidth} ${chartHeight}`,
      role: 'group',
      'aria-labelledby': 'kim-flow-title',
    });
    const defs = svgEl('defs');
    const marker = svgEl('marker', {
      id: 'kim-flow-arrow',
      viewBox: '0 0 8 8',
      refX: '7',
      refY: '4',
      markerWidth: '8',
      markerHeight: '8',
      orient: 'auto',
      markerUnits: 'userSpaceOnUse',
    });
    marker.append(svgEl('path', { d: 'M 0 0 L 8 4 L 0 8 Z', class: 'kim-flow-arrow' }));
    defs.append(marker);
    svg.append(defs);

    const byId = new Map(graph.nodes.map((entry) => [entry.id, entry]));
    const edgeLayer = svgEl('g', { class: 'kim-flowchart__edges', 'aria-hidden': 'true' });
    for (const edge of graph.edges) {
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      if (!from || !to) continue;
      const path = svgEl('path', {
        d: flowEdgePath(from, to),
        class: `kim-flow-edge${edge.kind === 'branch' ? ' kim-flow-edge--branch' : ''}`,
        'marker-end': 'url(#kim-flow-arrow)',
      });
      edgeLayer.append(path);
    }
    svg.append(edgeLayer);

    const nodeLayer = svgEl('g', { class: 'kim-flowchart__nodes' });
    for (const entry of graph.nodes) {
      const info = flowNodeInfo(entry);
      const selected = entry.id === flowSelectedNodeId;
      const group = svgEl('g', {
        class: `kim-flow-node kim-flow-node--${info.kind}${selected ? ' is-selected' : ''}`,
        transform: `translate(${entry.x} ${entry.y})`,
        'data-node-id': entry.id,
        tabindex: '0',
        role: 'button',
        'aria-pressed': String(selected),
        'aria-label': `${info.meta}: ${plainFlowText(info.body)}`,
      });
      const title = svgEl('title');
      title.textContent = `${info.meta}: ${plainFlowText(info.body)}`;
      group.append(title);
      group.append(svgEl('rect', {
        width: FLOW_NODE_WIDTH,
        height: FLOW_NODE_HEIGHT,
        rx: '12',
        class: 'kim-flow-node__box',
      }));
      group.append(svgEl('rect', {
        width: '5',
        height: FLOW_NODE_HEIGHT,
        rx: '2.5',
        class: 'kim-flow-node__accent',
      }));
      const meta = svgEl('text', { x: '14', y: '22', class: 'kim-flow-node__meta' });
      const metaText = plainFlowText(info.meta);
      meta.textContent = metaText.length > 26 ? `${metaText.slice(0, 25)}…` : metaText;
      group.append(meta);
      for (const [index, line] of wrapFlowText(info.body, FLOW_TEXT_MAX_UNITS, 3).entries()) {
        const textLine = svgEl('text', { x: '14', y: String(49 + index * 21), class: 'kim-flow-node__text' });
        textLine.textContent = line;
        group.append(textLine);
      }
      group.addEventListener('click', () => selectFlowNode(entry.id));
      group.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.repeat && !event.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          selectFlowNode(entry.id);
        } else if (event.key === ' ') {
          event.preventDefault();
        }
      });
      group.addEventListener('keyup', (event) => {
        if (event.key !== ' ') return;
        event.preventDefault();
        selectFlowNode(entry.id);
      });
      nodeLayer.append(group);
    }
    svg.append(nodeLayer);
    flowViewport.replaceChildren(svg);
    flowSvg = svg;

    const nodePosition = new Map(graph.nodes.map((entry, index) => [entry.id, index]));
    const outlineItems = graph.nodes.map((entry, index) => {
      const info = flowNodeInfo(entry);
      const connections = graph.edges
        .filter((edge) => edge.from === entry.id)
        .map((edge) => {
          const target = byId.get(edge.to);
          const targetInfo = target ? flowNodeInfo(target) : null;
          const branch = edge.kind === 'branch'
            ? (edge.label === 'true'
              ? i18n.t('kim.flow.branchTrue')
              : edge.label === 'false' ? i18n.t('kim.flow.branchFalse')
                : edge.label || i18n.t('kim.flow.branch'))
            : '';
          return el('li', {
            text: `${branch ? `${branch} · ` : ''}${i18n.t('kim.flow.leadsTo')} `
              + `${(nodePosition.get(edge.to) ?? 0) + 1}. `
              + `${targetInfo?.meta || ''}: ${plainFlowText(targetInfo?.body || '')}`,
          });
        });
      return el('li', {},
        el('p', { text: `${info.meta}: ${plainFlowText(info.body)}` }),
        connections.length ? el('ul', {}, ...connections) : null,
      );
    });
    flowOutline.replaceChildren(
      el('h3', { id: 'kim-flow-outline-title', text: i18n.t('kim.flow.outlineTitle') }),
      el('ol', {}, ...outlineItems),
    );

    const fit = Math.min(
      1,
      (flowViewport.clientWidth - 8) / chartWidth,
      (flowViewport.clientHeight - 8) / chartHeight,
    );
    changeFlowZoom(Math.max(0.8, Math.min(1, fit)), { center: false });
    const start = byId.get(graph.startId) || graph.nodes[0];
    flowViewport.scrollTo({
      left: Math.max(0, (start.x - FLOW_PADDING) * flowZoom),
      top: Math.max(0, (start.y - FLOW_PADDING) * flowZoom),
    });
  }

  function openFlowchart(roomId, convo, origin = 'search') {
    if (!data || !roomId || !convo) return;
    flowOrigin = origin === 'sim' ? 'sim' : 'search';
    flowRoomId = roomId;
    flowConvo = convo;
    flowSelectedNodeId = null;
    setView('flowchart');
    renderFlowchart();
    flowPanel.scrollIntoView({ block: 'start', behavior: 'auto' });
    requestAnimationFrame(() => flowHeading.focus({ preventScroll: true }));
  }

  function backFromFlowchart() {
    setView(flowOrigin);
    if (flowOrigin === 'sim') {
      simPanel.scrollIntoView({ block: 'start', behavior: 'auto' });
      requestAnimationFrame(() => simHeading.focus({ preventScroll: true }));
    } else {
      searchPanel.scrollIntoView({ block: 'start', behavior: 'auto' });
      requestAnimationFrame(() => searchInput.focus({ preventScroll: true }));
    }
  }

  function simulateFromFlowchart() {
    if (!flowRoomId || !flowConvo || !data) return;
    if (flowOrigin === 'sim'
      && session
      && roomSelect.value === flowRoomId
      && convoSelect.value === flowConvo) {
      setView('sim');
      simPanel.scrollIntoView({ block: 'start', behavior: 'auto' });
      requestAnimationFrame(() => simHeading.focus({ preventScroll: true }));
      return;
    }
    openSimulator(flowRoomId, flowConvo);
  }

  function openSimulator(roomId, convo) {
    if (!data) return;
    setView('sim');
    selectRoom(roomId, convo);
    simPanel.scrollIntoView({ block: 'start', behavior: 'auto' });
    requestAnimationFrame(() => simHeading.focus({ preventScroll: true }));
  }

  function startSimulation(roomId, convo, { persist = true } = {}) {
    if (!data) return;
    const room = findKimRoom(data, roomId);
    const section = getKimSaveSection(roomId);
    const initialState = section?.kind === 'fables'
      ? (fablesSave.roomId === room.id ? fablesSave : undefined)
      : (section?.kind === 'manual' ? sectionSaves.get(section.id) : undefined);
    const externalSaves = new Map(sectionSaves);
    if (fablesSave.roomId) externalSaves.set('fables', fablesSave);
    const externalState = section
      ? collectKimExternalState(externalSaves, section.id)
      : undefined;
    try {
      session = createKimSession(data, roomId, convo, lang, {
        playerName,
        initialState,
        externalState,
      });
      if (persist) rememberSimulationState();
      updateFablesWarning(room, convo);
    } catch (error) {
      console.warn('Could not start KIM conversation:', error);
      session = null;
      return;
    }
    renderSimulation();
  }

  function rememberSimulationState() {
    if (!session || !data) return;
    const room = findKimRoom(data, session.roomId);
    const section = getKimSaveSection(session.roomId);
    if (!room || !section) return;
    if (section.kind === 'manual') {
      const base = sectionSaves.get(section.id) || createKimSectionSave(section.id);
      const state = cloneKimState(session.state);
      const next = {
        ...createKimSectionSave(section.id),
        booleans: state.booleans,
        counters: state.counters,
        conditions: state.conditions || base.conditions || {},
      };
      sectionSaves.set(section.id, next);
      writeKimSectionSave(next);
      return;
    }
    if (section.kind !== 'fables') return;
    const base = fablesSave.roomId === room.id ? fablesSave : createKimFablesSave(room.id);
    const completed = base.completed.filter((convo) => room.conversations.includes(convo));
    const ending = session.history[session.history.length - 1];
    if (session.finished && ending?.kind === 'system' && ending.system === 'end'
      && !completed.includes(session.convo)) {
      completed.push(session.convo);
    }
    const state = cloneKimState(session.state);
    fablesSave = {
      ...createKimFablesSave(room.id),
      booleans: state.booleans,
      counters: state.counters,
      conditions: state.conditions || {},
      completed,
      lastConversation: session.convo,
    };
    writeKimFablesSave(fablesSave);
  }

  function updateFablesWarning(room, convo) {
    if (!room?.persistentState) {
      fablesWarning.hidden = true;
      fablesWarning.textContent = '';
      return;
    }
    const missing = getKimFablesMissingPrerequisites(room, convo, fablesSave);
    if (!missing.length) {
      fablesWarning.hidden = true;
      fablesWarning.textContent = '';
      return;
    }
    fablesWarning.textContent = i18n.t('kim.fables.prerequisite', {
      missing: missing.join(lang === 'en' ? ', ' : '、'),
    });
    fablesWarning.hidden = false;
  }

  function resetFablesAdventure() {
    if (!data) return;
    const room = data.rooms.find((entry) => entry.persistentState === true);
    if (!room) return;
    clearKimFablesSave();
    fablesSave = createKimFablesSave(room.id);
    selectRoom(room.id, KIM_FABLES_START_CONVERSATION, { persist: false });
  }

  function resetCurrentSection() {
    if (!data || !session) return;
    const section = getKimSaveSection(session.roomId);
    if (!section || section.id === 'hex-group') return;
    if (section.kind === 'fables') {
      resetFablesAdventure();
      return;
    }
    clearKimSectionSave(section.id);
    sectionSaves.set(section.id, createKimSectionSave(section.id));
    startSimulation(session.roomId, session.convo, { persist: false });
  }

  function resetAllKimSimulation() {
    if (!data) return;
    const currentRoom = findKimRoom(data, session?.roomId || roomSelect.value);
    const currentConvo = session?.convo || convoSelect.value;
    clearAllKimSaves();
    fablesSave = createKimFablesSave();
    for (const section of KIM_SAVE_SECTIONS) {
      if (section.kind === 'manual') sectionSaves.set(section.id, createKimSectionSave(section.id));
    }
    if (!currentRoom) return;
    if (currentRoom.persistentState) {
      resetFablesAdventure();
      return;
    }
    startSimulation(currentRoom.id, currentConvo || currentRoom.conversations[0], { persist: false });
  }

  function restartSimulation() {
    if (session) {
      try {
        session.restart();
      } catch (error) {
        console.warn('Could not restart KIM conversation:', error);
        startSimulation(roomSelect.value, convoSelect.value);
        return;
      }
      rememberSimulationState();
      renderSimulation();
    } else if (roomSelect.value && convoSelect.value) {
      startSimulation(roomSelect.value, convoSelect.value);
    }
    historyHost.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }

  function renderHistoryEntry(entry) {
    if (entry.kind === 'system') {
      return el('li', { class: 'kim-chat__system', text: systemText(lang, entry) });
    }
    return el('li', {
      class: `kim-chat__entry kim-chat__entry--${entry.kind === 'choice' ? 'player' : 'contact'}`,
    },
      el('div', { class: 'kim-chat__meta' },
        el('span', { class: 'kim-chat__sender', text: entry.speaker }),
        entry.chemistry
          ? badge(i18n.t('kim.sim.chemistry', { value: deltaLabel(entry.chemistry) }), 'gold')
          : null,
      ),
      el('div', { class: 'kim-chat__bubble' }, richText(entry.text)),
    );
  }

  function renderChoices() {
    if (!session?.pending.length) {
      choicesHost.replaceChildren();
      return;
    }
    const group = el('div', {
      class: 'kim-choices',
      attrs: { role: 'group', 'aria-labelledby': 'kim-choices-title' },
    });
    session.pending.forEach((choice, index) => {
      const button = el('button', {
        type: 'button',
        class: 'kim-choice',
        disabled: choice.disabled === true,
        title: choice.disabled ? i18n.t('kim.sim.disabled') : null,
        onClick: () => {
          if (!session.choose(index)) return;
          rememberSimulationState();
          renderSimulation();
          requestAnimationFrame(() => {
            const next = choicesHost.querySelector('.kim-choice:not(:disabled)');
            if (next) next.focus({ preventScroll: true });
            else restartButton.focus({ preventScroll: true });
          });
        },
      });
      button.append(richText(choice.label));
      group.append(button);
    });
    const isCondition = session.pending.every((choice) => choice.kind === 'condition');
    choicesHost.replaceChildren(
      el('h3', {
        id: 'kim-choices-title',
        class: 'kim-choices__title',
        text: i18n.t(isCondition ? 'kim.sim.conditions' : 'kim.sim.options'),
      }),
      group,
    );
  }

  function renderSimulation() {
    if (!session) {
      historyHost.replaceChildren();
      choicesHost.replaceChildren();
      return;
    }
    historyHost.replaceChildren(...session.history.map(renderHistoryEntry));
    historyHost.scrollTop = historyHost.scrollHeight;
    const total = session.totalChemistry || 0;
    totalChemistry.hidden = total === 0;
    totalChemistry.textContent = i18n.t('kim.sim.totalChemistry', { value: deltaLabel(total) });
    renderChoices();
  }

  loadData();

  return {
    node: root,
    _cleanup() {
      alive = false;
      window.clearTimeout(searchTimer);
      window.clearTimeout(suppressFlowClickTimer);
      window.removeEventListener('pointermove', handleFlowPointerMove);
      window.removeEventListener('pointerup', endFlowDrag);
      window.removeEventListener('pointercancel', endFlowDrag);
      window.removeEventListener('blur', cancelFlowDrag);
    },
  };
}

export async function loadKimPageData() {
  return await loadVersionedJson({
    cacheKey: 'kim',
    dataPath: './data/kim.json',
    versionsKey: 'kim',
  });
}
