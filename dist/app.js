import {installFormControls, paintRange} from './form-controls.js';
import {installDropdowns, setDropdownValue} from './dropdowns.js';
import {openBeatmapReview} from './review-panel.js';
import {spacingSuggestions} from './spacing.js';
import {endpointMove, translateSelection, alignmentSuggestions, alignNotes, moveToBeatLine, quantizeNotes, shiftSection} from './section-edit.js';
import {clamp, id, partitionPoint, section, recordingDivision, snap, collision, recorded, fmt, grade, maniaRank, hitWindows, addPracticeScore, pointsFor, divisors, demoProject, serialize} from './core.js';
import {loadMediaAssets, sampleNames, waveFile} from './samples.js';
import {icons} from './icons.js';
import {coverTitles, coverPath, coverFilename, readCoverImage, currentCoverSource} from './covers.js';
import {decodeCover, editCoverCrop} from './cover-crop.js';
import {openAudioTrim, cutAudio, trimProject} from './audio-trim.js';
import {embeddedMp3Cover} from './mp3-cover.js';
import {HitErrorMeter} from './meter.js';
import {FrameClock, FrameRateCounter} from './frame-clock.js';
import {chartIndex, invalidateChart, noteIdsOnLine} from './chart-index.js';
import {geometry, renderGrid, waveform, drawDifficulty, palettes} from './render.js';
import {savedOffset, tapMeasurement, offsetEstimate} from './offset.js';
import {StudioAudio, analyzeBuffer, hitsoundKits} from './audio.js';
import {createPauseScreen} from './pause.js';
import {maniaStars, sectionDifficulty} from './difficulty.js';
import {setSongTitle} from './song-title.js';
import {SongSelect} from './library.js';
import {bundledSongs, songSummary, waveformPeaks} from './songs.js';
import {nativeStudio, preferenceKey, restore, persist, listSongs, deletedSongs, deleteSong, deleteBeatmap, savePlay, playsForSong} from './storage.js';
import {stageImport, editedCoverName, packageMap, download, safeName} from './io.js';
const $ = id => document.getElementById(id), grid = $('grid'), wave = $('wave'),
      dialog = $('dialog');
const meter = new HitErrorMeter($('errorMeter'));
const desktop = nativeStudio;
const pauseScreen = createPauseScreen({
  desktop,
  resume: () => start('practice'),
  retry: () => {seek(0); start('practice')},
  leave: () => desktop ? showSongSelect() : mode('edit')
});
let library, previewSource, previewGeneration = 0;
const defaults = {
  smart: true,
  highlightLine: false,
  suggestAlign: false,
  suggestSpacing: false,
  alignmentTolerance: 20,
  spacingTolerance: 20,
  overwrite: false,
  div: 4,
  speed: 1,
  skin: 'Orchid',
  kit: 'WhiteCat',
  hitsoundKitVersion: 1,
  music: .68,
  hits: .48,
  threshold: 195,
  universalOffset: 0,
  sv: true,
  autoSound: true,
  mirror: false,
  showErrorMeter: true,
  rate: 1,
  countIn: false
};
let prefs = {...defaults};
try {
  const saved = JSON.parse(localStorage.getItem(preferenceKey) || '{}');
  Object.assign(prefs, saved, {universalOffset: savedOffset(saved)});
  prefs.spacingTolerance = saved.spacingTolerance ?? saved.alignmentTolerance ?? defaults.spacingTolerance;
  if (prefs.suggestAlign && prefs.suggestSpacing) prefs.suggestSpacing = false;
  if (!saved.hitsoundKitVersion && saved.kit === 'Porcelain') prefs.kit = 'WhiteCat';
  delete prefs.calibration;
} catch {
}
const playbackRates = [.25, .5, 1, 1.5, 2];
const rateLabels = ['¼×', '½×', '1×', '1.5×', '2×'];
if (!playbackRates.includes(prefs.rate)) prefs.rate = 1;
const s = {
  p: demoProject(),
  prefs,
  mode: desktop ? 'practice' : 'edit',
  desktop,
  tool: 'select',
  running: '',
  pos: 15000,
  duration: 60000,
  pressed: new Map(),
  judged: new Set(),
  selected: null,
  sectionIds: new Set(),
  sectionRange: null,
  ghost: null,
  peaks: [],
  metro: false
};
let sound, buffer, media,
    history = [], future = [], drag = null, saveTimer, saveRev = 0, mediaDirty = false, busy = true,
    initial = true, saveChain = Promise.resolve(), dirty = false, toastTimer, starting = false;
let pendingPlay = Promise.resolve(), saveError=null;
let assets = {samples: new Map()}, lastChord = null;
const recordHints = new Map();
const recentAttacks = [];
const keyboardDown = new Set();
let pausedHoldKeys = [];
let score, run, feedbackTimer, previewIndex = 0, previewNotes = [], nextMetro = null,
                               lastBeatSection = null;
const keys = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'], labels = ['D', 'F', 'J', 'K'],
      esc = v => String(v).replace(
          /[&<>"']/g,
          c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;'}[c]));
function audio() {
  if (!sound) sound = new StudioAudio();
  sound.music.gain.value = prefs.music;
  sound.hit.gain.value = prefs.hits;
  sound.universalOffset = prefs.universalOffset;
  return sound
}
function pref() {
  try {
    localStorage.setItem(preferenceKey, JSON.stringify(prefs))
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
  if (!s.running) return s.pos;
  const time = sound.now(stamp);
  return clamp(s.running === 'record' ? sound.musicPosition(time) : time, 0, s.duration);
}
function chartClock(stamp) {
  return s.running ? sound.now(stamp) : s.pos;
}
function gridMode() {
  return prefs.smart ? 'smart' : prefs.div
}
let graphIndex, graphDuration, graphLevels;
const strainGraph = $('strainGraph'), songSeek = $('songSeek');
function updateDifficulty() {
  const index = chartIndex(s.p);
  if (graphIndex === index && graphDuration === s.duration) return;
  graphIndex = index;
  graphDuration = s.duration;
  graphLevels = sectionDifficulty(s.p.notes, s.duration);
  drawDifficulty(strainGraph, graphLevels, graphDuration);
}
new ResizeObserver(() => { if (graphLevels) drawDifficulty(strainGraph, graphLevels, graphDuration); }).observe(strainGraph);
function timeUI(t, chart = t) {
  updateDifficulty();
  if (Number(songSeek.max) !== s.duration) songSeek.max = s.duration;
  songSeek.value = Math.round(t);
  songSeek.setAttribute('aria-valuetext',fmt(t, true));
  const p = section(chart, s.p.points);
  const meterText = p.meter + '/4';
  if ($('activeMeter').textContent !== meterText) $('activeMeter').textContent = meterText;
  $('preciseTime').textContent = fmt(t, true);
  $('songProgress').style.transform = 'scaleX(' + clamp(t / s.duration, 0, 1) + ')';
  if (s.mode !== 'edit') return;
  $('wTime').textContent = fmt(t);
  wave.setAttribute('aria-valuenow', Math.round(t / 1000));
  if (p !== lastBeatSection) {
    lastBeatSection = p;
    [...$('pointNav').children].forEach(
        (b, i) => b.setAttribute('aria-current', s.p.points[i] === p));
    if (document.activeElement !== $('bpm')) $('bpm').value = +(60000 / p.beat).toFixed(2);
    if (document.activeElement !== $('offset')) $('offset').value = p.t
  }
}
function stats() {
  if (s.mode === 'practice') {
    $('hudScore').textContent = String(score?.score ?? 0).padStart(7, '0');
    $('hudAccuracy').textContent =
        (score?.count ? 100 * score.sum / score.count / 300 : 100).toFixed(2) + '%';
    $('combo').textContent = score?.combo ? score.combo + '×' : '';
  } else {
    const holds = s.p.notes.filter(n => n.end != null).length;
    $('noteCounts').textContent = (s.p.notes.length - holds) + ' ' +
        (s.p.notes.length - holds === 1 ? 'single note' : 'single notes') + ' · ' + holds + ' ' +
        (holds === 1 ? 'held note' : 'held notes');
  }
}
let ratedChart = null, baseRating = 0;
function currentRating() {
  if (ratedChart !== s.p) {
    baseRating = maniaStars(s.p.notes);
    ratedChart = s.p;
  }
  return baseRating;
}
function refresh() {
  const animating = Boolean(s.running) && !library?.visible;
  frameClock.setPlaying(animating);
  fps.setActive(animating);
  const practice = s.mode === 'practice';
  document.body.classList.toggle('mapping', !practice);
  document.body.classList.toggle('practice', practice);
  document.body.classList.toggle('playing', practice && !!s.running);
  setSongTitle($('trackTitle'),s.p.title);
  if (desktop) updateDesktopScene(practice);
  $('artist').textContent = s.p.artist;
  const grouped = s.p.songId || library?.groups?.get(s.p.libraryKey)?.length > 1;
  if (!s.running && practice && !library?.visible) {
    $('difficulty').textContent = (grouped ? s.p.version + ' · ' : '') + currentRating().toFixed(2) + ' ★';
  } else if (!practice) $('difficulty').textContent = grouped ? s.p.version : '';
  $('wEnd').textContent = fmt(s.duration);
  $('pointNav').replaceChildren(...s.p.points.map((p, i) => {
    const b = document.createElement('button');
    b.className = 'timingJump';
    const time = document.createElement('time'), bpm = document.createElement('span');
    time.textContent = fmt(p.t, true);
    bpm.textContent = +(60000 / p.beat).toFixed(2) + ' BPM';
    b.append(time, bpm);
    b.title = 'Seek to timing point ' + (i + 1);
    b.onclick = () => seek(p.t);
    return b;
  }));
  $('waveAxis').replaceChildren(...Array.from({length: 5}, (_, i) => {
    const el = document.createElement('span');
    el.textContent = fmt(s.duration * i / 4);
    return el
  }));
  wave.setAttribute('aria-valuemax', Math.ceil(s.duration / 1000));
  $('editorTab').classList.toggle('active', s.mode === 'edit');
  $('playTab').classList.toggle('active', s.mode === 'practice');
  $('pageTitle').textContent = desktop && practice ? (suspendedPractice && s.pos < s.duration-1 ? 'Paused' : '4K') : (practice ? '4K / Gameplay' : '4K / Beatmap editor');
  document.title = library?.visible ? 'Song select · Tap4K' : practice ? s.p.title + ' · Tap4K' : 'Tap4K · Beatmap editor';
  $('editorTab').setAttribute('aria-pressed', !practice);
  $('playTab').setAttribute('aria-pressed', practice);
  $('editorControls').hidden = practice;
  $('hud').hidden = !practice;
  $('errorMeter').hidden = !practice || !prefs.showErrorMeter;
  document.body.classList.toggle('keep-meter-space', prefs.showErrorMeter);
  $('editorTrim').hidden = !media || !!media.archive || !!media.chartPath || bundledSongs.has(s.p.songId || s.p.libraryKey);
  updateSectionControls();
  $('toolset').hidden = practice;
  $('record').hidden = practice;
  $('overwriteControl').hidden = practice;
  $('overwrite').checked = prefs.overwrite;
  $('metro').hidden = practice;
  $('modechip').hidden = s.running !== 'record';
  $('modechip').textContent = 'Recording';
  $('play').innerHTML = '<i data-i="' + (s.running ? 'pause' : 'play') + '"></i><span>' +
      (s.running ? 'Pause' : 'Play') + '</span>';
  icons($('play'));
  $('record').classList.toggle('active', s.running === 'record');
  $('record').querySelector('span').textContent = s.running === 'record' ? 'Stop' : 'Record';
  $('smart').classList.toggle('on', prefs.smart);
  $('smart').setAttribute('aria-checked', prefs.smart);
  $('highlightLine').classList.toggle('on', prefs.highlightLine);
  $('highlightLine').setAttribute('aria-checked', prefs.highlightLine);
  setDropdownValue($('division'), prefs.div);
  for (const button of $('rateBar').children) {
    button.setAttribute('aria-pressed', Number(button.value) === prefs.rate);
    button.disabled = !!leadStart;
  }
  $('speed').value = prefs.speed;
  $('speedRead').textContent = Number(prefs.speed).toFixed(1) + '×';
  paintRange($('speed'));
  const testing = s.running === 'timing';
  $('testBpm').textContent = testing ? 'Stop BPM test' : 'Test BPM';
  $('testBpm').setAttribute('aria-pressed', testing);
  $('timingNudges').hidden = !testing;
  $('metro').classList.toggle('on', s.metro || testing);
  $('metro').setAttribute('aria-pressed', s.metro || testing);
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
    notes: structuredClone(s.p.notes), points: structuredClone(s.p.points),
    selected: s.selected, sectionIds: new Set(s.sectionIds)
  }
}
function remember(before) {
  history.push(before);
  if (history.length > 100) history.shift();
  future = [];
}
function commit(before) {
  remember(before);
  s.p.notes.sort((a, b) => a.t - b.t || a.lane - b.lane);
  syncSectionRange();
  invalidateChart(s.p);
  ratedChart = null;
  schedule();
  refresh()
}
function revert(from, to) {
  if (!from.length || s.running) return;
  to.push(snapshot());
  const {notes, points, selected, sectionIds} = from.pop();
  Object.assign(s.p, {notes, points});
  clearSection();
  s.selected = selected;
  s.sectionIds = sectionIds;
  syncSectionRange();
  invalidateChart(s.p);
  ratedChart = null;
  schedule();
  refresh()
}
function schedule(withMedia = false) {
  if (!media) return;
  mediaDirty ||= withMedia;
  $('saveText').textContent = 'Saving';
  const version = ++saveRev;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flush(version), 220)
}
function flush(version = saveRev, force = false) {
  if (!media || initial) return;
  clearTimeout(saveTimer);
  const p = structuredClone(s.p);
  delete p._velocity;
  const key = p.libraryKey;
  const summary = songSummary(key, p, s.duration, media.artwork || bundledSongs.get(p.songId || key)?.artwork, currentRating());
  const chart = {version: 1, p, pos: now(), mode: s.mode, peaks: s.peaks};
  const assets=media;
  saveChain=saveChain.then(async()=>{
    if(version!==saveRev || assets!==media) return;
    const withMedia=mediaDirty;
    mediaDirty=false;
    try {
      await persist(chart,withMedia||force?assets:undefined,summary,true,{force,fallbackMedia:assets});
      if(force) {
        const saved=await restore(key);
        if(saved?.chart?.p?.libraryKey!==key || !saved.media?.blob || saved.media.blob.size!==assets.blob.size || JSON.stringify(saved.chart.p.notes)!==JSON.stringify(p.notes) ||
            JSON.stringify(saved.chart.p.points)!==JSON.stringify(p.points))
          throw Error('The saved difficulty could not be verified.');
      }
      if(version===saveRev) {saveError=null;$('saveText').textContent='Saved locally';}
    } catch(error) {
      if(assets===media) mediaDirty ||= withMedia;
      if(version===saveRev) {
        saveError=error || Error('The local storage transaction failed.');
        $('saveText').textContent='Save failed';
        msg('Could not save this difficulty. '+(desktop?'Use Save & return to retry.':saveError.message));
      }
    }
  });
}
async function prepareAssets(m, p) {
  const next = await loadMediaAssets(m, p, audio().ctx);
  if (assets.cover) URL.revokeObjectURL(assets.cover);
  assets = next;
  if (assets.cover && !m.artwork) {
    try {
      const img = new Image();
      img.src = assets.cover;
      await img.decode();
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 480 / Math.max(img.width,img.height));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      m.artwork = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',.78));
    } catch {}
  }
  $('cover').src = assets.cover || bundledSongs.get(p.songId || p.libraryKey)?.artwork ||
      (p.demo ? './assets/cover.svg' : './assets/unmapped-cover.svg');
  $('cover').alt = assets.cover ? 'Beatmap artwork' : 'Track artwork';
}
const recordingPreviews = new Set();
function mappedSound(n, when) {
  const {names, volume} = sampleNames(n, s.p);
  names.forEach((name, i) => {
    const custom = assets.samples.get(name.replace(/\\/g, '/').toLowerCase());
    const voice = sound.sample(
        custom ||
            sound.kitBuffer(i === 0 ? prefs.kit : (name.includes('whistle') ? 'Glass' : 'Rim')),
        volume * (i === 0 ? 1 : .65), when);
    if (s.running === 'record') recordingPreviews.add(voice);
  })
}
function setProject(p, m, b, peaks, pos, mode = 'edit') {
  pause(false);
  p.libraryKey ||= p.demo ? 'violet-horizon' : id();
  clearSection();
  s.p = p;
  media = m;
  saveError=null;
  buffer = b;
  s.duration = b.duration * 1000;
  s.peaks = peaks;
  s.pos = clamp(pos, 0, s.duration);
  history = [];
  future = [];
  s.selected = null;
  s.ghost = null;
  s.mode = mode;
  suspendedPractice = false;
  s.judged.clear();
  resetScore();
  refresh()
}
function resetScore() {
  score = {count: 0, sum: 0, combo: 0, maxCombo: 0, score: 0, bonus: 100, totalRaw: 0, counts: {}};
  run = null;
  pausedHoldKeys = [];
  meter.reset(hitWindows(s.p.od), s.p.notes.some(n => n.end != null));
  s.playFrom = null;
  $('combo').textContent = '';
  s.judged.clear();
  $('feedback').textContent = '';
  stats()
}
function initRun(start) {
  resetScore();
  s.playFrom = start;
  const lanes = labels.map(
      (_, l) => s.p.notes.filter(n => n.lane === l && n.t >= start - 2).sort((a, b) => a.t - b.t));
  run = {
    id: id(),
    lanes,
    rates: new Set([prefs.rate]),
    missWindow: hitWindows(s.p.od)[5],
    total: lanes.flat().reduce((sum, n) => sum + (n.end == null ? 1 : 2), 0),
    introEnd: start === 0 ? introSkipTime(lanes, prefs.rate, prefs.speed, s.duration) : 0,
    index: [0, 0, 0, 0],
    holds: new Map()
  };
}
function introSkipTime(lanes, rate, speed, duration) {
  const first = Math.min(...lanes.map(notes => notes[0]?.t ?? Infinity));
  if (first >= duration) return 0;
  const target = first - Math.max(2000, 1350 / speed) * rate;
  return target >= 2000 * rate ? target : 0;
}
function canSkipIntro(time) {
  return s.running === 'practice' && run?.introEnd > 0 && time < run.introEnd - 250 * prefs.rate;
}
function skipIntro() {
  if (!canSkipIntro(chartClock())) return;
  const target = run.introEnd;
  sound.start(buffer, target, prefs.rate);
  s.pos = target;
  run.introEnd = 0;
  leadStart = null;
  $('feedback').textContent = '';
  $('skipIntro').hidden = true;
  timeUI(target);
  dirty = true;
}
$('skipIntro').onclick = skipIntro;
function judge(g, error) {
  if (Number.isFinite(error)) meter.add(error);
  score.count++;
  score.sum += pointsFor[g];
  score.combo = g === 'MISS' ? 0 : score.combo + 1;
  score.maxCombo = Math.max(score.maxCombo, score.combo);
  addPracticeScore(score, g, run.total);
  score.counts[g] = (score.counts[g] || 0) + 1;
  $('feedback').textContent = g;
  $('feedback').style.color = {MAX:'#d2f6ff','300':'#adede2','200':'#b1dbab',
                               '100':'#ffe09f','50':'#eebaa2',MISS:'#ff92b2'}[g];
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => {
    $('feedback').textContent = '';
  }, 480);
  stats()
}
function finishLane(l, n, g, error) {
  judge(g, error);
  s.judged.add(n.id);
  run.index[l]++;
  run.holds.delete(l)
}
function progressPlay(t) {
  const limit = run.missWindow * prefs.rate;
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
        limit = run.missWindow * prefs.rate;
  if (!n || Math.abs(t - n.t) > limit) return;
  const g = grade((t - n.t) / prefs.rate, s.p.od);
  if (n.end != null) {
    judge(g, (t - n.t) / prefs.rate);
    run.holds.set(l, {n, down: true, broken: g === 'MISS'})
  } else
    finishLane(l, n, g, (t - n.t) / prefs.rate);
  return n;
}
function playRelease(l, t) {
  const h = run.holds.get(l);
  if (!h || !h.down) return;
  h.down = false;
  const limit = run.missWindow * prefs.rate;
  if (t < h.n.end - limit * 1.5) {
    h.broken = true;
    return
  }
  let g = grade((t - h.n.end) / (1.5 * prefs.rate), s.p.od);
  if (h.broken && g !== 'MISS') g = '50';
  finishLane(l, h.n, g, (t - h.n.end) / prefs.rate);
}
let suspendedPractice = false, leadStart = null, displayCount = null;
let overwritePass = null;
function beginOverwrite(start) {
  for (const voice of recordingPreviews) {
    voice.stop();
    voice.disconnect();
  }
  recordingPreviews.clear();
  const original = [...s.p.notes].sort((a,b) => a.t - b.t);
  const crossingHolds = original.filter(n => n.t < start && n.end > start);
  overwritePass = {start, original, crossingHolds, next:partitionPoint(original, n => n.t < start), changed:false};
}
function setOverwriteNotes(notes) {
  if (!overwritePass.changed) {
    remember(snapshot());
    overwritePass.changed = true;
  }
  s.p.notes = notes;
  if (s.selected && !notes.some(n => n.id === s.selected)) s.selected = null;
  syncSectionRange();
  invalidateChart(s.p);
  ratedChart = null;
  stats();
  schedule();
  dirty = true;
}
function advanceOverwrite(time) {
  const pass = overwritePass;
  if (!pass || time <= pass.start) return;
  const from = pass.next;
  while (pass.next < pass.original.length && pass.original[pass.next].t <= time) pass.next++;
  if (from === pass.next) return;
  const passed = new Set(pass.original.slice(from, pass.next));
  setOverwriteNotes(s.p.notes.filter(note => !passed.has(note)));
}
function captureOverwrite(note, pressedAt, releasedAt) {
  advanceOverwrite(releasedAt);
  const pass = overwritePass;
  // Keep snapping inside the punch-in boundary. A held key may have started before it.
  if (pressedAt >= pass.start) note.t = Math.max(note.t, Math.ceil(pass.start));
  let notes = s.p.notes;
  for (let i = pass.next; i < pass.original.length; i++) {
    const next = pass.original[i];
    if (next.t > (note.end ?? note.t)) break;
    if (next.lane !== note.lane) continue;
    // A snap can round forward into an untouched note just after punch-out.
    if (note.t >= next.t) note.t = Math.floor(releasedAt);
    if (note.end != null) note.end = Math.min(note.end, next.t);
    break;
  }
  if (note.end != null && note.end <= note.t) note.end = null;
  const crossing = pass.crossingHolds.find(n => n.lane === note.lane && n.t < note.t && n.end > note.t);
  if (crossing && notes.includes(crossing))
    notes = notes.map(n => n === crossing ? {...n, end:note.t} : n);
  if (collision(note, notes)) { msg('This lane already has a note here.'); return; }
  setOverwriteNotes([...notes, note].sort((a,b) => a.t - b.t || a.lane - b.lane));
}
async function start(kind) {
  if (starting || busy || !buffer || library?.visible || pauseScreen.open) return;
  if ((kind === 'practice') !== (s.mode === 'practice')) return;
  if (s.running === kind) {
    pause();
    return
  }
  if (s.running) pause();
  if (rangeGesture) clearSection();
  sectionAction = null;
  starting = true;
  try {
    await audio().unlock();
    if (document.hidden) return;
    if (s.pos >= s.duration - 20) {
      s.pos = 0;
      suspendedPractice = false
    }
    const freshRun = kind === 'practice' && (!suspendedPractice || !run);
    if (freshRun) initRun(s.pos);
    suspendedPractice = false;
    previewNotes = [...s.p.notes].sort((a, b) => a.t - b.t);
    previewIndex = previewNotes.findIndex(n => n.t >= s.pos);
    if (previewIndex < 0) previewIndex = previewNotes.length;
    scheduledClicks.clear();
    clickFloor = -Infinity;
    nextMetro = null;
    const rate = prefs.rate,
          lead = (kind === 'practice' || kind === 'record') && prefs.countIn ? section(s.pos, s.p.points) : null;
    leadStart = lead ? {pos: s.pos, beat: lead.beat} : null;
    displayCount = null;
    const delay = lead ? lead.beat * lead.meter / 1000 / rate + Math.max(0, -prefs.universalOffset / 1000) :
                         (freshRun ? 1.1 : 0);
    sound.start(buffer, s.pos, rate, delay, kind === 'timing');
    if (lead) {
      for (let i = lead.meter; i > 0; i--)
        sound.sound('Rim', i === 1, sound.timeForNote(s.pos - i * lead.beat));
    }
    recordHints.clear();
    recentAttacks.length = 0;
    lastChord = null;
    s.running = kind;
    if (kind === 'record' && prefs.overwrite) beginOverwrite(s.pos);
    s.pressed.clear();
    for (const key of pausedHoldKeys) {
      const hold = run?.holds.get(prefs.mirror ? 3-key : key);
      if (kind === 'practice' && hold && keyboardDown.has(key)) {
        hold.down = true;
        s.pressed.set(key, s.pos);
      }
    }
    pausedHoldKeys = [];
    syncKeys();
    refresh()
  } catch (e) {
    msg(e.message)
  } finally {
    starting = false
  }
}
function pause(save = true) {
  if (!s.running) return;
  const clock = chartClock(), t = leadStart ? leadStart.pos : now(), was = s.running;
  if (overwritePass) advanceOverwrite(clamp(sound.musicPosition(clock), 0, s.duration));
  leadStart = null;
  if (was === 'practice') {
    pausedHoldKeys = [...s.pressed.keys()].filter(key =>
      keyboardDown.has(key) && run.holds.get(prefs.mirror ? 3-key : key)?.down);
    for (const hold of run.holds.values()) hold.down = false
  } else
    for (const l of [...s.pressed.keys()]) release(l, clock, true);
  overwritePass = null;
  recordingPreviews.clear();
  s.pos = t;
  s.running = '';
  $('skipIntro').hidden = true;
  sound.stop();
  suspendedPractice = was === 'practice';
  s.pressed.clear();
  syncKeys();
  if (save) schedule();
  refresh()
}
function openPauseMenu() {
  if (s.running !== 'practice' || pauseScreen.open || dialog.open) return;
  pause();
  const accuracy = score.count ? (100 * score.sum / score.count / 300).toFixed(2) : '100.00';
  pauseScreen.show(s.p.title, fmt(s.pos) + ' / ' + fmt(s.duration) + '  ·  ' + accuracy + '%',
                   clamp(s.pos / s.duration, 0, 1));
}
function seek(t) {
  clearSuggestionCursor();
  clearProposal();
  pause(false);
  s.pos = clamp(t, 0, s.duration);
  suspendedPractice = false;
  resetScore();
  s.selected = null;
  dirty = true;
  timeUI(s.pos);
  if (!initial) schedule()
}
function setPlaybackRate(rate) {
  if (rate === prefs.rate || !playbackRates.includes(rate) || leadStart) return;
  if (s.running) {
    const chartTime = sound.offset + (sound.ctx.currentTime-sound.anchor)*1000*sound.rate;
    const mediaTime = sound.musicPosition(chartTime);
    // Re-anchor at the same audible sample using the new chart-to-audio rate.
    const start = mediaTime + prefs.universalOffset*rate;
    sound.start(buffer, start, rate, 0, s.running === 'timing');
    previewIndex = partitionPoint(previewNotes, n => n.t < mediaTime);
    scheduledClicks.clear();
    clickFloor = -Infinity;
    nextMetro = null;
  }
  if (s.mode === 'practice' && run && (s.running || suspendedPractice)) {
    run.rates.add(rate);
    if (run.introEnd) run.introEnd = introSkipTime(run.lanes, rate, prefs.speed, s.duration);
  }
  prefs.rate = rate;
  pref();
}
playbackRates.forEach((rate,i) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.value = rate;
  button.textContent = rateLabels[i];
  button.onclick = () => setPlaybackRate(rate);
  $('rateBar').append(button);
});
let resumeAfterScrub = '';
songSeek.oninput = () => {
  resumeAfterScrub ||= s.running;
  seek(Number(songSeek.value));
};
songSeek.onchange = () => {
  const resume = resumeAfterScrub;
  resumeAfterScrub = '';
  if (resume && s.pos < s.duration) start(resume);
};
songSeek.onpointerup = () => songSeek.blur();
songSeek.onwheel = e => {
  if (busy || e.ctrlKey) return;
  e.preventDefault();
  const delta = e.deltaX || e.deltaY;
  seek(now() + delta*(e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 500 : 5));
};
function press(l, stamp) {
  if (library?.visible || busy || dialog.open || pauseScreen.open || s.pressed.has(l)) return;
  let t = chartClock(stamp);
  if (leadStart && (s.running !== 'record' || sound.musicPosition(t) < leadStart.pos)) return;
  if (s.running === 'record') {
    t = clamp(sound.musicPosition(t), 0, s.duration);
    const chordWindow = Math.min(20, section(t, s.p.points).beat / 32);
    if (lastChord && !lastChord.lanes.has(l) && Math.abs(stamp - lastChord.stamp) <= chordWindow) {
      t = lastChord.t;
      lastChord.lanes.add(l);
    } else {
      lastChord = {t, stamp, lanes:new Set([l]), hint:recordingDivision(t, s.p.points, recentAttacks)};
      recentAttacks.push(t);
      if (recentAttacks.length > 8) recentAttacks.shift();
    }
    recordHints.set(l, lastChord.hint);
  }
  s.pressed.set(l, t);
  syncKeys();
  const n = s.running === 'practice' ? playPress(prefs.mirror ? 3 - l : l, t) : null;
  if (sound?.ctx.state === 'running') {
    const when = sound.tapTime(stamp);
    if (n) mappedSound(n, when);
    else sound.sound(prefs.kit, false, when)
  }
  dirty = true;
}
function release(l, time, absolute = false) {
  if (!s.pressed.has(l)) return;
  const a = s.pressed.get(l);
  let t = absolute ? time : chartClock(time);
  if (s.running === 'record') t = clamp(sound.musicPosition(t), 0, s.duration);
  const hint = recordHints.get(l);
  recordHints.delete(l);
  s.pressed.delete(l);
  syncKeys();
  if (s.running === 'record') {
    const n = recorded(l, a, t, prefs.threshold, s.p.points, gridMode(), s.duration, hint);
    if (overwritePass) captureOverwrite(n, a, t);
    else if (!collision(n, s.p.notes)) {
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
  sectionAction = null;
  s.mode = m;
  suspendedPractice = false;
  resetScore();
  s.selected = null;
  refresh()
}
function judgementRows(counts) {
  return ['MAX', '300', '200', '100', '50', 'MISS'].map(g =>
    '<div class="resultCell"><small>' + g + '</small><strong>' + (counts[g] || 0) + '</strong></div>'
  ).join('');
}
function showLocalScores() {
  if (!library.visible || $('songScores').disabled || !library.completedPlays.length) return;
  const grades = ['—','D','C','B','A','S','SS'];
  const ranked = [...library.completedPlays].sort((a,b) => b.score - a.score ||
      grades.indexOf(maniaRank(b.accuracy)) - grades.indexOf(maniaRank(a.accuracy)) || b.playedAt - a.playedAt);
  modal('Local scores','<div id="scoreList"></div>');
  const list = $('scoreList');
  const dateFormat = new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
  const rows = ranked.map((play,index) => {
    const row = document.createElement('details');
    row.className = 'local-play';
    row.name = 'local-scores';
    row.open = index === 0;
    const grade = maniaRank(play.accuracy);
    const accuracy = play.accuracy == null ? '—' : play.accuracy.toFixed(2) + '%';
    const rates = (play.rates ?? [play.rate]).map(rate => rate + '×').join(' / ');
    const settings = [play.difficulty, rates, play.mirror && 'Mirror',
                      play.start > 0 && 'From ' + fmt(play.start)].filter(Boolean);
    row.innerHTML = '<summary><span class="play-rank">#' + (index+1) + '</span><b>' +
        play.score.toLocaleString() + ' pts</b><span class="play-grade" aria-label="Grade ' + grade + '">' +
        grade + '</span><time datetime="' + new Date(play.playedAt).toISOString() + '">' +
        esc(dateFormat.format(play.playedAt)) + '</time></summary><p>' + accuracy + ' accuracy · Max combo ' +
        play.maxCombo + '× · ' + esc(settings.join(' · ')) + '</p><div class="resultsGrid">' +
        judgementRows(play.counts) + '</div>';
    return {row,date:play.playedAt};
  });
  function sort(byDate) {
    $('sortScore').setAttribute('aria-pressed', !byDate);
    $('sortDate').setAttribute('aria-pressed', byDate);
    const sorted = byDate ? [...rows].sort((a,b) => b.date-a.date) : rows;
    list.replaceChildren(...sorted.map(item => item.row));
    list.scrollTop = 0;
  }
  $('sortScore').onclick = () => sort(false);
  $('sortDate').onclick = () => sort(true);
  sort(false);
}
function showResults() {
  const play = {
    id: run.id, songKey: s.p.libraryKey, playedAt: Date.now(), difficulty: s.p.version,
    rate: prefs.rate, rates: [...run.rates], mirror: prefs.mirror, start: s.playFrom, score: score.score,
    accuracy: score.count ? 100 * score.sum / (300 * score.count) : null,
    maxCombo: score.maxCombo, counts: {...score.counts}
  };
  pendingPlay = savePlay(play).catch(() => msg('This score could not be saved locally.'));
  const rows = judgementRows(play.counts);
  modal(
      'Results',
      '<div class="result-top"><div class="resultHead result-rank"><strong id="finalGrade">' + maniaRank(play.accuracy) +
          '</strong><span>Grade</span></div><div class="resultHead"><strong>' + (play.accuracy == null ? '—' : play.accuracy.toFixed(2) + '%') +
          '</strong><span>Accuracy</span></div></div><div class="row"><span>' + score.score +
          ' points</span><span>' + score.maxCombo +
          ' max combo</span></div><div class="resultsGrid">' + rows +
          '</div><div class="row"><button class="btn bright" id="retry"><i data-i="retry"></i>Retry</button>' +
          (desktop ? '<button class="btn" id="resultSongs"><i data-i="songStack"></i>Song select</button>' : '') + '</div>');
  let retrying = false;
  if (desktop) dialog.addEventListener('close', () => {
    if (!retrying) showSongSelect();
  }, {once: true});
  if ($('resultSongs')) $('resultSongs').onclick = () => dialog.close();
  $('retry').onclick = () => {
    retrying = true;
    dialog.close();
    seek(0);
    start('practice')
  };
}
let rangeGesture = null, sectionAction = null, suggestionIndex = null;
const suggestedGroups = new Map(), spacedGroups = new Map();
function clearProposal() {
  if (!s.proposal) return;
  s.proposal = null;
  dirty = true;
}
function previewProposal(plan, fromList = false) {
  if (!plan) { clearProposal(); return; }
  if (s.proposal?.plan === plan && s.proposal.fromList === fromList) return;
  let position;
  if (fromList) {
    const g = geometry(grid,s,s.pos), y = g.y(plan.time);
    if (y < 15 || y > g.hit-15) position = Math.max(0,plan.time-section(plan.time,s.p.points).beat/2);
  }
  s.proposal = {plan, fromList, position};
  dirty = true;
}
function applyProposal(plan) {
  if (s.running || s.mode !== 'edit') return;
  const moves = new Map(plan.moves.map(n => [n.id,n]));
  const before = snapshot();
  clearProposal();
  s.p.notes = s.p.notes.map(n => moves.get(n.id) ?? n);
  commit(before);
}
let suggestionCursor = null;
function clearSuggestionCursor() {
  suggestionCursor?.row.removeAttribute('aria-current');
  suggestionCursor = null;
}
function suggestionNavigationActive() {
  return s.mode === 'edit' && !s.running && (prefs.suggestAlign || prefs.suggestSpacing);
}
function jumpToSuggestion(forward) {
  const list = $(prefs.suggestAlign ? 'suggestionList' : 'spacingList');
  const rows = list.children;
  if (!rows.length) { msg('No suggestions at this tolerance.'); return; }
  const current = suggestionCursor && s.pos === suggestionCursor.position;
  const time = current ? suggestionCursor.time : s.pos;
  // Include the playhead on the first jump. Subsequent jumps use the group time
  // because the viewport starts slightly earlier to leave the notes visible.
  const includeEqualInPrefix = forward ? !!current : !current;
  const index = partitionPoint(rows, row => {
    const t = Number(row.dataset.time);
    return t < time || (includeEqualInPrefix && t === time);
  });
  const destination = forward ? index : index-1;
  const row = rows[(destination+rows.length)%rows.length];
  row.firstElementChild.click();
  row.scrollIntoView({block:'nearest',inline:'nearest'});
}
function suggestionRow(plan, label, action) {
  const row = document.createElement('div'), preview = document.createElement('button');
  const apply = document.createElement('button');
  row.dataset.time = plan.time;
  row.className = plan.spacing ? 'suggested-run' : 'suggested-chord';
  preview.textContent = label;
  preview.title = 'Show notes on the chart';
  apply.textContent = action;
  apply.setAttribute('aria-label', action + ' · ' + label);
  function selectGroup() {
    clearSection();
    s.sectionIds = new Set(plan.moves.map(n => n.id));
    seek(plan.time-Math.min(400,section(plan.time,s.p.points).beat/2));
    syncSectionRange();
    chooseTool('select');
    suggestionCursor = {row,time:plan.time,position:s.pos};
    row.setAttribute('aria-current','true');
  }
  preview.onclick = () => { selectGroup(); previewProposal(plan,true); };
  apply.onclick = () => { selectGroup(); applyProposal(plan); };
  row.onpointerenter = row.onfocusin = () => previewProposal(plan,true);
  row.onpointerleave = clearProposal;
  row.onfocusout = e => { if (!row.contains(e.relatedTarget)) clearProposal(); };
  row.append(preview,apply);
  return row;
}
function clearSection() {
  clearSuggestionCursor();
  s.sectionIds.clear();
  s.sectionRange = rangeGesture = null;
  sectionAction = null;
  if (s.tool === 'range') s.tool = 'select';
}
function syncSectionRange() {
  if (!s.sectionIds.size) return;
  const heads = s.p.notes.filter(n => s.sectionIds.has(n.id));
  s.sectionIds = new Set(heads.map(n => n.id));
  s.sectionRange = heads.length ? [heads[0].t, heads.at(-1).t] : null;
}
function updateSectionControls() {
  updateAlignmentSuggestions();
  const count = s.sectionIds.size;
  const aligning = sectionAction === 'align';
  $('sectionEdit').hidden = s.mode !== 'edit' || !!s.running || (!count && s.tool !== 'range');
  for (const id of ['earlierBeat','laterBeat','placeSection','clearSection']) $(id).hidden = !count || aligning;
  $('alignment').hidden = s.mode !== 'edit' || !!s.running || !s.p.notes.length;
  $('alignSection').setAttribute('aria-pressed', aligning);
  $('alignGrid').hidden = !aligning;
  $('applyQuantize').textContent = count ? 'Snap selection' : 'Snap all notes';
  grid.style.cursor = sectionAction || s.tool !== 'select' ? 'crosshair' : 'default';
  $('alignHint').textContent = count ? 'Click a target note or choose a note value.' : 'Choose a note value for the entire beatmap.';
  $('sectionInfo').textContent = sectionAction === 'place' ? 'Click a grid line for the first selected note.' :
      s.tool === 'range' ? 'Drag to select. Hold near a grid edge to scroll.' : count ? count + (count === 1 ? ' note selected' : ' notes selected') : '';
}
function updateAlignmentSuggestions() {
  const available = s.mode === 'edit' && !s.running && !library?.visible;
  const direct = available && s.tool === 'select' && !sectionAction;
  const chords = $('suggestionList'), runs = $('spacingList');
  for (const [key,list,setting] of [['suggestAlign',chords,'alignmentTolerance'],
                                     ['suggestSpacing',runs,'spacingTolerance']]) {
    $(key).setAttribute('aria-checked',prefs[key]);
    $(key).classList.toggle('on',prefs[key]);
    list.hidden = !available || !prefs[key];
    const input = $(setting);
    input.closest('.tolerance').hidden = list.hidden;
    if (document.activeElement !== input) input.value = prefs[setting];
  }
  s.suggestedAnchors = direct && prefs.suggestAlign ? suggestedGroups : null;
  s.spacingAnchors = direct && prefs.suggestSpacing ? spacedGroups : null;
  clearProposal();
  if (chords.hidden && runs.hidden) return;
  const index = chartIndex(s.p);
  if (index === suggestionIndex) return;
  suggestionIndex = index;
  suggestedGroups.clear();
  spacedGroups.clear();
  if (!chords.hidden) {
    const rows = alignmentSuggestions(s.p,s.duration,prefs.alignmentTolerance).map(({group,anchors,target,spread}) => {
      for (const anchor of anchors) {
        const plan = {time:anchor.t,moves:group.map(edge => endpointMove(edge,anchor.t))};
        suggestedGroups.set(anchor.id+(anchor.tail ? ':end' : ':start'),plan);
      }
      const plan = suggestedGroups.get(target.id+(target.tail ? ':end' : ':start'));
      const lanes = group.map(n=>labels[n.lane]).sort().join('');
      return suggestionRow(plan,fmt(target.t,true)+' · '+lanes+' · '+spread+' ms','Align');
    });
    chords.replaceChildren(...rows);
    if (!rows.length) chords.textContent = 'No nearby notes.';
  }
  if (!runs.hidden) {
    const rows = spacingSuggestions(s.p,s.duration,prefs.spacingTolerance).map(run => {
      run.spacing = true;
      for (const note of run.moves) spacedGroups.set(note.id,run);
      return suggestionRow(run,fmt(run.time,true)+' · '+run.label+' · '+run.moves.length+' notes','Space evenly');
    });
    runs.replaceChildren(...rows);
    if (!rows.length) runs.textContent = 'No uneven runs.';
  }
}
for (const setting of ['alignmentTolerance','spacingTolerance']) {
  const input = $(setting);
  input.oninput = () => {
    if (!input.value || !input.validity.valid) return;
    prefs[setting] = input.valueAsNumber;
    suggestionIndex = null;
    pref();
  };
  input.onblur = () => { input.value = prefs[setting]; };
}
for (const key of ['suggestAlign','suggestSpacing']) $(key).onclick = () => {
  clearSuggestionCursor();
  prefs[key] = !prefs[key];
  if (prefs[key]) prefs[key === 'suggestAlign' ? 'suggestSpacing' : 'suggestAlign'] = false;
  suggestionIndex = null;
  if (prefs[key]) chooseTool('select');
  pref();
};
function moveSection(options, ids = s.sectionIds) {
  if (s.running || s.mode !== 'edit' || (!options.divisor && !ids.size)) return;
  try {
    let moved;
    if (options.divisor)
      moved = quantizeNotes(s.p.notes, ids.size ? ids : null, s.p.points, options.divisor, s.duration);
    else if (options.line)
      moved = moveToBeatLine(s.p.notes, ids, s.p.points, prefs.div, options.line, s.duration);
    else if (options.alignTo)
      moved = alignNotes(s.p.notes, ids, options.alignTo, s.duration);
    else moved = shiftSection(s.p.notes, ids, s.p.points, s.duration, options);
    sectionAction = null;
    if (moved === s.p.notes) { updateSectionControls(); msg('Notes are already aligned.'); return; }
    const before = snapshot();
    s.p.notes = moved;
    commit(before);
  } catch (error) { msg(error.message); }
}
$('earlierBeat').onclick = () => moveSection({beats:-1});
$('laterBeat').onclick = () => moveSection({beats:1});
function toggleSectionAction(action) {
  if (action === 'align' && !s.sectionIds.size && s.selected) {
    s.sectionIds.add(s.selected);
    s.selected = null;
    syncSectionRange();
  }
  sectionAction = sectionAction === action ? null : action;
  updateSectionControls();
  grid.focus();
}
$('placeSection').onclick = () => toggleSectionAction('place');
$('alignSection').onclick = () => toggleSectionAction('align');
$('applyQuantize').onclick = () => moveSection({divisor:Number($('alignDivision').value)});
function previewQuantize() {
  if (sectionAction!=='align') return;
  try {
    const notes = quantizeNotes(s.p.notes,s.sectionIds.size ? s.sectionIds : null,
        s.p.points,Number($('alignDivision').value),s.duration);
    const originals = new Set(s.p.notes);
    previewProposal({moves:notes.filter(n=>!originals.has(n))});
  } catch { clearProposal(); }
}
$('applyQuantize').onpointerenter = $('applyQuantize').onfocus = previewQuantize;
$('applyQuantize').onpointerleave = $('applyQuantize').onblur = clearProposal;
$('alignDivision').onchange = previewQuantize;
$('clearSection').onclick = () => { clearSection(); refresh(); };
function rangeTime(event, canvas) {
  const pt = localXY(event, canvas);
  if (canvas === wave) return clamp(pt.x / wave.clientWidth * s.duration, 0, s.duration);
  const geo = geometry(grid, s, s.pos);
  return clamp(geo.time(clamp(pt.y, 0, geo.hit)), 0, s.duration);
}
function beginRange(event, canvas, fromEmptyLane = false) {
  if (!fromEmptyLane && s.tool !== 'range' && !event.shiftKey) return false;
  const anchor = rangeTime(event, canvas);
  rangeGesture = {canvas, anchor, pointer:event.pointerId, startY:event.clientY,
                  clientY:event.clientY, moved:false, fromEmptyLane, origin:s.pos,
                  lastFrame:performance.now(), direction:0, edgeSeconds:0};
  s.sectionRange = [anchor,anchor];
  s.sectionIds.clear();
  sectionAction = null;
  s.selected = null;
  canvas.setPointerCapture(event.pointerId);
  dirty = true;
  return true;
}
function setRangeEnd(time) {
  const anchor = rangeGesture.anchor;
  s.sectionRange = [Math.min(time,anchor), Math.max(time,anchor)];
  dirty = true;
}
function editorScrollGain(seconds) {
  // Match the selection drag ramp: reach maximum speed after three seconds.
  return 1 + Math.min(seconds, 3) * (1.5 / .55);
}
function scrollSelectingGrid(frameTime) {
  const gesture = rangeGesture;
  if (gesture?.canvas !== grid || !gesture.moved) return;
  const dt = clamp((frameTime - gesture.lastFrame) / 1000, 0, .05);
  gesture.lastFrame = frameTime;
  const geo = geometry(grid, s, s.pos), y = gesture.clientY - grid.getBoundingClientRect().top;
  const band = Math.min(64, geo.hit * .15);
  if (band <= 0) return;
  // Downscroll: the top reveals later notes, the judgement line reveals earlier ones.
  const depth = clamp((band-y)/band, 0, 1) - clamp((y-geo.hit+band)/band, 0, 1);
  const direction = Math.sign(depth);
  if (gesture.direction !== direction) {
    gesture.edgeSeconds = 0;
    gesture.direction = direction;
  }
  if (!direction) return;
  gesture.edgeSeconds += dt;
  const screensPerSecond = .55 * editorScrollGain(gesture.edgeSeconds);
  const distance = geo.hit * depth * screensPerSecond * dt;
  const next = clamp(geo.time(geo.hit-distance), 0, s.duration);
  if (next === s.pos) return;
  s.pos = next;
  const updated = geometry(grid, s, next);
  setRangeEnd(clamp(updated.time(clamp(y, 0, updated.hit)), 0, s.duration));
}
function extendRange(event, canvas, finish = false) {
  if (rangeGesture?.canvas !== canvas || rangeGesture.pointer !== event.pointerId) return false;
  const gesture = rangeGesture;
  gesture.clientY = event.clientY;
  if (Math.abs(event.clientY-gesture.startY) >= 3) gesture.moved = true;
  if (gesture.fromEmptyLane && !gesture.moved) {
    if (finish) { clearSection(); updateSectionControls(); dirty = true; }
    return true;
  }
  setRangeEnd(rangeTime(event, canvas));
  if (finish) {
    if (gesture.origin !== s.pos) schedule();
    const [a,b] = s.sectionRange;
    s.sectionIds = new Set(s.p.notes.filter(n => n.t >= a && n.t <= b).map(n => n.id));
    rangeGesture = null;
    if (!s.sectionIds.size) { s.sectionRange = null; msg('No notes in this section.'); }
    chooseTool('select');
  }
  return true;
}
function chooseTool(t) {
  sectionAction = null;
  s.tool = t;
  if (t !== 'select') s.selected = null;
  refresh()
}
function removeSelected() {
  if (s.mode !== 'edit' || s.running || (!s.selected && !s.sectionIds.size)) return;
  const b = snapshot();
  const ids = s.sectionIds.size ? s.sectionIds : new Set([s.selected]);
  s.p.notes = s.p.notes.filter(n => !ids.has(n.id));
  clearSection();
  s.selected = null;
  commit(b)
}
function metronomeBeat(from) {
  const points = s.p.points;
  let lo = 0, hi = points.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid].t <= from) lo = mid;
    else hi = mid;
  }
  const point = points[lo], beat = Math.max(0, Math.ceil((from - point.t) / point.beat));
  const time = point.t + beat * point.beat;
  const next = points[lo + 1];
  return next && next.t <= time ? {time: next.t, accent: true} :
                                  {time, accent: beat % point.meter === 0};
}
const scheduledClicks = new Map();
let clickFloor = -Infinity;
function resetClicks() {
  const current = sound?.ctx.currentTime ?? 0;
  for (const [voice, when] of scheduledClicks) if (when > current) voice.stop();
  scheduledClicks.clear();
  nextMetro = null;
  clickFloor = current + .001;
}
function scheduleBacking() {
  const current = sound.ctx.currentTime, horizon = current + .09;
  for (const voice of recordingPreviews) if (!sound.samples.has(voice)) recordingPreviews.delete(voice);
  if (!overwritePass && s.running !== 'practice' && s.running !== 'timing' && prefs.autoSound) {
    while (previewIndex < previewNotes.length) {
      const n = previewNotes[previewIndex], when = sound.timeForNote(n.t);
      if (when > horizon) break;
      previewIndex++;
      if (when >= current - .035) mappedSound(n, when);
    }
  }
  if (s.mode !== 'edit' || (!s.metro && s.running !== 'timing')) { nextMetro = null; return }
  for (const [voice, when] of scheduledClicks) if (when <= current) scheduledClicks.delete(voice);
  const earliest = Math.max(sound.offset,
      sound.offset + (Math.max(clickFloor, current - .035) - sound.anchor - sound.universalOffset / 1000) * 1000 * sound.rate);
  if (!nextMetro || nextMetro.time < earliest) nextMetro = metronomeBeat(earliest);
  while (nextMetro.time < s.duration && sound.timeForNote(nextMetro.time) <= horizon) {
    const when = sound.timeForNote(nextMetro.time);
    const voice = s.running === 'timing' ? sound.testBeat(nextMetro.accent, when) :
        sound.sound(nextMetro.accent ? 'Glass' : 'Rim', nextMetro.accent, when);
    scheduledClicks.set(voice, when);
    nextMetro = metronomeBeat(nextMetro.time + .001);
  }
}
let lastTransportUpdate = -Infinity;
function loop(frameTime) {
  if (library?.visible) return;
  if (!s.running && !dialog.open) scrollSelectingGrid(frameTime);
  const transport = chartClock();
  const chart = s.running === 'record' ? sound.musicPosition(transport) : transport;
  let t = clamp(chart, 0, s.duration);
  if (overwritePass) advanceOverwrite(t);
  const hideSkip = !canSkipIntro(chart);
  if ($('skipIntro').hidden !== hideSkip) $('skipIntro').hidden = hideSkip;
  if (s.running) scheduleBacking();
  if (s.running && leadStart) {
    const remaining = leadStart.pos - chart;
    if (remaining > 0) {
      const count = Math.ceil(remaining / leadStart.beat);
      if (count !== displayCount) {
        displayCount = count;
        $('feedback').textContent = count;
      }
      t = leadStart.pos;
      renderGrid(grid, s, s.running === 'practice' ? chart : t);
      fps.rendered(performance.now());
      if (dirty || frameTime - lastTransportUpdate >= 50) {
        timeUI(t);
        lastTransportUpdate = frameTime;
        dirty = false;
      }
      return
    }
    leadStart = null;
    for (const button of $('rateBar').children) button.disabled = false;
    $('feedback').textContent = '';
  }
  if (s.running) {
    if (s.running === 'practice') progressPlay(chart);
    if (t >= s.duration - 1 && sound.musicPosition(transport) >= s.duration - 1) {
      const finishedPractice = s.running === 'practice';
      if (finishedPractice) progressPlay(Infinity);
      pause();
      if (finishedPractice) showResults()
    }
  }
  if (dirty || s.running) {
    // Keep falling notes at display cadence. Text, timeline and the small progress bar
    // can update less often without invalidating WebKit layout on every game frame.
    if (!s.running || frameTime - lastTransportUpdate >= 50) {
      timeUI(t, chart);
      if (s.mode === 'edit') waveform(wave, s.peaks, t, s.duration, s.p.points, s.sectionRange);
      lastTransportUpdate = frameTime;
    }
    renderGrid(grid, s, s.proposal?.position ?? chart);
    fps.rendered(performance.now());
    dirty = false
  }
}
function localXY(e, c) {
  const r = c.getBoundingClientRect();
  return {
    x: e.clientX - r.left, y: e.clientY - r.top
  }
}
function hitAt(l, yy, geo) {
  if (l<0 || l>=4) return null;
  let hit, bestDistance = Infinity;
  const lane = chartIndex(s.p).lanes[l], upper = geo.time(yy-8);
  const first = partitionPoint(lane, item => item.latestEnd < geo.time(yy+8));
  for (let i=first; i<lane.length && lane[i].note.t<=upper; i++) {
    const n = lane[i].note;
    const y = geo.y(n.t), end = n.end == null ? y : geo.y(n.end);
    if (yy < end - 8 || yy > y + 8) continue;
    const releaseDistance = n.end == null ? Infinity : Math.abs(yy-end);
    const startDistance = Math.abs(yy-y), closerToEnd = releaseDistance < startDistance && releaseDistance <= 10;
    const distance = closerToEnd ? releaseDistance : startDistance;
    if (distance < bestDistance) {
      hit = {n, tail: closerToEnd};
      bestDistance = distance;
    }
  }
  return hit;
}
function directProposal(at, y, geo) {
  if (!at || prefs.highlightLine) return null;
  const gold = (at.tail || Math.abs(y-geo.y(at.n.t))<=9) &&
      s.suggestedAnchors?.get(at.n.id+(at.tail ? ':end' : ':start'));
  return gold || s.spacingAnchors?.get(at.n.id);
}
grid.onpointerleave = clearProposal;
grid.onpointerdown = e => {
  clearProposal();
  if (e.button !== 0 || s.running || s.mode !== 'edit' || busy) return;
  grid.focus();

  const g = geometry(grid, s, s.pos), pt = localXY(e, grid),
        l = Math.floor((pt.x - g.left) / g.col);
  if (!sectionAction && (e.shiftKey || s.tool === 'range') && beginRange(e,grid)) return;
  if (l < 0 || l > 3 || pt.y > g.hit + 10) return;
  const at = hitAt(l, pt.y, g), raw = clamp(g.time(pt.y), 0, s.duration);
  if (sectionAction === 'align') {
    if (!s.sectionIds.size) msg('Choose a note value, then click Snap all notes.');
    else if (at) moveSection({alignTo:{t:at.tail ? at.n.end : at.n.t}});
    else msg('Click a note to align the selection to its start time.');
    return;
  }
  if (sectionAction === 'place') {
    moveSection({target:snap(raw,s.p.points,prefs.div,s.duration)});
    return;
  }
  const selectingNote = s.tool === 'select' && at;
  const lineIds = selectingNote && prefs.highlightLine
      ? noteIdsOnLine(chartIndex(s.p), at.tail ? at.n.end : at.n.t) : null;
  if (selectingNote && (e.metaKey || e.ctrlKey)) {
    if (s.selected) s.sectionIds.add(s.selected);
    s.selected = null;
    const ids = lineIds ?? [at.n.id];
    const remove = ids.every(id => s.sectionIds.has(id));
    for (const id of ids) {
      if (remove) s.sectionIds.delete(id);
      else s.sectionIds.add(id);
    }
    s.sectionRange = null;
    updateSectionControls();
    dirty = true;
    return;
  }
  if (lineIds && !s.sectionIds.has(at.n.id)) {
    clearSection();
    s.sectionIds = new Set(lineIds);
  }
  const movingSelection = selectingNote && s.sectionIds.has(at.n.id);
  if (!movingSelection) clearSection();
  updateSectionControls();
  if (s.tool === 'erase') {
    if (at) {
      s.selected = at.n.id;
      removeSelected()
    }
    return
  }
  if (s.tool === 'select' && !at) {
    beginRange(e,grid,true);
    return
  }
  if (s.tool === 'draw' && at) {
    s.selected = at.n.id;
    dirty = true;
    return
  }
  s.selected = movingSelection ? null : at?.n.id ?? null;
  const note = at ?
      {...at.n} :
      {id: id(), lane: l, t: snap(raw, s.p.points, gridMode(), s.duration), end: null};
  drag = {
    note,
    lineIds,
    suggestedGroup: directProposal(at,pt.y,g),
    members: movingSelection ? s.p.notes.filter(n => s.sectionIds.has(n.id)) : null,
    before: snapshot(),
    start: pt,
    raw,
    kind: movingSelection ? 'group' : at ? (at.tail ? 'tail' : 'move') : 'new',
    pointer: e.pointerId
  };
  s.ghost = {...note};
  grid.setPointerCapture(e.pointerId);
  dirty = true;
};
grid.onpointermove = e => {
  if (extendRange(e,grid)) return;
  if (!drag) {
    if (s.running || !(s.suggestedAnchors || s.spacingAnchors || sectionAction==='align')) return;
    const g = geometry(grid,s,s.pos), pt = localXY(e,grid);
    const lane = Math.floor((pt.x-g.left)/g.col);
    const at = lane>=0 && lane<4 && pt.y<=g.hit+10 && hitAt(lane,pt.y,g);
    if (at && sectionAction==='align' && s.sectionIds.size) {
      const time = at.tail ? at.n.end : at.n.t;
      if (s.proposal?.plan.manualTime === time) return;
      try {
        const moved = alignNotes(s.p.notes,s.sectionIds,{t:time},s.duration);
        previewProposal({manualTime:time,time,moves:moved.filter(n=>s.sectionIds.has(n.id))});
      } catch { clearProposal(); }
    } else previewProposal(directProposal(at,pt.y,g));
    return;
  }
  if (drag.pointer !== e.pointerId) return;
  const g = geometry(grid, s, s.pos), pt = localXY(e, grid),
        l = clamp(Math.floor((pt.x - g.left) / g.col), 0, 3),
        raw = clamp(g.time(pt.y), 0, s.duration),
        q = v => snap(v, s.p.points, gridMode(), s.duration), n = {...drag.note};
  if (drag.suggestedGroup) {
    if (Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) < 4) return;
    drag.suggestedGroup = null;
  }
  if (drag.kind === 'group') {
    if (Math.hypot(pt.x-drag.start.x, pt.y-drag.start.y) < 4 && !s.groupPreview) return;
    let lowTime = -Infinity, highTime = Infinity, lowLane = -3, highLane = 3;
    for (const member of drag.members) {
      lowTime = Math.max(lowTime, -member.t);
      highTime = Math.min(highTime, s.duration-(member.end ?? member.t));
      lowLane = Math.max(lowLane, -member.lane);
      highLane = Math.min(highLane, 3-member.lane);
    }
    const dt = clamp(q(n.t + raw-drag.raw)-n.t, lowTime, highTime);
    s.groupPreview = translateSelection(drag.members, s.sectionIds, dt, clamp(l-n.lane, lowLane, highLane));
    s.ghost = null;
    dirty = true;
    return;
  }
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
grid.onpointerup = e => {
  if (extendRange(e,grid,true)) return;
  if (!drag || drag.pointer !== e.pointerId) return;
  const n = s.ghost, b = drag.before, old = drag.note, kind = drag.kind;
  const {suggestedGroup: group, lineIds} = drag, pt = localXY(e, grid);
  const tapped = group && Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) < 4;
  drag = null;
  s.ghost = null;
  if (tapped) {
    applyProposal(group);
    return;
  }
  if (kind === 'group') {
    const moved = s.groupPreview;
    s.groupPreview = null;
    dirty = true;
    if (!moved) {
      if (lineIds) {
        clearSection();
        s.sectionIds = new Set(lineIds);
        updateSectionControls();
      }
      return;
    }
    const remaining = s.p.notes.filter(n => !s.sectionIds.has(n.id));
    if (moved.some(n => collision(n, remaining))) { msg('Notes cannot overlap in one lane.'); return; }
    s.p.notes = remaining.concat(moved);
    commit(b);
    return;
  }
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
  if (rangeGesture) { clearSection(); refresh(); }
  s.groupPreview = null;
  drag = null;
  s.ghost = null;
  dirty = true
};
grid.onlostpointercapture = e => {
  if (rangeGesture?.canvas === grid && rangeGesture.pointer === e.pointerId) grid.onpointercancel();
};
let wheelDirection = 0, wheelStart = 0, lastWheel = -Infinity;
grid.onwheel = e => {
  const mode = e.deltaMode, delta = e.deltaY;
  if (s.mode !== 'edit' || s.running || dialog.open || e.ctrlKey || !delta) return;
  e.preventDefault();
  const direction = Math.sign(delta), time = e.timeStamp;
  if (direction !== wheelDirection || time - lastWheel > 220 || time < lastWheel) wheelStart = time;
  wheelDirection = direction;
  lastWheel = time;
  const gain = editorScrollGain((time - wheelStart) / 1000);
  const beat = section(s.pos, s.p.points).beat;
  // A typical mouse detent is three lines or 100 pixels. Keep fractional trackpad motion.
  const unit = mode === WheelEvent.DOM_DELTA_PAGE ?
      s.pos - geometry(grid,s,s.pos).time(0) :
      -beat * .5 / (mode === WheelEvent.DOM_DELTA_LINE ? 3 : 100);
  seek(s.pos + delta * unit * gain * (e.shiftKey ? 8 : 1));
  if (rangeGesture?.canvas === grid) setRangeEnd(rangeTime(rangeGesture,grid));
};
function waveSeek(e) {
  const r = wave.getBoundingClientRect();
  seek((e.clientX - r.left) / r.width * s.duration)
}
wave.onpointerdown = e => {
  if (!busy && s.mode === 'edit' && e.button === 0) {
    if (!s.running && beginRange(e,wave)) return;
    wave.setPointerCapture(e.pointerId);
    waveSeek(e)
  }
};
wave.onpointermove = e => {
  if (!extendRange(e,wave) && wave.hasPointerCapture(e.pointerId)) waveSeek(e)
};
wave.onpointerup = e => extendRange(e,wave,true);
wave.onpointercancel = () => { if (rangeGesture) { clearSection(); refresh(); } };
wave.onkeydown = e => {
  if (suggestionNavigationActive()) return; // Let the editor handle suggestion shortcuts.
  if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    e.stopPropagation();
    seek(s.pos + (e.key === 'ArrowRight' ? 1 : -1) * section(s.pos, s.p.points).beat)
  }
};
function modal(title, html) {
  if (rangeGesture) { clearSection(); refresh(); }
  stopSongPreview();
  pause();
  $('dialogTitle').textContent = title;
  $('dialogBody').innerHTML = html;
  icons($('dialogBody'));
  queueMicrotask(() => {
    installDropdowns($('dialogBody'));
    installFormControls($('dialogBody'));
  });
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
const reviewBridge = window.webkit?.messageHandlers?.beatmapReview;
$('reviewChart').hidden = !reviewBridge;
$('reviewChart').onclick = () => {
  if (!reviewBridge || busy || !buffer || s.mode!=='edit' || library?.visible) return;
  pause();
  const project=s.p;
  let index=chartIndex(project);
  const valid=()=>s.p===project && chartIndex(project)===index && s.mode==='edit' && !library?.visible;
  let selection=s.sectionRange?.slice();
  if(selection && s.sectionIds.size) {
    for(const note of project.notes) if(s.sectionIds.has(note.id)) selection[1]=Math.max(selection[1],note.end??note.t);
  }
  openBeatmapReview({modal,bridge:reviewBridge,project,buffer,media,duration:s.duration,position:s.pos,
    selection,isCurrent:valid,mixer:audio,kit:prefs.kit,undoEdit:()=>{
      if(!valid()) return;
      revert(history,future);index=chartIndex(project);
    },apply:notes=>{
      if(!valid()) return;
      const before=snapshot();
      project.notes=notes;commit(before);
      index=chartIndex(project);
      msg('Beatmap review applied. Undo with ⌘Z.');
    }});
};
function opts(arr, val) {
  return arr.map(v => '<option ' + (v === val ? 'selected' : '') + '>' + esc(v) + '</option>')
      .join('')
}
function field(label, key, val, type = 'text', attrs = '') {
  return '<label class="field">' + label + '<input class="dialogbodyinput" id="' + key +
      '" type="' + type + '" value="' + esc(val) + '" ' + attrs + '></label>'
}
let stopCalibration = null;
function showSettings(tab = 'audio') {
  stopCalibration?.();
  const tabs = [['audio', 'Audio'], s.mode === 'edit' ? ['editor', 'Editor'] : ['gameplay', 'Gameplay']];
  const nav = '<div class="settingsTabs segments" aria-label="Settings sections">' +
      tabs.map(
              ([id, name]) => '<button class="tab ' + (id === tab ? 'active' : '') +
                  '" data-section="' + id + '" aria-pressed="' + (id === tab) + '">' + name +
                  '</button>')
          .join('') +
      '</div>';
  const check = (id, label) => '<label class="check"><span>' + label +
      '</span><input type="checkbox" id="' + id + '" ' + (prefs[id] ? 'checked' : '') + '></label>';
  const select = (id, label, values) => '<label class="field">' + label + '<select id="' + id +
      '">' + opts(values, prefs[id]) + '</select></label>';
  let body;
  if (tab === 'audio') {
    body = '<div class="offsetRow">' +
        field('Universal offset (ms)', 'universalOffset', prefs.universalOffset, 'number',
              'min="-500" max="500" step="1"') +
        '<button id="calibrate" class="btn">Calibrate</button></div><p>Positive values delay music and hitsounds relative to the lanes. Negative values advance scheduled audio and keep live taps immediate.</p><hr>' +
        ['music', 'hits']
            .map(
                (k, i) => '<label class="field">' + ['Music volume', 'Hitsound volume'][i] +
                    '<input class="range" id="' + k +
                    '" type="range" min="0" max="1" step=".01" value="' + prefs[k] + '"></label>')
            .join('') +
        '<div class="row">' + select('kit', 'Hitsound', hitsoundKits.filter(kit => kit !== 'WhiteCat' || sound?.whiteCat)) +
        '<button class="btn" id="previewSound">Preview</button></div>';
  } else if (tab === 'gameplay') {
    body = '<div class="row">' + select('skin', 'Note skin', Object.keys(palettes)) +
        '<label class="field">Playback rate<select id="rate">' +
        playbackRates
            .map(
                v => '<option value="' + v + '" ' + (prefs.rate === v ? 'selected' : '') + '>' + v +
                    '×</option>')
            .join('') +
        '</select></label></div>' +
        '<label class="field">Scroll speed <output id="optionSpeedText">' + prefs.speed.toFixed(1) +
        '×</output><input type="range" id="optionSpeed" min=".5" max="3" step=".1" value="' +
        prefs.speed + '"></label>' + check('mirror', 'Mirror columns') +
        check('showErrorMeter', 'Hit error meter') + check('sv', 'Apply beatmap scroll velocity') + check('countIn', 'One-bar count-in');
  } else {
    body = field(
               'Held note threshold (ms)', 'threshold', prefs.threshold, 'number',
               'min="50" max="1000"') +
        check('autoSound', 'Preview mapped hitsounds') + check('countIn', 'One-bar count-in');
  }
  modal('Settings', nav + body);
  document.querySelectorAll('[data-section]')
      .forEach(b => b.onclick = () => showSettings(b.dataset.section));
  for (const k
           of ['skin', 'kit', 'music', 'hits', 'threshold', 'universalOffset', 'sv', 'autoSound',
               'rate', 'mirror', 'showErrorMeter', 'countIn']) {
    const el = $(k);
    if (!el) continue;
    el.onchange = () => {
      if (k === 'rate') { setPlaybackRate(Number(el.value)); return; }
      if (el.type === 'number' && !el.value.trim()) {
        el.value = prefs[k];
        return
      }
      if (el.type === 'checkbox')
        prefs[k] = el.checked;
      else if (el.type === 'range' || el.type === 'number') {
        prefs[k] = clamp(Number(el.value), +el.min, +el.max);
        if (el.type === 'number') prefs[k] = Math.round(prefs[k]);
        el.value = prefs[k]
      } else
        prefs[k] = el.value;
      audio();
      pref();
    };
  }
  if ($('optionSpeed'))
    $('optionSpeed').oninput = () => {
      prefs.speed = +$('optionSpeed').value;
      $('optionSpeedText').textContent = prefs.speed.toFixed(1) + '×';
      pref()
    };
  if ($('previewSound'))
    $('previewSound').onclick = async () => {
      await audio().unlock();
      sound.sound(prefs.kit)
    };
  if ($('calibrate')) $('calibrate').onclick = calibrate;
}
async function calibrate() {
  modal(
      'Offset calibration',
      '<p>Listen for two beats, then tap <kbd>D</kbd> or the pad with eight clicks. Use the same headphones or speakers you play with.</p><div id="calDots" aria-hidden="true">' +
          Array.from({length: 8}, () => '<b></b>').join('') +
          '</div><button id="tapPad" class="tapPad">Tap to the beat</button><output id="calStatus" role="status">Starting metronome</output><div class="row"><button id="backOptions" class="btn">Back</button><button id="applyOffset" class="btn bright" disabled>Apply offset</button></div>');
  let frame, first, next = 0, lastBeat = -1, closed = false, recommendation = null;
  const errors = [], period = 500, ctx = audio().ctx, output = ctx.createGain();
  // The reference click stays audible even when gameplay hitsounds are muted.
  output.gain.value = .48;
  output.connect(ctx.destination);
  const stop = () => {
    closed = true;
    cancelAnimationFrame(frame);
    output.disconnect();
    window.removeEventListener('keydown', keydown);
    dialog.removeEventListener('close', stop);
    window.removeEventListener('blur', cancel);
    stopCalibration = null;
  };
  const cancel = () => {
    stop();
    if (dialog.open) showSettings('audio')
  };
  function tap(stamp) {
    if (closed || first == null || errors.length >= 8) return;
    const m = tapMeasurement((sound.outputTime(stamp) - first) * 1000, period, lastBeat);
    sound.sound(prefs.kit, false, sound.tapTime(stamp));
    if (!m) return;
    lastBeat = m.beat;
    errors.push(m.error);
    $('calDots').children[errors.length - 1].classList.add('filled');
    $('calStatus').textContent = errors.length + ' / 8 taps';
    if (errors.length === 8) {
      recommendation = offsetEstimate(errors);
      cancelAnimationFrame(frame);
      output.disconnect();
      $('tapPad').disabled = true;
      if (recommendation === null) {
        $('calStatus').textContent = 'Taps varied too much. Try another pass.';
        $('applyOffset').textContent = 'Try again'
      } else
        $('calStatus').textContent =
            'Suggested universal offset: ' + (recommendation > 0 ? '+' : '') + recommendation +
            ' ms';
      $('applyOffset').disabled = false;
    }
  }
  function keydown(e) {
    if (!['KeyD', 'KeyF', 'KeyJ', 'KeyK', 'Space'].includes(e.code)) return;
    e.preventDefault();
    if (!e.repeat && errors.length < 8) tap(e.timeStamp)
  }
  function tick() {
    if (closed) return;
    // Schedule audio ahead on the audio clock. Animation frames only display the pulse.
    while (first + next * period / 1000 <= ctx.currentTime + .18) {
      const at = first + next * period / 1000;
      next++;
      if (at < ctx.currentTime - .025) continue;
      const click = ctx.createBufferSource();
      click.buffer = sound.kitBuffer('Rim');
      click.connect(output);
      click.start(Math.max(ctx.currentTime, at));
      click.onended = () => click.disconnect();
    }
    const elapsed = (sound.outputTime() - first) * 1000;
    $('tapPad').classList.toggle('pulse', elapsed >= 0 && elapsed % period < 90);
    if (!errors.length)
      $('calStatus').textContent =
          elapsed < period * 1.7 ? 'Listen · 120 BPM' : 'Tap with each click · 0 / 8';
    frame = requestAnimationFrame(tick);
  }
  stopCalibration = stop;
  dialog.addEventListener('close', stop);
  window.addEventListener('blur', cancel);
  $('backOptions').onclick = () => showSettings('audio');
  $('applyOffset').onclick = () => {
    if (recommendation === null) {
      stop();
      calibrate();
      return
    }
    prefs.universalOffset = recommendation;
    pref();
    showSettings('audio')
  };
  $('tapPad').onpointerdown = e => {
    e.preventDefault();
    tap(e.timeStamp)
  };
  window.addEventListener('keydown', keydown);
  try {
    await audio().unlock();
    if (closed) return;
    first = ctx.currentTime + .16;
    tick()
  } catch {
    cancel();
    msg('Could not start the calibration metronome.')
  }
}
$('settings').onclick = () => { if (!pauseScreen.open && s.running !== 'practice') showSettings() };
$('shortcuts').onclick = () => modal(
    'Controls',
    s.mode === 'practice' ?
        '<ul><li><kbd>D</kbd><kbd>F</kbd><kbd>J</kbd><kbd>K</kbd> Hit notes at the judgement line. Release held notes at the tail.</li><li><kbd>Space</kbd> Skip an available intro, or play / pause.</li><li><kbd>Esc</kbd> Pause.</li><li><kbd>R</kbd> Retry from the start.</li></ul>' :
        '<ul><li><kbd>Space</kbd> Play or pause from the cursor.</li><li><kbd>R</kbd> Start or stop recording.</li><li><kbd>D</kbd><kbd>F</kbd><kbd>J</kbd><kbd>K</kbd> Tap for a single note. Hold and release for a held note.</li><li><kbd>V</kbd> Select. Drag a note to move it or drag its far end to resize a hold. Double-click a note for exact times and hitsounds.</li><li><kbd>B</kbd> Draw. Click for a single note or drag for a held note.</li><li><kbd>1</kbd>–<kbd>4</kbd> Move the selection together. Count from the numbered beat line as 1, using the displayed beat snap divisor. <kbd>5</kbd> moves the earliest selected note to the start of the next beat.</li><li><kbd>E</kbd> Erase. <kbd>Delete</kbd> removes the selection.</li><li>Scroll the playfield to scrub. Continuous scrolling accelerates. With suggestions enabled, ← and → jump to the previous and next group. Otherwise the arrows move by half a beat. Hold Shift for larger steps.</li><li><kbd>⌘/Ctrl Z</kbd> Undo. Add Shift to redo.</li><li>Click or drag the waveform to seek. Shift-drag the waveform or grid to select a section, then move it by one beat or place its first note on a grid line.</li><li>⌘/Ctrl-click individual notes to add or remove them from the selection. Press <kbd>A</kbd> or choose Align, then click a target note to match its start time. Or choose a note value and snap the selection. Clear the selection to snap the entire beatmap.</li></ul>');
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
async function detectTempo(button) {
  const original = s.p, fromDialog = dialog.open, label = button.textContent;
  if (busy || !buffer || s.mode !== 'edit') return;
  pause();
  button.disabled = true;
  button.textContent = 'Detecting';
  try {
    const result = await analyzeBuffer(buffer);
    if (dialog.open !== fromDialog || !button.isConnected || s.p !== original || s.running ||
        s.mode !== 'edit' || library?.visible) return;
    if (!result.points.length) {
      msg('No clear beat detected. Set timing points manually.');
      return
    }
    const rows =
        result.points
            .map(
                p => '<div class="tempoResult"><time>' + fmt(p.t, true) + '</time><strong>' +
                    Number((60000 / p.beat).toFixed(2)) + ' BPM · ' + (p.meterDetected ? p.meter + '/4' : 'Meter uncertain') + '</strong></div>')
            .join('');
    modal(
        'Detected timing points',
        '<div class="tempoResults">' + rows +
            '</div><p>Apply these tempo changes to the beat grid. Placed notes keep their timestamps.</p><div class="row"><button class="btn" id="backTiming">Back</button><button class="btn bright" id="applyTiming">Apply timing points</button></div>');
    $('backTiming').onclick = timingModal;
    $('applyTiming').onclick = () => {
      const before = snapshot();
      s.p.points =
          result.points.map(p => {
            const previous = section(p.t, before.points);
            return {...previous, t:p.t, beat:p.beat, meter:p.meterDetected ? p.meter : previous.meter};
          });
      commit(before);
      dialog.close();
    };
  } catch (e) {
    msg(e.message || 'Tempo detection failed.')
  } finally {
    button.disabled = false;
    button.textContent = label
  }
}
$('editorDetect').onclick = event => detectTempo(event.currentTarget);
function timingModal() {
  const list = s.p.points
                   .map(
                       (p, i) => '<option value="' + i + '">' + fmt(p.t, true) + ' · ' +
                           (60000 / p.beat).toFixed(2) + ' BPM</option>')
                   .join('');
  modal(
      'Timing points',
      '<label class="field">Timing section<select id="pointList">' + list +
          '</select></label><div class="row">' +
          field('Beatmap offset (ms)', 'pointOffset', 0, 'number', 'step="1"') +
          field('Tempo (BPM)', 'pointTempo', 128, 'number', 'step=".01"') +
          field('Beats per bar', 'meter', 4, 'number', 'min="1" max="32"') +
          '</div><div class="row"><button class="btn" id="addPoint">Add at cursor</button><button class="btn" id="delPoint">Delete</button><button class="btn bright" id="updatePoint">Apply</button></div><button class="btn" id="detectTempo">Detect tempo changes</button>');
  $('detectTempo').onclick = event => detectTempo(event.currentTarget);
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
function editTimingValue(key, point, value) {
  const isTempo = key === 'bpm';
  const offset = Math.round(value);
  if (!Number.isFinite(value) || (isTempo ? value < 15 || value > 999 :
      offset > s.duration || s.p.points.some(other => other !== point && other.t === offset))) {
    msg('Enter a valid tempo or unique timing offset.');
    return false;
  }
  const before = snapshot();
  if (isTempo) point.beat = 60000 / value;
  else point.t = offset;
  s.p.points.sort((a,b) => a.t-b.t);
  resetClicks();
  commit(before);
  return true;
}
for (const key of ['bpm','offset']) {
  const input = $(key);
  let focusedPoint;
  input.onfocus = () => { focusedPoint = section(now(), s.p.points); };
  input.onblur = () => { focusedPoint = null; lastBeatSection = null; dirty = true; };
  input.onchange = () => {
    const point = s.p.points.includes(focusedPoint) ? focusedPoint : section(now(),s.p.points);
    const value = input.valueAsNumber;
    if (s.running !== 'timing') pause();
    if (!editTimingValue(key,point,value))
      input.value = key === 'bpm' ? +(60000/point.beat).toFixed(2) : point.t;
  };
}
$('timingNudges').onclick = event => {
  const button = event.target.closest('[data-nudge]');
  if (!button || s.running !== 'timing') return;
  const point = section(now(),s.p.points), key = button.dataset.nudge;
  const value = key === 'bpm' ? +(60000/point.beat).toFixed(2) : point.t;
  editTimingValue(key,point,value + Number(button.dataset.step));
};
function chooseChart(names) {
  return new Promise(resolve => {
    modal(
        'Choose a 4K difficulty',
        '<select id="chartChoice" aria-label="4K difficulty">' +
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
function activeDetails() {
  return {p:s.p, m:media};
}

async function editSelectedSong(open) {
  const key = library?.selected;
  if (busy || !library?.visible || s.mode !== 'edit' || !key) return;
  const selected = library.entries.find(entry => entry.key === key);
  if (media && (selected.songId || key) === (s.p.songId || s.p.libraryKey)) { open(activeDetails()); return; }
  busy = true;
  stopSongPreview();
  try {
    const saved = await restore(key);
    let details;
    if (saved?.media?.blob) details = {p:saved.chart.p, m:saved.media, chart:saved.chart};
    else {
      const track = await readSong(key);
      details = {p:track.p, m:track.m, needsMedia:true, chart:{version:1, p:track.p, pos:track.pos, mode:'edit', peaks:track.peaks}};
    }
    if (library.visible && library.selected === key && s.mode === 'edit') open(details);
  } catch (error) { msg(error.message || 'Could not open this beatmap.'); }
  finally { busy = false; }
}
function detailsCurrent({p,chart}) {
  return s.mode === 'edit' && (chart ? library?.visible && library.selected === p.libraryKey : s.p === p);
}
async function saveSongDetails(details, changes, mediaChanges, artLabel) {
  if (!detailsCurrent(details)) return;
  const content = $('dialogBody').firstElementChild;
  const {p,m,chart} = details, key = p.libraryKey;
  const title = changes.title ?? p.title, artwork = mediaChanges?.artwork;
  if (chart) {
    const song = library.entries.find(entry => entry.key === key);
    const next = {...p,...changes}, nextMedia = {...m,...mediaChanges};
    const summary = songSummary(key,next,song.duration,nextMedia.artwork || bundledSongs.get(p.songId || key)?.artwork);
    await persist({...chart,p:next}, mediaChanges || details.needsMedia ? nextMedia : undefined,summary,false,{fallbackMedia:nextMedia});
  } else {
    Object.assign(p,changes);
    if (mediaChanges) {
      Object.assign(m,mediaChanges);
      if (assets.cover) URL.revokeObjectURL(assets.cover);
      assets.cover = URL.createObjectURL(artwork);
      $('cover').src = assets.cover;
      $('cover').alt = artLabel;
    }
    refresh();
    schedule(Boolean(mediaChanges));
    await saveCurrentSong();
  }
  if (library?.visible) library.updateDetails(key,title,artwork);
  if (content.isConnected && dialog.open) dialog.close();
}

function titleChanges(p,title) {
  const metadata = p.sections?.Metadata;
  if (!metadata?.some(line => /^TitleUnicode\s*:/.test(line))) return {title};
  return {title,sections:{...p.sections,Metadata:metadata.map(line =>
      /^TitleUnicode\s*:/.test(line) ? 'TitleUnicode:'+title : line)}};
}
function editSongTitle(details) {
  if (!detailsCurrent(details) || !details.m) return;
  modal('Edit song title','<form id="renameSong">' + field('Song title','newTitle',details.p.title,'text','required') +
      '<p id="titleError" role="status" hidden></p><div class="cover-actions"><button type="button" class="btn" id="cancelTitle">Cancel</button>' +
      '<button type="submit" id="saveTitle" class="btn bright">Save title</button></div></form>');
  const input = $('newTitle'), button = $('saveTitle'), error = $('titleError');
  input.focus();
  input.select();
  $('cancelTitle').onclick = () => dialog.close();
  $('renameSong').onsubmit = async event => {
    event.preventDefault();
    const title = input.value.trim();
    if (!title) { error.hidden=false; error.textContent='Enter a song title.'; input.focus(); return; }
    if (title === details.p.title) { dialog.close(); return; }
    button.disabled = true;
    try { await saveSongDetails(details,titleChanges(details.p,title)); }
    catch { error.hidden=false; error.textContent='Could not save the song title.'; button.disabled=false; }
  };
}
function chooseSongCover(details = activeDetails()) {
  if (!details.m || !detailsCurrent(details)) return;
  const {p:project, m:target} = details;
  modal('Choose cover art', '<div class="cover-library" aria-label="Song cover library">' +
      coverTitles.map((name, i) => '<button type="button" data-cover="' + i + '"><img loading="lazy" src="' +
          coverPath(i) + '" alt=""><span>' + esc(name) + '</span></button>').join('') +
      '</div><p id="coverError" role="status" hidden></p><div class="cover-actions">' +
      '<button class="btn" id="adjustCover" type="button">Adjust current cover</button><input id="customCover" type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" hidden>' +
      '<button class="btn bright" id="chooseCoverFile">Choose image</button>' +
      '<button class="btn" id="skipCover">Keep current cover</button></div>');
  $('skipCover').onclick = () => dialog.close();
  const gallery = dialog.querySelector('.cover-library');
  let selection = 0;
  const errorLabel = $('coverError'), input = $('customCover');
  $('chooseCoverFile').onclick = () => input.click();
  const picked = request => dialog.open && gallery.isConnected && detailsCurrent(details) && request === selection;
  const showError = error => {
    errorLabel.textContent = error.message || 'Cover artwork could not be opened.';
    errorLabel.hidden = false;
  };
  async function saveCover(blob, title, edit, isCurrent) {
    const filename = await editedCoverName(target,blob);
    if (!isCurrent() || !detailsCurrent(details)) return;
    const events = project.sections?.Events || [];
    const sections = {...project.sections,Events:['0,0,"' + filename + '",0,0', ...events.filter(line =>
      !/^\s*(?:0|Background)\s*,/i.test(line))]};
    await saveSongDetails(details,{sections},{artwork:blob,coverEdit:edit,coverFile:filename},title);
  }
  async function frameCover(source, title, saved) {
    const request = ++selection;
    errorLabel.hidden = true;
    try {
      const original = await source, image = await decodeCover(original);
      if (!picked(request)) return;
      editCoverCrop({modal, image, original, saved, project, onBack: () => chooseSongCover(details),
        onSave: (artwork, framing) => {
          const crop = $('cropSurface');
          return saveCover(artwork, title, {name:title, framing, source:artwork === original ? undefined : original},
              () => dialog.open && crop.isConnected);
        }
      });
    } catch (error) { if (picked(request)) showError(error) }
  }
  const bundledArt = bundledSongs.get(project.songId || project.libraryKey)?.artwork;
  $('adjustCover').hidden = !(target.artwork instanceof Blob) && !bundledArt;
  $('adjustCover').onclick = () => frameCover(currentCoverSource(target,project,bundledArt),
      target.coverEdit?.name || 'Song cover', target.coverEdit?.framing || {full:true});
  input.onchange = () => {
    const file = input.files[0];
    input.value = '';
    if (file) frameCover(readCoverImage(file), file.name);
  };
  gallery.onclick = async event => {
    const button = event.target.closest('button[data-cover]');
    if (!button) return;
    const index = Number(button.dataset.cover), request = ++selection;
    errorLabel.hidden = true;
    try {
      const response = await fetch(coverPath(index));
      if (!response.ok) throw Error('Cover artwork could not be opened.');
      const blob = await response.blob();
      if (picked(request)) await saveCover(blob, coverTitles[index], undefined, () => picked(request));
    } catch (error) { if (picked(request)) showError(error) }
  };
}
$('editorTrim').onclick = () => {
  if (busy || !buffer || s.mode !== 'edit' || $('editorTrim').hidden) return;
  openAudioTrim({modal, buffer, peaks:s.peaks, mixer:audio(), onSave:async (start,end) => {
    if (busy) return;
    busy = true;
    const project = s.p;
    try {
      await saveCurrentSong();
      if (!dialog.open || !$('trimWave') || project !== s.p) return;
      const cut = cutAudio(audio().ctx, buffer, start, end);
      const p = trimProject(project, start, end), m = {...media, blob:cut.blob};
      const peaks = waveformPeaks(cut.buffer);
      const summary = songSummary(p.libraryKey, p, cut.buffer.duration*1000, m.artwork);
      await persist({version:1, p, pos:0, mode:'edit', peaks}, m, summary);
      dialog.close();
      setProject(p, m, cut.buffer, peaks, 0);
      msg('Trimmed beatmap saved.');
    } finally { busy = false; }
  }});
};
$('trackCoverEdit').onclick = () => chooseSongCover();
$('editorTitleEdit').onclick = () => editSongTitle(activeDetails());
$('songTitleEdit').onclick = () => editSelectedSong(editSongTitle);
$('songCoverEdit').onclick = () => editSelectedSong(chooseSongCover);
async function doImport(files) {
  if (!files.length || busy || pauseScreen.open || s.running === 'practice') return;
  let returnToSelect = false;
  stopSongPreview();
  pause();
  busy = true;
  const prev = $('saveText').textContent;
  $('saveText').textContent = 'Reading audio';
  try {
    await saveCurrentSong();
    const {p, media: m, detect} = await stageImport(files, chooseChart),
                        b = await audio().ctx.decodeAudioData(await m.blob.arrayBuffer());
    $('saveText').textContent = 'Analyzing beats';
    if (detect) msg('Detecting BPM and tempo changes');
    const result = await analyzeBuffer(b);
    if (detect) {
      if (result.points.length) p.points = result.points;
      const cover = await embeddedMp3Cover(m.blob);
      if (cover) {
        m.artwork = cover;
        m.coverEdit = {name:'Embedded cover', framing:{full:true}};
        p.sections = {Events:['0,0,"' + coverFilename(cover) + '",0,0']};
      }
    }
    await prepareAssets(m, p);
    library?.hide();
    setProject(p, m, b, result.waveform, 0, detect || !desktop ? 'edit' : s.mode);
    returnToSelect = desktop && s.mode === 'practice';
    schedule(true);
    msg(detect ? (result.points.length ?
                      'Detected ' + result.points.length + ' timing point' +
                          (result.points.length === 1 ? '' : 's') + '.' :
                      'No clear beat detected. Set the BPM and beatmap offset in Timing.') :
                 'Beatmap imported.');
    if (detect && !m.artwork) chooseSongCover();
  } catch (e) {
    $('saveText').textContent = prev;
    msg(e.message || 'Could not import this file.')
  } finally {
    busy = false;
    $('fileInput').value = '';
    if (returnToSelect) await showSongSelect();
    refresh()
  }
}
$('importBtn').onclick = () => {
  if (busy || pauseScreen.open || s.running === 'practice') return;
  modal(
      'Import',
      '<button class="optionButton" id="pickAudio"><i data-i="audio"></i><span>Create beatmap from MP3<small>Open audio in the editor and detect tempo changes</small></span></button><button class="optionButton" id="pickMap"><i data-i="lanes"></i><span>Open a beatmap<small>.osz package or .osu chart with its audio file</small></span></button><p>Imported beatmaps are saved in your local library.</p>');
  $('pickAudio').onclick = () => { dialog.close(); $('audioInput').click() };
  $('pickMap').onclick = () => {
    dialog.close();
    $('fileInput').accept = '.osz,.osu,audio/*';
    $('fileInput').click();
  };
};
$('audioInput').onchange = event => {
  const files = [...event.target.files];
  event.target.value = '';
  doImport(files);
};
$('fileInput').onchange = e => doImport(e.target.files);
document.addEventListener('dragover', e => {
  if (e.dataTransfer.types.includes('Files')) e.preventDefault()
});
document.addEventListener('drop', e => {
  if (e.dataTransfer.files.length) {
    e.preventDefault();
    if (pauseScreen.open || s.running === 'practice') return;
    if (dialog.open) dialog.close();
    doImport(e.dataTransfer.files)
  }
});
$('exportBtn').onclick = () => {
  if (busy || !media || pauseScreen.open || (desktop && s.mode !== 'edit')) return;
  if (library?.visible) { msg('Open the beatmap in the editor to export it.'); return }
  modal(
      'Export beatmap',
      field('Song title', 'expTitle', s.p.title) + '<div class="row">' +
          field('Artist', 'expArtist', s.p.artist) + field('Mapper', 'expCreator', s.p.creator) +
          '</div>' + field('Difficulty name', 'expVersion', s.p.version) +
          '<label class="field">File format<select id="expType"><option value="osz">.osz · Beatmap package with audio</option><option value="osu">.osu · Chart only</option></select></label><label id="bundleRow"><input type="checkbox" id="bundleKit" ' +
          (media.archive ? '' : 'checked') +
          '> Include selected hitsound in package</label><button id="exportFile" class="btn bright"><i data-i="download"></i>Download beatmap</button>');
  $('expType').onchange = () => $('bundleRow').hidden = $('expType').value !== 'osz';
  $('exportFile').onclick = async () => {
    const btn = $('exportFile');
    btn.disabled = true;
    try {
      for (const [k, el] of [
               ['title', 'expTitle'], ['artist', 'expArtist'], ['creator', 'expCreator'],
               ['version', 'expVersion']])
        if (k === 'title' && $(el).value.trim() && $(el).value.trim() !== s.p.title)
          Object.assign(s.p,titleChanges(s.p,$(el).value.trim()));
        else s.p[k] = $(el).value.trim() || s.p[k];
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
function openMode(target) {
  if (busy || dialog.open || pauseScreen.open) return;
  if (desktop && !library?.visible) return;
  mode(target);
  if (desktop) schedule();
}
$('editorTab').onclick = () => openMode('edit');
$('playTab').onclick = () => openMode('practice');
$('rewind').onclick = () => seek(0);
$('play').onclick = () => {
  if (s.running === 'practice') openPauseMenu();
  else if (s.running) pause();
  else start(s.mode === 'practice' ? 'practice' : 'play');
};
$('record').onclick = () => start('record');
$('overwrite').onchange = () => {
  prefs.overwrite = $('overwrite').checked;
  if (s.running === 'record') {
    const time = sound.musicPosition(chartClock());
    if (prefs.overwrite) beginOverwrite(Math.max(sound.offset, time));
    else {
      advanceOverwrite(time);
      overwritePass = null;
      previewIndex = partitionPoint(previewNotes, note => note.t < sound.offset || note.t <= time);
    }
  }
  pref();
};
$('testBpm').onclick = () => start('timing');
$('metro').onclick = () => {
  if (s.running === 'timing') { pause(); return; }
  resetClicks();
  s.metro = !s.metro;
  refresh()
};
$('undo').onclick = () => revert(history, future);
$('redo').onclick = () => revert(future, history);
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => chooseTool(b.dataset.tool));
const names = {
  5: 'Quintuplets',
  7: 'Septuplets',
  9: 'Nonuplets',
  1: 'Quarter notes',
  2: 'Eighth notes',
  3: 'Triplets',
  4: 'Sixteenth notes',
  6: 'Sextuplets',
  8: 'Thirty-second notes',
  12: 'Thirty-second-note triplets',
  16: 'Sixty-fourth notes'
};
for (const d of [.25,.5,...divisors]) {
  const name = d === .25 ? 'Whole notes' : d === .5 ? 'Half notes' : names[d];
  $('alignDivision').add(new Option(name, d));
}
$('alignDivision').value = prefs.div;
$('division').innerHTML = divisors
                              .map(
                                  v => '<option value="' + v + '">1/' + v + ' beat · ' +
                                      (names[v] || v + ' divisions') + '</option>')
                              .join('');
$('division').onchange = () => {
  prefs.div = +$('division').value;
  pref()
};
$('highlightLine').onclick = () => {
  prefs.highlightLine = !prefs.highlightLine;
  if (prefs.highlightLine) chooseTool('select');
  pref();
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
  if (library?.visible) {
    if (!dialog.open && !busy) library.keydown(e);
    return;
  }
  const l = keys.indexOf(e.code);
  if (l >= 0 && !e.metaKey && !e.ctrlKey && !e.altKey) keyboardDown.add(l);
  if (pauseScreen.open || editingTarget(e) || e.altKey || busy) return;
  if (e.ctrlKey || e.metaKey) {
    if (s.mode === 'edit' && e.code === 'KeyZ') {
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
  if (suggestionNavigationActive() && ['ArrowLeft','ArrowRight'].includes(e.key)) {
    e.preventDefault();
    if (!e.repeat && !drag && !rangeGesture) jumpToSuggestion(e.key === 'ArrowRight');
    return;
  }
  if (e.repeat) return;
  if (s.mode === 'edit' && !s.running && !drag && !rangeGesture && /^[1-5]$/.test(e.key) &&
      (s.sectionIds.size || s.selected)) {
    e.preventDefault();
    moveSection({line:Number(e.key)},s.sectionIds.size ? s.sectionIds : new Set([s.selected]));
    return;
  }
  if (desktop && s.mode === 'practice' && e.code === 'Enter' && !s.running) {
    e.preventDefault(); start('practice'); return;
  }
  if (!s.running && s.mode === 'edit' && e.code === 'KeyA' && (s.sectionIds.size || s.selected)) {
    e.preventDefault();
    toggleSectionAction('align');
    return;
  }
  if (sectionAction && e.code === 'Escape') {
    e.preventDefault();
    sectionAction = null;
    updateSectionControls();
    return;
  }
  if (s.mode === 'practice' && e.code === 'Escape') {
    e.preventDefault();
    if (s.running === 'practice') openPauseMenu();
    else if (desktop) showSongSelect();
    return
  }
  if (s.mode === 'practice' && e.code === 'KeyR') {
    e.preventDefault();
    seek(0);
    start('practice');
    return
  }
  if (e.code === 'Space') {
    e.preventDefault();
    if (!$('skipIntro').hidden || canSkipIntro(chartClock())) skipIntro();
    else $('play').click()
  } else if (e.code === 'KeyR' && s.mode === 'edit') {
    e.preventDefault();
    start('record')
  } else if (['Delete', 'Backspace'].includes(e.key)) {
    e.preventDefault();
    removeSelected()
  } else if (s.mode === 'edit' && ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(e.key)) {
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
  keyboardDown.delete(l);
  if (l >= 0 && s.pressed.has(l)) release(l, e.timeStamp)
});
function blur() {
  wheelDirection = 0;
  if (rangeGesture) { clearSection(); refresh(); }
  keyboardDown.clear();
  stopSongPreview();
  if (s.running === 'practice') openPauseMenu();
  else pause();
  s.pressed.clear();
  clearProposal();
  s.ghost = s.groupPreview = null;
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
async function saveCurrentSong(force=false) {
  if (!media || initial) return;
  // A final edit can arrive while a previous write is in flight.
  let revision;
  do {
    revision=saveRev;
    flush(revision,force);
    await saveChain;
  } while(revision!==saveRev);
  if(saveError) throw Error('Beatmap save failed. '+(saveError.message||'Check available storage and retry.'));
}
async function showSongSelect(force=false) {
  if (busy || !library || library.visible || pauseScreen.open || s.running === 'practice') return;
  pause();
  sectionAction = null;
  busy=true;
  try {
    await saveCurrentSong(force===true);
    await reloadLibrary(s.p.libraryKey);
    document.title='Song select · Tap4K';
  } catch(e) { msg(e.message) }
  finally { busy=false; refresh() }
}
async function reloadLibrary(selected) {
  const [entries, removed] = await Promise.all([listSongs(), deletedSongs()]);
  library.show(entries, selected, removed);
}
function selectedSongGroup() {
  if (busy || !library?.visible || s.mode !== 'edit') return;
  const entry = library.entries.find(song => song.key === library.selected);
  if (entry) return library.groups.get(entry.songId || entry.key);
}

function createDifficulty(duplicate) {
  const charts = selectedSongGroup();
  if (!charts) return;
  const key = library.selected, source = charts.find(chart => chart.key === key);
  if (duplicate && source.songOnly) return;
  const names = new Set(charts.map(chart => chart.version.toLowerCase()));
  let suggested = '';
  if (duplicate) {
    for (let i = 1; ; i++) {
      const suffix = i === 1 ? ' (copy)' : ' (copy ' + i + ')';
      suggested = source.version.slice(0,100-suffix.length).trimEnd() + suffix;
      if (!names.has(suggested.toLowerCase())) break;
    }
  }
  const description = duplicate ? 'Copy the notes and timing from ' + esc(source.version) + '. The new difficulty starts with no scores.' :
      'Start with an empty 4K chart using ' + (source.songOnly ? 'the song’s audio and timing points' :
          'the audio and timing points from ' + esc(source.version)) + '.';
  modal(duplicate ? 'Duplicate beatmap' : 'New beatmap', '<form id="newDifficultyForm">' +
      field('Difficulty name','difficultyName',suggested,'text','required maxlength="100"') +
      '<p>' + description + '</p><p id="difficultyError" role="alert" hidden></p><div class="cover-actions">' +
      '<button type="button" class="btn" id="cancelDifficulty">Cancel</button>' +
      '<button class="btn bright" type="submit" id="saveDifficulty">' + (duplicate ? 'Duplicate beatmap' : 'Create beatmap') + '</button></div></form>');
  $('difficultyName').focus();
  if (duplicate) $('difficultyName').select();
  $('cancelDifficulty').onclick = () => dialog.close();
  $('newDifficultyForm').onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    const name = $('difficultyName').value.trim(), error = $('difficultyError');
    if (!name || names.has(name.toLowerCase())) {
      error.hidden = false;
      error.textContent = name ? 'A beatmap with that difficulty name already exists.' : 'Enter a difficulty name.';
      return;
    }
    busy = true;
    const button = $('saveDifficulty');
    button.disabled = true;
    try {
      await saveCurrentSong();
      const track = await readSong(key), songId = source.songId || key;
      if (!(await restore(songId))) {
        await persist({version:1,p:track.p,pos:track.pos,peaks:track.peaks,mode:'edit'},track.m,
            songSummary(songId,track.p,track.b.duration*1000,track.m.artwork || bundledSongs.get(songId)?.artwork),false);
      }
      const p = structuredClone(track.p);
      p.libraryKey = id();
      p.songId = songId;
      p.version = name;
      if (!duplicate) p.notes = [];
      delete p.demo;
      delete p.songOnly;
      if (p.sections?.Metadata) p.sections.Metadata = p.sections.Metadata.filter(line => !/^BeatmapID\s*:/i.test(line));
      if (p.sections) delete p.sections.HitObjects;
      await prepareAssets(track.m,p);
      await persist({version:1,p,pos:0,mode:'edit',peaks:track.peaks},undefined,
          songSummary(p.libraryKey,p,track.b.duration*1000,track.m.artwork || bundledSongs.get(songId)?.artwork),true,{fallbackMedia:track.m});
      dialog.close();
      library.hide();
      setProject(p,track.m,track.b,track.peaks,0,'edit');
      $('saveText').textContent = 'Saved locally';
    } catch (e) {
      error.hidden = false; error.textContent = e?.message || 'Could not create this beatmap.';
    } finally { busy = false; button.disabled = false; }
  };
}
$('createDifficulty').onclick = () => createDifficulty(false);
$('duplicateDifficulty').onclick = () => createDifficulty(true);

function confirmLibraryDeletion(wholeSong) {
  const charts = selectedSongGroup();
  if (!charts) return;
  const key = library.selected, selected = charts.find(entry => entry.key === key);
  if (!wholeSong && selected.songOnly) return;
  const songId = selected.songId || key;
  const count = charts.filter(entry => !entry.songOnly).length;
  const label = wholeSong ? 'Delete song' : 'Delete beatmap';
  const message = wholeSong ? 'Remove <strong>' + esc(selected.title) + '</strong> from your library?' +
      (count ? ' This deletes ' + (count === 1 ? 'its beatmap' : 'all '+count+' beatmaps') + ' and associated local scores.' : '') :
      'Delete <strong>' + esc(selected.version) + '</strong> from ' + esc(selected.title) +
      ' and remove this difficulty’s local scores? The song will stay in your library.';
  modal(label+'?', '<p>'+message+' This cannot be undone.</p><div class="cover-actions">' +
      '<button class="btn" id="cancelDeleteSong">Cancel</button><button class="btn bright" id="confirmDeleteSong">'+label+'</button></div>');
  $('cancelDeleteSong').focus();
  $('cancelDeleteSong').onclick = () => dialog.close();
  $('confirmDeleteSong').onclick = async () => {
    if (busy) return;
    busy = true;
    const button = $('confirmDeleteSong');
    button.disabled = true;
    try {
      await saveCurrentSong();
      await pendingPlay;
      let nextKey;
      if (wholeSong) await deleteSong(songId);
      else {
        // An unopened bundled song only has its assets on disk. First give it
        // the same persistent audio and timing record as an imported song.
        if (bundledSongs.has(key) && !(await restore(key))) {
          const track = await readSong(key);
          await persist({version:1,p:track.p,pos:0,mode:'edit',peaks:track.peaks},track.m,
              songSummary(key,track.p,track.b.duration*1000,track.m.artwork || bundledSongs.get(key).artwork),false);
        }
        nextKey = await deleteBeatmap(key);
      }
      if (wholeSong ? songId === (s.p.songId || s.p.libraryKey) : key === s.p.libraryKey) {
        clearTimeout(saveTimer);
        buffer = media = null;
        mediaDirty = false;
        if (assets.cover) URL.revokeObjectURL(assets.cover);
        assets = {samples:new Map()};
      }
      dialog.close();
      await reloadLibrary(nextKey);
      msg(wholeSong ? 'Song deleted.' : 'Beatmap deleted.');
    } catch (e) { msg(e?.message || (wholeSong ? 'Could not delete this song.' : 'Could not delete this beatmap.')); }
    finally { busy = false; button.disabled = false; }
  };
}
$('deleteSong').onclick = () => confirmLibraryDeletion(true);
$('deleteDifficulty').onclick = () => confirmLibraryDeletion(false);
async function readSong(key) {
  if(key===s.p.libraryKey && buffer) return {p:s.p,m:media,b:buffer,peaks:s.peaks,pos:s.pos};
  const saved=await restore(key);
  const entry=bundledSongs.get(key);
  if(!saved && !entry) throw Error('This beatmap could not be opened.');
  let m=saved?.media;
  if(!m) {
    const response=await fetch(entry.file);
    if(!response.ok) throw Error('Song audio could not be opened.');
    m={blob:await response.blob(),archive:null,chartPath:null};
  }
  const p=saved?.chart.p || structuredClone(entry.p);
  const sameAudio = buffer && (p.songId || key) === (s.p.songId || s.p.libraryKey);
  const b = sameAudio ? buffer : await audio().ctx.decodeAudioData(await m.blob.arrayBuffer());
  p.libraryKey=key;
  return {p,m,b,peaks:saved?.chart.peaks || waveformPeaks(b),pos:saved?.chart.pos || 0,needsMedia:!saved?.media?.blob};
}
async function openLibrarySong(key,target) {
  if (busy || !library?.visible || target !== s.mode) return;
  busy=true;
  stopSongPreview();
  try {
    if (target==='practice') await audio().unlock();
    const track=await readSong(key);
    if(track.p!==s.p) {
      await prepareAssets(track.m,track.p);
      setProject(track.p,track.m,track.b,track.peaks,target==='edit'?track.pos:0,target);
      schedule(track.needsMedia);
    } else mode(target);
    library.hide();
    if(target==='practice') seek(0);
    refresh();
  } catch(e) {msg(e.message);return}
  finally {busy=false;refresh()}
  if (target==='practice') {
    await start('practice');
    if (!s.running && !pauseScreen.open) await showSongSelect();
  }
}
function stopSongPreview() {
  previewGeneration++;
  if(previewSource) {previewSource.onended=null;previewSource.stop();previewSource.disconnect();previewSource=null}
  $('songPreview').setAttribute('aria-pressed','false');
}
async function previewLibrarySong(key) {
  const playing=$('songPreview').getAttribute('aria-pressed')==='true';
  stopSongPreview();
  if(!key || playing || busy) return;
  const generation=previewGeneration;
  $('songPreview').setAttribute('aria-pressed','true');
  try {
    await audio().unlock();
    const {b}=await readSong(key);
    if(previewGeneration!==generation || !library.visible) return;
    const source=sound.ctx.createBufferSource();
    previewSource=source;source.buffer=b;source.connect(sound.music);
    source.onended=()=>{source.disconnect();previewSource=null;$('songPreview').setAttribute('aria-pressed','false')};
    const offset=Math.min(b.duration*.25,18);
    source.start(0,offset,Math.min(12,b.duration-offset));
  } catch(e) {if(generation===previewGeneration){stopSongPreview();msg(e.message)}}
}
function updateDesktopScene(practice) {
  const selecting = !!library?.visible;
  $('saveBeatmap').hidden=selecting || practice;
  $('saveBeatmap').disabled=busy;
  $('dockSongs').hidden = selecting;
  $('dockPlay').hidden = !selecting;
  $('dockEdit').hidden = !selecting;
  $('dockPlay').setAttribute('aria-pressed', practice);
  $('dockEdit').setAttribute('aria-pressed', !practice);
  $('dockExport').hidden = selecting || practice;
  $('dockImport').hidden = selecting;
  $('gameDock').hidden = practice && !selecting;
  $('desktopPause').hidden=!s.running;
}
function installDesktopScene() {
  const controls=document.createElement('div');controls.className='desktop-controls';
  controls.innerHTML='<button id="desktopPause" title="Pause (Esc)"><i data-i="pause"></i>Pause <kbd>Esc</kbd></button>';
  document.querySelector('.transport').prepend(controls);
  $('desktopPause').onclick=openPauseMenu;
}
if (desktop) {
  installDesktopScene();
  new ResizeObserver(([entry]) => {
    document.body.style.setProperty('--track-height', entry.borderBoxSize[0].blockSize + 'px');
  }).observe(document.querySelector('.track'));
  library = new SongSelect(openLibrarySong, previewLibrarySong, stopSongPreview, async key => {
    await pendingPlay;
    return playsForSong(key);
  });
  $('gameDock').hidden=false;
  $('dockSongs').onclick=()=>showSongSelect();
  $('saveBeatmap').onclick=()=>showSongSelect(true);
  $('songScores').onclick=showLocalScores;
  for(const [dock,id] of [['dockPlay','playTab'],['dockEdit','editorTab'],['dockSettings','settings'],['dockImport','importBtn'],['dockExport','exportBtn']])
    $(dock).onclick=()=>$(id).click();
  window.tap4kSaveBeforeQuit = async () => {
    blur();
    await Promise.all([saveCurrentSong(),pendingPlay]);
  };
}
const fps = new FrameRateCounter($('fps'));
const frameClock = new FrameClock(loop);
document.fonts.ready.then(() => { dirty = true });
new ResizeObserver(() => dirty = true).observe(grid);
new ResizeObserver(() => dirty = true).observe(wave);
icons();
refresh();
frameClock.requestFallback();
async function boot() {
  try {
    try {
      await audio().loadWhiteCat();
    } catch {
      if (prefs.kit === 'WhiteCat') prefs.kit = 'Porcelain';
      msg('WhiteCat audio unavailable. Using the built-in hitsounds.');
    }
    let cached;
    try {
      cached = await restore()
    } catch {
    }
    if (cached?.chart?.version === 1 && cached.media?.blob) {
      try {
        const b = await audio().ctx.decodeAudioData(await cached.media.blob.arrayBuffer());
        await prepareAssets(cached.media, cached.chart.p);
        mediaDirty = !cached.chart.p.libraryKey;
        setProject(cached.chart.p, cached.media, b, cached.chart.peaks, cached.chart.pos, desktop && cached.chart.mode === 'practice' ? 'practice' : 'edit');
        $('saveText').textContent = 'Saved locally';
        return
      } catch {
        msg('Saved audio could not be opened. Loading the demo.')
      }
    }
    if (desktop && (await deletedSongs()).length) {
      await reloadLibrary();
      if (library.selected) {
        const track = await readSong(library.selected);
        await prepareAssets(track.m,track.p);
        setProject(track.p,track.m,track.b,track.peaks,track.pos,'practice');
        mediaDirty = !!track.needsMedia;
      }
      $('saveText').textContent = 'Saved locally';
      return;
    }
    const res = await fetch('./assets/violet-horizon.mp3');
    if (!res.ok) throw Error('Demo audio unavailable. Import a song to begin.');
    const blob = await res.blob(), b = await audio().ctx.decodeAudioData(await blob.arrayBuffer()),
          peaks = waveformPeaks(b);
    setProject(s.p, {blob, archive: null, chartPath: null}, b, peaks, desktop ? 0 : 15000, desktop ? 'practice' : 'edit');
    mediaDirty = true;
  } catch (e) {
    msg(e.message)
  } finally {
    busy = false;
    initial = false;
    if (mediaDirty) schedule(true);
    if (desktop && media) await showSongSelect();
    refresh()
  }
}
installDropdowns(document);
installFormControls(document);
boot();
