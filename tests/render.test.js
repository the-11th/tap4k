import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chartIndex,
  invalidateChart,
  visitVisibleNotes,
  noteIdsOnLine,
  sampleControlAt,
} from '../dist/chart-index.js';
import { drawDifficulty, geometry } from '../dist/render.js';
import { sectionDifficulty } from '../dist/difficulty.js';

const map = {
  notes: [
    { t: 0, end: 100000, lane: 0 },
    { t: 50, end: 120, lane: 0 },
    { t: 40000, lane: 3 },
    { t: 50000, lane: 1 },
    { t: 50040, end: 50100, lane: 3 },
    { t: 50041, lane: 2 },
    { t: 100001, lane: 0 },
  ],
  points: [
    { t: -100, beat: 500, meter: 4 },
    { t: 2000, beat: 250, meter: 3 },
  ],
  inherited: [
    [1000, -50, 4, 1, 3, 80, 0, 0],
    [2000, -200, 4, 2, 4, 70, 0, 0],
  ],
};
function inView(project, start, end) {
  const list = [];
  visitVisibleNotes(chartIndex(project), start, end, (n) => list.push(n.t));
  return list.sort((a, b) => a - b);
}
test('viewport includes long holds which started offscreen, partial overlaps and exact boundaries', () => {
  assert.deepEqual(inView(map, 50000, 50040), [0, 50000, 50040]);
  assert.deepEqual(inView(map, 100000, 100001), [0, 100001]);
  assert.deepEqual(inView(map, 110000, 120000), []);
});
test('line selection matches single notes, held starts and releases at the exact timestamp', () => {
  const notes = [
    { id: 'release', lane: 0, t: 100, end: 500 },
    { id: 'single', lane: 1, t: 500 },
    { id: 'start', lane: 2, t: 500, end: 700 },
    { id: 'crossing', lane: 3, t: 450, end: 650 },
    { id: 'near', lane: 1, t: 501 },
  ];
  const index = chartIndex({ ...map, notes });
  assert.deepEqual(noteIdsOnLine(index, 500), ['release', 'single', 'start']);
  assert.deepEqual(noteIdsOnLine(index, 501), ['near']);
  assert.deepEqual(noteIdsOnLine(index, 550), []);
});
test('scroll-distance inverse survives BPM, inherited velocity, and playback rate changes', () => {
  const state = { p: map, mode: 'practice', prefs: { speed: 1, sv: true, rate: 1.5 } };
  const canvas = { clientWidth: 880, clientHeight: 760 };
  for (const t of [-200, 0, 1000, 2000, 7000]) {
    const g = geometry(canvas, state, t);
    for (const x of [-300, -100, 0, 999, 1000, 1999, 2000, 3000, 15000])
      assert.ok(Math.abs(g.time(g.y(x)) - x) < 1e-7);
  }
  state.prefs.sv = false;
  state.prefs.rate = 1;
  const normal = geometry(canvas, state, 0);
  state.prefs.rate = 1.5;
  const fast = geometry(canvas, state, 0);
  assert.ok(Math.abs(normal.y(1000) - fast.y(1500)) < 1e-7);
  assert.deepEqual(sampleControlAt(map, 2000), map.inherited[1]);
});
test('editing a note or timing point updates the next render and hitsound lookup', () => {
  const p = structuredClone(map);
  const before = chartIndex(p);
  p.notes[0].end = 2000;
  p.inherited[0] = [900, -100, 4, 1, 5, 35, 0, 0];
  invalidateChart(p);
  assert.notEqual(before, chartIndex(p));
  assert.deepEqual(inView(p, 50000, 50040), [50000, 50040]);
  assert.equal(sampleControlAt(p, 999)[5], 35);
});

test('warm dense chart traversal only inspects notes intersecting the current window', () => {
  let reads = 0;
  const p = {
    points: [{ t: 0, beat: 500, meter: 4 }],
    notes: Array.from({ length: 20000 }, (_, i) => ({
      lane: i % 4,
      get t() {
        reads++;
        return i * 30;
      },
      end: null,
    })),
  };
  const index = chartIndex(p);
  reads = 0;
  let drawn = 0;
  visitVisibleNotes(index, 300000, 301350, () => drawn++);
  assert.equal(drawn, 46);
  assert.ok(reads < 150, 'unexpected offscreen note scanning: ' + reads);
});

test('the graph draws sparse sections across the scrubber, including a partial final section', (t) => {
  const dpr = Object.getOwnPropertyDescriptor(globalThis, 'devicePixelRatio');
  Object.defineProperty(globalThis, 'devicePixelRatio', { configurable: true, value: 1 });
  t.after(() => {
    if (dpr) Object.defineProperty(globalThis, 'devicePixelRatio', dpr);
    else delete globalThis.devicePixelRatio;
  });
  const columns = new Map();
  const ctx = {
    setTransform() {},
    clearRect() {
      columns.clear();
    },
    fillRect(x) {
      columns.set(x, (columns.get(x) ?? 0) + 1);
    },
  };
  const canvas = { clientWidth: 400, clientHeight: 24, getContext: () => ctx };
  const duration = 15001;
  const notes = [{ t: 100 }, { t: 6200 }, ...Array.from({ length: 200 }, () => ({ t: 9300 })), { t: 15000 }];
  drawDifficulty(canvas, sectionDifficulty(notes, duration), duration);
  assert.equal(columns.get(0), 1); // One note in the opening section.
  assert.equal(columns.has(100), false); // Silent at 3.75 seconds.
  assert.equal(columns.get(180), 1); // One note near the middle.
  assert.equal(columns.get(260), 6); // The densest section.
  assert.equal(columns.has(360), false);
  assert.equal(columns.get(396), 1); // Only one millisecond in the final section.
  drawDifficulty(canvas, sectionDifficulty([], duration), duration);
  assert.equal(columns.size, 0);
});

test('hit glints fade on display time and reuse at most one sprite per lane', async (t) => {
  const draws = [];
  const gradient = () => ({ addColorStop() {} });
  const g = {
    setTransform() {},
    clearRect() {},
    fillRect() {},
    save() {},
    restore() {},
    beginPath() {},
    rect() {},
    clip() {},
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    drawImage(sprite, x, y, width) {
      draws.push({ sprite, x, y, width, alpha: this.globalAlpha });
    },
  };
  const canvas = {
    clientWidth: 1000,
    clientHeight: 760,
    getContext: () => g,
    previousElementSibling: { getContext: () => g },
    parentNode: { style: { setProperty() {} } },
  };
  let created = 0,
    motionChange;
  const globals = {
    devicePixelRatio: 2,
    document: {
      createElement() {
        created++;
        return { getContext: () => g };
      },
    },
    matchMedia: () => ({
      matches: false,
      addEventListener(_, fn) {
        motionChange = fn;
      },
    }),
  };
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else delete globalThis[name];
    });
  }
  const { renderGrid } = await import('../dist/render.js?hit-test');
  const s = {
    p: { ...map, notes: [] },
    mode: 'practice',
    running: 'practice',
    duration: 10000,
    prefs: { speed: 1, rate: 2, mirror: true },
    pressed: new Map([[2, 0]]),
    hitTimes: new Float64Array(4).fill(-Infinity),
  };
  const draw = (time) => {
    draws.length = 0;
    return renderGrid(canvas, s, 1000, time);
  };
  const geo = draw(1000);
  assert.equal(draws.length, 0); // An empty keypress alone does not trigger a hit.
  const cached = created;
  s.hitTimes[3] = 1000;
  draw(1000);
  const first = draws[0];
  assert.ok(Math.abs(first.x + first.width / 2 - (geo.left + 3.5 * geo.col)) < 0.001);
  draw(1070);
  assert.ok(draws[0].alpha < first.alpha && draws[0].width > first.width && draws[0].y < first.y);
  assert.equal(draws[0].sprite, first.sprite);
  draw(1140);
  assert.equal(draws.length, 0);
  for (let time = 1150; time < 1300; time += 10) {
    s.hitTimes.fill(time);
    draw(time);
    assert.equal(draws.length, 4);
    assert.equal(g.globalAlpha, 1);
  }
  assert.equal(created, cached);
  s.running = '';
  draw(1300);
  assert.equal(draws.length, 0);
  s.running = 'practice';
  motionChange({ matches: true });
  draw(1300);
  assert.equal(draws.length, 0);
});
