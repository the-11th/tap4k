// A physical key and an exact modifier set identify a shortcut. Scope belongs
// to the action, so a different screen can safely reuse the same binding.
export const lanes = ['lane1', 'lane2', 'lane3', 'lane4'];
const groups = [
  ['4K lanes', 'edit play calibration', lanes.map((id, i) => [id, 'Lane ' + (i + 1), 'Key' + 'DFJK'[i]])],
  [
    'Gameplay',
    'play',
    [
      ['startPlay', 'Start difficulty', 'Enter'],
      ['playPause', 'Skip intro or play / pause', 'Space'],
      ['pause', 'Pause / resume', 'Escape', 'play paused'],
      ['restart', 'Quick restart', 'Tab'],
      ['retry', 'Retry', 'KeyR', 'play paused'],
      ['pauseUp', 'Previous pause option', 'ArrowUp', 'paused'],
      ['pauseDown', 'Next pause option', 'ArrowDown', 'paused'],
    ],
  ],
  [
    'Playback',
    'edit',
    [
      ['play', 'Play / pause', 'Space'],
      ['record', 'Start / stop recording', 'KeyR'],
      ['back', 'Back half a beat', 'ArrowLeft'],
      ['backAlt', 'Back half a beat · alternate', 'ArrowDown'],
      ['forward', 'Forward half a beat', 'ArrowRight'],
      ['forwardAlt', 'Forward half a beat · alternate', 'ArrowUp'],
      ['backBar', 'Back four beats', 'Shift+ArrowLeft'],
      ['backBarAlt', 'Back four beats · alternate', 'Shift+ArrowDown'],
      ['forwardBar', 'Forward four beats', 'Shift+ArrowRight'],
      ['forwardBarAlt', 'Forward four beats · alternate', 'Shift+ArrowUp'],
      ['waveBack', 'Waveform · back one beat', 'ArrowLeft', 'wave'],
      ['waveForward', 'Waveform · forward one beat', 'ArrowRight', 'wave'],
      ['loopA', 'Set loop start', 'BracketLeft'],
      ['loopB', 'Set loop end', 'BracketRight'],
      ['loopToggle', 'Toggle loop or loop selection', 'KeyL'],
      ['addBookmark', 'Bookmark playhead', 'KeyM'],
      ['prev', 'Previous bookmark', 'Comma'],
      ['next', 'Next bookmark', 'Period'],
    ],
  ],
  [
    'Note editing',
    'edit',
    [
      ['select', 'Select and move', 'KeyV'],
      ['draw', 'Draw notes', 'KeyB'],
      ['erase', 'Erase notes', 'KeyE'],
      ['remove', 'Delete selection', 'Backspace'],
      ['removeAlt', 'Delete selection · alternate', 'Delete'],
      ['undo', 'Undo', 'Meta+KeyZ'],
      ['redo', 'Redo', 'Shift+Meta+KeyZ'],
      ['copyPattern', 'Copy pattern', 'Meta+KeyC'],
      ['pastePattern', 'Paste at playhead', 'Meta+KeyV'],
      ['pasteMirror', 'Paste mirrored', 'Shift+Meta+KeyV'],
      ['mirrorPattern', 'Mirror selection', 'KeyH'],
      ['lockTiming', 'Lock or unlock timing', 'KeyT'],
      ['saveBeatmap', 'Cancel action or save & return', 'Escape'],
    ],
  ],
  [
    'Timing',
    'edit',
    [
      ['alignSection', 'Align selection to next click', 'KeyA'],
      ['snap', 'Snap selection to grid', 'Enter'],
      ['snapAll', 'Snap all unlocked notes', 'Shift+Meta+Enter'],
      ...[1, 2, 3, 4, 5].map((i) => [
        'line' + i,
        i === 5 ? 'Move to next beat' : 'Move to beat line ' + i,
        'Digit' + i,
      ]),
      ['prevGroup', 'Previous suggested group', 'ArrowLeft', 'suggest'],
      ['nextGroup', 'Next suggested group', 'ArrowRight', 'suggest'],
    ],
  ],
  [
    'Song select',
    'library',
    [
      ['songPrev', 'Previous song', 'ArrowUp'],
      ['songNext', 'Next song', 'ArrowDown'],
      ['songOpen', 'Open selection', 'Enter'],
      ['dockPlayAlt', 'Switch to Play', 'KeyP'],
      ['dockEditAlt', 'Switch to Edit', 'KeyE'],
      ['dockPlay', 'Switch to Play · alternate', 'Meta+Digit1'],
      ['dockEdit', 'Switch to Edit · alternate', 'Meta+Digit2'],
    ],
  ],
  [
    'Navigation',
    'edit play library',
    [
      ['settings', 'Settings', 'Meta+Comma'],
      ['importBtn', 'Import', 'Meta+KeyO'],
      ['exportBtn', 'Export beatmap', 'Meta+KeyS'],
      ['dockSongs', 'Song select', 'Meta+Digit0'],
      ['fullscreen', 'Toggle fullscreen', 'Control+Meta+KeyF'],
    ],
  ],
  [
    'Calibration',
    'calibration',
    [
      ['calTap', 'Tap along with the lane keys', 'Space'],
      ['calMinus', 'Decrease offset by 1 ms', 'ArrowLeft'],
      ['calPlus', 'Increase offset by 1 ms', 'ArrowRight'],
      ['calLess', 'Decrease offset by 5 ms', 'Shift+ArrowLeft'],
      ['calMore', 'Increase offset by 5 ms', 'Shift+ArrowRight'],
    ],
  ],
  [
    'Cover art',
    'crop',
    ['Left', 'Right', 'Up', 'Down'].flatMap((side) => [
      ['crop' + side, 'Pan ' + side.toLowerCase(), 'Arrow' + side],
      ['cropFast' + side, 'Pan ' + side.toLowerCase() + ' faster', 'Shift+Arrow' + side],
    ]),
  ],
  [
    'Number pad',
    'edit',
    [
      ...[1, 2, 3, 4, 5].map((i) => [
        'line' + i + 'Alt',
        i === 5 ? 'Next beat · keypad' : 'Beat line ' + i + ' · keypad',
        'Numpad' + i,
      ]),
      ['snapAlt', 'Snap selection · keypad', 'NumpadEnter'],
      ['snapAllAlt', 'Snap all unlocked notes · keypad', 'Shift+Meta+NumpadEnter'],
      ['songOpenAlt', 'Open selection · keypad', 'NumpadEnter', 'library'],
    ],
  ],
  [
    'Alternate shortcuts',
    'edit',
    [
      ['undoAlt', 'Undo · alternate', 'Control+KeyZ'],
      ['redoAlt', 'Redo · alternate', 'Control+Shift+KeyZ'],
      ['copyPatternAlt', 'Copy pattern · alternate', 'Control+KeyC'],
      ['pastePatternAlt', 'Paste pattern · alternate', 'Control+KeyV'],
      ['pasteMirrorAlt', 'Paste mirrored · alternate', 'Control+Shift+KeyV'],
    ],
  ],
  [
    'Mouse modifiers',
    'pointer',
    [
      ['range', 'Select a range · drag', 'Shift'],
      ['multi', 'Add or remove notes · click', 'Meta'],
      ['multiAlt', 'Add or remove notes · alternate click', 'Control'],
      ['fast', 'Scrub faster · scroll', 'Shift', 'scroll'],
    ],
  ],
];
export const actions = groups.flatMap(([group, scope, rows]) =>
  rows.map(([id, label, key, contexts = scope]) => ({
    id,
    label,
    key,
    group,
    contexts: contexts.split(' '),
    modifier: scope === 'pointer',
  }))
);
const byId = new Map(actions.map((a) => [a.id, a]));
export const defaults = Object.fromEntries(actions.map((a) => [a.id, a.key]));
const modifiers = ['Control', 'Alt', 'Shift', 'Meta'];
const names = {
  Meta: '⌘',
  Shift: '⇧',
  Control: '⌃',
  Alt: '⌥',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Backspace: '⌫',
  Delete: '⌦',
  Escape: 'Esc',
  Enter: 'Return',
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Minus: '-',
  Equal: '=',
  Backquote: '\x60',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num −',
  NumpadMultiply: 'Num ×',
  NumpadDivide: 'Num ÷',
  NumpadDecimal: 'Num .',
  NumpadEnter: 'Num ↵',
  NumpadEqual: 'Num =',
  IntlBackslash: 'Intl \\',
  IntlYen: '¥',
  IntlRo: 'Ro',
};
export const keyName = (binding) =>
  binding
    .split('+')
    .map((key) => names[key] ?? key.replace(/^(Key|Digit)/, '').replace('Numpad', 'Num '))
    .join('');
export function chord(e) {
  const code = e.code || (e.key === ' ' ? 'Space' : e.key);
  return (
    (e.ctrlKey ? 'Control+' : '') +
    (e.altKey ? 'Alt+' : '') +
    (e.shiftKey ? 'Shift+' : '') +
    (e.metaKey ? 'Meta+' : '') +
    code
  );
}
export function modifierDown(e, key) {
  return e[{ Meta: 'metaKey', Control: 'ctrlKey', Shift: 'shiftKey', Alt: 'altKey' }[key]];
}
const reserved = new Set([
  'Meta+KeyQ',
  'Meta+KeyW',
  'Meta+KeyX',
  'Meta+KeyA',
  'Meta+KeyH',
  'Meta+KeyM',
  'Meta+Space',
  'Meta+Tab',
  'Alt+Meta+Escape',
  'Control+Space',
  'Control+ArrowUp',
  'Control+ArrowDown',
  'Control+ArrowLeft',
  'Control+ArrowRight',
  'Shift+Meta+Digit3',
  'Shift+Meta+Digit4',
  'Shift+Meta+Digit5',
]);
function invalid(action, key) {
  if (typeof key !== 'string') return 'Invalid shortcut.';
  if (action.modifier) return modifiers.includes(key) ? '' : 'Press Shift, Command, Option or Control.';
  const parts = key.split('+'),
    code = parts.pop();
  if (
    modifiers.includes(code) ||
    !(
      Object.hasOwn(names, code) ||
      /^(Key[A-Z]|Digit\d|Numpad\d|Space|Tab|Home|End|F[1-9]|F1\d|F2[0-4]|IntlBackslash|IntlYen|IntlRo)$/.test(
        code
      )
    ) ||
    parts.join('+') !== modifiers.filter((k) => parts.includes(k)).join('+')
  )
    return 'Choose a different key.';
  if (reserved.has(key)) return 'That shortcut is reserved by macOS.';
  if (lanes.includes(action.id) && parts.length) return 'Choose a single key for a lane.';
  return '';
}
// Waveform and suggestion navigation override the seek arrows in those views only.
function overlaps(a, b) {
  if (a.contexts.some((s) => b.contexts.includes(s))) return true;
  const special = (x) => ['wave', 'suggest'].includes(x.contexts[0]);
  if (special(a)) return b.contexts.includes('edit') && !/^(back|forward)/.test(b.id);
  if (special(b)) return overlaps(b, a);
  return false;
}
function conflict(map, action) {
  return actions.find(
    (other) => other !== action && map[other.id] === map[action.id] && overlaps(action, other)
  );
}
export function propose(map, id, key) {
  const action = byId.get(id),
    error = invalid(action, key);
  if (error) return { error };
  const next = { ...map, [id]: key },
    other = conflict(next, action);
  if (!other) return { next };
  next[other.id] = map[id];
  if (invalid(other, map[id]) || conflict(next, action) || conflict(next, other))
    return { error: 'Already used by ' + other.label + '. Choose another key.' };
  return { next, swap: other.label };
}
export function loadBindings(saved) {
  const map = { ...defaults };
  if (!saved || typeof saved !== 'object') return map;
  for (const a of actions)
    if (Object.hasOwn(saved, a.id) && !invalid(a, saved[a.id])) map[a.id] = saved[a.id];
  // A pre-existing library shortcut on P or E takes priority over the new default.
  for (const id of ['dockPlayAlt', 'dockEditAlt']) {
    const action = byId.get(id);
    if (Object.hasOwn(saved, id) || !conflict(map, action)) continue;
    for (const prefix of [
      'Shift',
      'Alt',
      'Control',
      'Meta',
      'Shift+Meta',
      'Control+Shift',
      'Control+Alt',
      'Alt+Shift',
      'Alt+Meta',
    ]) {
      map[id] = prefix + '+' + action.key;
      if (!invalid(action, map[id]) && !conflict(map, action)) break;
    }
  }
  return actions.some((a) => conflict(map, a)) ? { ...defaults } : map;
}
export function indexBindings(map) {
  const table = {};
  for (const action of actions)
    for (const context of action.contexts) (table[context] ??= new Map()).set(map[action.id], action.id);
  return table;
}
export function keybindList() {
  return (
    '<div class="bind-tools"><input type="search" class="dialogbodyinput" id="findBind" placeholder="Find a shortcut" aria-label="Find a shortcut">' +
    '<button class="btn" id="resetKeys">Reset to defaults</button></div>' +
    '<div class="bind-feedback"><span id="bindStatus" role="status"></span><button hidden id="swapKeys">Swap keys</button>' +
    '<button hidden id="useEsc">Use Esc</button><button hidden id="cancelBind">Cancel</button></div>' +
    '<div class="keybind-list">' +
    groups
      .map(
        ([group]) =>
          '<section><h3>' +
          group +
          '</h3>' +
          actions
            .filter((a) => a.group === group)
            .map((a) => '<div><span>' + a.label + '</span><button data-bind="' + a.id + '"></button></div>')
            .join('') +
          '</section>'
      )
      .join('') +
    '<small>Scroll to scrub. Double-click a note for properties. Drag a held note by its ends to resize it.</small></div>'
  );
}
export function mountKeybinds(dialog, getMap, save, onCapture) {
  const $ = (id) => dialog.querySelector('#' + id),
    list = dialog.querySelector('.keybind-list');
  const status = $('bindStatus'),
    swap = $('swapKeys'),
    cancel = $('cancelBind'),
    escape = $('useEsc'),
    search = $('findBind');
  let active = null,
    pending = null;
  function update(message = 'Click a key to change it.') {
    status.textContent = message;
    swap.hidden = !pending;
    cancel.hidden = !active;
    escape.hidden = !active || active.modifier;
    for (const a of actions) {
      const button = list.querySelector('[data-bind="' + a.id + '"]'),
        value = getMap()[a.id];
      button.textContent = active === a ? 'Press a key' : keyName(value);
      button.setAttribute('aria-label', a.label + ' · ' + button.textContent);
      button.setAttribute('aria-pressed', active === a);
      button.classList.toggle('custom', value !== a.key);
    }
  }
  function stop(message) {
    active = null;
    pending = null;
    onCapture(false);
    update(message);
  }
  function commit(next, message) {
    stop(save(next) ? message : 'Could not save shortcuts. Check local storage.');
  }
  function choose(value) {
    pending = null;
    const proposal = propose(getMap(), active.id, value);
    if (proposal.error) return update(proposal.error);
    if (proposal.swap) {
      pending = proposal.next;
      return update(keyName(value) + ' is used by ' + proposal.swap + '.');
    }
    commit(proposal.next, active.label + ' · ' + keyName(value));
  }
  list.onclick = (e) => {
    const button = e.target.closest('[data-bind]');
    if (!button) return;
    const action = byId.get(button.dataset.bind);
    if (active === action) return stop();
    active = action;
    pending = null;
    onCapture(true);
    update(
      active.modifier ? 'Press Shift, Command, Option or Control.' : 'Press a key or shortcut. Esc cancels.'
    );
  };
  search.onfocus = () => stop();
  search.oninput = () => {
    const term = search.value.trim().toLowerCase();
    for (const section of list.querySelectorAll('section')) {
      for (const row of section.querySelectorAll('div'))
        row.hidden = !(section.firstChild.textContent + ' ' + row.textContent).toLowerCase().includes(term);
      section.hidden = !section.querySelector('div:not([hidden])');
    }
    list.querySelector('small').hidden = !!term;
    list.scrollTop = 0;
    status.textContent = list.querySelector('section:not([hidden])')
      ? 'Click a key to change it.'
      : 'No matching shortcuts.';
  };
  swap.onclick = () => commit(pending, 'Keys swapped.');
  cancel.onclick = () => stop();
  escape.onclick = () => choose('Escape');
  $('resetKeys').onclick = () => {
    search.value = '';
    search.oninput();
    commit({ ...defaults }, 'Default keybinds restored.');
  };
  function capture(e) {
    if (!active || !dialog.open || !list.isConnected) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat || e.isComposing) return;
    const modifier = modifiers.find((m) => e.key === m || e.code?.startsWith(m));
    if (chord(e) === 'Escape') return stop();
    if (active.modifier) return choose(modifier);
    if (!modifier) choose(chord(e));
  }
  update();
  window.addEventListener('keydown', capture, true);
  const blur = () => {
    if (active) stop();
  };
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', capture, true);
    window.removeEventListener('blur', blur);
    if (active) onCapture(false);
  };
}
