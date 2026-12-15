import test from 'node:test';
import assert from 'node:assert/strict';
import { actions, defaults, loadBindings, indexBindings, propose, chord, keyName } from '../dist/keybinds.js';

test('each shortcut has a valid, individually configurable default', () => {
  const table = indexBindings(defaults);
  assert.equal(actions.length, Object.keys(defaults).length);
  for (const action of actions) {
    for (const scope of action.contexts) assert.equal(table[scope].get(action.key), action.id);
    const key = action.modifier ? 'Alt' : 'KeyU';
    const { next } = propose(defaults, action.id, key);
    assert.equal(next[action.id], key);
    assert.deepEqual(loadBindings({ [action.id]: key }), next);
  }
});
test('conflicting shortcuts offer a safe swap and disjoint screens reuse keys', () => {
  const { swap, next } = propose(defaults, 'lane1', 'KeyF');
  assert.equal(swap, 'Lane 2');
  assert.deepEqual([next.lane1, next.lane2], ['KeyF', 'KeyD']);
  assert.deepEqual(loadBindings({ lane1: 'KeyF', lane2: 'KeyD' }), next);
  assert.equal(propose(defaults, 'lane1', 'KeyR').next, undefined);
  assert.ok(propose(defaults, 'retry', 'KeyA').next);
  assert.ok(propose(defaults, 'copyPattern', 'KeyF').error);
  assert.equal(defaults.lane1, 'KeyD');
});
test('modifier sets are exact and key labels follow the physical binding', () => {
  const key = chord({ code: 'KeyP', metaKey: true, shiftKey: true });
  assert.equal(keyName(key), '⇧⌘P');
  const { next } = propose(defaults, 'snapAll', key);
  const table = indexBindings(next);
  assert.equal(table.edit.get(key), 'snapAll');
  assert.ok(!table.edit.has('Meta+KeyP'));
  assert.ok(!table.edit.has(defaults.snapAll));
  assert.equal(chord({ key: 'ArrowRight' }), 'ArrowRight');
  assert.equal(keyName('BracketLeft'), '[');
});
test('corrupt or unsafe preferences cannot disable controls', () => {
  for (const key of ['Meta+KeyQ', 'Meta+KeyW', 'Shift+KeyQ', 'Meta', 'KeyJ', '', false, '<img>', null])
    assert.deepEqual(loadBindings({ lane1: key }), defaults);
  assert.deepEqual(loadBindings({ unknown: 'KeyP' }), defaults);
  assert.ok(propose(defaults, 'saveBeatmap', 'Meta+KeyQ').error);
  assert.ok(propose(defaults, 'fast', 'KeyP').error);
  assert.equal(propose(defaults, 'multi', 'Shift').swap, 'Select a range · drag');
});

test('keypad and top-row beat lines have independent shortcuts', () => {
  for (let i = 1; i <= 5; i++) {
    const { next } = propose(defaults, 'line' + i + 'Alt', 'KeyP');
    const { edit } = indexBindings(next);
    assert.equal(edit.get('Digit' + i), 'line' + i);
    assert.equal(edit.get('KeyP'), 'line' + i + 'Alt');
    assert.ok(!edit.has('Numpad' + i));
  }
});

test('library Play and Edit shortcuts preserve editor controls and existing assignments', () => {
  const table = indexBindings(defaults);
  assert.equal(table.library.get('KeyE'), 'dockEditAlt');
  assert.equal(table.library.get('KeyP'), 'dockPlayAlt');
  assert.equal(table.edit.get('KeyE'), 'erase');
  assert.ok(!table.play.has('KeyP'));
  assert.equal(table.library.get('Meta+Digit1'), 'dockPlay');
  assert.equal(table.library.get('Meta+Digit2'), 'dockEdit');
  const old = loadBindings({ songOpen: 'KeyE', settings: 'KeyP', lane1: 'KeyS' });
  assert.equal(old.songOpen, 'KeyE');
  assert.equal(old.settings, 'KeyP');
  assert.equal(old.lane1, 'KeyS');
  assert.equal(old.dockEditAlt, 'Shift+KeyE');
  assert.equal(old.dockPlayAlt, 'Shift+KeyP');
});
