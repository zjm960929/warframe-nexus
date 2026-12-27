import { badge, el } from '../dom.js';
import { icon } from '../icons.js';
import { subtypeLabel } from '../wfm-whisper.js';
import {
  MARKET_PLATFORMS,
  MARKET_PLAYER_STATUSES,
  MARKET_SEARCH_LIMIT,
  fetchMarketCatalog,
  fetchMarketOrders,
  formatMarketInteger,
  formatMarketLocale,
  formatMarketPrice,
  loadMarketSettings,
  marketItemUrl,
  saveMarketSettings,
  searchMarketItems,
  selectMarketWhisper,
} from '../market.js';

const SEARCH_DELAY_MS = 160;
const REFRESH_COOLDOWN_MS = 1_500;
const COPY_FEEDBACK_MS = 3_000;

function primaryName(item, lang) {
  return lang === 'zh' ? item.nameZh : item.nameEn;
}

function secondaryName(item, lang) {
  return lang === 'zh' ? item.nameEn : item.nameZh;
}

const MARKET_SUBTYPE_LABELS = Object.freeze({
  en: Object.freeze({
    revealed: 'Revealed Challenge',
    unrevealed: 'Unrevealed Challenge',
  }),
  zh: Object.freeze({
    revealed: '已揭示挑战',
    unrevealed: '未揭示挑战',
  }),
});

/** Market-only display labels; copied whispers keep the official WFM labels. */
function marketSubtypeLabel(key, lang) {
  const labels = lang === 'zh' || lang === 'zh-hans'
    ? MARKET_SUBTYPE_LABELS.zh
    : MARKET_SUBTYPE_LABELS.en;
  return labels[key] ?? subtypeLabel(key, lang);
}

function orderHasVariantData(order) {
  return Boolean(order?.subtype)
    || Number.isInteger(order?.cyanStars)
    || Number.isInteger(order?.amberStars);
}

function itemHasRankData(item, rows) {
  return Number.isInteger(item?.maxRank)
    || rows.some((order) => Number.isInteger(order.rank));
}

function itemHasVariantData(item, rows) {
  return (Array.isArray(item?.subtypes) && item.subtypes.length > 0)
    || Number.isInteger(item?.maxAmberStars)
    || Number.isInteger(item?.maxCyanStars)
    || rows.some(orderHasVariantData);
}

function legacyCopy(text) {
  const doc = globalThis.document;
  if (!doc?.body) return false;
  const previousFocus = doc.activeElement;
  const field = doc.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;inset-inline-start:0;opacity:0;pointer-events:none';
  doc.body.append(field);
  field.select();
  try {
    return doc.execCommand?.('copy') === true;
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

async function copyText(text) {
  if (!text) return false;
  const clipboard = globalThis.navigator?.clipboard;
  if (typeof clipboard?.writeText === 'function') {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the synchronous legacy fallback below.
    }
  }
  return legacyCopy(text);
}

function orderErrorKey(error, fallbackKey = 'market.ordersError') {
  const code = error?.code || '';
  if (code === 'market_api_unavailable') return 'market.apiUnavailable';
  if (code === 'desktop_update_required') return 'market.desktopUpdateRequired';
  if (code === 'item_not_found') return 'market.itemNotFound';
  if (code === 'rate_limited') return 'market.rateLimited';
  if (code === 'market_unavailable') return 'market.serviceUnavailable';
  if (code === 'request_timeout') return 'market.timeout';
  if (code === 'network_error') return 'market.networkError';
  if (code === 'invalid_response') return 'market.invalidResponse';
  if (code === 'invalid_query' || code.startsWith?.('invalid_')) return 'market.invalidResponse';
  return fallbackKey;
}

export function createMarketPage({ i18n, lang }) {
  const { promise: ready, resolve: resolveReady } = Promise.withResolvers();
  let alive = true;
  let catalogItems = [];
  let catalogLoaded = false;
  let catalogLoading = false;
  let selectedItem = null;
  let orders = null;
  let ordersMeta = null;
  let activeSide = 'sell';
  let rankFilter = 'all';
  let subtypeFilter = 'all';
  let settings = loadMarketSettings();
  let requestSequence = 0;
  let searchTimer = 0;
  let suggestionItems = [];
  let suggestionNodes = [];
  let activeSuggestion = -1;
  let suggestionsOpen = false;
  let lastCopyMessage = '';
  let refreshLockedUntil = 0;
  const activeTimers = new Set();
  const copyResetTimers = new WeakMap();

  const setStatusText = (node, message = '') => {
    node.textContent = message;
  };

  // Heading and context
  const searchLabel = el('label', {
    class: 'visually-hidden',
    for: 'market-search',
    text: i18n.t('market.searchLabel'),
  });
  const searchInput = el('input', {
    id: 'market-search',
    class: 'search-input',
    type: 'search',
    name: 'q',
    placeholder: i18n.t('market.searchPlaceholder'),
    autocomplete: 'off',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    disabled: true,
    attrs: {
      role: 'combobox',
      'aria-autocomplete': 'list',
      'aria-expanded': 'false',
      'aria-controls': 'market-suggestions',
      'aria-describedby': 'market-search-feedback',
      enterkeyhint: 'search',
    },
  });
  const clearButton = el('button', {
    class: 'search-clear button button--ghost',
    type: 'button',
    hidden: true,
    attrs: { 'aria-label': i18n.t('market.clearSearch') },
    onClick: () => clearSearch(),
  }, icon('close'));

  const suggestions = el('ul', {
    id: 'market-suggestions',
    class: 'market-suggestions',
    hidden: true,
    attrs: {
      role: 'listbox',
      'aria-label': i18n.t('market.suggestionsLabel'),
    },
  });

  const searchForm = el('form', {
    class: 'search-form market-search-form',
    onSubmit: (event) => {
      event.preventDefault();
      chooseSuggestion();
    },
  },
    searchLabel,
    el('span', { class: 'search-form__icon' }, icon('search')),
    searchInput,
    clearButton,
  );
  const searchWrap = el('div', { class: 'market-search-wrap' }, searchForm, suggestions);
  const searchFeedback = el('p', {
    id: 'market-search-feedback',
    class: 'market-search-feedback',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  const searchArea = el('search', {
    class: 'market-search-area',
    attrs: { 'aria-label': i18n.t('market.searchLabel') },
  }, searchWrap, searchFeedback);

  const catalogNotice = el('p', {
    class: 'market-catalog-notice',
    hidden: true,
    attrs: { role: 'status' },
  });
  const catalogError = el('div', {
    class: 'market-error-panel',
    hidden: true,
    attrs: { role: 'alert' },
  });

  // Selected item and controls
  const itemTitle = el('h2', { id: 'market-item-title', class: 'market-item__title' });
  const itemSubtitle = el('p', { class: 'market-item__subtitle' });
  const itemTags = el('div', { class: 'market-item__tags chips' });
  const officialItemLink = el('a', {
    class: 'market-official-link',
    target: '_blank',
    rel: 'noopener noreferrer',
  }, icon('external', 'icon icon--small'), el('span', { text: i18n.t('market.officialItem') }));

  const platformSelect = el('select', {
    id: 'market-platform',
    name: 'platform',
  }, ...MARKET_PLATFORMS.map((platform) => el('option', {
    value: platform,
    text: i18n.t(`market.platform.${platform}`),
  })));
  const platformField = el('label', { class: 'market-field', for: 'market-platform' },
    el('span', { text: i18n.t('market.platform') }),
    platformSelect,
  );

  const crossplayInput = el('input', {
    id: 'market-crossplay',
    name: 'crossplay',
    type: 'checkbox',
    attrs: { 'aria-describedby': 'market-crossplay-hint' },
  });
  const crossplayLabel = el('label', { class: 'market-check', for: 'market-crossplay' },
    crossplayInput,
    el('span', { text: i18n.t('market.crossplay') }),
  );
  const crossplayHint = el('p', {
    id: 'market-crossplay-hint',
    class: 'market-filter-hint',
    hidden: true,
    text: i18n.t('market.crossplayUnavailable'),
  });

  const playerStatusLabel = el('span', {
    id: 'market-player-status-label',
    text: i18n.t('market.playerStatus'),
  });
  const playerStatusButtons = new Map();
  const playerStatusSwitch = el('div', {
    class: 'switch-group market-status-switch',
    attrs: {
      role: 'group',
      'aria-labelledby': 'market-player-status-label',
    },
  }, ...MARKET_PLAYER_STATUSES.map((status) => {
    const button = el('button', {
      type: 'button',
      text: i18n.t(`market.status.${status}`),
      attrs: { 'aria-pressed': 'false' },
      onClick: () => selectPlayerStatus(status),
    });
    playerStatusButtons.set(status, button);
    return button;
  }));
  const playerStatusField = el('div', {
    class: 'market-field market-status-field',
  }, playerStatusLabel, playerStatusSwitch);

  const rankSelect = el('select', { id: 'market-rank', name: 'rank' });
  const rankField = el('label', { class: 'market-field', for: 'market-rank', hidden: true },
    el('span', { text: i18n.t('market.rank') }),
    rankSelect,
  );
  const subtypeSelect = el('select', { id: 'market-subtype', name: 'subtype' });
  const subtypeField = el('label', { class: 'market-field', for: 'market-subtype', hidden: true },
    el('span', { text: i18n.t('market.subtype') }),
    subtypeSelect,
  );

  const refreshLabel = el('span', { text: i18n.t('market.refresh') });
  const refreshButton = el('button', {
    class: 'button button--ghost market-refresh-button',
    type: 'button',
    onClick: () => requestRefresh(),
  }, icon('refresh', 'icon icon--small'), refreshLabel);

  const platformRow = el('div', {
    class: 'market-filter-row market-filter-row--platform',
  },
    platformField,
    el('div', { class: 'market-filter-checks' },
      crossplayLabel,
      crossplayHint,
    ),
  );
  const playerStatusRow = el('div', {
    class: 'market-filter-row market-filter-row--status',
  }, playerStatusField);
  const detailRow = el('div', {
    class: 'market-filter-row market-filter-row--details',
    hidden: true,
  }, rankField, subtypeField);

  const filters = el('div', {
    class: 'market-filters',
    attrs: { role: 'group', 'aria-label': i18n.t('market.filtersLabel') },
  },
    platformRow,
    playerStatusRow,
    detailRow,
  );

  const buyingButton = el('button', {
    type: 'button',
    attrs: { 'aria-pressed': 'true' },
    onClick: () => setActiveSide('sell'),
  });
  const sellingButton = el('button', {
    type: 'button',
    attrs: { 'aria-pressed': 'false' },
    onClick: () => setActiveSide('buy'),
  });
  const sideSwitch = el('div', {
    class: 'switch-group market-side-switch',
    attrs: { role: 'group', 'aria-label': i18n.t('market.sideGroup') },
  }, buyingButton, sellingButton);

  const ordersMetaLine = el('p', { class: 'market-orders-meta' });
  const staleNotice = el('p', {
    class: 'market-stale-notice',
    hidden: true,
    attrs: { role: 'status' },
  });
  const ordersContainer = el('div', {
    id: 'market-orders',
    class: 'market-orders',
    attrs: { 'aria-busy': 'false' },
  });

  const itemPanel = el('section', {
    class: 'panel market-item-panel',
    hidden: true,
    attrs: { 'aria-labelledby': 'market-item-title' },
  },
    el('div', { class: 'market-item__head' },
      el('div', { class: 'market-item__identity' },
        itemTitle,
        itemSubtitle,
        itemTags,
      ),
      officialItemLink,
    ),
    filters,
    el('div', { class: 'market-orders-toolbar' }, sideSwitch, refreshButton),
    ordersMetaLine,
    staleNotice,
    ordersContainer,
  );

  const disclaimer = el('aside', {
    class: 'market-disclaimer',
    attrs: { role: 'note' },
  }, el('p', { text: i18n.t('market.disclaimer') }));

  const page = el('div', { class: 'market-page' },
    el('div', { class: 'page-heading market-heading' },
      el('p', { class: 'eyebrow', text: i18n.t('market.eyebrow') }),
      el('div', { class: 'page-heading__title' },
        el('h1', { text: i18n.t('market.title') }),
      ),
    ),
    catalogNotice,
    searchArea,
    catalogError,
    itemPanel,
    disclaimer,
  );

  function displayItemPrimary(item) {
    return primaryName(item, lang);
  }

  function displayItemSecondary(item) {
    return secondaryName(item, lang);
  }

  function findSuggestions(query) {
    const all = searchMarketItems(catalogItems, query, MARKET_SEARCH_LIMIT + 1);
    return {
      items: all.slice(0, MARKET_SEARCH_LIMIT),
      truncated: all.length > MARKET_SEARCH_LIMIT,
    };
  }

  function closeSuggestions({ clearFeedback = false } = {}) {
    suggestions.hidden = true;
    suggestionsOpen = false;
    activeSuggestion = -1;
    suggestions.replaceChildren();
    suggestionItems = [];
    suggestionNodes = [];
    searchInput.setAttribute('aria-expanded', 'false');
    searchInput.removeAttribute('aria-activedescendant');
    if (clearFeedback) setStatusText(searchFeedback, '');
  }

  function setActiveSuggestion(index) {
    activeSuggestion = index;
    for (let optionIndex = 0; optionIndex < suggestionNodes.length; optionIndex += 1) {
      const selected = optionIndex === index;
      const node = suggestionNodes[optionIndex];
      node.setAttribute('aria-selected', String(selected));
      node.classList.toggle('is-active', selected);
    }
    if (index >= 0 && suggestionNodes[index]) {
      searchInput.setAttribute('aria-activedescendant', suggestionNodes[index].id);
      suggestionNodes[index].scrollIntoView?.({ block: 'nearest' });
    } else {
      searchInput.removeAttribute('aria-activedescendant');
    }
  }

  function renderSuggestions({ items, truncated }, query) {
    suggestionItems = items;
    activeSuggestion = -1;
    searchInput.removeAttribute('aria-activedescendant');
    if (!items.length) {
      suggestions.hidden = true;
      suggestionsOpen = false;
      searchInput.setAttribute('aria-expanded', 'false');
      suggestions.replaceChildren();
      suggestionNodes = [];
      setStatusText(searchFeedback, query.trim() ? i18n.t('market.noItems') : '');
      return;
    }

    suggestionsOpen = true;
    suggestions.hidden = false;
    searchInput.setAttribute('aria-expanded', 'true');
    suggestionNodes = items.map((item, index) => {
      const secondary = displayItemSecondary(item);
      const option = el('li', {
        id: `market-suggestion-${index}`,
        class: 'market-suggestion',
        dataset: { index: String(index) },
        attrs: { role: 'option', 'aria-selected': 'false' },
      },
        el('span', { class: 'market-suggestion__name', text: displayItemPrimary(item) }),
        secondary && secondary !== displayItemPrimary(item)
          ? el('span', { class: 'market-suggestion__alt', text: secondary })
          : null,
      );
      option.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse') event.preventDefault();
      });
      option.addEventListener('click', () => selectItem(item));
      return option;
    });
    suggestions.replaceChildren(...suggestionNodes);
    setStatusText(
      searchFeedback,
      truncated
        ? i18n.t('market.searchTruncated', { count: MARKET_SEARCH_LIMIT })
        : i18n.t('market.searchResult', { count: items.length }),
    );
  }

  function scheduleSuggestions() {
    window.clearTimeout(searchTimer);
    const query = searchInput.value;
    if (!catalogLoaded || !query.trim()) {
      closeSuggestions({ clearFeedback: true });
      return;
    }
    searchTimer = window.setTimeout(() => {
      if (!alive || !catalogLoaded) return;
      if (!searchInput.value.trim()) {
        closeSuggestions({ clearFeedback: true });
        return;
      }
      renderSuggestions(findSuggestions(searchInput.value), searchInput.value);
    }, SEARCH_DELAY_MS);
  }

  function showImmediateSuggestions() {
    if (!catalogLoaded || !searchInput.value.trim()) return;
    window.clearTimeout(searchTimer);
    renderSuggestions(findSuggestions(searchInput.value), searchInput.value);
  }

  function chooseSuggestion() {
    if (!suggestionsOpen && selectedItem) return false;
    if (!selectedItem && !suggestionsOpen) showImmediateSuggestions();
    const items = suggestionsOpen ? suggestionItems : findSuggestions(searchInput.value).items;
    if (!items.length) return false;
    const index = suggestionsOpen && activeSuggestion >= 0 ? activeSuggestion : 0;
    selectItem(items[index]);
    return true;
  }

  function clearSelection() {
    requestSequence += 1;
    selectedItem = null;
    orders = null;
    ordersMeta = null;
    activeSide = 'sell';
    rankFilter = 'all';
    subtypeFilter = 'all';
    itemPanel.hidden = true;
    ordersMetaLine.replaceChildren();
    staleNotice.hidden = true;
    ordersContainer.setAttribute('aria-busy', 'false');
    ordersContainer.replaceChildren();
    updateSideButtons();
  }

  function clearSearch() {
    searchInput.value = '';
    clearButton.hidden = true;
    clearSelection();
    closeSuggestions({ clearFeedback: true });
    searchInput.focus();
  }

  function applySettingsToControls() {
    platformSelect.value = settings.platform;
    const isSwitch = settings.platform === 'switch';
    crossplayInput.checked = !isSwitch && settings.crossplay;
    crossplayInput.disabled = isSwitch;
    crossplayHint.hidden = !isSwitch;
    for (const [status, button] of playerStatusButtons) {
      const active = settings.playerStatus === status;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
  }

  function persistSettings(nextSettings) {
    settings = saveMarketSettings(nextSettings);
    applySettingsToControls();
  }

  function selectPlayerStatus(status) {
    if (!MARKET_PLAYER_STATUSES.includes(status) || settings.playerStatus === status) return;
    persistSettings({ ...settings, playerStatus: status });
    if (selectedItem) void loadOrders();
  }

  function renderItemMeta() {
    if (!selectedItem) return;
    const primary = displayItemPrimary(selectedItem);
    const secondary = displayItemSecondary(selectedItem);
    itemTitle.textContent = primary;
    itemSubtitle.textContent = secondary !== primary ? secondary : '';
    itemSubtitle.hidden = !itemSubtitle.textContent;

    const tags = [];
    if (selectedItem.bulkTradable) tags.push(badge(i18n.t('market.bulkTradable'), 'gold'));
    itemTags.replaceChildren(...tags);
    itemTags.hidden = tags.length === 0;

    officialItemLink.href = marketItemUrl(selectedItem.slug, lang);

    rankField.hidden = !Number.isInteger(selectedItem.maxRank) || selectedItem.maxRank <= 0;
    rankSelect.replaceChildren(
      el('option', { value: 'all', text: i18n.t('market.rankAll') }),
      ...Array.from(
        { length: rankField.hidden ? 0 : selectedItem.maxRank + 1 },
        (_, rank) => el('option', { value: String(rank), text: String(rank) }),
      ),
    );
    rankSelect.value = 'all';

    const subtypes = Array.isArray(selectedItem.subtypes) ? selectedItem.subtypes : [];
    subtypeField.hidden = subtypes.length <= 1;
    subtypeSelect.replaceChildren(
      el('option', { value: 'all', text: i18n.t('market.subtypeAll') }),
      ...(subtypeField.hidden ? [] : subtypes.map((subtype) => el('option', {
        value: subtype,
        text: marketSubtypeLabel(subtype, lang) || subtype,
      }))),
    );
    subtypeSelect.value = 'all';
    detailRow.hidden = rankField.hidden && subtypeField.hidden;
    detailRow.classList.toggle('is-single', rankField.hidden !== subtypeField.hidden);

    applySettingsToControls();
  }

  function selectItem(item) {
    if (!item) return;
    requestSequence += 1;
    selectedItem = item;
    orders = null;
    ordersMeta = null;
    activeSide = 'sell';
    rankFilter = 'all';
    subtypeFilter = 'all';
    searchInput.value = displayItemPrimary(item);
    clearButton.hidden = false;
    closeSuggestions({ clearFeedback: true });
    itemPanel.hidden = false;
    renderItemMeta();
    updateSideButtons();
    void loadOrders();
  }

  function setActiveSide(side) {
    if (side !== 'sell' && side !== 'buy') return;
    activeSide = side;
    updateSideButtons();
    if (orders) renderOrders();
  }

  function updateSideButtons() {
    buyingButton.textContent = i18n.t('market.buySide');
    sellingButton.textContent = i18n.t('market.sellSide');
    const buying = activeSide === 'sell';
    buyingButton.classList.toggle('is-active', buying);
    sellingButton.classList.toggle('is-active', !buying);
    buyingButton.setAttribute('aria-pressed', String(buying));
    sellingButton.setAttribute('aria-pressed', String(!buying));
  }

  function formatLastSeen(value) {
    if (!value) return '';
    return i18n.formatDateTime(value, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function renderOrdersMeta() {
    if (!ordersMeta?.fetchedAt) {
      ordersMetaLine.replaceChildren();
      staleNotice.hidden = true;
      return;
    }
    const fetchedAt = ordersMeta.fetchedAt;
    const formatted = i18n.formatDateTime(fetchedAt);
    ordersMetaLine.replaceChildren(
      el('span', { text: `${i18n.t('market.updated')} ` }),
      el('time', { datetime: fetchedAt, text: formatted }),
      el('span', { text: ` · ${i18n.t('market.providerLabel')}` }),
    );
    staleNotice.hidden = !ordersMeta.stale;
    staleNotice.textContent = ordersMeta.stale
      ? i18n.t('market.staleNotice', { time: formatted })
      : '';
  }

  function setOrdersLoading() {
    orders = null;
    ordersMeta = null;
    ordersMetaLine.replaceChildren();
    staleNotice.hidden = true;
    ordersContainer.setAttribute('aria-busy', 'true');
    ordersContainer.replaceChildren(
      el('div', { class: 'market-orders-loading', attrs: { role: 'status' } },
        el('span', { class: 'market-loading-mark', attrs: { 'aria-hidden': 'true' } }),
        el('span', { text: i18n.t('common.loading') }),
      ),
    );
    refreshButton.disabled = true;
    refreshLabel.textContent = i18n.t('market.refreshing');
  }

  function renderOrdersError(error) {
    ordersContainer.setAttribute('aria-busy', 'false');
    ordersMetaLine.replaceChildren();
    staleNotice.hidden = true;
    ordersContainer.replaceChildren(
      el('div', { class: 'market-error-panel', attrs: { role: 'alert' } },
        el('p', { text: i18n.t(orderErrorKey(error)) }),
        el('button', {
          class: 'button button--ghost',
          type: 'button',
          text: i18n.t('market.retryOrders'),
          onClick: () => void loadOrders(),
        }),
      ),
    );
  }

  function sellerStatusVariant(status) {
    if (status === 'ingame') return 'ok';
    if (status === 'online') return 'blue';
    return 'muted';
  }

  function buildSellerContent(order) {
    const seller = order.user;
    const statusKey = `market.status.${seller.status}`;
    const metaItems = [
      el('span', {
        class: 'market-seller__meta-item',
        text: i18n.t('market.reputation', {
          count: formatMarketInteger(seller.reputation),
        }),
      }),
    ];
    if (seller.locale) {
      metaItems.push(el('span', {
        class: 'market-seller__meta-item',
        text: i18n.t('market.language', {
          language: formatMarketLocale(seller.locale, i18n.locale),
        }),
      }));
    }
    const lastSeen = formatLastSeen(seller.lastSeen);
    if (lastSeen) {
      metaItems.push(el('span', {
        class: 'market-seller__meta-item',
        text: i18n.t('market.lastSeen', { time: lastSeen }),
      }));
    }

    return el('div', { class: 'market-seller' },
      el('div', { class: 'market-seller__top' },
        el('span', { class: 'market-seller__name', text: seller.ingameName }),
        badge(
          i18n.t(statusKey),
          sellerStatusVariant(seller.status),
        ),
      ),
      metaItems.length ? el('div', { class: 'market-seller__meta' }, ...metaItems) : null,
    );
  }

  function buildOrderVariantText(order) {
    const parts = [];
    if (order.subtype) {
      parts.push(marketSubtypeLabel(order.subtype, lang) || order.subtype);
    }
    const starParts = [];
    if (Number.isInteger(order.cyanStars)) {
      starParts.push(`${order.cyanStars} ${i18n.t('market.cyanStars')}`);
    }
    if (Number.isInteger(order.amberStars)) {
      starParts.push(`${order.amberStars} ${i18n.t('market.amberStars')}`);
    }
    if (starParts.length) {
      parts.push(starParts.join(' · '));
    }
    return parts.length ? parts.join(' · ') : null;
  }

  function dataCell(label, content) {
    return el('td', { dataset: { label } }, el('div', { class: 'market-cell' }, content));
  }

  function variantDataCell(label, content) {
    return el('td', { class: 'market-variant-cell', dataset: { label } },
      el('div', { class: 'market-cell' }, content));
  }

  function showManualCopyFallback(container, whisper, button) {
    const textarea = el('textarea', {
      class: 'market-copy-textarea',
      rows: 3,
      readOnly: true,
      value: whisper,
      attrs: { 'aria-label': i18n.t('market.manualCopyLabel') },
    });
    container.replaceChildren(
      el('p', { class: 'market-manual-hint', text: i18n.t('market.manualCopyHint') }),
      textarea,
    );
    textarea.focus({ preventScroll: true });
    textarea.select();
    button.dataset.failed = 'true';
    delete button.dataset.copied;
  }

  function announceCopy(status, message, isError) {
    let text = message;
    if (text === lastCopyMessage) text += '\u00a0';
    lastCopyMessage = text;
    status.classList.toggle('is-error', isError);
    status.textContent = text;
  }

  function scheduleCopyFeedbackReset(button, status) {
    const previous = copyResetTimers.get(button);
    if (previous) {
      window.clearTimeout(previous);
      activeTimers.delete(previous);
    }
    const timer = window.setTimeout(() => {
      activeTimers.delete(timer);
      copyResetTimers.delete(button);
      delete button.dataset.copied;
      delete button.dataset.failed;
      status.textContent = '';
    }, COPY_FEEDBACK_MS);
    copyResetTimers.set(button, timer);
    activeTimers.add(timer);
  }

  function buildActionContent(order, rowId) {
    const whisper = selectMarketWhisper(order, lang);
    const label = activeSide === 'sell' ? i18n.t('market.copyBuy') : i18n.t('market.copySell');
    const labeled = activeSide === 'sell'
      ? i18n.t('market.copyBuyFor', { seller: order.user.ingameName })
      : i18n.t('market.copySellFor', { seller: order.user.ingameName });
    const container = el('div', { class: 'market-action' });

    if (!whisper) {
      const noteId = `market-copy-note-${activeSide}-${rowId}`;
      const disabled = el('button', {
        class: 'button market-copy-button',
        type: 'button',
        disabled: true,
        attrs: {
          'aria-label': labeled,
          'aria-describedby': noteId,
        },
      }, icon('copy', 'icon icon--small'), el('span', { text: label }));
      const link = el('a', {
        class: 'market-official-copy',
        href: marketItemUrl(selectedItem.slug, lang),
        target: '_blank',
        rel: 'noopener noreferrer',
        text: i18n.t('market.officialCopy'),
      });
      container.append(
        disabled,
        el('p', {
          id: noteId,
          class: 'market-copy-unavailable',
          text: i18n.t('market.copyUnavailable'),
        }),
        link,
      );
      return container;
    }

    const button = el('button', {
      class: 'button market-copy-button',
      type: 'button',
      attrs: { 'aria-label': labeled },
    }, icon('copy', 'icon icon--small'), el('span', { text: label }));
    const status = el('span', {
      class: 'market-copy-status',
      attrs: { role: 'status', 'aria-live': 'polite' },
    });
    const fallback = el('div', { class: 'market-copy-fallback-slot' });

    button.addEventListener('click', async () => {
      let copied = false;
      try {
        copied = await copyText(whisper);
      } catch {
        copied = false;
      }
      if (copied) {
        announceCopy(status, i18n.t('market.copySuccess'), false);
        button.dataset.copied = 'true';
        delete button.dataset.failed;
        fallback.replaceChildren();
      } else {
        announceCopy(status, i18n.t('market.copyFailure'), true);
        showManualCopyFallback(fallback, whisper, button);
      }
      scheduleCopyFeedbackReset(button, status);
    });

    container.append(button, status, fallback);
    return container;
  }

  function buildOrdersTable(rows) {
    const sellerLabel = activeSide === 'sell'
      ? i18n.t('market.columnSeller')
      : i18n.t('market.columnBuyer');
    const unitLabel = i18n.t('market.columnUnitPrice');
    const rankLabel = i18n.t('market.columnRank');
    const variantLabel = i18n.t('market.columnVariant');
    const stockLabel = i18n.t('market.columnStock');
    const actionLabel = i18n.t('market.columnAction');
    const showRank = itemHasRankData(selectedItem, rows);
    const showVariant = itemHasVariantData(selectedItem, rows);
    const columns = [
      { label: sellerLabel },
      { label: unitLabel },
      ...(showRank ? [{ label: rankLabel }] : []),
      ...(showVariant ? [{ label: variantLabel }] : []),
      { label: stockLabel },
      { label: actionLabel },
    ];
    const table = el('table', { class: 'market-orders-table' },
      el('caption', {
        class: 'visually-hidden',
        text: i18n.t(activeSide === 'sell' ? 'market.tableCaptionBuy' : 'market.tableCaptionSell'),
      }),
      el('thead', {},
        el('tr', {},
          ...columns.map((column) => el('th', {
            attrs: { scope: 'col' },
            text: column.label,
          })),
        ),
      ),
      el('tbody', {},
        ...rows.map((order, rowIndex) => {
          const actionTd = el('td', { dataset: { label: actionLabel } },
            el('div', { class: 'market-cell market-action-cell' },
              buildActionContent(order, `${activeSide}-${rowIndex}`),
            ),
          );
          const rankValue = Number.isInteger(order.rank)
            ? el('span', { text: formatMarketInteger(order.rank) })
            : el('span', { class: 'market-empty-value', text: '—' });
          const variantText = buildOrderVariantText(order);
          const variantValue = variantText
            ? el('span', { text: variantText })
            : el('span', { class: 'market-empty-value', text: '—' });
          return el('tr', {},
            el('th', { class: 'market-order-party', attrs: { scope: 'row' } },
              buildSellerContent(order),
            ),
            dataCell(unitLabel, order.perTrade > 1
              ? [
                el('span', {
                  class: 'market-price-primary',
                  text: i18n.t('market.batchPriceValue', {
                    price: formatMarketInteger(order.platinum),
                  }),
                }),
                el('span', {
                  class: 'market-price-secondary',
                  text: i18n.t('market.unitValue', {
                    price: formatMarketPrice(order.unitPrice),
                  }),
                }),
              ]
              : el('span', {
                class: 'market-price-primary',
                text: i18n.t('market.unitValue', {
                  price: formatMarketPrice(order.unitPrice),
                }),
              })),
            ...(showRank ? [dataCell(rankLabel, rankValue)] : []),
            ...(showVariant ? [variantDataCell(variantLabel, variantValue)] : []),
            dataCell(stockLabel, el('span', {},
              el('span', {
                text: i18n.t('market.stockValue', {
                  count: formatMarketInteger(order.quantity),
                }),
              }),
              order.perTrade > 1
                ? el('span', {
                  class: 'market-subvalue',
                  text: i18n.t('market.perTradeValue', {
                    count: formatMarketInteger(order.perTrade),
                  }),
                })
                : null,
            )),
            actionTd,
          );
        }),
      ),
    );
    return el('div', {
      class: 'market-orders-table-wrap',
      attrs: {
        role: 'region',
        'aria-label': i18n.t('market.ordersRegion', {
          item: displayItemPrimary(selectedItem),
        }),
      },
    }, table);
  }

  function renderOrders() {
    if (!selectedItem || !orders) return;
    ordersContainer.setAttribute('aria-busy', 'false');
    renderOrdersMeta();
    updateSideButtons();
    const rows = orders[activeSide] || [];
    if (!rows.length) {
      ordersContainer.replaceChildren(
        el('div', { class: 'market-empty-panel' },
          el('span', { class: 'market-empty-panel__icon' }, icon('search')),
          el('h2', { text: i18n.t('market.emptyTitle') }),
          el('p', { text: i18n.t('market.emptyBody') }),
        ),
      );
      return;
    }
    ordersContainer.replaceChildren(buildOrdersTable(rows));
  }

  async function loadOrders() {
    if (!alive || !selectedItem) return;
    const sequence = ++requestSequence;
    const item = selectedItem;
    setOrdersLoading();
    try {
      const payload = await fetchMarketOrders({
        slug: item.slug,
        platform: settings.platform,
        crossplay: settings.crossplay,
        playerStatus: settings.playerStatus,
        rank: rankFilter === 'all' ? undefined : Number(rankFilter),
        subtype: subtypeFilter === 'all' ? undefined : subtypeFilter,
      });
      if (!alive || sequence !== requestSequence || selectedItem !== item) return;
      orders = payload.data.orders;
      ordersMeta = payload.meta || {};
      refreshButton.disabled = false;
      refreshLabel.textContent = i18n.t('market.refresh');
      renderOrders();
    } catch (error) {
      if (!alive || sequence !== requestSequence || selectedItem !== item) return;
      refreshButton.disabled = false;
      refreshLabel.textContent = i18n.t('market.refresh');
      renderOrdersError(error);
    }
  }

  function requestRefresh() {
    if (!selectedItem || refreshButton.disabled) return;
    const now = Date.now();
    if (now < refreshLockedUntil) return;
    refreshLockedUntil = now + REFRESH_COOLDOWN_MS;
    void loadOrders();
  }

  async function initializeCatalog(force = false) {
    if (catalogLoading) return;
    catalogLoading = true;
    catalogError.hidden = true;
    catalogNotice.hidden = true;
    searchInput.disabled = true;
    setStatusText(searchFeedback, i18n.t('common.loading'));
    try {
      const payload = await fetchMarketCatalog({ force });
      if (!alive) return;
      catalogItems = payload.data.items;
      catalogLoaded = true;
      searchInput.disabled = false;
      const stale = Boolean(payload.meta?.stale || payload.meta?.cacheStatus === 'local-stale');
      catalogNotice.hidden = !stale;
      catalogNotice.textContent = stale ? i18n.t('market.catalogStale') : '';
      setStatusText(searchFeedback, '');
    } catch (error) {
      if (!alive) return;
      catalogLoaded = false;
      searchInput.disabled = true;
      setStatusText(searchFeedback, '');
      catalogError.hidden = false;
      catalogError.replaceChildren(
        el('p', {
          text: i18n.t(orderErrorKey(error, 'market.catalogError')),
        }),
        el('button', {
          class: 'button button--ghost',
          type: 'button',
          text: i18n.t('market.retryCatalog'),
          onClick: () => {
            void initializeCatalog(true).then(() => {
              if (alive && catalogLoaded) searchInput.focus();
            });
          },
        }),
      );
    } finally {
      catalogLoading = false;
      resolveReady();
    }
  }

  platformSelect.addEventListener('change', () => {
    persistSettings({ ...settings, platform: platformSelect.value });
    if (selectedItem) void loadOrders();
  });

  crossplayInput.addEventListener('change', () => {
    persistSettings({ ...settings, crossplay: crossplayInput.checked });
    if (selectedItem) void loadOrders();
  });

  rankSelect.addEventListener('change', () => {
    rankFilter = rankSelect.value;
    if (selectedItem) void loadOrders();
  });

  subtypeSelect.addEventListener('change', () => {
    subtypeFilter = subtypeSelect.value;
    if (selectedItem) void loadOrders();
  });

  searchInput.addEventListener('input', () => {
    clearButton.hidden = !searchInput.value;
    if (selectedItem && searchInput.value !== displayItemPrimary(selectedItem)) {
      clearSelection();
    }
    scheduleSuggestions();
  });

  searchInput.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!catalogLoaded || !searchInput.value.trim()) return;
      event.preventDefault();
      if (!suggestionsOpen) {
        showImmediateSuggestions();
        if (suggestionItems.length) {
          setActiveSuggestion(event.key === 'ArrowDown' ? 0 : suggestionItems.length - 1);
        }
        return;
      }
      if (!suggestionItems.length) return;
      if (event.key === 'ArrowDown') {
        setActiveSuggestion(activeSuggestion < 0 || activeSuggestion >= suggestionItems.length - 1
          ? 0
          : activeSuggestion + 1);
      } else {
        setActiveSuggestion(activeSuggestion <= 0 ? suggestionItems.length - 1 : activeSuggestion - 1);
      }
      return;
    }
    if (event.key === 'Enter') {
      if (!catalogLoaded) return;
      if (selectedItem && !suggestionsOpen) return;
      if (chooseSuggestion()) event.preventDefault();
      return;
    }
    if (event.key === 'Escape' && suggestionsOpen) {
      event.preventDefault();
      closeSuggestions({ clearFeedback: true });
      return;
    }
    if (event.key === 'Tab') {
      closeSuggestions({ clearFeedback: true });
    }
  });

  searchInput.addEventListener('blur', () => {
    window.setTimeout(() => {
      if (!alive) return;
      if (!searchWrap.contains(globalThis.document?.activeElement)) {
        closeSuggestions();
      }
    }, 150);
  });

  applySettingsToControls();
  updateSideButtons();
  requestAnimationFrame(() => {
    if (alive) void initializeCatalog();
  });

  function cleanup() {
    alive = false;
    requestSequence += 1;
    window.clearTimeout(searchTimer);
    for (const timer of activeTimers) window.clearTimeout(timer);
    activeTimers.clear();
  }

  return { node: page, ready, _cleanup: cleanup };
}
