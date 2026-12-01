// Universal offset is in real milliseconds, independent of playback rate.
// A positive offset brings the judgement line crossing earlier in the song.
export function beatmapTime(songTime, offset, rate = 1) {
  return songTime + offset * rate
}
export function savedOffset(settings) {
  const value = Number(settings.universalOffset ?? -(Number(settings.calibration) || 0));
  return Number.isFinite(value) ? Math.min(500, Math.max(-500, Math.round(value))) : 0;
}
export function tapMeasurement(elapsed, period, lastBeat) {
  const beat = Math.round(elapsed / period), error = elapsed - beat * period;
  if (beat < 2 || beat <= lastBeat || Math.abs(error) > period * .44) return null;
  return {beat, error};
}
function median(values) {
  const a = [...values].sort((x, y) => x - y), mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2
}
export function offsetEstimate(errors) {
  if (errors.length < 8) return null;
  const mid = median(errors), mad = median(errors.map(e => Math.abs(e - mid)));
  const kept = errors.filter(e => Math.abs(e - mid) <= Math.max(18, 3 * mad));
  if (kept.length < 6 || mad > 35) return null;
  return Math.round(-median(kept)) || 0;
}
