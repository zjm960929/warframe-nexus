import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearTodoTasksForModules,
  markTodoTasksForModule,
  markWorldstateForTodoTask,
  readCompletedModules,
  readTodoCompletedTasks,
  saveCompletedModules,
  saveTodoCompletedTasks,
  todoTaskOccurrencesForModule,
  unmarkWorldstateForTodoUndo,
  worldstateCompletionToken,
} from '../public/js/completion-sync.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

const now = Date.UTC(2026, 11, 25, 10, 0, 0);
const model = {
  dailyReset: '2026-12-25T17:00:00.000Z',
  weeklyReset: '2026-12-28T00:00:00.000Z',
  sortie: { end: '2026-12-25T17:00:00.000Z' },
  archon: { activation: '2026-12-21T00:00:00.000Z', end: '2026-12-28T00:00:00.000Z' },
  nightwave: { season: 22, daily: [{}], weekly: [{}] },
  steelPath: {
    activation: '2026-12-21T00:00:00.000Z',
    incursions: { expiry: '2026-12-25T17:00:00.000Z' },
  },
  darvo: { activation: '2026-12-25T00:00:00.000Z', end: '2026-12-26T02:00:00.000Z' },
  archimedeas: [
    { kind: 'deep', end: '2026-12-28T00:00:00.000Z' },
    { kind: 'temporal', end: '2026-12-28T00:00:00.000Z' },
  ],
};

test('todo completion temporarily completes the matching worldstate module', () => {
  const storage = memoryStorage();
  const todo = new Map([[`sortie@${model.sortie.end}`, model.sortie.end]]);
  saveTodoCompletedTasks(todo, storage);
  assert.equal(markWorldstateForTodoTask('sortie', model, now, storage), 'sortie');
  assert.equal(
    readCompletedModules(storage).sortie,
    worldstateCompletionToken('sortie', model, now),
  );
  todo.set(`circuit:normal@${model.weeklyReset}`, model.weeklyReset);
  saveTodoCompletedTasks(todo, storage);
  assert.equal(markWorldstateForTodoTask('circuit:normal', model, now, storage), null);
  assert.equal(readCompletedModules(storage).circuit, undefined);
  todo.set(`circuit:steel@${model.weeklyReset}`, model.weeklyReset);
  saveTodoCompletedTasks(todo, storage);
  assert.equal(markWorldstateForTodoTask('circuit:normal', model, now, storage), 'circuit');
  assert.equal(
    readCompletedModules(storage).circuit,
    worldstateCompletionToken('circuit', model, now),
  );
  assert.equal(markWorldstateForTodoTask('unmapped-task', model, now, storage), null);
});

test('a multi-task module stays visible until all matching todo tasks are complete', () => {
  const storage = memoryStorage();
  const completed = new Map([
    [`nightwave:daily@${model.dailyReset}`, model.dailyReset],
  ]);
  saveTodoCompletedTasks(completed, storage);
  assert.equal(markWorldstateForTodoTask('nightwave:daily', model, now, storage), null);
  assert.equal(readCompletedModules(storage).nightwave, undefined);
  completed.set(`nightwave:weekly@${model.weeklyReset}`, model.weeklyReset);
  saveTodoCompletedTasks(completed, storage);
  assert.equal(markWorldstateForTodoTask('nightwave:weekly', model, now, storage), 'nightwave');
  assert.equal(
    readCompletedModules(storage).nightwave,
    worldstateCompletionToken('nightwave', model, now),
  );
  assert.equal(markWorldstateForTodoTask('nightwave:eximus', model, now, storage), null);
});

test('worldstate completion marks every matching current todo occurrence done', () => {
  const storage = memoryStorage();
  saveCompletedModules({ circuit: 'token', archimedeaTemporal: 'token' }, storage);
  assert.equal(markTodoTasksForModule('circuit', model, now, storage), true);
  assert.equal(markTodoTasksForModule('archimedeaTemporal', model, now, storage), true);
  const completed = readTodoCompletedTasks(storage);
  assert.equal(completed.get(`circuit:normal@${model.weeklyReset}`), model.weeklyReset);
  assert.equal(completed.get(`circuit:steel@${model.weeklyReset}`), model.weeklyReset);
  assert.equal(
    completed.get(`archimedea:temporal@${model.weeklyReset}`),
    model.weeklyReset,
  );
  assert.equal(markTodoTasksForModule('circuit', model, now, storage), false);
});

test('undoing any mapped todo of a multi-task module immediately clears the module completion', () => {
  const storage = memoryStorage();
  const weekly = model.weeklyReset;
  const completed = new Map([
    [`circuit:normal@${weekly}`, weekly],
    [`circuit:steel@${weekly}`, weekly],
  ]);
  saveTodoCompletedTasks(completed, storage);
  saveCompletedModules({ circuit: 'token' }, storage);
  assert.equal(unmarkWorldstateForTodoUndo('circuit:normal', model, completed, now, storage), null);
  completed.delete(`circuit:normal@${weekly}`);
  assert.equal(unmarkWorldstateForTodoUndo('circuit:normal', model, completed, now, storage), 'circuit');
  assert.equal(readCompletedModules(storage).circuit, undefined);
});

test('restoring a completed worldstate module also restores its todo tasks', () => {
  const storage = memoryStorage();
  saveCompletedModules({ circuit: 'token', nightwave: 'token' }, storage);
  saveTodoCompletedTasks(new Map([
    [`circuit:normal@${model.weeklyReset}`, model.weeklyReset],
    [`circuit:steel@${model.weeklyReset}`, model.weeklyReset],
    [`nightwave:daily@${model.dailyReset}`, model.dailyReset],
    [`nightwave:weekly@${model.weeklyReset}`, model.weeklyReset],
    [`nightwave:eximus@${model.weeklyReset}`, model.weeklyReset],
    [`sortie@${model.sortie.end}`, model.sortie.end],
  ]), storage);
  assert.equal(clearTodoTasksForModules(['circuit', 'nightwave'], storage), true);
  const completed = readTodoCompletedTasks(storage);
  assert.equal(completed.has(`circuit:normal@${model.weeklyReset}`), false);
  assert.equal(completed.has(`nightwave:daily@${model.dailyReset}`), false);
  assert.equal(completed.has(`nightwave:eximus@${model.weeklyReset}`), true);
  assert.equal(completed.has(`sortie@${model.sortie.end}`), true);
});

test('module-to-todo occurrences use the same refresh ends as the todo page', () => {
  assert.deepEqual(todoTaskOccurrencesForModule('archimedeaDeep', model, now), [
    { taskId: 'archimedea:deep', end: model.weeklyReset, key: `archimedea:deep@${model.weeklyReset}` },
  ]);
  const nightwave = todoTaskOccurrencesForModule('nightwave', model, now);
  assert.deepEqual(nightwave.map((entry) => entry.taskId), [
    'nightwave:daily',
    'nightwave:weekly',
  ]);
  assert.equal(nightwave[0].end, model.dailyReset);
  assert.equal(nightwave[1].end, model.weeklyReset);
});

test('Clan Weekly Initiative completion syncs with the weekly vault module', () => {
  const storage = memoryStorage();
  const weekly = model.weeklyReset;
  const completed = new Map([[`clan-weekly@${weekly}`, weekly]]);
  saveTodoCompletedTasks(completed, storage);
  assert.equal(markWorldstateForTodoTask('clan-weekly', model, now, storage), 'clanWeekly');
  assert.equal(
    readCompletedModules(storage).clanWeekly,
    worldstateCompletionToken('clanWeekly', model, now),
  );
  assert.deepEqual(todoTaskOccurrencesForModule('clanWeekly', model, now), [
    { taskId: 'clan-weekly', end: weekly, key: `clan-weekly@${weekly}` },
  ]);

  const reverseStorage = memoryStorage();
  saveCompletedModules({ clanWeekly: 'token' }, reverseStorage);
  assert.equal(markTodoTasksForModule('clanWeekly', model, now, reverseStorage), true);
  assert.equal(
    readTodoCompletedTasks(reverseStorage).get(`clan-weekly@${weekly}`),
    weekly,
  );
});

test('Clan Weekly Initiative completion expires at the next weekly reset', () => {
  const storage = memoryStorage();
  const weekly = model.weeklyReset;
  saveTodoCompletedTasks(new Map([[`clan-weekly@${weekly}`, weekly]]), storage);
  assert.equal(markWorldstateForTodoTask('clan-weekly', model, now, storage), 'clanWeekly');

  const nextNow = Date.UTC(2026, 11, 28, 0, 5, 0);
  const nextModel = { ...model, weeklyReset: '2027-01-04T00:00:00.000Z' };
  const nextToken = worldstateCompletionToken('clanWeekly', nextModel, nextNow);
  assert.notEqual(nextToken, readCompletedModules(storage).clanWeekly);
  assert.deepEqual(todoTaskOccurrencesForModule('clanWeekly', nextModel, nextNow), [
    { taskId: 'clan-weekly', end: nextModel.weeklyReset, key: `clan-weekly@${nextModel.weeklyReset}` },
  ]);
  assert.equal(readTodoCompletedTasks(storage).has(`clan-weekly@${nextModel.weeklyReset}`), false);
});

test('Tenet and Coda weapon-shop tasks use their own independent four-day resets', () => {
  const tenetEnd = '2026-12-29T00:00:00.000Z';
  const codaEnd = '2026-12-26T00:00:00.000Z';
  assert.deepEqual(todoTaskOccurrencesForModule('tenetWeapons', model, now), [
    { taskId: 'tenet-weapons', end: tenetEnd, key: `tenet-weapons@${tenetEnd}` },
  ]);
  assert.deepEqual(todoTaskOccurrencesForModule('codaWeapons', model, now), [
    { taskId: 'coda-weapons', end: codaEnd, key: `coda-weapons@${codaEnd}` },
  ]);

  const nextNow = Date.UTC(2026, 11, 26, 0, 5, 0);
  assert.equal(
    worldstateCompletionToken('tenetWeapons', model, nextNow),
    worldstateCompletionToken('tenetWeapons', model, now),
  );
  assert.notEqual(
    worldstateCompletionToken('codaWeapons', model, nextNow),
    worldstateCompletionToken('codaWeapons', model, now),
  );
  assert.equal(
    worldstateCompletionToken('codaWeapons', model, nextNow),
    `codaWeapons:${todoTaskOccurrencesForModule('codaWeapons', model, nextNow)[0].end}`,
  );
  assert.notEqual(
    worldstateCompletionToken('tenetWeapons', model, now),
    worldstateCompletionToken('codaWeapons', model, now),
  );
});

test('weapon-shop tokens and todo occurrences keep the modules’ advertised resets', () => {
  const remoteWeaponStores = {
    tenet: { resetsAt: '2026-12-30T12:00:00.000Z' },
    coda: { resetsAt: '2026-12-31T00:00:00.000Z' },
  };
  assert.equal(
    worldstateCompletionToken('tenetWeapons', model, now, remoteWeaponStores),
    'tenetWeapons:2026-12-30T12:00:00.000Z',
  );
  assert.equal(
    worldstateCompletionToken('codaWeapons', model, now, remoteWeaponStores),
    'codaWeapons:2026-12-31T00:00:00.000Z',
  );
  assert.deepEqual(todoTaskOccurrencesForModule('tenetWeapons', model, now, remoteWeaponStores), [
    {
      taskId: 'tenet-weapons',
      end: '2026-12-30T12:00:00.000Z',
      key: 'tenet-weapons@2026-12-30T12:00:00.000Z',
    },
  ]);
  assert.deepEqual(todoTaskOccurrencesForModule('codaWeapons', model, now, remoteWeaponStores), [
    {
      taskId: 'coda-weapons',
      end: '2026-12-31T00:00:00.000Z',
      key: 'coda-weapons@2026-12-31T00:00:00.000Z',
    },
  ]);
});

test('weapon-shop completion syncs only with its own todo and rotation', () => {
  const tenetEnd = '2026-12-29T00:00:00.000Z';
  const codaEnd = '2026-12-26T00:00:00.000Z';
  const storage = memoryStorage();
  saveTodoCompletedTasks(new Map([[`tenet-weapons@${tenetEnd}`, tenetEnd]]), storage);
  assert.equal(markWorldstateForTodoTask('tenet-weapons', model, now, storage), 'tenetWeapons');
  assert.equal(
    readCompletedModules(storage).tenetWeapons,
    worldstateCompletionToken('tenetWeapons', model, now),
  );
  assert.equal(readCompletedModules(storage).codaWeapons, undefined);

  const reverseStorage = memoryStorage();
  saveCompletedModules({ codaWeapons: 'token' }, reverseStorage);
  assert.equal(markTodoTasksForModule('codaWeapons', model, now, reverseStorage), true);
  const completed = readTodoCompletedTasks(reverseStorage);
  assert.equal(completed.get(`coda-weapons@${codaEnd}`), codaEnd);
  assert.equal(completed.has(`tenet-weapons@${tenetEnd}`), false);

  const nextTenetEnd = '2027-01-02T00:00:00.000Z';
  const nextCycle = memoryStorage();
  saveTodoCompletedTasks(
    new Map([[`tenet-weapons@${nextTenetEnd}`, nextTenetEnd]]),
    nextCycle,
  );
  assert.equal(markWorldstateForTodoTask('tenet-weapons', model, now, nextCycle), null);
});

test('1999 Calendar completion follows its own calendar countdown', () => {
  const withCalendar = {
    ...model,
    calendar: { end: '2026-12-31T00:00:00.000Z' },
  };
  const calendarEnd = withCalendar.calendar.end;
  assert.equal(
    worldstateCompletionToken('calendar', withCalendar, now),
    `calendar:${calendarEnd}`,
  );
  assert.deepEqual(todoTaskOccurrencesForModule('calendar', withCalendar, now), [
    { taskId: 'calendar', end: calendarEnd, key: `calendar@${calendarEnd}` },
  ]);

  const storage = memoryStorage();
  saveTodoCompletedTasks(new Map([[`calendar@${calendarEnd}`, calendarEnd]]), storage);
  assert.equal(markWorldstateForTodoTask('calendar', withCalendar, now, storage), 'calendar');
  assert.equal(readCompletedModules(storage).calendar, `calendar:${calendarEnd}`);

  const reverseStorage = memoryStorage();
  saveCompletedModules({ calendar: 'token' }, reverseStorage);
  assert.equal(markTodoTasksForModule('calendar', withCalendar, now, reverseStorage), true);
  assert.equal(readTodoCompletedTasks(reverseStorage).get(`calendar@${calendarEnd}`), calendarEnd);

  const nextCalendar = {
    ...model,
    calendar: { end: '2027-01-07T00:00:00.000Z' },
  };
  assert.notEqual(
    worldstateCompletionToken('calendar', nextCalendar, now),
    readCompletedModules(storage).calendar,
  );
  assert.deepEqual(todoTaskOccurrencesForModule('calendar', nextCalendar, now), [
    {
      taskId: 'calendar',
      end: '2027-01-07T00:00:00.000Z',
      key: 'calendar@2027-01-07T00:00:00.000Z',
    },
  ]);
});

test('completion sync tolerates a blocked localStorage getter', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get: () => {
      throw new Error('storage blocked');
    },
  });
  try {
    assert.deepEqual([...readTodoCompletedTasks()], []);
    assert.deepEqual(readCompletedModules(), {});
    assert.equal(markTodoTasksForModule('sortie', model, now), false);
    assert.equal(markWorldstateForTodoTask('sortie', model, now), null);
    assert.equal(clearTodoTasksForModules(['sortie']), false);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});

test('calendar completion falls back to the weekly reset when calendar data is absent', () => {
  const withoutCalendar = { ...model, calendar: undefined };
  assert.equal(
    worldstateCompletionToken('calendar', withoutCalendar, now),
    `calendar:${model.weeklyReset}`,
  );
  assert.deepEqual(todoTaskOccurrencesForModule('calendar', withoutCalendar, now), [
    {
      taskId: 'calendar',
      end: model.weeklyReset,
      key: `calendar@${model.weeklyReset}`,
    },
  ]);
});
