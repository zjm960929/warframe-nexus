import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TODO_HIDDEN_TASKS_KEY,
  WORLDSTATE_HIDDEN_MODULES_KEY,
  hideTodoTask,
  hideWorldstateModule,
  readHiddenTodoTasks,
  readHiddenWorldstateModules,
  reconcileHiddenVisibility,
  unhideTodoTask,
  unhideTodoTasksForModules,
  unhideWorldstateModule,
} from '../public/js/hide-sync.js';

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
  };
}

function unavailableStorage() {
  return {
    getItem: () => {
      throw new Error('storage unavailable');
    },
    setItem: () => {
      throw new Error('storage unavailable');
    },
  };
}

test('hiding Clan Weekly Initiative in todo also hides its worldstate module', () => {
  const storage = memoryStorage();
  hideTodoTask('clan-weekly', storage);
  assert.deepEqual([...readHiddenTodoTasks(storage)], ['clan-weekly']);
  assert.deepEqual([...readHiddenWorldstateModules(storage)], ['clanWeekly']);
});

test('hiding a worldstate module also hides its mapped todo tasks', () => {
  const storage = memoryStorage();
  hideWorldstateModule('clanWeekly', storage);
  assert.deepEqual([...readHiddenTodoTasks(storage)], ['clan-weekly']);
  assert.deepEqual([...readHiddenWorldstateModules(storage)], ['clanWeekly']);

  unhideWorldstateModule('clanWeekly', storage);
  assert.deepEqual([...readHiddenTodoTasks(storage)], []);
  assert.deepEqual([...readHiddenWorldstateModules(storage)], []);
});

test('unhiding from todo restores both the task and its worldstate module', () => {
  const storage = memoryStorage();
  hideTodoTask('clan-weekly', storage);
  unhideTodoTask('clan-weekly', storage);
  assert.deepEqual([...readHiddenTodoTasks(storage)], []);
  assert.deepEqual([...readHiddenWorldstateModules(storage)], []);
});

test('a shared module hides only after every task mapped to it is hidden', () => {
  const storage = memoryStorage();
  hideTodoTask('nightwave:daily', storage);
  assert.deepEqual([...readHiddenTodoTasks(storage)], ['nightwave:daily']);
  assert.deepEqual([...readHiddenWorldstateModules(storage)], []);

  hideTodoTask('nightwave:weekly', storage);
  assert.deepEqual(new Set(readHiddenTodoTasks(storage)), new Set(['nightwave:daily', 'nightwave:weekly']));
  assert.deepEqual([...readHiddenWorldstateModules(storage)], ['nightwave']);

  unhideTodoTask('nightwave:daily', storage);
  assert.deepEqual([...readHiddenTodoTasks(storage)], ['nightwave:weekly']);
  assert.deepEqual([...readHiddenWorldstateModules(storage)], []);

  unhideTodoTask('nightwave:weekly', storage);
  assert.deepEqual([...readHiddenTodoTasks(storage)], []);
  assert.deepEqual([...readHiddenWorldstateModules(storage)], []);
});

test('todo tasks without a worldstate module remain individually hidden', () => {
  const storage = memoryStorage();
  hideTodoTask('standing:ostron', storage);
  assert.deepEqual([...readHiddenTodoTasks(storage)], ['standing:ostron']);
  assert.deepEqual([...readHiddenWorldstateModules(storage)], []);
});

test('legacy independent hidden state reconciles in both directions without clearing it', () => {
  const todoOnly = memoryStorage({ [TODO_HIDDEN_TASKS_KEY]: JSON.stringify(['clan-weekly']) });
  assert.equal(reconcileHiddenVisibility(todoOnly).changed, true);
  assert.deepEqual([...readHiddenWorldstateModules(todoOnly)], ['clanWeekly']);
  assert.equal(reconcileHiddenVisibility(todoOnly).changed, false);

  const moduleOnly = memoryStorage({ [WORLDSTATE_HIDDEN_MODULES_KEY]: JSON.stringify(['clanWeekly']) });
  assert.equal(reconcileHiddenVisibility(moduleOnly).changed, true);
  assert.deepEqual([...readHiddenTodoTasks(moduleOnly)], ['clan-weekly']);
  assert.deepEqual([...readHiddenWorldstateModules(moduleOnly)], ['clanWeekly']);

  const unrelated = memoryStorage({ [WORLDSTATE_HIDDEN_MODULES_KEY]: JSON.stringify(['alerts']) });
  assert.equal(reconcileHiddenVisibility(unrelated).changed, false);
  assert.deepEqual([...readHiddenWorldstateModules(unrelated)], ['alerts']);

  const partialModule = memoryStorage({
    [TODO_HIDDEN_TASKS_KEY]: JSON.stringify(['nightwave:daily']),
  });
  assert.equal(reconcileHiddenVisibility(partialModule).changed, false);
  assert.deepEqual([...readHiddenTodoTasks(partialModule)], ['nightwave:daily']);
  assert.deepEqual([...readHiddenWorldstateModules(partialModule)], []);
});

test('restoring all modules releases mapped hidden todo tasks', () => {
  const storage = memoryStorage();
  hideWorldstateModule('clanWeekly', storage);
  hideWorldstateModule('sortie', storage);
  unhideTodoTasksForModules(['clanWeekly', 'sortie'], storage);
  assert.deepEqual([...readHiddenTodoTasks(storage)], []);
});

test('hide and unhide return the resulting hidden sets', () => {
  const storage = memoryStorage();
  const hidden = hideTodoTask('clan-weekly', storage);
  assert.deepEqual([...hidden.tasks], ['clan-weekly']);
  assert.deepEqual([...hidden.modules], ['clanWeekly']);

  const partiallyHidden = hideTodoTask('nightwave:daily', storage);
  assert.deepEqual([...partiallyHidden.tasks], ['clan-weekly', 'nightwave:daily']);
  assert.deepEqual([...partiallyHidden.modules], ['clanWeekly']);

  const restored = unhideTodoTask('clan-weekly', storage);
  assert.deepEqual([...restored.tasks], ['nightwave:daily']);
  assert.deepEqual([...restored.modules], []);
});

test('hiding still returns the task when storage is unavailable', () => {
  const storage = unavailableStorage();
  const hidden = hideTodoTask('standing:ostron', storage);
  assert.deepEqual([...hidden.tasks], ['standing:ostron']);

  const unhidden = unhideTodoTask('standing:ostron', storage);
  assert.deepEqual([...unhidden.tasks], []);
});

test('a blocked localStorage getter still allows hiding and restoring in memory', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get: () => {
      throw new Error('storage blocked');
    },
  });
  try {
    const hidden = hideTodoTask('standing:ostron');
    assert.deepEqual([...hidden.tasks], ['standing:ostron']);

    const unhidden = unhideTodoTask('standing:ostron');
    assert.deepEqual([...unhidden.tasks], []);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});
