export const KIM_MIN_QUERY_LENGTH = 2;
export const KIM_FABLES_SAVE_KEY = 'wf-nexus-kim-fables-v1';
export const KIM_FABLES_START_CONVERSATION = 'FFVendorInteraction';
const KIM_FABLES_SETUP_FLAG = 'FF1DrifterSetupComplete';
// Relationship flags are primarily maintained by the individual contact rooms,
// so that section is read before the group chat and the other groups.
export const KIM_SECTION_READ_PRIORITY = Object.freeze([
  'hex-contacts',
  'hex-group',
  'roundtable',
  'demon-trio',
  'fables',
]);
export const KIM_FABLES_EXTERNAL_SECTION_PRIORITY = Object.freeze(
  KIM_SECTION_READ_PRIORITY.filter((sectionId) => sectionId !== 'fables'),
);

// The five save sections are stored independently. Rooms inside one section
// share that section's booleans/counters, while missing values may only be read
// from other sections through the read-only fallback below.
export const KIM_SAVE_SECTIONS = Object.freeze([
  Object.freeze({
    id: 'hex-group',
    kind: 'manual',
    storageKey: 'wf-nexus-kim-hex-group-v1',
    roomIds: Object.freeze(['HexDialogue_rom.dialogue']),
  }),
  Object.freeze({
    id: 'hex-contacts',
    kind: 'manual',
    storageKey: 'wf-nexus-kim-hex-contacts-v1',
    roomIds: Object.freeze([
      'ArthurDialogue_rom.dialogue',
      'EleanorDialogue_rom.dialogue',
      'LettieDialogue_rom.dialogue',
      'JabirDialogue_rom.dialogue',
      'AoiDialogue_rom.dialogue',
      'QuincyDialogue_rom.dialogue',
    ]),
  }),
  Object.freeze({
    id: 'roundtable',
    kind: 'manual',
    storageKey: 'wf-nexus-kim-roundtable-v1',
    roomIds: Object.freeze([
      'FlareDialogue_rom.dialogue',
      'KayaDialogue_rom.dialogue',
      'MinervaVelemirDialogue_rom.dialogue',
    ]),
  }),
  Object.freeze({
    id: 'demon-trio',
    kind: 'manual',
    storageKey: 'wf-nexus-kim-demon-trio-v1',
    roomIds: Object.freeze([
      'LoidDialogue_rom.dialogue',
      'LyonDialogue_rom.dialogue',
      'MarieDialogue_rom.dialogue',
      'RoatheDialogue_rom.dialogue',
    ]),
  }),
  Object.freeze({
    id: 'fables',
    kind: 'fables',
    storageKey: KIM_FABLES_SAVE_KEY,
    roomIds: Object.freeze(['AmirFFDialogue_rom.dialogue']),
  }),
]);

const KIM_SECTION_BY_ROOM = new Map(
  KIM_SAVE_SECTIONS.flatMap((section) => section.roomIds.map((roomId) => [roomId, section])),
);
const KIM_SECTION_BY_ID = new Map(KIM_SAVE_SECTIONS.map((section) => [section.id, section]));

export function getKimSaveSection(roomId) {
  return KIM_SECTION_BY_ROOM.get(roomId) || null;
}

function naturalCompare(a, b) {
  return String(a).localeCompare(String(b), 'en', { numeric: true });
}

export function normalizeKimSearch(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[\u2018\u2019\u201a\u201b\u2032\u2035]/g, "'")
    .replace(/[\u201c\u201d\u201e\u201f\u2033\u2036]/g, '"')
    .replace(/[\u00a0\s]+/g, ' ')
    .trim()
    .toLowerCase();
}

export function kimText(data, tag, lang = 'en') {
  const pair = data?.text?.[tag];
  if (!pair) return '';
  return lang === 'en' ? (pair[0] || pair[1] || '') : (pair[1] || pair[0] || '');
}

export function cloneKimState(state = {}) {
  const clone = {
    booleans: { ...(state.booleans || {}) },
    counters: { ...(state.counters || {}) },
  };
  if (state.conditions && typeof state.conditions === 'object') {
    clone.conditions = { ...state.conditions };
  }
  return clone;
}

export function createKimFablesSave(roomId = '') {
  return {
    version: 1,
    roomId,
    booleans: {},
    counters: {},
    conditions: {},
    completed: [],
    lastConversation: '',
  };
}

function normalizeKimFablesSave(value, fallbackRoomId = '') {
  const source = value && typeof value === 'object' ? value : {};
  const booleans = {};
  for (const [name, flag] of Object.entries(source.booleans || {})) {
    if (typeof flag === 'boolean') booleans[name] = flag;
  }
  const counters = {};
  for (const [name, count] of Object.entries(source.counters || {})) {
    if (typeof count === 'number' && Number.isFinite(count)) counters[name] = count;
  }
  const conditions = {};
  for (const [key, choice] of Object.entries(source.conditions || {})) {
    if (typeof choice === 'boolean' || typeof choice === 'string') conditions[key] = choice;
  }
  const completed = [...new Set(
    (Array.isArray(source.completed) ? source.completed : [])
      .filter((convo) => typeof convo === 'string' && convo),
  )];
  return {
    version: 1,
    roomId: typeof source.roomId === 'string' && source.roomId ? source.roomId : fallbackRoomId,
    booleans,
    counters,
    conditions,
    completed,
    lastConversation: typeof source.lastConversation === 'string' ? source.lastConversation : '',
  };
}

function kimStorage(storage) {
  if (storage !== undefined) return storage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function readKimFablesSave(storage) {
  const store = kimStorage(storage);
  if (!store) return createKimFablesSave();
  try {
    const raw = store.getItem(KIM_FABLES_SAVE_KEY);
    return raw ? normalizeKimFablesSave(JSON.parse(raw)) : createKimFablesSave();
  } catch {
    return createKimFablesSave();
  }
}

export function writeKimFablesSave(save, storage) {
  const store = kimStorage(storage);
  if (!store) return false;
  try {
    store.setItem(KIM_FABLES_SAVE_KEY, JSON.stringify(normalizeKimFablesSave(save)));
    return true;
  } catch {
    return false;
  }
}

export function clearKimFablesSave(storage) {
  const store = kimStorage(storage);
  if (!store) return false;
  try {
    store.removeItem(KIM_FABLES_SAVE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function createKimSectionSave(sectionId) {
  return {
    version: 1,
    sectionId,
    booleans: {},
    counters: {},
    conditions: {},
  };
}

function normalizeKimSectionSave(value, fallbackSectionId = '') {
  const source = value && typeof value === 'object' ? value : {};
  const booleans = {};
  for (const [name, flag] of Object.entries(source.booleans || {})) {
    if (typeof flag === 'boolean') booleans[name] = flag;
  }
  const counters = {};
  for (const [name, count] of Object.entries(source.counters || {})) {
    if (typeof count === 'number' && Number.isFinite(count)) counters[name] = count;
  }
  const conditions = {};
  for (const [key, choice] of Object.entries(source.conditions || {})) {
    if (typeof choice === 'boolean' || typeof choice === 'string') conditions[key] = choice;
  }
  return {
    version: 1,
    sectionId: typeof source.sectionId === 'string' && source.sectionId
      ? source.sectionId
      : fallbackSectionId,
    booleans,
    counters,
    conditions,
  };
}

function kimManualSection(sectionId) {
  const section = KIM_SECTION_BY_ID.get(sectionId);
  if (!section || section.kind !== 'manual') {
    throw new Error(`KIM manual save section not found: ${sectionId}`);
  }
  return section;
}

export function readKimSectionSave(sectionId, storage) {
  const section = kimManualSection(sectionId);
  const store = kimStorage(storage);
  if (!store) return createKimSectionSave(section.id);
  try {
    const raw = store.getItem(section.storageKey);
    return raw
      ? normalizeKimSectionSave(JSON.parse(raw), section.id)
      : createKimSectionSave(section.id);
  } catch {
    return createKimSectionSave(section.id);
  }
}

export function writeKimSectionSave(save, storage) {
  const section = kimManualSection(save?.sectionId);
  const store = kimStorage(storage);
  if (!store) return false;
  try {
    store.setItem(section.storageKey, JSON.stringify(normalizeKimSectionSave(save, section.id)));
    return true;
  } catch {
    return false;
  }
}

export function clearKimSectionSave(sectionId, storage) {
  const section = KIM_SECTION_BY_ID.get(sectionId);
  if (!section) return false;
  const store = kimStorage(storage);
  if (!store) return false;
  try {
    store.removeItem(section.storageKey);
    return true;
  } catch {
    return false;
  }
}

export function clearAllKimSaves(storage) {
  const store = kimStorage(storage);
  if (!store) return false;
  let cleared = true;
  for (const section of KIM_SAVE_SECTIONS) {
    try {
      store.removeItem(section.storageKey);
    } catch {
      cleared = false;
    }
  }
  return cleared;
}

export function collectKimExternalState(sectionSaves, currentSectionId = null) {
  const booleans = {};
  const counters = {};
  for (const sectionId of KIM_SECTION_READ_PRIORITY) {
    if (sectionId === currentSectionId) continue;
    const save = sectionSaves instanceof Map
      ? sectionSaves.get(sectionId)
      : sectionSaves?.[sectionId];
    if (!save) continue;
    for (const [name, value] of Object.entries(save.booleans || {})) {
      if (typeof value === 'boolean' && !Object.hasOwn(booleans, name)) booleans[name] = value;
    }
    for (const [name, value] of Object.entries(save.counters || {})) {
      if (typeof value === 'number' && Number.isFinite(value)
        && !Object.hasOwn(counters, name)) counters[name] = value;
    }
  }
  return { booleans, counters };
}

export function collectKimFablesExternalState(sectionSaves) {
  return collectKimExternalState(sectionSaves, 'fables');
}

export function getKimFablesMissingPrerequisites(room, convo, save = {}) {
  if (!room?.persistentState) return [];
  const index = room.conversations?.indexOf(convo) ?? -1;
  if (index <= 0) return [];
  const missing = [];
  if (save.booleans?.[KIM_FABLES_SETUP_FLAG] !== true) {
    missing.push(KIM_FABLES_START_CONVERSATION);
  }
  const completed = new Set(Array.isArray(save.completed) ? save.completed : []);
  for (const previous of room.conversations.slice(0, index)) {
    if (!completed.has(previous)) missing.push(previous);
  }
  return [...new Set(missing)];
}

/**
 * Fables & Frontiers CheckMultiBoolean nodes are evaluated in stored order.
 * Comma-separated names are ANDed and the literal "false" output is the
 * fallback. Other KIM rooms keep the existing manual condition picker.
 */
export function selectKimMultiOutput(node, state = {}) {
  let fallback = null;
  for (const output of node.outputs || []) {
    const expression = String(output.expression ?? '').trim();
    if (expression === 'false') {
      fallback ??= output;
      continue;
    }
    const names = expression.split(',').map((name) => name.trim()).filter(Boolean);
    if (names.length && names.every((name) => Boolean(state.booleans?.[name]))) return output;
  }
  return fallback;
}

const KIM_COMPARE = [
  (left, right) => left < right,
  (left, right) => left <= right,
  (left, right) => left === right,
  (left, right) => left > right,
  (left, right) => left >= right,
];

function kimCounterOutputMatches(output, value) {
  const operators = output.compareOperators;
  const values = output.values;
  if (!Array.isArray(operators) || !Array.isArray(values)
    || operators.length === 0 || operators.length !== values.length) return false;
  const logical = output.logicalOperators;
  if (!Array.isArray(logical) || logical.length !== operators.length - 1) return false;
  const results = operators.map((operator, index) => {
    const compare = KIM_COMPARE[operator];
    return compare ? compare(value, Number(values[index])) : false;
  });
  let matched = results[0];
  for (let index = 0; index < logical.length; index += 1) {
    if (logical[index] !== 0) return false;
    matched = matched && results[index + 1];
  }
  return matched;
}

/**
 * CheckCounter also takes the first matching output. Fables' riddle places
 * x <= 2 before x >= 2, so x = 2 deliberately stays on the first branch.
 */
export function selectKimCounterOutput(node, state = {}) {
  const value = Number(state.counters?.[node.counter] ?? 0) || 0;
  let fallback = null;
  for (const output of node.outputs || []) {
    const expression = String(output.expression ?? '').trim();
    if (expression === 'false') {
      fallback ??= output;
      continue;
    }
    if (kimCounterOutputMatches(output, value)) return output;
  }
  return fallback;
}

function speakerFor(data, room, node, lang, playerName) {
  if (node.t === 'choice') return playerName || 'Drifter';
  if (node.narrator) return lang === 'en' ? 'Narrator' : '旁白';
  if (node.speaker) return kimText(data, node.speaker, lang) || node.speaker;
  if (lang === 'zh' && room.defaultSenderZh) return room.defaultSenderZh;
  return room.defaultSender || '';
}

function nodeText(data, node, lang) {
  if (node.loc) return kimText(data, node.loc, lang) || node.loc;
  return node.content || '';
}

function outgoingIds(node) {
  const ids = [];
  for (const id of node.out || []) ids.push(id);
  for (const id of node.yes || []) ids.push(id);
  for (const id of node.no || []) ids.push(id);
  for (const output of node.outputs || []) {
    for (const id of output.out || []) ids.push(id);
  }
  return ids;
}

function traceConversation(room, startId) {
  const seen = new Set();
  const stack = [startId];
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    const node = room.nodes[id];
    if (!node) continue;
    seen.add(id);
    for (const next of outgoingIds(node)) {
      if (!seen.has(next)) stack.push(next);
    }
  }
  return [...seen].sort((a, b) => a - b);
}

export function prepareKimData(payload) {
  if (payload.__prepared) return payload;
  const rooms = (payload.rooms || []).map((room) => {
    const starts = new Map();
    for (let id = 0; id < room.nodes.length; id += 1) {
      const node = room.nodes[id];
      if (node.t === 'start' && node.content) starts.set(node.content, id);
    }
    const conversations = room.conversations?.length
      ? room.conversations
      : [...starts.keys()].sort(naturalCompare);
    const convoIndex = new Map();
    const nodeToConvo = new Map();
    for (const convo of conversations) {
      const startId = starts.get(convo);
      if (startId == null) continue;
      const nodeIds = traceConversation(room, startId);
      convoIndex.set(convo, { startId, nodeIds });
      for (const id of nodeIds) {
        if (!nodeToConvo.has(id)) nodeToConvo.set(id, convo);
      }
    }
    return { ...room, starts, conversations, convoIndex, nodeToConvo };
  });
  return { ...payload, rooms, __prepared: true };
}

export function findKimRoom(data, roomId) {
  return data.rooms.find((room) => room.id === roomId) || null;
}

export function getKimRoomLabel(room, lang = 'en') {
  return room.label?.[lang] || room.label?.en || room.id;
}

export function searchKim(data, rawQuery, lang = 'zh', playerName = 'Drifter') {
  const query = normalizeKimSearch(rawQuery);
  const empty = {
    query,
    tooShort: query.length > 0 && query.length < KIM_MIN_QUERY_LENGTH,
    groups: [],
    matchCount: 0,
    conversationCount: 0,
  };
  if (!query || query.length < KIM_MIN_QUERY_LENGTH) return empty;

  const groups = [];
  let matchCount = 0;
  for (const room of data.rooms) {
    for (let id = 0; id < room.nodes.length; id += 1) {
      const node = room.nodes[id];
      if (node.t !== 'dialogue' && node.t !== 'choice' && node.t !== 'actor') continue;
      const convo = room.nodeToConvo.get(id);
      if (!convo) continue;
      const pair = data.text?.[node.loc || ''];
      if (!pair) continue;
      const candidates = [normalizeKimSearch(pair[0]), normalizeKimSearch(pair[1])];
      if (!candidates.some((candidate) => candidate.includes(query))) continue;
      let group = groups.find((entry) => entry.roomId === room.id && entry.convo === convo);
      if (!group) {
        group = {
          roomId: room.id,
          roomLabel: getKimRoomLabel(room, lang),
          convo,
          matches: [],
        };
        groups.push(group);
      }
      group.matches.push({
        nodeId: id,
        kind: node.t,
        speaker: speakerFor(data, room, node, lang, playerName),
        text: nodeText(data, node, lang),
      });
      matchCount += 1;
    }
  }
  const roomOrder = new Map(data.rooms.map((room, index) => [room.id, index]));
  const convoOrder = new Map(data.rooms.map((room) => [
    room.id,
    new Map(room.conversations.map((convo, index) => [convo, index])),
  ]));
  groups.sort((a, b) => (roomOrder.get(a.roomId) - roomOrder.get(b.roomId))
    || (convoOrder.get(a.roomId).get(a.convo) - convoOrder.get(b.roomId).get(b.convo)));
  return {
    ...empty,
    groups,
    matchCount,
    conversationCount: groups.length,
  };
}

export function buildKimFlowGraph(data, roomId, convo, lang = 'en', options = {}) {
  const room = findKimRoom(data, roomId);
  const info = room?.convoIndex?.get(convo);
  if (!room || !info) return null;
  const playerName = options.playerName || 'Drifter';
  const nodes = info.nodeIds.map((id) => {
    const node = room.nodes[id];
    return {
      id,
      kind: node.t,
      text: node.t === 'dialogue' || node.t === 'choice' || node.t === 'actor'
        ? nodeText(data, node, lang)
        : '',
      speaker: speakerFor(data, room, node, lang, playerName),
      node,
    };
  });
  const ids = new Set(info.nodeIds);
  const edges = [];
  for (const entry of nodes) {
    const node = entry.node;
    const add = (to, kind, label = '') => {
      if (ids.has(to)) edges.push({ from: entry.id, to, kind, label });
    };
    for (const to of node.out || []) add(to, 'normal');
    for (const to of node.yes || []) add(to, 'branch', 'true');
    for (const to of node.no || []) add(to, 'branch', 'false');
    for (const output of node.outputs || []) {
      for (const to of output.out || []) add(to, 'branch', output.expression || '');
    }
  }
  return {
    roomId,
    roomLabel: getKimRoomLabel(room, lang),
    convo,
    startId: info.startId,
    nodes,
    edges,
  };
}

function branchLabel(lang, kind, value) {
  if (lang === 'en') {
    if (kind === 'boolTrue') return `$ Boolean ${value} is true`;
    if (kind === 'boolFalse') return `$ Boolean ${value} is false`;
    if (kind === 'scriptTrue') return `$ ${value} evaluates to true`;
    if (kind === 'scriptFalse') return `$ ${value} evaluates to false`;
    if (kind === 'multi') return `$ ${String(value).split(', ').join(' & ')}`;
    if (kind === 'counter') return `$ Counter ${value}`;
  }
  if (kind === 'boolTrue') return `$ 布尔条件 ${value} 为真`;
  if (kind === 'boolFalse') return `$ 布尔条件 ${value} 为假`;
  if (kind === 'scriptTrue') return `$ ${value} 为真`;
  if (kind === 'scriptFalse') return `$ ${value} 为假`;
  if (kind === 'multi') return `$ ${String(value).split(', ').join(' & ')}`;
  if (kind === 'counter') return `$ 计数器 ${value}`;
  return value;
}

export function createKimSession(data, roomId, convo, lang = 'en', options = {}) {
  const room = findKimRoom(data, roomId);
  const info = room?.convoIndex?.get(convo);
  if (!room || !info) throw new Error('Conversation not found');
  const playerName = options.playerName || 'Drifter';
  const auto = room.autoConditions === true;
  const initialState = cloneKimState(options.initialState);
  const externalState = options.externalState ? cloneKimState(options.externalState) : null;
  if (!auto && (!initialState.conditions || typeof initialState.conditions !== 'object')) {
    initialState.conditions = {};
  }
  const session = {
    roomId,
    convo,
    history: [],
    pending: [],
    finished: false,
    totalChemistry: 0,
    state: cloneKimState(initialState),
    initialState: cloneKimState(initialState),
  };

  function add(entry) {
    session.history.push(entry);
  }

  function evaluationState() {
    if (!externalState) return session.state;
    return {
      booleans: { ...externalState.booleans, ...session.state.booleans },
      counters: { ...externalState.counters, ...session.state.counters },
    };
  }

  function booleanValue(name) {
    if (typeof session.state.booleans[name] === 'boolean') return session.state.booleans[name];
    if (typeof externalState?.booleans?.[name] === 'boolean') return externalState.booleans[name];
    return false;
  }

  function optionFor(id) {
    const target = room.nodes[id];
    return {
      label: target ? (nodeText(data, target, lang) || id) : id,
      target: [id],
      kind: target?.t === 'choice' ? 'reply' : 'condition',
      disabled: target?.enabled === false,
    };
  }

  function conditionKey(id) {
    return `${roomId}#${id}`;
  }

  function storedCondition(id) {
    return session.state.conditions?.[conditionKey(id)];
  }

  function saveCondition(entry) {
    if (!entry) return;
    if (entry.type === 'bool') {
      if (entry.name) session.state.booleans[entry.name] = entry.value;
      return;
    }
    if (!session.state.conditions) session.state.conditions = {};
    session.state.conditions[entry.key] = entry.value;
  }

  function processChoices(ids, chemistry) {
    const list = Array.isArray(ids) ? ids : [];
    session.pending = [];
    if (list.length === 1) {
      const target = room.nodes[list[0]];
      if (auto && target?.t === 'choice' && target.enabled === false) {
        session.finished = false;
        session.pending = [optionFor(list[0])];
        return;
      }
      return processNode(list[0], chemistry);
    }
    if (list.length > 1) {
      session.finished = false;
      session.pending = list.map(optionFor);
      return;
    }
    const last = session.history[session.history.length - 1];
    if (!(last?.kind === 'system' && last.system === 'end')) {
      add({ kind: 'system', system: 'noNext' });
    }
    session.finished = true;
  }

  function processNode(id, chemistry) {
    const node = room.nodes[id];
    if (!node) {
      session.finished = true;
      return;
    }
    if (node.t === 'dialogue') {
      add({
        kind: 'dialogue',
        speaker: speakerFor(data, room, node, lang, playerName),
        text: nodeText(data, node, lang),
        chemistry: typeof chemistry === 'number' && chemistry !== 0 ? chemistry : null,
      });
      if (typeof chemistry === 'number') session.totalChemistry += chemistry;
      return processChoices(node.out, undefined);
    }
    if (node.t === 'actor') {
      add({
        kind: 'actor',
        speaker: speakerFor(data, room, node, lang, playerName),
        text: nodeText(data, node, lang),
        chemistry: typeof chemistry === 'number' && chemistry !== 0 ? chemistry : null,
      });
      if (typeof chemistry === 'number') session.totalChemistry += chemistry;
      return processChoices(node.out, undefined);
    }
    if (node.t === 'choice') {
      add({ kind: 'choice', speaker: playerName, text: nodeText(data, node, lang) });
      return processChoices(node.out, chemistry);
    }
    if (node.t === 'chemistry') return processChoices(node.out, node.chemistry ?? 0);
    if (node.t === 'end') {
      add({ kind: 'system', system: 'end', chemistry: chemistry ?? null, next: node.content || '' });
      return processChoices(node.out, chemistry);
    }
    if (node.t === 'setBool' || node.t === 'resetBool') {
      if (auto) {
        if (node.content) session.state.booleans[node.content] = node.t === 'setBool';
        return processChoices(node.out, chemistry);
      }
      if (node.content) session.state.booleans[node.content] = node.t === 'setBool';
      add({ kind: 'system', system: 'setBool', name: node.content || '', value: node.t === 'setBool' });
      return processChoices(node.out, chemistry);
    }
    if (node.t === 'checkBool' || node.t === 'checkScript') {
      if (auto && node.t === 'checkBool') {
        const value = booleanValue(node.content);
        return processChoices(value ? node.yes : node.no, chemistry);
      }
      if (!auto && node.t === 'checkBool'
        && (typeof session.state.booleans[node.content] === 'boolean'
          || typeof externalState?.booleans?.[node.content] === 'boolean')) {
        return processChoices(booleanValue(node.content) ? node.yes : node.no, chemistry);
      }
      const key = conditionKey(id);
      if (node.t === 'checkScript' && typeof storedCondition(id) === 'boolean') {
        return processChoices(storedCondition(id) ? node.yes : node.no, chemistry);
      }
      session.finished = false;
      const field = node.t === 'checkBool' ? node.content : `${node.script?.script || ''}:${node.script?.fn || ''}`;
      const prefix = node.t === 'checkBool' ? 'bool' : 'script';
      session.pending = [
        {
          label: branchLabel(lang, `${prefix}True`, field),
          target: node.yes || [],
          kind: 'condition',
          condition: node.t === 'checkBool'
            ? (auto ? null : { type: 'bool', name: node.content || '', value: true })
            : { type: 'condition', key, value: true },
        },
        {
          label: branchLabel(lang, `${prefix}False`, field),
          target: node.no || [],
          kind: 'condition',
          condition: node.t === 'checkBool'
            ? (auto ? null : { type: 'bool', name: node.content || '', value: false })
            : { type: 'condition', key, value: false },
        },
      ];
      return;
    }
    if (node.t === 'checkMulti') {
      if (auto) {
        const picked = selectKimMultiOutput(node, evaluationState());
        if (!picked) {
          session.finished = true;
          return;
        }
        return processChoices(picked.out, chemistry);
      }
      const key = conditionKey(id);
      const saved = storedCondition(id);
      if (!auto && typeof saved === 'string') {
        const picked = (node.outputs || []).find((output) => String(output.expression ?? '') === saved);
        if (picked) return processChoices(picked.out, chemistry);
      }
      session.finished = false;
      session.pending = (node.outputs || []).map((output) => ({
        label: branchLabel(lang, 'multi', output.expression),
        target: output.out || [],
        kind: 'condition',
        condition: {
          type: 'condition',
          key,
          value: String(output.expression ?? ''),
        },
      }));
      if (!session.pending.length) session.finished = true;
      return;
    }
    if (node.t === 'checkCounter') {
      if (auto) {
        const picked = selectKimCounterOutput(node, evaluationState());
        if (!picked) {
          session.finished = true;
          return;
        }
        return processChoices(picked.out, chemistry);
      }
      const key = conditionKey(id);
      const saved = storedCondition(id);
      if (!auto && typeof saved === 'string') {
        const picked = (node.outputs || []).find((output) => String(output.expression ?? '') === saved);
        if (picked) return processChoices(picked.out, chemistry);
      }
      session.finished = false;
      session.pending = (node.outputs || []).map((output) => ({
        label: branchLabel(lang, 'counter', `${node.counter || ''} — ${output.expression}`),
        target: output.out || [],
        kind: 'condition',
        condition: {
          type: 'condition',
          key,
          value: String(output.expression ?? ''),
        },
      }));
      if (!session.pending.length) session.finished = true;
      return;
    }
    if (node.t === 'special') {
      if (!auto && node.other?.length === 1) {
        add({ kind: 'system', system: 'completion', tag: node.other[0].tag, dialogue: node.other[0].dialogue });
      }
      return processChoices(node.out, chemistry);
    }
    if (node.t === 'incCounter') {
      const parts = String(node.content || '').trim().split(/\s+/);
      const name = parts.slice(0, -1).join(' ') || node.counter || '';
      const amount = Number(parts.at(-1)) || 0;
      if (auto) {
        const ownValue = session.state.counters[name];
        const baseValue = typeof ownValue === 'number'
          ? ownValue
          : (externalState?.counters?.[name] ?? 0);
        const value = Number(baseValue) || 0;
        session.state.counters[name] = value + amount;
        return processChoices(node.out, chemistry);
      }
      const value = Number(session.state.counters[name] ?? 0) || 0;
      session.state.counters[name] = value + amount;
      add({
        kind: 'system',
        system: 'incCounter',
        name,
        amount,
      });
      return processChoices(node.out, chemistry);
    }
    return processChoices(node.out, chemistry);
  }

  function choose(index) {
    if (session.finished || !session.pending[index]) return false;
    const picked = session.pending[index];
    if (picked.disabled) return false;
    saveCondition(picked.condition);
    session.pending = [];
    session.finished = false;
    processChoices(picked.target, undefined);
    return true;
  }

  function restart() {
    session.history.length = 0;
    session.pending = [];
    session.finished = false;
    session.totalChemistry = 0;
    session.state = cloneKimState(initialState);
    processNode(info.startId, undefined);
    return session;
  }

  session.choose = choose;
  session.restart = restart;
  return restart();
}

export function systemText(lang, entry) {
  const zh = lang !== 'en';
  if (entry.system === 'end') {
    let text = zh ? '对话已结束。' : 'Chat finished.';
    if (entry.chemistry) text += zh ? ` +${entry.chemistry} 好感度。` : ` +${entry.chemistry} Chemistry.`;
    if (entry.next) {
      const next = String(entry.next).split('/').pop();
      text += zh ? ` 下一段对话将是 ${next}。` : ` The next chat after this would be ${next}.`;
    }
    return text;
  }
  if (entry.system === 'noNext') {
    return zh ? '对话已结束。' : 'Chat finished.';
  }
  if (entry.system === 'setBool') {
    if (zh) return `布尔条件 ${entry.name} 已变为${entry.value ? ' true' : ' false'}。`;
    return `Boolean ${entry.name} is now ${entry.value ? 'true' : 'false'}.`;
  }
  if (entry.system === 'completion') {
    const tag = entry.tag || '';
    const dialogue = String(entry.dialogue || '').split('/').pop();
    if (zh) return `${tag} 现在会进入 ${dialogue} 对话队列。`;
    return `${tag} would now be queued in ${dialogue}.`;
  }
  if (entry.system === 'incCounter') {
    if (zh) return `计数器 ${entry.name} 增加 ${entry.amount}。`;
    return `Counter ${entry.name} increased by ${entry.amount}.`;
  }
  return entry.text || '';
}
