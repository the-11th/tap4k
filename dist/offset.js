// Universal offset is in real milliseconds, independent of playback rate.
// A positive offset brings the judgement line crossing earlier in the song.
export function beatmapTime(songTime, offset, rate = 1) {
  return songTime + offset * rate;
}
export function savedOffset(settings) {
  const value = Number(settings.universalOffset ?? -(Number(settings.calibration) || 0));
  return Number.isFinite(value) ? Math.min(500, Math.max(-500, Math.round(value))) : 0;
}
// Real milliseconds, independent of playback rate. Keep the user's choice for
// when calibration returns to the live range.
const muteThresholdMs = 100;
export const hitsoundModes = ['Auto', 'Beatmap', 'Off'];
export function hitsoundMode(mode, offset, transport = 'practice') {
  if (transport === 'play' || transport === 'record') return 'Beatmap';
  if (transport !== 'practice' || Math.abs(offset) >= muteThresholdMs) return 'Off';
  return mode === 'Auto' ? 'Live' : mode;
}
export function hitsoundHint(mode, offset) {
  if (Math.abs(offset) >= muteThresholdMs)
    return `Gameplay hitsounds muted at ${offset} ms. The editor plays the beatmap with the music.`;
  if (mode === 'Beatmap') return 'Plays every mapped note with the music, including misses.';
  if (mode === 'Off') return 'Gameplay hitsounds are off. The editor plays the beatmap with the music.';
  return `Plays on key press. Gameplay hitsounds mute at offsets of ±${muteThresholdMs} ms or more.`;
}
export function tapMeasurement(elapsed, period, lastBeat, countIn = 4) {
  const beat = Math.round(elapsed / period),
    error = elapsed - beat * period;
  if (beat < countIn || beat <= lastBeat || Math.abs(error) > period * 0.44) return null;
  return { beat, error };
}
function median(values) {
  const a = [...values].sort((x, y) => x - y),
    mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}
export const calibrationTaps = 16;

export function calibrationResult(errors, current = 0) {
  if (errors.length !== calibrationTaps) return null;
  const center = median(errors);
  const spread = median(errors.map((error) => Math.abs(error - center)));
  const kept = errors.filter((error) => Math.abs(error - center) <= Math.max(18, 3 * spread));
  // A gradual change of tapping pace can give a misleadingly narrow middle.
  const drift = Math.abs(median(errors.slice(0, 8)) - median(errors.slice(8)));
  if (kept.length < 12 || spread > 22 || drift > 32) return null;
  const measured = Math.round(-median(kept)) || 0;
  if (Math.abs(measured) > 500) return null;
  // Sub-millisecond rounding and ordinary tap scatter should not prompt an offset change.
  const tolerance = Math.max(1, Math.min(8, (2 * spread) / Math.sqrt(kept.length)));
  const offset = Math.abs(measured - current) <= tolerance ? current : measured;
  return { offset, spread: Math.round(spread), kept: kept.length };
}
