import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  KIM_FABLES_EXTERNAL_SECTION_PRIORITY,
  KIM_FABLES_SAVE_KEY,
  KIM_FABLES_START_CONVERSATION,
  KIM_SAVE_SECTIONS,
  KIM_SECTION_READ_PRIORITY,
  buildKimFlowGraph,
  clearAllKimSaves,
  clearKimFablesSave,
  clearKimSectionSave,
  cloneKimState,
  collectKimFablesExternalState,
  collectKimExternalState,
  createKimFablesSave,
  createKimSectionSave,
  createKimSession,
  getKimFablesMissingPrerequisites,
  getKimRoomLabel,
  getKimSaveSection,
  prepareKimData,
  readKimFablesSave,
  readKimSectionSave,
  selectKimCounterOutput,
  selectKimMultiOutput,
  searchKim,
  systemText,
  writeKimFablesSave,
  writeKimSectionSave,
} from '../public/js/kim.js';

const data = prepareKimData(JSON.parse(fs.readFileSync('public/data/kim.json', 'utf8')));
const FABLES_ROOM = 'AmirFFDialogue_rom.dialogue';

function playToEnd(session, label = 'conversation', maxRounds = 2000) {
  let rounds = 0;
  while (!session.finished && rounds < maxRounds) {
    assert.ok(session.pending.length > 0, `${label} stalled`);
    const index = session.pending.findIndex((choice) => !choice.disabled);
    assert.ok(index >= 0, `${label} has no selectable option`);
    assert.equal(session.choose(index), true, `${label} rejected option ${index}`);
    rounds += 1;
  }
  assert.equal(session.finished, true, `${label} did not finish`);
  return session;
}

function createMemoryStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

function conditionKimData(nodes, text = {}, autoConditions = false, id = 'manual-fixture') {
  return prepareKimData({
    rooms: [{
      id,
      label: { en: 'Condition fixture', zh: '条件测试' },
      defaultSender: 'Amir',
      autoConditions,
      conversations: ['Start'],
      nodes: [{ t: 'start', content: 'Start', out: [1] }, ...nodes],
    }],
    text,
  });
}

function manualKimData(nodes, text = {}) {
  return conditionKimData(nodes, text);
}

function autoKimData(nodes, text = {}) {
  return conditionKimData(nodes, text, true, 'auto-fixture');
}

test('bundled KIM data contains the full dialogue corpus', () => {
  assert.equal(data.meta.rooms, 15);
  assert.equal(data.meta.conversations, 505);
  assert.equal(data.meta.nodes, 43677);
  assert.ok(data.meta.version);
  assert.equal(data.rooms.reduce((sum, room) => sum + room.conversations.length, 0), 505);
});

test('KIM fallback speaker names use localized official account names', () => {
  const expected = [
    ['HexDialogue_rom.dialogue', 'The Hex', '六人组'],
    ['MinervaVelemirDialogue_rom.dialogue', 'Minerva, Velimir', '米尼娃、维利米尔'],
    ['LyonDialogue_rom.dialogue', 'Lyon', '里昂'],
    ['MarieDialogue_rom.dialogue', 'Marie', '玛丽'],
    ['RoatheDialogue_rom.dialogue', 'Roathe', '罗瑟'],
  ];
  for (const [roomId, defaultSender, defaultSenderZh] of expected) {
    const room = data.rooms.find((entry) => entry.id === roomId);
    assert.ok(room, roomId);
    assert.equal(room.defaultSender, defaultSender, roomId);
    assert.equal(room.defaultSenderZh, defaultSenderZh, roomId);
  }
  const lettie = data.rooms.find((entry) => entry.id === 'LettieDialogue_rom.dialogue');
  assert.equal(getKimRoomLabel(lettie, 'zh'), 'Belladonna ~{@（莱蒂）');

  const zhSession = createKimSession(data, 'LyonDialogue_rom.dialogue', 'LyonRank3Convo1', 'zh', {
    playerName: '漂泊者',
  });
  assert.equal(zhSession.history.find((entry) => entry.kind === 'dialogue')?.speaker, '里昂');
  const enSession = createKimSession(data, 'LyonDialogue_rom.dialogue', 'LyonRank3Convo1', 'en', {
    playerName: 'Drifter',
  });
  assert.equal(enSession.history.find((entry) => entry.kind === 'dialogue')?.speaker, 'Lyon');
});

test('KIM dialogue text uses the official localization table', () => {
  assert.match(data.meta.textSource, /official localization/i);
  assert.equal(
    data.text['/Lotus/Language/1999Texting/AoiRomance/TxtAoi_AoiRank2Convo5_860'][1],
    '对于日木国太空计划来说并不算太荒谬！',
  );
  assert.equal(
    data.text['/Lotus/Language/1999Texting/EleanorRomance/TxtEleanor_EleanorRank1Convo4_206'][1],
    '哦，天啊，我现在想起来了。死之阋神星。那些废弃船只。火卫二的表面。',
  );
  // The official TSV stores newlines as literal backslash-n sequences.
  const reply = data.text['/Lotus/Language/1999Texting/HexDialogue/TxtHex_HexRankUpTo2_25'][1];
  assert.equal(reply, '它？\n¿Qué?');
  assert.equal(reply.includes('\\n'), false);
});

test('KIM search matches Chinese and English text and groups matches by conversation', () => {
  const chinese = searchKim(data, '双衍王境', 'zh', '漂泊者');
  assert.ok(chinese.conversationCount > 0);
  assert.ok(chinese.matchCount >= chinese.conversationCount);
  assert.ok(chinese.groups.every((group) => group.matches.length > 0));
  assert.ok(chinese.groups.some((group) => group.matches
    .some((message) => message.text.includes('双衍王境'))));

  const english = searchKim(data, 'ghost', 'zh', '漂泊者');
  assert.ok(english.conversationCount > 0);
  assert.ok(english.groups[0].matches.some((message) => !message.text.toLowerCase().includes('ghost')));

  const tooShort = searchKim(data, '我', 'zh', '漂泊者');
  assert.equal(tooShort.tooShort, true);
  assert.equal(tooShort.groups.length, 0);
});

test('KIM search ignores zero-width formatting and labels Fables narration', () => {
  const room = data.rooms.find((entry) => entry.id === FABLES_ROOM);
  assert.deepEqual(
    room.nodes.map((node, id) => (node.narrator ? id : null)).filter((id) => id !== null),
    [1792, 2486],
  );
  const graph = buildKimFlowGraph(data, FABLES_ROOM, 'FFAdventure1Day4', 'zh', {
    playerName: '漂泊者',
  });
  const narration = graph.nodes.filter((entry) => entry.node.narrator);
  assert.equal(narration.length, 2);
  assert.ok(narration.every((entry) => entry.speaker === '旁白'));

  const results = searchKim(data, '深色石块堆砌', 'zh', '漂泊者');
  const dayFour = results.groups.find((group) => group.roomId === FABLES_ROOM
    && group.convo === 'FFAdventure1Day4');
  const narrationMatch = dayFour?.matches.find((match) => match.nodeId === 2486);
  assert.ok(narrationMatch);
  assert.equal(narrationMatch.speaker, '旁白');
});

test('KIM simulator follows choices, applies Chemistry, and reaches an ending', () => {
  const session = createKimSession(data, 'ArthurDialogue_rom.dialogue', 'ArthurRank1Convo2', 'zh', {
    playerName: '漂泊者',
  });
  assert.ok(session.history.length > 0);
  assert.ok(session.pending.length > 0);
  assert.ok(session.pending.every((choice) => choice.kind === 'reply'));
  let rounds = 0;
  while (!session.finished && rounds < 100) {
    assert.ok(session.pending.length > 0);
    assert.equal(session.choose(0), true);
    rounds += 1;
  }
  assert.equal(session.finished, true);
  assert.equal(session.totalChemistry, 20);
  assert.ok(session.history.some((entry) => entry.kind === 'dialogue' && entry.chemistry === 10));
  assert.ok(session.history.some((entry) => entry.kind === 'choice' && entry.speaker === '漂泊者'));
  const ending = session.history.at(-1);
  assert.equal(ending.system, 'end');
  assert.match(systemText('zh', ending), /对话已结束/);

  session.restart();
  assert.equal(session.totalChemistry, 0);
  assert.ok(session.pending.length > 0);
});

test('KIM simulator marks boolean and condition branches for the condition heading', () => {
  const session = createKimSession(data, 'HexDialogue_rom.dialogue', 'HexFlareConvo1', 'zh', {
    playerName: '漂泊者',
  });
  assert.ok(session.pending.length > 0);
  assert.ok(session.pending.every((choice) => choice.kind === 'condition'));
});

test('legacy manual boolean conditions are remembered after selection', () => {
  const session = createKimSession(data, 'HexDialogue_rom.dialogue', 'HexFlareConvo1', 'zh', {
    playerName: '漂泊者',
  });
  assert.ok(session.pending.every((choice) => choice.kind === 'condition'));
  assert.equal(session.state.booleans.HexFlareConvo1Done, undefined);
  assert.equal(session.choose(0), true);
  assert.equal(session.state.booleans.HexFlareConvo1Done, true);

  const replay = createKimSession(data, 'HexDialogue_rom.dialogue', 'HexFlareConvo1', 'zh', {
    playerName: '漂泊者',
    initialState: session.state,
  });
  assert.equal(replay.pending.some((choice) => choice.kind === 'condition'), false);
  assert.equal(replay.finished, true);

  session.restart();
  assert.equal(session.state.booleans.HexFlareConvo1Done, undefined);
  assert.ok(session.pending.every((choice) => choice.kind === 'condition'));
});

test('legacy boolean checks read external sections before showing manual choices', () => {
  const booleanData = manualKimData([
    { t: 'checkBool', content: 'QuincyDating', yes: [2], no: [3] },
    { t: 'dialogue', loc: '/Yes', out: [4] },
    { t: 'dialogue', loc: '/No', out: [4] },
    { t: 'end' },
  ], { '/Yes': ['Yes', '是'], '/No': ['No', '否'] });
  const inherited = createKimSession(booleanData, 'manual-fixture', 'Start', 'en', {
    externalState: { booleans: { QuincyDating: true } },
  });
  assert.ok(inherited.history.some((entry) => entry.text === 'Yes'));
  assert.equal(Object.hasOwn(inherited.state.booleans, 'QuincyDating'), false);

  const explicitFalse = createKimSession(booleanData, 'manual-fixture', 'Start', 'en', {
    externalState: { booleans: { QuincyDating: false } },
  });
  assert.ok(explicitFalse.history.some((entry) => entry.text === 'No'));
  assert.equal(explicitFalse.pending.some((choice) => choice.kind === 'condition'), false);

  const missing = createKimSession(booleanData, 'manual-fixture', 'Start', 'en');
  assert.equal(missing.pending.length, 2);
  assert.ok(missing.pending.every((choice) => choice.kind === 'condition'));

  const ownFalse = createKimSession(booleanData, 'manual-fixture', 'Start', 'en', {
    externalState: { booleans: { QuincyDating: true } },
    initialState: { booleans: { QuincyDating: false } },
  });
  assert.ok(ownFalse.history.some((entry) => entry.text === 'No'));
});

test('legacy script, multi and counter choices are stored and reused per condition', () => {
  const scriptData = manualKimData([
    { t: 'checkScript', yes: [2], no: [3], script: { script: '/Test.lua', fn: 'Check' } },
    { t: 'dialogue', loc: '/Yes', out: [4] },
    { t: 'dialogue', loc: '/No', out: [4] },
    { t: 'end' },
  ], { '/Yes': ['Yes', '是'], '/No': ['No', '否'] });
  const scriptSession = createKimSession(scriptData, 'manual-fixture', 'Start', 'en');
  assert.equal(scriptSession.choose(1), true);
  assert.equal(scriptSession.state.conditions['manual-fixture#1'], false);
  assert.ok(scriptSession.history.some((entry) => entry.text === 'No'));
  const scriptReplay = createKimSession(scriptData, 'manual-fixture', 'Start', 'en', {
    initialState: scriptSession.state,
  });
  assert.equal(scriptReplay.finished, true);
  assert.ok(scriptReplay.history.some((entry) => entry.text === 'No'));

  const multiData = manualKimData([
    {
      t: 'checkMulti',
      outputs: [
        { expression: 'A', out: [2] },
        { expression: 'B', out: [3] },
        { expression: 'false', out: [4] },
      ],
    },
    { t: 'dialogue', loc: '/A', out: [5] },
    { t: 'dialogue', loc: '/B', out: [5] },
    { t: 'dialogue', loc: '/Fallback', out: [5] },
    { t: 'end' },
  ], { '/A': ['A', '甲'], '/B': ['B', '乙'], '/Fallback': ['Fallback', '兜底'] });
  const multiSession = createKimSession(multiData, 'manual-fixture', 'Start', 'en');
  assert.equal(multiSession.choose(1), true);
  assert.equal(multiSession.state.conditions['manual-fixture#1'], 'B');
  assert.ok(multiSession.history.some((entry) => entry.text === 'B'));
  const multiReplay = createKimSession(multiData, 'manual-fixture', 'Start', 'en', {
    initialState: multiSession.state,
  });
  assert.equal(multiReplay.finished, true);
  assert.ok(multiReplay.history.some((entry) => entry.text === 'B'));

  const counterData = manualKimData([
    {
      t: 'checkCounter',
      counter: 'TestCounter',
      outputs: [
        { expression: 'x > 0', out: [2] },
        { expression: 'x <= 0', out: [3] },
        { expression: 'false', out: [3] },
      ],
    },
    { t: 'dialogue', loc: '/Positive', out: [4] },
    { t: 'dialogue', loc: '/Zero', out: [4] },
    { t: 'end' },
  ], { '/Positive': ['Positive', '正数'], '/Zero': ['Zero', '零'] });
  const counterSession = createKimSession(counterData, 'manual-fixture', 'Start', 'en');
  assert.equal(counterSession.choose(0), true);
  assert.equal(counterSession.state.conditions['manual-fixture#1'], 'x > 0');
  const counterReplay = createKimSession(counterData, 'manual-fixture', 'Start', 'en', {
    initialState: counterSession.state,
  });
  assert.equal(counterReplay.finished, true);
  assert.ok(counterReplay.history.some((entry) => entry.text === 'Positive'));
});

test('legacy boolean and counter writes update the saved state', () => {
  const stateData = manualKimData([
    { t: 'setBool', content: 'TestFlag', out: [2] },
    { t: 'incCounter', content: 'TestCounter 2', out: [3] },
    { t: 'end' },
  ]);
  const session = createKimSession(stateData, 'manual-fixture', 'Start', 'en');
  assert.equal(session.finished, true);
  assert.equal(session.state.booleans.TestFlag, true);
  assert.equal(session.state.counters.TestCounter, 2);
});

test('a conversation without an End node still shows an ended message', () => {
  const terminal = manualKimData([
    { t: 'dialogue', loc: '/Only' },
  ], { '/Only': ['Only', '仅此一句'] });
  const session = createKimSession(terminal, 'manual-fixture', 'Start', 'zh');
  assert.equal(session.finished, true);
  assert.equal(session.history.at(-1).system, 'noNext');
  assert.equal(systemText('zh', session.history.at(-1)), '对话已结束。');
});

test('Fables external state reads other sections with deterministic precedence', () => {
  assert.deepEqual(KIM_SECTION_READ_PRIORITY, [
    'hex-contacts',
    'hex-group',
    'roundtable',
    'demon-trio',
    'fables',
  ]);
  assert.deepEqual(KIM_FABLES_EXTERNAL_SECTION_PRIORITY, [
    'hex-contacts',
    'hex-group',
    'roundtable',
    'demon-trio',
  ]);
  const sectionSaves = new Map([
    ['hex-contacts', {
      ...createKimSectionSave('hex-contacts'),
      booleans: {
        AoiDating: true,
        ArthurDating: false,
        EleanorDating: false,
      },
      counters: { ExternalCounter: 4 },
    }],
    ['hex-group', {
      ...createKimSectionSave('hex-group'),
      booleans: {
        AoiDating: false,
        QuincyDating: true,
      },
      counters: { ExternalCounter: 9 },
    }],
    ['roundtable', {
      ...createKimSectionSave('roundtable'),
      booleans: { ArthurDating: true },
    }],
  ]);
  const external = collectKimFablesExternalState(sectionSaves);
  assert.deepEqual(external.booleans, {
    AoiDating: true,
    ArthurDating: false,
    EleanorDating: false,
    QuincyDating: true,
  });
  assert.deepEqual(external.counters, { ExternalCounter: 4 });

  const groupExternal = collectKimExternalState(sectionSaves, 'hex-group');
  assert.deepEqual(groupExternal.booleans, {
    AoiDating: true,
    ArthurDating: false,
    EleanorDating: false,
  });
  assert.equal(Object.hasOwn(groupExternal.booleans, 'QuincyDating'), false);
  assert.deepEqual(groupExternal.counters, { ExternalCounter: 4 });
});

test('Fables auto conditions read fallback state without writing it into its own save', () => {
  const booleanData = autoKimData([
    { t: 'checkBool', content: 'AoiDating', yes: [2], no: [3] },
    { t: 'dialogue', loc: '/Yes', out: [4] },
    { t: 'dialogue', loc: '/No', out: [4] },
    { t: 'end' },
  ], { '/Yes': ['Yes', '是'], '/No': ['No', '否'] });
  const external = { booleans: { AoiDating: true }, counters: {} };
  const inherited = createKimSession(booleanData, 'auto-fixture', 'Start', 'en', {
    externalState: external,
  });
  assert.ok(inherited.history.some((entry) => entry.text === 'Yes'));
  assert.equal(Object.hasOwn(inherited.state.booleans, 'AoiDating'), false);

  const explicitFalse = createKimSession(booleanData, 'auto-fixture', 'Start', 'en', {
    externalState: { booleans: { AoiDating: false } },
  });
  assert.ok(explicitFalse.history.some((entry) => entry.text === 'No'));
  const missing = createKimSession(booleanData, 'auto-fixture', 'Start', 'en');
  assert.ok(missing.history.some((entry) => entry.text === 'No'));
  const ownFalse = createKimSession(booleanData, 'auto-fixture', 'Start', 'en', {
    externalState: external,
    initialState: { booleans: { AoiDating: false } },
  });
  assert.ok(ownFalse.history.some((entry) => entry.text === 'No'));

  const multiData = autoKimData([
    {
      t: 'checkMulti',
      outputs: [
        { expression: 'AoiDating', out: [2] },
        { expression: 'false', out: [3] },
      ],
    },
    { t: 'dialogue', loc: '/Yes', out: [4] },
    { t: 'dialogue', loc: '/No', out: [4] },
    { t: 'end' },
  ], { '/Yes': ['Yes', '是'], '/No': ['No', '否'] });
  const multiInherited = createKimSession(multiData, 'auto-fixture', 'Start', 'en', {
    externalState: external,
  });
  assert.ok(multiInherited.history.some((entry) => entry.text === 'Yes'));
  const multiMissing = createKimSession(multiData, 'auto-fixture', 'Start', 'en');
  assert.ok(multiMissing.history.some((entry) => entry.text === 'No'));

  const counterData = autoKimData([
    {
      t: 'checkCounter',
      counter: 'ExternalCounter',
      outputs: [
        {
          expression: 'x > 0',
          out: [2],
          values: [0],
          compareOperators: [3],
          logicalOperators: [],
        },
        {
          expression: 'false',
          out: [3],
          values: [],
          compareOperators: [],
          logicalOperators: [],
        },
      ],
    },
    { t: 'dialogue', loc: '/Positive', out: [4] },
    { t: 'dialogue', loc: '/Zero', out: [4] },
    { t: 'end' },
  ], { '/Positive': ['Positive', '正数'], '/Zero': ['Zero', '零'] });
  const counterInherited = createKimSession(counterData, 'auto-fixture', 'Start', 'en', {
    externalState: { booleans: {}, counters: { ExternalCounter: 1 } },
  });
  assert.ok(counterInherited.history.some((entry) => entry.text === 'Positive'));
  const counterMissing = createKimSession(counterData, 'auto-fixture', 'Start', 'en');
  assert.ok(counterMissing.history.some((entry) => entry.text === 'Zero'));
});

test('KIM save sections cover all 15 rooms in five independent groups', () => {
  assert.deepEqual(KIM_SAVE_SECTIONS.map((section) => section.id), [
    'hex-group',
    'hex-contacts',
    'roundtable',
    'demon-trio',
    'fables',
  ]);
  assert.equal(KIM_SAVE_SECTIONS.length, 5);
  assert.equal(new Set(KIM_SAVE_SECTIONS.map((section) => section.storageKey)).size, 5);
  const roomIds = KIM_SAVE_SECTIONS.flatMap((section) => section.roomIds);
  assert.equal(roomIds.length, 15);
  assert.equal(new Set(roomIds).size, 15);
  assert.deepEqual(new Set(roomIds), new Set(data.rooms.map((room) => room.id)));
  assert.equal(getKimSaveSection('HexDialogue_rom.dialogue').id, 'hex-group');
  assert.equal(getKimSaveSection('ArthurDialogue_rom.dialogue').id, 'hex-contacts');
  assert.equal(getKimSaveSection('FlareDialogue_rom.dialogue').id, 'roundtable');
  assert.equal(getKimSaveSection('LoidDialogue_rom.dialogue').id, 'demon-trio');
  assert.equal(getKimSaveSection('AmirFFDialogue_rom.dialogue').id, 'fables');
  assert.equal(getKimSaveSection('missing'), null);
});

test('manual section saves are independent and clear individually or all together', () => {
  const storage = createMemoryStorage();
  const contacts = {
    ...createKimSectionSave('hex-contacts'),
    booleans: { ArthurDuviri: true },
    counters: { TestCounter: 2 },
    conditions: { 'ArthurDialogue_rom.dialogue#1': 'A' },
  };
  assert.equal(writeKimSectionSave(contacts, storage), true);
  assert.deepEqual(readKimSectionSave('hex-contacts', storage), contacts);
  assert.deepEqual(readKimSectionSave('hex-group', storage), createKimSectionSave('hex-group'));

  const fables = {
    ...createKimFablesSave('AmirFFDialogue_rom.dialogue'),
    completed: [KIM_FABLES_START_CONVERSATION],
  };
  assert.equal(writeKimFablesSave(fables, storage), true);
  assert.equal(clearKimSectionSave('hex-contacts', storage), true);
  assert.deepEqual(readKimSectionSave('hex-contacts', storage), createKimSectionSave('hex-contacts'));
  assert.equal(readKimFablesSave(storage).completed.length, 1);

  assert.equal(clearAllKimSaves(storage), true);
  assert.deepEqual(readKimSectionSave('hex-contacts', storage), createKimSectionSave('hex-contacts'));
  assert.deepEqual(readKimFablesSave(storage), createKimFablesSave());

  storage.setItem('wf-nexus-kim-roundtable-v1', '{broken json');
  assert.deepEqual(readKimSectionSave('roundtable', storage), createKimSectionSave('roundtable'));
});

test('Fables & Frontiers is a normal KIM room with searchable actor dialogue', () => {
  const room = data.rooms.find((entry) => entry.id === FABLES_ROOM);
  assert.ok(room);
  assert.equal(getKimRoomLabel(room, 'zh'), '寓言与边疆');
  assert.equal(getKimRoomLabel(room, 'en'), 'Fables & Frontiers');
  assert.equal(room.autoConditions, true);
  assert.equal(room.persistentState, true);
  assert.equal(room.nodes.length, 2547);
  assert.deepEqual(room.conversations, [
    'FFVendorInteraction',
    'FFAdventure1Day1',
    'FFAdventure1Day2',
    'FFAdventure1Day3',
    'FFAdventure1Day4',
    'FFAdventure1Day5',
    'FFAdventure1Day6',
  ]);
  assert.equal(room.nodes.filter((node) => node.t === 'actor').length, 31);
  assert.equal(room.nodes.filter((node) => node.t === 'checkpoint').length, 11);
  assert.equal(room.nodes.filter((node) => node.t === 'wait').length, 3);
  assert.equal(room.nodes.filter((node) => node.enabled === false).length, 2);

  const results = searchKim(data, '寓言与边疆', 'zh', '漂泊者');
  const fablesGroups = results.groups.filter((group) => group.roomId === FABLES_ROOM);
  assert.ok(fablesGroups.length > 0);
  assert.equal(fablesGroups[0].convo, 'FFVendorInteraction');
  assert.ok(fablesGroups.some((group) => group.convo === 'FFVendorInteraction'));

  const actorResults = searchKim(data, '寓言主持人', 'zh', '漂泊者');
  const actorGroup = actorResults.groups.find((group) => group.roomId === FABLES_ROOM
    && group.convo === 'FFVendorInteraction');
  const actorMatch = actorGroup?.matches.find((match) => match.kind === 'actor');
  assert.ok(actorMatch);
  assert.match(actorMatch.speaker, /H16h V0l7463/);
});

test('Fables auto-evaluates conditions, hides bookkeeping, and carries setup state forward', () => {
  const vendor = playToEnd(createKimSession(data, FABLES_ROOM, 'FFVendorInteraction', 'zh', {
    playerName: '漂泊者',
  }), 'FFVendorInteraction');
  assert.equal(vendor.state.booleans.FF1DrifterSetupComplete, true);
  assert.equal(vendor.state.booleans.FF1DrifterIntroComplete, true);
  assert.equal(vendor.state.booleans.FFFirstInteractionDone, true);
  assert.equal(vendor.state.conditions['AmirFFDialogue_rom.dialogue#1254'], true);
  const vendorReplay = createKimSession(data, FABLES_ROOM, 'FFVendorInteraction', 'zh', {
    playerName: '漂泊者',
    initialState: vendor.state,
  });
  assert.equal(vendorReplay.pending.some((choice) => choice.label.includes('IsRank')), false);

  const dayOne = createKimSession(data, FABLES_ROOM, 'FFAdventure1Day1', 'zh', {
    playerName: '漂泊者',
    initialState: vendor.state,
  });
  assert.equal(dayOne.state.booleans.FF1DrifterSetupComplete, true);
  assert.equal(dayOne.state.booleans.FFDrifterKnight, true);
  let rounds = 0;
  while (!dayOne.finished && rounds < 500) {
    assert.ok(dayOne.pending.length > 0);
    assert.ok(dayOne.pending.every((choice) => choice.kind === 'reply'));
    assert.equal(dayOne.choose(dayOne.pending.findIndex((choice) => !choice.disabled)), true);
    rounds += 1;
  }
  assert.equal(dayOne.finished, true);
  assert.equal(dayOne.history.some((entry) => entry.kind === 'system'
    && ['setBool', 'incCounter', 'completion'].includes(entry.system)), false);
});

test('Fables conditional outputs use first-match order and can be restarted', () => {
  const multi = {
    outputs: [
      { expression: 'A', out: [1] },
      { expression: 'A, B', out: [2] },
      { expression: 'false', out: [3] },
    ],
  };
  assert.deepEqual(selectKimMultiOutput(multi, { booleans: { A: true, B: false } }).out, [1]);
  assert.deepEqual(selectKimMultiOutput(multi, { booleans: { A: false, B: true } }).out, [3]);
  assert.deepEqual(
    selectKimMultiOutput({ outputs: multi.outputs.slice(1) }, { booleans: { A: true, B: false } }).out,
    [3],
  );

  const counter = {
    counter: 'FFAdv1Guess',
    outputs: [
      { expression: 'x <= 2', values: [2], compareOperators: [1], logicalOperators: [], out: [1677] },
      { expression: 'x >= 2', values: [2], compareOperators: [4], logicalOperators: [], out: [1678] },
      { expression: 'false', values: [], compareOperators: [], logicalOperators: [], out: [1677] },
    ],
  };
  for (const [value, target] of [[0, 1677], [1, 1677], [2, 1677], [3, 1678], [4, 1678]]) {
    assert.deepEqual(
      selectKimCounterOutput(counter, { counters: { FFAdv1Guess: value } }).out,
      [target],
    );
  }

  const dayThree = createKimSession(data, FABLES_ROOM, 'FFAdventure1Day3', 'zh', {
    playerName: '漂泊者',
  });
  const startingState = cloneKimState(dayThree.state);
  playToEnd(dayThree, 'FFAdventure1Day3');
  assert.notDeepEqual(dayThree.state, startingState);
  dayThree.restart();
  assert.deepEqual(dayThree.state, startingState);
});

test('Fables disabled choices remain visible but cannot be selected', () => {
  const room = data.rooms.find((entry) => entry.id === FABLES_ROOM);
  const disabled = room.nodes.find((node) => node.t === 'choice' && node.enabled === false);
  assert.ok(disabled);

  const fixture = prepareKimData({
    rooms: [{
      id: 'disabled-fixture',
      label: { en: 'Fixture', zh: '测试' },
      defaultSender: 'Amir',
      autoConditions: true,
      conversations: ['Start'],
      nodes: [
        { t: 'start', content: 'Start', out: [1] },
        { t: 'choice', loc: '/Fixture/Disabled', enabled: false, out: [2] },
        { t: 'end' },
      ],
    }],
    text: { '/Fixture/Disabled': ['Unavailable', '不可用'] },
  });
  const session = createKimSession(fixture, 'disabled-fixture', 'Start', 'zh');
  assert.equal(session.finished, false);
  assert.equal(session.pending[0].disabled, true);
  assert.equal(session.pending[0].label, '不可用');
  assert.equal(session.choose(0), false);
  assert.equal(session.finished, false);
});

test('Fables progress is saved to browser-style storage and can be cleared', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(readKimFablesSave(storage), createKimFablesSave());
  const save = {
    version: 1,
    roomId: FABLES_ROOM,
    booleans: {
      FF1DrifterSetupComplete: true,
      FFDrifterKnight: true,
      FFDrifterTwoHand: false,
    },
    counters: { FFAdv1Guess: 2 },
    conditions: { 'AmirFFDialogue_rom.dialogue#1254': true },
    completed: [
      KIM_FABLES_START_CONVERSATION,
      'FFAdventure1Day1',
      KIM_FABLES_START_CONVERSATION,
    ],
    lastConversation: 'FFAdventure1Day1',
  };
  assert.equal(writeKimFablesSave(save, storage), true);
  assert.match(storage.getItem(KIM_FABLES_SAVE_KEY), /FF1DrifterSetupComplete/);
  assert.deepEqual(readKimFablesSave(storage), {
    ...save,
    completed: [KIM_FABLES_START_CONVERSATION, 'FFAdventure1Day1'],
  });
  assert.equal(clearKimFablesSave(storage), true);
  assert.equal(storage.getItem(KIM_FABLES_SAVE_KEY), null);
  assert.deepEqual(readKimFablesSave(storage), createKimFablesSave());

  storage.setItem(KIM_FABLES_SAVE_KEY, '{broken json');
  assert.deepEqual(readKimFablesSave(storage), createKimFablesSave());
  assert.deepEqual(readKimFablesSave(null), createKimFablesSave());
});

test('Fables prerequisite checks require character setup and ordered conversations', () => {
  const room = data.rooms.find((entry) => entry.id === FABLES_ROOM);
  const empty = createKimFablesSave(room.id);
  assert.deepEqual(
    getKimFablesMissingPrerequisites(room, KIM_FABLES_START_CONVERSATION, empty),
    [],
  );
  assert.deepEqual(
    getKimFablesMissingPrerequisites(room, 'FFAdventure1Day1', empty),
    [KIM_FABLES_START_CONVERSATION],
  );
  assert.deepEqual(
    getKimFablesMissingPrerequisites(room, 'FFAdventure1Day3', empty),
    [KIM_FABLES_START_CONVERSATION, 'FFAdventure1Day1', 'FFAdventure1Day2'],
  );

  const setup = {
    ...empty,
    booleans: { FF1DrifterSetupComplete: true },
  };
  assert.deepEqual(
    getKimFablesMissingPrerequisites(room, 'FFAdventure1Day1', setup),
    [KIM_FABLES_START_CONVERSATION],
  );
  const dayOneReady = {
    ...setup,
    completed: [KIM_FABLES_START_CONVERSATION, 'FFAdventure1Day1'],
  };
  assert.deepEqual(
    getKimFablesMissingPrerequisites(room, 'FFAdventure1Day2', dayOneReady),
    [],
  );
  assert.deepEqual(
    getKimFablesMissingPrerequisites(room, 'FFAdventure1Day3', dayOneReady),
    ['FFAdventure1Day2'],
  );
});

test('every bundled KIM conversation can be played to an ending', () => {
  let finished = 0;
  for (const room of data.rooms) {
    for (const convo of room.conversations) {
      const session = createKimSession(data, room.id, convo, 'zh', { playerName: '漂泊者' });
      playToEnd(session, `${room.id}/${convo}`);
      finished += 1;
    }
  }
  assert.equal(finished, 505);
});

test('every bundled KIM conversation can be replayed from its saved state', () => {
  let replayed = 0;
  for (const room of data.rooms) {
    for (const convo of room.conversations) {
      const first = createKimSession(data, room.id, convo, 'zh', { playerName: '漂泊者' });
      playToEnd(first, `${room.id}/${convo}`);
      const replay = createKimSession(data, room.id, convo, 'zh', {
        playerName: '漂泊者',
        initialState: cloneKimState(first.state),
      });
      playToEnd(replay, `${room.id}/${convo} from saved state`, 4000);
      replayed += 1;
    }
  }
  assert.equal(replayed, 505);
});

test('KIM flow graphs are built locally from bundled nodes and official localized text', () => {
  const graph = buildKimFlowGraph(data, 'ArthurDialogue_rom.dialogue', 'ArthurRank1Convo2', 'zh', {
    playerName: '漂泊者',
  });
  assert.equal(graph.roomLabel, 'Broadsword（亚瑟）');
  assert.equal(graph.startId, 21);
  assert.equal(graph.nodes.length, 20);
  assert.equal(graph.edges.length, 23);
  assert.equal(graph.nodes.find((entry) => entry.id === 20).text, '漂泊者。');
  assert.equal(graph.nodes.find((entry) => entry.id === 22).kind, 'choice');
  assert.equal(graph.nodes.find((entry) => entry.id === 21).kind, 'start');
  assert.ok(graph.edges.some((edge) => edge.from === 21 && edge.to === 20));

  let branchEdges = 0;
  for (const room of data.rooms) {
    for (const convo of room.conversations) {
      const current = buildKimFlowGraph(data, room.id, convo, 'zh', { playerName: '漂泊者' });
      assert.ok(current.nodes.length > 0, `${room.id}/${convo}`);
      assert.ok(current.nodes.every((entry) => Array.isArray(entry.node.pos)), `${room.id}/${convo} positions`);
      const ids = new Set(current.nodes.map((entry) => entry.id));
      assert.ok(current.edges.every((edge) => ids.has(edge.from) && ids.has(edge.to)), `${room.id}/${convo} edges`);
      branchEdges += current.edges.filter((edge) => edge.kind === 'branch').length;
    }
  }
  const fablesGraph = buildKimFlowGraph(data, FABLES_ROOM, 'FFVendorInteraction', 'zh', {
    playerName: '漂泊者',
  });
  assert.ok(fablesGraph.nodes.some((entry) => entry.kind === 'actor' && entry.text));
  const fablesDayGraph = buildKimFlowGraph(data, FABLES_ROOM, 'FFAdventure1Day2', 'zh', {
    playerName: '漂泊者',
  });
  assert.ok(fablesDayGraph.nodes.some((entry) => entry.kind === 'checkpoint'));
  assert.ok(branchEdges > 0);
});
