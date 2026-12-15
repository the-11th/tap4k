import { difficultySectionMs } from './difficulty.js';
import { clamp, partitionPoint } from './core.js';
import { chartIndex, scrollDistance, timeAtDistance, visitVisibleNotes } from './chart-index.js';

const laneLayouts = new WeakMap();
const motionPreference = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
let reducedMotion = motionPreference?.matches;
motionPreference?.addEventListener('change', (e) => {
  reducedMotion = e.matches;
});
const hitDuration = 140;
export const palettes = {
  Orchid: ['#ed88b4', '#ad93f0', '#ad93f0', '#ed88b4'],
  Glacier: ['#72d6de', '#93aaf6', '#93aaf6', '#72d6de'],
  Mono: ['#e0dce6', '#a6a3af', '#a6a3af', '#e0dce6'],
};
function surface(c, w = c.clientWidth, h = c.clientHeight, inset = 0) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const pixels = Math.round((w - 2 * inset) * dpr),
    lines = Math.round(h * dpr);
  if (c.width !== pixels) c.width = pixels;
  if (c.height !== lines) c.height = lines;
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, -inset * dpr, 0);
  return { g, w, h };
}
export function waveform(
  c,
  peaks,
  t,
  duration,
  points = [],
  range,
  bookmarks = [],
  marks = {},
  looping = false
) {
  const { g, w, h } = surface(c);
  g.clearRect(0, 0, w, h);
  const head = clamp(t / duration, 0, 1) * w,
    mid = h * 0.54;
  g.fillStyle = '#322b35';
  g.fillRect(0, mid, w, 1);
  const count = Math.max(1, Math.floor(w / 3.7));
  for (let i = 0; i < count; i++) {
    const p = peaks[Math.min(peaks.length - 1, Math.floor((i / count) * peaks.length))] || 0,
      bar = Math.max(2, Math.pow(p, 0.78) * (h - 9));
    g.fillStyle = (i / count) * w <= head ? '#e795b9' : '#756377';
    g.fillRect((i / count) * w, mid - bar * 0.5, Math.max(1, w / count - 1.3), bar);
  }
  if (range) {
    g.fillStyle = '#d38fc24d';
    g.fillRect((w * range[0]) / duration, 0, Math.max(2, (w * (range[1] - range[0])) / duration), h);
  }
  for (const point of points.slice(1)) {
    const x = Math.round((point.t / duration) * w) + 0.5;
    g.fillStyle = '#e1b59b';
    g.fillRect(x, 0, 1, h);
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 5, 0);
    g.lineTo(x, 5);
    g.fill();
  }
  if (looping) {
    g.fillStyle = '#a496ff2c';
    g.fillRect((w * marks.a) / duration, 0, (w * (marks.b - marks.a)) / duration, h);
  }
  g.fillStyle = looping ? '#c4a9ff' : '#938aa9';
  for (const t of [marks.a, marks.b]) if (t != null) g.fillRect(Math.min(w - 2, (w * t) / duration), 0, 2, h);
  for (const mark of bookmarks) {
    const x = clamp((w * mark.t) / duration, 3, w - 3);
    g.fillStyle = '#85e5dd';
    g.fillRect(x - 0.5, 0, 1, h);
    g.beginPath();
    g.moveTo(x - 3, h);
    g.lineTo(x, h - 6);
    g.lineTo(x + 3, h);
    g.fill();
  }
  g.strokeStyle = '#ffb2d1';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(head, 0.5);
  g.lineTo(head, h);
  g.stroke();
  g.fillStyle = '#ffacd0';
  g.beginPath();
  g.moveTo(head - 4, 0);
  g.lineTo(head + 4, 0);
  g.lineTo(head, 6);
  g.fill();
}
export function geometry(c, s, t) {
  const w = c.clientWidth,
    h = c.clientHeight,
    baseWidth = s.desktop ? Math.min(420, h * 0.55, w * 0.38) : Math.min(430, w * (w < 470 ? 0.72 : 0.56)),
    width = Math.round(baseWidth / 4) * 4 * 0.64,
    left = Math.floor((w - width) / 2),
    hit = h - 47 - (s.desktop ? 18.5 : 17.5),
    rate = s.prefs.rate || 1,
    scale = ((Math.max(1, h - 55) / 1350) * s.prefs.speed) / rate,
    segments = s.prefs.sv ? chartIndex(s.p).segments : null,
    origin = scrollDistance(segments, t);
  return {
    w,
    h,
    width,
    left,
    hit,
    col: width / 4,
    y: (ms) => hit - (scrollDistance(segments, ms) - origin) * scale,
    time: (y) => timeAtDistance(segments, origin + (hit - y) / scale),
    scale,
  };
}
// Cache a small, feathered highlight per skin color. A chord costs at most
// four image draws, even when successive taps overlap in the same lane.
const highlights = new Map();
function highlight(color) {
  if (highlights.has(color)) return highlights.get(color);
  const strip = document.createElement('canvas');
  strip.width = 144;
  strip.height = 48;
  const ctx = strip.getContext('2d');
  ctx.setTransform(72, 0, 0, 24, 72, 24);
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  halo.addColorStop(0, color + 'b0');
  halo.addColorStop(1, color + '00');
  ctx.fillStyle = halo;
  ctx.fillRect(-1, -1, 2, 2);
  const line = ctx.createLinearGradient(-1, 0, 1, 0);
  line.addColorStop(0, color + '00');
  line.addColorStop(0.25, color);
  line.addColorStop(0.5, '#fff');
  line.addColorStop(0.75, color);
  line.addColorStop(1, color + '00');
  ctx.fillStyle = line;
  ctx.fillRect(-1, -1 / 12, 2, 1 / 6);
  highlights.set(color, strip);
  return strip;
}

// CSS centers the Retina bitmap in a full-width input surface. Leave a gutter
// for measure numbers and beat lines; the surrounding stage has no moving pixels.
function prepareLanes(c, geo, colors) {
  const { left, width, w, h, hit, col } = geo;
  const inset = Math.max(0, left - 48);
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const cached = laneLayouts.get(c);
  if (
    cached &&
    cached.w === w &&
    cached.h === h &&
    cached.hit === hit &&
    cached.width === width &&
    cached.dpr === dpr &&
    cached.colors === colors
  )
    return cached;
  const { g } = surface(c, w, h, inset);
  const bed = surface(c.previousElementSibling, w, h, inset).g;
  bed.clearRect(inset, 0, w - 2 * inset, h);
  const glows = [];
  for (let l = 0; l < 4; l++) {
    const x = left + col * l;
    bed.fillStyle = l === 0 || l === 3 ? '#1a1920' : '#17161e';
    bed.fillRect(x, 0, col, h);
    bed.fillStyle = l === 0 ? '#594458' : '#403345';
    bed.fillRect(x, 0, 1, h);
    bed.fillStyle = '#111015';
    bed.fillRect(x, hit + 7, col, h - hit - 7);
    bed.fillStyle = colors[l] + '18';
    bed.fillRect(x + 1, hit + 7, col - 1, h - hit - 7);
    bed.fillStyle = colors[l];
    bed.fillRect(x + 1, hit + 2, col - 1, 3);
    const glow = g.createLinearGradient(0, hit - 110, 0, hit);
    glow.addColorStop(0, 'transparent');
    glow.addColorStop(1, colors[l] + '65');
    glows.push(glow);
  }
  bed.fillStyle = '#594458';
  bed.fillRect(left + width, 0, 1, h);
  c.parentNode.style.setProperty('--lane-left', left + 'px');
  c.parentNode.style.setProperty('--lane-width', width + 'px');
  const layout = { w, h, width, hit, dpr, colors, inset, g, glows, strips: colors.map(highlight) };
  laneLayouts.set(c, layout);
  return layout;
}
export function renderGrid(c, s, t, frameTime = performance.now()) {
  const geo = geometry(c, s, t),
    { w, h, left, width, col, hit, y } = geo;
  const colors = palettes[s.prefs.skin] ?? palettes.Orchid;
  const { g, inset, glows, strips } = prepareLanes(c, geo, colors);
  g.clearRect(inset, 0, w - 2 * inset, h);
  g.save();
  g.beginPath();
  g.rect(inset, 0, w - 2 * inset, hit + 2);
  g.clip();
  for (const lane of s.pressed.keys()) {
    g.fillStyle = glows[lane];
    g.fillRect(left + lane * col, hit - 110, col, 110);
  }
  if (s.mode === 'edit' && s.sectionRange && !s.groupPreview) {
    const [a, b] = s.sectionRange;
    g.fillStyle = '#b775ad38';
    g.fillRect(left, y(b) - 3, width, Math.max(6, y(a) - y(b) + 6));
  }
  const index = chartIndex(s.p);
  const bottomTime = geo.time(hit + 24),
    topTime = geo.time(-16);
  const start = Math.max(0, bottomTime),
    end = Math.min(s.duration, topTime),
    points = s.p.points;
  g.font = '10px "Orbitron figures", sans-serif';
  g.textAlign = 'right';
  const firstSection = Math.max(0, partitionPoint(points, (p) => p.t <= start) - 1);
  for (let idx = firstSection; idx < points.length; idx++) {
    if (idx > firstSection && points[idx].t > end) break;
    const measure = index.measures[idx];
    const p = points[idx],
      next = points[idx + 1]?.t ?? Infinity,
      stop = Math.min(end, next - 0.01),
      displayDiv = s.mode === 'practice' ? 2 : s.prefs.div;
    const first = Math.ceil(((Math.max(start, idx ? p.t : 0) - p.t) / p.beat) * displayDiv - 1e-6),
      last = Math.floor(((stop - p.t) / p.beat) * displayDiv + 1e-6);
    const step = s.mode === 'practice' ? Math.max(1, p.meter) : 1;
    for (let j = Math.ceil(first / step) * step; j <= last; j += step) {
      const ms = p.t + (j * p.beat) / displayDiv,
        yy = Math.round(y(ms)) + 0.5;
      if (yy < 0 || yy > hit + 13) continue;
      const beat = j % displayDiv === 0,
        bar = j % (displayDiv * p.meter) === 0;
      g.fillStyle = bar
        ? s.mode === 'practice'
          ? '#34313b'
          : '#625268'
        : s.mode === 'practice'
          ? '#292630'
          : beat
            ? '#453c4c'
            : '#2d2733';
      g.fillRect(left - (bar ? 8 : beat ? 4 : 0), yy, width + (bar ? 15 : beat ? 8 : 0), bar ? 1.5 : 1);
      if (beat && s.mode === 'edit') {
        g.fillStyle = bar ? '#c3afcb' : '#8d8296';
        g.fillText(
          bar
            ? String(measure + Math.floor(j / displayDiv / p.meter)).padStart(3, '0')
            : String(((((j / displayDiv) % p.meter) + p.meter) % p.meter) + 1),
          left - 12,
          yy + 3
        );
      }
    }
  }
  // Use display time so hit feedback lasts equally long at every song rate.
  // Draw behind the next notes, keeping their silhouettes clear.
  if (s.running === 'practice' && !reducedMotion) {
    for (let lane = 0; lane < 4; lane++) {
      const age = frameTime - s.hitTimes[lane];
      if (age >= hitDuration) continue;
      const remaining = 1 - Math.max(0, age) / hitDuration;
      const fade = remaining * remaining;
      const span = col * (1 - 0.32 * fade);
      g.globalAlpha = 0.8 * fade;
      g.drawImage(strips[lane], left + (lane + 0.5) * col - span / 2, hit - 20 + 7 * fade, span, 24);
    }
    g.globalAlpha = 1;
  }
  function note(n, ghost = false) {
    if (s.mode === 'practice' && (s.judged.has(n.id) || (s.playFrom != null && n.t < s.playFrom - 2))) return;
    const yy = y(n.t),
      tail = n.end == null ? yy : y(n.end);
    if (tail > hit + 22 || yy < -13) return;
    const lane = s.mode === 'practice' && s.prefs.mirror ? 3 - n.lane : n.lane;
    const x = left + lane * col + 3,
      nw = col - 6,
      color = colors[lane],
      head = Math.min(yy, hit + 13),
      thickness = 15,
      top = head - thickness * 0.6;
    if (ghost) g.globalAlpha = 0.66;
    if (n.end != null) {
      g.fillStyle = color + '42';
      g.fillRect(x, tail, nw, head - tail);
      g.fillStyle = color + '8c';
      g.fillRect(x + 2, tail, 2, head - tail);
      g.fillRect(x + nw - 4, tail, 2, head - tail);
      g.fillStyle = color;
      g.fillRect(x, tail - thickness * 0.2, nw, thickness / 2);
    }
    g.fillStyle = color;
    g.fillRect(x, top, nw, thickness);
    g.fillStyle = '#ffffff63';
    g.fillRect(x + 2, top + 1, nw - 4, 2);
    if (s.mode === 'practice' && !ghost) return;
    if (s.comparison?.revised.has(n.id)) {
      g.fillStyle = '#97f0ca';
      g.fillRect(x - 2, top, 3, thickness);
    }
    if (
      !ghost &&
      s.mode === 'edit' &&
      s.reviewed?.project === s.p &&
      s.reviewed.notes === s.p.notes &&
      s.reviewed.ids.has(n.id)
    ) {
      g.fillStyle = '#97f0ca';
      g.fillRect(x + 2, top + 2, 4, thickness - 4);
      if (n.end != null) g.fillRect(x + 2, tail - 2, 4, 6);
    }
    if (n.locked) {
      g.fillStyle = '#262031';
      g.fillRect(x + nw - 11, top + 6, 7, 6);
      g.strokeStyle = '#262031';
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(x + nw - 7.5, top + 6, 2.2, Math.PI, 2 * Math.PI);
      g.stroke();
    }
    if (s.spacingAnchors?.has(n.id)) {
      g.strokeStyle = '#86c7ff';
      g.lineWidth = 2;
      g.strokeRect(x - 1, top - 1, nw + 2, thickness + 2);
    }
    if (s.suggestedAnchors?.has(n.id + ':end')) {
      g.strokeStyle = '#ffda85';
      g.lineWidth = 2;
      g.strokeRect(x - 2, tail - 5, nw + 4, 11);
    }
    if (s.suggestedAnchors?.has(n.id + ':start')) {
      g.strokeStyle = '#ffda85';
      g.lineWidth = 2;
      g.strokeRect(x - 3, top - 3, nw + 6, thickness + 6);
    }
    const inRange = s.sectionRange && n.t >= s.sectionRange[0] && n.t <= s.sectionRange[1];
    if (
      n.id === s.selected ||
      (s.mode === 'edit' && (s.sectionIds?.size ? s.sectionIds.has(n.id) : inRange))
    ) {
      g.strokeStyle = '#fff';
      g.lineWidth = 1.5;
      const row =
        s.prefs.highlightLine &&
        s.sectionIds?.has(n.id) &&
        (!s.sectionRange || s.sectionRange[0] === s.sectionRange[1]);
      const release = row && s.selectedReleases?.has(n.id);
      const upper = release
        ? tail - thickness * 0.2
        : n.end == null || row
          ? top
          : Math.min(top, tail - thickness * 0.2);
      const bottom = release ? upper + thickness / 2 : top + thickness;
      g.strokeRect(x + 0.75, upper + 0.75, nw - 1.5, bottom - upper - 1.5);
    }
    if (ghost) g.globalAlpha = 1;
  }
  visitVisibleNotes(index, bottomTime, topTime, (n) => {
    if (n.id !== s.ghost?.id && !(s.groupPreview && s.sectionIds.has(n.id))) note(n);
  });
  if (s.mode === 'edit' && s.comparison) {
    g.save();
    g.setLineDash([4, 2]);
    g.strokeStyle = '#94e3ff';
    g.lineWidth = 1.5;
    g.fillStyle = '#93d9ff33';
    visitVisibleNotes(s.comparison.index, bottomTime, topTime, (n) => {
      const x = left + n.lane * col + 2,
        bottom = y(n.t) + 6;
      const top = n.end == null ? bottom - 15 : y(n.end) - 4;
      g.fillRect(x, top, col - 4, bottom - top);
      g.strokeRect(x, top, col - 4, bottom - top);
      g.fillRect(x, bottom - 15, col - 4, 15);
    });
    g.restore();
  }
  if (s.proposal) {
    const { moves, spacing } = s.proposal.plan;
    const tint = spacing ? '#86c7ff' : '#ffda85';
    g.save();
    g.lineWidth = 1.5;
    g.setLineDash([4, 3]);
    for (const n of moves) {
      const start = y(n.t),
        end = n.end == null ? start : y(n.end);
      if (start < -8 || end > hit + 12) continue;
      const x = left + n.lane * col + 3,
        w = col - 6;
      const top = Math.max(-12, Math.min(start - 9, end - 3)),
        bottom = Math.min(hit + 7, start + 6);
      g.fillStyle = tint + '55';
      g.fillRect(x, top, w, bottom - top);
      g.strokeStyle = tint;
      g.strokeRect(x + 0.75, top + 0.75, w - 1.5, bottom - top - 1.5);
      g.fillStyle = tint;
      g.fillRect(x, start - 1, w, 2);
      if (n.end != null) g.fillRect(x, end - 1, w, 2);
    }
    g.restore();
  }
  if (s.groupPreview) for (const n of s.groupPreview) note(n, true);
  if (s.ghost) note(s.ghost, true);
  if (s.running === 'record')
    for (const [lane, ms] of s.pressed) note({ lane, t: ms, end: Math.max(ms, t) }, true);
  g.restore();
  return geo;
}

export function drawDifficulty(canvas, levels, duration) {
  const { g, w, h } = surface(canvas);
  g.clearRect(0, 0, w, h);
  const peak = levels.reduce((a, b) => Math.max(a, b), 0);
  if (!peak || !w || !h || !(duration > 0)) return;
  const columns = Math.max(1, Math.floor(w / 4));
  const cell = Math.min(5, w / columns),
    rows = Math.floor(h / cell);
  g.fillStyle = '#c397bd';
  for (let i = 0; i < columns; i++) {
    const start = (duration * i) / columns,
      end = (duration * (i + 1)) / columns;
    const first = Math.floor(start / difficultySectionMs);
    const stop = Math.min(levels.length, Math.ceil(end / difficultySectionMs));
    let weighted = 0;
    for (let j = first; j < stop; j++) {
      const overlap = Math.min(end, (j + 1) * difficultySectionMs) - Math.max(start, j * difficultySectionMs);
      weighted += levels[j] * overlap;
    }
    if (weighted <= 0) continue;
    const blocks = Math.max(1, Math.min(rows, Math.ceil((rows * weighted) / ((end - start) * peak))));
    for (let j = 1; j <= blocks; j++)
      g.fillRect(Math.floor((i * w) / columns), h - j * cell, cell - 1, cell - 1);
  }
}
