import { MODULE_TODO_TASKS, TODO_TASK_MODULES } from './completion-sync.js';

export const TODO_HIDDEN_TASKS_KEY = 'wf-nexus-todo-hidden';
export const WORLDSTATE_HIDDEN_MODULES_KEY = 'wf-nexus-worldstate-hidden';

function defaultStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function readIds(storage, key) {
  if (!storage) return new Set();
  try {
    const parsed = JSON.parse(storage.getItem(key) || '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeIds(storage, key, ids) {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify([...ids]));
  } catch {
    // Hiding still works for the current page when storage is unavailable.
  }
}

export function readHiddenTodoTasks(storage = defaultStorage()) {
  return readIds(storage, TODO_HIDDEN_TASKS_KEY);
}

export function saveHiddenTodoTasks(tasks, storage = defaultStorage()) {
  writeIds(storage, TODO_HIDDEN_TASKS_KEY, tasks);
}

export function readHiddenWorldstateModules(storage = defaultStorage()) {
  return readIds(storage, WORLDSTATE_HIDDEN_MODULES_KEY);
}

export function saveHiddenWorldstateModules(modules, storage = defaultStorage()) {
  writeIds(storage, WORLDSTATE_HIDDEN_MODULES_KEY, modules);
}

function hideMappedTasks(tasks, moduleKey) {
  for (const taskId of MODULE_TODO_TASKS[moduleKey] || []) tasks.add(taskId);
}

function showMappedTasks(tasks, moduleKey) {
  for (const taskId of MODULE_TODO_TASKS[moduleKey] || []) tasks.delete(taskId);
}

/** Hide a todo task; a shared worldstate module hides once all its tasks are hidden. */
export function hideTodoTask(taskId, storage = defaultStorage()) {
  const tasks = readHiddenTodoTasks(storage);
  const modules = readHiddenWorldstateModules(storage);
  tasks.add(taskId);
  const moduleKey = TODO_TASK_MODULES[taskId];
  if (moduleKey) {
    const mappedTasks = MODULE_TODO_TASKS[moduleKey] || [];
    if (mappedTasks.length && mappedTasks.every((id) => tasks.has(id))) modules.add(moduleKey);
  }
  saveHiddenTodoTasks(tasks, storage);
  saveHiddenWorldstateModules(modules, storage);
  return { tasks, modules };
}

/** Restore a todo and reveal its module, leaving other individually hidden tasks hidden. */
export function unhideTodoTask(taskId, storage = defaultStorage()) {
  const tasks = readHiddenTodoTasks(storage);
  const modules = readHiddenWorldstateModules(storage);
  tasks.delete(taskId);
  const moduleKey = TODO_TASK_MODULES[taskId];
  if (moduleKey) modules.delete(moduleKey);
  saveHiddenTodoTasks(tasks, storage);
  saveHiddenWorldstateModules(modules, storage);
  return { tasks, modules };
}

/** Hide a worldstate module and all of its mapped todo tasks. */
export function hideWorldstateModule(moduleKey, storage = defaultStorage()) {
  const tasks = readHiddenTodoTasks(storage);
  const modules = readHiddenWorldstateModules(storage);
  modules.add(moduleKey);
  hideMappedTasks(tasks, moduleKey);
  saveHiddenTodoTasks(tasks, storage);
  saveHiddenWorldstateModules(modules, storage);
}

/** Restore a worldstate module and all of its mapped todo tasks. */
export function unhideWorldstateModule(moduleKey, storage = defaultStorage()) {
  const tasks = readHiddenTodoTasks(storage);
  const modules = readHiddenWorldstateModules(storage);
  modules.delete(moduleKey);
  showMappedTasks(tasks, moduleKey);
  saveHiddenTodoTasks(tasks, storage);
  saveHiddenWorldstateModules(modules, storage);
}

export function unhideTodoTasksForModules(moduleKeys, storage = defaultStorage()) {
  const tasks = readHiddenTodoTasks(storage);
  for (const moduleKey of moduleKeys) showMappedTasks(tasks, moduleKey);
  saveHiddenTodoTasks(tasks, storage);
}

/**
 * Reconcile legacy independent hidden state: hiding all mapped tasks covers
 * their module, and a hidden module covers all mapped tasks. A partial todo
 * hide stays todo-only.
 */
export function reconcileHiddenVisibility(storage = defaultStorage()) {
  const tasks = readHiddenTodoTasks(storage);
  const modules = readHiddenWorldstateModules(storage);
  let changed = false;
  for (const taskId of [...tasks]) {
    const moduleKey = TODO_TASK_MODULES[taskId];
    const mappedTasks = MODULE_TODO_TASKS[moduleKey] || [];
    if (mappedTasks.length
      && mappedTasks.every((id) => tasks.has(id))
      && !modules.has(moduleKey)) {
      modules.add(moduleKey);
      changed = true;
    }
  }
  for (const moduleKey of [...modules]) {
    for (const taskId of MODULE_TODO_TASKS[moduleKey] || []) {
      if (!tasks.has(taskId)) {
        tasks.add(taskId);
        changed = true;
      }
    }
  }
  if (changed) {
    saveHiddenTodoTasks(tasks, storage);
    saveHiddenWorldstateModules(modules, storage);
  }
  return { tasks, modules, changed };
}
