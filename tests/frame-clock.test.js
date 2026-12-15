import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameClock, FrameRateCounter } from '../dist/frame-clock.js';

function simulatedClock(native) {
  let stamp = 0,
    serial = 0;
  const pending = new Map(),
    watchdog = new Map(),
    requests = [],
    draws = [];
  const host = {
    performance: { now: () => stamp },
    requestAnimationFrame(fn) {
      pending.set(++serial, fn);
      return serial;
    },
    cancelAnimationFrame(id) {
      pending.delete(id);
    },
    setInterval(fn) {
      watchdog.set(++serial, fn);
      return serial;
    },
    clearInterval(id) {
      watchdog.delete(id);
    },
  };
  if (native) host.webkit = { messageHandlers: { displayClock: { postMessage: (v) => requests.push(v) } } };
  const clock = new FrameClock((time) => draws.push(time), host);
  return {
    clock,
    host,
    draws,
    requests,
    pending,
    watchdog,
    advance(time) {
      stamp = time;
    },
  };
}
test('display link takes ownership and an already queued browser callback cannot draw twice', () => {
  const fixture = simulatedClock(true);
  const { clock, host, draws, requests, pending } = fixture;
  clock.requestFallback();
  clock.setPlaying(true);
  clock.setPlaying(true);
  assert.deepEqual(requests, [true]);
  const stale = [...pending.values()][0];
  fixture.advance(16);
  host.tap4kDisplayFrame();
  stale(16);
  assert.deepEqual(draws, [16]);
  assert.equal(pending.size, 0);
  fixture.advance(24);
  host.tap4kDisplayFrame();
  clock.setPlaying(false);
  host.tap4kDisplayFrame();
  assert.deepEqual(draws, [16, 24]);
  assert.deepEqual(requests, [true, false]);
  assert.equal(fixture.watchdog.size, 0);
  assert.equal(pending.size, 1);
});
test('stalled native source yields to the browser, then recovers with one pending source', () => {
  const { clock, host, advance, pending, watchdog, draws } = simulatedClock(true);
  clock.setPlaying(true);
  advance(8);
  host.tap4kDisplayFrame();
  const check = [...watchdog.values()][0];
  advance(100);
  check();
  assert.equal(pending.size, 0);
  advance(200);
  check();
  check();
  assert.equal(pending.size, 1);
  const [[id, raf]] = pending;
  pending.delete(id);
  raf(205);
  advance(215);
  host.tap4kDisplayFrame();
  assert.deepEqual(draws, [8, 205, 215]);
  assert.equal(pending.size, 0);
});
test('browser-only mode continues on requestAnimationFrame without a watchdog', () => {
  const { clock, pending, watchdog, draws } = simulatedClock(false);
  clock.requestFallback();
  clock.setPlaying(true);
  const [[id, raf]] = pending;
  pending.delete(id);
  raf(17);
  assert.deepEqual(draws, [17]);
  assert.equal(pending.size, 1);
  assert.equal(watchdog.size, 0);
});

test('FPS counts drawn intervals including dropped frames and discards time spent paused', () => {
  const label = { hidden: true },
    counter = new FrameRateCounter(label);
  counter.setActive(true);
  for (let i = 0; i <= 60; i++) counter.rendered((500 * i) / 60);
  assert.equal(label.textContent, '120 FPS');
  for (let i = 1; i <= 25; i++) counter.rendered(500 + i * 20);
  assert.equal(label.textContent, '50 FPS');
  counter.setActive(false);
  counter.rendered(5000);
  assert.ok(label.hidden);
  counter.setActive(true);
  counter.rendered(10000);
  assert.equal(label.textContent, '— FPS');
  for (let i = 1; i <= 30; i++) counter.rendered(10000 + (500 * i) / 30);
  assert.equal(label.textContent, '60 FPS');
});
