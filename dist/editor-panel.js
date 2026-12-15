import { fmt, section } from './core.js';
import { changedNotes, checkpoint, patternEdit } from './editing.js';
import { chartIndex } from './chart-index.js';
import { icons } from './icons.js';

export function installEditorPanel({
  s,
  history,
  modal,
  dialog,
  grid,
  msg,
  now,
  seek,
  pause,
  start,
  snapshot,
  commit,
  clearSection,
  schedule,
  save,
  redraw,
  available,
}) {
  const $ = (key) => document.getElementById(key);
  let clipboard = [],
    marks = {},
    reference = null,
    comparedIndex,
    renderedBookmarks,
    lastProject;
  const selected = () =>
    s.p.notes.filter((n) => (s.sectionIds.size ? s.sectionIds.has(n.id) : s.selected === n.id));
  function reset() {
    s.loop = null;
    s.loopMarks = marks = {};
    s.comparison = reference = comparedIndex = null;
    lastProject = s.p;
    renderedBookmarks = null;
  }
  function update() {
    if (lastProject !== s.p) reset();
    if (s.mode !== 'edit') return;
    for (const key of ['loopA', 'loopB', 'loopToggle', 'loopClear'])
      $(key).disabled = !!s.running && s.running !== 'play';
    const count = s.sectionIds.size || Number(!!s.selected);
    const locked = count > 0 && selected().every((n) => n.locked);
    for (const key of ['copyPattern', 'mirrorPattern', 'lockTiming']) $(key).disabled = !!s.running || !count;
    for (const key of ['pastePattern', 'pasteMirror']) $(key).disabled = !!s.running || !clipboard.length;
    $('lockTiming').setAttribute('aria-pressed', String(locked));
    $('lockTiming').querySelector('span').textContent = locked ? 'Unlock timing' : 'Lock timing';
    $('loopToggle').setAttribute('aria-pressed', String(!!s.loop));
    $('loopClear').hidden = marks.a == null && marks.b == null;
    $('loopSelection').disabled =
      $('loopToggle').disabled || !s.sectionRange || s.sectionRange[1] - s.sectionRange[0] < 100;
    for (const side of ['a', 'b']) {
      const el = $('loop' + side.toUpperCase()).querySelector('time'),
        value = marks[side];
      el.textContent = value == null ? (side === 'a' ? 'Set start' : 'Set end') : fmt(value, true);
      if (value != null) el.dateTime = 'PT' + value / 1000 + 'S';
      else el.removeAttribute('datetime');
    }
    $('compare').disabled = !reference && !history().length && !s.p.revisions?.length;
    $('compare').setAttribute('aria-pressed', String(!!reference));
    $('compareLabel').hidden = !reference;
    if (reference && comparedIndex !== chartIndex(s.p)) {
      comparedIndex = chartIndex(s.p);
      const notes = changedNotes(reference.notes, s.p.notes);
      const revised = changedNotes(s.p.notes, reference.notes);
      s.comparison = { index: chartIndex({ ...s.p, notes }), revised: new Set(revised.map((n) => n.id)) };
      $('compareLabel').textContent =
        reference.label + ' · ' + notes.length + ' original · ' + revised.length + ' revised';
    }
    if (renderedBookmarks !== s.p.bookmarks || !$('bookmarks').childElementCount) {
      renderedBookmarks = s.p.bookmarks;
      const list = $('bookmarks');
      list.replaceChildren();
      for (const m of renderedBookmarks ?? []) {
        const row = document.createElement('div'),
          jump = document.createElement('button'),
          edit = document.createElement('button');
        jump.innerHTML = '<time></time><span></span>';
        jump.firstChild.textContent = fmt(m.t, true);
        jump.lastChild.textContent = m.name;
        jump.title = m.name;
        jump.onclick = () => go(m.t);
        edit.innerHTML = '<i data-i="pencil"></i>';
        edit.title = 'Edit bookmark';
        edit.setAttribute('aria-label', 'Edit ' + m.name);
        edit.onclick = () => bookmark(m);
        row.append(jump, edit);
        list.append(row);
      }
      icons(list);
    }
  }
  function go(time) {
    seek(time);
    grid.focus();
    update();
  }
  function toggleLock() {
    const notes = selected();
    if (!notes.length) return;
    const before = snapshot(),
      lock = !notes.every((n) => n.locked);
    for (const n of notes) {
      if (lock) n.locked = true;
      else delete n.locked;
    }
    commit(before);
    grid.focus();
    msg(lock ? 'Timing locked for snap, suggestions and review.' : 'Timing unlocked.');
  }
  function pattern(action) {
    const notes = selected();
    if (action === 'copyPattern') {
      clipboard = structuredClone(notes);
      msg('Copied ' + notes.length + (notes.length === 1 ? ' note.' : ' notes.'));
      update();
      grid.focus();
      return;
    }
    const paste = action !== 'mirrorPattern';
    try {
      const result = patternEdit(s.p.notes, paste ? clipboard : notes, s.duration, {
        at: paste ? s.pos : null,
        mirror: action !== 'pastePattern',
      });
      const before = snapshot();
      clearSection();
      s.selected = null;
      s.p.notes = result.notes;
      s.sectionIds = result.ids;
      commit(before);
      grid.focus();
    } catch (error) {
      msg(error.message);
    }
  }
  function setLoop(action) {
    const at = Math.round(now()),
      resume = s.running === 'play';
    pause();
    if (action === 'clear') {
      marks = {};
      s.loop = null;
    } else if (action === 'toggle' && s.loop) s.loop = null;
    else {
      if (action === 'a' || action === 'b') {
        marks = { ...marks, [action]: at };
        if (marks.b - marks.a < 100) {
          delete marks[action === 'a' ? 'b' : 'a'];
          msg('Set the other end at least 100 ms away.');
        }
      } else if (
        action === 'selection' ||
        (marks.a == null && marks.b == null && !$('loopSelection').disabled)
      ) {
        marks = { a: Math.floor(s.sectionRange[0]), b: Math.ceil(s.sectionRange[1]) };
      } else if (marks.a == null && marks.b == null) {
        const p = section(at, s.p.points),
          width = Math.round(p.beat * p.meter);
        marks = {
          a: Math.min(at, Math.max(0, Math.floor(s.duration) - width)),
          b: Math.min(Math.floor(s.duration), at + width),
        };
      }
      marks.b = marks.b == null ? undefined : Math.min(Math.floor(s.duration), marks.b);
      s.loop = marks.b - marks.a >= 100 ? { ...marks } : null;
      if (s.loop) seek(s.loop.a);
      else if (action === 'toggle') msg('Set both ends of the loop first.');
    }
    s.loopMarks = marks;
    update();
    redraw();
    grid.focus();
    if (resume) start('play');
  }
  function bookmark(existing) {
    const t = existing?.t ?? Math.round(now());
    modal(
      existing ? 'Edit bookmark' : 'Add bookmark',
      '<label class="field">Section name<input id="markName" class="dialogbodyinput" maxlength="60" placeholder="Chorus"></label>' +
        '<label class="field">Position (ms)<input id="markTime" class="dialogbodyinput" type="number" min="0" max="' +
        Math.round(s.duration) +
        '" value="' +
        t +
        '"></label>' +
        '<div class="cover-actions">' +
        (existing ? '<button class="btn" id="removeMark">Remove</button>' : '') +
        '<button class="btn bright" id="saveMark">Save bookmark</button></div>'
    );
    const name = $('markName');
    name.value = existing?.name ?? '';
    name.focus();
    name.select();
    function finish(remove) {
      const pos = $('markTime').valueAsNumber;
      if (!remove && (!Number.isInteger(pos) || pos < 0 || pos > Math.round(s.duration)))
        return $('markTime').focus();
      const before = snapshot(),
        list = (s.p.bookmarks ?? []).filter((m) => m !== existing);
      if (!remove) list.push({ t: pos, name: name.value.trim() || 'Section ' + (list.length + 1) });
      s.p.bookmarks = list.sort((a, b) => a.t - b.t);
      commit(before);
      dialog.close();
      grid.focus();
    }
    $('saveMark').onclick = () => finish(false);
    if (existing) $('removeMark').onclick = () => finish(true);
    name.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) finish(false);
    };
  }
  function jump(forward) {
    const list = s.p.bookmarks;
    if (!list?.length) return msg('Press M to bookmark the playhead.');
    const at = now();
    go(
      (forward
        ? (list.find((m) => m.t > at + 0.5) ?? list[0])
        : (list.findLast((m) => m.t < at - 0.5) ?? list.at(-1))
      ).t
    );
  }
  function compare(state, label) {
    reference = state ? { notes: structuredClone(state.notes), label } : null;
    s.comparison = comparedIndex = null;
    update();
    redraw();
    grid.focus();
  }
  function versions() {
    modal(
      'Revision history',
      '<div class="row"><input class="dialogbodyinput" id="revisionName" maxlength="48" placeholder="Checkpoint name" aria-label="Checkpoint name"><button id="checkpoint" class="btn bright">Save checkpoint</button></div>' +
        '<p>Up to 12 recent revisions of notes, timing and bookmarks. Restore can be undone.</p><div id="revisionList"></div>'
    );
    const list = $('revisionList');
    if (!s.p.revisions?.length) list.textContent = 'No revisions yet.';
    for (const item of s.p.revisions ?? []) {
      const row = document.createElement('div');
      row.className = 'revision';
      row.innerHTML =
        '<div><strong></strong><small></small></div><button>Ghost</button><button>Restore</button>';
      row.querySelector('strong').textContent = item.label;
      row.querySelector('small').textContent =
        new Date(item.date).toLocaleString() + ' · ' + item.count + ' notes';
      const [overlay, restore] = row.querySelectorAll('button');
      overlay.onclick = () => {
        dialog.close();
        compare(JSON.parse(item.data), item.label);
      };
      restore.onclick = () => {
        const before = snapshot(),
          restored = JSON.parse(item.data);
        clearSection();
        s.selected = null;
        Object.assign(s.p, restored);
        dialog.close();
        compare(null);
        commit(before, 'Before restore');
        msg('Revision restored.');
      };
      list.append(row);
    }
    $('checkpoint').onclick = async () => {
      $('checkpoint').disabled = true;
      checkpoint(s.p, s.p, $('revisionName').value.trim() || 'Checkpoint');
      schedule();
      try {
        await save();
        if (list.isConnected && dialog.open) versions();
      } catch (e) {
        list.textContent = e.message;
      }
    };
  }
  $('versions').onclick = versions;
  $('compare').onclick = () => {
    if (reference) compare(null);
    else if (history().length) compare(history().at(-1), 'Previous edit');
    else if (s.p.revisions?.length) compare(JSON.parse(s.p.revisions[0].data), s.p.revisions[0].label);
  };
  $('addBookmark').onclick = () => bookmark();
  $('lockTiming').onclick = toggleLock;
  for (const key of ['copyPattern', 'pastePattern', 'mirrorPattern', 'pasteMirror'])
    $(key).onclick = () => pattern(key);
  for (const [key, action] of Object.entries({
    loopToggle: 'toggle',
    loopSelection: 'selection',
    loopA: 'a',
    loopB: 'b',
    loopClear: 'clear',
  }))
    $(key).onclick = () => setLoop(action);
  function shortcut(action) {
    if (!available()) return false;
    if (action === 'prev' || action === 'next') jump(action === 'next');
    else if (
      [
        'copyPattern',
        'pastePattern',
        'pasteMirror',
        'lockTiming',
        'mirrorPattern',
        'addBookmark',
        'loopToggle',
        'loopA',
        'loopB',
      ].includes(action)
    )
      $(action).click();
    else return false;
    return true;
  }
  return { reset, update, shortcut };
}
