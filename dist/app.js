import {clamp, id, section, snap, collision, recorded, fmt, grade, addPracticeScore, pointsFor, divisors, demoProject, serialize} from './core.js';
import {loadMediaAssets, sampleNames, waveFile} from './samples.js';
import {icons} from './icons.js';
import {geometry, renderGrid, waveform, palettes} from './render.js';
import {StudioAudio, analyzeBuffer} from './audio.js';
import {restore, persist} from './storage.js';
import {stageImport, packageMap, download, safeName} from './io.js';
const $ = id => document.getElementById(id), grid = $('grid'), wave = $('wave'),
      dialog = $('dialog');
const defaults = {
  smart: true,
  div: 4,
  speed: 1,
  skin: 'Orchid',
  kit: 'Soft',
  music: .68,
  hits: .48,
  threshold: 195,
  calibration: 0,
  sv: true,
  autoSound: true,
  mirror: false,
  rate: 1,
  countIn: false
};
let prefs = {...defaults};
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem('phaseform-prefs') || '{}'))
} catch {
}
const s = {
  p: demoProject(),
  prefs,
  mode: 'edit',
  tool: 'select',
  running: '',
  pos: 15000,
  duration: 60000,
  pressed: new Map(),
  judged: new Set(),
  selected: null,
  ghost: null,
  peaks: [],
  metro: false
};
let sound, buffer, media,
    history = [], future = [], drag = null, saveTimer, saveRev = 0, mediaDirty = false, busy = true,
    initial = true, saveChain = Promise.resolve(), dirty = false, toastTimer, starting = false;
let assets = {samples: new Map()}, lastChord = null;
const keyStamps = new Map();
let score, run, feedbackTimer, previewIndex = 0, previewNotes = [], lastMetro = '',
                               lastBeatSection = null;
const keys = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'], labels = ['D', 'F', 'J', 'K'],
      esc = v => String(v).replace(
          /[&<>"']/g,
          c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;'}[c]));
function audio() {
  if (!sound) sound = new StudioAudio();
  sound.music.gain.value = prefs.music;
  sound.hit.gain.value = prefs.hits;
  return sound
}
function pref() {
  try {
    localStorage.setItem('phaseform-prefs', JSON.stringify(prefs))
  } catch {
  }
  dirty = true;
  refresh()
}
function msg(str) {
  $('toast').textContent = str;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3200)
}
function now(stamp) {
  return s.running ? clamp(sound.now(stamp), 0, s.duration) : s.pos
}
function gridMode() {
  return prefs.smart ? 'smart' : prefs.div
}
function timeUI(t) {
  $('preciseTime').textContent = fmt(t, true);
  $('wTime').textContent = fmt(t);
  wave.setAttribute('aria-valuenow', Math.round(t / 1000));
  const p = section(t, s.p.points);
  if (p !== lastBeatSection) {
    lastBeatSection = p;
    if (document.activeElement !== $('bpm')) $('bpm').value = +(60000 / p.beat).toFixed(2);
    if (document.activeElement !== $('offset')) $('offset').value = p.t
  }
}
function stats() {
  const play = s.mode === 'practice';
  $('statsTitle').textContent = play ? 'PLAYTEST RESULTS' : 'MAP OVERVIEW';
  const list = play ?
      [
        [score?.count ? ((score.sum / score.count / 300) * 100).toFixed(1) + '%' : '—', 'Accuracy'],
        [score?.combo ?? 0, 'Combo'], [score?.score ?? 0, 'Score']
      ] :
      [
        [s.p.notes.length, 'Notes'], [s.p.notes.filter(n => n.end != null).length, 'Holds'],
        [4, 'Keys']
      ];
  list.forEach(([v, l], i) => {
    $('s' + (i + 1)).textContent = v;
    $('sl' + (i + 1)).textContent = l
  })
}
function refresh() {
  $('trackTitle').textContent = s.p.title;
  $('artist').textContent = s.p.artist;
  $('demoTag').textContent = s.p.demo ? 'DEMO' : 'LOCAL';
  $('format').textContent = s.p.audioName.split('.').pop().toUpperCase();
  $('songDuration').textContent = $('wEnd').textContent = fmt(s.duration);
  $('waveAxis').replaceChildren(...Array.from({length: 5}, (_, i) => {
    const el = document.createElement('span');
    el.textContent = fmt(s.duration * i / 4);
    return el
  }));
  wave.setAttribute('aria-valuemax', Math.ceil(s.duration / 1000));
  $('editorTab').classList.toggle('active', s.mode === 'edit');
  $('playTab').classList.toggle('active', s.mode === 'practice');
  $('pageTitle').textContent = s.mode === 'edit' ? 'Mapping studio' : 'Playtest studio';
  $('highTitle').textContent = s.mode === 'edit' ? 'Note highway' : 'Playfield';
  $('editorTab').setAttribute('aria-pressed', s.mode === 'edit');
  $('playTab').setAttribute('aria-pressed', s.mode === 'practice');
  $('toolset').hidden = s.mode !== 'edit';
  $('playBadge').hidden = s.mode === 'edit';
  $('record').hidden = s.mode !== 'edit';
  $('modechip').innerHTML = '<b></b>' +
      ({record: 'RECORDING', play: 'PLAYBACK', practice: 'PLAYTEST'}[s.running] ??
       (s.mode === 'edit' ? 'EDIT MODE' : 'PRACTICE'));
  $('play').innerHTML = '<i data-i="' + (s.running ? 'pause' : 'play') + '"></i><span>' +
      (s.running ? 'Pause' : 'Play') + '</span>';
  icons($('play'));
  $('record').classList.toggle('active', s.running === 'record');
  $('record').querySelector('span').textContent = s.running === 'record' ? 'Stop' : 'Record';
  $('smart').classList.toggle('on', prefs.smart);
  $('smart').setAttribute('aria-checked', prefs.smart);
  $('snapHint').textContent = prefs.smart ? 'Timing adapts to straight and triplet rhythms.' :
                                            'New notes snap to the selected division.';
  $('division').value = prefs.div;
  $('speed').value = prefs.speed;
  $('speedRead').textContent = Number(prefs.speed).toFixed(1) + '×';
  $('speed').style.setProperty('--range-fill', (prefs.speed - .5) / 2.5 * 100 + '%');
  $('metro').classList.toggle('on', s.metro);
  $('metro').setAttribute('aria-pressed', s.metro);
  $('undo').disabled = !history.length || !!s.running;
  $('redo').disabled = !future.length || !!s.running;
  document.querySelectorAll('[data-tool]')
      .forEach(b => b.classList.toggle('active', b.dataset.tool === s.tool));
  lastBeatSection = null;
  timeUI(now());
  stats();
  dirty = true;
}
function snapshot() {
  return {
    notes: structuredClone(s.p.notes), points: structuredClone(s.p.points)
  }
}
function commit(before) {
  history.push(before);
  if (history.length > 100) history.shift();
  future = [];
  s.p.notes.sort((a, b) => a.t - b.t || a.lane - b.lane);
  delete s.p._velocity;
  schedule();
  refresh()
}
function revert(from, to) {
  if (!from.length || s.running) return;
  to.push(snapshot());
  Object.assign(s.p, from.pop());
  delete s.p._velocity;
  s.selected = null;
  schedule();
  refresh()
}
function schedule(withMedia = false) {
  mediaDirty ||= withMedia;
  $('saveText').textContent = 'Saving…';
  const version = ++saveRev;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flush(version), 220)
}
function flush(version = saveRev) {
  if (!media || initial) return;
  clearTimeout(saveTimer);
  const p = structuredClone(s.p);
  delete p._velocity;
  const chart = {version: 1, p, pos: now(), peaks: s.peaks}, m = mediaDirty ? media : undefined;
  mediaDirty = false;
  saveChain = saveChain.catch(() => {})
                  .then(() => persist(chart, m))
                  .then(() => {
                    if (version === saveRev) $('saveText').textContent = 'Saved locally'
                  })
                  .catch(() => {
                    if (m) mediaDirty = true;
                    $('saveText').textContent = 'Export to save';
                    msg('Browser storage unavailable. Export your map to keep a copy.')
                  })
}
async function prepareAssets(m, p) {
  const next = await loadMediaAssets(m, p, audio().ctx);
  if (assets.cover) URL.revokeObjectURL(assets.cover);
  assets = next;
  $('cover').src = assets.cover || './assets/cover.svg';
  $('cover').alt = assets.cover ? 'Beatmap artwork' : 'Violet synthwave landscape illustration';
}
function mappedSound(n) {
  const {names, volume} = sampleNames(n, s.p);
  names.forEach((name, i) => {
    const custom = assets.samples.get(name.replace(/\\/g, '/').toLowerCase());
    sound.sample(
        custom ||
            sound.kitBuffer(i === 0 ? prefs.kit : (name.includes('whistle') ? 'Glass' : 'Rim')),
        volume * (i === 0 ? 1 : .65))
  })
}
function setProject(p, m, b, peaks, pos) {
  pause(false);
  s.p = p;
  media = m;
  buffer = b;
  s.duration = b.duration * 1000;
  s.peaks = peaks;
  s.pos = clamp(pos, 0, s.duration);
  history = [];
  future = [];
  s.selected = null;
  s.ghost = null;
  s.mode = 'edit';
  s.judged.clear();
  resetScore();
  refresh()
}
function resetScore() {
  score = {count: 0, sum: 0, combo: 0, maxCombo: 0, score: 0, bonus: 100, totalRaw: 0, counts: {}};
  run = null;
  s.judged.clear();
  $('feedback').textContent = '';
  stats()
}
function initRun(start) {
  resetScore();
  const lanes = labels.map(
      (_, l) => s.p.notes.filter(n => n.lane === l && n.t >= start - 2).sort((a, b) => a.t - b.t));
  run = {
    lanes,
    total: lanes.flat().reduce((sum, n) => sum + (n.end == null ? 1 : 2), 0),
    index: [0, 0, 0, 0],
    holds: new Map()
  };
}
function judge(g) {
  score.count++;
  score.sum += pointsFor[g];
  score.combo = g === 'MISS' ? 0 : score.combo + 1;
  score.maxCombo = Math.max(score.maxCombo, score.combo);
  addPracticeScore(score, g, run.total);
  score.counts[g] = (score.counts[g] || 0) + 1;
  $('feedback').textContent = g;
  $('feedback').style.color = g === 'MISS' ? '#ee92a9' : '#e6d0ff';
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => $('feedback').textContent = '', 480);
  stats()
}
function finishLane(l, n, g) {
  judge(g);
  s.judged.add(n.id);
  run.index[l]++;
  run.holds.delete(l)
}
function progressPlay(t) {
  const limit = (Math.floor(158 + 3 * (10 - s.p.od)) + .5) * prefs.rate;
  for (let l = 0; l < 4; l++) {
    let n;
    while ((n = run.lanes[l][run.index[l]])) {
      const hold = run.holds.get(l);
      if (hold) {
        if (t > n.end + limit * 1.5) {
          finishLane(l, n, 'MISS');
          continue
        }
        break
      }
      if (t <= n.t + limit) break;
      if (n.end != null) {
        judge('MISS');
        run.holds.set(l, {n, broken: true, down: false})
      } else
        finishLane(l, n, 'MISS');
    }
  }
}
function playPress(l, t) {
  progressPlay(t);
  const hold = run.holds.get(l);
  if (hold) {
    hold.down = true;
    return hold.n
  }
  const n = run.lanes[l][run.index[l]],
        limit = (Math.floor(158 + 3 * (10 - s.p.od)) + .5) * prefs.rate;
  if (!n || Math.abs(t - n.t) > limit) return;
  const g = grade((t - n.t) / prefs.rate, s.p.od);
  if (n.end != null) {
    judge(g);
    run.holds.set(l, {n, down: true, broken: g === 'MISS'})
  } else
    finishLane(l, n, g);
  return n;
}
function playRelease(l, t) {
  const h = run.holds.get(l);
  if (!h || !h.down) return;
  h.down = false;
  const limit = (Math.floor(158 + 3 * (10 - s.p.od)) + .5) * prefs.rate;
  if (t < h.n.end - limit * 1.5) {
    h.broken = true;
    return
  }
  let g = grade((t - h.n.end) / (1.5 * prefs.rate), s.p.od);
  if (h.broken && g !== 'MISS') g = '50';
  finishLane(l, h.n, g);
}
let suspendedPractice = false, leadStart = null, displayCount = null;
async function start(kind) {
  if (starting || busy || !buffer) return;
  if (s.running === kind) {
    pause();
    return
  }
  if (s.running) pause();
  starting = true;
  try {
    await audio().unlock();
    if (document.hidden) return;
    if (s.pos >= s.duration - 20) {
      s.pos = 0;
      suspendedPractice = false
    }
    if (kind === 'practice' && (!suspendedPractice || !run)) initRun(s.pos);
    suspendedPractice = false;
    previewNotes = [...s.p.notes].sort((a, b) => a.t - b.t);
    previewIndex = previewNotes.findIndex(n => n.t >= s.pos);
    if (previewIndex < 0) previewIndex = previewNotes.length;
    lastMetro = '';
    const rate = kind === 'practice' ? prefs.rate : 1,
          lead = kind !== 'play' && prefs.countIn ? section(s.pos, s.p.points) : null;
    leadStart = lead ? {pos: s.pos, beat: lead.beat} : null;
    displayCount = null;
    sound.start(buffer, s.pos, rate, lead ? lead.beat * lead.meter / 1000 / rate : 0);
    keyStamps.clear();
    lastChord = null;
    s.running = kind;
    s.pressed.clear();
    refresh()
  } catch (e) {
    msg(e.message)
  } finally {
    starting = false
  }
}
function pause(save = true) {
  if (!s.running) return;
  const t = leadStart ? leadStart.pos : now(), was = s.running;
  leadStart = null;
  if (was === 'practice') {
    for (const hold of run.holds.values()) hold.down = false
  } else
    for (const l of [...s.pressed.keys()]) release(l, t, true);
  s.pos = t;
  s.running = '';
  sound.stop();
  suspendedPractice = was === 'practice';
  s.pressed.clear();
  syncKeys();
  if (save) schedule();
  refresh()
}
function seek(t) {
  pause(false);
  s.pos = clamp(t, 0, s.duration);
  suspendedPractice = false;
  resetScore();
  s.selected = null;
  dirty = true;
  timeUI(s.pos);
  if (!initial) schedule()
}
function press(l, stamp) {
  if (busy || dialog.open || s.pressed.has(l) || leadStart) return;
  let t = clamp(now(stamp) - Number(prefs.calibration), 0, s.duration);
  if (s.running === 'record') {
    if (lastChord && l !== lastChord.lane && Math.abs(stamp - lastChord.stamp) <= 20)
      t = lastChord.t;
    else
      lastChord = {t, stamp, lane: l};
  }
  s.pressed.set(l, t);
  keyStamps.set(l, stamp);
  syncKeys();
  const n = s.running === 'practice' ? playPress(prefs.mirror ? 3 - l : l, t) : null;
  if (sound?.ctx.state === 'running') {
    if (n)
      mappedSound(n);
    else
      sound.sound(prefs.kit)
  }
  dirty = true;
}
function release(l, time, absolute = false) {
  if (!s.pressed.has(l)) return;
  const a = s.pressed.get(l);
  let t = absolute ? time : clamp(now(time) - Number(prefs.calibration), 0, s.duration);
  if (s.running === 'record' && !absolute && keyStamps.has(l))
    t = clamp(a + Math.max(0, time - keyStamps.get(l)), 0, s.duration);
  keyStamps.delete(l);
  s.pressed.delete(l);
  syncKeys();
  if (s.running === 'record') {
    const n = recorded(l, a, t, prefs.threshold, s.p.points, gridMode(), s.duration);
    if (!collision(n, s.p.notes)) {
      const before = snapshot();
      s.p.notes.push(n);
      commit(before)
    } else
      msg('This lane already has a note here.')
  }
  if (s.running === 'practice') playRelease(prefs.mirror ? 3 - l : l, t);
  dirty = true;
}
function syncKeys() {
  [...$('keyrow').children].forEach((el, i) => el.classList.toggle('down', s.pressed.has(i)))
}
function mode(m) {
  if (s.mode === m) return;
  pause();
  s.mode = m;
  suspendedPractice = false;
  resetScore();
  s.selected = null;
  refresh()
}
function showResults() {
  const accuracy = score.count ? (100 * score.sum / (300 * score.count)).toFixed(2) + '%' : '—';
  const rows = ['MAX', '300', '200', '100', '50', 'MISS']
                   .map(
                       g => '<div class="resultCell"><small>' + g + '</small><strong>' +
                           (score.counts[g] || 0) + '</strong></div>')
                   .join('');
  modal(
      'Playtest results',
      '<div class="resultHead"><strong>' + accuracy +
          '</strong><span>Accuracy</span></div><div class="row"><span>' + score.score +
          ' points</span><span>' + score.maxCombo +
          ' max combo</span></div><div class="resultsGrid">' + rows +
          '</div><button class="btn bright" id="retry">Play again</button>');
  $('retry').onclick = () => {
    dialog.close();
    seek(0);
    start('practice')
  };
}
function chooseTool(t) {
  s.tool = t;
  if (t !== 'select') s.selected = null;
  grid.style.cursor = t === 'select' ? 'default' : 'crosshair';
  refresh()
}
function removeSelected() {
  if (s.mode !== 'edit' || s.running || !s.selected) return;
  const b = snapshot();
  s.p.notes = s.p.notes.filter(n => n.id !== s.selected);
  s.selected = null;
  commit(b)
}
function loop() {
  let t = now();
  if (s.running && leadStart) {
    const remaining = leadStart.pos - sound.now();
    if (remaining > 0) {
      const count = Math.ceil(remaining / leadStart.beat);
      if (count !== displayCount) {
        displayCount = count;
        $('feedback').textContent = count;
        sound.sound('Rim', count === 1)
      }
      t = leadStart.pos;
      renderGrid(grid, s, t);
      timeUI(t);
      requestAnimationFrame(loop);
      return
    }
    leadStart = null;
    $('feedback').textContent = '';
  }
  if (s.running) {
    if (s.running === 'practice') progressPlay(t - Number(prefs.calibration));
    if (s.running !== 'practice' && prefs.autoSound) {
      while (previewIndex < previewNotes.length && previewNotes[previewIndex].t <= t) {
        const n = previewNotes[previewIndex++];
        if (t - n.t < 65) mappedSound(n)
      }
    }
    if (s.metro) {
      const p = section(t, s.p.points), b = Math.floor((t - p.t) / p.beat), tag = p.t + '/' + b;
      if (tag !== lastMetro && t >= p.t) {
        lastMetro = tag;
        sound.sound('Rim', b % p.meter === 0)
      }
    }
    if (t >= s.duration - 1) {
      const finishedPractice = s.running === 'practice';
      if (finishedPractice) progressPlay(Infinity);
      pause();
      if (finishedPractice) showResults()
    }
  }
  if (dirty || s.running) {
    timeUI(t);
    renderGrid(grid, s, t);
    waveform(wave, s.peaks, t, s.duration);
    dirty = false
  }
  requestAnimationFrame(loop)
}
function localXY(e, c) {
  const r = c.getBoundingClientRect();
  return {
    x: e.clientX - r.left, y: e.clientY - r.top
  }
}
function hitAt(l, yy, geo) {
  for (const n of s.p.notes) {
    if (n.lane !== l) continue;
    const y = geo.y(n.t), end = n.end == null ? y : geo.y(n.end);
    if (yy >= end - 8 && yy <= y + 8) return {
        n, tail: n.end != null && Math.abs(yy - end) <= 10
      }
  }
}
grid.onpointerdown = e => {
  if (e.button !== 0 || s.running || s.mode !== 'edit' || busy) return;
  grid.focus();
  const g = geometry(grid, s, s.pos), pt = localXY(e, grid),
        l = Math.floor((pt.x - g.left) / g.col);
  if (l < 0 || l > 3 || pt.y > g.hit + 10) return;
  const at = hitAt(l, pt.y, g), raw = clamp(g.time(pt.y), 0, s.duration);
  if (s.tool === 'erase') {
    if (at) {
      s.selected = at.n.id;
      removeSelected()
    }
    return
  }
  if (s.tool === 'select' && !at) {
    s.selected = null;
    dirty = true;
    return
  }
  if (s.tool === 'draw' && at) {
    s.selected = at.n.id;
    dirty = true;
    return
  }
  s.selected = at?.n.id ?? null;
  const note = at ?
      {...at.n} :
      {id: id(), lane: l, t: snap(raw, s.p.points, gridMode(), s.duration), end: null};
  drag = {
    note,
    before: snapshot(),
    start: pt,
    raw,
    kind: at ? (at.tail ? 'tail' : 'move') : 'new',
    pointer: e.pointerId
  };
  s.ghost = {...note};
  grid.setPointerCapture(e.pointerId);
  dirty = true;
};
grid.onpointermove = e => {
  if (!drag) return;
  const g = geometry(grid, s, s.pos), pt = localXY(e, grid),
        l = clamp(Math.floor((pt.x - g.left) / g.col), 0, 3),
        raw = clamp(g.time(pt.y), 0, s.duration),
        q = v => snap(v, s.p.points, gridMode(), s.duration), n = {...drag.note};
  if (drag.kind === 'tail')
    n.end = Math.max(n.t + 1, q(raw));
  else if (drag.kind === 'move') {
    const len = n.end == null ? null : n.end - n.t;
    n.t = clamp(q(n.t + raw - drag.raw), 0, s.duration - (len ?? 0));
    n.end = len === null ? null : n.t + len;
    n.lane = l
  } else if (Math.abs(pt.y - drag.start.y) > 7) {
    n.t = Math.min(q(raw), drag.note.t);
    n.end = Math.max(q(raw), drag.note.t);
    if (n.end === n.t) n.end = null
  }
  s.ghost = n;
  dirty = true;
};
grid.onpointerup = () => {
  if (!drag) return;
  const n = s.ghost, b = drag.before, old = drag.note, kind = drag.kind;
  drag = null;
  s.ghost = null;
  if (collision(n, s.p.notes)) {
    msg('Notes cannot overlap in one lane.');
    dirty = true;
    return
  }
  if (kind !== 'new' && old.t === n.t && old.end === n.end && old.lane === n.lane) {
    dirty = true;
    return
  }
  s.p.notes = s.p.notes.filter(a => a.id !== n.id);
  s.p.notes.push(n);
  s.selected = n.id;
  commit(b)
};
grid.onpointercancel = () => {
  drag = null;
  s.ghost = null;
  dirty = true
};
grid.onwheel = e => {
  if (s.running || dialog.open) return;
  e.preventDefault();
  seek(s.pos - Math.sign(e.deltaY) * section(s.pos, s.p.points).beat * (e.shiftKey ? 4 : .5))
};
function waveSeek(e) {
  const r = wave.getBoundingClientRect();
  seek((e.clientX - r.left) / r.width * s.duration)
}
wave.onpointerdown = e => {
  if (!busy) {
    wave.setPointerCapture(e.pointerId);
    waveSeek(e)
  }
};
wave.onpointermove = e => {
  if (wave.hasPointerCapture(e.pointerId)) waveSeek(e)
};
wave.onkeydown = e => {
  if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    e.stopPropagation();
    seek(s.pos + (e.key === 'ArrowRight' ? 1 : -1) * section(s.pos, s.p.points).beat)
  }
};
function modal(title, html) {
  pause();
  $('dialogTitle').textContent = title;
  $('dialogBody').innerHTML = html;
  icons($('dialogBody'));
  if (!dialog.open) dialog.showModal()
}
$('closeDialog').onclick = () => dialog.close();
dialog.onclick = e => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close()
  }
};
function opts(arr, val) {
  return arr.map(v => '<option ' + (v === val ? 'selected' : '') + '>' + esc(v) + '</option>')
      .join('')
}
function field(label, key, val, type = 'text', attrs = '') {
  return '<label class="field">' + label + '<input class="dialogbodyinput" id="' + key +
      '" type="' + type + '" value="' + esc(val) + '" ' + attrs + '></label>'
}
function showSettings() {
  modal(
      'Studio settings',
      '<div class="row"><label class="field">Lane skin<select id="skin">' +
          opts(Object.keys(palettes), prefs.skin) +
          '</select></label><label class="field">Hitsound<select id="kit">' +
          opts(['Soft', 'Rim', 'Glass'], prefs.kit) +
          '</select></label></div><button class="btn" id="previewSound"><i data-i="headphones"></i>Preview hitsound</button>' +
          ['music', 'hits']
              .map(
                  (k, i) => '<label class="field">' + ['Music volume', 'Hitsound volume'][i] +
                      '<input class="range" id="' + k +
                      '" type="range" min="0" max="1" step=".01" value="' + prefs[k] + '"></label>')
              .join('') +
          '<div class="row">' +
          field(
              'Hold threshold (ms)', 'threshold', prefs.threshold, 'number',
              'min="50" max="1000"') +
          field(
              'Input correction (ms)', 'calibration', prefs.calibration, 'number',
              'min="-500" max="500"') +
          '</div><p>Positive input correction moves recorded and judged presses earlier.</p><div class="row"><label class="field">Playtest rate<select id="rate">' +
          [.75, 1, 1.25, 1.5]
              .map(
                  v => '<option value="' + v + '" ' + (prefs.rate === v ? 'selected' : '') + '>' +
                      v + '×</option>')
              .join('') +
          '</select></label></div><label><input id="mirror" type="checkbox" ' +
          (prefs.mirror ? 'checked' : '') +
          '> Mirror lanes in playtest</label><label><input id="countIn" type="checkbox" ' +
          (prefs.countIn ? 'checked' : '') +
          '> One-bar count-in for recording and playtest</label><label><input id="sv"  type="checkbox" ' +
          (prefs.sv ? 'checked' : '') +
          '> Apply map scroll velocity in playtest</label><label><input id="autoSound" type="checkbox" ' +
          (prefs.autoSound ? 'checked' : '') +
          '> Play mapped hitsounds in editor playback</label>');
  for (const k
           of ['skin', 'kit', 'music', 'hits', 'threshold', 'calibration', 'sv', 'autoSound',
               'rate', 'mirror', 'countIn'])
    $(k).onchange = () => {
      const el = $(k);
      prefs[k] = k === 'rate'                   ? Number(el.value) :
          el.type === 'checkbox'                ? el.checked :
          ['range', 'number'].includes(el.type) ? clamp(Number(el.value), +el.min, +el.max) :
                                                  el.value;
      audio();
      pref()
    };
  $('previewSound').onclick = async () => {
    await audio().unlock();
    sound.sound(prefs.kit)
  };
}
$('settings').onclick = showSettings;
$('shortcuts').onclick = () => modal(
    'Studio shortcuts',
    '<ul><li><kbd>Space</kbd> Play or pause from the cursor.</li><li><kbd>R</kbd> Start or stop recording.</li><li><kbd>D</kbd><kbd>F</kbd><kbd>J</kbd><kbd>K</kbd> Press for taps and hold for long notes.</li><li><kbd>V</kbd> Select. Drag a note to move it or drag its far end to resize a hold. Double-click a note for exact times and hitsounds.</li><li><kbd>B</kbd> Draw. Click the grid for a tap or drag for a hold.</li><li><kbd>E</kbd> Erase. <kbd>Delete</kbd> removes the selection.</li><li>Scroll the highway or use the arrow keys to move by half a beat. Hold Shift for four beats.</li><li><kbd>⌘/Ctrl Z</kbd> Undo. Add Shift to redo.</li><li>Click or drag the waveform to seek.</li></ul>');
grid.ondblclick = e => {
  if (s.running || s.mode !== 'edit' || s.tool !== 'select') return;
  const g = geometry(grid, s, s.pos), pt = localXY(e, grid),
        l = Math.floor((pt.x - g.left) / g.col), at = hitAt(l, pt.y, g);
  if (!at) return;
  const n = at.n;
  modal(
      'Note properties',
      '<div class="row">' + field('Start (ms)', 'noteStart', n.t, 'number') +
          field('End (ms, optional)', 'noteEnd', n.end ?? '', 'number') +
          '</div><label class="field">Lane<select id="noteLane">' +
          labels
              .map(
                  (k, i) => '<option value="' + i + '" ' + (n.lane === i ? 'selected' : '') + '>' +
                      k + '</option>')
              .join('') +
          '</select></label><div class="eyebrow">HITSOUND ADDITIONS</div><div class="row">' +
          [[2, 'Whistle'], [4, 'Finish'], [8, 'Clap']]
              .map(
                  ([bit, name]) => '<label><input type="checkbox" id="hs' + bit + '" ' +
                      (n.sound & bit ? 'checked' : '') + '>' + name + '</label>')
              .join('') +
          '</div><button class="btn bright" id="applyNote">Apply changes</button>');
  $('applyNote').onclick = () => {
    const note = {
      ...n,
      t: Math.round(+$('noteStart').value),
      end: $('noteEnd').value ? Math.round(+$('noteEnd').value) : null,
      lane: +$('noteLane').value,
      sound: (n.sound ?? 0) & ~14
    };
    for (const bit of [2, 4, 8])
      if ($('hs' + bit).checked) note.sound |= bit;
    if (!$('noteStart').value || note.t < 0 || note.t > s.duration ||
        note.end != null && (note.end <= note.t || note.end > s.duration) ||
        collision(note, s.p.notes)) {
      msg('Check the note bounds and lane overlaps.');
      return
    }
    const b = snapshot();
    Object.assign(n, note);
    commit(b);
    dialog.close()
  };
};
function timingModal() {
  const list = s.p.points
                   .map(
                       (p, i) => '<option value="' + i + '">' + fmt(p.t, true) + ' · ' +
                           (60000 / p.beat).toFixed(2) + ' BPM</option>')
                   .join('');
  modal(
      'Timing points',
      '<p>Each point starts a new tempo and beat grid at its song offset.</p><label class="field">Timing section<select id="pointList">' +
          list + '</select></label><div class="row">' +
          field('Offset (ms)', 'pointOffset', 0, 'number', 'step="1"') +
          field('Tempo (BPM)', 'pointTempo', 128, 'number', 'step=".01"') +
          field('Meter', 'meter', 4, 'number', 'min="1" max="32"') +
          '</div><div class="row"><button class="btn" id="addPoint">Add at cursor</button><button class="btn" id="delPoint">Delete</button><button class="btn bright" id="updatePoint">Apply</button></div>');
  const listEl = $('pointList');
  listEl.value = s.p.points.indexOf(section(s.pos, s.p.points));
  const load = () => {
    const p = s.p.points[+listEl.value];
    $('pointOffset').value = p.t;
    $('pointTempo').value = +(60000 / p.beat).toFixed(3);
    $('meter').value = p.meter;
    $('delPoint').disabled = s.p.points.length === 1
  };
  load();
  listEl.onchange = load;
  $('updatePoint').onclick = () => {
    const off = +$('pointOffset').value, bpm = +$('pointTempo').value, meter = +$('meter').value,
          i = +listEl.value;
    if (!Number.isFinite(off) || off > s.duration || bpm < 15 || bpm > 999 ||
        !Number.isInteger(meter) || meter < 1 || meter > 32 ||
        s.p.points.some((p, j) => j !== i && p.t === off)) {
      msg('Enter a unique offset, valid tempo and meter.');
      return
    }
    const b = snapshot();
    Object.assign(s.p.points[i], {t: off, beat: 60000 / bpm, meter});
    s.p.points.sort((a, b) => a.t - b.t);
    commit(b);
    dialog.close()
  };
  $('addPoint').onclick = () => {
    const t = Math.round(s.pos);
    if (s.p.points.some(p => p.t === t)) {
      msg('A timing point already exists at the cursor.');
      return
    }
    const b = snapshot(), p = section(t, s.p.points);
    s.p.points.push({t, beat: p.beat, meter: p.meter});
    s.p.points.sort((a, b) => a.t - b.t);
    commit(b);
    timingModal()
  };
  $('delPoint').onclick = () => {
    if (s.p.points.length < 2) return;
    const b = snapshot();
    s.p.points.splice(+listEl.value, 1);
    commit(b);
    timingModal()
  };
}
$('timingMore').onclick = timingModal;
for (const k of ['bpm', 'offset'])
  $(k).onchange = () => {
    pause();
    const b = snapshot(), p = section(s.pos, s.p.points), v = Number($(k).value);
    if (!$(k).value || !Number.isFinite(v) || (k === 'bpm' && (v < 15 || v > 999)) ||
        (k === 'offset' && (v > s.duration || s.p.points.some(q => q !== p && q.t === v)))) {
      refresh();
      msg('Enter a valid tempo or unique timing offset.');
      return
    }
    if (k === 'bpm')
      p.beat = 60000 / v;
    else
      p.t = Math.round(v);
    s.p.points.sort((a, b) => a.t - b.t);
    commit(b)
  };
function chooseChart(names) {
  return new Promise(resolve => {
    modal(
        'Choose a 4K difficulty',
        '<select id="chartChoice">' +
            names.map((n, i) => '<option value="' + i + '">' + esc(n) + '</option>').join('') +
            '</select><button class="btn bright" id="chooseChart">Open difficulty</button>');
    let value = -1;
    const end = () => resolve(value);
    dialog.addEventListener('close', end, {once: true});
    $('chooseChart').onclick = () => {
      value = +$('chartChoice').value;
      dialog.close()
    }
  })
}
async function doImport(files) {
  if (!files.length || busy) return;
  pause();
  busy = true;
  const prev = $('saveText').textContent;
  $('saveText').textContent = 'Reading audio…';
  try {
    const {p, media: m, detect} = await stageImport(files, chooseChart),
                        b = await audio().ctx.decodeAudioData(await m.blob.arrayBuffer());
    $('saveText').textContent = 'Analyzing beats…';
    const result = await analyzeBuffer(b);
    if (detect && result.bpm) p.points = [{t: result.offset, beat: 60000 / result.bpm, meter: 4}];
    await prepareAssets(m, p);
    setProject(p, m, b, result.waveform, 0);
    schedule(true);
    msg(detect ? (result.bpm ? 'Estimated ' + result.bpm + ' BPM' +
                          (result.confidence < .25 ? ' · Check tempo and offset by ear.' :
                                                     ' · Ready to record.') :
                               'No clear pulse. Set the tempo and offset in Inspector.') :
                 'Four-key chart imported.')
  } catch (e) {
    $('saveText').textContent = prev;
    msg(e.message || 'Could not import this file.')
  } finally {
    busy = false;
    $('fileInput').value = ''
  }
}
$('importBtn').onclick = () => {
  if (busy) return;
  modal(
      'Import a track',
      '<button class="optionButton" id="pickAudio"><i data-i="audio"></i><span>Import audio<small>MP3, WAV or Ogg · Detect tempo and start recording</small></span></button><button class="optionButton" id="pickMap"><i data-i="lanes"></i><span>Open a beatmap<small>.osz package or .osu chart with its audio file</small></span></button><p>Import opens a new session. Export your current map first if you want to keep it.</p>');
  for (const k of ['pickAudio', 'pickMap'])
    $(k).onclick = () => {
      dialog.close();
      $('fileInput').accept =
          k === 'pickAudio' ? 'audio/*,.mp3,.wav,.ogg,.m4a' : '.osz,.osu,audio/*';
      $('fileInput').click()
    }
};
$('fileInput').onchange = e => doImport(e.target.files);
document.addEventListener('dragover', e => {
  if (e.dataTransfer.types.includes('Files')) e.preventDefault()
});
document.addEventListener('drop', e => {
  if (e.dataTransfer.files.length) {
    e.preventDefault();
    if (dialog.open) dialog.close();
    doImport(e.dataTransfer.files)
  }
});
$('exportBtn').onclick = () => {
  if (busy || !media) return;
  modal(
      'Export beatmap',
      field('Song title', 'expTitle', s.p.title) + '<div class="row">' +
          field('Artist', 'expArtist', s.p.artist) + field('Mapper', 'expCreator', s.p.creator) +
          '</div>' + field('Difficulty name', 'expVersion', s.p.version) +
          '<label class="field">File format<select id="expType"><option value="osz">.osz · Beatmap package with audio</option><option value="osu">.osu · Chart only</option></select></label><label id="bundleRow"><input type="checkbox" id="bundleKit" ' +
          (media.archive ? '' : 'checked') +
          '> Include studio hitsound in package</label><button id="exportFile" class="btn bright"><i data-i="download"></i>Download map</button>');
  $('expType').onchange = () => $('bundleRow').hidden = $('expType').value !== 'osz';
  $('exportFile').onclick = async () => {
    const btn = $('exportFile');
    btn.disabled = true;
    try {
      for (const [k, el] of [
               ['title', 'expTitle'], ['artist', 'expArtist'], ['creator', 'expCreator'],
               ['version', 'expVersion']])
        s.p[k] = $(el).value.trim() || s.p[k];
      refresh();
      schedule();
      const ext = $('expType').value,
            blob = ext === 'osz' ?
          await packageMap(
                s.p, media,
                $('bundleKit').checked ? waveFile(audio().kitBuffer(prefs.kit)) : null) :
          new Blob([serialize(s.p)], {type: 'text/plain;charset=utf-8'});
      download(
          blob, safeName(s.p.artist + ' - ' + s.p.title + ' [' + s.p.version + ']') + '.' + ext);
      dialog.close();
      msg('Beatmap exported.')
    } catch (e) {
      msg(e.message)
    } finally {
      btn.disabled = false
    }
  };
};
$('editorTab').onclick = () => mode('edit');
$('playTab').onclick = () => mode('practice');
$('rewind').onclick = () => seek(0);
$('play').onclick = () => s.running ? pause() : start(s.mode === 'practice' ? 'practice' : 'play');
$('record').onclick = () => start('record');
$('metro').onclick = () => {
  s.metro = !s.metro;
  refresh()
};
$('undo').onclick = () => revert(history, future);
$('redo').onclick = () => revert(future, history);
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => chooseTool(b.dataset.tool));
const names = {
  1: 'Quarter notes',
  2: 'Eighth notes',
  3: 'Triplets',
  4: 'Sixteenth notes',
  6: 'Sextuplets',
  8: 'Thirty-second notes',
  12: 'Twelfth-beat grid',
  16: 'Sixty-fourth notes'
};
$('division').innerHTML = divisors
                              .map(
                                  v => '<option value="' + v + '">1/' + v + ' beat · ' +
                                      (names[v] || v + ' divisions') + '</option>')
                              .join('');
$('division').onchange = () => {
  prefs.div = +$('division').value;
  pref()
};
$('smart').onclick = () => {
  prefs.smart = !prefs.smart;
  pref()
};
$('speed').oninput = () => {
  prefs.speed = +$('speed').value;
  pref()
};
labels.forEach((key, l) => {
  const b = document.createElement('button');
  b.textContent = key;
  b.setAttribute('aria-label', 'Lane ' + (l + 1) + ' (' + key + ')');
  b.onpointerdown = e => {
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    press(l, e.timeStamp)
  };
  b.onpointerup = b.onpointercancel = e => release(l, e.timeStamp);
  $('keyrow').append(b)
});
function editingTarget(e) {
  return dialog.open || ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)
}
window.addEventListener('keydown', e => {
  if (editingTarget(e) || e.altKey || busy) return;
  const l = keys.indexOf(e.code);
  if (e.ctrlKey || e.metaKey) {
    if (e.code === 'KeyZ') {
      e.preventDefault();
      e.shiftKey ? revert(future, history) : revert(history, future)
    }
    return
  }
  if (l >= 0) {
    e.preventDefault();
    if (!e.repeat) press(l, e.timeStamp);
    return
  }
  if (e.repeat) return;
  if (e.code === 'Space') {
    e.preventDefault();
    $('play').click()
  } else if (e.code === 'KeyR' && s.mode === 'edit') {
    e.preventDefault();
    start('record')
  } else if (['Delete', 'Backspace'].includes(e.key)) {
    e.preventDefault();
    removeSelected()
  } else if (['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(e.key)) {
    e.preventDefault();
    seek(
        s.pos +
        (['ArrowUp', 'ArrowRight'].includes(e.key) ? 1 : -1) * section(s.pos, s.p.points).beat *
            (e.shiftKey ? 4 : .5))
  } else if (s.mode === 'edit' && ['KeyV', 'KeyB', 'KeyE'].includes(e.code))
    chooseTool({KeyV: 'select', KeyB: 'draw', KeyE: 'erase'}[e.code]);
});
window.addEventListener('keyup', e => {
  const l = keys.indexOf(e.code);
  if (l >= 0 && s.pressed.has(l)) release(l, e.timeStamp)
});
function blur() {
  pause();
  s.pressed.clear();
  s.ghost = null;
  drag = null;
  syncKeys();
  dirty = true
}
window.addEventListener('blur', blur);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    blur();
    flush()
  }
});
window.addEventListener('pagehide', () => flush());
new ResizeObserver(() => dirty = true).observe(grid);
new ResizeObserver(() => dirty = true).observe(wave);
icons();
refresh();
requestAnimationFrame(loop);
async function boot() {
  try {
    let cached;
    try {
      cached = await restore()
    } catch {
    }
    if (cached?.chart?.version === 1 && cached.media?.blob) {
      try {
        const b = await audio().ctx.decodeAudioData(await cached.media.blob.arrayBuffer());
        await prepareAssets(cached.media, cached.chart.p);
        setProject(cached.chart.p, cached.media, b, cached.chart.peaks, cached.chart.pos);
        $('saveText').textContent = 'Saved locally';
        return
      } catch {
        msg('Saved audio could not be opened. Loading the demo.')
      }
    }
    const res = await fetch('./assets/violet-horizon.mp3');
    if (!res.ok) throw Error('Demo audio unavailable. Import a song to begin.');
    const blob = await res.blob(), b = await audio().ctx.decodeAudioData(await blob.arrayBuffer()),
          peaks = new Float32Array(400), samples = b.getChannelData(0);
    for (let i = 0; i < peaks.length; i++) {
      const a = Math.floor(i * samples.length / peaks.length),
            z = Math.floor((i + 1) * samples.length / peaks.length);
      let sum = 0;
      for (let j = a; j < z; j += 4) sum += samples[j] * samples[j];
      peaks[i] = Math.min(1, Math.sqrt(sum / ((z - a) / 4)) * 3.65)
    }
    setProject(s.p, {blob, archive: null, chartPath: null}, b, peaks, 15000);
    mediaDirty = true;
  } catch (e) {
    msg(e.message)
  } finally {
    busy = false;
    initial = false;
    if (mediaDirty) schedule(true);
    refresh()
  }
}
boot();
