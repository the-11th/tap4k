import { keyName, lanes } from './keybinds.js';
import { hitsoundMode, tapMeasurement, calibrationResult, calibrationTaps } from './offset.js';

const period = 600,
  countIn = 4;
const signed = (ms) => (ms > 0 ? '+' : '') + ms + ' ms';

export function openCalibration({
  modal,
  dialog,
  bindings,
  resolve,
  current,
  kit,
  hitTiming = 'Auto',
  getMixer,
  back,
  apply,
  onClose,
}) {
  const tapKeys = lanes.map((id) => keyName(bindings[id])).join(' / ');
  modal(
    'Timing offset',
    `
    <div class="cal-heading"><strong id="calPhase">Tap calibration</strong><span>100 BPM · 4/4</span></div>
    <p id="calHelp">Listen for four clicks, then tap ${tapKeys} once per beat. Follow the sound using your usual headphones or speakers.</p>
    <button type="button" id="tapPad" class="cal-pad"><span id="calPrompt">Listen for the count-in</span>
      <span id="calTrack" hidden aria-hidden="true"><i></i><i></i><i></i><i></i></span>
    </button>
    <div><div class="cal-meter" id="calMeter" aria-hidden="true"></div>
      <div class="cal-scale"><span>Early</span><span>On time</span><span>Late</span></div></div>
    <output id="calStatus" role="status">Starting metronome</output>
    <div id="calAdjust" class="cal-adjust" hidden>
      <button id="calMinus" class="btn" aria-label="Decrease preview offset by one millisecond">−</button>
      <strong id="calValue"></strong>
      <button id="calPlus" class="btn" aria-label="Increase preview offset by one millisecond">+</button>
    </div>
    <div class="cal-actions"><button id="backOptions" class="btn">Back</button>
      <button id="calSwitch" class="btn">Fine-tune manually</button>
      <button id="applyOffset" class="btn bright" hidden>Apply offset</button></div>`
  );
  const el = (id) => dialog.querySelector('#' + id);
  const status = el('calStatus'),
    pad = el('tapPad'),
    track = el('calTrack'),
    meter = el('calMeter');
  const marks = [],
    errors = [];
  let phase = 'measure',
    draft = current,
    first,
    nextBeat = 0,
    lastBeat = -1,
    frame,
    clickTimer;
  let mixer,
    output,
    closed = false,
    message = '';
  const voices = new Set(),
    scheduled = new Set();

  function stop() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(frame);
    clearInterval(clickTimer);
    for (const voice of voices) voice.stop();
    voices.clear();
    output?.disconnect();
    window.removeEventListener('keydown', keydown, true);
    window.removeEventListener('blur', cancel);
    document.removeEventListener('visibilitychange', visibility);
    mixer?.ctx.removeEventListener('statechange', interrupted);
    dialog.removeEventListener('close', stop);
    onClose();
  }
  function cancel() {
    stop();
    if (dialog.open) back();
  }
  function visibility() {
    if (document.hidden) cancel();
  }
  function interrupted() {
    if (mixer.ctx.state !== 'running') cancel();
  }
  function renderValue() {
    el('calValue').textContent = signed(draft);
    el('calMinus').disabled = draft <= -500;
    el('calPlus').disabled = draft >= 500;
  }
  function adjust(amount) {
    draft = Math.min(500, Math.max(-500, draft + amount));
    meter.replaceChildren();
    marks.length = 0;
    renderValue();
    status.textContent = 'Saved offset ' + signed(current) + ' · Tap to check timing';
  }
  function preview() {
    phase = 'preview';
    el('calPhase').textContent = 'Check your offset';
    el('calHelp').textContent =
      `Tap with the click as notes cross the judgement line. If taps stay late, decrease the offset. If early, increase it. Use ${keyName(bindings.calMinus)} / ${keyName(bindings.calPlus)} for 1 ms or ${keyName(bindings.calLess)} / ${keyName(bindings.calMore)} for 5 ms.`;
    status.textContent = message || 'Previewing your saved offset · ' + signed(current);
    el('calPrompt').hidden = true;
    track.hidden = false;
    pad.setAttribute('aria-label', 'Tap to test the preview offset');
    el('calSwitch').textContent = 'Measure again';
    el('calAdjust').hidden = el('applyOffset').hidden = false;
    meter.replaceChildren();
    marks.length = 0;
    renderValue();
  }
  function restart() {
    errors.length = marks.length = 0;
    meter.replaceChildren();
    lastBeat = -1;
    phase = 'measure';
    message = '';
    draft = current;
    el('calPhase').textContent = 'Tap calibration';
    el('calHelp').textContent = `Listen for four clicks, then tap ${tapKeys} once per beat.`;
    el('calPrompt').hidden = false;
    el('calPrompt').textContent = 'Listen for the count-in';
    pad.setAttribute('aria-label', 'Tap to the beat');
    track.hidden = el('calAdjust').hidden = el('applyOffset').hidden = true;
    el('calSwitch').textContent = 'Fine-tune manually';
    status.textContent = 'Count-in · 4 beats';
    for (const voice of voices) voice.stop();
    startClicks();
  }
  function mark(error) {
    const tick = document.createElement('i');
    tick.style.left = Math.max(1, Math.min(99, 50 + (error / period) * 100)) + '%';
    meter.append(tick);
    marks.push(tick);
    if (marks.length > calibrationTaps) marks.shift().remove();
  }
  function tap(stamp) {
    if (!mixer || first == null || phase === 'retry') return;
    const elapsed = (mixer.outputTime(stamp) - first) * 1000;
    // The click is fixed. With a positive offset the gameplay judgement line crosses earlier.
    const checking = phase === 'preview';
    // Match the intended beat around the existing setting, even when latency is over half a beat.
    const reference = checking ? draft : current;
    const m = tapMeasurement(elapsed + reference, period, lastBeat, checking ? 0 : countIn);
    if (checking && hitsoundMode(hitTiming, draft) === 'Live') {
      const voice = mixer.sound(kit, false, mixer.tapTime(stamp, draft));
      trackVoice(voice);
    }
    if (!m || !scheduled.has(m.beat)) return;
    lastBeat = m.beat;
    mark(m.error);
    const ms = Math.round(Math.abs(m.error));
    const timing = ms ? ms + ' ms ' + (m.error < 0 ? 'early' : 'late') : 'On time';
    if (checking) {
      status.textContent = timing;
      return;
    }
    errors.push(m.error - reference);
    el('calPrompt').textContent = errors.length + ' / ' + calibrationTaps;
    status.textContent = timing;
    if (errors.length !== calibrationTaps) return;
    const result = calibrationResult(errors, current);
    if (result) {
      draft = result.offset;
      const label = draft === current ? 'Saved offset confirmed' : 'Suggested ' + signed(draft);
      message = label + ' · ' + result.kept + ' steady taps · ' + result.spread + ' ms median deviation';
      preview();
    } else {
      phase = 'retry';
      el('calPrompt').textContent = 'Tap here to retry';
      status.textContent = 'Tap timing varied. Try again or fine-tune manually.';
    }
  }
  function keydown(e) {
    if (!dialog.open) return;
    const action = resolve(e);
    const delta = { calMinus: -1, calPlus: 1, calLess: -5, calMore: 5 }[action];
    if (phase === 'preview' && delta) {
      e.preventDefault();
      adjust(delta);
      return;
    }
    if (!lanes.includes(action) && action !== 'calTap') return;
    if (e.code === 'Space' && e.target.closest?.('button') && e.target !== pad) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) {
      if (phase === 'retry') restart();
      else tap(e.timeStamp);
    }
  }
  function trackVoice(voice) {
    voices.add(voice);
    voice.addEventListener('ended', () => voices.delete(voice), { once: true });
  }
  function startClicks() {
    first = mixer.ctx.currentTime + 0.18;
    nextBeat = 0;
    scheduled.clear();
    // Put the entire measured phrase on the audio clock before the count-in.
    scheduleClicks(first + ((countIn + calibrationTaps) * period) / 1000);
  }
  function scheduleClicks(horizon = mixer.ctx.currentTime + 1.2) {
    if (phase === 'retry') return;
    const now = mixer.ctx.currentTime;
    const elapsedBeat = ((now - first) * 1000) / period;
    for (const beat of scheduled) if (beat < elapsedBeat - 4) scheduled.delete(beat);
    nextBeat = Math.max(nextBeat, Math.ceil(elapsedBeat));
    while (first + (nextBeat * period) / 1000 <= horizon) {
      const beat = nextBeat++,
        accent = beat % 4 === 0;
      trackVoice(
        mixer.sample(
          mixer.kitBuffer('Glass', accent),
          accent ? 1.3 : 1,
          first + (beat * period) / 1000,
          output
        )
      );
      scheduled.add(beat);
    }
  }
  function tick() {
    if (closed) return;
    const elapsed = (mixer.outputTime() - first) * 1000;
    if (
      phase === 'measure' &&
      !errors.length &&
      elapsed >= (countIn - 0.45) * period &&
      el('calPrompt').textContent !== 'Tap with the click'
    ) {
      el('calPrompt').textContent = 'Tap with the click';
      status.textContent = '0 / ' + calibrationTaps + ' taps';
    }
    if (phase === 'preview') {
      const beat = (elapsed + draft) / period;
      for (let lane = 0; lane < 4; lane++) {
        const beatsUntil = ((((lane - beat + 0.22) % 4) + 4) % 4) - 0.22;
        track.children[lane].style.top = 80 - beatsUntil * 52 + '%';
      }
    }
    frame = requestAnimationFrame(tick);
  }
  el('backOptions').onclick = cancel;
  el('calMinus').onclick = () => adjust(-1);
  el('calPlus').onclick = () => adjust(1);
  el('applyOffset').onclick = () => apply(draft);
  el('calSwitch').onclick = () => {
    if (!mixer || first == null) return;
    if (phase === 'preview') restart();
    else preview();
  };
  pad.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (phase === 'retry') restart();
    else tap(e.timeStamp);
  };
  pad.onclick = (e) => {
    if (e.detail !== 0) return;
    if (phase === 'retry') restart();
    else tap(e.timeStamp);
  };
  window.addEventListener('keydown', keydown, true);
  window.addEventListener('blur', cancel);
  document.addEventListener('visibilitychange', visibility);
  dialog.addEventListener('close', stop);
  getMixer()
    .then((ready) => {
      if (closed) return;
      mixer = ready;
      output = mixer.ctx.createGain();
      output.gain.value = 0.65;
      output.connect(mixer.ctx.destination);
      mixer.ctx.addEventListener('statechange', interrupted);
      startClicks();
      clickTimer = setInterval(() => scheduleClicks(), 200);
      status.textContent = 'Count-in · 4 beats';
      tick();
    })
    .catch(() => {
      if (closed) return;
      stop();
      status.textContent = 'Audio unavailable. Return to Audio settings and try again.';
      el('calSwitch').disabled = pad.disabled = true;
    });
  return stop;
}
