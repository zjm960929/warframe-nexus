import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (relativePath) => readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8');

const todo = read('public/js/pages/todo.js');
const css = read('public/assets/css/styles.css');

test('the expanded hidden-todo list fills its grid column instead of collapsing', () => {
  assert.match(todo, /id: 'todo-hidden-list',\s*class: 'todo-hidden__list'/);
  const rule = css.match(/\.todo-hidden__list\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /\bjustify-self:\s*stretch/);
  assert.match(rule, /\bwidth:\s*100%/);
  assert.match(rule, /\bmin-width:\s*0/);
});

test('unhiding focuses the restored task state and falls back to the hidden-list toggle', () => {
  assert.match(todo, /const restored = tasks\.find\(\(task\) => task\.id === id\);/);
  assert.match(
    todo,
    /const action = restored && completedTasks\.has\(taskOccurrenceKey\(restored\)\) \? 'undo' : 'done';/,
  );
  assert.match(todo, /if \(!focusTodoAction\(action, id, true\)\) focusTodoAction\('toggle-hidden'\);/);
});
