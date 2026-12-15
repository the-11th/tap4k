import { clamp, fmt, id, section } from './core.js';
import { waveFile } from './samples.js';

export function trimProject(original, start, end) {
  const p = structuredClone(original);
  p.libraryKey = id();
  p.addedAt = Date.now();
  delete p.songId;
  delete p.revisions;
  if (p.bookmarks)
    p.bookmarks = p.bookmarks.filter((m) => m.t >= start && m.t < end).map((m) => ({ ...m, t: m.t - start }));
  p.version += ' (trimmed)';
  p.audioName = 'trimmed-track.wav';
  const active = section(start, p.points);
  p.points = [
    active,
    ...p.points.filter((point) => point !== active && point.t > start && point.t < end),
  ].map((point) => ({ ...point, t: point.t - start }));
  p.notes = p.notes
    .filter((note) => note.t < end && (note.t >= start || note.end > start))
    .map((note) => ({
      ...note,
      t: Math.max(0, note.t - start),
      end: note.end == null ? null : Math.min(end, note.end) - start,
    }));
  return p;
}

export function cutAudio(ctx, input, start, end) {
  const frame = (ms) => clamp(Math.round((ms * input.sampleRate) / 1000), 0, input.length);
  const from = frame(start),
    to = frame(end);
  if (to <= from) throw Error('Choose a longer audio selection.');
  const cut = ctx.createBuffer(input.numberOfChannels, to - from, input.sampleRate);
  for (let channel = 0; channel < cut.numberOfChannels; channel++)
    cut.copyToChannel(input.getChannelData(channel).subarray(from, to), channel);
  return { buffer: cut, blob: new Blob([waveFile(cut)], { type: 'audio/wav' }) };
}

export function openAudioTrim({ modal, buffer, peaks, getMixer, onSave }) {
  const duration = Math.ceil(buffer.duration * 1000);
  modal(
    'Trim audio',
    `
    <div class="trim-editor">
      <canvas id="trimWave" width="960" height="150" aria-label="Waveform and selected audio range"></canvas>
      <div class="trim-fields">
        <label>Start (seconds)<input type="number" id="trimStart" min="0" step=".001"></label>
        <label>End (seconds)<input type="number" id="trimEnd" min="0" step=".001"></label>
      </div>
      <small>Drag either edge to trim. Notes and timing points move with the audio in the new beatmap.</small>
      <output id="trimDuration" aria-live="polite"></output>
      <div class="cover-actions"><button id="previewTrim" class="btn" type="button">Preview selection</button>
      <button id="applyTrim" class="btn bright" type="button">Save trimmed copy</button></div>
    </div>`
  );
  const byId = (id) => document.getElementById(id);
  const canvas = byId('trimWave'),
    ctx = canvas.getContext('2d');
  const first = byId('trimStart'),
    last = byId('trimEnd');
  const status = byId('trimDuration'),
    save = byId('applyTrim'),
    preview = byId('previewTrim');
  const dialog = canvas.closest('dialog');
  first.value = 0;
  last.value = last.max = first.max = duration / 1000;
  let start = 0,
    end = duration,
    valid = true,
    edge,
    player,
    generation = 0;
  function stopPreview() {
    generation++;
    if (player) {
      player.onended = null;
      player.stop();
      player.disconnect();
      player = null;
    }
    preview.setAttribute('aria-pressed', 'false');
    preview.textContent = 'Preview selection';
  }
  window.addEventListener('tap4kaudioroutechange', stopPreview);
  dialog.addEventListener(
    'close',
    () => {
      window.removeEventListener('tap4kaudioroutechange', stopPreview);
      stopPreview();
    },
    { once: true }
  );
  function update() {
    stopPreview();
    start = Math.round(first.valueAsNumber * 1000);
    end = Math.round(last.valueAsNumber * 1000);
    valid = Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end <= duration && end > start;
    preview.disabled = !valid;
    save.disabled = !valid || (start === 0 && end === duration);
    status.textContent = valid
      ? 'Selection  ' + fmt(end - start, true)
      : 'Choose an end after the start, within the track.';
    const w = canvas.width,
      h = canvas.height,
      x1 = (start / duration) * w,
      x2 = (end / duration) * w;
    ctx.fillStyle = '#201b25';
    ctx.fillRect(0, 0, w, h);
    if (valid) {
      ctx.fillStyle = '#472e40';
      ctx.fillRect(x1, 0, x2 - x1, h);
    }
    for (let i = 0; i < peaks.length; i++) {
      const x = (i * w) / peaks.length,
        height = Math.max(2, peaks[i] * (h - 16));
      ctx.fillStyle = valid && x >= x1 && x < x2 ? '#f5b7d4' : '#776e7c';
      ctx.fillRect(x, (h - height) / 2, Math.max(1, w / peaks.length - 1), height);
    }
    if (valid)
      for (const x of [x1, x2]) {
        ctx.fillStyle = '#fff0f7';
        ctx.fillRect(clamp(x - 2, 0, w - 4), 0, 4, h);
        ctx.fillRect(clamp(x - 6, 0, w - 12), h / 2 - 10, 12, 20);
      }
  }
  first.oninput = last.oninput = update;
  function pointerMs(event) {
    const rect = canvas.getBoundingClientRect();
    return Math.round(clamp((event.clientX - rect.left) / rect.width, 0, 1) * duration);
  }
  canvas.onpointerdown = (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    if (!valid) {
      first.value = 0;
      last.value = duration / 1000;
      update();
    }
    const at = pointerMs(event);
    edge = Math.abs(at - start) < Math.abs(at - end) ? first : last;
    canvas.setPointerCapture(event.pointerId);
    canvas.onpointermove(event);
  };
  canvas.onpointermove = (event) => {
    if (!edge || !canvas.hasPointerCapture(event.pointerId)) return;
    const at = pointerMs(event);
    edge.value = (edge === first ? Math.min(at, end - 1) : Math.max(at, start + 1)) / 1000;
    update();
  };
  canvas.onlostpointercapture = () => {
    edge = null;
  };
  preview.onclick = async () => {
    if (player) {
      stopPreview();
      return;
    }
    const request = ++generation;
    try {
      const mixer = await getMixer();
      if (!dialog.open || !canvas.isConnected || request !== generation) return;
      player = mixer.ctx.createBufferSource();
      player.buffer = buffer;
      player.connect(mixer.music);
      player.onended = stopPreview;
      player.start(0, start / 1000, (end - start) / 1000);
      preview.setAttribute('aria-pressed', 'true');
      preview.textContent = 'Stop preview';
    } catch {
      stopPreview();
      status.textContent = 'Could not preview this selection.';
    }
  };
  save.onclick = async () => {
    stopPreview();
    save.disabled = true;
    try {
      await onSave(start, end);
    } catch (error) {
      status.textContent = error.message || 'Could not save the trimmed beatmap.';
      save.disabled = false;
    }
  };
  update();
}
