import { reviewModes, phraseMap } from './review-music.js';
import { reviewBrief, playability } from './review-quality.js';
import { embeddedLyricCues } from './mp3-cover.js';
import { fmt, id } from './core.js';
import { parseReview, planReview, reviewClip, reviewContext, passageMs } from './beatmap-review.js';

const laneNames = ['D', 'F', 'J', 'K'];
const actions = {
  lane: 'Change lane',
  line: 'Move chord line',
  move: 'Move note',
  start: 'Move held start',
  release: 'Move release',
  add: 'Add note',
  keep: 'Keep note',
};

export function openBeatmapReview({
  modal,
  undoKey,
  bridge,
  project,
  buffer,
  media,
  duration,
  position,
  selection,
  isCurrent,
  apply,
  undoEdit,
  save,
  onClose,
  mixer,
  kit,
}) {
  modal(
    'Beatmap review',
    `<section id="beatmapReview">
    <div id="reviewRequest">
    <div class="switchrow"><label id="reviewBillingLabel">Enable paid OpenAI audio review</label><button type="button" class="switch" id="reviewBilling" role="switch" aria-checked="false" aria-labelledby="reviewBillingLabel"><b></b></button></div>
    <div class="review-controls"><label class="field">Review<select id="reviewMode">
    <option value="full">Full review</option><option value="timing">Timing</option><option value="patterns">Patterns</option><option value="alignment">Alignment</option></select></label>
    <label class="field">Range<select id="reviewRange">
    <option value="cursor" selected>12 seconds</option><option value="whole">Whole beatmap</option></select></label>
    <button class="btn" id="reviewConnect">Connect OpenAI</button></div>
    <p id="reviewGoal"></p>
    <div id="reviewHistory" role="log"></div>
    <label class="field">Additional request (optional)<textarea id="reviewFocus" class="dialogbodyinput" rows="3" maxlength="3000" placeholder="Also check the chorus chords and keep the vocal pickups"></textarea></label>
    <p id="reviewDisclosure"></p>
    <button class="btn" id="undoReviewEdit" hidden>Undo last review edit</button>
    <div id="reviewProgress" hidden role="progressbar" aria-label="Passages reviewed" aria-valuemin="0"><b></b></div>
    </div>
    <div class="review-footer">
    <p id="reviewStatus" role="status"></p>
    <button class="btn bright" id="reviewRun" disabled>Send request</button>
    <button class="btn" id="reviewStop" hidden>Cancel</button>
    <button class="btn bright" id="reviewPreview" hidden disabled>Preview edits</button>
    </div>
    <div id="reviewPreviewPanel" hidden>
    <div id="reviewGhost" hidden><div class="chart-line"><span>Original</span><span>Proposed</span><time></time></div>
      <svg viewBox="0 0 320 116" role="img" aria-label="Original note outlines over proposed positions in D F J K lanes"></svg></div>
    <div id="reviewResults"></div>
    <div class="review-footer"><button class="btn" id="reviewBack">Back</button>
    <button class="btn bright" id="reviewApply" hidden>Apply selected edits</button></div></div></section>`
  );
  const root = document.getElementById('beatmapReview'),
    dialog = root.closest('dialog');
  const el = (id) => root.querySelector('#' + id),
    range = el('reviewRange'),
    focus = el('reviewFocus');
  const length = Math.round(duration),
    groups = [],
    checked = new Set(),
    pass = el('reviewMode');
  const valid = () => root.isConnected && dialog.open && isCurrent();
  let active = null,
    next = null,
    connected = false,
    voices = [],
    closed = false,
    previewing = false,
    readyCount = 0;
  let enabled = false,
    connecting = false;
  const history = [];
  let lyricTimes,
    lastApplied,
    saving = false;
  let previewPlan = null,
    closePending = false;
  if (selection) {
    range.add(new Option('Highlighted section', 'selection'), 0);
    range.value = 'selection';
  }
  function bounds() {
    if (range.value === 'whole') return [0, length];
    if (range.value === 'selection')
      return [
        Math.max(0, Math.min(length - 1, Math.floor(selection[0]))),
        Math.min(length, Math.ceil(selection[1]) + 1),
      ];
    const from = Math.max(0, Math.round(position) >= length ? length - passageMs : Math.round(position));
    return [from, Math.min(length, from + passageMs)];
  }
  function targetBounds(a, b) {
    const [from, to] = bounds();
    const pad = range.value === 'selection' ? 180 : 0;
    return { targetFrom: Math.max(0, from - pad, a - 180), targetTo: Math.min(length, to + pad, b + 180) };
  }
  function reset() {
    previewing = false;
    readyCount = 0;
    audition++;
    stopAudio();
    const [from] = bounds();
    next = from;
    groups.length = 0;
    checked.clear();
    el('reviewStatus').textContent = '';
    render();
  }
  function controls() {
    const [from, to] = bounds(),
      requests = Math.ceil((to - from) / passageMs);
    el('reviewGoal').textContent = reviewModes[pass.value];
    el('reviewDisclosure').textContent =
      fmt(from, true) +
      ' – ' +
      fmt(to, true) +
      ' · ' +
      requests +
      (requests === 1 ? ' passage' : ' passages') +
      '. Sending a request uses your API billing. OpenAI receives the audio (up to one second extra on each side), chart data, song title, recent edits and your instructions.';
    el('reviewBilling').classList.toggle('on', enabled);
    el('reviewBilling').setAttribute('aria-checked', String(enabled));
    const ready = !active && !saving && readyCount > 0;
    el('reviewRequest').hidden = previewing;
    el('reviewPreviewPanel').hidden = !previewing;
    el('reviewRun').hidden = !!active || saving || ready || previewing;
    el('reviewRun').disabled = el('reviewRun').hidden || !enabled || !connected || connecting;
    el('reviewPreview').hidden = el('reviewPreview').disabled = !ready || previewing;
    el('reviewStop').hidden = !active;
    const bar = el('reviewProgress');
    bar.hidden = !active;
    bar.setAttribute('aria-valuemax', requests);
    bar.setAttribute('aria-valuenow', groups.length);
    bar.firstChild.style.width = (100 * groups.length) / Math.max(1, requests) + '%';
    el('undoReviewEdit').hidden = !lastApplied;
    el('undoReviewEdit').disabled = !!active || saving;
    el('reviewConnect').hidden = !enabled;
    el('reviewConnect').disabled = !!active || saving || connecting;
    el('reviewConnect').textContent = connected ? 'Manage API key' : 'Connect OpenAI';
    if (range.value === 'selection')
      el('reviewDisclosure').textContent += ' Selected notes may move up to 180 ms beyond the selection.';
    pass.disabled = range.disabled = focus.disabled = !!active || saving || connecting;
    el('reviewBilling').disabled = saving || !!active || connecting;
  }
  function stopAudio() {
    for (const source of voices) {
      try {
        source.stop();
      } catch {}
    }
    voices = [];
  }
  let audition = 0;
  async function listen(at, notes) {
    const token = ++audition;
    stopAudio();
    const audio = mixer();
    await audio.unlock();
    if (!valid() || token !== audition) return;
    const start = Math.max(0, at - 1200),
      end = Math.min(length, at + 1800);
    const song = audio.ctx.createBufferSource(),
      when = audio.ctx.currentTime + 0.04;
    song.buffer = buffer;
    song.connect(audio.music);
    song.onended = () => song.disconnect();
    song.start(when, start / 1000, (end - start) / 1000);
    voices.push(song);
    const hit = audio.kitBuffer(kit);
    for (const n of notes) {
      if (n.t >= start && n.t < end) voices.push(audio.sample(hit, 0.8, when + (n.t - start) / 1000));
      if (n.end != null && n.end >= start && n.end < end)
        voices.push(audio.sample(hit, 0.35, when + (n.end - start) / 1000));
    }
  }
  function button(title, click) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = title;
    b.onclick = () =>
      Promise.resolve(click()).catch((e) => {
        el('reviewStatus').textContent = e.message;
      });
    return b;
  }
  function selectionPlan() {
    return planReview(
      project.notes,
      groups.flatMap((group) => group.suggestions.filter((c) => checked.has(c)))
    );
  }
  // Draw a magnified excerpt around a proposal without altering the editor.
  function compareChange(c) {
    const panel = el('reviewGhost');
    panel.hidden = !c;
    if (!c) return;
    const at = c.at,
      old = c.old ?? at,
      center = (old + at) / 2;
    const y = (t) => Math.max(-12, Math.min(132, 56 + (center - t) * 0.37));
    const glyph = (n, kind) => {
      const x = n.lane * 80 + 4,
        a = y(n.t),
        b = y(n.end ?? n.t);
      return (
        '<rect class="' +
        kind +
        '" x="' +
        x +
        '" y="' +
        (b - 4) +
        '" width="72" height="' +
        (a - b + 8) +
        '" rx="1"/>'
      );
    };
    const original = [],
      revised = [],
      surrounding = [];
    const ids = new Set(c.members ?? [c.source]);
    for (const n of project.notes) {
      if (n.t > center + 180 || (n.end ?? n.t) < center - 180) continue;
      if (!ids.has(n.id)) {
        surrounding.push(glyph(n, 'context'));
        continue;
      }
      original.push(glyph(n, 'old'));
      revised.push(
        glyph(
          c.action === 'line'
            ? { ...n, t: n.t === old ? at : n.t, end: n.end === old ? at : n.end }
            : c.action === 'release'
              ? { ...n, end: at }
              : c.action === 'lane'
                ? { ...n, lane: c.lane }
                : { ...n, t: at, end: c.end },
          'new'
        )
      );
    }
    if (c.action === 'add') revised.push(glyph({ lane: c.lane, t: at, end: c.end }, 'new'));
    panel.querySelector('time').textContent = fmt(at, true);
    panel.querySelector('svg').innerHTML =
      '<path d="M80 0v116M160 0v116M240 0v116" stroke="#3c3546"/>' +
      '<path d="M0 ' +
      y(at) +
      'h320" stroke="#735571"/>' +
      surrounding.join('') +
      revised.join('') +
      original.join('');
  }
  function applyLabel() {
    if (!previewing) {
      previewPlan = null;
      el('reviewApply').hidden = true;
      compareChange(null);
      return;
    }
    previewPlan = selectionPlan();
    const { accepted, rejected } = previewPlan,
      b = el('reviewApply');
    compareChange(accepted[0]);
    b.hidden = !groups.some((g) => g.suggestions.some((c) => c.action !== 'keep'));
    b.disabled = saving || !!active || !accepted.length;
    b.textContent =
      'Apply ' +
      accepted.length +
      (accepted.length === 1 ? ' edit' : ' edits') +
      (rejected.length ? ' · ' + rejected.length + ' conflicting skipped' : '');
  }
  function render() {
    const results = el('reviewResults');
    results.replaceChildren();
    if (previewing)
      for (const group of groups) {
        const count = group.suggestions.filter((c) => c.action !== 'keep').length;
        if (!count) continue;
        const heading = document.createElement('h3'),
          summary = document.createElement('p');
        heading.textContent = fmt(group.from, true) + ' – ' + fmt(group.to, true);
        // A model can describe proposed edits in the past tense. Only show the
        // editor's verified count and individual musical reasons before Apply.
        summary.textContent =
          count +
          (count === 1 ? ' proposed edit' : ' proposed edits') +
          (group.discarded
            ? ' · ' + group.discarded + ' unverified or conflicting suggestions omitted.'
            : '');
        results.append(heading, summary);
        for (const c of group.suggestions) {
          const row = document.createElement('div'),
            label = document.createElement('label'),
            reason = document.createElement('p');
          row.className = 'review-change';
          if (c.action !== 'keep') {
            const toggle = document.createElement('input');
            toggle.type = 'checkbox';
            toggle.checked = checked.has(c);
            toggle.onchange = () => {
              if (toggle.checked) checked.add(c);
              else checked.delete(c);
              applyLabel();
            };
            label.append(toggle);
          }
          label.append(
            actions[c.action] +
              ' · ' +
              (c.action === 'line'
                ? c.members.length + ' notes'
                : (c.action === 'lane' ? laneNames[c.oldLane] + ' → ' : '') + laneNames[c.lane]) +
              ' · ' +
              (c.old != null && c.old !== c.at ? fmt(c.old, true) + ' → ' : '') +
              fmt(c.at, true)
          );
          reason.textContent = c.basis + ' · ' + c.reason;
          row.append(
            label,
            reason,
            button('Listen', () => listen(c.at, project.notes))
          );
          if (c.action !== 'keep') row.append(button('Preview edit', () => listen(c.at, previewPlan.notes)));
          if (c.action !== 'keep') {
            row.onpointerenter = row.onfocusin = () => compareChange(c);
            row.append(button('Ghost', () => compareChange(c)));
          }
          results.append(row);
        }
      }
    controls();
    applyLabel();
  }
  function stop() {
    const run = active;
    active = null;
    if (run) bridge.postMessage({ action: 'cancel', id: run }).catch(() => {});
  }
  // Defer dismissals during the verified write, including Escape, the
  // title-bar close button and clicks on the dialog backdrop.
  function deferClose(event) {
    if (!saving || !root.isConnected) return;
    if (event.type === 'click' && event.target !== dialog && !event.target.closest?.('#closeDialog')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closePending = true;
  }
  function close() {
    if (closed) return;
    closed = true;
    stop();
    bridge.postMessage({ action: 'billing', enabled: false }).catch(() => {});
    audition++;
    stopAudio();
    observer.disconnect();
    dialog.removeEventListener('close', close);
    dialog.removeEventListener('cancel', deferClose, true);
    dialog.removeEventListener('click', deferClose, true);
    if (!saving) onClose();
  }
  const observer = new MutationObserver(() => {
    if (!root.isConnected) close();
  });
  observer.observe(root.parentElement, { childList: true });
  dialog.addEventListener('close', close);
  dialog.addEventListener('cancel', deferClose, true);
  dialog.addEventListener('click', deferClose, true);
  pass.onchange = range.onchange = focus.oninput = reset;
  async function updateConnection(action) {
    if (!valid() || active || saving || connecting) return;
    connecting = true;
    controls();
    try {
      const hasKey = await bridge.postMessage(action);
      if (!valid()) return;
      if (action.action === 'billing') enabled = action.enabled;
      connected = enabled && hasKey === true;
      el('reviewStatus').textContent = enabled && !connected ? 'Connect an OpenAI API key to continue.' : '';
    } catch (error) {
      if (valid()) el('reviewStatus').textContent = error.message;
    } finally {
      connecting = false;
      if (valid()) controls();
    }
  }
  el('reviewBilling').onclick = () => updateConnection({ action: 'billing', enabled: !enabled });
  el('reviewConnect').onclick = () => updateConnection({ action: 'configure' });
  el('reviewStop').onclick = () => {
    stop();
    el('reviewStatus').textContent = groups.length
      ? 'Stopped. Send request to resume.'
      : 'Cancelled. No changes made.';
    render();
  };
  async function vocalAnchors() {
    lyricTimes ??= embeddedLyricCues(media?.blob).catch(() => []);
    const cues = new Set(await lyricTimes);
    for (const m of focus.value.matchAll(/\[(\d+):([0-5]\d)(?:[.](\d{1,3}))?\]/g))
      cues.add((Number(m[1]) * 60 + Number(m[2])) * 1000 + Number((m[3] ?? '').padEnd(3, '0')));
    return [...cues];
  }
  async function persistBatch() {
    saving = true;
    controls();
    applyLabel();
    el('reviewStatus').textContent = 'Saving difficulty';
    let verified = false;
    try {
      await save();
      verified = true;
      return true;
    } catch (error) {
      el('reviewStatus').textContent =
        'Changes are in the editor only. ' + error.message + ' Retry Save & return.';
      return false;
    } finally {
      saving = false;
      if (closed) onClose();
      else if (valid()) {
        controls();
        applyLabel();
        if (verified && closePending) dialog.close();
      }
      closePending = false;
    }
  }
  el('undoReviewEdit').onclick = async () => {
    if (!valid() || active || saving || !lastApplied) return;
    try {
      undoEdit();
    } catch (error) {
      el('reviewStatus').textContent = error.message;
      return;
    }
    lastApplied.record.undone = true;
    lastApplied.record.result = 'Undone. ' + lastApplied.record.result;
    lastApplied.entry.append(document.createElement('br'), 'Undone');
    lastApplied = null;
    reset();
    if (await persistBatch())
      el('reviewStatus').textContent = 'Restored and saved the chart before the last edit.';
  };
  function readyMessage() {
    return readyCount + (readyCount === 1 ? ' edit ready' : ' edits ready') + ' · No changes applied';
  }
  el('reviewPreview').onclick = () => {
    if (!valid() || active || saving || !readyCount) return;
    previewing = true;
    el('reviewStatus').textContent = 'Select the edits to apply.';
    render();
    el('reviewBack').focus({ preventScroll: true });
  };
  el('reviewBack').onclick = () => {
    audition++;
    stopAudio();
    previewing = false;
    el('reviewStatus').textContent = readyMessage();
    render();
    el('reviewPreview').focus();
  };
  el('reviewRun').onclick = async () => {
    if (!valid() || active || saving || connecting || !enabled || !connected || readyCount || previewing)
      return;
    if (next >= bounds()[1]) reset();
    el('reviewStatus').textContent = 'Preparing music';
    const run = id(),
      [from, to] = bounds();
    active = run;
    controls();
    applyLabel();
    try {
      const lyricCues = await vocalAnchors();
      if (!valid() || active !== run) return;
      const phrases = phraseMap(project, buffer, from, to);
      while (next < to && valid() && active === run) {
        const stopAt = Math.min(next + passageMs, to);
        const start = Math.max(0, next - 1000),
          end = Math.min(length, stopAt + 1000);
        const progress = 1 + groups.length + ' of ' + Math.ceil((to - from) / passageMs);
        el('reviewStatus').textContent = 'Listening to passage ' + progress;
        const { audio, attacks } = await reviewClip(buffer, start, end);
        if (!valid() || active !== run) return;
        const context = {
          ...reviewContext(project, next, stopAt, length, start, end, attacks, lyricCues),
          ...targetBounds(next, stopAt),
          mode: pass.value,
          phrases,
        };
        const brief = reviewBrief(context.mode, focus.value),
          previousEdits = history.slice(-2);
        const text = await bridge.postMessage({
          action: 'review',
          id: run,
          audio,
          context: JSON.stringify({
            ...context,
            ...brief,
            task:
              brief.task +
              ' Apply qualityChecks alongside the existing mapping standard and check playability before returning suggestions.',
            playability: playability(project.notes, next, stopAt),
            song: project.title,
            difficulty: project.version,
            previousEdits,
          }),
        });
        if (!valid() || active !== run) return;
        const report = parseReview(text, context, project);
        const edits = report.suggestions.filter((c) => c.action !== 'keep');
        for (const edit of planReview(project.notes, edits).accepted) checked.add(edit);
        groups.push({ ...report, from: next, to: stopAt });
        next = stopAt;
        controls();
      }
      if (valid() && active === run) {
        readyCount = selectionPlan().accepted.length;
        el('reviewStatus').textContent = readyCount
          ? readyMessage()
          : 'Review complete. No verified edits in this range.';
      }
    } catch (e) {
      if (valid() && active === run)
        el('reviewStatus').textContent =
          (e.message || 'Could not complete the review.') + (groups.length ? ' Send request to resume.' : '');
    } finally {
      if (active === run) {
        active = null;
        if (valid()) render();
      }
    }
  };
  el('reviewApply').onclick = async () => {
    if (!previewing || active || saving || !previewPlan?.accepted.length) return;
    const plan = previewPlan,
      [from, to] = bounds();
    const discarded = plan.rejected.length + groups.reduce((n, g) => n + g.discarded, 0);
    const summary =
      !discarded && plan.accepted.length === readyCount
        ? groups
            .map((g) => g.summary)
            .filter(Boolean)
            .join(' ')
            .slice(0, 700)
        : '';
    audition++;
    stopAudio();
    try {
      apply(plan.notes);
    } catch (error) {
      el('reviewStatus').textContent = error.message;
      return;
    }
    // Start persistence before rebuilding the history or preview UI.
    reset();
    if (!(await persistBatch()) || !valid()) return;
    const message =
      'Applied ' +
      plan.accepted.length +
      ' ' +
      (plan.accepted.length === 1 ? 'edit' : 'edits') +
      '. Undo with ' +
      undoKey +
      '.' +
      (discarded ? ' Skipped ' + discarded + ' unverified or conflicting proposals.' : '');
    const request = [pass.selectedOptions[0].text, focus.value.trim()].filter(Boolean).join(' · ');
    const record = {
      request,
      from,
      to,
      result: message + ' ' + summary,
      edits: plan.accepted.slice(-64).map((c) => ({
        action: c.action,
        lane: c.lane,
        from: c.old,
        to: c.at,
        end: c.end,
        ...(c.action === 'line' ? { notes: c.members.length } : {}),
      })),
    };
    history.push(record);
    const entry = document.createElement('p'),
      title = document.createElement('strong');
    title.textContent = request;
    entry.append(title, document.createElement('br'), message + ' ' + summary);
    if (plan.accepted.length) {
      const details = document.createElement('details'),
        label = document.createElement('summary');
      label.textContent = 'View applied edits';
      details.append(label);
      for (const c of plan.accepted) {
        const row = document.createElement('div');
        const change =
          c.action === 'lane'
            ? laneNames[c.oldLane] + ' → ' + laneNames[c.lane] + ' at ' + fmt(c.at, true)
            : (c.old == null ? '' : fmt(c.old, true) + ' → ') + fmt(c.at, true);
        row.textContent = actions[c.action] + ' · ' + change + ' · ' + c.reason;
        details.append(row);
      }
      entry.append(details);
    }
    el('reviewHistory').append(entry);
    entry.scrollIntoView({ block: 'nearest' });
    lastApplied = { record, entry };
    focus.value = '';
    el('reviewStatus').textContent = 'Saved locally. ' + message;
  };
  reset();
}
